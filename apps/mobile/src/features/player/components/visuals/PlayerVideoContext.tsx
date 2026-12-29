import type { ImageRef } from 'expo-image'
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from 'react'

import {
	prefetchSyncedVideoStream,
	type SyncedVideoStreamState,
	useSyncedVideoStream,
} from '@/features/player/hooks/useSyncedVideoStream'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import type { Track } from '@/types/core/media'

const DEFAULT_VIDEO_ASPECT_RATIO = 16 / 9

export interface PlayerVideoContextValue extends SyncedVideoStreamState {
	aspectRatio: number
	setMeasuredAspectRatio: (ratio: number) => void
	coverUri: string | null
	coverRef: ImageRef | null
	isFrameReady: boolean
	setIsFrameReady: (ready: boolean) => void
	isBuffering: boolean
	setIsBuffering: (buffering: boolean) => void
}

const PlayerVideoContext = createContext<PlayerVideoContextValue | null>(null)

export function PlayerVideoProvider({
	track,
	coverUri,
	coverRef,
	children,
}: {
	track: Track | null | undefined
	coverUri: string | null
	coverRef: ImageRef | null
	children: ReactNode
}) {
	const isVideoMode = usePlayerVideoStore((state) => state.isVideoMode)
	const stream = useSyncedVideoStream({
		enabled: isVideoMode,
		track,
	})

	const [measuredAspectRatio, setMeasuredAspectRatioState] = useState(
		DEFAULT_VIDEO_ASPECT_RATIO,
	)
	const [isFrameReady, setIsFrameReady] = useState(false)
	const [isBuffering, setIsBuffering] = useState(false)

	// 音频稳定后静默预热 B 站视频流地址，降低双击封面切视频的等待时间
	useEffect(() => {
		if (isVideoMode || track?.source !== 'bilibili') return
		const timer = setTimeout(() => {
			prefetchSyncedVideoStream(track)
		}, 700)
		return () => clearTimeout(timer)
	}, [track, isVideoMode])

	// 切换曲目或视频源时重置首帧就绪状态与默认比例，避免残留上一首歌的画幅
	useEffect(() => {
		setIsFrameReady(false)
		setIsBuffering(false)
		setMeasuredAspectRatioState(DEFAULT_VIDEO_ASPECT_RATIO)
	}, [stream.trackKey, isVideoMode])

	useEffect(() => {
		if (!stream.sourceUrl) {
			setIsFrameReady(false)
		}
	}, [stream.sourceUrl])

	const setMeasuredAspectRatio = useCallback((ratio: number) => {
		if (Number.isFinite(ratio) && ratio >= 0.45 && ratio <= 3.0) {
			setMeasuredAspectRatioState((prev) =>
				Math.abs(prev - ratio) > 0.02 ? ratio : prev,
			)
		}
	}, [])

	const value = useMemo<PlayerVideoContextValue>(
		() => ({
			...stream,
			aspectRatio: measuredAspectRatio,
			setMeasuredAspectRatio,
			coverUri,
			coverRef,
			isFrameReady,
			setIsFrameReady,
			isBuffering,
			setIsBuffering,
		}),
		[
			stream,
			measuredAspectRatio,
			setMeasuredAspectRatio,
			coverUri,
			coverRef,
			isFrameReady,
			isBuffering,
		],
	)

	return (
		<PlayerVideoContext.Provider value={value}>
			{children}
		</PlayerVideoContext.Provider>
	)
}

export function usePlayerVideoContext(): PlayerVideoContextValue | null {
	return useContext(PlayerVideoContext)
}
