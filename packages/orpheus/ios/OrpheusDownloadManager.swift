import Foundation
import AVFoundation
import ExpoModulesCore
import MMKV

class OrpheusDownloadManager: NSObject, URLSessionDownloadDelegate {
    static let shared = OrpheusDownloadManager()
    
    private let stateQueue = DispatchQueue(label: "com.orpheus.download.state")
    
    private var urlSession: URLSession!
    private var downloadTasks: [String: DownloadState] = [:] // Map taskID/url to state
    private var activeTasks: [String: URLSessionDownloadTask] = [:] // Map ID to task
    private var trackMap: [String: Track] = [:] // Map ID to Track metadata
    private var downloadAudioOnly: Bool = true
    private var fallbackUrlsMap: [String: [String]] = [:] // Remaining CDN fallback URLs per track ID
    private var isBilibiliMap: [String: Bool] = [:] // Whether task needs Bilibili Referer/UA headers
    private var lastProgressNotifyAt: [String: TimeInterval] = [:]
    var onDownloadUpdated: ((DownloadTask) -> Void)?

    func setDownloadAudioOnly(_ audioOnly: Bool) {
        stateQueue.sync {
            self.downloadAudioOnly = audioOnly
        }
    }
    
    override init() {
        super.init()
        // 使用进程内 default URLSession（应用已启用 audio 后台模式），避免 iOS 15~18
        // 在自签/巨魔/VPN 环境下使用 background session 被 nsurlsessiond 拒绝或丢弃 Referer 导致下载失败。
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 600
        config.httpMaximumConnectionsPerHost = 4
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        urlSession = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        
        restoreTasks()
    }
    
    func downloadTrack(track: Track) {
        let trackId = track.id
        stateQueue.sync {
            if let existing = activeTasks[trackId] {
                existing.cancel()
                activeTasks.removeValue(forKey: trackId)
            }
            trackMap[trackId] = track
            downloadTasks[trackId] = .queued
            fallbackUrlsMap.removeValue(forKey: trackId)
            isBilibiliMap[trackId] = track.url.starts(with: "orpheus://bilibili")
            lastProgressNotifyAt.removeValue(forKey: trackId)
            saveTasksLocked()
        }
        notifyUpdate(id: trackId, state: .queued, track: track)

        let urlString = track.url
        if urlString.starts(with: "orpheus://bilibili") {
            resolveAndDownload(track: track)
        } else {
            startDownload(urls: [urlString], track: track, isBilibili: false)
        }
    }

    func resumeDownload(id: String) {
        guard let track = stateQueue.sync(execute: { trackMap[id] }) else { return }
        downloadTrack(track: track)
    }

    private func markFailed(id: String, track: Track?) {
        var resolvedTrack = track
        stateQueue.sync {
            downloadTasks[id] = .failed
            activeTasks.removeValue(forKey: id)
            fallbackUrlsMap.removeValue(forKey: id)
            lastProgressNotifyAt.removeValue(forKey: id)
            if resolvedTrack == nil {
                resolvedTrack = trackMap[id]
            }
            saveTasksLocked()
        }
        notifyUpdate(id: id, state: .failed, track: resolvedTrack)
    }
    
    private func resolveAndDownload(track: Track) {
        guard let uri = URL(string: track.url),
              let components = URLComponents(url: uri, resolvingAgainstBaseURL: false),
              let bvid = components.queryItems?.first(where: { $0.name == "bvid" })?.value,
              !bvid.isEmpty else {
            markFailed(id: track.id, track: track)
            return
        }
        
        let rawCid = components.queryItems?.first(where: { $0.name == "cid" })?.value
        if let cid = rawCid, !cid.isEmpty, cid != "0" {
            fetchAndStartBilibiliDownload(bvid: bvid, cid: cid, track: track)
        } else {
            // 单 P 视频的内部 URI 不包含 cid，需先拉取分 P 列表获取默认 cid
            BilibiliApi.shared.getPageList(bvid: bvid) { [weak self] result in
                DispatchQueue.main.async {
                    switch result {
                    case .success(let cidInt):
                        self?.fetchAndStartBilibiliDownload(bvid: bvid, cid: String(cidInt), track: track)
                    case .failure:
                        self?.markFailed(id: track.id, track: track)
                    }
                }
            }
        }
    }

    private func fetchAndStartBilibiliDownload(bvid: String, cid: String, track: Track) {
        let isAudioOnly = stateQueue.sync { self.downloadAudioOnly }
        if !isAudioOnly {
            BilibiliApi.shared.getPlayUrl(bvid: bvid, cid: cid) { [weak self] result in
                DispatchQueue.main.async {
                    guard let self = self else { return }
                    switch result {
                    case .success(let realUrl):
                        self.startDownload(urls: [realUrl], track: track, isBilibili: true)
                    case .failure:
                        self.fetchDashAudioAndDownload(bvid: bvid, cid: cid, track: track)
                    }
                }
            }
            return
        }
        fetchDashAudioAndDownload(bvid: bvid, cid: cid, track: track)
    }

    private func fetchDashAudioAndDownload(bvid: String, cid: String, track: Track) {
        // 优先走支持首选音质与多 CDN 候选列表的 DASH 解析接口，与播放链路完全对齐
        BilibiliApi.shared.getPlayUrlWithQuality(
            bvid: bvid,
            cid: cid,
            trackId: track.id,
            updateLiveState: false
        ) { [weak self] result in
            DispatchQueue.main.async {
                guard let self = self else { return }
                switch result {
                case .success(let resolved):
                    var candidates: [String] = []
                    var seen = Set<String>()
                    let allUrls = [resolved.url] + resolved.backupUrls + (resolved.fallbackUrl.map { [$0] } ?? [])
                    for candidate in allUrls {
                        let trimmed = candidate.trimmingCharacters(in: .whitespacesAndNewlines)
                        if !trimmed.isEmpty && !seen.contains(trimmed) {
                            seen.insert(trimmed)
                            candidates.append(trimmed)
                        }
                    }
                    if candidates.isEmpty {
                        self.fallbackLegacyPlayUrl(bvid: bvid, cid: cid, track: track)
                    } else {
                        self.startDownload(urls: candidates, track: track, isBilibili: true)
                    }
                case .failure:
                    self.fallbackLegacyPlayUrl(bvid: bvid, cid: cid, track: track)
                }
            }
        }
    }

    private func fallbackLegacyPlayUrl(bvid: String, cid: String, track: Track) {
        BilibiliApi.shared.getPlayUrl(bvid: bvid, cid: cid) { [weak self] result in
            DispatchQueue.main.async {
                guard let self = self else { return }
                switch result {
                case .success(let realUrl):
                    self.startDownload(urls: [realUrl], track: track, isBilibili: true)
                case .failure:
                    self.markFailed(id: track.id, track: track)
                }
            }
        }
    }
    
    private func notifyUpdate(
        id: String,
        state: DownloadState,
        track: Track?,
        percent: Double? = nil,
        bytesDownloaded: Double? = nil,
        contentLength: Double? = nil
    ) {
        let task = DownloadTask()
        task.id = id
        task.state = state
        task.track = track
        
        if let percent = percent {
            task.percentDownloaded = percent
        } else if state == .completed {
            task.percentDownloaded = 1.0
        }
        if let bytesDownloaded = bytesDownloaded {
            task.bytesDownloaded = bytesDownloaded
        }
        if let contentLength = contentLength {
            task.contentLength = contentLength
        }
        
        DispatchQueue.main.async { [weak self] in
            self?.onDownloadUpdated?(task)
        }
    }

    private func buildRequest(for url: String, isBilibili: Bool) -> URLRequest? {
        guard let nsUrl = URL(string: url) else { return nil }
        var request = URLRequest(url: nsUrl)
        let lower = url.lowercased()
        let needsBilibiliHeaders =
            isBilibili ||
            lower.contains("bilivideo.") ||
            lower.contains("akamaized.net") ||
            lower.contains("hdslb.com") ||
            lower.contains("biliapi.")
        if needsBilibiliHeaders {
            request.setValue("https://www.bilibili.com/", forHTTPHeaderField: "Referer")
            request.setValue(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                forHTTPHeaderField: "User-Agent"
            )
            request.setValue("*/*", forHTTPHeaderField: "Accept")
        }
        return request
    }
    
    private func startDownload(urls: [String], track: Track, isBilibili: Bool) {
        guard let firstUrl = urls.first,
              let request = buildRequest(for: firstUrl, isBilibili: isBilibili) else {
            markFailed(id: track.id, track: track)
            return
        }
        let remaining = Array(urls.dropFirst())
        
        stateQueue.sync {
            if let existing = activeTasks[track.id] {
                existing.cancel()
            }
            let task = urlSession.downloadTask(with: request)
            task.taskDescription = track.id
            
            trackMap[track.id] = track
            activeTasks[track.id] = task
            downloadTasks[track.id] = .downloading
            fallbackUrlsMap[track.id] = remaining
            isBilibiliMap[track.id] = isBilibili
            lastProgressNotifyAt[track.id] = 0
            
            task.resume()
            saveTasksLocked()
        }
        
        notifyUpdate(id: track.id, state: .downloading, track: track, percent: 0, bytesDownloaded: 0, contentLength: 0)
    }

    private func tryNextFallbackLocked(id: String) -> Bool {
        guard var remaining = fallbackUrlsMap[id], !remaining.isEmpty,
              let track = trackMap[id] else {
            return false
        }
        let isBilibili = isBilibiliMap[id] ?? track.url.starts(with: "orpheus://bilibili")
        while !remaining.isEmpty {
            let nextUrl = remaining.removeFirst()
            if let request = buildRequest(for: nextUrl, isBilibili: isBilibili) {
                let task = urlSession.downloadTask(with: request)
                task.taskDescription = id
                activeTasks[id] = task
                downloadTasks[id] = .downloading
                fallbackUrlsMap[id] = remaining
                lastProgressNotifyAt[id] = 0
                task.resume()
                saveTasksLocked()
                return true
            }
        }
        fallbackUrlsMap[id] = []
        return false
    }
    
    func removeDownload(id: String) {
        stateQueue.sync {
            if let task = activeTasks[id] {
                task.cancel()
                activeTasks.removeValue(forKey: id)
            }
            
            let fileManager = FileManager.default
            let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
            let dest = docs.appendingPathComponent("downloads/\(id).mp4")
            try? fileManager.removeItem(at: dest)
            
            downloadTasks.removeValue(forKey: id)
            trackMap.removeValue(forKey: id)
            fallbackUrlsMap.removeValue(forKey: id)
            isBilibiliMap.removeValue(forKey: id)
            lastProgressNotifyAt.removeValue(forKey: id)
            
            saveTasksLocked()
        }
        notifyUpdate(id: id, state: .removing, track: nil)
    }
    
    func removeAllDownloads() {
        stateQueue.sync {
            for (_, task) in activeTasks {
                task.cancel()
            }
            activeTasks.removeAll()
            
            let fileManager = FileManager.default
            let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
            let downloadsDir = docs.appendingPathComponent("downloads")
            try? fileManager.removeItem(at: downloadsDir)
            
            downloadTasks.removeAll()
            trackMap.removeAll()
            fallbackUrlsMap.removeAll()
            isBilibiliMap.removeAll()
            lastProgressNotifyAt.removeAll()
            
            saveTasksLocked()
        }
    }
    
    // MARK: - Persistence
    
    private let KEY_SAVED_TASKS = "saved_download_tasks"
    
    private struct SavedTrack: Codable {
        let id: String
        let url: String
        let title: String?
        let artist: String?
        let artwork: String?
        let duration: Double?
    }
    
    private struct PersistedTask: Codable {
        let id: String
        let state: Int
        let track: SavedTrack
    }
    
    private func toSavedTrack(_ track: Track) -> SavedTrack {
        return SavedTrack(
            id: track.id,
            url: track.url,
            title: track.title,
            artist: track.artist,
            artwork: track.artwork,
            duration: track.duration
        )
    }
    
    private func fromSavedTrack(_ saved: SavedTrack) -> Track {
        let t = Track()
        t.id = saved.id
        t.url = saved.url
        t.title = saved.title
        t.artist = saved.artist
        t.artwork = saved.artwork
        t.duration = saved.duration
        return t
    }
    
    private func saveTasks() {
        stateQueue.sync {
            saveTasksLocked()
        }
    }
    
    private func saveTasksLocked() {
        let tasksToSave = trackMap.map { (id, track) -> PersistedTask in
            let state = downloadTasks[id] ?? .queued
            return PersistedTask(id: id, state: state.rawValue, track: toSavedTrack(track))
        }
        
        if let data = try? JSONEncoder().encode(tasksToSave) {
            MMKV.default()?.set(data, forKey: KEY_SAVED_TASKS)
        }
    }
    
    private func restoreTasks() {
        guard let data = MMKV.default()?.data(forKey: KEY_SAVED_TASKS),
              let persisted = try? JSONDecoder().decode([PersistedTask].self, from: data) else {
            return
        }
        
        let fileManager = FileManager.default
        let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
        let downloadsDir = docs.appendingPathComponent("downloads")
        var tracksToResume: [Track] = []

        stateQueue.sync {
            for p in persisted {
                let track = fromSavedTrack(p.track)
                trackMap[p.id] = track
                var restoredState = DownloadState(rawValue: p.state) ?? .queued
                let dest = downloadsDir.appendingPathComponent("\(p.id).mp4")
                let fileExists = fileManager.fileExists(atPath: dest.path)
                if fileExists {
                    restoredState = .completed
                } else if restoredState == .downloading || restoredState == .queued {
                    tracksToResume.append(track)
                }
                downloadTasks[p.id] = restoredState
            }
            saveTasksLocked()
        }

        if !tracksToResume.isEmpty {
            DispatchQueue.main.async { [weak self] in
                for track in tracksToResume {
                    self?.downloadTrack(track: track)
                }
            }
        }
    }
    
    // MARK: - Delegate

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        guard let id = downloadTask.taskDescription else { return }
        let now = Date().timeIntervalSince1970
        var shouldNotify = false
        var track: Track?
        stateQueue.sync {
            guard activeTasks[id] === downloadTask else { return }
            let last = lastProgressNotifyAt[id] ?? 0
            if now - last >= 0.2 {
                lastProgressNotifyAt[id] = now
                shouldNotify = true
                track = trackMap[id]
            }
        }
        guard shouldNotify else { return }
        let percent = totalBytesExpectedToWrite > 0
            ? min(1.0, max(0.0, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)))
            : 0.0
        notifyUpdate(
            id: id,
            state: .downloading,
            track: track,
            percent: percent,
            bytesDownloaded: Double(totalBytesWritten),
            contentLength: Double(max(0, totalBytesExpectedToWrite))
        )
    }
    
    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let id = downloadTask.taskDescription else { return }

        // 校验 HTTP 状态码，防止将 403/404 错误响应页保存为音频文件
        if let httpResponse = downloadTask.response as? HTTPURLResponse,
           !(200..<300).contains(httpResponse.statusCode) {
            var didFallback = false
            var track: Track?
            stateQueue.sync {
                guard activeTasks[id] === downloadTask else { return }
                if tryNextFallbackLocked(id: id) {
                    didFallback = true
                } else {
                    downloadTasks[id] = .failed
                    activeTasks.removeValue(forKey: id)
                    fallbackUrlsMap.removeValue(forKey: id)
                    saveTasksLocked()
                    track = trackMap[id]
                }
            }
            if !didFallback {
                notifyUpdate(id: id, state: .failed, track: track)
            }
            return
        }
        
        let fileManager = FileManager.default
        let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
        let downloadsDir = docs.appendingPathComponent("downloads")
        
        do {
            let fileAttrs = try fileManager.attributesOfItem(atPath: location.path)
            let fileSize = (fileAttrs[.size] as? NSNumber)?.int64Value ?? 0
            if fileSize <= 0 {
                throw NSError(domain: "OrpheusDownload", code: -1, userInfo: [NSLocalizedDescriptionKey: "Empty downloaded file"])
            }

            try fileManager.createDirectory(at: downloadsDir, withIntermediateDirectories: true)
            let dest = downloadsDir.appendingPathComponent("\(id).mp4")
            let rawDest = downloadsDir.appendingPathComponent("\(id)_raw.mp4")
            if fileManager.fileExists(atPath: rawDest.path) {
                try? fileManager.removeItem(at: rawDest)
            }
            try fileManager.moveItem(at: location, to: rawDest)

            let isAudioOnly = stateQueue.sync { self.downloadAudioOnly }
            if isAudioOnly {
                let asset = AVURLAsset(url: rawDest)
                let videoTracks = asset.tracks(withMediaType: .video)
                let audioTracks = asset.tracks(withMediaType: .audio)

                if !videoTracks.isEmpty && !audioTracks.isEmpty {
                    let composition = AVMutableComposition()
                    if let compositionAudioTrack = composition.addMutableTrack(
                        withMediaType: .audio,
                        preferredTrackID: kCMPersistentTrackID_Invalid
                    ), let sourceAudioTrack = audioTracks.first {
                        let timeRange = CMTimeRange(start: .zero, duration: asset.duration)
                        try? compositionAudioTrack.insertTimeRange(timeRange, of: sourceAudioTrack, at: .zero)

                        let exportDest = downloadsDir.appendingPathComponent("\(id)_export.m4a")
                        if fileManager.fileExists(atPath: exportDest.path) {
                            try? fileManager.removeItem(at: exportDest)
                        }

                        if let exportSession = AVAssetExportSession(
                            asset: composition,
                            presetName: AVAssetExportPresetAppleM4A
                        ) {
                            exportSession.outputURL = exportDest
                            exportSession.outputFileType = .m4a
                            let semaphore = DispatchSemaphore(value: 0)
                            exportSession.exportAsynchronously {
                                semaphore.signal()
                            }
                            _ = semaphore.wait(timeout: .now() + 30)

                            if exportSession.status == .completed && fileManager.fileExists(atPath: exportDest.path) {
                                if fileManager.fileExists(atPath: dest.path) {
                                    try? fileManager.removeItem(at: dest)
                                }
                                try fileManager.moveItem(at: exportDest, to: dest)
                                try? fileManager.removeItem(at: rawDest)
                            } else {
                                if fileManager.fileExists(atPath: dest.path) {
                                    try? fileManager.removeItem(at: dest)
                                }
                                try fileManager.moveItem(at: rawDest, to: dest)
                            }
                        } else {
                            if fileManager.fileExists(atPath: dest.path) {
                                try? fileManager.removeItem(at: dest)
                            }
                            try fileManager.moveItem(at: rawDest, to: dest)
                        }
                    } else {
                        if fileManager.fileExists(atPath: dest.path) {
                            try? fileManager.removeItem(at: dest)
                        }
                        try fileManager.moveItem(at: rawDest, to: dest)
                    }
                } else {
                    if fileManager.fileExists(atPath: dest.path) {
                        try? fileManager.removeItem(at: dest)
                    }
                    try fileManager.moveItem(at: rawDest, to: dest)
                }
            } else {
                if fileManager.fileExists(atPath: dest.path) {
                    try? fileManager.removeItem(at: dest)
                }
                try fileManager.moveItem(at: rawDest, to: dest)
            }

            let finalSize = ((try? fileManager.attributesOfItem(atPath: dest.path)[.size]) as? NSNumber)?.int64Value ?? fileSize

            var track: Track?
            var isCurrent = false
            stateQueue.sync {
                guard activeTasks[id] === downloadTask else { return }
                isCurrent = true
                downloadTasks[id] = .completed
                activeTasks.removeValue(forKey: id)
                fallbackUrlsMap.removeValue(forKey: id)
                lastProgressNotifyAt.removeValue(forKey: id)
                saveTasksLocked()
                track = trackMap[id]
            }

            if isCurrent, let t = track {
                // 同步副本到「文件」App 可见的 Documents/Music 目录
                let musicDir = docs.appendingPathComponent("Music")
                try? fileManager.createDirectory(at: musicDir, withIntermediateDirectories: true)
                let safeTitle = (t.title ?? id)
                    .replacingOccurrences(of: "/", with: "_")
                    .replacingOccurrences(of: ":", with: "_")
                    .replacingOccurrences(of: "\\", with: "_")
                let safeArtist = t.artist?
                    .replacingOccurrences(of: "/", with: "_")
                    .replacingOccurrences(of: ":", with: "_")
                    .replacingOccurrences(of: "\\", with: "_")
                let cleanName = (safeArtist != nil && !safeArtist!.isEmpty)
                    ? "\(safeArtist!) - \(safeTitle).m4a"
                    : "\(safeTitle).m4a"
                let musicDest = musicDir.appendingPathComponent(cleanName)
                try? fileManager.removeItem(at: musicDest)
                try? fileManager.copyItem(at: dest, to: musicDest)

                notifyUpdate(
                    id: id,
                    state: .completed,
                    track: t,
                    percent: 1.0,
                    bytesDownloaded: Double(finalSize),
                    contentLength: Double(finalSize)
                )
            }
        } catch {
            var didFallback = false
            var track: Track?
            stateQueue.sync {
                guard activeTasks[id] === downloadTask else { return }
                if tryNextFallbackLocked(id: id) {
                    didFallback = true
                } else {
                    downloadTasks[id] = .failed
                    activeTasks.removeValue(forKey: id)
                    fallbackUrlsMap.removeValue(forKey: id)
                    saveTasksLocked()
                    track = trackMap[id]
                }
            }
            if !didFallback {
                notifyUpdate(id: id, state: .failed, track: track)
            }
        }
    }
    
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let id = task.taskDescription else { return }
        
        if let error = error {
            var track: Track?
            var state: DownloadState = .failed
            var shouldNotify = false
            
            stateQueue.sync {
                guard activeTasks[id] === task else { return }
                if (error as NSError).code == NSURLErrorCancelled {
                    downloadTasks[id] = .stopped
                    state = .stopped
                    activeTasks.removeValue(forKey: id)
                    fallbackUrlsMap.removeValue(forKey: id)
                    saveTasksLocked()
                    return
                }
                if tryNextFallbackLocked(id: id) {
                    return
                }
                downloadTasks[id] = .failed
                state = .failed
                activeTasks.removeValue(forKey: id)
                fallbackUrlsMap.removeValue(forKey: id)
                saveTasksLocked()
                track = trackMap[id]
                shouldNotify = true
            }
            
            if shouldNotify && state == .failed {
                notifyUpdate(id: id, state: .failed, track: track)
            }
        }
    }
    
    func getDownloads() -> [DownloadTask] {
        return stateQueue.sync {
            return trackMap.map { (id, track) -> DownloadTask in
                let task = DownloadTask()
                task.id = id
                task.state = downloadTasks[id] ?? .queued
                task.track = track
                
                if task.state == .completed {
                    task.percentDownloaded = 1.0
                    task.contentLength = 0
                    let fileManager = FileManager.default
                    let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
                    let dest = docs.appendingPathComponent("downloads/\(id).mp4")
                    if let attrs = try? fileManager.attributesOfItem(atPath: dest.path),
                       let size = attrs[.size] as? Double {
                        task.contentLength = size
                        task.bytesDownloaded = size
                    }
                } else if let active = activeTasks[id] {
                    task.bytesDownloaded = Double(active.countOfBytesReceived)
                    task.contentLength = Double(active.countOfBytesExpectedToReceive)
                    task.percentDownloaded = task.contentLength > 0 ? task.bytesDownloaded / task.contentLength : 0
                }
                
                return task
            }
        }
    }
    
    func multiDownload(tracks: [Track]) {
        for track in tracks {
            downloadTrack(track: track)
        }
    }
    
    func getDownloadStatusByIds(ids: [String]) -> [String: Int] {
        return stateQueue.sync {
            var result: [String: Int] = [:]
            for id in ids {
                if let state = downloadTasks[id] {
                    result[id] = state.rawValue
                }
            }
            return result
        }
    }
    
    func clearUncompletedTasks() {
        stateQueue.sync {
            // Need to remove tasks physically too
            let idsShouldRemove = downloadTasks.filter { $0.value != .completed }.map { $0.key }
            
            let fileManager = FileManager.default
            let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
            
            for id in idsShouldRemove {
                if let task = activeTasks[id] {
                    task.cancel()
                    activeTasks.removeValue(forKey: id)
                }
                
                let dest = docs.appendingPathComponent("downloads/\(id).mp4")
                try? fileManager.removeItem(at: dest)
                
                downloadTasks.removeValue(forKey: id)
                trackMap.removeValue(forKey: id)
                fallbackUrlsMap.removeValue(forKey: id)
                isBilibiliMap.removeValue(forKey: id)
                lastProgressNotifyAt.removeValue(forKey: id)
            }
            
            saveTasksLocked()
        }
    }
    
    func getUncompletedTasks() -> [DownloadTask] {
        // Safe to call getDownloads() (which syncs) then filter
        return getDownloads().filter { $0.state != .completed }
    }

    func getCompletedTasks() -> [DownloadTask] {
        return getDownloads().filter { $0.state == .completed }
    }
    
    func getDownloadedFileUrl(id: String) -> URL? {
        let fileManager = FileManager.default
        let docs = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first!
        let dest = docs.appendingPathComponent("downloads/\(id).mp4")
        
        if fileManager.fileExists(atPath: dest.path) {
            return dest
        }
        return nil
    }
}
