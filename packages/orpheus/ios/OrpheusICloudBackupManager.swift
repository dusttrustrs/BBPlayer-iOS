import Foundation
import UIKit
import UniformTypeIdentifiers

final class OrpheusICloudBackupManager: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate, @unchecked Sendable {
    static let shared = OrpheusICloudBackupManager()

    private let ioQueue = DispatchQueue(label: "com.bbplayer.orpheus.icloud", qos: .userInitiated)
    private let bookmarkKey = "bbplayer.icloud.backup.folderBookmark"
    private let folderNameKey = "bbplayer.icloud.backup.folderName"
    private let defaults = UserDefaults.standard

    private var activePickCompletion: (([String: Any]) -> Void)?
    private var activePickErrorCompletion: ((Error) -> Void)?

    private override init() {
        super.init()
    }

    private enum ResolvedDirectory {
        case folder(url: URL, name: String)
        case container(url: URL, name: String)
    }

    private func makeError(_ message: String, code: Int = 1) -> NSError {
        return NSError(
            domain: "OrpheusICloudBackup",
            code: code,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
    }

    private func validateFileName(_ fileName: String) throws -> String {
        let trimmed = fileName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              !trimmed.contains("/"),
              !trimmed.contains("\\"),
              !trimmed.contains(".."),
              !trimmed.hasPrefix(".") else {
            throw makeError("无效的备份文件名", code: 2)
        }
        return trimmed
    }

    private func hasUbiquityContainer() -> Bool {
        return FileManager.default.url(forUbiquityContainerIdentifier: nil) != nil
    }

    private func resolveSavedFolder() -> (url: URL, name: String)? {
        guard let bookmarkData = defaults.data(forKey: bookmarkKey) else {
            return nil
        }
        var isStale = false
        guard let url = try? URL(
            resolvingBookmarkData: bookmarkData,
            options: [],
            relativeTo: nil,
            bookmarkDataIsStale: &isStale
        ) else {
            return nil
        }

        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
        }

        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else {
            return nil
        }

        if isStale, let refreshed = try? url.bookmarkData(
            options: .minimalBookmark,
            includingResourceValuesForKeys: nil,
            relativeTo: nil
        ) {
            defaults.set(refreshed, forKey: bookmarkKey)
        }

        let savedName = defaults.string(forKey: folderNameKey)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let displayName = (savedName?.isEmpty == false) ? savedName! : url.lastPathComponent
        return (url, displayName)
    }

    private func resolveUbiquityBackupDir() -> (url: URL, name: String)? {
        guard let containerURL = FileManager.default.url(forUbiquityContainerIdentifier: nil) else {
            return nil
        }
        let backupsURL = containerURL
            .appendingPathComponent("Documents", isDirectory: true)
            .appendingPathComponent("Backups", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: backupsURL, withIntermediateDirectories: true)
            return (backupsURL, "iCloud 云盘/BBPlayer")
        } catch {
            return nil
        }
    }

    private func resolveActiveDirectory() -> ResolvedDirectory? {
        if let folder = resolveSavedFolder() {
            return .folder(url: folder.url, name: folder.name)
        }
        if let container = resolveUbiquityBackupDir() {
            return .container(url: container.url, name: container.name)
        }
        return nil
    }

    private func isBackupFileName(_ name: String) -> Bool {
        if name.hasSuffix(".bbplayer") {
            return true
        }
        return name.hasPrefix("bbplayer-backup-") && name.hasSuffix(".zip")
    }

    private func logicalName(from entryName: String) -> (name: String, isPlaceholder: Bool) {
        if entryName.hasPrefix(".") && entryName.hasSuffix(".icloud") {
            let start = entryName.index(after: entryName.startIndex)
            let end = entryName.index(entryName.endIndex, offsetBy: -".icloud".count)
            if start < end {
                return (String(entryName[start..<end]), true)
            }
        }
        return (entryName, false)
    }

    private func fileURL(from rawUri: String) -> URL? {
        let trimmed = rawUri.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if trimmed.hasPrefix("file://") {
            if let parsed = URL(string: trimmed), parsed.isFileURL {
                return parsed
            }
            let stripped = String(trimmed.dropFirst("file://".count))
            let decoded = stripped.removingPercentEncoding ?? stripped
            return URL(fileURLWithPath: decoded)
        }
        return URL(fileURLWithPath: trimmed)
    }

    func getStatus(completion: @escaping ([String: Any]) -> Void) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                completion([
                    "available": false,
                    "mode": "unconfigured",
                    "directoryName": NSNull(),
                    "hasUbiquityContainer": false
                ])
                return
            }

            let ubiquityAvailable = self.hasUbiquityContainer()
            if let resolved = self.resolveActiveDirectory() {
                switch resolved {
                case .folder(_, let name):
                    completion([
                        "available": true,
                        "mode": "folder",
                        "directoryName": name,
                        "hasUbiquityContainer": ubiquityAvailable
                    ])
                case .container(_, let name):
                    completion([
                        "available": true,
                        "mode": "container",
                        "directoryName": name,
                        "hasUbiquityContainer": true
                    ])
                }
            } else {
                completion([
                    "available": false,
                    "mode": "unconfigured",
                    "directoryName": NSNull(),
                    "hasUbiquityContainer": ubiquityAvailable
                ])
            }
        }
    }

    func pickFolder(
        completion: @escaping ([String: Any]) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                completion(["selected": false])
                return
            }

            if let prev = self.activePickCompletion {
                self.activePickCompletion = nil
                self.activePickErrorCompletion = nil
                prev(["selected": false])
            }

            guard let topVC = Self.topViewController() else {
                onError(self.makeError("无法获取当前界面以打开 iCloud 目录选择器", code: 3))
                return
            }

            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder])
            picker.allowsMultipleSelection = false
            picker.shouldShowFileExtensions = true
            picker.delegate = self
            picker.presentationController?.delegate = self

            if let ubiquityURL = FileManager.default.url(forUbiquityContainerIdentifier: nil) {
                picker.directoryURL = ubiquityURL
            }

            self.activePickCompletion = completion
            self.activePickErrorCompletion = onError
            topVC.present(picker, animated: true)
        }
    }

    func clearFolder() -> Bool {
        defaults.removeObject(forKey: bookmarkKey)
        defaults.removeObject(forKey: folderNameKey)
        return true
    }

    func listBackups(
        completion: @escaping ([[String: Any]]) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                completion([])
                return
            }
            guard let resolved = self.resolveActiveDirectory() else {
                completion([])
                return
            }

            let dirURL: URL
            let needsScope: Bool
            switch resolved {
            case .folder(let url, _):
                dirURL = url
                needsScope = true
            case .container(let url, _):
                dirURL = url
                needsScope = false
            }

            let accessed = needsScope ? dirURL.startAccessingSecurityScopedResource() : false
            defer {
                if accessed {
                    dirURL.stopAccessingSecurityScopedResource()
                }
            }

            var coordError: NSError?
            var innerError: Error?
            var entryMap: [String: [String: Any]] = [:]

            let coordinator = NSFileCoordinator()
            coordinator.coordinate(readingItemAt: dirURL, options: [], error: &coordError) { readURL in
                do {
                    let keys: Set<URLResourceKey> = [
                        .isDirectoryKey,
                        .fileSizeKey,
                        .contentModificationDateKey,
                        .ubiquitousItemDownloadingStatusKey
                    ]
                    // 不跳过隐藏文件，以发现其他设备同步过来的 .xxx.icloud 占位文件
                    let urls = try FileManager.default.contentsOfDirectory(
                        at: readURL,
                        includingPropertiesForKeys: Array(keys),
                        options: []
                    )

                    for url in urls {
                        let rawName = url.lastPathComponent
                        let parsed = self.logicalName(from: rawName)
                        guard self.isBackupFileName(parsed.name) else { continue }

                        let values = try? url.resourceValues(forKeys: keys)
                        if values?.isDirectory == true { continue }

                        let status = values?.ubiquitousItemDownloadingStatus
                        let isDownloaded: Bool
                        if parsed.isPlaceholder {
                            isDownloaded = false
                        } else if let status = status {
                            isDownloaded = (status == .current || status == .downloaded)
                        } else {
                            isDownloaded = true
                        }

                        let size = Int64(values?.fileSize ?? 0)
                        let modifiedMs = (values?.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000.0
                        let record: [String: Any] = [
                            "name": parsed.name,
                            "size": size,
                            "lastModifiedMs": modifiedMs,
                            "isDownloaded": isDownloaded
                        ]

                        if let existing = entryMap[parsed.name] {
                            let existingDownloaded = (existing["isDownloaded"] as? Bool) ?? false
                            if !existingDownloaded && isDownloaded {
                                entryMap[parsed.name] = record
                            }
                        } else {
                            entryMap[parsed.name] = record
                        }
                    }
                } catch {
                    innerError = error
                }
            }

            if let error = coordError ?? innerError {
                onError(self.makeError("读取 iCloud 备份列表失败：\(error.localizedDescription)", code: 4))
                return
            }

            let sorted = entryMap.values.sorted { lhs, rhs in
                let lt = (lhs["lastModifiedMs"] as? Double) ?? 0
                let rt = (rhs["lastModifiedMs"] as? Double) ?? 0
                if lt != rt {
                    return lt > rt
                }
                let ln = (lhs["name"] as? String) ?? ""
                let rn = (rhs["name"] as? String) ?? ""
                return ln > rn
            }
            completion(sorted)
        }
    }

    func uploadBackup(
        localFileUri: String,
        fileName: String,
        completion: @escaping ([String: Any]) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else { return }

            let safeName: String
            do {
                safeName = try self.validateFileName(fileName)
            } catch {
                onError(error)
                return
            }

            guard let sourceURL = self.fileURL(from: localFileUri),
                  FileManager.default.fileExists(atPath: sourceURL.path) else {
                onError(self.makeError("未找到待上传的本地备份文件", code: 5))
                return
            }

            guard let resolved = self.resolveActiveDirectory() else {
                onError(self.makeError("请先选择 iCloud 备份目录", code: 6))
                return
            }

            let dirURL: URL
            let needsScope: Bool
            switch resolved {
            case .folder(let url, _):
                dirURL = url
                needsScope = true
            case .container(let url, _):
                dirURL = url
                needsScope = false
            }

            let accessed = needsScope ? dirURL.startAccessingSecurityScopedResource() : false
            defer {
                if accessed {
                    dirURL.stopAccessingSecurityScopedResource()
                }
            }

            let data: Data
            do {
                data = try Data(contentsOf: sourceURL)
            } catch {
                onError(self.makeError("读取本地备份文件失败：\(error.localizedDescription)", code: 7))
                return
            }

            let destURL = dirURL.appendingPathComponent(safeName)
            var coordError: NSError?
            var innerError: Error?
            var modifiedMs: Double = Date().timeIntervalSince1970 * 1000.0

            let coordinator = NSFileCoordinator()
            coordinator.coordinate(writingItemAt: destURL, options: .forReplacing, error: &coordError) { writeURL in
                do {
                    try data.write(to: writeURL, options: .atomic)
                    if let attrs = try? FileManager.default.attributesOfItem(atPath: writeURL.path),
                       let modDate = attrs[.modificationDate] as? Date {
                        modifiedMs = modDate.timeIntervalSince1970 * 1000.0
                    }
                } catch {
                    innerError = error
                }
            }

            if let error = coordError ?? innerError {
                onError(self.makeError("写入 iCloud 备份失败：\(error.localizedDescription)", code: 8))
                return
            }

            completion([
                "name": safeName,
                "size": Int64(data.count),
                "lastModifiedMs": modifiedMs
            ])
        }
    }

    func downloadBackupToCache(
        fileName: String,
        completion: @escaping (String) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else { return }

            let safeName: String
            do {
                safeName = try self.validateFileName(fileName)
            } catch {
                onError(error)
                return
            }

            guard let resolved = self.resolveActiveDirectory() else {
                onError(self.makeError("请先选择 iCloud 备份目录", code: 6))
                return
            }

            let dirURL: URL
            let needsScope: Bool
            switch resolved {
            case .folder(let url, _):
                dirURL = url
                needsScope = true
            case .container(let url, _):
                dirURL = url
                needsScope = false
            }

            let accessed = needsScope ? dirURL.startAccessingSecurityScopedResource() : false
            defer {
                if accessed {
                    dirURL.stopAccessingSecurityScopedResource()
                }
            }

            let targetURL = dirURL.appendingPathComponent(safeName)
            let placeholderURL = dirURL.appendingPathComponent(".\(safeName).icloud")
            let fm = FileManager.default

            if !self.isLocalFileReady(url: targetURL) {
                let requestURL = fm.fileExists(atPath: placeholderURL.path) ? placeholderURL : targetURL
                do {
                    try fm.startDownloadingUbiquitousItem(at: requestURL)
                } catch {
                    if !fm.fileExists(atPath: targetURL.path) {
                        onError(self.makeError("无法从 iCloud 下载备份：\(error.localizedDescription)", code: 9))
                        return
                    }
                }

                let deadline = Date().addingTimeInterval(30.0)
                while Date() < deadline {
                    if self.isLocalFileReady(url: targetURL) {
                        break
                    }
                    Thread.sleep(forTimeInterval: 0.2)
                }

                guard self.isLocalFileReady(url: targetURL) else {
                    onError(self.makeError("等待 iCloud 下载超时，请检查网络或稍后重试", code: 10))
                    return
                }
            }

            guard let cacheRoot = fm.urls(for: .cachesDirectory, in: .userDomainMask).first else {
                onError(self.makeError("无法访问应用缓存目录", code: 11))
                return
            }
            let cacheURL = cacheRoot.appendingPathComponent("bbplayer-icloud-restore.bbplayer")

            var coordError: NSError?
            var innerError: Error?
            let coordinator = NSFileCoordinator()
            coordinator.coordinate(readingItemAt: targetURL, options: [], error: &coordError) { readURL in
                do {
                    if fm.fileExists(atPath: cacheURL.path) {
                        try fm.removeItem(at: cacheURL)
                    }
                    try fm.copyItem(at: readURL, to: cacheURL)
                } catch {
                    innerError = error
                }
            }

            if let error = coordError ?? innerError {
                onError(self.makeError("读取 iCloud 备份失败：\(error.localizedDescription)", code: 12))
                return
            }

            completion(cacheURL.absoluteString)
        }
    }

    func deleteBackup(
        fileName: String,
        completion: @escaping (Bool) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else { return }

            let safeName: String
            do {
                safeName = try self.validateFileName(fileName)
            } catch {
                onError(error)
                return
            }

            guard let resolved = self.resolveActiveDirectory() else {
                onError(self.makeError("请先选择 iCloud 备份目录", code: 6))
                return
            }

            let dirURL: URL
            let needsScope: Bool
            switch resolved {
            case .folder(let url, _):
                dirURL = url
                needsScope = true
            case .container(let url, _):
                dirURL = url
                needsScope = false
            }

            let accessed = needsScope ? dirURL.startAccessingSecurityScopedResource() : false
            defer {
                if accessed {
                    dirURL.stopAccessingSecurityScopedResource()
                }
            }

            let fm = FileManager.default
            let targetURL = dirURL.appendingPathComponent(safeName)
            let placeholderURL = dirURL.appendingPathComponent(".\(safeName).icloud")
            let deleteCandidate: URL
            if fm.fileExists(atPath: targetURL.path) {
                deleteCandidate = targetURL
            } else if fm.fileExists(atPath: placeholderURL.path) {
                deleteCandidate = placeholderURL
            } else {
                completion(true)
                return
            }

            var coordError: NSError?
            var innerError: Error?
            let coordinator = NSFileCoordinator()
            coordinator.coordinate(writingItemAt: deleteCandidate, options: .forDeleting, error: &coordError) { itemURL in
                do {
                    try fm.removeItem(at: itemURL)
                } catch {
                    innerError = error
                }
            }

            if let error = coordError ?? innerError {
                onError(self.makeError("删除 iCloud 备份失败：\(error.localizedDescription)", code: 13))
                return
            }

            completion(true)
        }
    }

    private func isLocalFileReady(url: URL) -> Bool {
        guard FileManager.default.fileExists(atPath: url.path) else {
            return false
        }
        guard let values = try? url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]),
              let status = values.ubiquitousItemDownloadingStatus else {
            return true
        }
        return status == .current || status == .downloaded
    }

    // MARK: - UIDocumentPickerDelegate

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else {
            finishPick(with: ["selected": false])
            return
        }

        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
        }

        do {
            let bookmark = try url.bookmarkData(
                options: .minimalBookmark,
                includingResourceValuesForKeys: nil,
                relativeTo: nil
            )
            let name = url.lastPathComponent.isEmpty ? "iCloud 目录" : url.lastPathComponent
            defaults.set(bookmark, forKey: bookmarkKey)
            defaults.set(name, forKey: folderNameKey)
            finishPick(with: [
                "selected": true,
                "directoryName": name
            ])
        } catch {
            finishPick(withError: makeError("保存目录访问权限失败：\(error.localizedDescription)", code: 14))
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishPick(with: ["selected": false])
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finishPick(with: ["selected": false])
    }

    private func finishPick(with result: [String: Any]) {
        DispatchQueue.main.async {
            if let callback = self.activePickCompletion {
                self.activePickCompletion = nil
                self.activePickErrorCompletion = nil
                callback(result)
            }
        }
    }

    private func finishPick(withError error: Error) {
        DispatchQueue.main.async {
            if let onError = self.activePickErrorCompletion {
                self.activePickCompletion = nil
                self.activePickErrorCompletion = nil
                onError(error)
            }
        }
    }

    private static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .filter { $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive }

        let keyWindow = scenes
            .flatMap { $0.windows }
            .first { $0.isKeyWindow } ?? scenes.flatMap { $0.windows }.first

        var top = keyWindow?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }
}
