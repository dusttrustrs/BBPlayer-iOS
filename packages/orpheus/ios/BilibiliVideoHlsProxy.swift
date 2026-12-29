import Foundation
import Network
import UIKit

/// ISO BMFF (`ftyp` + `moov` + `sidx`) 轻量解析器。
/// 将 B 站 DASH 分段 MP4 (.m4s) 暴露为本地 HLS v7 Byte-Range 播放列表，
/// 避免 AVPlayer 在开播与 seek 时扫描整段 40+ 分钟的远程文件。
struct Fmp4SidxIndex {
    static let indexLimit = 2 * 1024 * 1024

    struct Segment {
        let start: UInt64
        let bytes: UInt64
        let ticks: UInt32
    }

    enum ProbeResult {
        case more
        case unsupported
        case ready(Fmp4SidxIndex)
    }

    let initBytes: UInt64
    let timescale: UInt32
    let segments: [Segment]

    private static func readUInt16BE(_ data: Data, offset: Int) -> UInt16? {
        guard offset >= 0, offset + 2 <= data.count else { return nil }
        let base = data.startIndex + offset
        return (UInt16(data[base]) << 8) | UInt16(data[base + 1])
    }

    private static func readUInt32BE(_ data: Data, offset: Int) -> UInt32? {
        guard offset >= 0, offset + 4 <= data.count else { return nil }
        let base = data.startIndex + offset
        return (UInt32(data[base]) << 24)
            | (UInt32(data[base + 1]) << 16)
            | (UInt32(data[base + 2]) << 8)
            | UInt32(data[base + 3])
    }

    private static func readUInt64BE(_ data: Data, offset: Int) -> UInt64? {
        guard let hi = readUInt32BE(data, offset: offset),
              let lo = readUInt32BE(data, offset: offset + 4) else {
            return nil
        }
        return (UInt64(hi) << 32) | UInt64(lo)
    }

    private static func boxType(_ data: Data, offset: Int) -> String? {
        guard offset >= 0, offset + 4 <= data.count else { return nil }
        let base = data.startIndex + offset
        return String(bytes: data[base..<(base + 4)], encoding: .ascii)
    }

    static func probe(bytes: Data, total: UInt64) -> ProbeResult {
        var at = 0
        var initEnd: UInt64 = 0
        var seenFtyp = false

        while at + 8 <= bytes.count {
            guard let small = readUInt32BE(bytes, offset: at),
                  let kind = boxType(bytes, offset: at + 4) else {
                return .more
            }

            let boxSize: UInt64
            let headerSize: Int
            if small == 1 {
                guard let extended = readUInt64BE(bytes, offset: at + 8) else {
                    return .more
                }
                boxSize = extended
                headerSize = 16
            } else {
                boxSize = UInt64(small)
                headerSize = 8
            }

            if boxSize < UInt64(headerSize) || boxSize > total || boxSize > UInt64(indexLimit) {
                return .unsupported
            }
            guard let sizeInt = Int(exactly: boxSize) else {
                return .unsupported
            }
            let (end, overflow) = at.addingReportingOverflow(sizeInt)
            if overflow || end > indexLimit {
                return .unsupported
            }
            if end > bytes.count {
                return .more
            }

            if kind == "ftyp" {
                seenFtyp = true
            } else if kind == "moov" {
                initEnd = UInt64(end)
            } else if kind == "mdat" || kind == "moof" {
                return .unsupported
            } else if kind == "sidx" {
                guard seenFtyp, initEnd > 0 else { return .unsupported }
                let payloadOffset = at + headerSize
                let payloadLen = end - payloadOffset
                guard payloadLen >= 24 else { return .unsupported }
                let version = bytes[bytes.startIndex + payloadOffset]
                guard let timescale = readUInt32BE(bytes, offset: payloadOffset + 8), timescale > 0 else {
                    return .unsupported
                }

                let firstOffset: UInt64?
                let countOffset: Int
                if version == 0 {
                    firstOffset = readUInt32BE(bytes, offset: payloadOffset + 16).map(UInt64.init)
                    countOffset = 22
                } else if version == 1 {
                    firstOffset = readUInt64BE(bytes, offset: payloadOffset + 20)
                    countOffset = 30
                } else {
                    return .unsupported
                }

                guard let offsetVal = firstOffset,
                      let countU16 = readUInt16BE(bytes, offset: payloadOffset + countOffset) else {
                    return .unsupported
                }
                let count = Int(countU16)
                guard count > 0, payloadLen == countOffset + 2 + count * 12 else {
                    return .unsupported
                }

                let (initialCursor, cursorOverflow) = UInt64(end).addingReportingOverflow(offsetVal)
                if cursorOverflow {
                    return .unsupported
                }

                var cursor = initialCursor
                var segments: [Segment] = []
                segments.reserveCapacity(count)

                for i in 0..<count {
                    let entryOffset = payloadOffset + countOffset + 2 + i * 12
                    guard let word = readUInt32BE(bytes, offset: entryOffset),
                          let ticks = readUInt32BE(bytes, offset: entryOffset + 4) else {
                        return .unsupported
                    }
                    let length = UInt64(word & 0x7FFF_FFFF)
                    // 拒绝层级 sidx 或空分片
                    if (word & 0x8000_0000) != 0 || length == 0 || ticks == 0 {
                        return .unsupported
                    }
                    let (next, nextOverflow) = cursor.addingReportingOverflow(length)
                    if nextOverflow || next > total {
                        return .unsupported
                    }
                    segments.append(Segment(start: cursor, bytes: length, ticks: ticks))
                    cursor = next
                }

                return .ready(Fmp4SidxIndex(initBytes: initEnd, timescale: timescale, segments: segments))
            }

            at = end
        }

        return bytes.count >= indexLimit ? .unsupported : .more
    }

    func buildHlsPlaylist(mediaUri: String) -> String {
        let scale = Double(timescale)
        let targetDuration = segments.reduce(UInt64(1)) { current, seg in
            let secs = (UInt64(seg.ticks) + UInt64(timescale) - 1) / UInt64(timescale)
            return max(current, secs)
        }
        var lines: [String] = []
        lines.reserveCapacity(segments.count * 3 + 8)
        lines.append("#EXTM3U")
        lines.append("#EXT-X-VERSION:7")
        lines.append("#EXT-X-TARGETDURATION:\(targetDuration)")
        lines.append("#EXT-X-MEDIA-SEQUENCE:0")
        lines.append("#EXT-X-PLAYLIST-TYPE:VOD")
        lines.append("#EXT-X-MAP:URI=\"\(mediaUri)\",BYTERANGE=\"\(initBytes)@0\"")

        for seg in segments {
            let duration = Double(seg.ticks) / scale
            lines.append(String(format: "#EXTINF:%.6f,", duration))
            lines.append("#EXT-X-BYTERANGE:\(seg.bytes)@\(seg.start)")
            lines.append(mediaUri)
        }
        lines.append("#EXT-X-ENDLIST")
        return lines.joined(separator: "\n") + "\n"
    }
}

/// 进程内仅绑定 127.0.0.1 的 B 站 DASH 视频 HLS 代理：
/// - 自动探测并缓存 fMP4 `sidx` 分片索引，暴露为 HLS v7 Byte-Range 播放列表
/// - 将 `#EXT-X-MAP` (ftyp+moov) 命中热内存 0ms 直出
/// - 自动注入 Referer / UA / Cookie 请求头，并支持备用 CDN 透明故障切换
/// - 兼容 iOS 15.1+ 与 Swift 5.9 / 6.3
final class BilibiliVideoHlsProxy: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    static let shared = BilibiliVideoHlsProxy()

    private static let maxEntries = 16
    private static let maxHttpHeaderBytes = 16 * 1024
    private static let defaultInitialProbeEnd = 65_535
    private static let maxInitialProbeEnd = 524_287
    private static let expandProbeSteps = [262_143, 1_048_575, Fmp4SidxIndex.indexLimit - 1]
    private static let entryTtl: TimeInterval = 30 * 60
    private static let maxCachedSegmentTotalBytes = 16 * 1024 * 1024
    private static let maxSingleCachedSegmentBytes = 4 * 1024 * 1024
    private static let prefetchAheadSegmentCount = 2
    private static let maxConcurrentPrefetches = 2

    private let queue = DispatchQueue(label: "com.bbplayer.orpheus.videohlsproxy", qos: .userInitiated)
    private let accessToken = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    private var session: URLSession!

    private var listener: NWListener?
    private var listenerPort: UInt16 = 0
    private var listenerReady = false
    private var listenerWaiters: [(UInt16?) -> Void] = []
    private var needsRestartOnNextRequest = false
    private var foregroundObserver: NSObjectProtocol?
    private var memoryWarningObserver: NSObjectProtocol?

    private struct CachedSegment {
        let key: String
        let entryId: String
        let data: Data
        let totalLength: UInt64
        let start: UInt64
        let end: UInt64
        var lastAccessOrder: UInt64
    }

    private final class StreamEntry {
        let id: String
        let primaryKey: String
        var urls: [URL]
        var headers: [String: String]
        var indexRangeEnd: Int
        var headData = Data()
        var totalLength: UInt64 = 0
        var sidxIndex: Fmp4SidxIndex?
        var probeFailed = false
        var probeInFlight = false
        var probeWaiters: [(Bool) -> Void] = []
        var lastAccessAt: Date = Date()

        init(id: String, primaryKey: String, urls: [URL], headers: [String: String], indexRangeEnd: Int) {
            self.id = id
            self.primaryKey = primaryKey
            self.urls = urls
            self.headers = headers
            self.indexRangeEnd = indexRangeEnd
        }
    }

    private final class DataTaskHandler {
        let onResponse: (URLResponse, @escaping (URLSession.ResponseDisposition) -> Void) -> Void
        let onData: (Data) -> Void
        let onComplete: (Error?) -> Void

        init(
            onResponse: @escaping (URLResponse, @escaping (URLSession.ResponseDisposition) -> Void) -> Void,
            onData: @escaping (Data) -> Void,
            onComplete: @escaping (Error?) -> Void
        ) {
            self.onResponse = onResponse
            self.onData = onData
            self.onComplete = onComplete
        }
    }

    private final class ProbeRangeState: @unchecked Sendable {
        var buffer = Data()
        var isFull200 = false
        var parsedTotal: UInt64
        var failedStatus = false
        var receivedOffset = 0
        var taskRef: URLSessionDataTask?

        init(initialTotal: UInt64) {
            self.parsedTotal = initialTotal
        }
    }

    private final class PrefetchSegmentState: @unchecked Sendable {
        var buffer = Data()
        var isFull200 = false
        var receivedOffset: UInt64 = 0
        var failedStatus = false
        var parsedTotal: UInt64
        var taskRef: URLSessionDataTask?

        init(initialTotal: UInt64) {
            self.parsedTotal = initialTotal
        }
    }

    private final class ConnectionWaitState: @unchecked Sendable {
        var clientClosed = false
    }

    private final class UpstreamTransferState: @unchecked Sendable {
        var clientClosed = false
        var sentHeaders = false
        var isRetryingBackup = false
        var isFull200Slicing = false
        var receivedOffset: UInt64 = 0
        var deliveredBytes: UInt64 = 0
        var expectedSliceLength: UInt64?
        var resolvedTotalLength: UInt64 = 0
        var cacheBuffer: Data?
        var taskRef: URLSessionDataTask?
    }

    private var entriesById: [String: StreamEntry] = [:]
    private var entryIdByPrimaryUrl: [String: String] = [:]
    private var tasksById: [Int: DataTaskHandler] = [:]
    private var segmentCache: [String: CachedSegment] = [:]
    private var segmentCacheTotalBytes = 0
    private var segmentCacheAccessSeq: UInt64 = 0
    private var inFlightPrefetchWaiters: [String: [(Data?) -> Void]] = [:]
    private var inFlightPrefetchTasks: [String: URLSessionDataTask] = [:]

    private override init() {
        super.init()
        let opQueue = OperationQueue()
        opQueue.underlyingQueue = queue
        opQueue.maxConcurrentOperationCount = 1

        let config = URLSessionConfiguration.default
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpMaximumConnectionsPerHost = 8
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 60
        config.waitsForConnectivity = false
        self.session = URLSession(configuration: config, delegate: self, delegateQueue: opQueue)

        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: nil
        ) { [weak self] _ in
            guard let self = self else { return }
            self.queue.async {
                if !self.listenerReady {
                    self.needsRestartOnNextRequest = true
                }
            }
        }

        memoryWarningObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didReceiveMemoryWarningNotification,
            object: nil,
            queue: nil
        ) { [weak self] _ in
            guard let self = self else { return }
            self.queue.async {
                self.clearSegmentCache()
            }
        }
    }

    deinit {
        if let observer = foregroundObserver {
            NotificationCenter.default.removeObserver(observer)
        }
        if let observer = memoryWarningObserver {
            NotificationCenter.default.removeObserver(observer)
        }
        for task in inFlightPrefetchTasks.values {
            task.cancel()
        }
        listener?.cancel()
    }

    // MARK: - Public API

    func prewarm(primaryUrl: URL, backupUrls: [URL], headers: [String: String], indexRangeEnd: Int?) {
        queue.async { [weak self] in
            guard let self = self else { return }
            let entry = self.upsertEntry(
                primaryUrl: primaryUrl,
                backupUrls: backupUrls,
                headers: headers,
                indexRangeEnd: indexRangeEnd
            )
            self.ensureProbed(entry: entry) { _ in }
        }
    }

    func registerAndGetManifestUrl(
        primaryUrl: URL,
        backupUrls: [URL],
        headers: [String: String],
        indexRangeEnd: Int?,
        completion: @escaping (URL?) -> Void
    ) {
        queue.async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async { completion(nil) }
                return
            }
            let entry = self.upsertEntry(
                primaryUrl: primaryUrl,
                backupUrls: backupUrls,
                headers: headers,
                indexRangeEnd: indexRangeEnd
            )
            // 并行启动 sidx 探测与回环监听，减少首帧串行等待
            self.ensureProbed(entry: entry) { _ in }
            self.ensureListenerRunning { [weak self] port in
                guard let self = self, let port = port else {
                    DispatchQueue.main.async { completion(nil) }
                    return
                }
                let url = URL(string: "http://127.0.0.1:\(port)/\(self.accessToken)/\(entry.id)/index.m3u8")
                DispatchQueue.main.async { completion(url) }
            }
        }
    }

    // MARK: - Entry Management

    private func upsertEntry(
        primaryUrl: URL,
        backupUrls: [URL],
        headers: [String: String],
        indexRangeEnd: Int?
    ) -> StreamEntry {
        let now = Date()
        // 清理过期条目
        let expiredIds = entriesById.values
            .filter { now.timeIntervalSince($0.lastAccessAt) > Self.entryTtl && !$0.probeInFlight }
            .map { $0.id }
        for id in expiredIds {
            if let removed = entriesById.removeValue(forKey: id) {
                evictSegmentCache(forEntryId: id)
                if entryIdByPrimaryUrl[removed.primaryKey] == id {
                    entryIdByPrimaryUrl.removeValue(forKey: removed.primaryKey)
                }
            }
        }

        let primaryKey = primaryUrl.absoluteString
        var mergedUrls: [URL] = [primaryUrl]
        var seen = Set<String>([primaryKey])
        for backup in backupUrls {
            let key = backup.absoluteString
            if !seen.contains(key) {
                seen.insert(key)
                mergedUrls.append(backup)
            }
        }
        let normalizedEnd = Self.computeInitialProbeEnd(indexRangeEnd)

        if let existingId = entryIdByPrimaryUrl[primaryKey], let existing = entriesById[existingId] {
            existing.urls = mergedUrls
            existing.headers = headers
            if normalizedEnd > existing.indexRangeEnd {
                existing.indexRangeEnd = normalizedEnd
            }
            existing.lastAccessAt = now
            return existing
        }

        // LRU 淘汰
        while entriesById.count >= Self.maxEntries {
            guard let oldest = entriesById.values
                .filter({ !$0.probeInFlight })
                .min(by: { $0.lastAccessAt < $1.lastAccessAt }) else {
                break
            }
            entriesById.removeValue(forKey: oldest.id)
            evictSegmentCache(forEntryId: oldest.id)
            if entryIdByPrimaryUrl[oldest.primaryKey] == oldest.id {
                entryIdByPrimaryUrl.removeValue(forKey: oldest.primaryKey)
            }
        }

        let id = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        let entry = StreamEntry(
            id: id,
            primaryKey: primaryKey,
            urls: mergedUrls,
            headers: headers,
            indexRangeEnd: normalizedEnd
        )
        entriesById[id] = entry
        entryIdByPrimaryUrl[primaryKey] = id
        return entry
    }

    private static func computeInitialProbeEnd(_ rawEnd: Int?) -> Int {
        guard let raw = rawEnd, raw > 0 else {
            return defaultInitialProbeEnd
        }
        let padded = min(raw + 1024, maxInitialProbeEnd)
        return max(defaultInitialProbeEnd, padded)
    }

    // MARK: - Loopback Listener

    private func ensureListenerRunning(completion: @escaping (UInt16?) -> Void) {
        if listenerReady, !needsRestartOnNextRequest, listenerPort > 0 {
            completion(listenerPort)
            return
        }

        listenerWaiters.append(completion)
        if listener != nil && !needsRestartOnNextRequest {
            return
        }

        needsRestartOnNextRequest = false
        listenerReady = false
        listenerPort = 0
        listener?.cancel()
        listener = nil

        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)

        do {
            let newListener = try NWListener(using: params)
            newListener.stateUpdateHandler = { [weak self] state in
                guard let self = self else { return }
                switch state {
                case .ready:
                    if let port = newListener.port?.rawValue, port > 0 {
                        self.listenerPort = port
                        self.listenerReady = true
                        let waiters = self.listenerWaiters
                        self.listenerWaiters.removeAll()
                        for w in waiters { w(port) }
                    }
                case .failed, .cancelled:
                    if self.listener === newListener {
                        self.listenerReady = false
                        self.listenerPort = 0
                        self.listener = nil
                        let waiters = self.listenerWaiters
                        self.listenerWaiters.removeAll()
                        for w in waiters { w(nil) }
                    }
                default:
                    break
                }
            }
            newListener.newConnectionHandler = { [weak self] connection in
                self?.handleIncomingConnection(connection)
            }
            self.listener = newListener
            newListener.start(queue: queue)
        } catch {
            let waiters = listenerWaiters
            listenerWaiters.removeAll()
            for w in waiters { w(nil) }
        }
    }

    // MARK: - SIDX Probing

    private func ensureProbed(entry: StreamEntry, completion: @escaping (Bool) -> Void) {
        if entry.sidxIndex != nil {
            completion(true)
            return
        }
        if entry.probeFailed {
            completion(false)
            return
        }
        entry.probeWaiters.append(completion)
        if entry.probeInFlight {
            return
        }
        entry.probeInFlight = true
        probeEntryRange(entry: entry, urlIndex: 0, targetEnd: entry.indexRangeEnd, stepIndex: 0)
    }

    private func finishProbe(entry: StreamEntry, success: Bool) {
        entry.probeInFlight = false
        if !success {
            entry.probeFailed = true
        }
        let waiters = entry.probeWaiters
        entry.probeWaiters.removeAll()
        for w in waiters { w(success) }
    }

    private func probeEntryRange(entry: StreamEntry, urlIndex: Int, targetEnd: Int, stepIndex: Int) {
        guard urlIndex < entry.urls.count else {
            finishProbe(entry: entry, success: false)
            return
        }

        let currentCount = entry.headData.count
        let reqStart = urlIndex == 0 ? currentCount : 0
        if reqStart > targetEnd {
            let result = Fmp4SidxIndex.probe(bytes: entry.headData, total: entry.totalLength)
            if case .ready(let index) = result {
                entry.sidxIndex = index
                finishProbe(entry: entry, success: true)
            } else {
                finishProbe(entry: entry, success: false)
            }
            return
        }

        let url = entry.urls[urlIndex]
        var request = makeRequest(url: url, headers: entry.headers)
        request.setValue("bytes=\(reqStart)-\(targetEnd)", forHTTPHeaderField: "Range")

        let state = ProbeRangeState(initialTotal: entry.totalLength)
        let maxNeededBytes = targetEnd - reqStart + 1

        let handler = DataTaskHandler(
            onResponse: { response, disposition in
                if let http = response as? HTTPURLResponse {
                    if http.statusCode >= 400 {
                        state.failedStatus = true
                        disposition(.cancel)
                        return
                    }
                    state.isFull200 = (http.statusCode == 200)
                    if let total = Self.parseTotalLength(from: http), total > 0 {
                        state.parsedTotal = total
                    } else if response.expectedContentLength > 0 {
                        state.parsedTotal = UInt64(response.expectedContentLength)
                    }
                }
                disposition(.allow)
            },
            onData: { chunk in
                if state.isFull200 {
                    let chunkStart = state.receivedOffset
                    let chunkEnd = chunkStart + chunk.count
                    state.receivedOffset = chunkEnd
                    let sliceStart = max(chunkStart, reqStart)
                    let sliceEnd = min(chunkEnd, targetEnd + 1)
                    if sliceEnd > sliceStart {
                        let localStart = chunk.startIndex + (sliceStart - chunkStart)
                        let localEnd = chunk.startIndex + (sliceEnd - chunkStart)
                        state.buffer.append(chunk[localStart..<localEnd])
                    }
                    if state.buffer.count >= maxNeededBytes {
                        state.taskRef?.cancel()
                    }
                } else {
                    let room = maxNeededBytes - state.buffer.count
                    if room > 0 {
                        state.buffer.append(chunk.prefix(room))
                    }
                    if state.buffer.count >= maxNeededBytes {
                        state.taskRef?.cancel()
                    }
                }
            },
            onComplete: { [weak self] error in
                state.taskRef = nil
                guard let self = self else { return }
                let nsErr = error as NSError?
                let wasCancelledForLimit = nsErr?.domain == NSURLErrorDomain
                    && nsErr?.code == NSURLErrorCancelled
                    && state.buffer.count >= maxNeededBytes
                if state.failedStatus || (error != nil && !wasCancelledForLimit) || (state.buffer.isEmpty && entry.headData.isEmpty) {
                    self.probeEntryRange(entry: entry, urlIndex: urlIndex + 1, targetEnd: targetEnd, stepIndex: stepIndex)
                    return
                }

                if urlIndex > 0 && reqStart == 0 {
                    // 将健康节点前置，后续分片直接命中
                    let healthy = entry.urls.remove(at: urlIndex)
                    entry.urls.insert(healthy, at: 0)
                    entry.headData = state.buffer
                } else if reqStart == entry.headData.count {
                    entry.headData.append(state.buffer)
                }

                if state.parsedTotal > 0 {
                    entry.totalLength = state.parsedTotal
                }
                guard entry.totalLength > 0 else {
                    self.finishProbe(entry: entry, success: false)
                    return
                }

                let probeResult = Fmp4SidxIndex.probe(bytes: entry.headData, total: entry.totalLength)
                switch probeResult {
                case .ready(let index):
                    entry.sidxIndex = index
                    self.finishProbe(entry: entry, success: true)
                case .unsupported:
                    self.finishProbe(entry: entry, success: false)
                case .more:
                    let maxFileEnd = Int(min(entry.totalLength - 1, UInt64(Fmp4SidxIndex.indexLimit - 1)))
                    if let nextEnd = Self.expandProbeSteps.first(where: { $0 > targetEnd }) {
                        let clampedEnd = min(nextEnd, maxFileEnd)
                        if clampedEnd > targetEnd {
                            self.probeEntryRange(entry: entry, urlIndex: 0, targetEnd: clampedEnd, stepIndex: stepIndex + 1)
                            return
                        }
                    } else if maxFileEnd > targetEnd {
                        self.probeEntryRange(entry: entry, urlIndex: 0, targetEnd: maxFileEnd, stepIndex: stepIndex + 1)
                        return
                    }
                    self.finishProbe(entry: entry, success: false)
                }
            }
        )

        let task = session.dataTask(with: request)
        state.taskRef = task
        tasksById[task.taskIdentifier] = handler
        task.resume()
    }

    // MARK: - HTTP Connection Handling

    private func handleIncomingConnection(_ connection: NWConnection) {
        connection.start(queue: queue)
        receiveHttpHeader(on: connection, buffer: Data())
    }

    private func receiveHttpHeader(on connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] data, _, isComplete, error in
            guard let self = self else {
                connection.cancel()
                return
            }
            if error != nil {
                connection.cancel()
                return
            }
            var accumulated = buffer
            if let data = data, !data.isEmpty {
                accumulated.append(data)
            }
            if let range = accumulated.range(of: Data([13, 10, 13, 10])) {
                let headerData = accumulated.subdata(in: 0..<range.lowerBound)
                self.dispatchHttpRequest(headerData: headerData, connection: connection)
                return
            }
            if isComplete || accumulated.count > Self.maxHttpHeaderBytes {
                connection.cancel()
                return
            }
            self.receiveHttpHeader(on: connection, buffer: accumulated)
        }
    }

    private func dispatchHttpRequest(headerData: Data, connection: NWConnection) {
        guard let headerText = String(data: headerData, encoding: .utf8) else {
            sendSimpleResponse(connection: connection, status: "400 Bad Request", contentType: "text/plain", body: Data())
            return
        }
        let lines = headerText.components(separatedBy: "\r\n")
        guard let requestLine = lines.first else {
            sendSimpleResponse(connection: connection, status: "400 Bad Request", contentType: "text/plain", body: Data())
            return
        }
        let parts = requestLine.split(separator: " ")
        guard parts.count >= 2 else {
            sendSimpleResponse(connection: connection, status: "400 Bad Request", contentType: "text/plain", body: Data())
            return
        }
        let method = String(parts[0]).uppercased()
        let rawTarget = String(parts[1])
        guard method == "GET" || method == "HEAD" else {
            sendSimpleResponse(connection: connection, status: "405 Method Not Allowed", contentType: "text/plain", body: Data())
            return
        }

        let path = rawTarget.split(separator: "?", maxSplits: 1).first.map(String.init) ?? rawTarget
        let segments = path.split(separator: "/").map(String.init)
        guard segments.count == 3, segments[0] == accessToken else {
            sendSimpleResponse(connection: connection, status: "404 Not Found", contentType: "text/plain", body: Data())
            return
        }

        let id = segments[1]
        let leaf = segments[2]
        guard let entry = entriesById[id] else {
            sendSimpleResponse(connection: connection, status: "410 Gone", contentType: "text/plain", body: Data())
            return
        }
        entry.lastAccessAt = Date()

        var rangeHeader: String?
        for line in lines.dropFirst() {
            if let colonIdx = line.firstIndex(of: ":") {
                let name = line[..<colonIdx].trimmingCharacters(in: .whitespaces).lowercased()
                if name == "range" {
                    rangeHeader = line[line.index(after: colonIdx)...].trimmingCharacters(in: .whitespaces)
                    break
                }
            }
        }

        if leaf == "index.m3u8" {
            serveManifest(entry: entry, isHead: method == "HEAD", connection: connection)
        } else if leaf == "media.mp4" {
            serveMedia(entry: entry, rangeHeader: rangeHeader, isHead: method == "HEAD", connection: connection)
        } else {
            sendSimpleResponse(connection: connection, status: "404 Not Found", contentType: "text/plain", body: Data())
        }
    }

    private func serveManifest(entry: StreamEntry, isHead: Bool, connection: NWConnection) {
        ensureProbed(entry: entry) { [weak self] success in
            guard let self = self else {
                connection.cancel()
                return
            }
            let port = self.listenerPort
            guard port > 0 else {
                connection.cancel()
                return
            }
            let mediaUri = "http://127.0.0.1:\(port)/\(self.accessToken)/\(entry.id)/media.mp4"
            if success, let sidx = entry.sidxIndex {
                let playlist = sidx.buildHlsPlaylist(mediaUri: mediaUri)
                let body = Data(playlist.utf8)
                let head = "HTTP/1.1 200 OK\r\n"
                    + "Content-Type: application/vnd.apple.mpegurl\r\n"
                    + "Content-Length: \(body.count)\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n\r\n"
                self.sendResponse(connection: connection, header: Data(head.utf8), body: isHead ? Data() : body)
            } else {
                let head = "HTTP/1.1 302 Found\r\n"
                    + "Location: \(mediaUri)\r\n"
                    + "Content-Length: 0\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n\r\n"
                self.sendResponse(connection: connection, header: Data(head.utf8), body: Data())
            }
        }
    }

    private func serveMedia(entry: StreamEntry, rangeHeader: String?, isHead: Bool, connection: NWConnection) {
        let parsedRange = Self.parseByteRange(rangeHeader)
        // 热内存直出 ftyp + moov 等头部字节（0ms 命中）
        if let range = parsedRange,
           let end = range.end,
           entry.totalLength > 0,
           end >= range.start,
           end < UInt64(entry.headData.count) {
            let startInt = Int(range.start)
            let endInt = Int(end)
            let slice = entry.headData.subdata(in: startInt..<(endInt + 1))
            serveCached206(
                data: slice,
                start: range.start,
                end: end,
                totalLength: entry.totalLength,
                isHead: isHead,
                connection: connection
            )
            return
        }

        if isHead && entry.totalLength > 0 {
            let head = "HTTP/1.1 200 OK\r\n"
                + "Content-Type: video/mp4\r\n"
                + "Accept-Ranges: bytes\r\n"
                + "Content-Length: \(entry.totalLength)\r\n"
                + "Connection: close\r\n\r\n"
            sendResponse(connection: connection, header: Data(head.utf8), body: Data())
            return
        }

        if !isHead,
           let range = parsedRange,
           let end = range.end,
           end >= range.start,
           entry.totalLength > 0 {
            let cacheKey = "\(entry.id):\(range.start)-\(end)"
            if let segIdx = findSidxSegmentIndex(entry: entry, start: range.start, end: end) {
                prefetchUpcomingSegments(entry: entry, afterIndex: segIdx)
            }
            if var cached = segmentCache[cacheKey] {
                segmentCacheAccessSeq += 1
                cached.lastAccessOrder = segmentCacheAccessSeq
                segmentCache[cacheKey] = cached
                serveCached206(
                    data: cached.data,
                    start: cached.start,
                    end: cached.end,
                    totalLength: cached.totalLength,
                    isHead: false,
                    connection: connection
                )
                return
            }
            if var waiters = inFlightPrefetchWaiters[cacheKey] {
                let waitState = ConnectionWaitState()
                connection.stateUpdateHandler = { connState in
                    switch connState {
                    case .cancelled, .failed:
                        waitState.clientClosed = true
                    default:
                        break
                    }
                }
                waiters.append { [weak self] data in
                    connection.stateUpdateHandler = nil
                    guard let self = self, !waitState.clientClosed else {
                        connection.cancel()
                        return
                    }
                    if let data = data {
                        self.serveCached206(
                            data: data,
                            start: range.start,
                            end: end,
                            totalLength: entry.totalLength,
                            isHead: false,
                            connection: connection
                        )
                    } else {
                        self.streamFromUpstream(
                            entry: entry,
                            urlIndex: 0,
                            rangeHeader: rangeHeader,
                            parsedRange: parsedRange,
                            isHead: false,
                            connection: connection
                        )
                    }
                }
                inFlightPrefetchWaiters[cacheKey] = waiters
                return
            }
        }

        streamFromUpstream(
            entry: entry,
            urlIndex: 0,
            rangeHeader: rangeHeader,
            parsedRange: parsedRange,
            isHead: isHead,
            connection: connection
        )
    }

    // MARK: - Segment Cache & Prefetch

    private func serveCached206(
        data: Data,
        start: UInt64,
        end: UInt64,
        totalLength: UInt64,
        isHead: Bool,
        connection: NWConnection
    ) {
        let head = "HTTP/1.1 206 Partial Content\r\n"
            + "Content-Type: video/mp4\r\n"
            + "Accept-Ranges: bytes\r\n"
            + "Content-Range: bytes \(start)-\(end)/\(totalLength)\r\n"
            + "Content-Length: \(data.count)\r\n"
            + "Cache-Control: no-store\r\n"
            + "Connection: close\r\n\r\n"
        sendResponse(connection: connection, header: Data(head.utf8), body: isHead ? Data() : data)
    }

    private func clearSegmentCache() {
        segmentCache.removeAll()
        segmentCacheTotalBytes = 0
    }

    private func evictSegmentCache(forEntryId entryId: String) {
        let keysToRemove = segmentCache.values.filter { $0.entryId == entryId }.map { $0.key }
        for key in keysToRemove {
            if let removed = segmentCache.removeValue(forKey: key) {
                segmentCacheTotalBytes = max(0, segmentCacheTotalBytes - removed.data.count)
            }
        }
        let prefix = "\(entryId):"
        let taskKeys = inFlightPrefetchTasks.keys.filter { $0.hasPrefix(prefix) }
        for key in taskKeys {
            inFlightPrefetchTasks.removeValue(forKey: key)?.cancel()
            if let waiters = inFlightPrefetchWaiters.removeValue(forKey: key) {
                for waiter in waiters { waiter(nil) }
            }
        }
    }

    private func storeCachedSegment(
        key: String,
        entryId: String,
        data: Data,
        totalLength: UInt64,
        start: UInt64,
        end: UInt64
    ) {
        guard !data.isEmpty,
              data.count <= Self.maxSingleCachedSegmentBytes,
              totalLength > 0,
              entriesById[entryId] != nil else {
            return
        }
        if let existing = segmentCache.removeValue(forKey: key) {
            segmentCacheTotalBytes = max(0, segmentCacheTotalBytes - existing.data.count)
        }
        segmentCacheAccessSeq += 1
        segmentCache[key] = CachedSegment(
            key: key,
            entryId: entryId,
            data: data,
            totalLength: totalLength,
            start: start,
            end: end,
            lastAccessOrder: segmentCacheAccessSeq
        )
        segmentCacheTotalBytes += data.count
        while segmentCacheTotalBytes > Self.maxCachedSegmentTotalBytes {
            guard let oldest = segmentCache.values.min(by: { $0.lastAccessOrder < $1.lastAccessOrder }) else {
                break
            }
            if let removed = segmentCache.removeValue(forKey: oldest.key) {
                segmentCacheTotalBytes = max(0, segmentCacheTotalBytes - removed.data.count)
            }
        }
    }

    private func findSidxSegmentIndex(entry: StreamEntry, start: UInt64, end: UInt64) -> Int? {
        guard let segments = entry.sidxIndex?.segments, !segments.isEmpty else { return nil }
        var lo = 0
        var hi = segments.count - 1
        while lo <= hi {
            let mid = (lo + hi) >> 1
            let seg = segments[mid]
            let segEnd = seg.start + seg.bytes - 1
            if seg.start == start && segEnd == end {
                return mid
            }
            if seg.start < start {
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        return nil
    }

    private func prefetchUpcomingSegments(entry: StreamEntry, afterIndex: Int) {
        guard let sidx = entry.sidxIndex, entry.totalLength > 0 else { return }
        for offset in 1...Self.prefetchAheadSegmentCount {
            if inFlightPrefetchTasks.count >= Self.maxConcurrentPrefetches {
                break
            }
            let idx = afterIndex + offset
            guard idx < sidx.segments.count else { break }
            let seg = sidx.segments[idx]
            guard seg.bytes > 0, seg.bytes <= UInt64(Self.maxSingleCachedSegmentBytes) else {
                continue
            }
            let start = seg.start
            let end = seg.start + seg.bytes - 1
            let cacheKey = "\(entry.id):\(start)-\(end)"
            if segmentCache[cacheKey] != nil || inFlightPrefetchWaiters[cacheKey] != nil {
                continue
            }
            startSegmentPrefetch(entry: entry, urlIndex: 0, start: start, end: end, cacheKey: cacheKey)
        }
    }

    private func finishPrefetch(cacheKey: String, data: Data?) {
        inFlightPrefetchTasks.removeValue(forKey: cacheKey)
        let waiters = inFlightPrefetchWaiters.removeValue(forKey: cacheKey) ?? []
        for waiter in waiters {
            waiter(data)
        }
    }

    private func startSegmentPrefetch(
        entry: StreamEntry,
        urlIndex: Int,
        start: UInt64,
        end: UInt64,
        cacheKey: String
    ) {
        guard urlIndex < entry.urls.count, entriesById[entry.id] != nil else {
            finishPrefetch(cacheKey: cacheKey, data: nil)
            return
        }
        if inFlightPrefetchWaiters[cacheKey] == nil {
            inFlightPrefetchWaiters[cacheKey] = []
        }

        let expectedBytes = Int(end - start + 1)
        let url = entry.urls[urlIndex]
        var request = makeRequest(url: url, headers: entry.headers)
        request.setValue("bytes=\(start)-\(end)", forHTTPHeaderField: "Range")

        let state = PrefetchSegmentState(initialTotal: entry.totalLength)
        let handler = DataTaskHandler(
            onResponse: { response, disposition in
                if let http = response as? HTTPURLResponse {
                    if http.statusCode >= 400 {
                        state.failedStatus = true
                        disposition(.cancel)
                        return
                    }
                    state.isFull200 = (http.statusCode == 200)
                    if let total = Self.parseTotalLength(from: http), total > 0 {
                        state.parsedTotal = total
                    } else if response.expectedContentLength > 0 && state.parsedTotal == 0 {
                        state.parsedTotal = UInt64(response.expectedContentLength)
                    }
                }
                disposition(.allow)
            },
            onData: { chunk in
                if state.isFull200 {
                    let chunkStart = state.receivedOffset
                    let chunkEnd = chunkStart + UInt64(chunk.count)
                    state.receivedOffset = chunkEnd
                    let reqStart = start
                    let reqEnd = end + 1
                    let overlapStart = max(chunkStart, reqStart)
                    let overlapEnd = min(chunkEnd, reqEnd)
                    if overlapEnd > overlapStart {
                        let localStart = chunk.startIndex + Int(overlapStart - chunkStart)
                        let localEnd = chunk.startIndex + Int(overlapEnd - chunkStart)
                        state.buffer.append(chunk[localStart..<localEnd])
                    }
                    if state.buffer.count >= expectedBytes {
                        state.taskRef?.cancel()
                    }
                } else {
                    let room = expectedBytes - state.buffer.count
                    if room > 0 {
                        state.buffer.append(chunk.prefix(room))
                    }
                    if state.buffer.count >= expectedBytes {
                        state.taskRef?.cancel()
                    }
                }
            },
            onComplete: { [weak self] error in
                state.taskRef = nil
                guard let self = self else { return }
                let nsErr = error as NSError?
                let wasCancelledForLimit = nsErr?.domain == NSURLErrorDomain
                    && nsErr?.code == NSURLErrorCancelled
                    && state.buffer.count >= expectedBytes
                let succeeded = !state.failedStatus
                    && (error == nil || wasCancelledForLimit)
                    && state.buffer.count == expectedBytes
                if succeeded && self.entriesById[entry.id] != nil {
                    if urlIndex > 0 {
                        let healthy = entry.urls.remove(at: urlIndex)
                        entry.urls.insert(healthy, at: 0)
                    }
                    let total = state.parsedTotal > 0 ? state.parsedTotal : entry.totalLength
                    self.storeCachedSegment(
                        key: cacheKey,
                        entryId: entry.id,
                        data: state.buffer,
                        totalLength: total,
                        start: start,
                        end: end
                    )
                    self.finishPrefetch(cacheKey: cacheKey, data: state.buffer)
                    return
                }
                if urlIndex + 1 < entry.urls.count && self.entriesById[entry.id] != nil {
                    self.startSegmentPrefetch(
                        entry: entry,
                        urlIndex: urlIndex + 1,
                        start: start,
                        end: end,
                        cacheKey: cacheKey
                    )
                    return
                }
                self.finishPrefetch(cacheKey: cacheKey, data: nil)
            }
        )

        let task = session.dataTask(with: request)
        state.taskRef = task
        inFlightPrefetchTasks[cacheKey] = task
        tasksById[task.taskIdentifier] = handler
        task.resume()
    }

    private func streamFromUpstream(
        entry: StreamEntry,
        urlIndex: Int,
        rangeHeader: String?,
        parsedRange: (start: UInt64, end: UInt64?)?,
        isHead: Bool,
        connection: NWConnection
    ) {
        guard urlIndex < entry.urls.count else {
            sendSimpleResponse(connection: connection, status: "502 Bad Gateway", contentType: "text/plain", body: Data())
            return
        }

        let url = entry.urls[urlIndex]
        var request = makeRequest(url: url, headers: entry.headers)
        request.httpMethod = isHead ? "HEAD" : "GET"
        if let rangeHeader = rangeHeader {
            request.setValue(rangeHeader, forHTTPHeaderField: "Range")
        }

        let state = UpstreamTransferState()
        if !isHead, let range = parsedRange, let end = range.end, end >= range.start {
            let sliceLen = end - range.start + 1
            if sliceLen <= UInt64(Self.maxSingleCachedSegmentBytes) {
                state.expectedSliceLength = sliceLen
                state.cacheBuffer = Data()
            }
        }
        connection.stateUpdateHandler = { connState in
            switch connState {
            case .cancelled, .failed:
                state.clientClosed = true
                state.taskRef?.cancel()
            default:
                break
            }
        }

        let handler = DataTaskHandler(
            onResponse: { [weak self] response, disposition in
                guard let self = self, !state.clientClosed else {
                    disposition(.cancel)
                    return
                }
                guard let http = response as? HTTPURLResponse else {
                    disposition(.allow)
                    return
                }
                if http.statusCode >= 400 {
                    if urlIndex + 1 < entry.urls.count {
                        state.isRetryingBackup = true
                        disposition(.cancel)
                        return
                    }
                    state.clientClosed = true
                    self.sendSimpleResponse(
                        connection: connection,
                        status: "\(http.statusCode) Upstream Error",
                        contentType: "text/plain",
                        body: Data()
                    )
                    disposition(.cancel)
                    return
                }

                if urlIndex > 0 {
                    let healthy = entry.urls.remove(at: urlIndex)
                    entry.urls.insert(healthy, at: 0)
                }

                var headerLines: [String] = []
                if http.statusCode == 200, let range = parsedRange, let end = range.end, end >= range.start {
                    state.isFull200Slicing = true
                    let sliceLen = end - range.start + 1
                    state.expectedSliceLength = sliceLen
                    let total = Self.parseTotalLength(from: http)
                        ?? (response.expectedContentLength > 0 ? UInt64(response.expectedContentLength) : entry.totalLength)
                    state.resolvedTotalLength = total
                    headerLines.append("HTTP/1.1 206 Partial Content")
                    headerLines.append("Content-Type: video/mp4")
                    headerLines.append("Accept-Ranges: bytes")
                    if total > 0 {
                        headerLines.append("Content-Range: bytes \(range.start)-\(end)/\(total)")
                    }
                    headerLines.append("Content-Length: \(sliceLen)")
                    headerLines.append("Cache-Control: no-store")
                    headerLines.append("Connection: close")
                } else {
                    let statusText = http.statusCode == 206 ? "206 Partial Content" : "\(http.statusCode) OK"
                    if let parsedTotal = Self.parseTotalLength(from: http), parsedTotal > 0 {
                        state.resolvedTotalLength = parsedTotal
                    } else if entry.totalLength > 0 {
                        state.resolvedTotalLength = entry.totalLength
                    }
                    headerLines.append("HTTP/1.1 \(statusText)")
                    headerLines.append("Content-Type: video/mp4")
                    headerLines.append("Accept-Ranges: bytes")
                    if let contentRange = http.value(forHTTPHeaderField: "Content-Range") {
                        headerLines.append("Content-Range: \(contentRange)")
                    }
                    if let contentLen = http.value(forHTTPHeaderField: "Content-Length") {
                        headerLines.append("Content-Length: \(contentLen)")
                    } else if response.expectedContentLength > 0 {
                        headerLines.append("Content-Length: \(response.expectedContentLength)")
                    }
                    headerLines.append("Cache-Control: no-store")
                    headerLines.append("Connection: close")
                }

                state.sentHeaders = true
                let rawHeader = Data((headerLines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
                connection.send(content: rawHeader, completion: .contentProcessed { sendErr in
                    if sendErr != nil {
                        state.clientClosed = true
                        state.taskRef?.cancel()
                        connection.cancel()
                    }
                })
                disposition(isHead ? .cancel : .allow)
            },
            onData: { chunk in
                guard !state.clientClosed else {
                    state.taskRef?.cancel()
                    return
                }
                if state.isFull200Slicing, let range = parsedRange, let end = range.end {
                    let chunkStart = state.receivedOffset
                    let chunkEnd = chunkStart + UInt64(chunk.count)
                    state.receivedOffset = chunkEnd
                    let reqStart = range.start
                    let reqEnd = end + 1
                    let overlapStart = max(chunkStart, reqStart)
                    let overlapEnd = min(chunkEnd, reqEnd)
                    if overlapEnd > overlapStart {
                        let localStart = chunk.startIndex + Int(overlapStart - chunkStart)
                        let localEnd = chunk.startIndex + Int(overlapEnd - chunkStart)
                        let slice = Data(chunk[localStart..<localEnd])
                        state.deliveredBytes += UInt64(slice.count)
                        if state.cacheBuffer != nil,
                           (state.cacheBuffer?.count ?? 0) + slice.count <= Self.maxSingleCachedSegmentBytes {
                            state.cacheBuffer?.append(slice)
                        } else {
                            state.cacheBuffer = nil
                        }
                        connection.send(content: slice, completion: .contentProcessed { sendErr in
                            if sendErr != nil {
                                state.clientClosed = true
                                state.taskRef?.cancel()
                                connection.cancel()
                            }
                        })
                    }
                    if let expected = state.expectedSliceLength, state.deliveredBytes >= expected {
                        state.taskRef?.cancel()
                    }
                    return
                }

                if state.cacheBuffer != nil,
                   (state.cacheBuffer?.count ?? 0) + chunk.count <= Self.maxSingleCachedSegmentBytes {
                    state.cacheBuffer?.append(chunk)
                } else {
                    state.cacheBuffer = nil
                }

                connection.send(content: chunk, completion: .contentProcessed { sendErr in
                    if sendErr != nil {
                        state.clientClosed = true
                        state.taskRef?.cancel()
                        connection.cancel()
                    }
                })
            },
            onComplete: { [weak self] error in
                state.taskRef = nil
                guard let self = self else {
                    connection.cancel()
                    return
                }
                if state.clientClosed {
                    connection.cancel()
                    return
                }
                if state.isRetryingBackup {
                    self.streamFromUpstream(
                        entry: entry,
                        urlIndex: urlIndex + 1,
                        rangeHeader: rangeHeader,
                        parsedRange: parsedRange,
                        isHead: isHead,
                        connection: connection
                    )
                    return
                }
                if !state.sentHeaders && error != nil && urlIndex + 1 < entry.urls.count {
                    self.streamFromUpstream(
                        entry: entry,
                        urlIndex: urlIndex + 1,
                        rangeHeader: rangeHeader,
                        parsedRange: parsedRange,
                        isHead: isHead,
                        connection: connection
                    )
                    return
                }
                if !isHead,
                   let range = parsedRange,
                   let end = range.end,
                   end >= range.start,
                   let buf = state.cacheBuffer,
                   buf.count == Int(end - range.start + 1),
                   (error == nil || (state.isFull200Slicing && UInt64(buf.count) == state.expectedSliceLength)) {
                    let total = state.resolvedTotalLength > 0 ? state.resolvedTotalLength : entry.totalLength
                    let cacheKey = "\(entry.id):\(range.start)-\(end)"
                    self.storeCachedSegment(
                        key: cacheKey,
                        entryId: entry.id,
                        data: buf,
                        totalLength: total,
                        start: range.start,
                        end: end
                    )
                }
                connection.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { _ in
                    connection.cancel()
                })
            }
        )

        let task = session.dataTask(with: request)
        state.taskRef = task
        tasksById[task.taskIdentifier] = handler
        task.resume()
    }

    // MARK: - URLSessionDataDelegate

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let handler = tasksById[dataTask.taskIdentifier] else {
            completionHandler(.cancel)
            return
        }
        handler.onResponse(response, completionHandler)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let handler = tasksById[dataTask.taskIdentifier] else {
            dataTask.cancel()
            return
        }
        handler.onData(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let handler = tasksById.removeValue(forKey: task.taskIdentifier) else { return }
        handler.onComplete(error)
    }

    // MARK: - Helpers

    private func sendSimpleResponse(connection: NWConnection, status: String, contentType: String, body: Data) {
        let head = "HTTP/1.1 \(status)\r\n"
            + "Content-Type: \(contentType)\r\n"
            + "Content-Length: \(body.count)\r\n"
            + "Connection: close\r\n\r\n"
        sendResponse(connection: connection, header: Data(head.utf8), body: body)
    }

    private func sendResponse(connection: NWConnection, header: Data, body: Data) {
        var payload = header
        payload.append(body)
        connection.send(content: payload, isComplete: true, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private func makeRequest(url: URL, headers: [String: String]) -> URLRequest {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.httpMethod = "GET"
        for (k, v) in headers where !v.isEmpty {
            request.setValue(v, forHTTPHeaderField: k)
        }
        return request
    }

    private static func parseTotalLength(from response: HTTPURLResponse) -> UInt64? {
        guard let contentRange = response.value(forHTTPHeaderField: "Content-Range") else {
            return nil
        }
        let parts = contentRange.split(separator: "/")
        guard let last = parts.last else { return nil }
        return UInt64(last.trimmingCharacters(in: .whitespaces))
    }

    private static func parseByteRange(_ header: String?) -> (start: UInt64, end: UInt64?)? {
        guard let header = header?.lowercased(), header.hasPrefix("bytes=") else {
            return nil
        }
        let spec = header.dropFirst(6).split(separator: ",", maxSplits: 1).first.map(String.init) ?? ""
        let bounds = spec.split(separator: "-", omittingEmptySubsequences: false)
        guard bounds.count == 2,
              let start = UInt64(bounds[0].trimmingCharacters(in: .whitespaces)) else {
            return nil
        }
        let endStr = bounds[1].trimmingCharacters(in: .whitespaces)
        if endStr.isEmpty {
            return (start: start, end: nil)
        }
        guard let end = UInt64(endStr), end >= start else {
            return nil
        }
        return (start: start, end: end)
    }
}
