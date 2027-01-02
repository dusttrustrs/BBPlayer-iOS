import AVFoundation
import ExpoModulesCore
import MediaPlayer
import MMKV
import UIKit

private final class SystemControlHelper: @unchecked Sendable {
    static let shared = SystemControlHelper()

    private var volumeView: MPVolumeView?
    private weak var volumeHostWindow: UIWindow?
    private var removeWorkItem: DispatchWorkItem?

    private init() {}

    func getScreenBrightness() -> Double {
        let value: Double
        if Thread.isMainThread {
            value = Double(UIScreen.main.brightness)
        } else {
            value = DispatchQueue.main.sync {
                Double(UIScreen.main.brightness)
            }
        }
        return min(1.0, max(0.0, value))
    }

    func setScreenBrightness(_ value: Double) {
        let clamped = CGFloat(min(1.0, max(0.0, value)))
        let apply = {
            UIScreen.main.brightness = clamped
        }
        if Thread.isMainThread {
            apply()
        } else {
            DispatchQueue.main.async(execute: apply)
        }
    }

    func getSystemVolume() -> Double {
        let value = Double(AVAudioSession.sharedInstance().outputVolume)
        return min(1.0, max(0.0, value))
    }

    func setSystemVolume(_ value: Double) {
        let clamped = Float(min(1.0, max(0.0, value)))
        let apply = { [weak self] in
            guard let self = self else { return }
            let keyWindow = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap { $0.windows }
                .first { $0.isKeyWindow }
                ?? UIApplication.shared.connectedScenes
                    .compactMap { $0 as? UIWindowScene }
                    .flatMap { $0.windows }
                    .first

            let host: MPVolumeView
            if let existing = self.volumeView {
                host = existing
            } else {
                let created = MPVolumeView(frame: CGRect(x: -1000, y: -1000, width: 1, height: 1))
                created.alpha = 0.0001
                created.isUserInteractionEnabled = false
                created.showsVolumeSlider = true
                self.volumeView = created
                host = created
            }

            if let window = keyWindow, host.superview !== window {
                host.removeFromSuperview()
                window.addSubview(host)
                self.volumeHostWindow = window
            }

            self.removeWorkItem?.cancel()
            let cleanup = DispatchWorkItem { [weak self] in
                guard let self = self else { return }
                self.volumeView?.removeFromSuperview()
                self.volumeHostWindow = nil
                self.removeWorkItem = nil
            }
            self.removeWorkItem = cleanup
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: cleanup)

            if let slider = host.subviews.first(where: { $0 is UISlider }) as? UISlider {
                slider.setValue(clamped, animated: false)
                slider.sendActions(for: .valueChanged)
            }
        }
        if Thread.isMainThread {
            apply()
        } else {
            DispatchQueue.main.async(execute: apply)
        }
    }
}

private final class LiveActivityCoverHelper: @unchecked Sendable {
    static let shared = LiveActivityCoverHelper()

    private let lock = NSLock()
    private var cache: [String: [String: String]] = [:]
    private var cacheOrder: [String] = []
    private let workQueue = DispatchQueue(label: "com.bbplayer.orpheus.livecover", qos: .userInitiated)

    private init() {}

    func prepareCover(rawUrl: String, completion: @escaping ([String: String]) -> Void) {
        let trimmed = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            completion([:])
            return
        }

        let normalized: String
        if trimmed.hasPrefix("//") {
            normalized = "https:" + trimmed
        } else if trimmed.hasPrefix("http://") {
            normalized = "https://" + String(trimmed.dropFirst("http://".count))
        } else {
            normalized = trimmed
        }

        lock.lock()
        if let hit = cache[normalized] {
            let pathOk: Bool
            if let cp = hit["coverPath"], !cp.isEmpty {
                pathOk = FileManager.default.fileExists(atPath: cp)
            } else {
                pathOk = true
            }
            if pathOk && !(hit["coverBase64"] ?? "").isEmpty && !(hit["waveMidColor"] ?? "").isEmpty {
                lock.unlock()
                completion(hit)
                return
            }
        }
        lock.unlock()

        workQueue.async { [weak self] in
            guard let self = self else {
                completion([:])
                return
            }
            self.loadImageData(for: normalized) { data in
                guard let data = data, let sourceImage = UIImage(data: data) else {
                    completion([:])
                    return
                }
                let encoded = self.encodeCoverOutputs(sourceImage: sourceImage, cacheKey: normalized)
                if !encoded.isEmpty {
                    self.lock.lock()
                    if self.cache[normalized] == nil {
                        self.cacheOrder.append(normalized)
                        if self.cacheOrder.count > 24 {
                            let evicted = self.cacheOrder.removeFirst()
                            self.cache.removeValue(forKey: evicted)
                        }
                    }
                    self.cache[normalized] = encoded
                    self.lock.unlock()
                }
                completion(encoded)
            }
        }
    }

    private func loadImageData(for urlString: String, completion: @escaping (Data?) -> Void) {
        if urlString.hasPrefix("file://") {
            if let fileUrl = URL(string: urlString), let data = try? Data(contentsOf: fileUrl), !data.isEmpty {
                completion(data)
                return
            }
            let rawPath = String(urlString.dropFirst("file://".count))
            let decoded = rawPath.removingPercentEncoding ?? rawPath
            completion(try? Data(contentsOf: URL(fileURLWithPath: decoded)))
            return
        }
        if urlString.hasPrefix("/") {
            completion(try? Data(contentsOf: URL(fileURLWithPath: urlString)))
            return
        }

        var candidates: [String] = []
        if urlString.contains("hdslb.com") && !urlString.contains("@") && !urlString.contains("?") {
            candidates.append(urlString + "@240w_240h_1c.jpg")
        }
        candidates.append(urlString)

        fetchFirstValidCandidate(candidates, index: 0, completion: completion)
    }

    private func fetchFirstValidCandidate(_ candidates: [String], index: Int, completion: @escaping (Data?) -> Void) {
        guard index < candidates.count else {
            completion(nil)
            return
        }
        guard let url = URL(string: candidates[index]) else {
            fetchFirstValidCandidate(candidates, index: index + 1, completion: completion)
            return
        }

        var request = URLRequest(url: url)
        request.timeoutInterval = 8
        request.setValue("https://www.bilibili.com/", forHTTPHeaderField: "Referer")
        request.setValue(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
            forHTTPHeaderField: "User-Agent"
        )

        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            let statusOk = (response as? HTTPURLResponse).map { (200...299).contains($0.statusCode) } ?? true
            if statusOk, let data = data, !data.isEmpty, UIImage(data: data) != nil {
                completion(data)
            } else if let self = self {
                self.fetchFirstValidCandidate(candidates, index: index + 1, completion: completion)
            } else {
                completion(nil)
            }
        }.resume()
    }

    private func encodeCoverOutputs(sourceImage: UIImage, cacheKey: String) -> [String: String] {
        var result: [String: String] = [:]

        let gradient = Self.extractWaveGradientColors(from: sourceImage)
        result["waveTopColor"] = gradient.top
        result["waveMidColor"] = gradient.mid
        result["waveBottomColor"] = gradient.bottom

        if let groupDir = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: "group.com.roitium.bbplayer"
        ) {
            let coversDir = groupDir.appendingPathComponent("live_covers", isDirectory: true)
            try? FileManager.default.createDirectory(at: coversDir, withIntermediateDirectories: true)
            let hashHex = Self.fnv1aHex(cacheKey)
            let fileUrl = coversDir.appendingPathComponent("live_cover_\(hashHex).jpg")
            let hiRes = Self.renderSquareImage(sourceImage, side: 160)
            if let jpeg = hiRes.jpegData(compressionQuality: 0.78) {
                if (try? jpeg.write(to: fileUrl, options: .atomic)) != nil {
                    result["coverPath"] = fileUrl.path
                    Self.pruneOldCovers(in: coversDir, keepCount: 8)
                }
            }
        }

        let attempts: [(CGFloat, CGFloat)] = [
            (60, 0.58),
            (54, 0.50),
            (48, 0.44),
            (40, 0.38),
            (36, 0.32),
            (32, 0.28)
        ]
        var smallestB64: String?
        for (side, quality) in attempts {
            let thumb = Self.renderSquareImage(sourceImage, side: side)
            if let jpeg = thumb.jpegData(compressionQuality: quality) {
                let b64 = jpeg.base64EncodedString()
                if smallestB64 == nil || b64.utf8.count < smallestB64!.utf8.count {
                    smallestB64 = b64
                }
                if b64.utf8.count <= 2100 {
                    result["coverBase64"] = b64
                    break
                }
            }
        }
        if result["coverBase64"] == nil, let fallback = smallestB64 {
            result["coverBase64"] = fallback
        }

        return result
    }

    private static func extractWaveGradientColors(from image: UIImage) -> (top: String, mid: String, bottom: String) {
        let defaultColors = ("#FF9EBB", "#FB7299", "#D9467E")
        let sampled = renderSquareImage(image, side: 24)
        guard let cgImage = sampled.cgImage else { return defaultColors }

        let sampleSide = 24
        let bytesPerPixel = 4
        let bytesPerRow = sampleSide * bytesPerPixel
        var rawBytes = [UInt8](repeating: 0, count: sampleSide * sampleSide * bytesPerPixel)

        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let context = CGContext(
            data: &rawBytes,
            width: sampleSide,
            height: sampleSide,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        ) else {
            return defaultColors
        }

        context.interpolationQuality = .medium
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: sampleSide, height: sampleSide))

        let bucketCount = 12
        var bucketWeights = [CGFloat](repeating: 0, count: bucketCount)
        var bucketR = [CGFloat](repeating: 0, count: bucketCount)
        var bucketG = [CGFloat](repeating: 0, count: bucketCount)
        var bucketB = [CGFloat](repeating: 0, count: bucketCount)

        var fallbackWeight: CGFloat = 0
        var fallbackR: CGFloat = 0
        var fallbackG: CGFloat = 0
        var fallbackB: CGFloat = 0

        for y in 0..<sampleSide {
            let cy = abs(CGFloat(y) - CGFloat(sampleSide - 1) * 0.5) / (CGFloat(sampleSide) * 0.5)
            for x in 0..<sampleSide {
                let cx = abs(CGFloat(x) - CGFloat(sampleSide - 1) * 0.5) / (CGFloat(sampleSide) * 0.5)
                let offset = (y * sampleSide + x) * bytesPerPixel
                let r = CGFloat(rawBytes[offset]) / 255.0
                let g = CGFloat(rawBytes[offset + 1]) / 255.0
                let b = CGFloat(rawBytes[offset + 2]) / 255.0

                var h: CGFloat = 0
                var s: CGFloat = 0
                var v: CGFloat = 0
                UIColor(red: r, green: g, blue: b, alpha: 1.0)
                    .getHue(&h, saturation: &s, brightness: &v, alpha: nil)

                if v < 0.15 { continue }
                let centerBoost: CGFloat = (cx < 0.65 && cy < 0.65) ? 1.25 : 0.9

                if v > 0.20 && v < 0.95 {
                    let w = (0.2 + s) * v * centerBoost
                    fallbackWeight += w
                    fallbackR += r * w
                    fallbackG += g * w
                    fallbackB += b * w
                }

                if s < 0.14 || (v > 0.94 && s < 0.22) { continue }

                let vibranceWeight = pow(s, 1.35) * sqrt(v) * centerBoost
                let bin = min(bucketCount - 1, max(0, Int(floor(h * CGFloat(bucketCount)))))
                bucketWeights[bin] += vibranceWeight
                bucketR[bin] += r * vibranceWeight
                bucketG[bin] += g * vibranceWeight
                bucketB[bin] += b * vibranceWeight
            }
        }

        var bestBin = -1
        var bestWeight: CGFloat = 0
        for i in 0..<bucketCount {
            if bucketWeights[i] > bestWeight {
                bestWeight = bucketWeights[i]
                bestBin = i
            }
        }

        var baseHue: CGFloat = 0.95
        var baseSat: CGFloat = 0.68
        var baseBri: CGFloat = 0.95

        if bestBin >= 0 && bestWeight > 0.05 {
            let avgR = bucketR[bestBin] / bestWeight
            let avgG = bucketG[bestBin] / bestWeight
            let avgB = bucketB[bestBin] / bestWeight
            UIColor(red: avgR, green: avgG, blue: avgB, alpha: 1.0)
                .getHue(&baseHue, saturation: &baseSat, brightness: &baseBri, alpha: nil)
        } else if fallbackWeight > 0.05 {
            let avgR = fallbackR / fallbackWeight
            let avgG = fallbackG / fallbackWeight
            let avgB = fallbackB / fallbackWeight
            UIColor(red: avgR, green: avgG, blue: avgB, alpha: 1.0)
                .getHue(&baseHue, saturation: &baseSat, brightness: &baseBri, alpha: nil)
        } else {
            return defaultColors
        }

        let midSat = min(max(baseSat * 1.18, 0.66), 0.96)
        let midBri = min(max(baseBri * 1.12, 0.86), 0.98)

        let topHue = fmod(baseHue + 1.0 - 0.045, 1.0)
        let topSat = min(max(midSat * 0.66, 0.42), 0.82)
        let topBri = min(max(midBri * 1.10, 0.96), 1.0)

        let botHue = fmod(baseHue + 0.055, 1.0)
        let botSat = min(max(midSat * 1.10, 0.78), 1.0)
        let botBri = min(max(midBri * 0.74, 0.62), 0.84)

        let topColor = UIColor(hue: topHue, saturation: topSat, brightness: topBri, alpha: 1.0)
        let midColor = UIColor(hue: baseHue, saturation: midSat, brightness: midBri, alpha: 1.0)
        let botColor = UIColor(hue: botHue, saturation: botSat, brightness: botBri, alpha: 1.0)

        return (
            top: hexString(from: topColor),
            mid: hexString(from: midColor),
            bottom: hexString(from: botColor)
        )
    }

    private static func hexString(from color: UIColor) -> String {
        var r: CGFloat = 0.98
        var g: CGFloat = 0.45
        var b: CGFloat = 0.60
        color.getRed(&r, green: &g, blue: &b, alpha: nil)
        let ri = min(255, max(0, Int(round(r * 255.0))))
        let gi = min(255, max(0, Int(round(g * 255.0))))
        let bi = min(255, max(0, Int(round(b * 255.0))))
        return String(format: "#%02X%02X%02X", ri, gi, bi)
    }

    private static func renderSquareImage(_ source: UIImage, side: CGFloat) -> UIImage {
        let targetSize = CGSize(width: side, height: side)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1.0
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        return renderer.image { _ in
            UIColor(white: 0.14, alpha: 1.0).setFill()
            UIRectFill(CGRect(origin: .zero, size: targetSize))
            let srcSize = source.size
            guard srcSize.width > 0, srcSize.height > 0 else { return }
            let scale = max(side / srcSize.width, side / srcSize.height)
            let drawW = srcSize.width * scale
            let drawH = srcSize.height * scale
            let drawRect = CGRect(
                x: (side - drawW) * 0.5,
                y: (side - drawH) * 0.5,
                width: drawW,
                height: drawH
            )
            source.draw(in: drawRect)
        }
    }

    private static func fnv1aHex(_ text: String) -> String {
        var hash: UInt64 = 0xcbf29ce484222325
        for byte in text.utf8 {
            hash ^= UInt64(byte)
            hash &*= 0x100000001b3
        }
        return String(format: "%016llx", hash)
    }

    private static func pruneOldCovers(in directory: URL, keepCount: Int) {
        guard let urls = try? FileManager.default.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: [.contentModificationDateKey],
            options: [.skipsHiddenFiles]
        ), urls.count > keepCount else {
            return
        }
        let sorted = urls.sorted { a, b in
            let da = (try? a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let db = (try? b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return da > db
        }
        for stale in sorted.dropFirst(keepCount) {
            try? FileManager.default.removeItem(at: stale)
        }
    }
}

private final class SleepTimerAfterTrackCoordinator {
    static let shared = SleepTimerAfterTrackCoordinator()

    private let lock = NSLock()
    private var endTimeMs: Double?
    private var finishTrack: Bool = false
    private var waitingForTrackEnd: Bool = false
    private var suppressNextTrackStart: Bool = false
    private var timer: Timer?
    private var suppressResetWorkItem: DispatchWorkItem?
    private var generation: Int = 0

    func setAfterTrack(durationMs: Double) {
        OrpheusPlayerManager.shared.cancelSleepTimer()

        if durationMs <= 0 {
            cancel()
            return
        }

        let targetEndMs = Date().timeIntervalSince1970 * 1000.0 + durationMs
        let currentGen: Int
        lock.lock()
        generation += 1
        currentGen = generation
        endTimeMs = targetEndMs
        finishTrack = true
        waitingForTrackEnd = false
        suppressNextTrackStart = false
        let oldTimer = timer
        timer = nil
        let oldReset = suppressResetWorkItem
        suppressResetWorkItem = nil
        lock.unlock()

        oldReset?.cancel()
        DispatchQueue.main.async { [weak self] in
            oldTimer?.invalidate()
            guard let self else { return }
            let newTimer = Timer.scheduledTimer(withTimeInterval: durationMs / 1000.0, repeats: false) { [weak self] _ in
                self?.handleTimerFired(expectedGeneration: currentGen)
            }
            self.lock.lock()
            if self.generation == currentGen {
                self.timer = newTimer
                self.lock.unlock()
            } else {
                self.lock.unlock()
                newTimer.invalidate()
            }
        }
    }

    func cancel() {
        lock.lock()
        generation += 1
        endTimeMs = nil
        finishTrack = false
        waitingForTrackEnd = false
        suppressNextTrackStart = false
        let oldTimer = timer
        timer = nil
        let oldReset = suppressResetWorkItem
        suppressResetWorkItem = nil
        lock.unlock()

        oldReset?.cancel()
        DispatchQueue.main.async {
            oldTimer?.invalidate()
        }
    }

    func onUserPlaybackAction() {
        lock.lock()
        suppressNextTrackStart = false
        let oldReset = suppressResetWorkItem
        suppressResetWorkItem = nil
        lock.unlock()
        oldReset?.cancel()
    }

    func onTrackFinished() {
        var resetItem: DispatchWorkItem?
        var oldReset: DispatchWorkItem?

        lock.lock()
        if waitingForTrackEnd {
            generation += 1
            endTimeMs = nil
            finishTrack = false
            waitingForTrackEnd = false
            suppressNextTrackStart = true
            let oldTimer = timer
            timer = nil
            oldReset = suppressResetWorkItem
            let item = DispatchWorkItem { [weak self] in
                guard let self else { return }
                self.lock.lock()
                self.suppressNextTrackStart = false
                self.suppressResetWorkItem = nil
                self.lock.unlock()
            }
            suppressResetWorkItem = item
            resetItem = item
            lock.unlock()

            oldReset?.cancel()
            DispatchQueue.main.async {
                oldTimer?.invalidate()
                OrpheusPlayerManager.shared.pause()
            }
            if let resetItem {
                DispatchQueue.main.asyncAfter(deadline: .now() + 8.0, execute: resetItem)
            }
        } else {
            lock.unlock()
        }
    }

    func onTrackStarted() {
        var shouldPause = false
        var newReset: DispatchWorkItem?
        var oldReset: DispatchWorkItem?

        lock.lock()
        if suppressNextTrackStart {
            oldReset = suppressResetWorkItem
            let item = DispatchWorkItem { [weak self] in
                guard let self else { return }
                self.lock.lock()
                self.suppressNextTrackStart = false
                self.suppressResetWorkItem = nil
                self.lock.unlock()
            }
            suppressResetWorkItem = item
            newReset = item
            shouldPause = true
        }
        lock.unlock()

        oldReset?.cancel()
        if shouldPause {
            DispatchQueue.main.async {
                OrpheusPlayerManager.shared.pause()
            }
            if let newReset {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: newReset)
            }
        }
    }

    func onIsPlayingChanged(_ isPlaying: Bool) {
        guard isPlaying else { return }
        var shouldPause = false
        var newReset: DispatchWorkItem?
        var oldReset: DispatchWorkItem?

        lock.lock()
        if suppressNextTrackStart {
            oldReset = suppressResetWorkItem
            let item = DispatchWorkItem { [weak self] in
                guard let self else { return }
                self.lock.lock()
                self.suppressNextTrackStart = false
                self.suppressResetWorkItem = nil
                self.lock.unlock()
            }
            suppressResetWorkItem = item
            newReset = item
            shouldPause = true
        }
        lock.unlock()

        oldReset?.cancel()
        if shouldPause {
            DispatchQueue.main.async {
                OrpheusPlayerManager.shared.pause()
            }
            if let newReset {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: newReset)
            }
        }
    }

    func onPositionTick() {
        var expiredGen: Int?
        let nowMs = Date().timeIntervalSince1970 * 1000.0
        lock.lock()
        if finishTrack && !waitingForTrackEnd, let end = endTimeMs, end <= nowMs {
            expiredGen = generation
        }
        lock.unlock()

        if let expiredGen {
            handleTimerFired(expectedGeneration: expiredGen)
        }
    }

    func currentEndTimeMs() -> Double? {
        lock.lock()
        defer { lock.unlock() }
        if let endTimeMs, endTimeMs > Date().timeIntervalSince1970 * 1000.0 {
            return endTimeMs
        }
        return nil
    }

    func getState() -> [String: Any]? {
        lock.lock()
        let end = endTimeMs
        let finish = finishTrack
        let waiting = waitingForTrackEnd
        lock.unlock()

        if waiting {
            return [
                "endAt": NSNull(),
                "finishTrack": true,
                "waiting": true
            ]
        }

        if let end, end > Date().timeIntervalSince1970 * 1000.0 {
            return [
                "endAt": end,
                "finishTrack": finish,
                "waiting": false
            ]
        }

        if let legacyEnd = OrpheusPlayerManager.shared.getSleepTimerEndTime() {
            return [
                "endAt": legacyEnd,
                "finishTrack": false,
                "waiting": false
            ]
        }

        return nil
    }

    private func handleTimerFired(expectedGeneration: Int) {
        let isCurrentlyPlaying = OrpheusPlayerManager.shared.isPlaying()
        var shouldPauseNow = false

        lock.lock()
        guard generation == expectedGeneration else {
            lock.unlock()
            return
        }
        timer = nil
        if isCurrentlyPlaying {
            endTimeMs = nil
            finishTrack = true
            waitingForTrackEnd = true
        } else {
            endTimeMs = nil
            finishTrack = false
            waitingForTrackEnd = false
            shouldPauseNow = true
        }
        lock.unlock()

        if shouldPauseNow {
            DispatchQueue.main.async {
                OrpheusPlayerManager.shared.pause()
            }
        }
    }
}

public class ExpoOrpheusModule: Module {

    private func setupEventListeners() {
        let manager = OrpheusPlayerManager.shared

        manager.onPlaybackStateChanged = { [weak self] state in
            self?.sendEvent("onPlaybackStateChanged", ["state": state.rawValue])
        }

        manager.onTrackStarted = { [weak self] trackId, reason in
            SleepTimerAfterTrackCoordinator.shared.onTrackStarted()
            self?.sendEvent("onTrackStarted", [
                "trackId": trackId,
                "reason": reason.rawValue
            ])
        }

        manager.onPositionUpdate = { [weak self] position, duration, buffered in
            SleepTimerAfterTrackCoordinator.shared.onPositionTick()
            self?.sendEvent("onPositionUpdate", [
                "position": position,
                "duration": duration,
                "buffered": buffered
            ])
        }

        OrpheusDownloadManager.shared.onDownloadUpdated = { [weak self] task in
            self?.sendEvent("onDownloadUpdated", [
                "id": task.id,
                "state": task.state.rawValue,
                "percentDownloaded": task.percentDownloaded,
                "bytesDownloaded": task.bytesDownloaded,
                "contentLength": task.contentLength
            ])
        }

        manager.onTrackFinished = { [weak self] trackId, finalPosition, duration in
            SleepTimerAfterTrackCoordinator.shared.onTrackFinished()
            self?.sendEvent("onTrackFinished", [
                "trackId": trackId,
                "finalPosition": finalPosition,
                "duration": duration
            ])
        }

        manager.onPlayerError = { [weak self] errorMsg in
            self?.sendEvent("onPlayerError", ["platform": "ios", "error": errorMsg])
        }

        manager.onIsPlayingChanged = { [weak self] isPlaying in
            SleepTimerAfterTrackCoordinator.shared.onIsPlayingChanged(isPlaying)
            self?.sendEvent("onIsPlayingChanged", ["status": isPlaying])
        }

        EqualizerDsp.shared.onSettingsChanged = { [weak self] settings in
            self?.sendEvent("onEqualizerChanged", settings)
        }

        AudioQualityManager.shared.onAudioQualityChanged = { [weak self] info in
            self?.sendEvent("onAudioQualityChanged", info)
        }

        manager.onQueueChanged = { [weak self] in
            self?.sendEvent("onQueueChanged", [:])
        }
    }

    public func definition() -> ModuleDefinition {
        Name("Orpheus")


        Events(
            "onPlaybackStateChanged",
            "onPlayerError",
            "onPositionUpdate",
            "onIsPlayingChanged",
            "onDownloadUpdated",
            "onPlaybackSpeedChanged",
            "onSpectrumVisualizerError",
            "onSpectrumVisualizerEnabledChanged",
            "onAudioQualityChanged",
            "onEqualizerChanged",
            "onControllerConnectFailed",
            "onHeadlessEvent",
            "onTrackStarted",
            "onTrackFinished",
            "onQueueChanged"
        )

        OnCreate {
            MMKV.initialize(rootDir: nil)
            self.setupEventListeners()
        }

        // MARK: - Preferences

        Property("preferredBilibiliCdn")
            .get { GeneralStorage.shared.preferredBilibiliCdn }
            .set { GeneralStorage.shared.preferredBilibiliCdn = $0 }

        Property("preferredAudioQuality")
            .get { AudioQualityManager.shared.preferredQuality }
            .set { (quality: String) in
                AudioQualityManager.shared.preferredQuality = quality
            }

        Property("isEqualizerEnabled")
            .get { EqualizerDsp.shared.isEnabled }
            .set { (enabled: Bool) in
                EqualizerDsp.shared.setEnabled(enabled)
                OrpheusPlayerManager.shared.refreshAudioTapForCurrentItem()
            }

        Property("restorePlaybackPositionEnabled")
            .get { GeneralStorage.shared.isRestoreEnabled }
            .set { GeneralStorage.shared.isRestoreEnabled = $0 }

        Property("loudnessNormalizationEnabled")
            .get { GeneralStorage.shared.isLoudnessNormalizationEnabled }
            .set { GeneralStorage.shared.isLoudnessNormalizationEnabled = $0 }

        Property("autoplayOnStartEnabled")
            .get { GeneralStorage.shared.isAutoplayOnStartEnabled }
            .set { GeneralStorage.shared.isAutoplayOnStartEnabled = $0 }

        Property("isSpectrumVisualizerEnabled")
            .get { GeneralStorage.shared.isSpectrumVisualizerEnabled }
            .set {
                GeneralStorage.shared.isSpectrumVisualizerEnabled = $0
                self.sendEvent("onSpectrumVisualizerEnabledChanged", ["enabled": $0])
            }

    // MARK: - Getters

    AsyncFunction("getPosition") { () -> Double in
        return OrpheusPlayerManager.shared.getPosition()
    }

    AsyncFunction("getDuration") { () -> Double in
        return OrpheusPlayerManager.shared.getDuration()
    }

    AsyncFunction("getBuffered") { () -> Double in
        return OrpheusPlayerManager.shared.getBufferedPosition()
    }

    AsyncFunction("getIsPlaying") { () -> Bool in
        return OrpheusPlayerManager.shared.isPlaying()
    }

    AsyncFunction("getCurrentIndex") { () -> Int in
        return OrpheusPlayerManager.shared.getCurrentIndex()
    }

    AsyncFunction("getCurrentTrack") { () -> Track? in
        return OrpheusPlayerManager.shared.getCurrentTrack()
    }

    AsyncFunction("getQueue") { () -> [Track] in
        return OrpheusPlayerManager.shared.getQueue()
    }

    AsyncFunction("getIndexTrack") { (index: Int) -> Track? in
        return OrpheusPlayerManager.shared.getTrack(at: index)
    }

    AsyncFunction("getPlaybackSpeed") { () -> Double in
        return Double(OrpheusPlayerManager.shared.getPlaybackSpeed())
    }

    AsyncFunction("getRepeatMode") { () -> Int in
        return OrpheusPlayerManager.shared.repeatMode.rawValue
    }

    AsyncFunction("getAdjacentTracks") { () -> [String: Track?] in
        return OrpheusPlayerManager.shared.getAdjacentTracks()
    }

    AsyncFunction("getShuffleMode") { () -> Bool in
        return OrpheusPlayerManager.shared.shuffleMode
    }

    // MARK: - Controls

    AsyncFunction("play") {
        SleepTimerAfterTrackCoordinator.shared.onUserPlaybackAction()
        OrpheusPlayerManager.shared.play()
    }
    AsyncFunction("pause") {
        OrpheusPlayerManager.shared.pause()
    }

    AsyncFunction("skipToNext") {
        SleepTimerAfterTrackCoordinator.shared.onUserPlaybackAction()
        OrpheusPlayerManager.shared.playNext()
    }

    AsyncFunction("skipToPrevious") {
        SleepTimerAfterTrackCoordinator.shared.onUserPlaybackAction()
        OrpheusPlayerManager.shared.skipToPrevious()
    }

    AsyncFunction("skipToNextGroup") { () -> Bool in
        SleepTimerAfterTrackCoordinator.shared.onUserPlaybackAction()
        return OrpheusQueueManager.skipToNextGroupGlobal()
    }

    AsyncFunction("skipToPreviousGroup") { () -> Bool in
        SleepTimerAfterTrackCoordinator.shared.onUserPlaybackAction()
        return OrpheusQueueManager.skipToPreviousGroupGlobal()
    }

    AsyncFunction("seekTo") { (seconds: Double) in
        OrpheusPlayerManager.shared.seek(to: seconds)
    }

    AsyncFunction("skipTo") { (index: Int) in
        SleepTimerAfterTrackCoordinator.shared.onUserPlaybackAction()
        OrpheusPlayerManager.shared.skipTo(index: index)
    }

    AsyncFunction("addToEnd") { (tracks: [Track], startFromId: String?, clearQueue: Bool) in
        OrpheusPlayerManager.shared.addToEnd(tracks: tracks, startFromId: startFromId, clearQueue: clearQueue)
    }

    AsyncFunction("playNext") { (track: Track) in
        OrpheusPlayerManager.shared.addToNext(track: track)
    }

    AsyncFunction("removeTrack") { (index: Int) in
        OrpheusPlayerManager.shared.removeTrack(at: index)
    }

    AsyncFunction("moveTrack") { (fromIndex: Int, toIndex: Int) in
        OrpheusPlayerManager.shared.moveTrack(fromIndex: fromIndex, toIndex: toIndex)
    }

    AsyncFunction("clear") {
         SleepTimerAfterTrackCoordinator.shared.cancel()
         OrpheusPlayerManager.shared.clearQueue()
    }

    AsyncFunction("reverseRemainingQueue") {
        OrpheusPlayerManager.shared.reverseRemainingQueue()
    }

    AsyncFunction("setQueueGroupingEnabled") { (enabled: Bool) in
        OrpheusQueueManager.setGroupingEnabledGlobal(enabled)
    }

    AsyncFunction("getQueueGroupingEnabled") { () -> Bool in
        return OrpheusQueueManager.isQueueGroupingEnabled
    }

    AsyncFunction("setIntraGroupShuffleEnabled") { (enabled: Bool) in
        OrpheusQueueManager.setIntraGroupShuffleEnabledGlobal(enabled)
    }

    AsyncFunction("getIntraGroupShuffleEnabled") { () -> Bool in
        return OrpheusQueueManager.isIntraGroupShuffleEnabled
    }

    AsyncFunction("groupQueueTracks") { (indices: [Int], groupTitle: String) -> String in
        let normalizedTitle = groupTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        return OrpheusQueueManager.groupTracksGlobal(at: indices, title: normalizedTitle.isEmpty ? nil : normalizedTitle)
    }

    AsyncFunction("ungroupQueueTracks") { (groupId: String) in
        OrpheusQueueManager.ungroupTracksGlobal(groupId: groupId)
    }

    AsyncFunction("ungroupQueueIndices") { (indices: [Int]) in
        OrpheusQueueManager.ungroupIndicesGlobal(at: indices)
    }

    AsyncFunction("renameQueueGroup") { (groupId: String, groupTitle: String) in
        OrpheusQueueManager.renameGroupGlobal(groupId: groupId, title: groupTitle)
    }

    AsyncFunction("setPlaybackSpeed") { (speed: Double) in
        OrpheusPlayerManager.shared.setPlaybackSpeed(Float(speed))
    }

    Function("setAppVolume") { (volume: Double) in
        OrpheusPlayerManager.shared.setAppVolume(Float(volume))
    }

    Function("getAppVolume") { () -> Double in
        return Double(OrpheusPlayerManager.shared.getAppVolume())
    }

    Function("getScreenBrightness") { () -> Double in
        return SystemControlHelper.shared.getScreenBrightness()
    }

    Function("setScreenBrightness") { (value: Double) in
        SystemControlHelper.shared.setScreenBrightness(value)
    }

    Function("getSystemVolume") { () -> Double in
        return SystemControlHelper.shared.getSystemVolume()
    }

    Function("setSystemVolume") { (value: Double) in
        SystemControlHelper.shared.setSystemVolume(value)
    }

    Function("syncTelemetry") {
        // iOS telemetry sync no-op
    }

    Function("isSpectrumPassthrough") { () -> Bool in
        return false
    }

    AsyncFunction("getCurrentAudioQuality") { () -> [String: Any]? in
        return AudioQualityManager.shared.getCurrentAudioQuality()
    }

    AsyncFunction("reloadCurrentTrackForQualityChange") { () -> [String: Any] in
        return OrpheusPlayerManager.shared.reloadCurrentTrackForQualityChange()
    }

    AsyncFunction("getDolbySupport") { () -> [String: Any] in
        return AudioQualityManager.shared.getDolbySupport()
    }

    AsyncFunction("getAudioDebugInfo") { () -> [[String: Any]] in
        let mgr = OrpheusPlayerManager.shared
        return AudioQualityManager.shared.getAudioDebugInfo(
            positionSec: mgr.getPosition(),
            durationSec: mgr.getDuration(),
            bufferedSec: mgr.getBufferedPosition(),
            isPlaying: mgr.isPlaying(),
            speed: mgr.getPlaybackSpeed()
        )
    }

    AsyncFunction("getEqualizerSettings") { () -> [String: Any] in
        return EqualizerDsp.shared.getSettings()
    }

    AsyncFunction("setEqualizerEnabled") { (enabled: Bool) -> [String: Any] in
        let settings = EqualizerDsp.shared.setEnabled(enabled)
        OrpheusPlayerManager.shared.refreshAudioTapForCurrentItem()
        return settings
    }

    AsyncFunction("applyEqualizerPreset") { (presetId: String, preampDb: Double, gainsDb: [Double]) -> [String: Any] in
        return EqualizerDsp.shared.applyPreset(presetId: presetId, preampDb: preampDb, gainsDb: gainsDb)
    }

    AsyncFunction("clearEqualizerActivePreset") { (presetId: String) -> [String: Any] in
        return EqualizerDsp.shared.clearActivePreset(ifMatches: presetId)
    }

    AsyncFunction("setEqualizerBandGain") { (bandIndex: Int, gainDb: Double) -> [String: Any] in
        return EqualizerDsp.shared.setBandGain(bandIndex: bandIndex, gainDb: gainDb)
    }

    AsyncFunction("setEqualizerPreamp") { (preampDb: Double) -> [String: Any] in
        return EqualizerDsp.shared.setPreamp(preampDb)
    }

    AsyncFunction("setEqualizerLimiterEnabled") { (enabled: Bool) -> [String: Any] in
        return EqualizerDsp.shared.setLimiterEnabled(enabled)
    }

    AsyncFunction("resetEqualizer") { () -> [String: Any] in
        return EqualizerDsp.shared.reset()
    }

    AsyncFunction("getCustomEqualizerPresetsJson") { () -> String in
        return EqualizerDsp.shared.getCustomPresetsJson()
    }

    AsyncFunction("setCustomEqualizerPresetsJson") { (presetsJson: String) in
        EqualizerDsp.shared.setCustomPresetsJson(presetsJson)
    }

    Function("setBilibiliCookie") { (cookie: String) in
        BilibiliApi.shared.setCookie(cookie)
    }

    Function("setShuffleMode") { (enabled: Bool) in
        OrpheusPlayerManager.shared.setExecuteShuffleMode(enabled)
    }

    Function("setRepeatMode") { (mode: Int) in
        if let repeatMode = RepeatMode(rawValue: mode) {
            OrpheusPlayerManager.shared.setExecuteRepeatMode(repeatMode)
        }
    }

    Function("setSleepTimer") { (durationMs: Double) in
        SleepTimerAfterTrackCoordinator.shared.cancel()
        OrpheusPlayerManager.shared.setSleepTimer(durationMs: durationMs)
    }

    AsyncFunction("setSleepTimerAfterTrack") { (durationMs: Double) in
        SleepTimerAfterTrackCoordinator.shared.setAfterTrack(durationMs: durationMs)
    }

    Function("getSleepTimerEndTime") { () -> Double? in
        return SleepTimerAfterTrackCoordinator.shared.currentEndTimeMs()
            ?? OrpheusPlayerManager.shared.getSleepTimerEndTime()
    }

    AsyncFunction("getSleepTimerState") { () -> [String: Any]? in
        return SleepTimerAfterTrackCoordinator.shared.getState()
    }

    Function("cancelSleepTimer") {
        SleepTimerAfterTrackCoordinator.shared.cancel()
        OrpheusPlayerManager.shared.cancelSleepTimer()
    }

    // MARK: - Downloads

    Function("downloadTrack") { (track: Track) in
        OrpheusDownloadManager.shared.downloadTrack(track: track)
    }

    Function("multiDownload") { (tracks: [Track]) in
        OrpheusDownloadManager.shared.multiDownload(tracks: tracks)
    }

    Function("resumeDownload") { (id: String) in
        OrpheusDownloadManager.shared.resumeDownload(id: id)
    }

    Function("retryDownload") { (track: Track) in
        OrpheusDownloadManager.shared.downloadTrack(track: track)
    }

    Function("setDownloadAudioOnly") { (audioOnly: Bool) in
        OrpheusDownloadManager.shared.setDownloadAudioOnly(audioOnly)
    }

    Function("setDownloadMaxParallelTasks") { (_: Int) in
        // iOS download concurrency is currently managed by URLSession.
    }

    Function("removeDownload") { (id: String) in
        OrpheusDownloadManager.shared.removeDownload(id: id)
    }

    Function("removeDownloads") { (ids: [String]) in
        for id in ids {
            OrpheusDownloadManager.shared.removeDownload(id: id)
        }
    }

    Function("removeAllDownloads") {
        OrpheusDownloadManager.shared.removeAllDownloads()
    }

    Function("getDownloads") { () -> [DownloadTask] in
        return OrpheusDownloadManager.shared.getDownloads()
    }

    Function("getCompletedDownloadTasks") { () -> [DownloadTask] in
        return OrpheusDownloadManager.shared.getCompletedTasks()
    }

    Function("getDownloadStatusByIds") { (ids: [String]) -> [String: Int] in
        return OrpheusDownloadManager.shared.getDownloadStatusByIds(ids: ids)
    }

    Function("clearUncompletedDownloadTasks") {
        OrpheusDownloadManager.shared.clearUncompletedTasks()
    }

    Function("getUncompletedDownloadTasks") { () -> [DownloadTask] in
         return OrpheusDownloadManager.shared.getUncompletedTasks()
    }

    AsyncFunction("checkOverlayPermission") { () -> Bool in
        return false
    }

    AsyncFunction("requestOverlayPermission") {
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("showDesktopLyrics") {
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("hideDesktopLyrics") {
         throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("setDesktopLyricsSuppressed") { (_: Bool) in
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("clearOverlays") {
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("setLyricsInternal") { (_: String, _: [String]) in
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("setDesktopLyricsInternal") { (lyricsJson: String) in
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("setStatusBarLyricsInternal") { (lyricsJson: String) in
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("prepareLiveActivityCover") { (coverUrl: String, promise: Promise) in
        LiveActivityCoverHelper.shared.prepareCover(rawUrl: coverUrl) { result in
            promise.resolve(result)
        }
    }

    AsyncFunction("getICloudBackupStatus") { (promise: Promise) in
        OrpheusICloudBackupManager.shared.getStatus { status in
            promise.resolve(status)
        }
    }

    AsyncFunction("pickICloudBackupFolder") { (promise: Promise) in
        let presenter = self.appContext?.utilities?.currentViewController()
        OrpheusICloudBackupManager.shared.pickFolder(
            from: presenter,
            completion: { result in
                promise.resolve(result)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }.runOnQueue(.main)

    AsyncFunction("setICloudBackupFolderUri") { (uri: String, promise: Promise) in
        OrpheusICloudBackupManager.shared.setFolderUri(
            uri,
            completion: { result in
                promise.resolve(result)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }

    Function("clearICloudBackupFolder") { () -> Bool in
        return OrpheusICloudBackupManager.shared.clearFolder()
    }

    AsyncFunction("listICloudBackups") { (promise: Promise) in
        OrpheusICloudBackupManager.shared.listBackups(
            completion: { entries in
                promise.resolve(entries)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }

    AsyncFunction("uploadBackupToICloud") { (localFileUri: String, fileName: String, promise: Promise) in
        OrpheusICloudBackupManager.shared.uploadBackup(
            localFileUri: localFileUri,
            fileName: fileName,
            completion: { entry in
                promise.resolve(entry)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }

    AsyncFunction("downloadICloudBackupToCache") { (fileName: String, promise: Promise) in
        OrpheusICloudBackupManager.shared.downloadBackupToCache(
            fileName: fileName,
            completion: { uri in
                promise.resolve(uri)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }

    AsyncFunction("deleteICloudBackup") { (fileName: String, promise: Promise) in
        OrpheusICloudBackupManager.shared.deleteBackup(
            fileName: fileName,
            completion: { deleted in
                promise.resolve(deleted)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }

    AsyncFunction("exportBackupToICloudFiles") { (localFileUri: String, fileName: String, promise: Promise) in
        let presenter = self.appContext?.utilities?.currentViewController()
        OrpheusICloudBackupManager.shared.exportBackupFile(
            localFileUri: localFileUri,
            fileName: fileName,
            from: presenter,
            completion: { result in
                promise.resolve(result)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }.runOnQueue(.main)

    AsyncFunction("importBackupFromICloudFiles") { (promise: Promise) in
        let presenter = self.appContext?.utilities?.currentViewController()
        OrpheusICloudBackupManager.shared.importBackupFile(
            from: presenter,
            completion: { result in
                promise.resolve(result)
            },
            onError: { error in
                promise.reject(error)
            }
        )
    }.runOnQueue(.main)

    AsyncFunction("pickPhotoFromLibrary") { (promise: Promise) in
        let presenter = self.appContext?.utilities?.currentViewController()
        PhotoPickerHelper.shared.pickSingleImage(from: presenter) { uri in
            if let uri = uri {
                promise.resolve(uri)
            } else {
                promise.resolve()
            }
        }
    }.runOnQueue(.main)

    AsyncFunction("debugTriggerError") {
        throw NSError(domain: "Orpheus", code: 1, userInfo: [NSLocalizedDescriptionKey: "Platform not supported"])
    }

    AsyncFunction("getNativeTabBarPillFrame") { (promise: Promise) in
        Task { @MainActor in
            promise.resolve(Self.resolveNativeTabBarPillFrame())
        }
    }

    Function("updateSpectrumData") { (destination: TypedArray) in
        let count = destination.length
        // Get the unsafe pointer to valid memory
        let pointer = destination.getUnsafeMutablePointer(Float32.self)

        if let ptr = pointer {
            AudioSpectrumAnalyzer.shared.fillSpectrumData(destination: ptr, count: count)
        }
    }

  }

  @MainActor
  private static func findVisibleTabBar(in root: UIView) -> UITabBar? {
      if let tabBar = root as? UITabBar, !tabBar.isHidden, tabBar.alpha > 0.01, tabBar.bounds.width > 100 {
          return tabBar
      }
      for subview in root.subviews {
          if let found = findVisibleTabBar(in: subview) {
              return found
          }
      }
      return nil
  }

  @MainActor
  private static func isTabBarInteracting(in root: UIView, depth: Int) -> Bool {
      if depth > 6 { return false }
      if depth == 0 {
          let t = root.transform
          if abs(t.a - 1.0) > 0.02 || abs(t.d - 1.0) > 0.02 {
              return true
          }
      }
      if let control = root as? UIControl, control.isTracking || control.isHighlighted {
          return true
      }
      if let recognizers = root.gestureRecognizers {
          for gr in recognizers {
              if gr.state == .began || gr.state == .changed {
                  return true
              }
          }
      }
      for subview in root.subviews {
          if subview.isHidden || subview.alpha <= 0.01 { continue }
          if isTabBarInteracting(in: subview, depth: depth + 1) {
              return true
          }
      }
      return false
  }

  private static func isExcludedLiquidGlassClass(_ className: String) -> Bool {
      let excludedTokens = ["Shadow", "Glow", "Aura", "Portal", "Lens", "Selection", "Indicator", "Highlight"]
      for token in excludedTokens where className.contains(token) {
          return true
      }
      return false
  }

  @MainActor
  private static func findLiquidGlassPillFrame(
      in root: UIView,
      window: UIWindow,
      depth: Int,
      buttonUnion: CGRect?,
      best: inout (rect: CGRect, score: CGFloat)?
  ) {
      if depth > 9 { return }
      let winWidth = window.bounds.width
      let winHeight = window.bounds.height

      for subview in root.subviews {
          if subview.isHidden || subview.alpha <= 0.01 { continue }
          let className = NSStringFromClass(type(of: subview))
          if !isExcludedLiquidGlassClass(className) {
              let rect = subview.convert(subview.bounds, to: window)
              let sublayerCorner = subview.layer.sublayers?.reduce(CGFloat(0)) { max($0, $1.cornerRadius) } ?? 0
              let maxCorner = max(subview.layer.cornerRadius, sublayerCorner)
              let centerOffset = abs(rect.midX - winWidth / 2.0)
              let isGlassView = (subview is UIVisualEffectView)
                  || className.contains("Glass")
                  || className.contains("Platter")
              let hasPillCorner = maxCorner >= rect.height * 0.36

              if rect.width >= 140,
                 rect.width <= winWidth - 20,
                 rect.height >= 34,
                 rect.height <= 74,
                 rect.width >= rect.height * 2.1,
                 rect.minY > winHeight * 0.5,
                 centerOffset <= 60,
                 (hasPillCorner || isGlassView) {
                  let isClipped = subview.clipsToBounds || subview.layer.masksToBounds
                  let isExactCapsuleCorner = abs(maxCorner - rect.height / 2.0) <= 4.0
                  let visualBonus: CGFloat = ((subview is UIVisualEffectView) ? 40.0 : 0.0)
                      + (isClipped ? 24.0 : 0.0)
                      + (isExactCapsuleCorner ? 20.0 : 0.0)
                      + (isGlassView ? 12.0 : 0.0)

                  if let union = buttonUnion {
                      let encloses = rect.minX <= union.minX + 4.0
                          && rect.maxX >= union.maxX - 4.0
                          && rect.minY <= union.minY + 4.0
                          && rect.maxY >= union.maxY - 4.0
                      let notBloated = rect.width <= union.width + 44.0
                          && rect.height <= union.height + 24.0
                      if encloses && notBloated {
                          let excessW = max(0, rect.width - union.width)
                          let excessH = max(0, rect.height - union.height)
                          let score = visualBonus - excessW * 2.0 - excessH * 3.0 - centerOffset * 2.0
                          if best == nil || score > best!.score {
                              best = (rect: rect, score: score)
                          }
                      }
                  } else {
                      let areaPenalty = (rect.width * rect.height) * 0.002
                      let score = visualBonus - areaPenalty - centerOffset * 2.0
                      if best == nil || score > best!.score {
                          best = (rect: rect, score: score)
                      }
                  }
              }
          }
          findLiquidGlassPillFrame(in: subview, window: window, depth: depth + 1, buttonUnion: buttonUnion, best: &best)
      }
  }

  @MainActor
  private static func collectTabBarButtonUnion(in root: UIView, window: UIWindow, depth: Int, unionRect: inout CGRect?) {
      if depth > 9 { return }
      let winWidth = window.bounds.width
      for subview in root.subviews {
          if subview.isHidden || subview.alpha <= 0.01 { continue }
          let className = NSStringFromClass(type(of: subview))
          let isButtonLike = (subview is UIControl)
              || className.contains("TabBarButton")
              || className.contains("TabButton")
              || className.contains("TabBarItem")
              || className.contains("PlatterItem")
          let rect = subview.convert(subview.bounds, to: window)
          if isButtonLike
              && rect.width >= 26
              && rect.width <= winWidth * 0.45
              && rect.height >= 24
              && rect.height <= 74 {
              unionRect = unionRect.map { $0.union(rect) } ?? rect
          } else {
              collectTabBarButtonUnion(in: subview, window: window, depth: depth + 1, unionRect: &unionRect)
          }
      }
  }

  @MainActor
  private static func resolveNativeTabBarPillFrame() -> [String: Double]? {
      let window = UIApplication.shared.connectedScenes
          .compactMap { $0 as? UIWindowScene }
          .flatMap { $0.windows }
          .first { $0.isKeyWindow }
          ?? UIApplication.shared.connectedScenes
              .compactMap { $0 as? UIWindowScene }
              .flatMap { $0.windows }
              .first
      guard let window else { return nil }
      guard let tabBar = findVisibleTabBar(in: window) else { return nil }
      if isTabBarInteracting(in: tabBar, depth: 0) { return nil }

      var buttonUnion: CGRect?
      collectTabBarButtonUnion(in: tabBar, window: window, depth: 0, unionRect: &buttonUnion)

      var best: (rect: CGRect, score: CGFloat)?
      findLiquidGlassPillFrame(in: tabBar, window: window, depth: 0, buttonUnion: buttonUnion, best: &best)

      let pillRect: CGRect
      if let found = best?.rect {
          pillRect = found
      } else if let union = buttonUnion {
          pillRect = union.insetBy(dx: -4, dy: -2)
      } else {
          return nil
      }

      let winHeight = window.bounds.height
      return [
          "x": Double(pillRect.origin.x),
          "y": Double(pillRect.origin.y),
          "width": Double(pillRect.size.width),
          "height": Double(pillRect.size.height),
          "bottom": Double(max(0, winHeight - pillRect.maxY)),
      ]
  }
}
