import { RepeatMode, type Track as OrpheusTrack } from '@bbplayer/orpheus'
import { Show, useValue } from '@legendapp/state/react'
import { Image, type ImageRef } from 'expo-image'
import { useRouter } from 'expo-router'
import {
	memo,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import {
	type LayoutChangeEvent,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { Text, useTheme } from 'react-native-paper'
import Animated, {
	Easing,
	Extrapolation,
	FadeIn,
	FadeOut,
	interpolate,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withSequence,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { SPRING_SMOOTH } from '@/constants/motion'
import { PlayerCommentsCard } from '@/features/player/components/comments/PlayerCommentsCard'
import { AppVolumeSlider } from '@/features/player/components/controls/AppVolumeSlider'
import { PlayerControls } from '@/features/player/components/controls/PlayerControls'
import Lyrics from '@/features/player/components/lyrics/PlayerLyrics'
import { PodcastSubtitles } from '@/features/player/components/lyrics/PodcastSubtitles'
import { PlayerSyncedVideoCard } from '@/features/player/components/visuals/PlayerSyncedVideoCard'
import { usePlayerVideoContext } from '@/features/player/components/visuals/PlayerVideoContext'
import { PlayerVideoLyricsPreview } from '@/features/player/components/visuals/PlayerVideoLyricsPreview'
import type { TrackSwitchRequest } from '@/features/player/hooks/usePlayerKeyboardShortcuts'
import {
	usePlayerDismissGesture,
	usePlayerExpansion,
} from '@/features/player/PlayerExpansion'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { usePlaybackOptions } from '@/hooks/player/usePlaybackOptions'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerQueueStore } from '@/hooks/stores/usePlayerQueueStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import {
	checkSequentialBoundaryAndToast,
	skipTrackWithBoundaryCheck,
} from '@/lib/player/skipTrack'
import { analyticsService } from '@/lib/services/analyticsService'
import * as Haptics from '@/utils/haptics'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'
import { storage } from '@/utils/mmkv'

import { PlayerSlider } from './PlayerSlider'
import { TrackInfo } from './PlayerTrackInfo'
import { PlayerTrackPreview } from './PlayerTrackPreview'

interface PlayerMainTabProps {
	jumpTo: (key: string) => void
	imageRef: ImageRef | null
	onPresent: () => void
	externalTrackSwitchSignal?: TrackSwitchRequest | null
	externalThumbUpBurstSignal?: number
	onLongPressCover?: () => void
	onDoublePressCover?: () => void
	isVideoMode?: boolean
	isVideoPaused?: boolean
	onCloseVideo?: () => void
	coverAnchorRef?: RefObject<View | null>
	coverHidden?: boolean
	suspendVisuals?: boolean
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
	headerTopInset?: number
	canSwipeDismiss?: boolean
	reportExpansionTarget?: boolean
}

const SUBTITLES_HINT_DELAY = 600
const SUBTITLES_HINT_DURATION = 3500

/**
 * 首次进入播客模式时提示一次字幕页的位置：页面向左轻推两下再复位，并显示一行文字。
 */
function usePodcastSubtitlesHint(enabled: boolean) {
	const translateX = useSharedValue(0)
	const [visible, setVisible] = useState(false)

	useEffect(() => {
		if (!enabled || storage.getBoolean('podcast_subtitles_hint_shown')) return

		const showTimer = setTimeout(() => {
			storage.set('podcast_subtitles_hint_shown', true)
			setVisible(true)

			const easing = Easing.out(Easing.cubic)
			translateX.set(
				withSequence(
					withTiming(-40, { duration: 260, easing }),
					withTiming(0, { duration: 260, easing }),
					withDelay(120, withTiming(-24, { duration: 220, easing })),
					withTiming(0, { duration: 220, easing }),
				),
			)
		}, SUBTITLES_HINT_DELAY)

		const hideTimer = setTimeout(
			() => setVisible(false),
			SUBTITLES_HINT_DELAY + SUBTITLES_HINT_DURATION,
		)

		return () => {
			clearTimeout(showTimer)
			clearTimeout(hideTimer)
		}
	}, [enabled, translateX])

	const animatedStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: translateX.get() }],
	}))

	return { visible, animatedStyle }
}

let lastPlayerSkipTimestamp = 0

function tryAcquirePlayerSkipLock(cooldownMs = 450): boolean {
	const now = Date.now()
	if (now - lastPlayerSkipTimestamp < cooldownMs) return false
	lastPlayerSkipTimestamp = now
	return true
}

const PlayerMainTab = memo(function PlayerMainTab({
	jumpTo,
	imageRef,
	onPresent,
	externalTrackSwitchSignal,
	externalThumbUpBurstSignal,
	onLongPressCover,
	onDoublePressCover,
	isVideoMode = false,
	isVideoPaused = false,
	onCloseVideo,
	coverAnchorRef,
	coverHidden = false,
	suspendVisuals = false,
	immersiveMode = false,
	immersiveProgress,
	headerTopInset = 0,
	canSwipeDismiss = true,
	reportExpansionTarget = true,
}: PlayerMainTabProps) {
	const { cover, title } = usePlayerExpansion()
	const videoCtx = usePlayerVideoContext()
	const videoAspectRatio = videoCtx?.aspectRatio ?? 16 / 9
	const resizeMode = usePlayerVideoStore((state) => state.resizeMode)
	const isVideoZoomed = usePlayerVideoStore((state) => state.isVideoZoomed)
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { colors } = useTheme()
	const currentTrack = useCurrentTrack()
	const mode = useValue(playbackContextStore$.context.mode)
	const activeTrackKey = currentTrack?.uniqueKey
	const { width, height } = useWindowDimensions()
	const isLandscape = width > height
	const subtitlesHint = usePodcastSubtitlesHint(
		mode === 'podcast' && !isLandscape && !!currentTrack,
	)
	const [isDraggingSlider, setIsDraggingSlider] = useState(false)
	const [controlsMeasuredHeight, setControlsMeasuredHeight] = useState<
		number | null
	>(null)
	const [videoLyricsDismissed, setVideoLyricsDismissed] = useState(false)
	const [videoTopGroupHeight, setVideoTopGroupHeight] = useState<number | null>(
		null,
	)
	const isPodcastMode = mode === 'podcast'
	const isVideoModeSV = useSharedValue(isVideoMode)
	const isPodcastVideoSV = useSharedValue(isVideoMode && isPodcastMode)
	const podcastToolbarHeightSV = useSharedValue(0)
	const videoCollapsedOffsetSV = useSharedValue(0)

	const handleDismissVideoLyrics = useCallback(() => {
		setVideoLyricsDismissed(true)
	}, [])

	const handleVideoTopGroupLayout = useCallback((e: LayoutChangeEvent) => {
		const nextH = Math.round(e.nativeEvent.layout.height)
		if (nextH > 0) {
			setVideoTopGroupHeight((prev) =>
				prev !== null && Math.abs(prev - nextH) <= 2 ? prev : nextH,
			)
		}
	}, [])

	useEffect(() => {
		if (!isVideoMode) {
			setVideoLyricsDismissed(false)
			setVideoTopGroupHeight(null)
			videoCollapsedOffsetSV.set(0)
		}
	}, [isVideoMode, videoCollapsedOffsetSV])

	useEffect(() => {
		isVideoModeSV.set(isVideoMode)
		isPodcastVideoSV.set(isVideoMode && isPodcastMode)
	}, [isVideoMode, isPodcastMode, isVideoModeSV, isPodcastVideoSV])

	useEffect(() => {
		if (!isVideoMode || !isPodcastMode || !immersiveMode) {
			podcastToolbarHeightSV.set(0)
		}
	}, [isVideoMode, isPodcastMode, immersiveMode, podcastToolbarHeightSV])

	const estimatedViewportHeight = Math.max(1, height - insets.top - 56)
	const [viewportHeight, setViewportHeight] = useState(estimatedViewportHeight)
	const viewportHeightSV = useSharedValue(estimatedViewportHeight)

	const handleViewportLayout = useCallback(
		(e: LayoutChangeEvent) => {
			const measuredH = e.nativeEvent.layout.height
			if (measuredH > 0) {
				viewportHeightSV.set(measuredH)
				setViewportHeight((prev) =>
					Math.abs(prev - measuredH) > 0.5 ? measuredH : prev,
				)
			}
		},
		[viewportHeightSV],
	)

	const enableSwipeToSwitchTrack = useAppStore(
		(state) => state.settings.enableSwipeToSwitchTrack ?? true,
	)
	const enableSwipeToOpenComments = useAppStore(
		(state) => state.settings.enableSwipeToOpenComments ?? true,
	)
	const enableIntraGroupShuffle = useAppStore(
		(state) => state.settings.enableIntraGroupShuffle ?? false,
	)
	const isCommentsOpen = usePlayerCommentsStore((state) => state.isOpen)
	const bvid =
		currentTrack?.source === 'bilibili'
			? currentTrack.bilibiliMetadata.bvid
			: undefined

	const queueTracks = usePlayerQueueStore((state) => state.tracks)
	const { repeat: repeatMode } = usePlaybackOptions()

	const currentIndex = useMemo(() => {
		if (!activeTrackKey) return -1
		return queueTracks.findIndex((t) => t.id === activeTrackKey)
	}, [activeTrackKey, queueTracks])

	const intraGroupPeer = useMemo(() => {
		if (!enableIntraGroupShuffle || currentIndex < 0) return null
		const currentGroupId = queueTracks[currentIndex]?.groupId
		if (!currentGroupId) return null
		return (
			queueTracks.find(
				(t, idx) => idx !== currentIndex && t.groupId === currentGroupId,
			) ?? null
		)
	}, [enableIntraGroupShuffle, currentIndex, queueTracks])

	const nextTrack = useMemo(() => {
		if (currentIndex < 0 || queueTracks.length === 0) return null
		if (currentIndex + 1 < queueTracks.length) {
			return queueTracks[currentIndex + 1]
		}
		if (
			(repeatMode === RepeatMode.QUEUE || repeatMode === RepeatMode.TRACK) &&
			queueTracks.length > 1
		) {
			return queueTracks[0]
		}
		return intraGroupPeer
	}, [currentIndex, queueTracks, repeatMode, intraGroupPeer])

	const prevTrack = useMemo(() => {
		if (currentIndex < 0 || queueTracks.length === 0) return null
		if (currentIndex > 0) {
			return queueTracks[currentIndex - 1]
		}
		if (
			(repeatMode === RepeatMode.QUEUE || repeatMode === RepeatMode.TRACK) &&
			queueTracks.length > 1
		) {
			return queueTracks[queueTracks.length - 1]
		}
		return intraGroupPeer
	}, [currentIndex, queueTracks, repeatMode, intraGroupPeer])

	const [frozenNextTrack, setFrozenNextTrack] = useState<OrpheusTrack | null>(
		null,
	)
	const [frozenPrevTrack, setFrozenPrevTrack] = useState<OrpheusTrack | null>(
		null,
	)
	const [isSwitchingTrack, setIsSwitchingTrack] = useState(false)
	const [settledTrackKey, setSettledTrackKey] = useState(activeTrackKey)

	// 预热相邻歌曲封面到内存/磁盘缓存，避免切歌瞬间解码闪烁
	useEffect(() => {
		const urlsToPrefetch: string[] = []
		for (const candidate of [nextTrack, prevTrack]) {
			if (!candidate) continue
			const rawCover = candidate.artwork ?? ''
			const resolved = resolveBilibiliImageUrl(
				resolveTrackCover(candidate.id, rawCover) ?? rawCover,
			)
			if (resolved && /^https?:\/\//i.test(resolved)) {
				urlsToPrefetch.push(resolved)
			}
		}
		if (urlsToPrefetch.length > 0) {
			void Image.prefetch(urlsToPrefetch, 'memory-disk').catch(() => void 0)
		}
	}, [nextTrack, prevTrack])

	const handleSkipNext = useCallback(() => {
		if (!tryAcquirePlayerSkipLock()) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		void skipTrackWithBoundaryCheck('next')
		void analyticsService.logPlayerAction('skip_next')
	}, [])

	const handleSkipPrevious = useCallback(() => {
		if (!tryAcquirePlayerSkipLock()) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		void skipTrackWithBoundaryCheck('prev')
		void analyticsService.logPlayerAction('skip_prev')
	}, [])

	const swipeTranslateY = useSharedValue(0)
	const isTransitioning = useSharedValue(false)
	const coverSwitchFade = useSharedValue(1)

	useLayoutEffect(() => {
		if (settledTrackKey === activeTrackKey) return
		setSettledTrackKey(activeTrackKey)
		if (!isSwitchingTrack) return
		setIsSwitchingTrack(false)
		setFrozenNextTrack(null)
		setFrozenPrevTrack(null)
		swipeTranslateY.set(0)
		isTransitioning.set(false)
		coverSwitchFade.set(0.38)
		coverSwitchFade.set(
			withTiming(1, {
				duration: 280,
				easing: Easing.out(Easing.cubic),
			}),
		)
	}, [
		activeTrackKey,
		settledTrackKey,
		isSwitchingTrack,
		swipeTranslateY,
		isTransitioning,
		coverSwitchFade,
	])

	useEffect(() => {
		if (!isSwitchingTrack) return
		const timer = setTimeout(() => {
			setIsSwitchingTrack(false)
			setFrozenNextTrack(null)
			setFrozenPrevTrack(null)
			swipeTranslateY.set(0)
			isTransitioning.set(false)
			coverSwitchFade.set(1)
		}, 900)
		return () => clearTimeout(timer)
	}, [isSwitchingTrack, swipeTranslateY, isTransitioning, coverSwitchFade])

	const swipeAnimatedStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: swipeTranslateY.value }],
	}))

	// 歌曲封面独立淡出/淡入过渡样式，平滑衔接切歌过程
	const outgoingCoverFadeStyle = useAnimatedStyle(() => {
		const vh = Math.max(1, viewportHeightSV.value)
		const dragFade = interpolate(
			Math.abs(swipeTranslateY.value),
			[0, vh * 0.65],
			[1, 0],
			Extrapolation.CLAMP,
		)
		return {
			opacity: coverSwitchFade.value * dragFade,
		}
	})

	const incomingCoverFadeStyle = useAnimatedStyle(() => {
		const vh = Math.max(1, viewportHeightSV.value)
		return {
			opacity: interpolate(
				Math.abs(swipeTranslateY.value),
				[0, vh],
				[0, 0.38],
				Extrapolation.CLAMP,
			),
		}
	})

	const displayNextTrack = frozenNextTrack ?? nextTrack
	const displayPrevTrack = frozenPrevTrack ?? prevTrack
	const hasNext = Boolean(displayNextTrack)
	const hasPrev = Boolean(displayPrevTrack)

	const triggerSkipNext = useCallback(() => {
		setIsSwitchingTrack(true)
		setFrozenNextTrack(nextTrack)
		handleSkipNext()
	}, [nextTrack, handleSkipNext])

	const triggerSkipPrevious = useCallback(() => {
		setIsSwitchingTrack(true)
		setFrozenPrevTrack(prevTrack)
		handleSkipPrevious()
	}, [prevTrack, handleSkipPrevious])

	const lastHandledSwitchSeqRef = useRef(externalTrackSwitchSignal?.seq ?? 0)
	useEffect(() => {
		if (
			!externalTrackSwitchSignal ||
			externalTrackSwitchSignal.seq <= lastHandledSwitchSeqRef.current
		) {
			return
		}
		lastHandledSwitchSeqRef.current = externalTrackSwitchSignal.seq
		if (suspendVisuals) return
		if (isTransitioning.value) return

		const targetDistance = Math.max(1, viewportHeightSV.value)
		if (externalTrackSwitchSignal.direction === 'prev') {
			if (hasPrev) {
				isTransitioning.set(true)
				swipeTranslateY.set(
					withTiming(
						targetDistance,
						{ duration: 240, easing: Easing.out(Easing.cubic) },
						(finished) => {
							if (finished) {
								scheduleOnRN(triggerSkipPrevious)
							}
						},
					),
				)
			} else {
				swipeTranslateY.set(
					withSequence(
						withTiming(36, { duration: 110, easing: Easing.out(Easing.cubic) }),
						withSpring(0, { damping: 16, stiffness: 160 }),
					),
				)
				handleSkipPrevious()
			}
		} else if (hasNext) {
			isTransitioning.set(true)
			swipeTranslateY.set(
				withTiming(
					-targetDistance,
					{ duration: 240, easing: Easing.out(Easing.cubic) },
					(finished) => {
						if (finished) {
							scheduleOnRN(triggerSkipNext)
						}
					},
				),
			)
		} else {
			swipeTranslateY.set(
				withSequence(
					withTiming(-36, { duration: 110, easing: Easing.out(Easing.cubic) }),
					withSpring(0, { damping: 16, stiffness: 160 }),
				),
			)
			handleSkipNext()
		}
	}, [
		externalTrackSwitchSignal,
		suspendVisuals,
		hasPrev,
		hasNext,
		isTransitioning,
		viewportHeightSV,
		swipeTranslateY,
		triggerSkipPrevious,
		triggerSkipNext,
		handleSkipPrevious,
		handleSkipNext,
	])

	const triggerBoundaryToast = useCallback((dir: 'prev' | 'next') => {
		void checkSequentialBoundaryAndToast(dir)
	}, [])

	// 仿抖音上下滑切歌手势：滑屏直接呈现下一首/上一首歌曲页面
	const panGesture = useMemo(() => {
		return Gesture.Pan()
			.enabled(
				enableSwipeToSwitchTrack &&
					!isDraggingSlider &&
					!suspendVisuals &&
					!(isVideoMode && isVideoZoomed),
			)
			.maxPointers(1)
			.activeOffsetY([-20, 20])
			.failOffsetX([-25, 25])
			.onUpdate((e) => {
				'worklet'
				if (isTransitioning.value) return
				if (e.translationY < 0) {
					swipeTranslateY.set(hasNext ? e.translationY : e.translationY * 0.25)
				} else {
					swipeTranslateY.set(hasPrev ? e.translationY : e.translationY * 0.25)
				}
			})
			.onEnd((e) => {
				'worklet'
				if (isTransitioning.value) return
				const threshold = 70
				const velocityThreshold = 450
				const targetDistance = Math.max(1, viewportHeightSV.value)
				const wantsNext =
					e.translationY < -threshold ||
					(e.translationY < -20 && e.velocityY < -velocityThreshold)
				const wantsPrev =
					e.translationY > threshold ||
					(e.translationY > 20 && e.velocityY > velocityThreshold)

				if (wantsNext && hasNext) {
					isTransitioning.set(true)
					swipeTranslateY.set(
						withTiming(
							-targetDistance,
							{ duration: 220, easing: Easing.out(Easing.cubic) },
							(finished) => {
								if (finished) {
									scheduleOnRN(triggerSkipNext)
								}
							},
						),
					)
				} else if (wantsPrev && hasPrev) {
					isTransitioning.set(true)
					swipeTranslateY.set(
						withTiming(
							targetDistance,
							{ duration: 220, easing: Easing.out(Easing.cubic) },
							(finished) => {
								if (finished) {
									scheduleOnRN(triggerSkipPrevious)
								}
							},
						),
					)
				} else {
					if (wantsNext && !hasNext) {
						scheduleOnRN(triggerBoundaryToast, 'next')
					} else if (wantsPrev && !hasPrev) {
						scheduleOnRN(triggerBoundaryToast, 'prev')
					}
					swipeTranslateY.set(withSpring(0, { damping: 16, stiffness: 160 }))
				}
			})
			.onFinalize(() => {
				'worklet'
				if (!isTransitioning.value) {
					swipeTranslateY.set(withSpring(0, { damping: 16, stiffness: 160 }))
				}
			})
	}, [
		enableSwipeToSwitchTrack,
		isDraggingSlider,
		suspendVisuals,
		isVideoMode,
		isVideoZoomed,
		hasNext,
		hasPrev,
		viewportHeightSV,
		triggerSkipNext,
		triggerSkipPrevious,
		triggerBoundaryToast,
		swipeTranslateY,
		isTransitioning,
	])

	const handleOpenCommentsCard = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		usePlayerCommentsStore.getState().open()
	}, [])

	// 底部手势：上滑打开评论区，下滑交互式收起播放器
	const bottomControlsGesture = usePlayerDismissGesture({
		enabled:
			canSwipeDismiss && !isDraggingSlider && !(isVideoMode && immersiveMode),
		enableSwipeUpComments: enableSwipeToOpenComments && !isCommentsOpen,
		onOpenComments: handleOpenCommentsCard,
	})

	const coverDismissGesture = usePlayerDismissGesture({
		enabled:
			canSwipeDismiss &&
			!enableSwipeToSwitchTrack &&
			!isVideoMode &&
			!isDraggingSlider,
	})

	// 0 = 刚旋转完（元素还在「旧位置」），1 = 各就各位；每次方向变化重播一遍编排
	const p = useSharedValue(1)
	const prevIsLandscapeRef = useRef(isLandscape)
	useEffect(() => {
		if (prevIsLandscapeRef.current === isLandscape) return
		prevIsLandscapeRef.current = isLandscape
		p.set(0)
		const curve = Easing.bezier(0.2, 0.8, 0.2, 1)
		p.set(withTiming(1, { duration: 520, easing: curve }))
	}, [isLandscape, p])

	const dir = isLandscape ? 1 : -1
	const coverStyle = useAnimatedStyle(() => ({
		opacity: 0.4 + 0.6 * p.value,
		transform: [
			{ translateX: dir * -width * 0.22 * (1 - p.value) },
			{ translateY: dir * height * 0.12 * (1 - p.value) },
			{ rotateZ: `${-6 * (1 - p.value)}deg` },
			{ scale: 1 + 0.12 * (1 - p.value) },
		],
	}))
	const delayed = (d: number) => {
		'worklet'
		return Math.min(1, Math.max(0, (p.value * 520 - d) / (520 - d)))
	}
	const infoStyle = useAnimatedStyle(() => {
		const t = delayed(60)
		return {
			opacity: 0.3 + 0.7 * t,
			transform: [{ translateY: 90 * (1 - t) }],
		}
	})
	const sliderStyle = useAnimatedStyle(() => {
		const t = delayed(110)
		return {
			opacity: 0.3 + 0.7 * t,
			transform: [
				{ translateX: dir * 60 * (1 - t) },
				{ scaleX: 0.85 + 0.15 * t },
			],
		}
	})
	const controlsStyle = useAnimatedStyle(() => {
		const t = delayed(150)
		// 控件从中心向两侧「展开」：先收拢再散开
		return {
			opacity: 0.2 + 0.8 * t,
			transform: [{ scaleX: 0.6 + 0.4 * t }, { scale: 0.9 + 0.1 * t }],
		}
	})

	const shortSidePre = Math.min(width, height)
	const isTabletPortraitPre = shortSidePre >= 600 && !isLandscape
	const isLargeTabletPortraitPre = shortSidePre >= 900 && !isLandscape
	const tabletStageMaxWidthPre = isLargeTabletPortraitPre
		? Math.min(width - 144, 680)
		: Math.min(width - 96, 620)
	const portraitVideoWidthPre = isTabletPortraitPre
		? tabletStageMaxWidthPre
		: Math.min(width - 24, 480)
	const portraitVideoNormalTop = headerTopInset + 10
	const portraitVideoImmersiveTop = Math.max(
		insets.top + 46,
		headerTopInset - 2,
	)
	const estimatedControlsHeight =
		controlsMeasuredHeight ??
		(isLargeTabletPortraitPre
			? Math.max(insets.bottom + 24, 32) + 216
			: Math.max(insets.bottom + 20, 20) +
				162 +
				(enableSwipeToOpenComments ? 13 : 0))
	const maxSafeVideoHeight = Math.max(
		180,
		Math.min(
			height * 0.54,
			height - portraitVideoNormalTop - estimatedControlsHeight - 16,
		),
	)
	const portraitVideoNaturalH = Math.max(
		180,
		Math.min(portraitVideoWidthPre / videoAspectRatio, maxSafeVideoHeight),
	)
	const portraitVideoCoverH = Math.max(
		portraitVideoNaturalH,
		Math.min(portraitVideoWidthPre * 0.76, maxSafeVideoHeight),
	)
	const portraitVideoHeightPre =
		resizeMode === 'cover' ? portraitVideoCoverH : portraitVideoNaturalH
	const availableVideoMetaSpace =
		height -
		portraitVideoNormalTop -
		portraitVideoHeightPre -
		estimatedControlsHeight
	const showVideoTitleBlock = availableVideoMetaSpace >= 76
	const showVideoLyricsPreview =
		availableVideoMetaSpace >= 168 && !videoLyricsDismissed
	const effectiveTopGroupHeight =
		videoTopGroupHeight ??
		Math.max(
			portraitVideoHeightPre,
			height -
				portraitVideoNormalTop -
				estimatedControlsHeight -
				(isTabletPortraitPre ? 76 : 64),
		)
	const rawFreeGap = Math.max(
		0,
		effectiveTopGroupHeight - portraitVideoHeightPre,
	)
	const desiredTitleGap = Math.max(
		18,
		Math.min(rawFreeGap * 0.26, isTabletPortraitPre ? 44 : 34),
	)
	const collapsedVideoOffsetY =
		isVideoMode &&
		!isLandscape &&
		!showVideoLyricsPreview &&
		showVideoTitleBlock
			? Math.max(0, Math.round(rawFreeGap - desiredTitleGap))
			: 0

	useEffect(() => {
		if (!isVideoMode) {
			videoCollapsedOffsetSV.set(0)
			return
		}
		videoCollapsedOffsetSV.set(withSpring(collapsedVideoOffsetY, SPRING_SMOOTH))
	}, [isVideoMode, collapsedVideoOffsetY, videoCollapsedOffsetSV])

	useEffect(() => {
		if (!reportExpansionTarget) return
		if (isVideoMode) {
			cover.set({
				x: 0,
				y: 0,
				size: 0,
				borderRadiusRatio: 0.5,
				followsScrollX: false,
			})
		}
		if (immersiveMode || (isVideoMode && !showVideoTitleBlock)) {
			title.set({
				x: 0,
				y: 0,
				fontSize: 22,
				visible: false,
				followsScrollX: true,
			})
		}
	}, [
		reportExpansionTarget,
		isVideoMode,
		immersiveMode,
		showVideoTitleBlock,
		cover,
		title,
	])

	const videoChromeFadeStyle = useAnimatedStyle(() => {
		if (!isVideoModeSV.value) {
			return {
				opacity: 1,
				transform: [{ translateY: 0 }],
			}
		}
		const prog = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		return {
			opacity: interpolate(prog, [0, 0.55], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(prog, [0, 1], [0, 18], Extrapolation.CLAMP),
				},
			],
		}
	}, [isVideoModeSV, immersiveProgress, immersiveMode])

	const videoCardImmersiveStyle = useAnimatedStyle(() => {
		const prog = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		return {
			transform: [
				{
					translateY:
						interpolate(
							prog,
							[0, 1],
							[
								videoCollapsedOffsetSV.value,
								portraitVideoImmersiveTop - portraitVideoNormalTop,
							],
							Extrapolation.CLAMP,
						) +
						(isPodcastVideoSV.value ? prog * podcastToolbarHeightSV.value : 0),
				},
			],
		}
	}, [
		immersiveProgress,
		immersiveMode,
		portraitVideoImmersiveTop,
		portraitVideoNormalTop,
		isPodcastVideoSV,
		podcastToolbarHeightSV,
		videoCollapsedOffsetSV,
	])

	const videoImmersiveLyricsStyle = useAnimatedStyle(() => {
		const prog = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		return {
			opacity: interpolate(prog, [0.25, 1], [0, 1], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(
						prog,
						[0.25, 1],
						[18, 0],
						Extrapolation.CLAMP,
					),
				},
			],
		}
	}, [immersiveProgress, immersiveMode])

	if (!currentTrack) return null
	const isTabletPortrait = isTabletPortraitPre
	const isLargeTabletPortrait = isLargeTabletPortraitPre
	const tabletStageMaxWidth = tabletStageMaxWidthPre

	// 横屏布局：左侧封面，右侧播放控制区域
	if (isLandscape) {
		const padH = Math.max(insets.left, insets.right, 24)
		const availHeight = height - 56 - 24
		const coverSize = Math.min(width * 0.42, availHeight)
		const videoWidth = Math.max(200, width * 0.42 - padH * 0.5)
		const videoHeight = Math.max(
			140,
			Math.min(videoWidth / videoAspectRatio, availHeight * 0.86),
		)
		return (
			<Show if={playbackContextStore$.ready}>
				<View
					style={[
						styles.landscapeRow,
						{ paddingHorizontal: padH, paddingTop: headerTopInset },
					]}
				>
					<GestureDetector gesture={coverDismissGesture}>
						<GestureDetector gesture={panGesture}>
							<Animated.View style={[styles.landscapeLeft, coverStyle]}>
								{isVideoMode ? (
									<PlayerSyncedVideoCard
										width={videoWidth}
										height={videoHeight}
										active={!suspendVisuals}
										paused={isVideoPaused || suspendVisuals}
										onRequestClose={() =>
											onCloseVideo
												? onCloseVideo()
												: usePlayerVideoStore.getState().closeVideo()
										}
										onRequestFullscreen={() =>
											usePlayerVideoStore.getState().setFullscreen(true)
										}
										onLongPress={onLongPressCover}
									/>
								) : (
									<TrackInfo
										part='cover'
										coverMaxSize={coverSize}
										spectrumVisibleHeight={availHeight}
										onArtistPress={() => void 0}
										onPressCover={() => {
											void Haptics.performHaptics(
												Haptics.AndroidHaptics.Context_Click,
											)
											jumpTo('lyrics')
										}}
										onDoublePressCover={onDoublePressCover}
										onLongPressCover={onLongPressCover}
										coverAnchorRef={coverAnchorRef}
										coverHidden={coverHidden}
										coverRef={imageRef}
										suspendVisuals={suspendVisuals}
										reportExpansionTarget={reportExpansionTarget}
										coverFollowsScrollX={false}
									/>
								)}
							</Animated.View>
						</GestureDetector>
					</GestureDetector>

					<View style={styles.landscapeRight}>
						{isCommentsOpen ? (
							<PlayerCommentsCard
								bvid={bvid}
								isLandscape={true}
							/>
						) : (
							<GestureDetector gesture={bottomControlsGesture}>
								<View style={styles.landscapeRightContent}>
									<Animated.View style={infoStyle}>
										<TrackInfo
											part='info'
											onArtistPress={() =>
												currentTrack.artist?.remoteId
													? router.navigate({
															pathname: '/playlist/remote/uploader/[mid]',
															params: { mid: currentTrack.artist?.remoteId },
														})
													: void 0
											}
											onPressCover={() => void 0}
											coverRef={imageRef}
											reportExpansionTarget={reportExpansionTarget}
											titleFollowsScrollX={true}
											titleVisible={!immersiveMode}
										/>
									</Animated.View>
									<Animated.View style={[styles.landscapeGap, sliderStyle]}>
										<PlayerSlider onDragStateChange={setIsDraggingSlider} />
									</Animated.View>
									<Animated.View style={controlsStyle}>
										<PlayerControls
											onOpenQueue={() => {
												onPresent()
												void usePlayerQueueSheetStore.getState().open()
											}}
										/>
									</Animated.View>
								</View>
							</GestureDetector>
						)}
					</View>
				</View>
			</Show>
		)
	}

	const portraitVideoWidth = portraitVideoWidthPre
	const portraitVideoHeight = portraitVideoHeightPre
	const immersiveLyricsTop = portraitVideoImmersiveTop + portraitVideoHeight + 8

	// 竖屏布局：仿抖音垂直滑屏切歌 + 下滑手势收起播放器
	return (
		<Show if={playbackContextStore$.ready}>
			<Animated.View
				style={[styles.viewportWrapper, subtitlesHint.animatedStyle]}
				onLayout={handleViewportLayout}
			>
				<Animated.View
					style={[
						styles.container,
						!isVideoMode && { paddingTop: headerTopInset },
						!isVideoMode &&
							isLargeTabletPortrait &&
							styles.containerLargeTablet,
						swipeAnimatedStyle,
					]}
				>
					<GestureDetector gesture={coverDismissGesture}>
						<GestureDetector gesture={panGesture}>
							<View
								style={[
									styles.trackInfoWrapper,
									isVideoMode && [
										styles.trackInfoWrapperVideo,
										{ paddingTop: portraitVideoNormalTop },
									],
									!isVideoMode &&
										isLargeTabletPortrait &&
										styles.trackInfoWrapperLargeTablet,
								]}
							>
								{isVideoMode ? (
									<View style={styles.portraitVideoContainer}>
										<View
											onLayout={handleVideoTopGroupLayout}
											style={[
												styles.portraitVideoTopGroup,
												styles.portraitVideoTopGroupExpanded,
											]}
										>
											<Animated.View
												style={[
													styles.portraitVideoCard,
													styles.portraitVideoCardWrap,
													videoCardImmersiveStyle,
												]}
											>
												<PlayerSyncedVideoCard
													width={portraitVideoWidth}
													height={portraitVideoHeight}
													active={!suspendVisuals}
													paused={isVideoPaused || suspendVisuals}
													onRequestClose={() =>
														onCloseVideo
															? onCloseVideo()
															: usePlayerVideoStore.getState().closeVideo()
													}
													onRequestFullscreen={() =>
														usePlayerVideoStore.getState().setFullscreen(true)
													}
													onLongPress={onLongPressCover}
												/>
											</Animated.View>
											{showVideoLyricsPreview && (
												<Animated.View
													exiting={FadeOut.duration(160)}
													pointerEvents={immersiveMode ? 'none' : 'auto'}
													style={[
														styles.portraitVideoAlignedSlot,
														styles.portraitVideoPreviewSlot,
														{
															width: portraitVideoWidth,
															marginBottom: showVideoTitleBlock ? 12 : 8,
														},
														videoChromeFadeStyle,
													]}
												>
													<PlayerVideoLyricsPreview
														isPodcast={isPodcastMode}
														expanded
														onPress={() => jumpTo('lyrics')}
														onClose={handleDismissVideoLyrics}
														style={[
															styles.portraitVideoPreviewCard,
															styles.portraitVideoPreviewCardExpanded,
														]}
													/>
												</Animated.View>
											)}
										</View>
										{showVideoTitleBlock && (
											<Animated.View
												pointerEvents={immersiveMode ? 'none' : 'auto'}
												style={[
													styles.portraitVideoAlignedSlot,
													styles.portraitVideoTitleSlot,
													{ width: portraitVideoWidth },
													videoChromeFadeStyle,
												]}
											>
												<TrackInfo
													part='info'
													onArtistPress={() =>
														currentTrack.artist?.remoteId
															? router.navigate({
																	pathname: '/playlist/remote/uploader/[mid]',
																	params: {
																		mid: currentTrack.artist?.remoteId,
																	},
																})
															: void 0
													}
													onPressCover={() => void 0}
													coverRef={imageRef}
													externalThumbUpBurstSignal={
														externalThumbUpBurstSignal
													}
													reportExpansionTarget={reportExpansionTarget}
													titleFollowsScrollX={true}
													titleVisible={!immersiveMode}
												/>
											</Animated.View>
										)}
									</View>
								) : (
									<TrackInfo
										onArtistPress={() =>
											currentTrack.artist?.remoteId
												? router.navigate({
														pathname: '/playlist/remote/uploader/[mid]',
														params: { mid: currentTrack.artist?.remoteId },
													})
												: void 0
										}
										onPressCover={() => {
											void Haptics.performHaptics(
												Haptics.AndroidHaptics.Context_Click,
											)
											jumpTo('lyrics')
										}}
										onDoublePressCover={onDoublePressCover}
										onLongPressCover={onLongPressCover}
										coverAnchorRef={coverAnchorRef}
										coverHidden={coverHidden}
										coverRef={imageRef}
										coverAnimatedStyle={outgoingCoverFadeStyle}
										externalThumbUpBurstSignal={externalThumbUpBurstSignal}
										suspendVisuals={suspendVisuals}
										reportExpansionTarget={reportExpansionTarget}
										coverFollowsScrollX={true}
										titleFollowsScrollX={true}
										titleVisible={!immersiveMode}
									/>
								)}
							</View>
						</GestureDetector>
					</GestureDetector>

					{isVideoMode && (
						<Animated.View
							pointerEvents={
								immersiveMode ? (isPodcastMode ? 'box-none' : 'auto') : 'none'
							}
							style={[
								styles.portraitVideoImmersiveLyrics,
								{
									top: isPodcastMode
										? portraitVideoImmersiveTop
										: immersiveLyricsTop,
								},
								videoImmersiveLyricsStyle,
							]}
						>
							{isPodcastMode ? (
								<PodcastSubtitles
									active={immersiveMode && !suspendVisuals}
									embedded
									immersiveMode
									immersiveProgress={immersiveProgress}
									collapsibleToolbar={immersiveMode}
									videoSpacerHeight={portraitVideoHeight}
									toolbarHeightSV={podcastToolbarHeightSV}
									toolbarHorizontalPadding={Math.max(
										12,
										Math.round((width - portraitVideoWidth) / 2),
									)}
								/>
							) : (
								<Lyrics
									currentIndex={immersiveMode ? 1 : 0}
									splitMode
									topInset={0}
									bottomInset={0}
									immersiveMode
									immersiveTopInset={0}
									immersiveProgress={immersiveProgress}
								/>
							)}
						</Animated.View>
					)}

					<GestureDetector gesture={bottomControlsGesture}>
						<Animated.View
							pointerEvents={isVideoMode && immersiveMode ? 'none' : 'auto'}
							onLayout={(event) => {
								const h = Math.round(event.nativeEvent.layout.height)
								if (h > 0) {
									setControlsMeasuredHeight((prev) =>
										prev !== null && Math.abs(prev - h) <= 2 ? prev : h,
									)
								}
							}}
							style={[
								{ paddingBottom: Math.max(insets.bottom + 20, 20) },
								styles.controlsContainer,
								isTabletPortrait && {
									width: '100%',
									maxWidth: tabletStageMaxWidth,
									alignSelf: 'center',
								},
								isLargeTabletPortrait && {
									paddingHorizontal: 0,
									paddingBottom: Math.max(insets.bottom + 24, 32),
								},
								videoChromeFadeStyle,
							]}
						>
							{subtitlesHint.visible && (
								<Animated.View
									entering={FadeIn}
									exiting={FadeOut}
									pointerEvents='none'
									style={[
										styles.subtitlesHint,
										{ backgroundColor: colors.inverseSurface },
									]}
									testID='player-subtitles-hint'
								>
									<Text
										variant='labelLarge'
										style={{ color: colors.inverseOnSurface }}
									>
										左滑或点击封面查看字幕
									</Text>
								</Animated.View>
							)}
							<PlayerSlider
								fullWidth={isLargeTabletPortrait}
								onDragStateChange={setIsDraggingSlider}
							/>
							<PlayerControls
								onOpenQueue={() => {
									onPresent()
									void usePlayerQueueSheetStore.getState().open()
								}}
							/>
							{isLargeTabletPortrait && (
								<View style={styles.volumeSliderLargeTablet}>
									<AppVolumeSlider />
								</View>
							)}
							{enableSwipeToOpenComments && (
								<View style={styles.bottomPillArea}>
									<View style={styles.bottomPill} />
								</View>
							)}
						</Animated.View>
					</GestureDetector>
				</Animated.View>

				{/* 仿抖音垂直切歌预览：向上滑动时下一首以相同视口高度无缝滑入 */}
				{hasNext && (
					<Animated.View
						style={[
							styles.previewContainer,
							{ top: viewportHeight, height: viewportHeight },
							swipeAnimatedStyle,
						]}
						pointerEvents='none'
					>
						<PlayerTrackPreview
							track={displayNextTrack}
							width={width}
							insets={insets}
							coverAnimatedStyle={incomingCoverFadeStyle}
						/>
					</Animated.View>
				)}

				{/* 仿抖音垂直切歌预览：向下滑动时上一首以相同视口高度无缝滑入 */}
				{hasPrev && (
					<Animated.View
						style={[
							styles.previewContainer,
							{ top: -viewportHeight, height: viewportHeight },
							swipeAnimatedStyle,
						]}
						pointerEvents='none'
					>
						<PlayerTrackPreview
							track={displayPrevTrack}
							width={width}
							insets={insets}
							coverAnimatedStyle={incomingCoverFadeStyle}
						/>
					</Animated.View>
				)}
			</Animated.View>
		</Show>
	)
})

const styles = StyleSheet.create({
	viewportWrapper: {
		flex: 1,
		overflow: 'hidden',
		position: 'relative',
	},
	container: {
		flex: 1,
		justifyContent: 'space-between',
	},
	containerLargeTablet: {
		justifyContent: 'center',
		paddingTop: 8,
	},
	trackInfoWrapper: {
		flex: 1,
		justifyContent: 'center',
	},
	trackInfoWrapperVideo: {
		justifyContent: 'flex-start',
	},
	trackInfoWrapperLargeTablet: {
		flex: 0,
		marginBottom: 28,
	},
	portraitVideoContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'space-between',
		width: '100%',
	},
	portraitVideoTopGroup: {
		alignItems: 'center',
		width: '100%',
	},
	portraitVideoTopGroupExpanded: {
		flex: 1,
		minHeight: 0,
	},
	portraitVideoCard: {
		alignSelf: 'center',
	},
	portraitVideoCardWrap: {
		zIndex: 8,
	},
	portraitVideoAlignedSlot: {
		alignSelf: 'center',
	},
	portraitVideoPreviewSlot: {
		flex: 1,
		minHeight: 0,
		marginTop: 12,
	},
	portraitVideoPreviewCard: {
		marginHorizontal: 0,
		marginTop: 0,
	},
	portraitVideoPreviewCardExpanded: {
		flex: 1,
	},
	portraitVideoTitleSlot: {
		marginBottom: 8,
	},
	portraitVideoImmersiveLyrics: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		zIndex: 4,
	},
	previewContainer: {
		position: 'absolute',
		left: 0,
		right: 0,
	},
	controlsContainer: {
		paddingHorizontal: 24,
	},
	volumeSliderLargeTablet: {
		marginTop: 24,
		marginBottom: 4,
		height: 30,
		justifyContent: 'center',
	},
	// 悬浮在控件区上方，出现和消失都不挤动布局。
	subtitlesHint: {
		position: 'absolute',
		bottom: '100%',
		alignSelf: 'center',
		paddingHorizontal: 16,
		paddingVertical: 8,
		borderRadius: 999,
	},
	landscapeRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 24,
	},
	landscapeLeft: {
		flex: 0.42,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'visible',
		zIndex: 2,
	},
	landscapeRight: {
		flex: 0.58,
		justifyContent: 'center',
	},
	landscapeRightContent: {
		flex: 1,
		justifyContent: 'center',
	},
	landscapeGap: {
		marginTop: 16,
		marginBottom: 20,
	},
	bottomPillArea: {
		alignItems: 'center',
		paddingTop: 8,
		paddingBottom: 2,
	},
	bottomPill: {
		width: 36,
		height: 3,
		borderRadius: 1.5,
		backgroundColor: 'rgba(150, 150, 150, 0.35)',
	},
})

PlayerMainTab.displayName = 'PlayerMainTab'
export default PlayerMainTab
