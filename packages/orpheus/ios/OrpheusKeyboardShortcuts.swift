import ObjectiveC.runtime
import UIKit

/// Manages hardware keyboard shortcuts (e.g. iPad Magic Keyboard) on the Player screen.
///
/// Uses a safe one-time swizzle on `UIApplication.keyCommands` so shortcuts work reliably
/// across React Native screens, PagerViews, ScrollViews, and presented sheets (e.g. TrueSheet)
/// without fighting `firstResponder`, while automatically yielding whenever any `UITextInput`
/// is focused.
final class OrpheusKeyboardShortcutManager: @unchecked Sendable {
    static let shared = OrpheusKeyboardShortcutManager()

    private let lock = NSLock()
    private var enabledFlag: Bool = false
    private var shortcutHandler: ((String) -> Void)?

    @MainActor private var cachedCommands: [UIKeyCommand]?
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

    func setEnabled(_ enabled: Bool) {
        lock.lock()
        let changed = (enabledFlag != enabled)
        enabledFlag = enabled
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

    var isEnabled: Bool {
        lock.lock()
        let value = enabledFlag
        lock.unlock()
        return value
    }

    @MainActor
    func activeKeyCommands() -> [UIKeyCommand] {
        guard isEnabled, !isTextInputActive() else {
            return []
        }
        return playerKeyCommands()
    }

    @MainActor
    func dispatch(command: UIKeyCommand) {
        guard isEnabled, !isTextInputActive() else { return }
        guard let action = command.propertyList as? String, !action.isEmpty else { return }

        lock.lock()
        let handler = shortcutHandler
        lock.unlock()
        handler?(action)
    }

    @MainActor
    private func playerKeyCommands() -> [UIKeyCommand] {
        if let cached = cachedCommands {
            return cached
        }

        let specs: [(title: String, input: String, modifiers: UIKeyModifierFlags, action: String)] = [
            ("播放 / 暂停", " ", [], "playPause"),
            ("后退进度", UIKeyCommand.inputLeftArrow, [], "seekBackward"),
            ("前进进度", UIKeyCommand.inputRightArrow, [], "seekForward"),
            ("上一首", UIKeyCommand.inputUpArrow, [], "prevTrack"),
            ("下一首", UIKeyCommand.inputDownArrow, [], "nextTrack"),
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
        ]

        let selector = #selector(UIApplication.bbplayer_handleKeyboardShortcut(_:))
        let commands: [UIKeyCommand] = specs.map { spec in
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

        cachedCommands = commands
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
        let playerCommands = OrpheusKeyboardShortcutManager.shared.activeKeyCommands()
        if playerCommands.isEmpty {
            return base.isEmpty ? nil : base
        }
        return base + playerCommands
    }

    @objc func bbplayer_handleKeyboardShortcut(_ command: UIKeyCommand) {
        OrpheusKeyboardShortcutManager.shared.dispatch(command: command)
    }
}
