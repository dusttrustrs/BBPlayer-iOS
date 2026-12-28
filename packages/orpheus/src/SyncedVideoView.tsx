import { requireNativeView } from 'expo'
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

export interface NativeSyncedVideoViewProps extends ViewProps {
	sourceUrl?: string | null
	headers?: Record<string, string>
	active?: boolean
	paused?: boolean
	resizeMode?: 'contain' | 'cover'
	reloadNonce?: number
	onReady?: (event: { nativeEvent: SyncedVideoReadyEvent }) => void
	onBuffering?: (event: { nativeEvent: SyncedVideoBufferingEvent }) => void
	onError?: (event: { nativeEvent: SyncedVideoErrorEvent }) => void
}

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
