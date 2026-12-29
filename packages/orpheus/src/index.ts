export * from './ExpoOrpheusModule'

export {
	BUILTIN_EQ_PRESETS,
	EQ_BAND_COUNT,
	EQ_BAND_LABELS,
	EQ_DEFAULT_SAMPLE_RATE,
	EQ_FREQUENCIES,
	EQ_MAX_GAIN_DB,
	EQ_MIN_GAIN_DB,
	clampEqGain,
	normalizeEqGains,
} from './equalizerPresets'

export type { EqualizerPreset, EqualizerSettings } from './equalizerPresets'

export * from './hooks'

export * from './headless'

export {
	clearICloudBackupFolder,
	deleteICloudBackup,
	downloadICloudBackupToCache,
	exportBackupToICloudFiles,
	getICloudBackupStatus,
	importBackupFromICloudFiles,
	listICloudBackups,
	pickICloudBackupFolder,
	setICloudBackupFolderUri,
	uploadBackupToICloud,
	type ICloudBackupEntry,
	type ICloudBackupStatus,
	type ICloudExportFileResult,
	type ICloudFolderPickerBlockedReason,
	type ICloudImportFileResult,
	type ICloudPickFolderResult,
} from './ICloudBackup'

export {
	cropNativeImage,
	isNativeLyricsViewSupported,
	NativeLyricsView,
	registerCustomFont,
	setModalDismissShortcutKey,
	subscribeGlobalKeyboardShortcuts,
	subscribeHomeTabsKeyboardShortcuts,
	subscribeLibraryTabKeyboardShortcuts,
	subscribeMyTabKeyboardShortcuts,
	subscribePlayerKeyboardShortcuts,
	unregisterCustomFont,
	type CustomFontRegistrationResult,
	type GlobalKeyboardShortcutAction,
	type HomeTabsKeyboardShortcutAction,
	type LibraryTabKeyboardShortcutAction,
	type MyTabKeyboardShortcutAction,
	type NativeLyricLine,
	type NativeLyricSpan,
	type NativeLyricsViewProps,
	type PlayerKeyboardShortcutAction,
} from './AppleLyricsView'

export {
	isNativeLiquidGlassSupported,
	measureViewInWindow,
	NativeLiquidGlassView,
	type LiquidGlassAnchorMeasurement,
	type LiquidGlassStyle,
	type NativeLiquidGlassViewProps,
} from './LiquidGlassView'

export {
	fetchBilibiliDanmaku,
	isNativeSyncedVideoSupported,
	NativeSyncedVideoView,
	prewarmSyncedVideo,
	type BilibiliDanmakuItem,
	type NativeSyncedVideoViewProps,
	type SyncedVideoBufferingEvent,
	type SyncedVideoErrorEvent,
	type SyncedVideoReadyEvent,
} from './SyncedVideoView'
