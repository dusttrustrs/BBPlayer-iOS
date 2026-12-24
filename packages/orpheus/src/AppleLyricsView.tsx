import { requireNativeModule, requireNativeView } from 'expo'
import { createElement } from 'react'
import { Platform, type ColorValue, type ViewProps } from 'react-native'

export const isNativeLyricsViewSupported =
	Platform.OS === 'ios' || Platform.OS === 'android'

export type GlobalKeyboardShortcutAction =
	| 'navigateBack'
	| 'togglePlayer'
	| 'dismissModal'
	| 'toggleMute'
	| 'volumeDown'
	| 'volumeUp'

export type HomeTabsKeyboardShortcutAction = 'prevHomeTab' | 'nextHomeTab'

export type LibraryTabKeyboardShortcutAction =
	| 'nextLibraryTab'
	| 'prevLibraryTab'

export type MyTabKeyboardShortcutAction = 'openSettings'

export type PlayerKeyboardShortcutAction =
	| 'playPause'
	| 'seekBackward'
	| 'seekForward'
	| 'prevTrack'
	| 'nextTrack'
	| 'confirm'
	| 'toggleComments'
	| 'toggleQueue'
	| 'toggleLike'
	| 'addToBilibiliFavorite'
	| 'addToLocalPlaylist'
	| 'shareTrack'
	| 'searchLyrics'
	| 'downloadTrack'
	| 'playbackSpeed'
	| 'lyricsOffset'
	| 'togglePlayerLayout'
	| 'toggleImmersive'

const GLOBAL_KEYBOARD_ACTIONS = new Set<string>([
	'navigateBack',
	'togglePlayer',
	'dismissModal',
	'toggleMute',
	'volumeDown',
	'volumeUp',
])

const HOME_TABS_KEYBOARD_ACTIONS = new Set<string>([
	'prevHomeTab',
	'nextHomeTab',
])

const LIBRARY_TAB_KEYBOARD_ACTIONS = new Set<string>([
	'nextLibraryTab',
	'prevLibraryTab',
])

const MY_TAB_KEYBOARD_ACTIONS = new Set<string>(['openSettings'])

export interface CustomFontRegistrationResult {
	familyName: string
	postScriptName?: string
	displayName?: string
}

interface LyricsNativeModuleShape {
	cropImage?: (
		uri: string,
		normX: number,
		normY: number,
		normW: number,
		normH: number,
	) => Promise<string | null>
	registerCustomFontSync?: (uri: string) => CustomFontRegistrationResult | null
	unregisterCustomFontSync?: (uri: string) => boolean
	setPlayerKeyboardShortcutsEnabled?: (enabled: boolean) => void
	setGlobalKeyboardShortcutsEnabled?: (enabled: boolean) => void
	setHomeTabsKeyboardShortcutsEnabled?: (enabled: boolean) => void
	setLibraryTabKeyboardShortcutsEnabled?: (enabled: boolean) => void
	setMyTabKeyboardShortcutsEnabled?: (enabled: boolean) => void
	setModalDismissShortcutKey?: (key: string | null) => void
	addListener?: (
		eventName: 'onPlayerKeyboardShortcut',
		listener: (payload: { action?: string }) => void,
	) => { remove: () => void }
}

let activeKeyboardShortcutSubscribers = 0
let activeGlobalKeyboardShortcutSubscribers = 0
let activeHomeTabsKeyboardShortcutSubscribers = 0
let activeLibraryTabKeyboardShortcutSubscribers = 0
let activeMyTabKeyboardShortcutSubscribers = 0

export function subscribeGlobalKeyboardShortcuts(
	listener: (action: GlobalKeyboardShortcutAction) => void,
): () => void {
	if (Platform.OS !== 'ios') {
		return () => void 0
	}
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (
			typeof mod?.addListener !== 'function' ||
			typeof mod?.setGlobalKeyboardShortcutsEnabled !== 'function'
		) {
			return () => void 0
		}

		activeGlobalKeyboardShortcutSubscribers += 1
		if (activeGlobalKeyboardShortcutSubscribers === 1) {
			mod.setGlobalKeyboardShortcutsEnabled(true)
		}

		const subscription = mod.addListener(
			'onPlayerKeyboardShortcut',
			(payload) => {
				if (
					payload &&
					typeof payload.action === 'string' &&
					GLOBAL_KEYBOARD_ACTIONS.has(payload.action)
				) {
					listener(payload.action as GlobalKeyboardShortcutAction)
				}
			},
		)

		let cleanedUp = false
		return () => {
			if (cleanedUp) return
			cleanedUp = true
			subscription.remove()
			activeGlobalKeyboardShortcutSubscribers = Math.max(
				0,
				activeGlobalKeyboardShortcutSubscribers - 1,
			)
			if (activeGlobalKeyboardShortcutSubscribers === 0) {
				try {
					mod.setGlobalKeyboardShortcutsEnabled?.(false)
				} catch {
					// ignore native teardown errors
				}
			}
		}
	} catch {
		return () => void 0
	}
}

export function subscribeHomeTabsKeyboardShortcuts(
	listener: (action: HomeTabsKeyboardShortcutAction) => void,
): () => void {
	if (Platform.OS !== 'ios') {
		return () => void 0
	}
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (
			typeof mod?.addListener !== 'function' ||
			typeof mod?.setHomeTabsKeyboardShortcutsEnabled !== 'function'
		) {
			return () => void 0
		}

		activeHomeTabsKeyboardShortcutSubscribers += 1
		if (activeHomeTabsKeyboardShortcutSubscribers === 1) {
			mod.setHomeTabsKeyboardShortcutsEnabled(true)
		}

		const subscription = mod.addListener(
			'onPlayerKeyboardShortcut',
			(payload) => {
				if (
					payload &&
					typeof payload.action === 'string' &&
					HOME_TABS_KEYBOARD_ACTIONS.has(payload.action)
				) {
					listener(payload.action as HomeTabsKeyboardShortcutAction)
				}
			},
		)

		let cleanedUp = false
		return () => {
			if (cleanedUp) return
			cleanedUp = true
			subscription.remove()
			activeHomeTabsKeyboardShortcutSubscribers = Math.max(
				0,
				activeHomeTabsKeyboardShortcutSubscribers - 1,
			)
			if (activeHomeTabsKeyboardShortcutSubscribers === 0) {
				try {
					mod.setHomeTabsKeyboardShortcutsEnabled?.(false)
				} catch {
					// ignore native teardown errors
				}
			}
		}
	} catch {
		return () => void 0
	}
}

export function subscribeLibraryTabKeyboardShortcuts(
	listener: (action: LibraryTabKeyboardShortcutAction) => void,
): () => void {
	if (Platform.OS !== 'ios') {
		return () => void 0
	}
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (
			typeof mod?.addListener !== 'function' ||
			typeof mod?.setLibraryTabKeyboardShortcutsEnabled !== 'function'
		) {
			return () => void 0
		}

		activeLibraryTabKeyboardShortcutSubscribers += 1
		if (activeLibraryTabKeyboardShortcutSubscribers === 1) {
			mod.setLibraryTabKeyboardShortcutsEnabled(true)
		}

		const subscription = mod.addListener(
			'onPlayerKeyboardShortcut',
			(payload) => {
				if (
					payload &&
					typeof payload.action === 'string' &&
					LIBRARY_TAB_KEYBOARD_ACTIONS.has(payload.action)
				) {
					listener(payload.action as LibraryTabKeyboardShortcutAction)
				}
			},
		)

		let cleanedUp = false
		return () => {
			if (cleanedUp) return
			cleanedUp = true
			subscription.remove()
			activeLibraryTabKeyboardShortcutSubscribers = Math.max(
				0,
				activeLibraryTabKeyboardShortcutSubscribers - 1,
			)
			if (activeLibraryTabKeyboardShortcutSubscribers === 0) {
				try {
					mod.setLibraryTabKeyboardShortcutsEnabled?.(false)
				} catch {
					// ignore native teardown errors
				}
			}
		}
	} catch {
		return () => void 0
	}
}

export function subscribeMyTabKeyboardShortcuts(
	listener: (action: MyTabKeyboardShortcutAction) => void,
): () => void {
	if (Platform.OS !== 'ios') {
		return () => void 0
	}
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (
			typeof mod?.addListener !== 'function' ||
			typeof mod?.setMyTabKeyboardShortcutsEnabled !== 'function'
		) {
			return () => void 0
		}

		activeMyTabKeyboardShortcutSubscribers += 1
		if (activeMyTabKeyboardShortcutSubscribers === 1) {
			mod.setMyTabKeyboardShortcutsEnabled(true)
		}

		const subscription = mod.addListener(
			'onPlayerKeyboardShortcut',
			(payload) => {
				if (
					payload &&
					typeof payload.action === 'string' &&
					MY_TAB_KEYBOARD_ACTIONS.has(payload.action)
				) {
					listener(payload.action as MyTabKeyboardShortcutAction)
				}
			},
		)

		let cleanedUp = false
		return () => {
			if (cleanedUp) return
			cleanedUp = true
			subscription.remove()
			activeMyTabKeyboardShortcutSubscribers = Math.max(
				0,
				activeMyTabKeyboardShortcutSubscribers - 1,
			)
			if (activeMyTabKeyboardShortcutSubscribers === 0) {
				try {
					mod.setMyTabKeyboardShortcutsEnabled?.(false)
				} catch {
					// ignore native teardown errors
				}
			}
		}
	} catch {
		return () => void 0
	}
}

export function setModalDismissShortcutKey(key: string | null): void {
	if (Platform.OS !== 'ios') return
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (typeof mod?.setModalDismissShortcutKey === 'function') {
			mod.setModalDismissShortcutKey(key)
		}
	} catch {
		// ignore native bridge errors
	}
}

export function subscribePlayerKeyboardShortcuts(
	listener: (action: PlayerKeyboardShortcutAction) => void,
): () => void {
	if (Platform.OS !== 'ios') {
		return () => void 0
	}
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (
			typeof mod?.addListener !== 'function' ||
			typeof mod?.setPlayerKeyboardShortcutsEnabled !== 'function'
		) {
			return () => void 0
		}

		activeKeyboardShortcutSubscribers += 1
		if (activeKeyboardShortcutSubscribers === 1) {
			mod.setPlayerKeyboardShortcutsEnabled(true)
		}

		const subscription = mod.addListener(
			'onPlayerKeyboardShortcut',
			(payload) => {
				if (
					payload &&
					typeof payload.action === 'string' &&
					!GLOBAL_KEYBOARD_ACTIONS.has(payload.action) &&
					!HOME_TABS_KEYBOARD_ACTIONS.has(payload.action) &&
					!LIBRARY_TAB_KEYBOARD_ACTIONS.has(payload.action) &&
					!MY_TAB_KEYBOARD_ACTIONS.has(payload.action)
				) {
					listener(payload.action as PlayerKeyboardShortcutAction)
				}
			},
		)

		let cleanedUp = false
		return () => {
			if (cleanedUp) return
			cleanedUp = true
			subscription.remove()
			activeKeyboardShortcutSubscribers = Math.max(
				0,
				activeKeyboardShortcutSubscribers - 1,
			)
			if (activeKeyboardShortcutSubscribers === 0) {
				try {
					mod.setPlayerKeyboardShortcutsEnabled?.(false)
				} catch {
					// ignore native teardown errors
				}
			}
		}
	} catch {
		return () => void 0
	}
}

export async function cropNativeImage(
	uri: string,
	normX: number,
	normY: number,
	normW: number,
	normH: number,
): Promise<string | null> {
	if (Platform.OS !== 'ios') return uri
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (typeof mod?.cropImage === 'function') {
			return await mod.cropImage(uri, normX, normY, normW, normH)
		}
	} catch {
		// fall back to original uri
	}
	return uri
}

export function registerCustomFont(
	uri: string,
): CustomFontRegistrationResult | null {
	if (Platform.OS !== 'ios') return null
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (typeof mod?.registerCustomFontSync === 'function') {
			return mod.registerCustomFontSync(uri)
		}
	} catch {
		// ignore registration errors
	}
	return null
}

export function unregisterCustomFont(uri: string): boolean {
	if (Platform.OS !== 'ios') return false
	try {
		const mod =
			requireNativeModule<LyricsNativeModuleShape>('BBPlayerLyricsView')
		if (typeof mod?.unregisterCustomFontSync === 'function') {
			return mod.unregisterCustomFontSync(uri)
		}
	} catch {
		// ignore unregistration errors
	}
	return false
}

export interface NativeLyricSpan {
	text: string
	/** 毫秒 */
	startTime: number
	/** 毫秒 */
	endTime: number
}

export interface NativeLyricLine {
	/** 毫秒 */
	startTime: number
	/** 毫秒 */
	endTime: number
	content: string
	/** 显示在主歌词下方的翻译或罗马音 */
	subText?: string
	/** 为空时按普通歌词显示 */
	spans: NativeLyricSpan[]
}

export interface NativeLyricsViewProps extends ViewProps {
	lines: NativeLyricLine[]
	/** 单位秒，显示时间 = 播放进度 - offset */
	offset?: number
	/** 页面不可见时设为 true，停止逐帧刷新 */
	paused?: boolean
	/** 歌词颜色，明暗层次由组件内部按 Apple Music 的透明度处理 */
	color: ColorValue
	/** `plus` 为 Apple Music 的叠加混合，只适合深色背景；浅色背景用 `normal` */
	blendMode?: 'plus' | 'normal'
	/** 主歌词字号，不传时按视图宽度的 8% 自动计算 */
	fontSize?: number
	/** 全局自定义字体家族名 */
	fontFamily?: string
	/** 顶部渐隐高度（pt/dp） */
	fadeTop?: number
	/** 底部渐隐高度（pt/dp） */
	fadeBottom?: number
	/** 顶部完全不可见区域的高度（pt/dp），给覆盖在上面的标题栏让位 */
	topInset?: number
	/** 底部完全不可见区域的高度（pt/dp），给覆盖在上面的控件让位 */
	bottomInset?: number
	/** 歌词水平对齐方式 */
	textAlign?: 'left' | 'center' | 'right'
	/** 歌词行距与译文间距疏密程度 */
	lineSpacing?: 'compact' | 'normal' | 'relaxed'
	onLinePress?: (event: { nativeEvent: { index: number } }) => void
	onBackgroundPress?: () => void
}

const NativeView = (() => {
	if (!isNativeLyricsViewSupported) return null
	try {
		return requireNativeView<NativeLyricsViewProps>(
			'BBPlayerLyricsView',
			Platform.OS === 'ios' ? 'AppleLyricsView' : 'LyricsView',
		)
	} catch {
		try {
			return requireNativeView<NativeLyricsViewProps>('BBPlayerLyricsView')
		} catch {
			return null
		}
	}
})()

export function NativeLyricsView(props: NativeLyricsViewProps) {
	if (!NativeView) return null

	return createElement(NativeView, props)
}
