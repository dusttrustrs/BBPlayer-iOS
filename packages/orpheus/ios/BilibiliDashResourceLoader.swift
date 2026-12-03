import AVFoundation
import Foundation

/**
 * 全局共享的 DASH HTTP/2 连接池（100% 兼容 iOS 15.0+）。
 *
 * 复用来回切歌时的 TCP + TLS 1.3 长连接，避免每次切歌重新创建 URLSession 带来的
 * 200~600ms 握手延迟；所有代理回调统一串行派发到 `queue`，保证线程安全且零锁竞争。
 */
private final class BilibiliDashSessionPool: NSObject, URLSessionDataDelegate {
    static let shared = BilibiliDashSessionPool()

    let queue = DispatchQueue(label: "com.bbplayer.orpheus.dashloader", qos: .userInitiated)

    private var session: URLSession!
    private var ownersByTaskId: [Int: BilibiliDashResourceLoader] = [:]

    private override init() {
        super.init()
        let opQueue = OperationQueue()
        opQueue.underlyingQueue = queue
        opQueue.maxConcurrentOperationCount = 1

        let config = URLSessionConfiguration.default
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpMaximumConnectionsPerHost = 6
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 60
        config.waitsForConnectivity = false
        self.session = URLSession(configuration: config, delegate: self, delegateQueue: opQueue)
    }

    func startTask(with request: URLRequest, owner: BilibiliDashResourceLoader) -> URLSessionDataTask {
        let task = session.dataTask(with: request)
        ownersByTaskId[task.taskIdentifier] = owner
        task.resume()
        return task
    }

    func unregister(taskId: Int) {
        ownersByTaskId.removeValue(forKey: taskId)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let owner = ownersByTaskId[dataTask.taskIdentifier] else {
            completionHandler(.cancel)
            return
        }
        owner.handleResponse(taskId: dataTask.taskIdentifier, response: response, completionHandler: completionHandler)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let owner = ownersByTaskId[dataTask.taskIdentifier] else {
            dataTask.cancel()
            return
        }
        owner.handleData(taskId: dataTask.taskIdentifier, data: data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let owner = ownersByTaskId.removeValue(forKey: task.taskIdentifier) else { return }
        owner.handleCompletion(taskId: task.taskIdentifier, error: error)
    }
}

/**
 * Bilibili DASH (.m4s / fMP4) 流媒体资源加载代理（100% 兼容 iOS 15.0+）。
 *
 * 优化重点：
 * 1. 通过全局共享 `BilibiliDashSessionPool` 复用 HTTP/2 与 TLS 连接；
 * 2. 针对 AVPlayer 首次 `bytes=0-1` 探测请求，一次预取前 128 KB（覆盖 ftyp + moov + sidx + 首帧）
 *    并缓存于内存，后续 moov/sidx 解析请求 0ms 内存直出，省去多次网络往返；
 * 3. 显式声明容器类型为 `public.mpeg-4` 与 Byte-Range 支持，彻底解决 AVPlayer `Cannot Open`；
 * 4. 支持按需配置快速超时，配合上层 4.5s 启动看门狗及时切换到健康节点或兜底流。
 */
final class BilibiliDashResourceLoader: NSObject, AVAssetResourceLoaderDelegate {
    static let customHttpsScheme = "bbdashs"
    static let customHttpScheme = "bbdash"
    private static let headPrefetchSize: Int = 131_072 // 128 KB

    var queue: DispatchQueue { BilibiliDashSessionPool.shared.queue }

    private let headers: [String: String]
    private let requestTimeout: TimeInterval
    private var isInvalidated = false

    // 头部 128 KB 内存预取缓存，消除 AVPlayer 探针 + moov/sidx 多次 RTT
    private var headCache = Data()
    private var headTotalLength: Int64? = nil
    private var headPrefetchTask: URLSessionDataTask? = nil
    private var headPrefetchTaskId: Int? = nil
    private var headPrefetchCompleted = false
    private var headPrefetchFailedError: Error? = nil
    private var headWaiters: [AVAssetResourceLoadingRequest] = []

    private final class RequestEntry {
        let loadingRequest: AVAssetResourceLoadingRequest
        let task: URLSessionDataTask
        var isFullResponse200: Bool = false
        var receivedOffset: Int64 = 0
        var deliveredBytes: Int64 = 0

        init(loadingRequest: AVAssetResourceLoadingRequest, task: URLSessionDataTask) {
            self.loadingRequest = loadingRequest
            self.task = task
        }
    }

    private var entriesByTaskId: [Int: RequestEntry] = [:]
    private var taskIdByRequestId: [ObjectIdentifier: Int] = [:]

    init(headers: [String: String]?, requestTimeout: TimeInterval = 7.0) {
        self.headers = headers ?? [
            "Referer": "https://www.bilibili.com/",
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        ]
        self.requestTimeout = requestTimeout
        super.init()
    }

    static func shouldIntercept(url: URL, mimeType: String?) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" else {
            return false
        }
        let ext = url.pathExtension.lowercased()
        if ext == "m4s" || ext.isEmpty {
            return true
        }
        if let mime = mimeType?.lowercased(),
           mime.contains("flac") || mime.contains("eac3") || mime.contains("dash") {
            return true
        }
        return false
    }

    static func makeCustomSchemeUrl(from url: URL) -> URL? {
        guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let scheme = components.scheme?.lowercased() else {
            return nil
        }
        if scheme == "https" {
            components.scheme = customHttpsScheme
        } else if scheme == "http" {
            components.scheme = customHttpScheme
        } else {
            return nil
        }
        return components.url
    }

    private static func restoreOriginalUrl(from customUrl: URL) -> URL? {
        guard var components = URLComponents(url: customUrl, resolvingAgainstBaseURL: false),
              let scheme = components.scheme?.lowercased() else {
            return nil
        }
        if scheme == customHttpsScheme {
            components.scheme = "https"
        } else if scheme == customHttpScheme {
            components.scheme = "http"
        } else {
            return customUrl
        }
        return components.url
    }

    func invalidate() {
        queue.async { [weak self] in
            guard let self = self, !self.isInvalidated else { return }
            self.isInvalidated = true

            if let prefetchId = self.headPrefetchTaskId {
                BilibiliDashSessionPool.shared.unregister(taskId: prefetchId)
            }
            self.headPrefetchTask?.cancel()
            self.headPrefetchTask = nil
            self.headPrefetchTaskId = nil

            let waiters = self.headWaiters
            self.headWaiters.removeAll()
            for req in waiters {
                if !req.isCancelled && !req.isFinished {
                    req.finishLoading(with: NSError(
                        domain: NSURLErrorDomain,
                        code: NSURLErrorCancelled,
                        userInfo: [NSLocalizedDescriptionKey: "Cancelled"]
                    ))
                }
            }

            let entries = Array(self.entriesByTaskId.values)
            self.entriesByTaskId.removeAll()
            self.taskIdByRequestId.removeAll()
            for entry in entries {
                BilibiliDashSessionPool.shared.unregister(taskId: entry.task.taskIdentifier)
                entry.task.cancel()
                if !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished {
                    entry.loadingRequest.finishLoading(with: NSError(
                        domain: NSURLErrorDomain,
                        code: NSURLErrorCancelled,
                        userInfo: [NSLocalizedDescriptionKey: "Cancelled"]
                    ))
                }
            }
            self.headCache.removeAll(keepingCapacity: false)
        }
    }

    // MARK: - AVAssetResourceLoaderDelegate

    func resourceLoader(
        _ resourceLoader: AVAssetResourceLoader,
        shouldWaitForLoadingOfRequestedResource loadingRequest: AVAssetResourceLoadingRequest
    ) -> Bool {
        guard !isInvalidated,
              let reqUrl = loadingRequest.request.url,
              let originalUrl = Self.restoreOriginalUrl(from: reqUrl) else {
            return false
        }

        // 检查是否可命中头部 128 KB 预取缓存（包括首帧探针 bytes=0-1 与 moov/sidx 解析）
        if canUseHeadPrefetch(for: loadingRequest) {
            if fulfillFromHeadCacheIfPossible(loadingRequest) {
                return true
            }
            if headPrefetchFailedError == nil {
                headWaiters.append(loadingRequest)
                if headPrefetchTask == nil && !headPrefetchCompleted {
                    startHeadPrefetch(url: originalUrl)
                }
                return true
            }
        }

        var request = makeBaseRequest(url: originalUrl)
        if let dataRequest = loadingRequest.dataRequest {
            let offset = max(0, dataRequest.requestedOffset)
            if dataRequest.requestsAllDataToEndOfResource {
                request.setValue("bytes=\(offset)-", forHTTPHeaderField: "Range")
            } else if dataRequest.requestedLength > 0 {
                let end = offset + Int64(dataRequest.requestedLength) - 1
                request.setValue("bytes=\(offset)-\(end)", forHTTPHeaderField: "Range")
            } else {
                request.setValue("bytes=0-1", forHTTPHeaderField: "Range")
            }
        } else if loadingRequest.contentInformationRequest != nil {
            request.setValue("bytes=0-1", forHTTPHeaderField: "Range")
        }

        let task = BilibiliDashSessionPool.shared.startTask(with: request, owner: self)
        let entry = RequestEntry(loadingRequest: loadingRequest, task: task)
        entriesByTaskId[task.taskIdentifier] = entry
        taskIdByRequestId[ObjectIdentifier(loadingRequest)] = task.taskIdentifier
        return true
    }

    func resourceLoader(
        _ resourceLoader: AVAssetResourceLoader,
        didCancel loadingRequest: AVAssetResourceLoadingRequest
    ) {
        headWaiters.removeAll { $0 === loadingRequest }
        let reqId = ObjectIdentifier(loadingRequest)
        if let taskId = taskIdByRequestId.removeValue(forKey: reqId),
           let entry = entriesByTaskId.removeValue(forKey: taskId) {
            BilibiliDashSessionPool.shared.unregister(taskId: taskId)
            entry.task.cancel()
        }
    }

    // MARK: - Head Prefetch (0..128 KB)

    private func canUseHeadPrefetch(for loadingRequest: AVAssetResourceLoadingRequest) -> Bool {
        guard let dataRequest = loadingRequest.dataRequest else {
            return loadingRequest.contentInformationRequest != nil
        }
        if dataRequest.requestsAllDataToEndOfResource {
            return false
        }
        let start = dataRequest.requestedOffset
        let end = start + Int64(dataRequest.requestedLength)
        return start >= 0 && dataRequest.requestedLength > 0 && end <= Int64(Self.headPrefetchSize)
    }

    private func startHeadPrefetch(url: URL) {
        var request = makeBaseRequest(url: url)
        request.setValue("bytes=0-\(Self.headPrefetchSize - 1)", forHTTPHeaderField: "Range")
        let task = BilibiliDashSessionPool.shared.startTask(with: request, owner: self)
        headPrefetchTask = task
        headPrefetchTaskId = task.taskIdentifier
    }

    @discardableResult
    private func fulfillFromHeadCacheIfPossible(_ loadingRequest: AVAssetResourceLoadingRequest) -> Bool {
        guard !loadingRequest.isCancelled && !loadingRequest.isFinished else { return true }
        guard let totalLen = headTotalLength, totalLen > 0 else { return false }

        if let infoRequest = loadingRequest.contentInformationRequest {
            infoRequest.contentType = "public.mpeg-4"
            infoRequest.isByteRangeAccessSupported = true
            infoRequest.contentLength = totalLen
        }

        guard let dataRequest = loadingRequest.dataRequest else {
            loadingRequest.finishLoading()
            return true
        }

        let reqStart = Int(max(0, dataRequest.requestedOffset))
        let effectiveTotal = Int(min(totalLen, Int64(Int.max)))
        let desiredEnd = min(reqStart + dataRequest.requestedLength, effectiveTotal)
        if desiredEnd <= headCache.count {
            if desiredEnd > reqStart {
                let slice = headCache.subdata(in: reqStart..<desiredEnd)
                dataRequest.respond(with: slice)
            }
            loadingRequest.finishLoading()
            return true
        }

        if headPrefetchCompleted {
            if headCache.count > reqStart {
                let slice = headCache.subdata(in: reqStart..<headCache.count)
                dataRequest.respond(with: slice)
            }
            loadingRequest.finishLoading()
            return true
        }

        return false
    }

    private func drainHeadWaiters() {
        var remaining: [AVAssetResourceLoadingRequest] = []
        for req in headWaiters {
            if !fulfillFromHeadCacheIfPossible(req) {
                remaining.append(req)
            }
        }
        headWaiters = remaining
    }

    // MARK: - Pool Callbacks (Always on `queue`)

    fileprivate func handleResponse(
        taskId: Int,
        response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard !isInvalidated else {
            completionHandler(.cancel)
            return
        }

        if taskId == headPrefetchTaskId {
            if let http = response as? HTTPURLResponse {
                if http.statusCode >= 400 {
                    let err = NSError(
                        domain: NSURLErrorDomain,
                        code: http.statusCode,
                        userInfo: [NSLocalizedDescriptionKey: "HTTP \(http.statusCode)"]
                    )
                    failHeadPrefetch(error: err)
                    completionHandler(.cancel)
                    return
                }
                if let total = parseTotalLength(from: http), total > 0 {
                    headTotalLength = total
                } else if response.expectedContentLength > 0 {
                    headTotalLength = response.expectedContentLength
                }
                drainHeadWaiters()
            }
            completionHandler(.allow)
            return
        }

        guard let entry = entriesByTaskId[taskId] else {
            completionHandler(.cancel)
            return
        }

        if let http = response as? HTTPURLResponse {
            if http.statusCode >= 400 {
                removeEntry(taskId: taskId)
                if !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished {
                    let err = NSError(
                        domain: NSURLErrorDomain,
                        code: http.statusCode,
                        userInfo: [NSLocalizedDescriptionKey: "HTTP \(http.statusCode)"]
                    )
                    entry.loadingRequest.finishLoading(with: err)
                }
                completionHandler(.cancel)
                return
            }

            entry.isFullResponse200 = (http.statusCode == 200)

            if let infoRequest = entry.loadingRequest.contentInformationRequest {
                infoRequest.contentType = "public.mpeg-4"
                infoRequest.isByteRangeAccessSupported = true

                if let totalLength = parseTotalLength(from: http), totalLength > 0 {
                    infoRequest.contentLength = totalLength
                } else if response.expectedContentLength > 0 {
                    infoRequest.contentLength = response.expectedContentLength
                }

                if entry.loadingRequest.dataRequest == nil {
                    removeEntry(taskId: taskId)
                    if !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished {
                        entry.loadingRequest.finishLoading()
                    }
                    completionHandler(.cancel)
                    return
                }
            }
        }

        completionHandler(.allow)
    }

    fileprivate func handleData(taskId: Int, data: Data) {
        guard !isInvalidated else { return }

        if taskId == headPrefetchTaskId {
            let room = Self.headPrefetchSize - headCache.count
            if room > 0 {
                if data.count <= room {
                    headCache.append(data)
                } else {
                    headCache.append(data.prefix(room))
                }
            }
            drainHeadWaiters()
            if headCache.count >= Self.headPrefetchSize {
                headPrefetchCompleted = true
                if let pId = headPrefetchTaskId {
                    BilibiliDashSessionPool.shared.unregister(taskId: pId)
                }
                headPrefetchTask?.cancel()
                headPrefetchTask = nil
                headPrefetchTaskId = nil
                drainHeadWaiters()
            }
            return
        }

        guard let entry = entriesByTaskId[taskId] else { return }
        guard !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished else {
            removeEntry(taskId: taskId)
            BilibiliDashSessionPool.shared.unregister(taskId: taskId)
            entry.task.cancel()
            return
        }
        guard let dataRequest = entry.loadingRequest.dataRequest else { return }

        if entry.isFullResponse200 && !dataRequest.requestsAllDataToEndOfResource && dataRequest.requestedLength > 0 {
            let chunkStart = entry.receivedOffset
            let chunkEnd = chunkStart + Int64(data.count)
            entry.receivedOffset = chunkEnd

            let reqStart = max(0, dataRequest.requestedOffset)
            let reqEnd = reqStart + Int64(dataRequest.requestedLength)

            let overlapStart = max(chunkStart, reqStart)
            let overlapEnd = min(chunkEnd, reqEnd)
            if overlapEnd > overlapStart {
                let localStart = Int(overlapStart - chunkStart)
                let localEnd = Int(overlapEnd - chunkStart)
                let slice = data.subdata(in: localStart..<localEnd)
                dataRequest.respond(with: slice)
                entry.deliveredBytes += Int64(slice.count)
            }

            if entry.deliveredBytes >= Int64(dataRequest.requestedLength) {
                removeEntry(taskId: taskId)
                BilibiliDashSessionPool.shared.unregister(taskId: taskId)
                entry.loadingRequest.finishLoading()
                entry.task.cancel()
            }
            return
        }

        dataRequest.respond(with: data)
    }

    fileprivate func handleCompletion(taskId: Int, error: Error?) {
        if taskId == headPrefetchTaskId {
            headPrefetchTask = nil
            headPrefetchTaskId = nil
            if let error = error {
                let nsErr = error as NSError
                if !(nsErr.domain == NSURLErrorDomain && nsErr.code == NSURLErrorCancelled) {
                    failHeadPrefetch(error: error)
                }
            } else {
                headPrefetchCompleted = true
                drainHeadWaiters()
            }
            return
        }

        guard let entry = removeEntry(taskId: taskId) else { return }
        guard !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished else { return }

        if let error = error {
            let nsErr = error as NSError
            if nsErr.domain == NSURLErrorDomain && nsErr.code == NSURLErrorCancelled {
                return
            }
            entry.loadingRequest.finishLoading(with: error)
        } else {
            entry.loadingRequest.finishLoading()
        }
    }

    private func failHeadPrefetch(error: Error) {
        headPrefetchFailedError = error
        if let pId = headPrefetchTaskId {
            BilibiliDashSessionPool.shared.unregister(taskId: pId)
        }
        headPrefetchTask?.cancel()
        headPrefetchTask = nil
        headPrefetchTaskId = nil
        let waiters = headWaiters
        headWaiters.removeAll()
        for req in waiters {
            if !req.isCancelled && !req.isFinished {
                req.finishLoading(with: error)
            }
        }
    }

    // MARK: - Helpers

    private func makeBaseRequest(url: URL) -> URLRequest {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: requestTimeout)
        request.httpMethod = "GET"
        for (k, v) in headers {
            request.setValue(v, forHTTPHeaderField: k)
        }
        return request
    }

    @discardableResult
    private func removeEntry(taskId: Int) -> RequestEntry? {
        guard let entry = entriesByTaskId.removeValue(forKey: taskId) else { return nil }
        taskIdByRequestId.removeValue(forKey: ObjectIdentifier(entry.loadingRequest))
        return entry
    }

    private func parseTotalLength(from response: HTTPURLResponse) -> Int64? {
        if let contentRange = response.value(forHTTPHeaderField: "Content-Range") {
            let parts = contentRange.split(separator: "/")
            if let last = parts.last, let total = Int64(last.trimmingCharacters(in: .whitespaces)) {
                return total
            }
        }
        return nil
    }
}
