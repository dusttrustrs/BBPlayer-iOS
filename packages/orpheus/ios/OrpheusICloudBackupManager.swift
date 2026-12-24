import ExpoModulesCore
import Foundation
import UIKit
import UniformTypeIdentifiers

struct ICloudBackupStatusRecord: Record {
    @Field var available: Bool = false
    @Field var mode: String = "unconfigured"
    @Field var directoryName: String? = nil
    @Field var hasUbiquityContainer: Bool = false
    @Field var bundleId: String? = nil
    @Field var entitlementAppId: String? = nil
    @Field var folderPickerBlockedReason: String? = nil

    init() {}

    static func make(
        available: Bool,
        mode: String,
        directoryName: String?,
        hasUbiquityContainer: Bool,
        bundleId: String? = nil,
        entitlementAppId: String? = nil,
        folderPickerBlockedReason: String? = nil
    ) -> ICloudBackupStatusRecord {
        var record = ICloudBackupStatusRecord()
        record.available = available
        record.mode = mode
        record.directoryName = directoryName
        record.hasUbiquityContainer = hasUbiquityContainer
        record.bundleId = bundleId
        record.entitlementAppId = entitlementAppId
        record.folderPickerBlockedReason = folderPickerBlockedReason
        return record
    }
}

struct ICloudPickFolderResultRecord: Record {
    @Field var selected: Bool = false
    @Field var directoryName: String? = nil
    @Field var mode: String? = nil
    @Field var available: Bool = false

    init() {}

    static func make(
        selected: Bool,
        directoryName: String? = nil,
        mode: String? = nil,
        available: Bool = false
    ) -> ICloudPickFolderResultRecord {
        var record = ICloudPickFolderResultRecord()
        record.selected = selected
        record.directoryName = directoryName
        record.mode = mode
        record.available = available
        return record
    }
}

struct ICloudBackupEntryRecord: Record {
    @Field var name: String = ""
    @Field var size: Int64 = 0
    @Field var lastModifiedMs: Double = 0
    @Field var isDownloaded: Bool = true

    init() {}

    static func make(
        name: String,
        size: Int64,
        lastModifiedMs: Double,
        isDownloaded: Bool
    ) -> ICloudBackupEntryRecord {
        var record = ICloudBackupEntryRecord()
        record.name = name
        record.size = size
        record.lastModifiedMs = lastModifiedMs
        record.isDownloaded = isDownloaded
        return record
    }
}

struct ICloudExportFileResultRecord: Record {
    @Field var exported: Bool = false
    @Field var fileName: String? = nil

    init() {}

    static func make(exported: Bool, fileName: String? = nil) -> ICloudExportFileResultRecord {
        var record = ICloudExportFileResultRecord()
        record.exported = exported
        record.fileName = fileName
        return record
    }
}

struct ICloudImportFileResultRecord: Record {
    @Field var imported: Bool = false
    @Field var localUri: String? = nil
    @Field var fileName: String? = nil

    init() {}

    static func make(
        imported: Bool,
        localUri: String? = nil,
        fileName: String? = nil
    ) -> ICloudImportFileResultRecord {
        var record = ICloudImportFileResultRecord()
        record.imported = imported
        record.localUri = localUri
        record.fileName = fileName
        return record
    }
}

private final class PickerDelegateProxy: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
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

final class OrpheusICloudBackupManager: NSObject, @unchecked Sendable {
    static let shared = OrpheusICloudBackupManager()

    private let ioQueue = DispatchQueue(label: "com.bbplayer.orpheus.icloud", qos: .userInitiated)
    private let stateLock = NSLock()
    private let bookmarkKey = "bbplayer.icloud.backup.folderBookmark"
    private let folderPathKey = "bbplayer.icloud.backup.folderPath"
    private let folderNameKey = "bbplayer.icloud.backup.folderName"
    private let defaults = UserDefaults.standard

    private var activeFolderURL: URL?
    private var activeFolderHasScope: Bool = false
    private var activeFolderName: String?

    private var activePickToken: Int = 0
    private var activePickerDelegate: PickerDelegateProxy?
    private var activeCancelAction: (() -> Void)?
    private var activeCleanupAction: (() -> Void)?

    private override init() {
        super.init()
    }

    private enum ResolvedDirectory {
        case folder(url: URL, name: String, needsScope: Bool)
        case container(url: URL, name: String)
    }

    private struct SigningIdentity {
        let bundleId: String?
        let entitlementAppId: String?
        let folderPickerBlockedReason: String?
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

    // MARK: - Signing Identity Diagnostics

    private func inspectSigningIdentity() -> SigningIdentity {
        let bundleId = Bundle.main.bundleIdentifier?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedBundleId = (bundleId?.isEmpty == false) ? bundleId : nil

        let extracted = extractEntitlementsFromMainExecutable() ?? extractEntitlementsFromMobileProvision()
        let rawAppId = (extracted?["application-identifier"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let teamId: String? = {
            if let team = extracted?["com.apple.developer.team-identifier"] as? String {
                let trimmed = team.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty { return trimmed }
            }
            if let teams = extracted?["TeamIdentifier"] as? [String],
               let first = teams.first?.trimmingCharacters(in: .whitespacesAndNewlines),
               !first.isEmpty {
                return first
            }
            return nil
        }()

        let strippedAppId: String? = {
            guard let rawAppId = rawAppId, !rawAppId.isEmpty else { return nil }
            if let teamId = teamId, rawAppId.hasPrefix(teamId + ".") {
                return String(rawAppId.dropFirst(teamId.count + 1))
            }
            if let dotIndex = rawAppId.firstIndex(of: ".") {
                let prefix = rawAppId[..<dotIndex]
                if prefix.count == 10 && prefix.allSatisfy({ ch in
                    (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9")
                }) {
                    return String(rawAppId[rawAppId.index(after: dotIndex)...])
                }
            }
            return rawAppId
        }()

        let blockedReason: String? = {
            guard let rawAppId = rawAppId, !rawAppId.isEmpty,
                  let entitlementAppId = strippedAppId, !entitlementAppId.isEmpty else {
                return "missing_app_id"
            }
            if entitlementAppId == "*" && rawAppId.hasPrefix("TROLLTROLL.") {
                return "trollstore_wildcard"
            }
            if entitlementAppId == "*" {
                return nil
            }
            guard let bundleId = normalizedBundleId else {
                return "bundle_id_mismatch"
            }
            if entitlementAppId.hasSuffix(".*") {
                let prefix = String(entitlementAppId.dropLast(1))
                return bundleId.hasPrefix(prefix) ? nil : "bundle_id_mismatch"
            }
            return entitlementAppId == bundleId ? nil : "bundle_id_mismatch"
        }()

        return SigningIdentity(
            bundleId: normalizedBundleId,
            entitlementAppId: strippedAppId,
            folderPickerBlockedReason: blockedReason
        )
    }

    private func readUInt32LE(_ data: Data, at offset: Int) -> UInt32? {
        guard offset >= 0, offset <= data.count, data.count - offset >= 4 else { return nil }
        let b0 = UInt32(data[data.startIndex + offset])
        let b1 = UInt32(data[data.startIndex + offset + 1]) << 8
        let b2 = UInt32(data[data.startIndex + offset + 2]) << 16
        let b3 = UInt32(data[data.startIndex + offset + 3]) << 24
        return b0 | b1 | b2 | b3
    }

    private func readUInt32BE(_ data: Data, at offset: Int) -> UInt32? {
        guard offset >= 0, offset <= data.count, data.count - offset >= 4 else { return nil }
        let b0 = UInt32(data[data.startIndex + offset]) << 24
        let b1 = UInt32(data[data.startIndex + offset + 1]) << 16
        let b2 = UInt32(data[data.startIndex + offset + 2]) << 8
        let b3 = UInt32(data[data.startIndex + offset + 3])
        return b0 | b1 | b2 | b3
    }

    private func extractEntitlementsFromMainExecutable() -> [String: Any]? {
        guard let execURL = Bundle.main.executableURL,
              let data = try? Data(contentsOf: execURL, options: .mappedIfSafe),
              data.count >= 32 else {
            return nil
        }

        let mhMagic64: UInt32 = 0xfeedfacf
        let fatMagicBE: UInt32 = 0xcafebabe
        let fatMagicLE: UInt32 = 0xbebafeca
        let cpuTypeArm64: UInt32 = 0x0100000c
        let lcCodeSignature: UInt32 = 0x1d
        let csMagicEmbeddedSignature: UInt32 = 0xfade0cc0
        let csMagicEmbeddedEntitlements: UInt32 = 0xfade7171

        var sliceOffset = 0
        var sliceSize = data.count

        guard let firstMagicLE = readUInt32LE(data, at: 0),
              let firstMagicBE = readUInt32BE(data, at: 0) else {
            return nil
        }

        if firstMagicBE == fatMagicBE || firstMagicLE == fatMagicLE {
            guard let nfatArch = readUInt32BE(data, at: 4), nfatArch <= 64 else { return nil }
            var foundArm64 = false
            for i in 0..<Int(nfatArch) {
                let archOffset = 8 + i * 20
                guard let cpuType = readUInt32BE(data, at: archOffset),
                      let offsetU32 = readUInt32BE(data, at: archOffset + 8),
                      let sizeU32 = readUInt32BE(data, at: archOffset + 12) else {
                    break
                }
                if cpuType == cpuTypeArm64 {
                    let off = Int(offsetU32)
                    let sz = Int(sizeU32)
                    guard off >= 0, sz >= 32, off <= data.count, sz <= data.count - off else { return nil }
                    sliceOffset = off
                    sliceSize = sz
                    foundArm64 = true
                    break
                }
            }
            if !foundArm64 {
                return nil
            }
        } else if firstMagicLE != mhMagic64 {
            return nil
        }

        guard sliceSize >= 32,
              readUInt32LE(data, at: sliceOffset) == mhMagic64,
              let ncmdsU32 = readUInt32LE(data, at: sliceOffset + 16),
              let sizeofcmdsU32 = readUInt32LE(data, at: sliceOffset + 20) else {
            return nil
        }

        let ncmds = Int(ncmdsU32)
        let sizeofcmds = Int(sizeofcmdsU32)
        guard ncmds >= 0, ncmds <= 4096, sizeofcmds >= 0, sizeofcmds <= sliceSize - 32 else {
            return nil
        }

        var cmdOffset = sliceOffset + 32
        let cmdsEnd = cmdOffset + sizeofcmds
        var sigDataOffset: Int?
        var sigDataSize: Int?

        for _ in 0..<ncmds {
            guard cmdOffset <= cmdsEnd, cmdsEnd - cmdOffset >= 8,
                  let cmd = readUInt32LE(data, at: cmdOffset),
                  let cmdsizeU32 = readUInt32LE(data, at: cmdOffset + 4) else {
                break
            }
            let cmdsize = Int(cmdsizeU32)
            guard cmdsize >= 8, cmdsize <= cmdsEnd - cmdOffset else { break }

            if cmd == lcCodeSignature && cmdsize >= 16 {
                guard let dataoffU32 = readUInt32LE(data, at: cmdOffset + 8),
                      let datasizeU32 = readUInt32LE(data, at: cmdOffset + 12) else {
                    break
                }
                let dataoff = Int(dataoffU32)
                let datasize = Int(datasizeU32)
                if dataoff >= 0, datasize >= 12, dataoff <= sliceSize, datasize <= sliceSize - dataoff {
                    sigDataOffset = sliceOffset + dataoff
                    sigDataSize = datasize
                }
                break
            }
            cmdOffset += cmdsize
        }

        guard let superBlobOffset = sigDataOffset,
              let superBlobLimit = sigDataSize,
              superBlobOffset <= data.count,
              superBlobLimit <= data.count - superBlobOffset,
              readUInt32BE(data, at: superBlobOffset) == csMagicEmbeddedSignature,
              let superBlobLengthU32 = readUInt32BE(data, at: superBlobOffset + 4),
              let blobCountU32 = readUInt32BE(data, at: superBlobOffset + 8) else {
            return nil
        }

        let superBlobLength = min(Int(superBlobLengthU32), superBlobLimit)
        let blobCount = Int(blobCountU32)
        guard superBlobLength >= 12, blobCount >= 0, blobCount <= 1024 else {
            return nil
        }

        let indexTableSize = blobCount * 8
        guard indexTableSize <= superBlobLength - 12 else { return nil }

        for i in 0..<blobCount {
            let entryOffset = superBlobOffset + 12 + i * 8
            guard let blobRelOffsetU32 = readUInt32BE(data, at: entryOffset + 4) else { continue }
            let blobRelOffset = Int(blobRelOffsetU32)
            guard blobRelOffset >= 0, blobRelOffset <= superBlobLength, superBlobLength - blobRelOffset >= 8 else {
                continue
            }
            let blobOffset = superBlobOffset + blobRelOffset
            guard readUInt32BE(data, at: blobOffset) == csMagicEmbeddedEntitlements,
                  let blobLengthU32 = readUInt32BE(data, at: blobOffset + 4) else {
                continue
            }
            let blobLength = Int(blobLengthU32)
            guard blobLength > 8, blobLength <= superBlobLength - blobRelOffset else {
                continue
            }
            let payloadStart = data.startIndex + blobOffset + 8
            let payloadEnd = payloadStart + (blobLength - 8)
            guard payloadEnd <= data.endIndex else { continue }
            let plistData = data[payloadStart..<payloadEnd]
            if let plist = try? PropertyListSerialization.propertyList(
                from: Data(plistData),
                options: [],
                format: nil
            ) as? [String: Any] {
                return plist
            }
        }

        return nil
    }

    private func extractEntitlementsFromMobileProvision() -> [String: Any]? {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url, options: .mappedIfSafe),
              let startRange = data.range(of: Data("<plist".utf8)),
              let endRange = data.range(of: Data("</plist>".utf8), in: startRange.lowerBound..<data.endIndex) else {
            return nil
        }

        let plistData = data[startRange.lowerBound..<endRange.upperBound]
        guard let profile = try? PropertyListSerialization.propertyList(
            from: Data(plistData),
            options: [],
            format: nil
        ) as? [String: Any] else {
            return nil
        }

        var merged = (profile["Entitlements"] as? [String: Any]) ?? [:]
        if merged["TeamIdentifier"] == nil, let teamIds = profile["TeamIdentifier"] {
            merged["TeamIdentifier"] = teamIds
        }
        return merged.isEmpty ? nil : merged
    }

    // MARK: - Active Folder Management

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

    private func displayName(for url: URL) -> String {
        if let localized = try? url.resourceValues(forKeys: [.localizedNameKey]).localizedName {
            let trimmed = localized.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                return trimmed
            }
        }
        let last = url.lastPathComponent.trimmingCharacters(in: .whitespacesAndNewlines)
        return last.isEmpty ? "iCloud 目录" : last
    }

    private func savedDisplayName(fallbackURL url: URL) -> String {
        let savedName = defaults.string(forKey: folderNameKey)?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let savedName = savedName, !savedName.isEmpty {
            return savedName
        }
        return displayName(for: url)
    }

    private func resolveSavedFolder() -> (url: URL, name: String, needsScope: Bool)? {
        if let active = getActiveFolder() {
            return (active.url, active.name, false)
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
                    return (url, name, false)
                }
                if accessed {
                    url.stopAccessingSecurityScopedResource()
                }
            }
        }

        // TrollStore 等未沙盒环境回退：直接使用已保存的目录路径
        if let rawPath = defaults.string(forKey: folderPathKey)?.trimmingCharacters(in: .whitespacesAndNewlines),
           !rawPath.isEmpty {
            let url = URL(fileURLWithPath: rawPath, isDirectory: true)
            if isDirectoryAccessible(url: url), FileManager.default.isReadableFile(atPath: url.path) {
                let name = savedDisplayName(fallbackURL: url)
                setActiveFolder(url: url, hasScope: false, name: name)
                return (url, name, false)
            }
        }

        return nil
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
            return .folder(url: folder.url, name: folder.name, needsScope: folder.needsScope)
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

    // MARK: - Public Operations

    func getStatus(completion: @escaping (ICloudBackupStatusRecord) -> Void) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                completion(ICloudBackupStatusRecord.make(
                    available: false,
                    mode: "unconfigured",
                    directoryName: nil,
                    hasUbiquityContainer: false
                ))
                return
            }

            let ubiquityAvailable = self.hasUbiquityContainer()
            let identity = self.inspectSigningIdentity()

            if let resolved = self.resolveActiveDirectory() {
                switch resolved {
                case .folder(_, let name, _):
                    completion(ICloudBackupStatusRecord.make(
                        available: true,
                        mode: "folder",
                        directoryName: name,
                        hasUbiquityContainer: ubiquityAvailable,
                        bundleId: identity.bundleId,
                        entitlementAppId: identity.entitlementAppId,
                        folderPickerBlockedReason: identity.folderPickerBlockedReason
                    ))
                case .container(_, let name):
                    completion(ICloudBackupStatusRecord.make(
                        available: true,
                        mode: "container",
                        directoryName: name,
                        hasUbiquityContainer: true,
                        bundleId: identity.bundleId,
                        entitlementAppId: identity.entitlementAppId,
                        folderPickerBlockedReason: identity.folderPickerBlockedReason
                    ))
                }
            } else {
                completion(ICloudBackupStatusRecord.make(
                    available: false,
                    mode: "unconfigured",
                    directoryName: nil,
                    hasUbiquityContainer: ubiquityAvailable,
                    bundleId: identity.bundleId,
                    entitlementAppId: identity.entitlementAppId,
                    folderPickerBlockedReason: identity.folderPickerBlockedReason
                ))
            }
        }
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

        let delegate = PickerDelegateProxy(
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
                // iOS 18/26 上可能先触发 dismiss 再异步投递 didPickDocumentsAt，延迟兜底避免误判为取消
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

    func pickFolder(
        from presenter: UIViewController? = nil,
        completion: @escaping (ICloudPickFolderResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        let start = { [weak self] in
            guard let self = self else {
                completion(ICloudPickFolderResultRecord.make(selected: false))
                return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder])
            picker.allowsMultipleSelection = false

            self.presentDocumentPickerOnMain(
                picker: picker,
                presenter: presenter,
                onPickUrls: { [weak self] urls in
                    guard let self = self else {
                        completion(ICloudPickFolderResultRecord.make(selected: false))
                        return
                    }
                    guard let url = urls.first else {
                        onError(self.makeError(
                            "系统未返回所选目录（常见原因：自签包名与描述文件 App ID 不一致导致 iOS 拒绝目录授权）",
                            code: 16
                        ))
                        return
                    }
                    self.ioQueue.async { [weak self] in
                        guard let self = self else {
                            DispatchQueue.main.async {
                                completion(ICloudPickFolderResultRecord.make(selected: false))
                            }
                            return
                        }
                        self.savePickedFolder(url: url, completion: completion, onError: onError)
                    }
                },
                onCancel: {
                    completion(ICloudPickFolderResultRecord.make(selected: false))
                },
                onMissingPresenter: {
                    onError(self.makeError("无法获取当前界面以打开 iCloud 目录选择器", code: 3))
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

    func exportBackupFile(
        localFileUri: String,
        fileName: String,
        from presenter: UIViewController? = nil,
        completion: @escaping (ICloudExportFileResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                DispatchQueue.main.async {
                    completion(ICloudExportFileResultRecord.make(exported: false))
                }
                return
            }

            let safeName: String
            do {
                safeName = try self.validateFileName(fileName)
            } catch {
                DispatchQueue.main.async { onError(error) }
                return
            }

            guard let sourceURL = self.fileURL(from: localFileUri),
                  FileManager.default.fileExists(atPath: sourceURL.path) else {
                DispatchQueue.main.async {
                    onError(self.makeError("未找到待导出的本地备份文件", code: 5))
                }
                return
            }

            let fm = FileManager.default
            let stagingDir = fm.temporaryDirectory
                .appendingPathComponent("bbplayer-icloud-export-\(UUID().uuidString)", isDirectory: true)
            let stagedURL = stagingDir.appendingPathComponent(safeName)

            do {
                try fm.createDirectory(at: stagingDir, withIntermediateDirectories: true)
                try fm.copyItem(at: sourceURL, to: stagedURL)
            } catch {
                try? fm.removeItem(at: stagingDir)
                DispatchQueue.main.async {
                    onError(self.makeError("准备导出备份文件失败：\(error.localizedDescription)", code: 17))
                }
                return
            }

            let cleanupStaging: () -> Void = {
                try? FileManager.default.removeItem(at: stagingDir)
            }

            DispatchQueue.main.async { [weak self] in
                guard let self = self else {
                    cleanupStaging()
                    completion(ICloudExportFileResultRecord.make(exported: false))
                    return
                }

                let picker = UIDocumentPickerViewController(forExporting: [stagedURL], asCopy: true)
                picker.allowsMultipleSelection = false

                self.presentDocumentPickerOnMain(
                    picker: picker,
                    presenter: presenter,
                    onPickUrls: { urls in
                        completion(ICloudExportFileResultRecord.make(
                            exported: true,
                            fileName: urls.first?.lastPathComponent ?? safeName
                        ))
                    },
                    onCancel: {
                        completion(ICloudExportFileResultRecord.make(exported: false))
                    },
                    onCleanup: cleanupStaging,
                    onMissingPresenter: {
                        onError(self.makeError("无法获取当前界面以打开系统文件导出器", code: 18))
                    }
                )
            }
        }
    }

    func importBackupFile(
        from presenter: UIViewController? = nil,
        completion: @escaping (ICloudImportFileResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        let start = { [weak self] in
            guard let self = self else {
                completion(ICloudImportFileResultRecord.make(imported: false))
                return
            }

            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.item], asCopy: true)
            picker.allowsMultipleSelection = false

            self.presentDocumentPickerOnMain(
                picker: picker,
                presenter: presenter,
                onPickUrls: { [weak self] urls in
                    guard let self = self else {
                        completion(ICloudImportFileResultRecord.make(imported: false))
                        return
                    }
                    guard let pickedURL = urls.first else {
                        completion(ICloudImportFileResultRecord.make(imported: false))
                        return
                    }
                    self.ioQueue.async { [weak self] in
                        guard let self = self else {
                            DispatchQueue.main.async {
                                completion(ICloudImportFileResultRecord.make(imported: false))
                            }
                            return
                        }
                        self.copyImportedBackupToCache(url: pickedURL, completion: completion, onError: onError)
                    }
                },
                onCancel: {
                    completion(ICloudImportFileResultRecord.make(imported: false))
                },
                onMissingPresenter: {
                    onError(self.makeError("无法获取当前界面以打开系统文件选择器", code: 19))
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

    private func copyImportedBackupToCache(
        url: URL,
        completion: @escaping (ICloudImportFileResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        let accessed = url.startAccessingSecurityScopedResource()
        defer {
            if accessed {
                url.stopAccessingSecurityScopedResource()
            }
        }

        let fm = FileManager.default
        guard let cacheRoot = fm.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            DispatchQueue.main.async {
                onError(self.makeError("无法访问应用缓存目录", code: 11))
            }
            return
        }

        let rawExt = url.pathExtension.lowercased()
        let ext = (rawExt == "bbplayer" || rawExt == "zip") ? rawExt : "bbplayer"
        let cacheURL = cacheRoot.appendingPathComponent("bbplayer-icloud-import-\(UUID().uuidString).\(ext)")

        var coordError: NSError?
        var innerError: Error?
        let coordinator = NSFileCoordinator()
        coordinator.coordinate(readingItemAt: url, options: [], error: &coordError) { readURL in
            do {
                if fm.fileExists(atPath: cacheURL.path) {
                    try fm.removeItem(at: cacheURL)
                }
                try fm.copyItem(at: readURL, to: cacheURL)
            } catch {
                innerError = error
            }
        }

        if (coordError != nil || innerError != nil) && !fm.fileExists(atPath: cacheURL.path) {
            do {
                if fm.fileExists(atPath: cacheURL.path) {
                    try fm.removeItem(at: cacheURL)
                }
                try fm.copyItem(at: url, to: cacheURL)
                coordError = nil
                innerError = nil
            } catch {
                innerError = error
            }
        }

        if let error = coordError ?? innerError {
            DispatchQueue.main.async {
                onError(self.makeError("读取所选备份文件失败：\(error.localizedDescription)", code: 20))
            }
            return
        }

        let pickedName = url.lastPathComponent
        DispatchQueue.main.async {
            completion(ICloudImportFileResultRecord.make(
                imported: true,
                localUri: cacheURL.absoluteString,
                fileName: pickedName.isEmpty ? nil : pickedName
            ))
        }
    }

    func setFolderUri(
        _ rawUri: String,
        completion: @escaping (ICloudPickFolderResultRecord) -> Void,
        onError: @escaping (Error) -> Void
    ) {
        ioQueue.async { [weak self] in
            guard let self = self else {
                completion(ICloudPickFolderResultRecord.make(selected: false))
                return
            }
            guard let url = self.fileURL(from: rawUri) else {
                onError(self.makeError("无效的目录地址", code: 15))
                return
            }
            self.savePickedFolder(url: url, completion: completion, onError: onError)
        }
    }

    private func savePickedFolder(
        url: URL,
        completion: @escaping (ICloudPickFolderResultRecord) -> Void,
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
                onError(self.makeError("保存目录访问权限失败：\(reason)", code: 14))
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
            completion(ICloudPickFolderResultRecord.make(
                selected: true,
                directoryName: name,
                mode: "folder",
                available: true
            ))
        }
    }

    func clearFolder() -> Bool {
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

        defaults.removeObject(forKey: bookmarkKey)
        defaults.removeObject(forKey: folderPathKey)
        defaults.removeObject(forKey: folderNameKey)
        return true
    }

    func listBackups(
        completion: @escaping ([ICloudBackupEntryRecord]) -> Void,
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
            case .folder(let url, _, let shouldScope):
                dirURL = url
                needsScope = shouldScope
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
            var entryMap: [String: ICloudBackupEntryRecord] = [:]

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
                        let record = ICloudBackupEntryRecord.make(
                            name: parsed.name,
                            size: size,
                            lastModifiedMs: modifiedMs,
                            isDownloaded: isDownloaded
                        )

                        if let existing = entryMap[parsed.name] {
                            if !existing.isDownloaded && isDownloaded {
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
                if lhs.lastModifiedMs != rhs.lastModifiedMs {
                    return lhs.lastModifiedMs > rhs.lastModifiedMs
                }
                return lhs.name > rhs.name
            }
            completion(sorted)
        }
    }

    func uploadBackup(
        localFileUri: String,
        fileName: String,
        completion: @escaping (ICloudBackupEntryRecord) -> Void,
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
            case .folder(let url, _, let shouldScope):
                dirURL = url
                needsScope = shouldScope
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

            completion(ICloudBackupEntryRecord.make(
                name: safeName,
                size: Int64(data.count),
                lastModifiedMs: modifiedMs,
                isDownloaded: true
            ))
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
            case .folder(let url, _, let shouldScope):
                dirURL = url
                needsScope = shouldScope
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
            case .folder(let url, _, let shouldScope):
                dirURL = url
                needsScope = shouldScope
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
