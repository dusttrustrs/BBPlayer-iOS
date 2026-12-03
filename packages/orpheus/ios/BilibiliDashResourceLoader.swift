import AVFoundation
import Foundation

/**
 * Bilibili DASH (.m4s / fMP4) 流媒体资源加载代理（100% 兼容 iOS 15.0+）。
 *
 * 根因修复：
 * B 站 DASH 音频流（fnval=4048）URL 后缀为 .m4s，且部分 CDN 返回
 * Content-Type: application/octet-stream。iOS AVURLAsset / AVPlayer 无法识别该后缀与
 * MIME 类型，会直接报 AVError.cannotOpen ("Cannot Open")。
 *
 * 本代理通过自定义 Scheme（bbdashs:// / bbdash://）拦截 DASH 请求，按需附带
 * Referer / User-Agent / Range 请求头向源站流式拉取数据，并将响应容器类型声明为
 * `public.mpeg-4`（ISO BMFF / fMP4），同时支持完整 Byte-Range 随机定位与取消清理。
 */
final class BilibiliDashResourceLoader: NSObject, AVAssetResourceLoaderDelegate, URLSessionDataDelegate {
    static let customHttpsScheme = "bbdashs"
    static let customHttpScheme = "bbdash"

    let queue = DispatchQueue(label: "com.bbplayer.orpheus.dashloader", qos: .userInitiated)

    private let headers: [String: String]
    private var session: URLSession?
    private var isInvalidated = false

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

    init(headers: [String: String]?) {
        self.headers = headers ?? [
            "Referer": "https://www.bilibili.com/",
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        ]
        super.init()

        let opQueue = OperationQueue()
        opQueue.underlyingQueue = queue
        opQueue.maxConcurrentOperationCount = 1

        let config = URLSessionConfiguration.default
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 120
        self.session = URLSession(configuration: config, delegate: self, delegateQueue: opQueue)
    }

    deinit {
        session?.invalidateAndCancel()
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
            let entries = Array(self.entriesByTaskId.values)
            self.entriesByTaskId.removeAll()
            self.taskIdByRequestId.removeAll()
            for entry in entries {
                entry.task.cancel()
                if !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished {
                    entry.loadingRequest.finishLoading(with: NSError(
                        domain: NSURLErrorDomain,
                        code: NSURLErrorCancelled,
                        userInfo: [NSLocalizedDescriptionKey: "Cancelled"]
                    ))
                }
            }
            self.session?.invalidateAndCancel()
            self.session = nil
        }
    }

    // MARK: - AVAssetResourceLoaderDelegate

    func resourceLoader(
        _ resourceLoader: AVAssetResourceLoader,
        shouldWaitForLoadingOfRequestedResource loadingRequest: AVAssetResourceLoadingRequest
    ) -> Bool {
        guard !isInvalidated,
              let session = session,
              let reqUrl = loadingRequest.request.url,
              let originalUrl = Self.restoreOriginalUrl(from: reqUrl) else {
            return false
        }

        var request = URLRequest(url: originalUrl)
        request.httpMethod = "GET"
        request.cachePolicy = .reloadIgnoringLocalCacheData
        for (k, v) in headers {
            request.setValue(v, forHTTPHeaderField: k)
        }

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

        let task = session.dataTask(with: request)
        let entry = RequestEntry(loadingRequest: loadingRequest, task: task)
        entriesByTaskId[task.taskIdentifier] = entry
        taskIdByRequestId[ObjectIdentifier(loadingRequest)] = task.taskIdentifier
        task.resume()
        return true
    }

    func resourceLoader(
        _ resourceLoader: AVAssetResourceLoader,
        didCancel loadingRequest: AVAssetResourceLoadingRequest
    ) {
        let reqId = ObjectIdentifier(loadingRequest)
        if let taskId = taskIdByRequestId.removeValue(forKey: reqId),
           let entry = entriesByTaskId.removeValue(forKey: taskId) {
            entry.task.cancel()
        }
    }

    // MARK: - URLSessionDataDelegate

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard !isInvalidated, let entry = entriesByTaskId[dataTask.taskIdentifier] else {
            completionHandler(.cancel)
            return
        }

        if let http = response as? HTTPURLResponse {
            if http.statusCode >= 400 {
                removeEntry(taskId: dataTask.taskIdentifier)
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
                    removeEntry(taskId: dataTask.taskIdentifier)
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

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard !isInvalidated, let entry = entriesByTaskId[dataTask.taskIdentifier] else { return }
        guard !entry.loadingRequest.isCancelled && !entry.loadingRequest.isFinished else {
            removeEntry(taskId: dataTask.taskIdentifier)
            dataTask.cancel()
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
                removeEntry(taskId: dataTask.taskIdentifier)
                entry.loadingRequest.finishLoading()
                dataTask.cancel()
            }
            return
        }

        dataRequest.respond(with: data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let entry = removeEntry(taskId: task.taskIdentifier) else { return }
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

    // MARK: - Helpers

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
