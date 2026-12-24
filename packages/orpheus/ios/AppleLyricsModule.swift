import UIKit
import ExpoModulesCore

struct AppleLyricSpanRecord: Record {
    @Field var text: String = ""
    @Field var startTime: Double = 0.0
    @Field var endTime: Double = 0.0
}

struct AppleLyricLineRecord: Record {
    @Field var startTime: Double = 0.0
    @Field var endTime: Double = 0.0
    @Field var content: String = ""
    @Field var subText: String? = nil
    @Field var spans: [AppleLyricSpanRecord] = []

    func toLineData() -> AppleLyricLineData {
        let trimmedSub = subText?.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveSub = (trimmedSub?.isEmpty == false) ? subText : nil

        if spans.isEmpty {
            return AppleLyricLineData(
                startMs: Int64(startTime),
                endMs: Int64(endTime),
                text: content,
                subText: effectiveSub,
                spans: []
            )
        }

        // 逐字行的正文直接由 span 拼接，保证 UTF-16 字符下标和 span 一一对应（与上游 LyricsViewModule.kt 一致）
        var cursor = 0
        var spanData: [AppleLyricSpanData] = []
        spanData.reserveCapacity(spans.count)
        var joinedText = ""
        for span in spans {
            let start = cursor
            cursor += (span.text as NSString).length
            joinedText.append(span.text)
            spanData.append(
                AppleLyricSpanData(
                    text: span.text,
                    startMs: Int64(span.startTime),
                    endMs: Int64(span.endTime),
                    charStart: start,
                    charEnd: cursor
                )
            )
        }

        return AppleLyricLineData(
            startMs: Int64(startTime),
            endMs: Int64(endTime),
            text: joinedText,
            subText: effectiveSub,
            spans: spanData
        )
    }
}

public class BBPlayerLyricsViewModule: Module {
    public func definition() -> ModuleDefinition {
        Name("BBPlayerLyricsView")

        Events("onPlayerKeyboardShortcut")

        OnDestroy {
            OrpheusKeyboardShortcutManager.shared.setEnabled(false)
            OrpheusKeyboardShortcutManager.shared.setGlobalEnabled(false)
            OrpheusKeyboardShortcutManager.shared.setHomeTabsEnabled(false)
            OrpheusKeyboardShortcutManager.shared.setLibraryTabEnabled(false)
            OrpheusKeyboardShortcutManager.shared.setMyTabEnabled(false)
            OrpheusKeyboardShortcutManager.shared.setModalDismissKey(nil)
            OrpheusKeyboardShortcutManager.shared.setHandler(nil)
        }

        Function("setPlayerKeyboardShortcutsEnabled") { (enabled: Bool) in
            if enabled {
                OrpheusKeyboardShortcutManager.shared.setHandler { [weak self] action in
                    self?.sendEvent("onPlayerKeyboardShortcut", ["action": action])
                }
            }
            OrpheusKeyboardShortcutManager.shared.setEnabled(enabled)
        }

        Function("setGlobalKeyboardShortcutsEnabled") { (enabled: Bool) in
            if enabled {
                OrpheusKeyboardShortcutManager.shared.setHandler { [weak self] action in
                    self?.sendEvent("onPlayerKeyboardShortcut", ["action": action])
                }
            }
            OrpheusKeyboardShortcutManager.shared.setGlobalEnabled(enabled)
        }

        Function("setHomeTabsKeyboardShortcutsEnabled") { (enabled: Bool) in
            if enabled {
                OrpheusKeyboardShortcutManager.shared.setHandler { [weak self] action in
                    self?.sendEvent("onPlayerKeyboardShortcut", ["action": action])
                }
            }
            OrpheusKeyboardShortcutManager.shared.setHomeTabsEnabled(enabled)
        }

        Function("setLibraryTabKeyboardShortcutsEnabled") { (enabled: Bool) in
            if enabled {
                OrpheusKeyboardShortcutManager.shared.setHandler { [weak self] action in
                    self?.sendEvent("onPlayerKeyboardShortcut", ["action": action])
                }
            }
            OrpheusKeyboardShortcutManager.shared.setLibraryTabEnabled(enabled)
        }

        Function("setMyTabKeyboardShortcutsEnabled") { (enabled: Bool) in
            if enabled {
                OrpheusKeyboardShortcutManager.shared.setHandler { [weak self] action in
                    self?.sendEvent("onPlayerKeyboardShortcut", ["action": action])
                }
            }
            OrpheusKeyboardShortcutManager.shared.setMyTabEnabled(enabled)
        }

        Function("setModalDismissShortcutKey") { (key: String?) in
            if let key = key, !key.isEmpty {
                OrpheusKeyboardShortcutManager.shared.setHandler { [weak self] action in
                    self?.sendEvent("onPlayerKeyboardShortcut", ["action": action])
                }
            }
            OrpheusKeyboardShortcutManager.shared.setModalDismissKey(key)
        }

        AsyncFunction("cropImage") { (uri: String, normX: Double, normY: Double, normW: Double, normH: Double) -> String? in
            return OrpheusImageCropper.cropImage(
                uri: uri,
                normX: normX,
                normY: normY,
                normW: normW,
                normH: normH
            )
        }

        Function("registerCustomFontSync") { (uri: String) -> [String: String]? in
            return OrpheusCustomFontManager.registerFont(uri: uri)
        }

        Function("unregisterCustomFontSync") { (uri: String) -> Bool in
            return OrpheusCustomFontManager.unregisterFont(uri: uri)
        }

        AsyncFunction("getICloudBackupStatus") { (promise: Promise) in
            OrpheusICloudBackupManager.shared.getStatus { status in
                promise.resolve(status)
            }
        }

        AsyncFunction("pickICloudBackupFolder") { (promise: Promise) in
            let presenter = self.appContext?.utilities?.currentViewController()
            OrpheusICloudBackupManager.shared.pickFolder(
                from: presenter,
                completion: { result in
                    promise.resolve(result)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }.runOnQueue(.main)

        AsyncFunction("setICloudBackupFolderUri") { (uri: String, promise: Promise) in
            OrpheusICloudBackupManager.shared.setFolderUri(
                uri,
                completion: { result in
                    promise.resolve(result)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }

        Function("clearICloudBackupFolder") { () -> Bool in
            return OrpheusICloudBackupManager.shared.clearFolder()
        }

        AsyncFunction("listICloudBackups") { (promise: Promise) in
            OrpheusICloudBackupManager.shared.listBackups(
                completion: { entries in
                    promise.resolve(entries)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }

        AsyncFunction("uploadBackupToICloud") { (localFileUri: String, fileName: String, promise: Promise) in
            OrpheusICloudBackupManager.shared.uploadBackup(
                localFileUri: localFileUri,
                fileName: fileName,
                completion: { entry in
                    promise.resolve(entry)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }

        AsyncFunction("downloadICloudBackupToCache") { (fileName: String, promise: Promise) in
            OrpheusICloudBackupManager.shared.downloadBackupToCache(
                fileName: fileName,
                completion: { uri in
                    promise.resolve(uri)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }

        AsyncFunction("deleteICloudBackup") { (fileName: String, promise: Promise) in
            OrpheusICloudBackupManager.shared.deleteBackup(
                fileName: fileName,
                completion: { deleted in
                    promise.resolve(deleted)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }

        AsyncFunction("exportBackupToICloudFiles") { (localFileUri: String, fileName: String, promise: Promise) in
            let presenter = self.appContext?.utilities?.currentViewController()
            OrpheusICloudBackupManager.shared.exportBackupFile(
                localFileUri: localFileUri,
                fileName: fileName,
                from: presenter,
                completion: { result in
                    promise.resolve(result)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }.runOnQueue(.main)

        AsyncFunction("importBackupFromICloudFiles") { (promise: Promise) in
            let presenter = self.appContext?.utilities?.currentViewController()
            OrpheusICloudBackupManager.shared.importBackupFile(
                from: presenter,
                completion: { result in
                    promise.resolve(result)
                },
                onError: { error in
                    promise.reject(error)
                }
            )
        }.runOnQueue(.main)

        View(AppleLyricsView.self) {
            Prop("lines") { (view: AppleLyricsView, lines: [AppleLyricLineRecord]?) in
                view.setLines((lines ?? []).map { $0.toLineData() })
            }

            // 单位秒，含义与 JS 侧的 userOffset 一致：显示时间 = 播放进度 - offset
            Prop("offset") { (view: AppleLyricsView, offset: Double?) in
                view.setOffsetSeconds(offset ?? 0.0)
            }

            Prop("paused") { (view: AppleLyricsView, paused: Bool?) in
                view.setPaused(paused ?? false)
            }

            Prop("color") { (view: AppleLyricsView, color: UIColor?) in
                view.setLyricColor(color ?? .white)
            }

            // "plus" 为 Apple Music 的叠加混合，只适合深色背景
            Prop("blendMode") { (view: AppleLyricsView, blendMode: String?) in
                view.setBlendMode(blendMode ?? "normal")
            }

            Prop("fontSize") { (view: AppleLyricsView, fontSize: Double?) in
                view.setFontSize(fontSize ?? 0.0)
            }

            Prop("fontFamily") { (view: AppleLyricsView, fontFamily: String?) in
                view.setFontFamily(fontFamily)
            }

            Prop("fadeTop") { (view: AppleLyricsView, value: Double?) in
                view.setFadeTop(value ?? 60.0)
            }

            Prop("fadeBottom") { (view: AppleLyricsView, value: Double?) in
                view.setFadeBottom(value ?? 60.0)
            }

            Prop("topInset") { (view: AppleLyricsView, value: Double?) in
                view.setTopInset(value ?? 0.0)
            }

            Prop("bottomInset") { (view: AppleLyricsView, value: Double?) in
                view.setBottomInset(value ?? 0.0)
            }

            Prop("textAlign") { (view: AppleLyricsView, value: String?) in
                view.setTextAlign(value ?? "left")
            }

            Prop("lineSpacing") { (view: AppleLyricsView, value: String?) in
                view.setLineSpacing(value ?? "normal")
            }

            Events("onLinePress", "onBackgroundPress")
        }
    }
}
