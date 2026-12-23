import ObjectiveC.runtime
import UIKit

/// Manages hardware keyboard shortcuts (e.g. iPad Magic Keyboard) globally and on the Player screen.
///
/// Uses a safe one-time swizzle on `UIApplication.keyCommands` so shortcuts work reliably
/// across React Native screens, PagerViews, ScrollViews, and presented sheets (e.g. TrueSheet)
/// without fighting `firstResponder`, while automatically yielding typing keys whenever any
/// `UITextInput` is focused.
final class OrpheusKeyboardShortcutManager: @unchecked Sendable {
    static let shared = OrpheusKeyboardShortcutManager()

    private let lock = NSLock()
    private var globalEnabledFlag: Bool = false
    private var playerEnabledFlag: Bool = false
    private var homeTabsEnabledFlag: Bool = false
    private var libraryTabEnabledFlag: Bool = false
    private var myTabEnabledFlag: Bool = false
    private var modalDismissKeyFlag: String? = nil
    private var shortcutHandler: ((String) -> Void)?

    @MainActor private var cachedGlobalCommands: [UIKeyCommand]?
    @MainActor private var cachedTextInputEscapeCommand: [UIKeyCommand]?
    @MainActor private var cachedPlayerCommands: [UIKeyCommand]?
    @MainActor private var cachedHomeTabCommands: [UIKeyCommand]?
    @MainActor private var cachedLibraryTabCommands: [UIKeyCommand]?
    @MainActor private var cachedMyTabCommands: [UIKeyCommand]?
    @MainActor fileprivate weak var capturedFirstResponder: UIResponder?
    @MainActor private var isSwizzled: Bool = false

    private init() {}

    @MainActor
    private func installSwizzleIfNeeded() {
        guard !isSwizzled else { return }
        isSwizzled = true

        let cls: AnyClass = UIApplication.self
        let originalSelector = #selector(getter: UIResponder.keyCommands)
        let swizzledSelector = #selector(getter: UIApplication.bbplayer_keyCommands)
        guard
            let originalMethod = class_getInstanceMethod(cls, originalSelector),
            let swizzledMethod = class_getInstanceMethod(cls, swizzledSelector)
        else {
            return
        }

        let didAdd = class_addMethod(
            cls,
            originalSelector,
            method_getImplementation(swizzledMethod),
            method_getTypeEncoding(swizzledMethod)
        )
        if didAdd {
            class_replaceMethod(
                cls,
                swizzledSelector,
                method_getImplementation(originalMethod),
                method_getTypeEncoding(originalMethod)
            )
        } else {
            method_exchangeImplementations(originalMethod, swizzledMethod)
        }
    }

    func setHandler(_ handler: ((String) -> Void)?) {
        lock.lock()
        shortcutHandler = handler
        lock.unlock()
    }

    func setGlobalEnabled(_ enabled: Bool) {
        lock.lock()
        let changed = (globalEnabledFlag != enabled)
        globalEnabledFlag = enabled
        lock.unlock()

        Task { @MainActor in
            if enabled {
                self.installSwizzleIfNeeded()
            }
            if changed {
                UIMenuSystem.main.setNeedsRebuild()
            }
        }
    }

    func setEnabled(_ enabled: Bool) {
        lock.lock()
        let changed = (playerEnabledFlag != enabled)
        playerEnabledFlag = enabled
        lock.unlock()

        Task { @MainActor in
            if enabled {
                self.installSwizzleIfNeeded()
            }
            if changed {
                UIMenuSystem.main.setNeedsRebuild()
            }
        }
    }

    func setHomeTabsEnabled(_ enabled: Bool) {
        lock.lock()
        let changed = (homeTabsEnabledFlag != enabled)
        homeTabsEnabledFlag = enabled
        lock.unlock()

        Task { @MainActor in
            if enabled {
                self.installSwizzleIfNeeded()
            }
            if changed {
                UIMenuSystem.main.setNeedsRebuild()
            }
        }
    }

    func setLibraryTabEnabled(_ enabled: Bool) {
        lock.lock()
        let changed = (libraryTabEnabledFlag != enabled)
        libraryTabEnabledFlag = enabled
        lock.unlock()

        Task { @MainActor in
            if enabled {
                self.installSwizzleIfNeeded()
            }
            if changed {
                UIMenuSystem.main.setNeedsRebuild()
            }
        }
    }

    func setMyTabEnabled(_ enabled: Bool) {
        lock.lock()
        let changed = (myTabEnabledFlag != enabled)
        myTabEnabledFlag = enabled
        lock.unlock()

        Task { @MainActor in
            if enabled {
                self.installSwizzleIfNeeded()
            }
            if changed {
                UIMenuSystem.main.setNeedsRebuild()
            }
        }
    }

    func setModalDismissKey(_ key: String?) {
        let normalized: String? = (key?.isEmpty == false) ? key : nil
        lock.lock()
        let changed = (modalDismissKeyFlag != normalized)
        modalDismissKeyFlag = normalized
        lock.unlock()

        Task { @MainActor in
            if normalized != nil {
                self.installSwizzleIfNeeded()
            }
            if changed {
                UIMenuSystem.main.setNeedsRebuild()
            }
        }
    }

    var isGlobalEnabled: Bool {
        lock.lock()
        let value = globalEnabledFlag
        lock.unlock()
        return value
    }

    var isEnabled: Bool {
        lock.lock()
        let value = playerEnabledFlag
        lock.unlock()
        return value
    }

    var isHomeTabsEnabled: Bool {
        lock.lock()
        let value = homeTabsEnabledFlag
        lock.unlock()
        return value
    }

    var isLibraryTabEnabled: Bool {
        lock.lock()
        let value = libraryTabEnabledFlag
        lock.unlock()
        return value
    }

    var isMyTabEnabled: Bool {
        lock.lock()
        let value = myTabEnabledFlag
        lock.unlock()
        return value
    }

    var activeModalDismissKey: String? {
        lock.lock()
        let value = modalDismissKeyFlag
        lock.unlock()
        return value
    }

    @MainActor
    func activeKeyCommands() -> [UIKeyCommand] {
        let globalOn = isGlobalEnabled
        let playerOn = isEnabled
        let homeTabsOn = isHomeTabsEnabled
        let libraryTabOn = isLibraryTabEnabled
        let myTabOn = isMyTabEnabled
        let modalKey = activeModalDismissKey
        guard globalOn || playerOn || homeTabsOn || libraryTabOn || myTabOn || modalKey != nil else {
            return []
        }

        if isTextInputActive() {
            // 正在输入文字时不劫持字母/空格/符号/回车键，但允许 Esc 收起键盘
            return globalOn ? textInputEscapeCommands() : []
        }

        var commands: [UIKeyCommand] = []
        if globalOn {
            commands.append(contentsOf: globalKeyCommands())
        }
        if playerOn {
            commands.append(contentsOf: playerKeyCommands())
        } else if let modalKey = modalKey {
            commands.append(contentsOf: buildCommands([
                ("关闭弹窗", modalKey, [], "dismissModal"),
            ]))
        } else {
            if homeTabsOn {
                commands.append(contentsOf: homeTabKeyCommands())
            }
            if libraryTabOn {
                commands.append(contentsOf: libraryTabKeyCommands())
            }
            if myTabOn {
                commands.append(contentsOf: myTabKeyCommands())
            }
        }
        return commands
    }

    @MainActor
    func dispatch(command: UIKeyCommand) {
        guard let action = command.propertyList as? String, !action.isEmpty else { return }

        if isTextInputActive() {
            if action == "dismissTextInput" || (action == "navigateBack" && command.input == UIKeyCommand.inputEscape) {
                UIApplication.shared.sendAction(
                    #selector(UIResponder.resignFirstResponder),
                    to: nil,
                    from: nil,
                    for: nil
                )
            }
            return
        }

        if action == "navigateBack"
            || action == "togglePlayer"
            || action == "toggleMute"
            || action == "volumeDown"
            || action == "volumeUp" {
            guard isGlobalEnabled else { return }
        } else if action == "dismissModal" {
            guard activeModalDismissKey != nil else { return }
        } else if action == "prevHomeTab" || action == "nextHomeTab" {
            guard isHomeTabsEnabled && !isEnabled && activeModalDismissKey == nil else { return }
        } else if action == "nextLibraryTab" || action == "prevLibraryTab" {
            guard isLibraryTabEnabled && !isEnabled && activeModalDismissKey == nil else { return }
        } else if action == "openSettings" {
            guard isMyTabEnabled && !isEnabled && activeModalDismissKey == nil else { return }
        } else {
            guard isEnabled else { return }
        }

        lock.lock()
        let handler = shortcutHandler
        lock.unlock()
        handler?(action)
    }

    @MainActor
    private func buildCommands(
        _ specs: [(title: String, input: String, modifiers: UIKeyModifierFlags, action: String)]
    ) -> [UIKeyCommand] {
        let selector = #selector(UIApplication.bbplayer_handleKeyboardShortcut(_:))
        return specs.map { spec in
            let cmd = UIKeyCommand(
                title: spec.title,
                action: selector,
                input: spec.input,
                modifierFlags: spec.modifiers,
                propertyList: spec.action
            )
            if #available(iOS 15.0, *) {
                cmd.wantsPriorityOverSystemBehavior = true
            }
            return cmd
        }
    }

    @MainActor
    private func textInputEscapeCommands() -> [UIKeyCommand] {
        if let cached = cachedTextInputEscapeCommand {
            return cached
        }
        let commands = buildCommands([
            ("收起键盘", UIKeyCommand.inputEscape, [], "dismissTextInput"),
        ])
        cachedTextInputEscapeCommand = commands
        return commands
    }

    @MainActor
    private func globalKeyCommands() -> [UIKeyCommand] {
        if let cached = cachedGlobalCommands {
            return cached
        }
        // 同时监听 Esc、英文反引号 "`" 以及中文拼音输入法下同键位的 "·" (U+00B7)，全局 M 打开/关闭播放器，以及 0/-/+ 控制应用独立音量
        let commands = buildCommands([
            ("返回上一级", UIKeyCommand.inputEscape, [], "navigateBack"),
            ("返回上一级", "`", [], "navigateBack"),
            ("返回上一级", "·", [], "navigateBack"),
            ("打开 / 关闭播放器", "m", [], "togglePlayer"),
            ("静音 / 取消静音", "0", [], "toggleMute"),
            ("降低应用音量", "-", [], "volumeDown"),
            ("增大应用音量", "=", [], "volumeUp"),
        ])
        cachedGlobalCommands = commands
        return commands
    }

    @MainActor
    private func homeTabKeyCommands() -> [UIKeyCommand] {
        if let cached = cachedHomeTabCommands {
            return cached
        }
        let commands = buildCommands([
            ("上一底栏标签", UIKeyCommand.inputLeftArrow, [], "prevHomeTab"),
            ("下一底栏标签", UIKeyCommand.inputRightArrow, [], "nextHomeTab"),
        ])
        cachedHomeTabCommands = commands
        return commands
    }

    @MainActor
    private func libraryTabKeyCommands() -> [UIKeyCommand] {
        if let cached = cachedLibraryTabCommands {
            return cached
        }
        let commands = buildCommands([
            ("切换音乐库分类", "\t", [], "nextLibraryTab"),
            ("切换上一音乐库分类", "\t", .shift, "prevLibraryTab"),
        ])
        cachedLibraryTabCommands = commands
        return commands
    }

    @MainActor
    private func myTabKeyCommands() -> [UIKeyCommand] {
        if let cached = cachedMyTabCommands {
            return cached
        }
        let commands = buildCommands([
            ("打开设置", "s", [], "openSettings"),
        ])
        cachedMyTabCommands = commands
        return commands
    }

    @MainActor
    private func playerKeyCommands() -> [UIKeyCommand] {
        if let cached = cachedPlayerCommands {
            return cached
        }

        let commands = buildCommands([
            ("播放 / 暂停", " ", [], "playPause"),
            ("后退进度", UIKeyCommand.inputLeftArrow, [], "seekBackward"),
            ("前进进度", UIKeyCommand.inputRightArrow, [], "seekForward"),
            ("上一首 / 时间轴 +0.5s", UIKeyCommand.inputUpArrow, [], "prevTrack"),
            ("下一首 / 时间轴 -0.5s", UIKeyCommand.inputDownArrow, [], "nextTrack"),
            ("确认时间轴偏移", "\r", [], "confirm"),
            ("打开 / 关闭评论区", "q", [], "toggleComments"),
            ("打开 / 关闭播放列表", "w", [], "toggleQueue"),
            ("点赞 / 取消点赞", "e", [], "toggleLike"),
            ("添加到 B 站收藏夹", "i", [], "addToBilibiliFavorite"),
            ("添加到本地播放列表", "o", [], "addToLocalPlaylist"),
            ("分享歌曲", "p", [], "shareTrack"),
            ("搜索歌词", "s", .alternate, "searchLyrics"),
            ("下载歌曲", "d", .alternate, "downloadTrack"),
            ("调整倍速", "t", [], "playbackSpeed"),
            ("调整时间轴偏移", "y", [], "lyricsOffset"),
            ("切换播放器样式", "n", [], "togglePlayerLayout"),
            ("开关沉浸式模式", "b", [], "toggleImmersive"),
        ])

        cachedPlayerCommands = commands
        return commands
    }

    /// Returns true if the current first responder is any text input control so typing is never hijacked.
    @MainActor
    private func isTextInputActive() -> Bool {
        capturedFirstResponder = nil
        UIApplication.shared.sendAction(
            #selector(UIResponder.bbplayer_captureFirstResponder(_:)),
            to: nil,
            from: nil,
            for: nil
        )
        guard let responder = capturedFirstResponder else {
            return false
        }
        if responder is UITextField || responder is UITextView || responder is UISearchBar || responder is UITextInput {
            return true
        }
        return false
    }
}

private extension UIResponder {
    @objc func bbplayer_captureFirstResponder(_ sender: Any?) {
        OrpheusKeyboardShortcutManager.shared.capturedFirstResponder = self
    }
}

extension UIApplication {
    @objc var bbplayer_keyCommands: [UIKeyCommand]? {
        let base = self.bbplayer_keyCommands ?? []
        let shortcutCommands = OrpheusKeyboardShortcutManager.shared.activeKeyCommands()
        if shortcutCommands.isEmpty {
            return base.isEmpty ? nil : base
        }
        return base + shortcutCommands
    }

    @objc func bbplayer_handleKeyboardShortcut(_ command: UIKeyCommand) {
        OrpheusKeyboardShortcutManager.shared.dispatch(command: command)
    }
}
