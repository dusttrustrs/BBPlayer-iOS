import {
	Orpheus,
	subscribePlayerKeyboardShortcuts,
	useIsPlaying,
	type PlayerKeyboardShortcutAction,
} from '@bbplayer/orpheus'
import { router } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'

import { useThumbUpVideo } from '@/hooks/mutations/bilibili/video'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useGetVideoIsThumbUp } from '@/hooks/queries/bilibili/video'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import { useLyricsOffsetKeyboardStore } from '@/hooks/stores/useLyricsOffsetKeyboardStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { seekWithinTrack } from '@/lib/player/seek'
import { analyticsService } from '@/lib/services/analyticsService'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import { getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

export interface TrackSwitchRequest {
	direction: 'prev' | 'next'
	seq: number
}

interface UsePlayerKeyboardShortcutsOptions {
	enabled: boolean
	onRequestTrackSwitch: (direction: 'prev' | 'next') => void
	onThumbUpBurst: () => void
	onToggleLyricsOffset: () => void
	onTogglePlayerLayout: () => void
	onToggleImmersive: () => void
}

const MUSIC_SEEK_STEP_SECONDS = 5
const PODCAST_SEEK_STEP_SECONDS = 15
const SEEK_ACCUMULATOR_WINDOW_MS = 650

export function usePlayerKeyboardShortcuts({
	enabled,
	onRequestTrackSwitch,
	onThumbUpBurst,
	onToggleLyricsOffset,
	onTogglePlayerLayout,
	onToggleImmersive,
}: UsePlayerKeyboardShortcutsOptions) {
	const currentTrack = useCurrentTrack()
	const isPlaying = useIsPlaying()
	const bvid =
		currentTrack?.source === 'bilibili'
			? currentTrack.bilibiliMetadata.bvid
			: undefined
	const { data: isThumbUp, isPending: isThumbUpPending } = useGetVideoIsThumbUp(
		enabled ? bvid : undefined,
	)
	const { mutate: doThumbUpAction } = useThumbUpVideo()

	const latestRef = useRef({
		currentTrack,
		isPlaying,
		isThumbUp,
		isThumbUpPending,
		doThumbUpAction,
		onRequestTrackSwitch,
		onThumbUpBurst,
		onToggleLyricsOffset,
		onTogglePlayerLayout,
		onToggleImmersive,
	})
	useEffect(() => {
		latestRef.current = {
			currentTrack,
			isPlaying,
			isThumbUp,
			isThumbUpPending,
			doThumbUpAction,
			onRequestTrackSwitch,
			onThumbUpBurst,
			onToggleLyricsOffset,
			onTogglePlayerLayout,
			onToggleImmersive,
		}
	})

	const lastActionTimeRef = useRef<Record<string, number>>({})
	const seekBurstRef = useRef<{
		trackId: string
		targetPosition: number
		duration: number
		timestamp: number
	} | null>(null)

	useEffect(() => {
		if (Platform.OS !== 'ios' || !enabled) return

		const allowAction = (key: string, cooldownMs: number): boolean => {
			const now = Date.now()
			const prev = lastActionTimeRef.current[key] ?? 0
			if (now - prev < cooldownMs) return false
			lastActionTimeRef.current[key] = now
			return true
		}

		const handleSeek = async (direction: -1 | 1) => {
			const { currentTrack: track } = latestRef.current
			if (!track) return
			const isPodcast = playbackContextStore$.context.mode.peek() === 'podcast'
			const delta =
				direction *
				(isPodcast ? PODCAST_SEEK_STEP_SECONDS : MUSIC_SEEK_STEP_SECONDS)

			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)

			try {
				const now = Date.now()
				const burst = seekBurstRef.current
				if (
					burst &&
					burst.trackId === track.uniqueKey &&
					now - burst.timestamp < SEEK_ACCUMULATOR_WINDOW_MS &&
					burst.duration > 0
				) {
					const nextTarget = Math.max(
						0,
						Math.min(
							burst.targetPosition + delta,
							Math.max(0, burst.duration - 0.001),
						),
					)
					seekBurstRef.current = {
						trackId: track.uniqueKey,
						targetPosition: nextTarget,
						duration: burst.duration,
						timestamp: now,
					}
					await seekWithinTrack(track.uniqueKey, nextTarget, false)
					return
				}

				const duration = await Orpheus.getDuration()
				const target = await seekWithinTrack(track.uniqueKey, delta, true)
				if (target !== null && Number.isFinite(duration) && duration > 0) {
					seekBurstRef.current = {
						trackId: track.uniqueKey,
						targetPosition: target,
						duration,
						timestamp: Date.now(),
					}
				}
			} catch (error) {
				toastAndLogError('调整播放进度失败', error, 'Player.KeyboardShortcuts')
			}
		}

		const handleDownload = async () => {
			const { currentTrack: track } = latestRef.current
			if (!track) return
			const url = getInternalPlayUri(track)
			if (!url) {
				toast.error('获取内部播放地址失败')
				return
			}
			try {
				await Orpheus.downloadTrack({
					id: track.uniqueKey,
					url,
					title: track.title,
					artist: track.artist?.name,
					artwork: track.coverUrl ?? undefined,
					duration: track.duration,
				})
				toast.success('已添加到下载队列')
			} catch (error) {
				toastAndLogError('下载音频失败', error, 'Player.KeyboardShortcuts')
			}
		}

		const handleShortcut = (action: PlayerKeyboardShortcutAction) => {
			const state = latestRef.current
			const track = state.currentTrack

			switch (action) {
				case 'playPause': {
					if (!track || !allowAction('playPause', 180)) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					if (state.isPlaying) {
						void Orpheus.pause()
							.then(() => analyticsService.logPlayerAction('pause'))
							.catch((error: unknown) => {
								toastAndLogError(
									'暂停播放失败',
									error,
									'Player.KeyboardShortcuts',
								)
							})
					} else {
						void Orpheus.play()
							.then(() => analyticsService.logPlayerAction('play'))
							.catch((error: unknown) => {
								toastAndLogError(
									'开始播放失败',
									error,
									'Player.KeyboardShortcuts',
								)
							})
					}
					return
				}

				case 'seekBackward': {
					void handleSeek(-1)
					return
				}

				case 'seekForward': {
					void handleSeek(1)
					return
				}

				case 'prevTrack': {
					const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
					if (offsetCtrl.isOpen && offsetCtrl.adjustOffset) {
						if (!allowAction('lyricsOffsetStep', 80)) return
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						offsetCtrl.adjustOffset(0.5)
						return
					}
					if (!track || !allowAction('trackSwitch', 260)) return
					seekBurstRef.current = null
					state.onRequestTrackSwitch('prev')
					return
				}

				case 'nextTrack': {
					const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
					if (offsetCtrl.isOpen && offsetCtrl.adjustOffset) {
						if (!allowAction('lyricsOffsetStep', 80)) return
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						offsetCtrl.adjustOffset(-0.5)
						return
					}
					if (!track || !allowAction('trackSwitch', 260)) return
					seekBurstRef.current = null
					state.onRequestTrackSwitch('next')
					return
				}

				case 'confirm': {
					const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
					if (offsetCtrl.isOpen && offsetCtrl.confirmAndClose) {
						if (!allowAction('lyricsOffsetConfirm', 200)) return
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						offsetCtrl.confirmAndClose()
					}
					return
				}

				case 'toggleComments': {
					if (!allowAction('toggleComments', 220)) return
					const commentsStore = usePlayerCommentsStore.getState()
					if (commentsStore.isOpen) {
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						commentsStore.setOpen(false)
						return
					}
					if (track?.source !== 'bilibili') {
						toast.show('当前歌曲不支持评论区')
						return
					}
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					router.navigate({
						pathname: '/comments/[bvid]',
						params: { bvid: track.bilibiliMetadata.bvid },
					})
					return
				}

				case 'toggleQueue': {
					if (!allowAction('toggleQueue', 220)) return
					const queueStore = usePlayerQueueSheetStore.getState()
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					if (queueStore.isOpen) {
						void queueStore.close()
					} else {
						void queueStore.open()
						void analyticsService.logPlayerQueueAction('open_queue')
					}
					return
				}

				case 'toggleLike': {
					if (!allowAction('toggleLike', 300)) return
					if (track?.source !== 'bilibili') {
						toast.show('仅支持给 B 站歌曲点赞')
						return
					}
					if (state.isThumbUpPending) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					if (!state.isThumbUp) {
						state.onThumbUpBurst()
					}
					state.doThumbUpAction({
						bvid: track.bilibiliMetadata.bvid,
						like: !state.isThumbUp,
						track,
					})
					return
				}

				case 'addToBilibiliFavorite': {
					if (!allowAction('addToBilibiliFavorite', 250)) return
					if (track?.source !== 'bilibili') {
						toast.show('仅支持将 B 站歌曲添加到收藏夹')
						return
					}
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					useModalStore.getState().open('AddVideoToBilibiliFavorite', {
						bvid: track.bilibiliMetadata.bvid,
					})
					return
				}

				case 'addToLocalPlaylist': {
					if (!track || !allowAction('addToLocalPlaylist', 250)) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					useModalStore.getState().open('UpdateTrackLocalPlaylists', { track })
					return
				}

				case 'shareTrack': {
					if (!track || !allowAction('shareTrack', 250)) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					useModalStore.getState().open('SongShare', undefined)
					return
				}

				case 'searchLyrics': {
					if (!track || !allowAction('searchLyrics', 250)) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					useModalStore.getState().open('ManualSearchLyrics', {
						uniqueKey: track.uniqueKey,
						initialQuery: track.title,
					})
					return
				}

				case 'downloadTrack': {
					if (!track || !allowAction('downloadTrack', 400)) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					void handleDownload()
					return
				}

				case 'playbackSpeed': {
					const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
					if (offsetCtrl.isOpen) return
					if (!allowAction('playbackSpeed', 250)) return
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					useModalStore.getState().open('PlaybackSpeed', undefined)
					return
				}

				case 'lyricsOffset': {
					const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
					if (offsetCtrl.isOpen && offsetCtrl.confirmAndClose) {
						if (!allowAction('lyricsOffsetConfirm', 200)) return
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						offsetCtrl.confirmAndClose()
						return
					}
					if (!track || !allowAction('lyricsOffset', 220)) return
					if (playbackContextStore$.context.mode.peek() === 'podcast') {
						toast.show('播客模式不支持调整歌词时间轴偏移')
						return
					}
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					state.onToggleLyricsOffset()
					return
				}

				case 'togglePlayerLayout': {
					if (!track || !allowAction('togglePlayerLayout', 420)) return
					state.onTogglePlayerLayout()
					return
				}

				case 'toggleImmersive': {
					if (!track || !allowAction('toggleImmersive', 220)) return
					state.onToggleImmersive()
					return
				}
			}
		}

		return subscribePlayerKeyboardShortcuts(handleShortcut)
	}, [enabled])
}
