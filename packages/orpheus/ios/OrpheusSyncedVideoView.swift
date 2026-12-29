import AVFoundation
import Compression
import ExpoModulesCore
import Foundation
import UIKit

/// Bilibili 弹幕 XML (`<d p="time,mode,fontSize,color,...">text</d>`) 轻量解析器。
private final class BilibiliDanmakuXmlParser: NSObject, XMLParserDelegate {
    private var items: [[String: Any]] = []
    private var currentParams: String?
    private var currentText = ""

    func parse(data: Data) -> [[String: Any]] {
        items.removeAll()
        let parser = XMLParser(data: data)
        parser.delegate = self
        parser.shouldProcessNamespaces = false
        parser.parse()

        var sorted = items.sorted {
            ($0["timeSeconds"] as? Double ?? 0) < ($1["timeSeconds"] as? Double ?? 0)
        }
        // 超密集视频均匀抽稀至 4000 条以内，保障移动端布局与渲染流畅度
        let maxCount = 4000
        if sorted.count > maxCount {
            let step = Double(sorted.count) / Double(maxCount)
            var reduced: [[String: Any]] = []
            reduced.reserveCapacity(maxCount)
            var idx = 0.0
            while Int(idx) < sorted.count && reduced.count < maxCount {
                reduced.append(sorted[Int(idx)])
                idx += step
            }
            sorted = reduced
        }
        return sorted
    }

    func parser(
        _ parser: XMLParser,
        didStartElement elementName: String,
        namespaceURI: String?,
        qualifiedName qName: String?,
        attributes attributeDict: [String: String] = [:]
    ) {
        if elementName == "d" {
            currentParams = attributeDict["p"]
            currentText = ""
        }
    }

    func parser(_ parser: XMLParser, foundCharacters string: String) {
        if currentParams != nil {
            currentText += string
        }
    }

    func parser(
        _ parser: XMLParser,
        didEndElement elementName: String,
        namespaceURI: String?,
        qualifiedName qName: String?
    ) {
        guard elementName == "d", let params = currentParams else { return }
        let rawText = currentText.trimmingCharacters(in: .whitespacesAndNewlines)
        currentParams = nil
        currentText = ""
        guard !rawText.isEmpty else { return }

        let parts = params.split(separator: ",", omittingEmptySubsequences: false)
        guard parts.count >= 4 else { return }
        let timeSeconds = Double(parts[0]) ?? 0
        let mode = Int(parts[1]) ?? 1
        let fontSize = Int(parts[2]) ?? 25
        let color = Int(parts[3]) ?? 0xFFFFFF
        guard timeSeconds.isFinite, timeSeconds >= 0, (1...6).contains(mode) else { return }

        items.append([
            "timeSeconds": timeSeconds,
            "mode": mode,
            "fontSize": fontSize,
            "color": color,
            "text": rawText
        ])
    }
}

private enum BilibiliDanmakuLoader {
    private static let defaultUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

    static func inflateRawDeflate(_ input: Data) -> Data? {
        guard !input.isEmpty else { return Data() }
        if let raw = decompress(input) {
            return raw
        }
        // 部分代理/响应会附带 2 字节 zlib 头 (CMF=0x78)
        if input.count > 2 {
            let b0 = Int(input[input.startIndex])
            let b1 = Int(input[input.startIndex + 1])
            if (b0 & 0x0F) == 8 && ((b0 * 256 + b1) % 31 == 0) {
                return decompress(input.subdata(in: 2..<input.count))
            }
        }
        return nil
    }

    private static func decompress(_ source: Data) -> Data? {
        let dummyDst = UnsafeMutablePointer<UInt8>.allocate(capacity: 1)
        defer { dummyDst.deallocate() }
        let dummySrc = UnsafePointer<UInt8>(dummyDst)

        var stream = compression_stream(
            dst_ptr: dummyDst,
            dst_size: 0,
            src_ptr: dummySrc,
            src_size: 0,
            state: nil
        )
        let initStatus = compression_stream_init(&stream, COMPRESSION_STREAM_DECODE, COMPRESSION_ZLIB)
        guard initStatus == COMPRESSION_STATUS_OK else { return nil }
        defer { compression_stream_destroy(&stream) }

        let chunkSize = 64 * 1024
        let dstBuffer = UnsafeMutablePointer<UInt8>.allocate(capacity: chunkSize)
        defer { dstBuffer.deallocate() }

        var output = Data()
        let maxDecodedBytes = 12 * 1024 * 1024

        let succeeded = source.withUnsafeBytes { rawBuffer -> Bool in
            guard let baseAddress = rawBuffer.bindMemory(to: UInt8.self).baseAddress else {
                return false
            }
            stream.src_ptr = baseAddress
            stream.src_size = rawBuffer.count

            while true {
                stream.dst_ptr = dstBuffer
                stream.dst_size = chunkSize
                let status = compression_stream_process(&stream, Int32(COMPRESSION_STREAM_FINALIZE.rawValue))
                let produced = chunkSize - stream.dst_size
                if produced > 0 {
                    output.append(dstBuffer, count: produced)
                    if output.count > maxDecodedBytes {
                        return false
                    }
                }
                if status == COMPRESSION_STATUS_END {
                    return true
                }
                if status == COMPRESSION_STATUS_ERROR {
                    return false
                }
                if produced == 0 && stream.src_size == 0 {
                    return !output.isEmpty
                }
            }
        }
        return succeeded ? output : nil
    }

    static func fetch(cid: Int, headers: [String: String]?) async throws -> [[String: Any]] {
        guard cid > 0, let url = URL(string: "https://api.bilibili.com/x/v1/dm/list.so?oid=\(cid)") else {
            return []
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.httpMethod = "GET"
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        request.setValue("https://www.bilibili.com/", forHTTPHeaderField: "Referer")
        request.setValue(defaultUserAgent, forHTTPHeaderField: "User-Agent")
        if let headers = headers {
            for (k, v) in headers where !v.isEmpty {
                let lower = k.lowercased()
                if lower == "cookie" || lower == "user-agent" || lower == "referer" {
                    request.setValue(v, forHTTPHeaderField: k)
                }
            }
        }

        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, http.statusCode >= 400 {
            throw NSError(
                domain: "BBPlayerDanmaku",
                code: http.statusCode,
                userInfo: [NSLocalizedDescriptionKey: "弹幕请求失败 (HTTP \(http.statusCode))"]
            )
        }
        guard !data.isEmpty else { return [] }

        let xmlData: Data
        if data[data.startIndex] == 0x3C { // '<'
            xmlData = data
        } else if let inflated = inflateRawDeflate(data) {
            xmlData = inflated
        } else {
            throw NSError(
                domain: "BBPlayerDanmaku",
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: "弹幕解压失败"]
            )
        }
        return BilibiliDanmakuXmlParser().parse(data: xmlData)
    }
}

public class BBPlayerSyncedVideoModule: Module {
    public func definition() -> ModuleDefinition {
        Name("BBPlayerSyncedVideo")

        AsyncFunction("prewarmSyncedVideo") { (
            sourceUrl: String,
            backupUrls: [String]?,
            headers: [String: String]?,
            indexRangeEnd: Int?
        ) in
            guard let url = URL(string: sourceUrl.trimmingCharacters(in: .whitespacesAndNewlines)) else {
                return
            }
            let backups = (backupUrls ?? []).compactMap { URL(string: $0.trimmingCharacters(in: .whitespacesAndNewlines)) }
            var merged: [String: String] = [
                "Referer": "https://www.bilibili.com/",
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            ]
            if let headers = headers {
                for (k, v) in headers where !v.isEmpty {
                    merged[k] = v
                }
            }
            BilibiliVideoHlsProxy.shared.prewarm(
                primaryUrl: url,
                backupUrls: backups,
                headers: merged,
                indexRangeEnd: indexRangeEnd
            )
        }

        AsyncFunction("fetchBilibiliDanmaku") { (cid: Int, headers: [String: String]?, promise: Promise) in
            Task.detached(priority: .utility) {
                do {
                    let items = try await BilibiliDanmakuLoader.fetch(cid: cid, headers: headers)
                    promise.resolve(items)
                } catch {
                    promise.reject("ERR_DANMAKU_FETCH", error.localizedDescription)
                }
            }
        }

        View(OrpheusSyncedVideoView.self) {
            Prop("sourceUrl") { (view: OrpheusSyncedVideoView, sourceUrl: String?) in
                view.setSourceUrl(sourceUrl)
            }

            Prop("backupUrls") { (view: OrpheusSyncedVideoView, backupUrls: [String]?) in
                view.setBackupUrls(backupUrls)
            }

            Prop("indexRangeEnd") { (view: OrpheusSyncedVideoView, indexRangeEnd: Int?) in
                view.setIndexRangeEnd(indexRangeEnd)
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
/// - 优先经由本地回环 `BilibiliVideoHlsProxy` 将 B 站 DASH (.m4s) 暴露为 HLS v7 Byte-Range，
///   消除整段扫描并支持 0ms 热内存 `ftyp+moov` 与备用 CDN 透明切换
/// - 直接读取 OrpheusPlayerManager.shared 进度、播放状态与倍速进行实时对齐
/// - 100% 兼容 iOS 15.1+ 与 Swift 5.9 / 6.3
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
        // 视频仅作静音画面同步，关闭等待缓冲避免冻结在首帧
        p.automaticallyWaitsToMinimizeStalling = false
        if #available(iOS 12.0, *) {
            p.preventsDisplaySleepDuringVideoPlayback = false
        }
        return p
    }()

    private let playerLayer = AVPlayerLayer()

    private var sourceUrl: String?
    private var backupUrls: [String] = []
    private var indexRangeEnd: Int?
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
    private var foregroundObserver: NSObjectProtocol?

    private static let maxSmoothRate: Float = 2.0

    private var syncTimer: Timer?
    private var hasEmittedReady: Bool = false
    private var lastBufferingState: Bool?
    private var hasCompletedInitialSync: Bool = false
    private var isSeeking: Bool = false
    private var seekStartedAt: CFTimeInterval = 0
    private var lastSyncAt: CFTimeInterval = 0
    private var lastAudioTime: Double = 0
    private var lastAudioRate: Float = 1.0
    private var lastObservedVideoTime: Double = -1
    private var appliedForwardBufferDuration: TimeInterval = 6.0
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

        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self = self, self.isActive, !self.isPaused, self.isInWindow else { return }
            self.updatePlaybackState(forceSync: true)
        }
    }

    deinit {
        pendingLoadWorkItem?.cancel()
        pendingLoadWorkItem = nil
        if let observer = foregroundObserver {
            NotificationCenter.default.removeObserver(observer)
            foregroundObserver = nil
        }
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

    func setBackupUrls(_ urls: [String]?) {
        let normalized = (urls ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        if backupUrls == normalized { return }
        backupUrls = normalized
    }

    func setIndexRangeEnd(_ end: Int?) {
        if indexRangeEnd == end { return }
        indexRangeEnd = end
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
        lastAudioRate = 1.0
        lastObservedVideoTime = -1
        appliedForwardBufferDuration = 6.0
        lastUnbufferedSeekAt = -.greatestFiniteMagnitude
        emitBuffering(true)

        var mergedHeaders = Self.defaultHeaders
        for (k, v) in headers where !v.isEmpty {
            mergedHeaders[k] = v
        }

        if BilibiliDashResourceLoader.shouldIntercept(url: url, mimeType: nil) {
            let parsedBackups = backupUrls.compactMap { URL(string: $0) }
            BilibiliVideoHlsProxy.shared.registerAndGetManifestUrl(
                primaryUrl: url,
                backupUrls: parsedBackups,
                headers: mergedHeaders,
                indexRangeEnd: indexRangeEnd
            ) { [weak self] manifestUrl in
                guard let self = self, self.loadGeneration == generation else { return }
                if let manifestUrl = manifestUrl {
                    self.attachAsset(AVURLAsset(url: manifestUrl), generation: generation)
                } else if let customUrl = BilibiliDashResourceLoader.makeCustomSchemeUrl(from: url) {
                    let loader = BilibiliDashResourceLoader(headers: mergedHeaders, requestTimeout: 10.0)
                    let customAsset = AVURLAsset(url: customUrl)
                    customAsset.resourceLoader.setDelegate(loader, queue: loader.queue)
                    self.dashLoader = loader
                    self.attachAsset(customAsset, generation: generation)
                } else {
                    self.attachAsset(
                        AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": mergedHeaders]),
                        generation: generation
                    )
                }
            }
            return
        }

        attachAsset(
            AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": mergedHeaders]),
            generation: generation
        )
    }

    private func attachAsset(_ asset: AVURLAsset, generation: Int) {
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 6.0
        appliedForwardBufferDuration = 6.0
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
                if observedItem.isPlaybackBufferEmpty && !observedItem.isPlaybackLikelyToKeepUp {
                    let currentPos = CMTimeGetSeconds(self.player.currentTime())
                    let safePos = (currentPos.isFinite && currentPos >= 0) ? currentPos : 0
                    if !self.isTimeBuffered(item: observedItem, target: safePos, ahead: 0.25) {
                        self.emitBuffering(true)
                    }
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
        lastAudioRate = 1.0
        lastObservedVideoTime = -1
        appliedForwardBufferDuration = 6.0
    }

    private func emitBuffering(_ buffering: Bool) {
        if lastBufferingState == buffering { return }
        lastBufferingState = buffering
        onBuffering(["buffering": buffering])
    }

    private func maybeEmitReady() {
        guard !hasEmittedReady, let item = currentItem else { return }
        guard item.status == .readyToPlay else { return }
        guard playerLayer.isReadyForDisplay else { return }

        hasEmittedReady = true
        let rawSpeed = Double(OrpheusPlayerManager.shared.getPlaybackSpeed())
        let audioRate = Float((rawSpeed.isFinite && rawSpeed > 0.1) ? min(max(rawSpeed, 0.25), 3.0) : 1.0)
        let desiredBuffer: TimeInterval = audioRate > 1.25 ? 24.0 : 12.0
        if abs(desiredBuffer - appliedForwardBufferDuration) > 0.5 {
            item.preferredForwardBufferDuration = desiredBuffer
            appliedForwardBufferDuration = desiredBuffer
        }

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
        let timer = Timer(timeInterval: 0.12, repeats: true) { [weak self] _ in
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

        if !hasEmittedReady && player.rate > 0 && playerLayer.isReadyForDisplay {
            maybeEmitReady()
        }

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
        // iOS AVPlayer 在 HLS Byte-Range 下超过 2.0x 会切入 trick-play / I 帧模式并清空解码管线，
        // 导致长按 2x 期间持续卡在“缓冲中…”；此处严格限制平滑播放速率上限为 2.0x。
        let targetRate = min(audioRate, Self.maxSmoothRate)

        if hasEmittedReady {
            let desiredBuffer: TimeInterval = audioRate > 1.25 ? 24.0 : 12.0
            if abs(desiredBuffer - appliedForwardBufferDuration) > 0.5 {
                item.preferredForwardBufferDuration = desiredBuffer
                appliedForwardBufferDuration = desiredBuffer
            }
        }

        let rawVideoDuration = CMTimeGetSeconds(item.duration)
        let clampedTarget: Double
        if rawVideoDuration.isFinite && rawVideoDuration > 0.1 {
            clampedTarget = min(max(0, audioTime), max(0, rawVideoDuration - 0.1))
        } else {
            clampedTarget = max(0, audioTime)
        }

        let elapsed = lastSyncAt > 0 ? max(0, now - lastSyncAt) : 0
        let maxExpectedRate = Double(max(audioRate, lastAudioRate))
        let jumped = lastSyncAt > 0 && (
            audioTime < lastAudioTime - 0.8 ||
            audioTime - lastAudioTime > elapsed * maxExpectedRate + 1.0
        )
        lastSyncAt = now
        lastAudioTime = audioTime
        lastAudioRate = audioRate

        let rawVideoTime = CMTimeGetSeconds(player.currentTime())
        let videoTime = (rawVideoTime.isFinite && rawVideoTime >= 0) ? rawVideoTime : 0
        let drift = clampedTarget - videoTime

        if player.timeControlStatus == .playing && videoTime > lastObservedVideoTime + 0.02 {
            lastObservedVideoTime = videoTime
            emitBuffering(false)
        } else if lastBufferingState == true && !item.isPlaybackBufferEmpty && isTimeBuffered(item: item, target: videoTime, ahead: 0.4) {
            emitBuffering(false)
        }

        if !audioPlaying {
            player.pause()
            if abs(drift) > 0.25 && !isSeeking {
                performSeek(item: item, target: clampedTarget, tolerance: hasCompletedInitialSync ? 0.25 : 0.5, resumeRate: nil)
            }
            return
        }

        if isSeeking {
            return
        }

        let nearBeginning = !hasCompletedInitialSync && !jumped && clampedTarget <= 0.8 && videoTime < 0.25
        let driftSeekThreshold = max(2.2, Double(audioRate) * 1.8)
        let buffered = abs(drift) > driftSeekThreshold && isTimeBuffered(item: item, target: clampedTarget)
        let unbufferedCorrection = abs(drift) > driftSeekThreshold && !buffered && (now - lastUnbufferedSeekAt >= 4.0)
        let needsExplicitSeek = !nearBeginning && (
            ((!hasCompletedInitialSync || force || jumped) && abs(drift) > 0.25) ||
            buffered ||
            unbufferedCorrection
        )

        if needsExplicitSeek {
            if unbufferedCorrection {
                lastUnbufferedSeekAt = now
            }
            let seekTolerance = hasCompletedInitialSync ? (audioRate > 1.25 ? 0.45 : 0.25) : 0.5
            performSeek(item: item, target: clampedTarget, tolerance: seekTolerance, resumeRate: targetRate)
            return
        }

        hasCompletedInitialSync = true

        let adjustedRate: Float
        if abs(drift) < 0.14 {
            adjustedRate = targetRate
        } else if drift > 1.2 {
            adjustedRate = min(Self.maxSmoothRate, targetRate * 1.15)
        } else if drift > 0 {
            adjustedRate = min(Self.maxSmoothRate, targetRate * 1.06)
        } else if drift < -1.2 {
            adjustedRate = max(0.25, targetRate * 0.88)
        } else {
            adjustedRate = max(0.25, targetRate * 0.94)
        }

        if player.timeControlStatus == .paused {
            player.playImmediately(atRate: adjustedRate)
        } else if player.timeControlStatus == .waitingToPlayAtSpecifiedRate && isTimeBuffered(item: item, target: videoTime, ahead: 0.25) {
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
                    self.player.playImmediately(atRate: min(rate, Self.maxSmoothRate))
                }
                self.maybeEmitReady()
            }
        }
    }
}
