import AVFoundation
import ExpoModulesCore
import Foundation
import UIKit

public class BBPlayerSyncedVideoModule: Module {
    public func definition() -> ModuleDefinition {
        Name("BBPlayerSyncedVideo")

        View(OrpheusSyncedVideoView.self) {
            Prop("sourceUrl") { (view: OrpheusSyncedVideoView, sourceUrl: String?) in
                view.setSourceUrl(sourceUrl)
            }

            Prop("headers") { (view: OrpheusSyncedVideoView, headers: [String: String]?) in
                view.setHeaders(headers)
            }

            Prop("active") { (view: OrpheusSyncedVideoView, active: Bool?) in
                view.setActive(active ?? false)
            }

            Prop("paused") { (view: OrpheusSyncedVideoView, paused: Bool?) in
                view.setPaused(paused ?? false)
            }

            Prop("resizeMode") { (view: OrpheusSyncedVideoView, resizeMode: String?) in
                view.setResizeMode(resizeMode ?? "contain")
            }

            Prop("reloadNonce") { (view: OrpheusSyncedVideoView, reloadNonce: Int?) in
                view.setReloadNonce(reloadNonce ?? 0)
            }

            Events("onReady", "onBuffering", "onError")
        }
    }
}

/// 静音的原生 AVPlayer 同步视频视图：
/// - 绝不触碰 AVAudioSession，避免干扰后台音乐/播客播放
/// - 直接读取 OrpheusPlayerManager.shared 进度、播放状态与倍速进行实时对齐
/// - 支持 B 站 DASH (.m4s, 经由 BilibiliDashResourceLoader) 与渐进式 MP4
/// - 100% 兼容 iOS 15.0+ 与 Swift 5.9 / 6.3
public final class OrpheusSyncedVideoView: ExpoView {
    private static let defaultHeaders: [String: String] = [
        "Referer": "https://www.bilibili.com/",
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    ]

    let onReady = EventDispatcher()
    let onBuffering = EventDispatcher()
    let onError = EventDispatcher()

    private let player: AVPlayer = {
        let p = AVPlayer()
        p.isMuted = true
        p.volume = 0.0
        p.allowsExternalPlayback = false
        p.automaticallyWaitsToMinimizeStalling = true
        if #available(iOS 12.0, *) {
            p.preventsDisplaySleepDuringVideoPlayback = false
        }
        return p
    }()

    private let playerLayer = AVPlayerLayer()

    private var sourceUrl: String?
    private var headers: [String: String] = [:]
    private var isActive: Bool = false
    private var isPaused: Bool = false
    private var reloadNonce: Int = 0

    private var pendingLoadWorkItem: DispatchWorkItem?
    private var loadedSignature: String?
    private var dashLoader: BilibiliDashResourceLoader?
    private var currentItem: AVPlayerItem?
    private var loadGeneration: Int = 0

    private var statusObservation: NSKeyValueObservation?
    private var bufferEmptyObservation: NSKeyValueObservation?
    private var likelyToKeepUpObservation: NSKeyValueObservation?
    private var presentationSizeObservation: NSKeyValueObservation?
    private var readyForDisplayObservation: NSKeyValueObservation?
    private var failedToEndObserver: NSObjectProtocol?

    private var syncTimer: Timer?
    private var hasEmittedReady: Bool = false
    private var lastBufferingState: Bool?
    private var hasCompletedInitialSync: Bool = false
    private var isSeeking: Bool = false
    private var seekStartedAt: CFTimeInterval = 0
    private var lastSyncAt: CFTimeInterval = 0
    private var lastAudioTime: Double = 0
    private var lastUnbufferedSeekAt: CFTimeInterval = -.greatestFiniteMagnitude
    private var isInWindow: Bool = false

    public required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        backgroundColor = .clear
        isOpaque = false
        clipsToBounds = true
        isUserInteractionEnabled = false

        playerLayer.player = player
        playerLayer.videoGravity = .resizeAspect
        layer.addSublayer(playerLayer)

        readyForDisplayObservation = playerLayer.observe(\.isReadyForDisplay, options: [.initial, .new]) { [weak self] _, _ in
            DispatchQueue.main.async {
                self?.maybeEmitReady()
            }
        }
    }

    deinit {
        pendingLoadWorkItem?.cancel()
        pendingLoadWorkItem = nil
        readyForDisplayObservation?.invalidate()
        readyForDisplayObservation = nil
        stopSyncTimer()
        teardownCurrentItem()
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        playerLayer.frame = bounds
        CATransaction.commit()
    }

    public override func willMove(toWindow newWindow: UIWindow?) {
        super.willMove(toWindow: newWindow)
        isInWindow = (newWindow != nil)
        if newWindow == nil {
            stopSyncTimer()
            player.pause()
        } else {
            updatePlaybackState(forceSync: true)
        }
    }

    // MARK: - Prop Setters

    func setSourceUrl(_ url: String?) {
        let trimmed = url?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = (trimmed?.isEmpty == false) ? trimmed : nil
        if sourceUrl == normalized { return }
        sourceUrl = normalized
        scheduleReloadIfNeeded()
    }

    func setHeaders(_ nextHeaders: [String: String]?) {
        let normalized = nextHeaders ?? [:]
        if headers == normalized { return }
        headers = normalized
        scheduleReloadIfNeeded()
    }

    func setActive(_ active: Bool) {
        if isActive == active { return }
        isActive = active
        updatePlaybackState(forceSync: true)
    }

    func setPaused(_ paused: Bool) {
        if isPaused == paused { return }
        isPaused = paused
        updatePlaybackState(forceSync: true)
    }

    func setResizeMode(_ mode: String) {
        let gravity: AVLayerVideoGravity = (mode == "cover") ? .resizeAspectFill : .resizeAspect
        if playerLayer.videoGravity != gravity {
            playerLayer.videoGravity = gravity
        }
    }

    func setReloadNonce(_ nonce: Int) {
        if reloadNonce == nonce { return }
        reloadNonce = nonce
        scheduleReloadIfNeeded()
    }

    // MARK: - Loading & Teardown

    private func computeSignature() -> String? {
        guard let urlStr = sourceUrl, !urlStr.isEmpty else { return nil }
        let sortedHeaderParts = headers.keys.sorted().map { key in
            "\(key)=\(headers[key] ?? "")"
        }.joined(separator: "&")
        return "\(reloadNonce)|\(urlStr)|\(sortedHeaderParts)"
    }

    private func scheduleReloadIfNeeded() {
        pendingLoadWorkItem?.cancel()
        pendingLoadWorkItem = nil

        guard let nextSig = computeSignature() else {
            loadedSignature = nil
            stopSyncTimer()
            teardownCurrentItem()
            emitBuffering(false)
            return
        }

        if loadedSignature == nextSig {
            return
        }

        let work = DispatchWorkItem { [weak self] in
            self?.loadCurrentSource()
        }
        pendingLoadWorkItem = work
        DispatchQueue.main.async(execute: work)
    }

    private func loadCurrentSource() {
        pendingLoadWorkItem = nil
        guard let sig = computeSignature(), let urlStr = sourceUrl, let url = URL(string: urlStr) else {
            loadedSignature = nil
            stopSyncTimer()
            teardownCurrentItem()
            emitBuffering(false)
            return
        }

        if loadedSignature == sig {
            return
        }

        teardownCurrentItem()
        loadedSignature = sig
        loadGeneration += 1
        let generation = loadGeneration

        hasEmittedReady = false
        hasCompletedInitialSync = false
        isSeeking = false
        seekStartedAt = 0
        lastSyncAt = 0
        lastAudioTime = 0
        lastUnbufferedSeekAt = -.greatestFiniteMagnitude
        emitBuffering(true)

        var mergedHeaders = Self.defaultHeaders
        for (k, v) in headers where !v.isEmpty {
            mergedHeaders[k] = v
        }

        let asset: AVURLAsset
        if BilibiliDashResourceLoader.shouldIntercept(url: url, mimeType: nil),
           let customUrl = BilibiliDashResourceLoader.makeCustomSchemeUrl(from: url) {
            let loader = BilibiliDashResourceLoader(headers: mergedHeaders, requestTimeout: 10.0)
            let customAsset = AVURLAsset(url: customUrl)
            customAsset.resourceLoader.setDelegate(loader, queue: loader.queue)
            dashLoader = loader
            asset = customAsset
        } else {
            asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": mergedHeaders])
        }

        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 2.0
        currentItem = item

        statusObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] observedItem, _ in
            let status = observedItem.status
            let err = observedItem.error
            DispatchQueue.main.async {
                guard let self = self, self.loadGeneration == generation, self.currentItem === observedItem else { return }
                switch status {
                case .readyToPlay:
                    self.emitBuffering(observedItem.isPlaybackBufferEmpty && !observedItem.isPlaybackLikelyToKeepUp)
                    self.syncWithAudioClock(force: true)
                    self.maybeEmitReady()
                case .failed:
                    self.emitBuffering(false)
                    let nsError = err as NSError?
                    self.onError([
                        "code": nsError?.code ?? -1,
                        "message": nsError?.localizedDescription ?? "视频加载失败"
                    ])
                case .unknown:
                    break
                @unknown default:
                    break
                }
            }
        }

        bufferEmptyObservation = item.observe(\.isPlaybackBufferEmpty, options: [.new]) { [weak self] observedItem, _ in
            DispatchQueue.main.async {
                guard let self = self, self.loadGeneration == generation, self.currentItem === observedItem else { return }
                if observedItem.isPlaybackBufferEmpty {
                    self.emitBuffering(true)
                }
            }
        }

        likelyToKeepUpObservation = item.observe(\.isPlaybackLikelyToKeepUp, options: [.new]) { [weak self] observedItem, _ in
            DispatchQueue.main.async {
                guard let self = self, self.loadGeneration == generation, self.currentItem === observedItem else { return }
                if observedItem.isPlaybackLikelyToKeepUp {
                    self.emitBuffering(false)
                    self.syncWithAudioClock(force: false)
                    self.maybeEmitReady()
                }
            }
        }

        presentationSizeObservation = item.observe(\.presentationSize, options: [.new]) { [weak self] observedItem, _ in
            DispatchQueue.main.async {
                guard let self = self, self.loadGeneration == generation, self.currentItem === observedItem else { return }
                self.maybeEmitReady()
            }
        }

        failedToEndObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemFailedToPlayToEndTime,
            object: item,
            queue: .main
        ) { [weak self] notification in
            guard let self = self, self.loadGeneration == generation else { return }
            let err = notification.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? NSError
            self.emitBuffering(false)
            self.onError([
                "code": err?.code ?? -2,
                "message": err?.localizedDescription ?? "视频播放中断"
            ])
        }

        player.replaceCurrentItem(with: item)
        updatePlaybackState(forceSync: true)
    }

    private func teardownCurrentItem() {
        loadGeneration += 1
        player.pause()

        if let observer = failedToEndObserver {
            NotificationCenter.default.removeObserver(observer)
            failedToEndObserver = nil
        }

        statusObservation?.invalidate()
        statusObservation = nil
        bufferEmptyObservation?.invalidate()
        bufferEmptyObservation = nil
        likelyToKeepUpObservation?.invalidate()
        likelyToKeepUpObservation = nil
        presentationSizeObservation?.invalidate()
        presentationSizeObservation = nil

        if let loader = dashLoader {
            loader.invalidate()
            dashLoader = nil
        }

        currentItem = nil
        player.replaceCurrentItem(with: nil)
        hasEmittedReady = false
        hasCompletedInitialSync = false
        isSeeking = false
        seekStartedAt = 0
    }

    private func emitBuffering(_ buffering: Bool) {
        if lastBufferingState == buffering { return }
        lastBufferingState = buffering
        onBuffering(["buffering": buffering])
    }

    private func maybeEmitReady() {
        guard !hasEmittedReady, let item = currentItem else { return }
        guard item.status == .readyToPlay else { return }
        // 优先等待首帧真正合成到 playerLayer，避免黑闪；同时保留 presentationSize 报告画幅比例
        guard playerLayer.isReadyForDisplay else { return }

        hasEmittedReady = true
        let width = item.presentationSize.width.isFinite ? Double(item.presentationSize.width) : 0
        let height = item.presentationSize.height.isFinite ? Double(item.presentationSize.height) : 0
        let rawDuration = CMTimeGetSeconds(item.duration)
        let duration = (rawDuration.isFinite && rawDuration > 0) ? rawDuration : 0

        onReady([
            "width": width,
            "height": height,
            "duration": duration
        ])
        emitBuffering(false)
    }

    // MARK: - Clock Sync

    private func updatePlaybackState(forceSync: Bool) {
        let shouldRun = isActive && !isPaused && isInWindow && currentItem != nil
        if shouldRun {
            startSyncTimer()
            syncWithAudioClock(force: forceSync)
        } else {
            stopSyncTimer()
            player.pause()
        }
    }

    private func startSyncTimer() {
        if syncTimer != nil { return }
        let timer = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in
            self?.syncWithAudioClock(force: false)
        }
        RunLoop.main.add(timer, forMode: .common)
        syncTimer = timer
    }

    private func stopSyncTimer() {
        syncTimer?.invalidate()
        syncTimer = nil
    }

    private func isTimeBuffered(item: AVPlayerItem, target: Double, ahead: Double = 0.35) -> Bool {
        for rangeValue in item.loadedTimeRanges {
            let range = rangeValue.timeRangeValue
            let start = CMTimeGetSeconds(range.start)
            let end = start + CMTimeGetSeconds(range.duration)
            if start.isFinite && end.isFinite && start <= target && (target + ahead) <= end {
                return true
            }
        }
        return false
    }

    private func syncWithAudioClock(force: Bool) {
        guard let item = currentItem else { return }
        guard isActive, !isPaused, isInWindow else {
            player.pause()
            return
        }
        guard item.status == .readyToPlay else { return }

        let now = CACurrentMediaTime()
        if isSeeking && now - seekStartedAt > 2.5 {
            isSeeking = false
        }

        let manager = OrpheusPlayerManager.shared
        let rawAudioPos = manager.getPosition()
        let audioTime = (rawAudioPos.isFinite && rawAudioPos >= 0) ? rawAudioPos : 0
        let audioPlaying = manager.isPlaying()
        let rawSpeed = Double(manager.getPlaybackSpeed())
        let audioRate = Float((rawSpeed.isFinite && rawSpeed > 0.1) ? min(max(rawSpeed, 0.25), 3.0) : 1.0)

        let rawVideoDuration = CMTimeGetSeconds(item.duration)
        let clampedTarget: Double
        if rawVideoDuration.isFinite && rawVideoDuration > 0.1 {
            clampedTarget = min(max(0, audioTime), max(0, rawVideoDuration - 0.1))
        } else {
            clampedTarget = max(0, audioTime)
        }

        let elapsed = lastSyncAt > 0 ? max(0, now - lastSyncAt) : 0
        let jumped = lastSyncAt > 0 && (
            audioTime < lastAudioTime - 0.8 ||
            audioTime - lastAudioTime > elapsed * Double(audioRate) + 1.0
        )
        lastSyncAt = now
        lastAudioTime = audioTime

        let rawVideoTime = CMTimeGetSeconds(player.currentTime())
        let videoTime = (rawVideoTime.isFinite && rawVideoTime >= 0) ? rawVideoTime : 0
        let drift = clampedTarget - videoTime

        if !audioPlaying {
            player.pause()
            if abs(drift) > 0.25 && !isSeeking {
                performSeek(item: item, target: clampedTarget, tolerance: hasCompletedInitialSync ? 0.15 : 0.5, resumeRate: nil)
            }
            return
        }

        if isSeeking {
            return
        }

        let nearBeginning = !hasCompletedInitialSync && !jumped && clampedTarget <= 0.8 && videoTime < 0.25
        let buffered = abs(drift) > 2.2 && isTimeBuffered(item: item, target: clampedTarget)
        let unbufferedCorrection = abs(drift) > 2.2 && !buffered && (now - lastUnbufferedSeekAt >= 4.0)
        let needsExplicitSeek = !nearBeginning && (
            ((!hasCompletedInitialSync || force || jumped) && abs(drift) > 0.25) ||
            buffered ||
            unbufferedCorrection
        )

        if needsExplicitSeek {
            if unbufferedCorrection {
                lastUnbufferedSeekAt = now
            }
            // 首次对齐放宽容差以优先命中关键帧，加速出画；随后由速率微调平滑收敛到音频时钟
            let seekTolerance = hasCompletedInitialSync ? 0.15 : 0.5
            performSeek(item: item, target: clampedTarget, tolerance: seekTolerance, resumeRate: audioRate)
            return
        }

        hasCompletedInitialSync = true

        let adjustedRate: Float
        if abs(drift) < 0.14 {
            adjustedRate = audioRate
        } else if drift > 1.2 {
            adjustedRate = min(3.0, audioRate * 1.15)
        } else if drift > 0 {
            adjustedRate = min(3.0, audioRate * 1.06)
        } else if drift < -1.2 {
            adjustedRate = max(0.25, audioRate * 0.88)
        } else {
            adjustedRate = max(0.25, audioRate * 0.94)
        }

        if player.timeControlStatus == .paused {
            player.playImmediately(atRate: adjustedRate)
        } else if abs(player.rate - adjustedRate) > 0.01 {
            player.rate = adjustedRate
        }
    }

    private func performSeek(item: AVPlayerItem, target: Double, tolerance: Double, resumeRate: Float?) {
        let generation = loadGeneration
        isSeeking = true
        seekStartedAt = CACurrentMediaTime()
        let time = CMTime(seconds: target, preferredTimescale: 600)
        let tol = CMTime(seconds: tolerance, preferredTimescale: 600)
        item.seek(to: time, toleranceBefore: tol, toleranceAfter: tol) { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self, self.loadGeneration == generation, self.currentItem === item else { return }
                self.isSeeking = false
                self.hasCompletedInitialSync = true
                if let rate = resumeRate, self.isActive, !self.isPaused, self.isInWindow, OrpheusPlayerManager.shared.isPlaying() {
                    self.player.playImmediately(atRate: rate)
                }
                self.maybeEmitReady()
            }
        }
    }
}
