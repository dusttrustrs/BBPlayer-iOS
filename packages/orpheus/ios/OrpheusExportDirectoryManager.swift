import ExpoModulesCore
import Foundation
import UIKit
import UniformTypeIdentifiers

struct ExportDirectoryInfoRecord: Record {
    @Field var configured: Bool = false
    @Field var directoryName: String? = nil
    @Field var folderPickerBlockedReason: String? = nil

    init() {}

    static func make(
        configured: Bool,
        directoryName: String? = nil,
        folderPickerBlockedReason: String? = nil
    ) -> ExportDirectoryInfoRecord {
        var record = ExportDirectoryInfoRecord()
        record.configured = configured
        record.directoryName = directoryName
        record.folderPickerBlockedReason = folderPickerBlockedReason
        return record
    }
}

struct PickExportDirectoryResultRecord: Record {
    @Field var selected: Bool = false
    @Field var directoryName: String? = nil

    init() {}

    static func make(
        selected: Bool,
        directoryName: String? = nil
    ) -> PickExportDirectoryResultRecord {
        var record = PickExportDirectoryResultRecord()
        record.selected = selected
        record.directoryName = directoryName
        return record
    }
}

struct ExportSongsResultRecord: Record {
    @Field var exportedCount: Int = 0
    @Field var failedCount: Int = 0
    @Field var directoryName: String = ""
    @Field var needsPick: Bool = false
    @Field var usedFallbackPicker: Bool = false

    init() {}

    static func make(
        exportedCount: Int,
        failedCount: Int,
        directoryName: String,
        needsPick: Bool = false,
        usedFallbackPicker: Bool = false
    ) -> ExportSongsResultRecord {
        var record = ExportSongsResultRecord()
        record.exportedCount = exportedCount
        record.failedCount = failedCount
        record.directoryName = directoryName
        record.needsPick = needsPick
        record.usedFallbackPicker = usedFallbackPicker
        return record
    }
}

private final class ExportPickerDelegateProxy: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
    private let onPickUrls: ([URL]) -> Void
    private let onCancel: () -> Void
    private let onDismiss: () -> Void

    init(
        onPickUrls: @escaping ([URL]) -> Void,
        onCancel: @escaping () -> Void,
        onDismiss: @escaping () -> Void
    ) {
        self.onPickUrls = onPickUrls
        self.onCancel = onCancel
        self.onDismiss = onDismiss
        super.init()
    }

    @objc(documentPicker:didPickDocumentsAtURLs:)
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        onPickUrls(urls)
    }

    @objc(documentPickerWasCancelled:)
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        onCancel()
    }

    @objc(presentationControllerDidDismiss:)
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        onDismiss()
    }
}

final class OrpheusExportDirectoryManager: NSObject, @unchecked Sendable {
    static let shared = OrpheusExportDirectoryManager()

    private let ioQueue = DispatchQueue(label: "com.bbplayer.orpheus.exportdir", qos: .userInitiated)
    private let stateLock = NSLock()
    private let bookmarkKey = "orpheus.export.folderBookmark"
    private let folderPathKey = "orpheus.export.folderPath"
    private let folderNameKey = "orpheus.export.folderName"
    private let defaults = UserDefaults.standard

    private var activeFolderURL: URL?
    private var activeFolderHasScope: Bool = false
    private var activeFolderName: String?

    private var activePickToken: Int = 0
    private var activePickerDelegate: ExportPickerDelegateProxy?
    private var activeCancelAction: (() -> Void)?
    private var activeCleanupAction: (() -> Void)?

    private override init() {
        super.init()
    }

    private func makeError(_ message: String, code: Int = 1) -> NSError {
        return NSError(
            domain: "OrpheusExportDirectory",
            code: code,
            userInfo: [NSLocalizedDescriptionKey: message]
        )
    }

    private func setActiveFolder(url: URL, hasScope: Bool, name: String) {
        let previous: (url: URL, hasScope: Bool)?
        stateLock.lock()
        if let prevURL = activeFolderURL {
            previous = (prevURL, activeFolderHasScope)
        } else {
            previous = nil
        }
        activeFolderURL = url
        activeFolderHasScope = hasScope
        activeFolderName = name
        stateLock.unlock()

        if let prev = previous, prev.hasScope {
            prev.url.stopAccessingSecurityScopedResource()
        }
    }

    private func getActiveFolder() -> (url: URL, name: String)? {
        stateLock.lock()
        defer { stateLock.unlock() }
        guard let url = activeFolderURL else { return nil }
        let name = (activeFolderName?.isEmpty == false) ? activeFolderName! : url.lastPathComponent
        return (url, name)
    }

    private func displayName(for url: URL) -> String {
        if let localized = try? url.resourceValues(forKeys: [.localizedNameKey]).localizedName {
            let trimmed = localized.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
        }
        let last = url.lastPathComponent.trimmingCharacters(in: .whitespacesAndNewlines)
        return last.isEmpty ? "已选目录" : last
    }

    private func savedDisplayName(fallbackURL url: URL) -> String {
        let savedName = defaults.string(forKey: folderNameKey)?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let savedName = savedName, !savedName.isEmpty {
            return savedName
        }
        return displayName(for: url)
    }

    private func isDirectoryAccessible(url: URL) -> Bool {
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue {
            return true
        }
        if (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true {
            return true
        }
        var coordError: NSError?
        var exists = false
        let coordinator = NSFileCoordinator()
        coordinator.coordinate(readingItemAt: url, options: [], error: &coordError) { readURL in
            var coordIsDir: ObjCBool = false
            if FileManager.default.fileExists(atPath: readURL.path, isDirectory: &coordIsDir), coordIsDir.boolValue {
                exists = true
            } else if (try? readURL.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true {
                exists = true
            }
        }
        return exists
    }

    private func resolveSavedFolder() -> (url: URL, name: String)? {
        if let active = getActiveFolder() {
            if isDirectoryAccessible(url: active.url) {
                return active
            }
            clearActiveFolderOnly()
        }

        if let bookmarkData = defaults.data(forKey: bookmarkKey) {
            var isStale = false
            if let url = try? URL(
                resolvingBookmarkData: bookmarkData,
                options: [],
                relativeTo: nil,
                bookmarkDataIsStale: &isStale
            ) {
                let accessed = url.startAccessingSecurityScopedResource()
                if isDirectoryAccessible(url: url) {
                    if isStale, let refreshed = try? url.bookmarkData(
                        options: [],
                        includingResourceValuesForKeys: nil,
                        relativeTo: nil
                    ) {
                        defaults.set(refreshed, forKey: bookmarkKey)
                    }
                    let name = savedDisplayName(fallbackURL: url)
                    setActiveFolder(url: url, hasScope: accessed, name: name)
                    return (url, name)
                }
                if accessed {
                    url.stopAccessingSecurityScopedResource()
                }
            }
        }

        // TrollStore / 未沙盒环境路径回退
        if let rawPath = defaults.string(forKey: folderPathKey)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !rawPath.isEmpty {
            let url = URL(fileURLWithPath: rawPath, isDirectory: true)
            if isDirectoryAccessible(url: url), FileManager.default.isWritableFile(atPath: url.path) {
                let name = savedDisplayName(fallbackURL: url)
                setActiveFolder(url: url, hasScope: false, name: name)
                return (url, name)
            }
        }

        return nil
    }

    private func clearActiveFolderOnly() {
        let previous: (url: URL, hasScope: Bool)?
        stateLock.lock()
        if let prevURL = activeFolderURL {
            previous = (prevURL, activeFolderHasScope)
        } else {
            previous = nil
        }
        activeFolderURL = nil
        activeFolderHasScope = false
        activeFolderName = nil
        stateLock.unlock()

        if let prev = previous, prev.hasScope {
            prev.url.stopAccessingSecurityScopedResource()
        }
    }

    private func sanitizeFileName(_ raw: String, fallbackId: String) -> String {
        let forbidden = CharacterSet(charactersIn: "/\\:*?\"<>|\r\n")
        let cleaned = raw.components(separatedBy: forbidden).joined(separator: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let base = cleaned.isEmpty ? fallbackId : cleaned
        if base.lowercased().hasSuffix(".m4a") {
            return base
        }
        return "\(base).m4a"
    }

    private func configurePopoverIfNeeded(for picker: UIDocumentPickerViewController, hostVC: UIViewController) {
        if UIDevice.current.userInterfaceIdiom == .pad {
            let viewFrame = hostVC.view.frame
            picker.popoverPresentationController?.sourceRect = CGRect(
                x: viewFrame.midX,
                y: viewFrame.maxY,
                width: 0,
                height: 0
            )
            picker.popoverPresentationController?.sourceView = hostVC.view
            picker.modalPresentationStyle = .pageSheet
        }
    }

    private func clearActivePicker(matching token: Int? = nil) -> (() -> Void)? {
        if let token = token, activePickToken != token {
            return nil
        }
        activePickToken &+= 1
        activePickerDelegate = nil
        activeCancelAction = nil
        let cleanup = activeCleanupAction
        activeCleanupAction = nil
        return cleanup
    }

    private func cancelPreviousPickerOnMain() {
        let prevCancel = activeCancelAction
        let prevCleanup = clearActivePicker()
        prevCleanup?()
        prevCancel?()
    }

    private func presentDocumentPickerOnMain(
        picker: UIDocumentPickerViewController,
        presenter: UIViewController?,
        onPickUrls: @escaping ([URL]) -> Void,
        onCancel: @escaping () -> Void,
        onCleanup: (() -> Void)? = nil,
        onMissingPresenter: @escaping () -> Void
    ) {
        cancelPreviousPickerOnMain()

        guard let hostVC = presenter ?? Self.topViewController() else {
            onCleanup?()
            onMissingPresenter()
            return
        }

        activePickToken &+= 1
        let token = activePickToken

        let delegate = ExportPickerDelegateProxy(
            onPickUrls: { [weak self] urls in
                guard let self = self, self.activePickToken == token else { return }
                let cleanup = self.clearActivePicker(matching: token)
                cleanup?()
                onPickUrls(urls)
            },
            onCancel: { [weak self] in
                guard let self = self, self.activePickToken == token else { return }
                let cleanup = self.clearActivePicker(matching: token)
                cleanup?()
                onCancel()
            },
            onDismiss: { [weak self] in
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { [weak self] in
                    guard let self = self, self.activePickToken == token else { return }
                    let cleanup = self.clearActivePicker(matching: token)
                    cleanup?()
                    onCancel()
                }
            }
        )

        activePickerDelegate = delegate
        activeCancelAction = onCancel
        activeCleanupAction = onCleanup

        picker.delegate = delegate
        picker.presentationController?.delegate = delegate
        configurePopoverIfNeeded(for: picker, hostVC: hostVC)
        hostVC.present(picker, animated: true)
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

    private func savePickedDirectory(
        url: URL,
        completion: @escaping (PickExportDirectoryResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        let accessed = url.startAccessingSecurityScopedResource()
        let name = displayName(for: url)

        var bookmarkData: Data? = nil
        var bookmarkError: Error? = nil
        do {
            bookmarkData = try url.bookmarkData(
                options: [],
                includingResourceValuesForKeys: nil,
                relativeTo: nil
            )
        } catch {
            bookmarkError = error
            bookmarkData = try? url.bookmarkData(
                options: .minimalBookmark,
                includingResourceValuesForKeys: nil,
                relativeTo: nil
            )
        }

        let accessible = accessed || isDirectoryAccessible(url: url)
        guard bookmarkData != nil || accessible else {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
            let reason = bookmarkError?.localizedDescription ?? "无法访问所选目录"
            DispatchQueue.main.async {
                onError(self.makeError("保存导出目录访问权限失败：\(reason)", code: 4))
            }
            return
        }

        setActiveFolder(url: url, hasScope: accessed, name: name)
        if let bookmarkData = bookmarkData {
            defaults.set(bookmarkData, forKey: bookmarkKey)
        } else {
            defaults.removeObject(forKey: bookmarkKey)
        }
        defaults.set(url.standardizedFileURL.path, forKey: folderPathKey)
        defaults.set(name, forKey: folderNameKey)

        DispatchQueue.main.async {
            completion(PickExportDirectoryResultRecord.make(selected: true, directoryName: name))
        }
    }

    // MARK: - Public API

    func getInfo(completion: @escaping (ExportDirectoryInfoRecord) -> Void) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                completion(ExportDirectoryInfoRecord.make(configured: false))
                return
            }
            OrpheusICloudBackupManager.shared.getStatus { icloudStatus in
                if let resolved = self.resolveSavedFolder() {
                    completion(ExportDirectoryInfoRecord.make(
                        configured: true,
                        directoryName: resolved.name,
                        folderPickerBlockedReason: icloudStatus.folderPickerBlockedReason
                    ))
                } else {
                    completion(ExportDirectoryInfoRecord.make(
                        configured: false,
                        directoryName: nil,
                        folderPickerBlockedReason: icloudStatus.folderPickerBlockedReason
                    ))
                }
            }
        }
    }

    func pickDirectory(
        from presenter: UIViewController? = nil,
        completion: @escaping (PickExportDirectoryResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        let start = { [weak self] in
            guard let self = self else {
                completion(PickExportDirectoryResultRecord.make(selected: false))
                return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder])
            picker.allowsMultipleSelection = false

            self.presentDocumentPickerOnMain(
                picker: picker,
                presenter: presenter,
                onPickUrls: { [weak self] urls in
                    guard let self = self else {
                        completion(PickExportDirectoryResultRecord.make(selected: false))
                        return
                    }
                    guard let url = urls.first else {
                        onError(self.makeError(
                            "系统未返回所选目录（常见原因：自签包名与描述文件 App ID 不一致导致 iOS 拒绝目录授权）",
                            code: 2
                        ))
                        return
                    }
                    self.ioQueue.async { [weak self] in
                        guard let self = self else {
                            DispatchQueue.main.async {
                                completion(PickExportDirectoryResultRecord.make(selected: false))
                            }
                            return
                        }
                        self.savePickedDirectory(url: url, completion: completion, onError: onError)
                    }
                },
                onCancel: {
                    completion(PickExportDirectoryResultRecord.make(selected: false))
                },
                onMissingPresenter: {
                    onError(self.makeError("无法获取当前界面以打开目录选择器", code: 3))
                }
            )
        }

        if Thread.isMainThread {
            start()
        } else {
            DispatchQueue.main.async {
                start()
            }
        }
    }

    func clearDirectory() {
        clearActiveFolderOnly()
        defaults.removeObject(forKey: bookmarkKey)
        defaults.removeObject(forKey: folderPathKey)
        defaults.removeObject(forKey: folderNameKey)
    }

    func exportTracksToSavedDirectory(
        trackIds: [String],
        customNames: [String: String],
        completion: @escaping (ExportSongsResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async {
                    completion(ExportSongsResultRecord.make(exportedCount: 0, failedCount: trackIds.count, directoryName: "", needsPick: true))
                }
                return
            }

            guard let resolved = self.resolveSavedFolder() else {
                DispatchQueue.main.async {
                    completion(ExportSongsResultRecord.make(exportedCount: 0, failedCount: 0, directoryName: "", needsPick: true))
                }
                return
            }

            let fm = FileManager.default
            var exportedCount = 0
            var failedCount = 0

            for id in trackIds {
                guard let sourceURL = OrpheusDownloadManager.shared.getDownloadedFileUrl(id: id),
                      fm.fileExists(atPath: sourceURL.path) else {
                    failedCount += 1
                    continue
                }

                let rawName = customNames[id] ?? id
                let safeName = self.sanitizeFileName(rawName, fallbackId: id)
                let destURL = resolved.url.appendingPathComponent(safeName)

                var coordError: NSError?
                var innerError: Error?
                let coordinator = NSFileCoordinator()
                coordinator.coordinate(writingItemAt: destURL, options: .forReplacing, error: &coordError) { writeURL in
                    do {
                        if fm.fileExists(atPath: writeURL.path) {
                            try fm.removeItem(at: writeURL)
                        }
                        try fm.copyItem(at: sourceURL, to: writeURL)
                    } catch {
                        innerError = error
                    }
                }

                if coordError != nil || innerError != nil {
                    do {
                        if fm.fileExists(atPath: destURL.path) {
                            try fm.removeItem(at: destURL)
                        }
                        try fm.copyItem(at: sourceURL, to: destURL)
                        exportedCount += 1
                    } catch {
                        failedCount += 1
                    }
                } else {
                    exportedCount += 1
                }
            }

            let dirName = resolved.name
            DispatchQueue.main.async {
                completion(ExportSongsResultRecord.make(
                    exportedCount: exportedCount,
                    failedCount: failedCount,
                    directoryName: dirName,
                    needsPick: false,
                    usedFallbackPicker: false
                ))
            }
        }
    }

    func exportTracksViaPicker(
        trackIds: [String],
        customNames: [String: String],
        from presenter: UIViewController? = nil,
        completion: @escaping (ExportSongsResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async {
                    completion(ExportSongsResultRecord.make(exportedCount: 0, failedCount: trackIds.count, directoryName: "", usedFallbackPicker: true))
                }
                return
            }

            let fm = FileManager.default
            let stagingDir = fm.temporaryDirectory
                .appendingPathComponent("bbplayer-song-export-\(UUID().uuidString)", isDirectory: true)
            do {
                try fm.createDirectory(at: stagingDir, withIntermediateDirectories: true)
            } catch {
                DispatchQueue.main.async {
                    onError(self.makeError("准备导出目录失败：\(error.localizedDescription)", code: 5))
                }
                return
            }

            var stagedURLs: [URL] = []
            var failedCount = 0

            for id in trackIds {
                guard let sourceURL = OrpheusDownloadManager.shared.getDownloadedFileUrl(id: id),
                      fm.fileExists(atPath: sourceURL.path) else {
                    failedCount += 1
                    continue
                }
                let rawName = customNames[id] ?? id
                let safeName = self.sanitizeFileName(rawName, fallbackId: id)
                let stagedURL = stagingDir.appendingPathComponent(safeName)
                do {
                    if fm.fileExists(atPath: stagedURL.path) {
                        try fm.removeItem(at: stagedURL)
                    }
                    try fm.copyItem(at: sourceURL, to: stagedURL)
                    stagedURLs.append(stagedURL)
                } catch {
                    failedCount += 1
                }
            }

            let cleanupStaging: () -> Void = {
                try? FileManager.default.removeItem(at: stagingDir)
            }

            guard !stagedURLs.isEmpty else {
                cleanupStaging()
                DispatchQueue.main.async {
                    onError(self.makeError("未找到可导出的本地音频文件", code: 6))
                }
                return
            }

            DispatchQueue.main.async { [weak self] in
                guard let self = self else {
                    cleanupStaging()
                    completion(ExportSongsResultRecord.make(exportedCount: 0, failedCount: failedCount, directoryName: "", usedFallbackPicker: true))
                    return
                }
                let picker = UIDocumentPickerViewController(forExporting: stagedURLs, asCopy: true)
                picker.allowsMultipleSelection = false

                self.presentDocumentPickerOnMain(
                    picker: picker,
                    presenter: presenter,
                    onPickUrls: { urls in
                        let count = urls.isEmpty ? stagedURLs.count : urls.count
                        let folderName = urls.first?.deletingLastPathComponent().lastPathComponent ?? "所选位置"
                        completion(ExportSongsResultRecord.make(
                            exportedCount: count,
                            failedCount: failedCount,
                            directoryName: folderName,
                            needsPick: false,
                            usedFallbackPicker: true
                        ))
                    },
                    onCancel: {
                        completion(ExportSongsResultRecord.make(
                            exportedCount: 0,
                            failedCount: 0,
                            directoryName: "",
                            needsPick: false,
                            usedFallbackPicker: true
                        ))
                    },
                    onCleanup: cleanupStaging,
                    onMissingPresenter: {
                        onError(self.makeError("无法获取当前界面以打开系统文件导出器", code: 7))
                    }
                )
            }
        }
    }
}
