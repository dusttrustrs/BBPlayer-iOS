import { requireNativeModule, requireNativeView } from 'expo'
import { createElement } from 'react'
import { Platform, type ViewProps } from 'react-native'

export const isNativeSyncedVideoSupported = Platform.OS === 'ios'

export interface SyncedVideoReadyEvent {
	width: number
	height: number
	duration: number
}

export interface SyncedVideoBufferingEvent {
	buffering: boolean
}

export interface SyncedVideoErrorEvent {
	code: number
	message: string
}

export interface BilibiliDanmakuItem {
	timeSeconds: number
	mode: number
	fontSize: number
	color: number
	text: string
}

export interface NativeSyncedVideoViewProps extends ViewProps {
	sourceUrl?: string | null
	backupUrls?: string[]
	indexRangeEnd?: number | null
	headers?: Record<string, string>
	active?: boolean
	paused?: boolean
	resizeMode?: 'contain' | 'cover'
	reloadNonce?: number
	onReady?: (event: { nativeEvent: SyncedVideoReadyEvent }) => void
	onBuffering?: (event: { nativeEvent: SyncedVideoBufferingEvent }) => void
	onError?: (event: { nativeEvent: SyncedVideoErrorEvent }) => void
}

interface SyncedVideoNativeModule {
	prewarmSyncedVideo?: (
		sourceUrl: string,
		backupUrls?: string[],
		headers?: Record<string, string>,
		indexRangeEnd?: number | null,
	) => Promise<void>
	fetchBilibiliDanmaku?: (
		cid: number,
		headers?: Record<string, string>,
	) => Promise<BilibiliDanmakuItem[]>
}

const NativeModule: SyncedVideoNativeModule | null = (() => {
	if (!isNativeSyncedVideoSupported) return null
	try {
		return requireNativeModule<SyncedVideoNativeModule>('BBPlayerSyncedVideo')
	} catch {
		return null
	}
})()

const NativeView = (() => {
	if (!isNativeSyncedVideoSupported) return null
	try {
		return requireNativeView<NativeSyncedVideoViewProps>(
			'BBPlayerSyncedVideo',
			'OrpheusSyncedVideoView',
		)
	} catch {
		try {
			return requireNativeView<NativeSyncedVideoViewProps>(
				'BBPlayerSyncedVideo',
			)
		} catch {
			return null
		}
	}
})()

export function NativeSyncedVideoView(props: NativeSyncedVideoViewProps) {
	if (!NativeView) return null
	return createElement(NativeView, props)
}

export async function prewarmSyncedVideo(
	sourceUrl: string,
	backupUrls?: string[],
	headers?: Record<string, string>,
	indexRangeEnd?: number | null,
): Promise<void> {
	if (!NativeModule?.prewarmSyncedVideo || !sourceUrl) return
	try {
		await NativeModule.prewarmSyncedVideo(
			sourceUrl,
			backupUrls,
			headers,
			indexRangeEnd ?? null,
		)
	} catch {
		// 后台预热失败静默忽略
	}
}

export async function fetchBilibiliDanmaku(
	cid: number,
	headers?: Record<string, string>,
): Promise<BilibiliDanmakuItem[]> {
	if (!NativeModule?.fetchBilibiliDanmaku || !cid || cid <= 0) return []
	return NativeModule.fetchBilibiliDanmaku(cid, headers)
}
