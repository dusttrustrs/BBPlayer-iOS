import Foundation
import AVFoundation

// MARK: - Shared HTTP/2 Streaming Session Pool

/// 全局复用的 HTTP/2 URLSession 连接池，支持流式数据回调与 256 KB 预取缓存共享 TCP/TLS 连接。
final class OrpheusHttpStreamPool: NSObject, URLSessionDataDelegate {
    static let shared = OrpheusHttpStreamPool()

    private let lock = NSLock()
    private var handlers: [Int: Handler] = [:]
    private let delegateQueue: OperationQueue
    private(set) var session: URLSession!

    struct Handler {
        let onResponse: (URLResponse) -> Void
        let onData: (Data) -> Void
        let onComplete: (Error?) -> Void
    }

    private override init() {
        let queue = OperationQueue()
        queue.name = "com.bbplayer.orpheus.ffmpeg.http"
        queue.maxConcurrentOperationCount = 4
        queue.qualityOfService = .userInitiated
        self.delegateQueue = queue

        let config = URLSessionConfiguration.default
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        config.timeoutIntervalForRequest = 10.0
        config.timeoutIntervalForResource = 600.0
        config.httpMaximumConnectionsPerHost = 6
        config.waitsForConnectivity = false

        super.init()
        self.session = URLSession(configuration: config, delegate: self, delegateQueue: queue)
    }

    func startDataTask(
        request: URLRequest,
        onResponse: @escaping (URLResponse) -> Void,
        onData: @escaping (Data) -> Void,
        onComplete: @escaping (Error?) -> Void
    ) -> URLSessionDataTask {
        let task = session.dataTask(with: request)
        lock.lock()
        handlers[task.taskIdentifier] = Handler(onResponse: onResponse, onData: onData, onComplete: onComplete)
        lock.unlock()
        task.resume()
        return task
    }

    func removeHandler(for taskId: Int) {
        lock.lock()
        handlers.removeValue(forKey: taskId)
        lock.unlock()
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        lock.lock()
        let handler = handlers[dataTask.taskIdentifier]
        lock.unlock()
        handler?.onResponse(response)
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        lock.lock()
        let handler = handlers[dataTask.taskIdentifier]
        lock.unlock()
        handler?.onData(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        lock.lock()
        let handler = handlers.removeValue(forKey: task.taskIdentifier)
        lock.unlock()
        handler?.onComplete(error)
    }
}

// MARK: - Next/Prev Track Stream & 256 KB Head Prefetcher

/// 队列相邻曲目静默预解析与头部 256 KB 内存预取器，实现接近 Android ExoPlayer 的毫秒级切歌体验。
final class OrpheusStreamPrefetcher {
    static let shared = OrpheusStreamPrefetcher()

    struct Entry {
        let key: String
        let resolved: AudioQualityManager.ResolvedStream
        let headers: [String: String]
        let createdAt: TimeInterval
        var headData: Data?
        var totalLength: Int64
    }

    private let lock = NSLock()
    private var entries: [String: Entry] = [:]
    private var lruOrder: [String] = []
    private var inFlightKeys = Set<String>()
    private let maxEntries = 8
    private let ttlSeconds: TimeInterval = 25 * 60 // B站音频流链接有效约 1~2 小时，保守缓存 25 分钟
    private let prefetchByteCount: Int = 256 * 1024

    private init() {}

    static func cacheKey(bvid: String, cid: String, quality: String) -> String {
        return "\(bvid)|\(cid)|\(quality)"
    }

    func clearAll() {
        lock.lock()
        entries.removeAll()
        lruOrder.removeAll()
        inFlightKeys.removeAll()
        lock.unlock()
    }

    func getEntry(bvid: String, cid: String) -> Entry? {
        let key = Self.cacheKey(bvid: bvid, cid: cid, quality: AudioQualityManager.shared.preferredQuality)
        let now = Date().timeIntervalSince1970
        lock.lock()
        defer { lock.unlock() }
        guard let entry = entries[key] else { return nil }
        if now - entry.createdAt > ttlSeconds {
            entries.removeValue(forKey: key)
            lruOrder.removeAll { $0 == key }
            return nil
        }
        return entry
    }

    func invalidate(bvid: String, cid: String) {
        let key = Self.cacheKey(bvid: bvid, cid: cid, quality: AudioQualityManager.shared.preferredQuality)
        lock.lock()
        entries.removeValue(forKey: key)
        lruOrder.removeAll { $0 == key }
        lock.unlock()
    }

    func prefetchTracks(_ tracks: [Track]) {
        for track in tracks {
            prefetchTrack(track)
        }
    }

    private func prefetchTrack(_ track: Track) {
        guard track.url.starts(with: "orpheus://bilibili") else { return }
        if OrpheusDownloadManager.shared.getDownloadedFileUrl(id: track.id) != nil { return }
        guard let uri = URL(string: track.url),
              let components = URLComponents(url: uri, resolvingAgainstBaseURL: false),
              let bvid = components.queryItems?.first(where: { $0.name == "bvid" })?.value else {
            return
        }
        let cid = components.queryItems?.first(where: { $0.name == "cid" })?.value
        if let cid = cid, !cid.isEmpty {
            prefetchBilibili(bvid: bvid, cid: cid, trackId: track.id)
        } else {
            BilibiliApi.shared.getPageList(bvid: bvid) { [weak self] result in
                if case .success(let cidInt) = result {
                    self?.prefetchBilibili(bvid: bvid, cid: String(cidInt), trackId: track.id)
                }
            }
        }
    }

    private func prefetchBilibili(bvid: String, cid: String, trackId: String) {
        let quality = AudioQualityManager.shared.preferredQuality
        let key = Self.cacheKey(bvid: bvid, cid: cid, quality: quality)
        let now = Date().timeIntervalSince1970

        lock.lock()
        if let existing = entries[key], now - existing.createdAt <= ttlSeconds {
            lock.unlock()
            return
        }
        if inFlightKeys.contains(key) {
            lock.unlock()
            return
        }
        inFlightKeys.insert(key)
        lock.unlock()

        BilibiliApi.shared.getPlayUrlWithQuality(bvid: bvid, cid: cid, trackId: trackId, updateLiveState: false) { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .success(let resolved):
                let headers: [String: String] = [
                    "Referer": "https://www.bilibili.com/",
                    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                ]
                let entry = Entry(
                    key: key,
                    resolved: resolved,
                    headers: headers,
                    createdAt: Date().timeIntervalSince1970,
                    headData: nil,
                    totalLength: -1
                )
                self.storeEntry(entry)
                self.prefetchHeadBytes(for: key, urlString: resolved.url, headers: headers)
            case .failure:
                self.lock.lock()
                self.inFlightKeys.remove(key)
                self.lock.unlock()
            }
        }
    }

    private func storeEntry(_ entry: Entry) {
        lock.lock()
        entries[entry.key] = entry
        lruOrder.removeAll { $0 == entry.key }
        lruOrder.append(entry.key)
        while lruOrder.count > maxEntries {
            let evicted = lruOrder.removeFirst()
            entries.removeValue(forKey: evicted)
        }
        lock.unlock()
    }

    private func prefetchHeadBytes(for key: String, urlString: String, headers: [String: String]) {
        guard let url = URL(string: urlString) else {
            lock.lock()
            inFlightKeys.remove(key)
            lock.unlock()
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 6.0
        for (k, v) in headers {
            request.setValue(v, forHTTPHeaderField: k)
        }
        request.setValue("bytes=0-\(prefetchByteCount - 1)", forHTTPHeaderField: "Range")

        var collected = Data()
        collected.reserveCapacity(prefetchByteCount)
        var detectedTotal: Int64 = -1
        var httpOk = false

        _ = OrpheusHttpStreamPool.shared.startDataTask(
            request: request,
            onResponse: { response in
                if let http = response as? HTTPURLResponse {
                    httpOk = (200...299).contains(http.statusCode)
                    detectedTotal = Self.parseTotalLength(from: http)
                }
            },
            onData: { chunk in
                guard httpOk else { return }
                if collected.count < self.prefetchByteCount {
                    let remain = self.prefetchByteCount - collected.count
                    if chunk.count <= remain {
                        collected.append(chunk)
                    } else {
                        collected.append(chunk.prefix(remain))
                    }
                }
            },
            onComplete: { [weak self] error in
                guard let self = self else { return }
                self.lock.lock()
                self.inFlightKeys.remove(key)
                if error == nil, httpOk, !collected.isEmpty, var existing = self.entries[key] {
                    existing.headData = collected
                    if detectedTotal > 0 {
                        existing.totalLength = detectedTotal
                    }
                    self.entries[key] = existing
                }
                self.lock.unlock()
            }
        )
    }

    static func parseTotalLength(from response: HTTPURLResponse) -> Int64 {
        for (k, v) in response.allHeaderFields {
            guard let keyStr = k as? String, keyStr.lowercased() == "content-range",
                  let valStr = v as? String else { continue }
            if let slashIdx = valStr.lastIndex(of: "/") {
                let totalPart = valStr[valStr.index(after: slashIdx)...].trimmingCharacters(in: .whitespaces)
                if let total = Int64(totalPart), total > 0 {
                    return total
                }
            }
        }
        if response.statusCode == 200, response.expectedContentLength > 0 {
            return response.expectedContentLength
        }
        return -1
    }
}

// MARK: - Custom AVIO Byte Stream Source (Local File + Sliding HTTP/2 Buffer)

/// 为 FFmpeg AVIOContext 提供字节流读取与 Range 随机定位。
/// - 本地文件直接走 POSIX FileHandle 零延迟读取；
/// - 远程 HTTP/2 流优先零拷贝消费 256 KB 预取缓存，同时后台无缝续传后续字节。
final class OrpheusHttpStreamSource {
    private let url: URL
    private let headers: [String: String]
    private let isLocalFile: Bool

    // Local file state
    private let fileLock = NSLock()
    private var fileHandle: FileHandle?
    private var localFileSize: Int64 = -1

    // Remote HTTP state
    private let condition = NSCondition()
    private var buffer = Data()
    private var bufferOrigin: Int64 = 0
    private var readPosition: Int64 = 0
    private var streamCursor: Int64 = 0
    private var discardBeforeAppend: Int64 = 0
    private var remoteTotalLength: Int64 = -1
    private var streamEOF: Bool = false
    private var streamError: Error? = nil
    private var isCancelled: Bool = false
    private var activeTask: URLSessionDataTask? = nil
    private var activeGeneration: UInt64 = 0

    // 控制内存上限（<= 12 MB 自动丢弃已消费的早期历史字节；常规 3~5 分钟歌曲可整首驻留内存实现 0ms 拖动）
    private let maxMemoryBytes: Int = 12 * 1024 * 1024
    private let keepBehindBytes: Int = 1024 * 1024

    init(url: URL, headers: [String: String]?, prefetchedData: Data?, totalLength: Int64) throws {
        self.url = url
        self.headers = headers ?? [:]
        self.isLocalFile = url.isFileURL

        if isLocalFile {
            let handle = try FileHandle(forReadingFrom: url)
            self.fileHandle = handle
            let attrs = try? FileManager.default.attributesOfItem(atPath: url.path)
            if let size = (attrs?[.size] as? NSNumber)?.int64Value {
                self.localFileSize = size
            }
        } else {
            self.remoteTotalLength = totalLength
            if let prefetched = prefetchedData, !prefetched.isEmpty {
                self.buffer = prefetched
                self.bufferOrigin = 0
                self.streamCursor = Int64(prefetched.count)
                if totalLength > 0 && Int64(prefetched.count) >= totalLength {
                    self.streamEOF = true
                } else {
                    startHttpStreamLocked(from: Int64(prefetched.count))
                }
            } else {
                startHttpStreamLocked(from: 0)
            }
        }
    }

    deinit {
        cancel()
    }

    var totalLength: Int64 {
        if isLocalFile {
            return localFileSize
        }
        condition.lock()
        defer { condition.unlock() }
        return remoteTotalLength
    }

    var bufferedEndOffset: Int64 {
        if isLocalFile {
            return localFileSize
        }
        condition.lock()
        defer { condition.unlock() }
        return bufferOrigin + Int64(buffer.count)
    }

    func cancel() {
        if isLocalFile {
            fileLock.lock()
            if let handle = fileHandle {
                try? handle.close()
                fileHandle = nil
            }
            fileLock.unlock()
            return
        }

        condition.lock()
        isCancelled = true
        activeGeneration &+= 1
        let task = activeTask
        activeTask = nil
        condition.broadcast()
        condition.unlock()

        if let task = task {
            OrpheusHttpStreamPool.shared.removeHandler(for: task.taskIdentifier)
            task.cancel()
        }
    }

    func read(into dest: UnsafeMutablePointer<UInt8>, maxLength: Int) -> Int {
        guard maxLength > 0 else { return 0 }
        if isLocalFile {
            fileLock.lock()
            defer { fileLock.unlock() }
            guard let handle = fileHandle else { return 0 }
            let data = handle.readData(ofLength: maxLength)
            if data.isEmpty { return 0 }
            data.copyBytes(to: dest, count: data.count)
            return data.count
        }

        condition.lock()
        defer { condition.unlock() }

        while !isCancelled {
            let bufEnd = bufferOrigin + Int64(buffer.count)
            if readPosition >= bufferOrigin && readPosition < bufEnd {
                let relStart = Int(readPosition - bufferOrigin)
                let avail = buffer.count - relStart
                let toCopy = min(avail, maxLength)
                buffer.withUnsafeBytes { raw in
                    if let base = raw.baseAddress {
                        memcpy(dest, base.advanced(by: relStart), toCopy)
                    }
                }
                readPosition += Int64(toCopy)
                trimOldBufferLocked()
                return toCopy
            }

            if streamEOF || streamError != nil {
                return 0
            }

            // 如果还没有活跃下载任务，从当前位置恢复拉流
            if activeTask == nil {
                startHttpStreamLocked(from: readPosition)
            }

            // 最多单次等待 8 秒，避免无响应连接永久卡死解码线程
            let signaled = condition.wait(until: Date(timeIntervalSinceNow: 8.0))
            if !signaled && !isCancelled {
                let bufEndAfter = bufferOrigin + Int64(buffer.count)
                if readPosition >= bufEndAfter {
                    return 0
                }
            }
        }
        return 0
    }

    func seek(offset: Int64, whence: Int32) -> Int64 {
        if isLocalFile {
            fileLock.lock()
            defer { fileLock.unlock() }
            guard let handle = fileHandle else { return -1 }
            let target: Int64
            switch whence {
            case SEEK_SET: target = offset
            case SEEK_CUR: target = Int64(handle.offsetInFile) + offset
            case SEEK_END:
                guard localFileSize >= 0 else { return -1 }
                target = localFileSize + offset
            default: return -1
            }
            guard target >= 0 else { return -1 }
            handle.seek(toFileOffset: UInt64(target))
            return target
        }

        condition.lock()
        defer { condition.unlock() }
        guard !isCancelled else { return -1 }

        let target: Int64
        switch whence {
        case SEEK_SET:
            target = offset
        case SEEK_CUR:
            target = readPosition + offset
        case SEEK_END:
            guard remoteTotalLength > 0 else { return -1 }
            target = remoteTotalLength + offset
        default:
            return -1
        }
        guard target >= 0 else { return -1 }
        if remoteTotalLength > 0 && target > remoteTotalLength {
            return -1
        }

        let bufEnd = bufferOrigin + Int64(buffer.count)
        // 命中内存缓存窗口，0ms 瞬时定位！
        if target >= bufferOrigin && target <= bufEnd {
            readPosition = target
            return target
        }

        // 若目标仅领先当前流尾部 128 KB 以内且流仍在下载，可等待顺序到达以节省重新建连开销
        if target > bufEnd && (target - bufEnd) <= 128 * 1024 && activeTask != nil && !streamEOF {
            readPosition = target
            return target
        }

        // 跨越缓存窗口：取消旧请求并发起精确 HTTP Range 请求
        cancelActiveTaskLocked()
        buffer.removeAll(keepingCapacity: true)
        bufferOrigin = target
        readPosition = target
        streamCursor = target
        streamEOF = false
        streamError = nil
        startHttpStreamLocked(from: target)
        return target
    }

    private func trimOldBufferLocked() {
        guard buffer.count > maxMemoryBytes else { return }
        let safeCut = readPosition - Int64(keepBehindBytes)
        if safeCut > bufferOrigin {
            let dropCount = Int(min(safeCut - bufferOrigin, Int64(buffer.count)))
            if dropCount > 0 {
                buffer.removeSubrange(0..<dropCount)
                bufferOrigin += Int64(dropCount)
            }
        }
    }

    private func cancelActiveTaskLocked() {
        activeGeneration &+= 1
        if let task = activeTask {
            activeTask = nil
            OrpheusHttpStreamPool.shared.removeHandler(for: task.taskIdentifier)
            task.cancel()
        }
    }

    private func startHttpStreamLocked(from startOffset: Int64) {
        cancelActiveTaskLocked()
        guard !isCancelled else { return }

        let gen = activeGeneration
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 10.0
        for (k, v) in headers {
            request.setValue(v, forHTTPHeaderField: k)
        }
        if startOffset > 0 {
            request.setValue("bytes=\(startOffset)-", forHTTPHeaderField: "Range")
        }

        discardBeforeAppend = 0
        streamEOF = false
        streamError = nil

        let task = OrpheusHttpStreamPool.shared.startDataTask(
            request: request,
            onResponse: { [weak self] response in
                guard let self = self else { return }
                self.condition.lock()
                defer { self.condition.unlock() }
                guard !self.isCancelled, self.activeGeneration == gen else { return }
                if let http = response as? HTTPURLResponse {
                    if !(200...299).contains(http.statusCode) {
                        self.streamError = NSError(
                            domain: "OrpheusHttpStream",
                            code: http.statusCode,
                            userInfo: [NSLocalizedDescriptionKey: "HTTP \(http.statusCode)"]
                        )
                        self.condition.broadcast()
                        return
                    }
                    let parsedTotal = OrpheusStreamPrefetcher.parseTotalLength(from: http)
                    if parsedTotal > 0 {
                        self.remoteTotalLength = parsedTotal
                    }
                    // 若服务端忽略 Range 返回 200 全量流，自动跳过前面已读偏移
                    if startOffset > 0 && http.statusCode == 200 {
                        self.discardBeforeAppend = startOffset
                    }
                }
            },
            onData: { [weak self] chunk in
                guard let self = self, !chunk.isEmpty else { return }
                self.condition.lock()
                defer { self.condition.unlock() }
                guard !self.isCancelled, self.activeGeneration == gen else { return }

                var slice = chunk
                if self.discardBeforeAppend > 0 {
                    if Int64(slice.count) <= self.discardBeforeAppend {
                        self.discardBeforeAppend -= Int64(slice.count)
                        return
                    } else {
                        slice = slice.dropFirst(Int(self.discardBeforeAppend))
                        self.discardBeforeAppend = 0
                    }
                }
                guard !slice.isEmpty else { return }
                self.buffer.append(slice)
                self.streamCursor += Int64(slice.count)
                self.trimOldBufferLocked()
                self.condition.broadcast()
            },
            onComplete: { [weak self] error in
                guard let self = self else { return }
                self.condition.lock()
                defer { self.condition.unlock() }
                guard self.activeGeneration == gen else { return }
                self.activeTask = nil
                if let error = error {
                    if (error as NSError).code != NSURLErrorCancelled {
                        self.streamError = error
                    }
                } else {
                    self.streamEOF = true
                    if self.remoteTotalLength <= 0 {
                        self.remoteTotalLength = self.bufferOrigin + Int64(self.buffer.count)
                    }
                }
                self.condition.broadcast()
            }
        )
        activeTask = task
    }
}

// MARK: - FFmpeg + AVAudioEngine Low-Latency Soft-Decode Player

/// 基于 FFmpeg 7.1 软解 + AVAudioEngine 的低延迟 iOS 音频播放引擎。
/// - 首帧约 2048 采样（~46ms）即可立即起播，彻底绕开 AVPlayer 2.5~10s 预缓冲与 DASH `.m4s` 兼容性问题；
/// - 原生支持 AAC / HE-AAC / FLAC / E-AC-3 / AC-3 / MP3 / Opus / Vorbis / ALAC / WAV；
/// - 解码后的 Float32 PCM 直连 EqualizerDsp 10 段均衡器与 AudioSpectrumAnalyzer 实时 FFT 频谱。
final class OrpheusFFmpegPlayer {
    var onReady: ((OrpheusFFmpegStreamInfo) -> Void)?
    var onEnded: (() -> Void)?
    var onFailed: ((String) -> Void)?
    var onPositionTick: (() -> Void)?

    private let stateLock = NSLock()
    private let engineLock = NSRecursiveLock()
    private let decodeQueue = DispatchQueue(label: "com.bbplayer.orpheus.ffmpeg.decode", qos: .userInitiated)

    private let engine = AVAudioEngine()
    private let playerNode = AVAudioPlayerNode()
    private let timePitch = AVAudioUnitTimePitch()
    private var attachedFormat: AVAudioFormat?
    private var isGraphAttached = false

    private var bridge: OrpheusFFmpegBridge?
    private var streamSource: OrpheusHttpStreamSource?
    private var streamInfo: OrpheusFFmpegStreamInfo?

    private var activeGeneration: UInt64 = 0
    private var activeSemaphore: DispatchSemaphore?

    private var wantsPlay: Bool = false
    private var isReady: Bool = false
    private var hasNotifiedEnded: Bool = false
    private var desiredRate: Float = 1.0
    private var desiredVolume: Float = 1.0

    private var playbackBaseSeconds: Double = 0.0
    private var lastKnownPositionSeconds: Double = 0.0
    private var decodedEndSeconds: Double = 0.0
    private var totalDurationSeconds: Double = 0.0
    private var inFlightBuffers: Int = 0
    private var reachedEOF: Bool = false

    private var positionTimer: Timer?
    private let maxInFlightBuffers = 6

    init() {
        engine.attach(playerNode)
        engine.attach(timePitch)
        isGraphAttached = true
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleEngineConfigChange),
            name: .AVAudioEngineConfigurationChange,
            object: engine
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        stop()
    }

    static var isAvailable: Bool {
        return OrpheusFFmpegBridge.isFFmpegAvailable()
    }

    // MARK: - Public Metrics

    var isPlaying: Bool {
        stateLock.lock()
        let playing = wantsPlay && isReady && !hasNotifiedEnded
        stateLock.unlock()
        return playing
    }

    var hasReachedEOF: Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return reachedEOF || hasNotifiedEnded
    }

    var duration: Double {
        stateLock.lock()
        defer { stateLock.unlock() }
        return totalDurationSeconds
    }

    var currentTime: Double {
        stateLock.lock()
        let base = playbackBaseSeconds
        let fallback = lastKnownPositionSeconds
        let dur = totalDurationSeconds
        let ready = isReady
        let playing = wantsPlay
        stateLock.unlock()

        guard ready else { return fallback }

        if playing {
            engineLock.lock()
            let nodeTime = playerNode.lastRenderTime
            let playerTime: AVAudioTime? = (nodeTime != nil && nodeTime!.isSampleTimeValid)
                ? playerNode.playerTime(forNodeTime: nodeTime!)
                : nil
            engineLock.unlock()

            if let pt = playerTime, pt.sampleRate > 0 {
                let elapsed = Double(pt.sampleTime) / pt.sampleRate
                if elapsed.isFinite && elapsed >= 0 {
                    let pos = base + elapsed
                    let clamped = dur > 0 ? min(pos, dur) : pos
                    stateLock.lock()
                    lastKnownPositionSeconds = clamped
                    stateLock.unlock()
                    return clamped
                }
            }
        }
        return fallback
    }

    var bufferedSeconds: Double {
        stateLock.lock()
        let decoded = decodedEndSeconds
        let dur = totalDurationSeconds
        let source = streamSource
        stateLock.unlock()

        if let source = source, dur > 0 {
            let totalBytes = source.totalLength
            let bufBytes = source.bufferedEndOffset
            if totalBytes > 0 && bufBytes > 0 {
                let estimated = min(dur, Double(bufBytes) / Double(totalBytes) * dur)
                return max(decoded, estimated)
            }
        }
        return decoded
    }

    // MARK: - Playback Lifecycle

    func load(
        url: URL,
        headers: [String: String]?,
        prefetchedData: Data? = nil,
        totalLength: Int64 = -1,
        startPosition: Double? = nil,
        rate: Float = 1.0,
        volume: Float = 1.0
    ) {
        stopInternal(clearCallbacks: false)

        stateLock.lock()
        activeGeneration &+= 1
        let gen = activeGeneration
        desiredRate = max(0.25, min(4.0, rate))
        desiredVolume = max(0.0, min(1.0, volume))
        wantsPlay = true
        isReady = false
        hasNotifiedEnded = false
        reachedEOF = false
        inFlightBuffers = 0
        playbackBaseSeconds = max(0.0, startPosition ?? 0.0)
        lastKnownPositionSeconds = playbackBaseSeconds
        decodedEndSeconds = playbackBaseSeconds
        totalDurationSeconds = 0.0
        stateLock.unlock()

        decodeQueue.async { [weak self] in
            guard let self = self, self.isGenerationCurrent(gen) else { return }

            let source: OrpheusHttpStreamSource
            do {
                source = try OrpheusHttpStreamSource(
                    url: url,
                    headers: headers,
                    prefetchedData: prefetchedData,
                    totalLength: totalLength
                )
            } catch {
                self.notifyFailureIfCurrent(gen: gen, message: error.localizedDescription)
                return
            }

            let bridge = OrpheusFFmpegBridge()
            self.stateLock.lock()
            guard self.activeGeneration == gen else {
                self.stateLock.unlock()
                source.cancel()
                bridge.close()
                return
            }
            self.streamSource = source
            self.bridge = bridge
            self.stateLock.unlock()

            let streamInfo: OrpheusFFmpegStreamInfo
            do {
                streamInfo = try bridge.open(
                    readBlock: { buf, maxLen in
                        return source.read(into: buf, maxLength: maxLen)
                    },
                    seekBlock: { offset, whence in
                        return source.seek(offset: offset, whence: whence)
                    },
                    totalLength: source.totalLength
                )
            } catch {
                source.cancel()
                bridge.close()
                self.notifyFailureIfCurrent(gen: gen, message: error.localizedDescription)
                return
            }

            guard self.isGenerationCurrent(gen) else {
                source.cancel()
                bridge.close()
                return
            }

            if let startPos = startPosition, startPos > 0.25 {
                _ = bridge.seek(toSeconds: startPos)
            }

            let sampleRate = streamInfo.sampleRate > 0 ? streamInfo.sampleRate : 44100.0
            EqualizerDsp.shared.prepare(sampleRate: sampleRate, channelCount: 2)
            AudioQualityManager.shared.updateLiveFormat(sampleRate: sampleRate, channelCount: Int(streamInfo.channels))
            AudioQualityManager.shared.setActiveDecoderEngine("ffmpeg", codecName: streamInfo.codecName)

            guard let format = AVAudioFormat(
                commonFormat: .pcmFormatFloat32,
                sampleRate: sampleRate,
                channels: 2,
                interleaved: false
            ) else {
                source.cancel()
                bridge.close()
                self.notifyFailureIfCurrent(gen: gen, message: "Invalid PCM audio format")
                return
            }

            do {
                try self.configureAndStartEngine(format: format)
            } catch {
                source.cancel()
                bridge.close()
                self.notifyFailureIfCurrent(gen: gen, message: "AVAudioEngine start failed: \(error.localizedDescription)")
                return
            }

            let sem = DispatchSemaphore(value: self.maxInFlightBuffers)
            self.stateLock.lock()
            guard self.activeGeneration == gen else {
                self.stateLock.unlock()
                source.cancel()
                bridge.close()
                return
            }
            self.streamInfo = streamInfo
            self.totalDurationSeconds = streamInfo.durationSeconds
            self.activeSemaphore = sem
            self.isReady = true
            let shouldPlayNow = self.wantsPlay
            self.stateLock.unlock()

            if shouldPlayNow {
                self.engineLock.lock()
                self.playerNode.play()
                self.engineLock.unlock()
                self.startPositionTimer()
            }

            DispatchQueue.main.async { [weak self] in
                guard let self = self, self.isGenerationCurrent(gen) else { return }
                self.onReady?(streamInfo)
            }

            self.runDecodeLoop(gen: gen, bridge: bridge, format: format, semaphore: sem)
        }
    }

    func play() {
        stateLock.lock()
        wantsPlay = true
        let ready = isReady
        stateLock.unlock()

        guard ready else { return }
        engineLock.lock()
        if !engine.isRunning {
            try? engine.start()
        }
        if !playerNode.isPlaying {
            playerNode.play()
        }
        engineLock.unlock()
        startPositionTimer()
    }

    func pause() {
        _ = currentTime // 快照当前准确播放时间，防止暂停后回退
        stateLock.lock()
        wantsPlay = false
        stateLock.unlock()

        engineLock.lock()
        if playerNode.isPlaying {
            playerNode.pause()
        }
        engineLock.unlock()
        stopPositionTimer()
    }

    func seek(to seconds: Double, completion: @escaping (Bool) -> Void) {
        let target = max(0.0, seconds)

        stateLock.lock()
        guard let bridge = self.bridge,
              let format = self.attachedFormat,
              isReady else {
            stateLock.unlock()
            completion(false)
            return
        }
        activeGeneration &+= 1
        let gen = activeGeneration
        let oldSem = activeSemaphore
        hasNotifiedEnded = false
        reachedEOF = false
        inFlightBuffers = 0
        playbackBaseSeconds = target
        lastKnownPositionSeconds = target
        decodedEndSeconds = target
        let shouldResume = wantsPlay
        stateLock.unlock()

        // 立即唤醒旧解码循环，让其退出并把 decodeQueue 让给本次 seek
        oldSem?.signal()
        engineLock.lock()
        playerNode.stop()
        engineLock.unlock()

        decodeQueue.async { [weak self] in
            guard let self = self, self.isGenerationCurrent(gen) else {
                DispatchQueue.main.async { completion(false) }
                return
            }

            let ok = bridge.seek(toSeconds: target)
            guard self.isGenerationCurrent(gen) else {
                DispatchQueue.main.async { completion(false) }
                return
            }

            if !ok {
                self.stateLock.lock()
                self.reachedEOF = true
                self.hasNotifiedEnded = true
                self.stateLock.unlock()
                DispatchQueue.main.async {
                    completion(false)
                }
                return
            }

            let newSem = DispatchSemaphore(value: self.maxInFlightBuffers)
            self.stateLock.lock()
            self.activeSemaphore = newSem
            self.inFlightBuffers = 0
            self.reachedEOF = false
            self.playbackBaseSeconds = target
            self.lastKnownPositionSeconds = target
            self.decodedEndSeconds = target
            let resumeNow = self.wantsPlay || shouldResume
            self.stateLock.unlock()

            self.engineLock.lock()
            if !self.engine.isRunning {
                try? self.engine.start()
            }
            if resumeNow {
                self.playerNode.play()
            }
            self.engineLock.unlock()
            if resumeNow {
                self.startPositionTimer()
            }

            DispatchQueue.main.async {
                completion(ok)
            }

            self.runDecodeLoop(gen: gen, bridge: bridge, format: format, semaphore: newSem)
        }
    }

    func setRate(_ rate: Float) {
        let clamped = max(0.25, min(4.0, rate))
        stateLock.lock()
        desiredRate = clamped
        stateLock.unlock()
        engineLock.lock()
        timePitch.rate = clamped
        engineLock.unlock()
    }

    func setVolume(_ volume: Float) {
        let clamped = max(0.0, min(1.0, volume))
        stateLock.lock()
        desiredVolume = clamped
        stateLock.unlock()
        engineLock.lock()
        engine.mainMixerNode.outputVolume = clamped
        engineLock.unlock()
    }

    func stop() {
        stopInternal(clearCallbacks: false)
    }

    // MARK: - Internal Engine & Decode Loop

    private func stopInternal(clearCallbacks: Bool) {
        stopPositionTimer()

        stateLock.lock()
        activeGeneration &+= 1
        wantsPlay = false
        isReady = false
        hasNotifiedEnded = false
        reachedEOF = false
        inFlightBuffers = 0
        let oldSem = activeSemaphore
        activeSemaphore = nil
        let oldBridge = bridge
        bridge = nil
        let oldSource = streamSource
        streamSource = nil
        streamInfo = nil
        if clearCallbacks {
            onReady = nil
            onEnded = nil
            onFailed = nil
            onPositionTick = nil
        }
        stateLock.unlock()

        oldBridge?.abort()
        oldSource?.cancel()
        oldSem?.signal()
        engineLock.lock()
        playerNode.stop()
        engineLock.unlock()

        // 异步关闭 FFmpeg 上下文，确保不在解码线程正在执行时释放 C 结构体
        if let bridgeToClose = oldBridge {
            decodeQueue.async {
                bridgeToClose.close()
            }
        }
    }

    private func isGenerationCurrent(_ gen: UInt64) -> Bool {
        stateLock.lock()
        defer { stateLock.unlock() }
        return activeGeneration == gen
    }

    private func configureAndStartEngine(format: AVAudioFormat) throws {
        engineLock.lock()
        defer { engineLock.unlock() }

        if attachedFormat == nil || abs((attachedFormat?.sampleRate ?? 0) - format.sampleRate) > 1.0 {
            if engine.isRunning {
                engine.stop()
            }
            engine.disconnectNodeOutput(playerNode)
            engine.disconnectNodeOutput(timePitch)
            engine.connect(playerNode, to: timePitch, format: format)
            engine.connect(timePitch, to: engine.mainMixerNode, format: format)
            attachedFormat = format
        }

        stateLock.lock()
        let rate = desiredRate
        let volume = desiredVolume
        stateLock.unlock()

        timePitch.rate = rate
        timePitch.pitch = 0.0
        engine.mainMixerNode.outputVolume = volume

        if !engine.isRunning {
            engine.prepare()
            try engine.start()
        }
    }

    private func runDecodeLoop(
        gen: UInt64,
        bridge: OrpheusFFmpegBridge,
        format: AVAudioFormat,
        semaphore: DispatchSemaphore
    ) {
        let sampleRate = format.sampleRate
        var isFirstBuffer = true

        while isGenerationCurrent(gen) {
            semaphore.wait()
            guard isGenerationCurrent(gen) else { break }

            // 首包仅解码 2048 帧（~46ms）以实现极致秒开，后续每包 4096 帧（~93ms）降低调度开销
            let targetFrames: AVAudioFrameCount = isFirstBuffer ? 2048 : 4096
            guard let pcmBuffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: targetFrames),
                  let channels = pcmBuffer.floatChannelData else {
                semaphore.signal()
                break
            }

            var ptsSeconds: Double = -1.0
            let decoded = bridge.decode(
                left: channels[0],
                right: channels[1],
                maxFrames: Int(targetFrames),
                outPtsSeconds: &ptsSeconds
            )

            guard isGenerationCurrent(gen) else {
                semaphore.signal()
                break
            }

            if decoded > 0 {
                pcmBuffer.frameLength = AVAudioFrameCount(decoded)

                // 1. 直接经过 10 段参数均衡器（零 MTAudioProcessingTap 兼容问题）
                EqualizerDsp.shared.processNonInterleaved(
                    left: channels[0],
                    right: channels[1],
                    frames: decoded,
                    sampleRate: sampleRate
                )

                // 2. 当开启频谱可视化或有实时频谱消费者（如音乐律动圣诞灯带）时推送 FFT 数据
                if GeneralStorage.shared.isSpectrumVisualizerEnabled || AudioSpectrumAnalyzer.shared.isRecentlyConsumed {
                    AudioSpectrumAnalyzer.shared.processMonoFloatSamples(channels[0], count: decoded)
                }

                let chunkDuration = Double(decoded) / sampleRate
                stateLock.lock()
                if isFirstBuffer && ptsSeconds.isFinite && ptsSeconds >= 0 {
                    playbackBaseSeconds = ptsSeconds
                    lastKnownPositionSeconds = ptsSeconds
                    decodedEndSeconds = ptsSeconds + chunkDuration
                } else {
                    decodedEndSeconds = max(decodedEndSeconds + chunkDuration, (ptsSeconds >= 0 ? ptsSeconds + chunkDuration : 0))
                }
                inFlightBuffers += 1
                stateLock.unlock()

                isFirstBuffer = false

                engineLock.lock()
                playerNode.scheduleBuffer(pcmBuffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
                    semaphore.signal()
                    guard let self = self else { return }
                    var shouldNotifyEnd = false
                    self.stateLock.lock()
                    if self.activeGeneration == gen {
                        self.inFlightBuffers = max(0, self.inFlightBuffers - 1)
                        if self.reachedEOF && self.inFlightBuffers == 0 && !self.hasNotifiedEnded {
                            self.hasNotifiedEnded = true
                            shouldNotifyEnd = true
                        }
                    }
                    self.stateLock.unlock()

                    if shouldNotifyEnd {
                        self.stopPositionTimer()
                        DispatchQueue.main.async { [weak self] in
                            self?.onEnded?()
                        }
                    }
                }
                engineLock.unlock()
            } else if decoded == 0 {
                // 正常到达文件末尾，等待剩余在途缓冲播完即触发切歌
                semaphore.signal()
                var immediateEnd = false
                stateLock.lock()
                if activeGeneration == gen {
                    reachedEOF = true
                    if inFlightBuffers == 0 && !hasNotifiedEnded {
                        hasNotifiedEnded = true
                        immediateEnd = true
                    }
                }
                stateLock.unlock()

                if immediateEnd {
                    stopPositionTimer()
                    DispatchQueue.main.async { [weak self] in
                        self?.onEnded?()
                    }
                }
                break
            } else {
                // 读取中断或流错误
                semaphore.signal()
                if isFirstBuffer {
                    notifyFailureIfCurrent(gen: gen, message: "FFmpeg audio decode failed")
                } else {
                    var immediateEnd = false
                    stateLock.lock()
                    if activeGeneration == gen {
                        reachedEOF = true
                        if inFlightBuffers == 0 && !hasNotifiedEnded {
                            hasNotifiedEnded = true
                            immediateEnd = true
                        }
                    }
                    stateLock.unlock()
                    if immediateEnd {
                        stopPositionTimer()
                        DispatchQueue.main.async { [weak self] in
                            self?.onEnded?()
                        }
                    }
                }
                break
            }
        }
    }

    private func notifyFailureIfCurrent(gen: UInt64, message: String) {
        guard isGenerationCurrent(gen) else { return }
        stopPositionTimer()
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.isGenerationCurrent(gen) else { return }
            self.onFailed?(message)
        }
    }

    private func startPositionTimer() {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.positionTimer?.invalidate()
            self.positionTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
                self?.onPositionTick?()
            }
        }
    }

    private func stopPositionTimer() {
        DispatchQueue.main.async { [weak self] in
            self?.positionTimer?.invalidate()
            self?.positionTimer = nil
        }
    }

    @objc private func handleEngineConfigChange() {
        stateLock.lock()
        let shouldResume = wantsPlay && isReady && !hasNotifiedEnded
        let format = attachedFormat
        stateLock.unlock()

        guard shouldResume, let format = format else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            do {
                try self.configureAndStartEngine(format: format)
                self.engineLock.lock()
                if !self.playerNode.isPlaying {
                    self.playerNode.play()
                }
                self.engineLock.unlock()
            } catch {
                // 下一次 play() 时会重新拉起引擎
            }
        }
    }
}
