import { RepeatMode, type Track as OrpheusTrack } from '@bbplayer/orpheus'
import { Computed, Show } from '@legendapp/state/react'
import { Image, type ImageRef } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import {
	type ComponentProps,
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
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import PagerView from 'react-native-pager-view'
import { Text } from 'react-native-paper'
import Animated, {
	createAnimatedComponent,
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSequence,
	withSpring,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { PlayerCommentsCard } from '@/features/player/components/comments/PlayerCommentsCard'
import { AppVolumeSlider } from '@/features/player/components/controls/AppVolumeSlider'
import { PlayerControls } from '@/features/player/components/controls/PlayerControls'
import Lyrics from '@/features/player/components/lyrics/PlayerLyrics'
import { PodcastSubtitles } from '@/features/player/components/lyrics/PodcastSubtitles'
import { PlayerSyncedVideoCard } from '@/features/player/components/visuals/PlayerSyncedVideoCard'
import { usePlayerVideoContext } from '@/features/player/components/visuals/PlayerVideoContext'
import type { TrackSwitchRequest } from '@/features/player/hooks/usePlayerKeyboardShortcuts'
import {
	usePlayerDismissGesture,
	usePlayerExpansion,
} from '@/features/player/PlayerExpansion'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { usePlaybackOptions } from '@/hooks/player/usePlaybackOptions'
import {
	playbackContextStore$,
	playerSliderDragging$,
} from '@/hooks/stores/playbackContextStore'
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
import {
	SQUIRCLE_CORNER_SMOOTHING,
	SQUIRCLE_RADIUS_RATIO,
} from '@/theme/dimensions'
import { getGradientColors } from '@/utils/color'
import * as Haptics from '@/utils/haptics'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'

import { getPlayerHeaderMoreButtonMetrics } from './PlayerHeader'
import { PlayerSlider } from './PlayerSlider'
import { TrackInfo } from './PlayerTrackInfo'

const AnimatedPagerView = createAnimatedComponent(PagerView)

let lastLandscapeSkipTimestamp = 0

function tryAcquireLandscapeSkipLock(cooldownMs = 450): boolean {
	const now = Date.now()
	if (now - lastLandscapeSkipTimestamp < cooldownMs) return false
	lastLandscapeSkipTimestamp = now
	return true
}

function LandscapeCoverPreview({
	track,
	coverSize,
	isPodcast,
}: {
	track: OrpheusTrack | null
	coverSize: number
	isPodcast: boolean
}) {
	const isDark = useColorScheme() === 'dark'
	if (!track) return null

	const coverRadius = isPodcast
		? coverSize * SQUIRCLE_RADIUS_RATIO
		: coverSize / 2
	const rawCover = track.artwork ?? ''
	const coverUri = resolveBilibiliImageUrl(
		resolveTrackCover(track.id, rawCover) ?? rawCover,
	)
	const { color1, color2 } = getGradientColors(track.title ?? '', isDark)
	const firstChar =
		track.title && track.title.length > 0
			? track.title.charAt(0).toUpperCase()
			: undefined

	return (
		<View style={styles.coverPreviewSlot}>
			<SquircleView
				style={{
					width: coverSize,
					height: coverSize,
					borderRadius: coverRadius,
					overflow: 'hidden',
				}}
				cornerSmoothing={SQUIRCLE_CORNER_SMOOTHING}
			>
				{coverUri ? (
					<Image
						key={`${track.id}::${coverUri}`}
						recyclingKey={`${track.id}::${coverUri}`}
						source={{ uri: coverUri }}
						style={{
							width: coverSize,
							height: coverSize,
							borderRadius: coverRadius,
						}}
						contentFit='cover'
						cachePolicy='memory-disk'
						transition={0}
					/>
				) : (
					<LinearGradient
						colors={[color1, color2]}
						style={[styles.fallbackCover, { borderRadius: coverRadius }]}
						start={{ x: 0, y: 0 }}
						end={{ x: 1, y: 1 }}
					>
						<Text
							style={[
								styles.coverPlaceholderText,
								{ fontSize: coverSize * 0.45 },
							]}
						>
							{firstChar}
						</Text>
					</LinearGradient>
				)}
			</SquircleView>
		</View>
	)
}

export function LandscapePlayer({
	pagerRef,
	index,
	setIndex,
	jumpTo,
	imageRef,
	onPageScroll,
	externalOpenOffsetSignal,
	externalTrackSwitchSignal,
	externalThumbUpBurstSignal,
	onLongPressCover,
	onDoublePressCover,
	isVideoMode = false,
	isVideoPaused = false,
	onCloseVideo,
	coverAnchorRef,
	coverHidden = false,
	immersiveMode = false,
	immersiveProgress,
	headerTopInset = 0,
	suppressEntranceAnimation = false,
	suspendVisuals = false,
	canSwipeDismiss = true,
	reportExpansionTarget = true,
}: {
	pagerRef: RefObject<PagerView | null>
	index: number
	setIndex: (i: number) => void
	jumpTo: (key: string) => void
	imageRef: ImageRef | null
	onPageScroll: ComponentProps<typeof AnimatedPagerView>['onPageScroll']
	externalOpenOffsetSignal?: number
	externalTrackSwitchSignal?: TrackSwitchRequest | null
	externalThumbUpBurstSignal?: number
	onLongPressCover?: () => void
	onDoublePressCover?: () => void
	isVideoMode?: boolean
	isVideoPaused?: boolean
	onCloseVideo?: () => void
	coverAnchorRef?: RefObject<View | null>
	coverHidden?: boolean
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
	headerTopInset?: number
	suppressEntranceAnimation?: boolean
	suspendVisuals?: boolean
	canSwipeDismiss?: boolean
	reportExpansionTarget?: boolean
}) {
	const { cover, title } = usePlayerExpansion()
	const videoCtx = usePlayerVideoContext()
	const videoAspectRatio = videoCtx?.aspectRatio ?? 16 / 9
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const currentTrack = useCurrentTrack()
	const activeTrackKey = currentTrack?.uniqueKey
	const { width, height } = useWindowDimensions()
	const [isScrubbing, setIsScrubbing] = useState(false)
	const isVideoZoomed = usePlayerVideoStore((state) => state.isVideoZoomed)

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
		if (immersiveMode) {
			title.set({
				x: 0,
				y: 0,
				fontSize: 22,
				visible: false,
				followsScrollX: true,
			})
		}
	}, [reportExpansionTarget, isVideoMode, immersiveMode, cover, title])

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

	const estimatedViewportH = Math.max(1, height)
	const [leftViewportHeight, setLeftViewportHeight] =
		useState(estimatedViewportH)
	const viewportHeightSV = useSharedValue(estimatedViewportH)

	const handleLeftLayout = useCallback(
		(e: LayoutChangeEvent) => {
			const h = e.nativeEvent.layout.height
			if (h > 0) {
				viewportHeightSV.set(h)
				setLeftViewportHeight((prev) => (Math.abs(prev - h) > 0.5 ? h : prev))
			}
		},
		[viewportHeightSV],
	)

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

	const handleSkipNext = useCallback(() => {
		if (!tryAcquireLandscapeSkipLock()) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		void skipTrackWithBoundaryCheck('next')
		void analyticsService.logPlayerAction('skip_next')
	}, [])

	const handleSkipPrevious = useCallback(() => {
		if (!tryAcquireLandscapeSkipLock()) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		void skipTrackWithBoundaryCheck('prev')
		void analyticsService.logPlayerAction('skip_prev')
	}, [])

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

	const displayNextTrack = frozenNextTrack ?? nextTrack
	const displayPrevTrack = frozenPrevTrack ?? prevTrack
	const hasNext = Boolean(displayNextTrack)
	const hasPrev = Boolean(displayPrevTrack)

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

	const swipeTrackGesture = useMemo(() => {
		return Gesture.Pan()
			.enabled(
				enableSwipeToSwitchTrack &&
					!isScrubbing &&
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
				const threshold = 60
				const velocityThreshold = 420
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
		isScrubbing,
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

	const bottomControlsGesture = usePlayerDismissGesture({
		enabled: canSwipeDismiss && !isScrubbing,
		enableSwipeUpComments: enableSwipeToOpenComments && !isCommentsOpen,
		onOpenComments: handleOpenCommentsCard,
	})

	// 进入横屏平滑动画
	const p = useSharedValue(suppressEntranceAnimation ? 1 : 0)
	const entranceHandledRef = useRef(suppressEntranceAnimation)
	useEffect(() => {
		if (entranceHandledRef.current || suppressEntranceAnimation) {
			entranceHandledRef.current = true
			p.set(1)
			return
		}
		entranceHandledRef.current = true
		p.set(0)
		p.set(
			withTiming(1, {
				duration: 480,
				easing: Easing.bezier(0.2, 0.8, 0.2, 1),
			}),
		)
	}, [p, suppressEntranceAnimation])

	const isVideoImmersive = isVideoMode && immersiveMode
	const wasVideoImmersiveRef = useRef(isVideoImmersive)
	const indexRef = useRef(index)
	useEffect(() => {
		indexRef.current = index
	}, [index])
	useEffect(() => {
		const was = wasVideoImmersiveRef.current
		wasVideoImmersiveRef.current = isVideoImmersive
		if (isVideoImmersive && !was && indexRef.current !== 1) {
			jumpTo('lyrics')
		}
	}, [isVideoImmersive, jumpTo])

	const bottomPad = Math.max(insets.bottom, 8)
	const normalCenterOffsetY = (headerTopInset - bottomPad) / 2

	const coverStyle = useAnimatedStyle(() => {
		const prog = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		const immersiveOffsetY = interpolate(
			prog,
			[0, 1],
			[normalCenterOffsetY, 0],
			Extrapolation.CLAMP,
		)
		return {
			transform: [
				{ translateY: swipeTranslateY.value + immersiveOffsetY },
				{ scale: 0.94 + 0.06 * p.value },
			],
			opacity: 0.5 + 0.5 * p.value,
		}
	}, [normalCenterOffsetY, immersiveMode, immersiveProgress])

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

	const incomingCoverSlideStyle = useAnimatedStyle(() => {
		const vh = Math.max(1, viewportHeightSV.value)
		return {
			transform: [{ translateY: swipeTranslateY.value }],
			opacity: interpolate(
				Math.abs(swipeTranslateY.value),
				[0, vh],
				[0, 0.55],
				Extrapolation.CLAMP,
			),
		}
	})

	const rightStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: 50 * (1 - p.value) }],
		opacity: 0.6 + 0.4 * p.value,
	}))

	if (!currentTrack) return null
	const shortSide = Math.min(width, height)
	const isTabletScreen = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const padL = Math.max(
		insets.left,
		isLargeTablet ? 72 : isTabletScreen ? 44 : 24,
	)
	const padR = Math.max(
		insets.right,
		isLargeTablet ? 72 : isTabletScreen ? 44 : 24,
	)
	const colGap = isLargeTablet ? 64 : isTabletScreen ? 40 : 20
	const leftFlex = isLargeTablet ? 0.48 : 0.44
	const rightFlex = isLargeTablet ? 0.52 : 0.56

	const availHeight = height - insets.top - 56 - Math.max(insets.bottom, 16)
	const availWidth = (width - padL - padR - colGap) * leftFlex
	const maxCoverCap = isLargeTablet ? 500 : isTabletScreen ? 430 : 340
	const landscapeSpectrumMaxBarHeight =
		!isTabletScreen && height < 500 ? 28 : undefined
	const effectiveSpectrumPad = (landscapeSpectrumMaxBarHeight ?? 36) + 14
	const fullScreenSpectrumCoverCap = Math.max(
		150,
		height - 10 - effectiveSpectrumPad * 2,
	)
	const coverSize = Math.floor(
		Math.min(
			availWidth * (isLargeTablet ? 0.9 : 1),
			availHeight * (isLargeTablet ? 0.72 : 0.92),
			maxCoverCap,
			fullScreenSpectrumCoverCap,
		),
	)
	const headerMoreMetrics = getPlayerHeaderMoreButtonMetrics(
		width,
		height,
		insets.right,
	)
	const iPadFabRightOffset = Math.max(
		4,
		headerMoreMetrics.centerFromScreenRight - 23,
	)
	const isPodcast = playbackContextStore$.context.mode.peek() === 'podcast'

	return (
		<Show if={playbackContextStore$.ready}>
			<View
				style={[
					styles.row,
					{
						paddingLeft: padL,
						paddingRight: isTabletScreen ? 0 : padR,
						gap: colGap,
					},
				]}
			>
				{/* 左侧封面居中常驻展示，支持上下滑切歌 */}
				<GestureDetector gesture={swipeTrackGesture}>
					<View
						style={[
							styles.left,
							isTabletScreen
								? { flex: 0, width: availWidth }
								: { flex: leftFlex },
							{ overflow: isSwitchingTrack ? 'hidden' : 'visible' },
						]}
						onLayout={handleLeftLayout}
					>
						<Animated.View style={[styles.leftInner, coverStyle]}>
							{isVideoMode ? (
								<PlayerSyncedVideoCard
									width={Math.max(180, availWidth)}
									height={Math.max(
										130,
										Math.min(
											Math.max(180, availWidth) / videoAspectRatio,
											availHeight * 0.86,
										),
									)}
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
									compact={!isTabletScreen}
								/>
							) : (
								<TrackInfo
									part='cover'
									coverMaxSize={coverSize}
									spectrumVisibleHeight={
										immersiveMode ? undefined : availHeight
									}
									spectrumMaxBarHeight={landscapeSpectrumMaxBarHeight}
									onArtistPress={() => void 0}
									onPressCover={() => {
										void Haptics.performHaptics(
											Haptics.AndroidHaptics.Context_Click,
										)
										jumpTo(index === 1 ? 'main' : 'lyrics')
									}}
									onDoublePressCover={onDoublePressCover}
									onLongPressCover={onLongPressCover}
									coverAnchorRef={coverAnchorRef}
									coverHidden={coverHidden}
									coverRef={imageRef}
									coverAnimatedStyle={outgoingCoverFadeStyle}
									suspendVisuals={suspendVisuals}
									reportExpansionTarget={reportExpansionTarget}
									coverFollowsScrollX={false}
									coverTargetOffsetY={immersiveMode ? 0 : normalCenterOffsetY}
								/>
							)}
						</Animated.View>

						{hasNext && (
							<Animated.View
								pointerEvents='none'
								style={[
									styles.coverPreviewOverlay,
									{ top: leftViewportHeight, height: leftViewportHeight },
									incomingCoverSlideStyle,
								]}
							>
								<LandscapeCoverPreview
									track={displayNextTrack}
									coverSize={coverSize}
									isPodcast={isPodcast}
								/>
							</Animated.View>
						)}

						{hasPrev && (
							<Animated.View
								pointerEvents='none'
								style={[
									styles.coverPreviewOverlay,
									{ top: -leftViewportHeight, height: leftViewportHeight },
									incomingCoverSlideStyle,
								]}
							>
								<LandscapeCoverPreview
									track={displayPrevTrack}
									coverSize={coverSize}
									isPodcast={isPodcast}
								/>
							</Animated.View>
						)}
					</View>
				</GestureDetector>

				{/* 右侧区域：展示 主控制页 / 纯歌词页 / 评论区卡片 */}
				<Animated.View
					style={[
						styles.right,
						{ flex: isTabletScreen ? 1 : rightFlex },
						rightStyle,
					]}
				>
					{isCommentsOpen ? (
						<View
							style={[
								styles.flex,
								{
									paddingTop: headerTopInset,
									paddingBottom: bottomPad,
									paddingRight: isTabletScreen ? padR : 0,
								},
							]}
						>
							<PlayerCommentsCard
								bvid={bvid}
								isLandscape={true}
							/>
						</View>
					) : (
						<Computed>
							<AnimatedPagerView
								key={
									playbackContextStore$.context.mode.get() === 'podcast'
										? 'podcast'
										: 'music'
								}
								ref={pagerRef}
								style={styles.flex}
								initialPage={index}
								scrollEnabled={!isScrubbing && !playerSliderDragging$.get()}
								onPageScroll={onPageScroll}
								onPageSelected={(e) => setIndex(e.nativeEvent.position)}
							>
								{[
									<View
										key='main'
										style={[
											styles.page,
											{
												paddingTop: headerTopInset,
												paddingBottom: bottomPad,
											},
											isTabletScreen && { paddingRight: padR + 8 },
										]}
									>
										<View
											style={[
												styles.rightMainBox,
												isLargeTablet
													? styles.rightMainBoxLargeTablet
													: isTabletScreen && styles.rightMainBoxTablet,
											]}
										>
											<GestureDetector gesture={swipeTrackGesture}>
												<View>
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
												</View>
											</GestureDetector>

											<GestureDetector gesture={bottomControlsGesture}>
												<View>
													<View
														style={[
															styles.gap,
															isLargeTablet && styles.gapLargeTablet,
															height < 500 && styles.gapCompact,
														]}
													>
														<PlayerSlider
															fullWidth={isTabletScreen}
															onDragStateChange={setIsScrubbing}
														/>
													</View>
													<PlayerControls
														compact={height < 500}
														onOpenQueue={() => {
															void usePlayerQueueSheetStore.getState().open()
														}}
													/>
													{isTabletScreen && height >= 500 && (
														<View
															style={
																isLargeTablet
																	? styles.volumeWrapLarge
																	: styles.volumeWrapTablet
															}
														>
															<AppVolumeSlider />
														</View>
													)}
													{enableSwipeToOpenComments && (
														<View style={styles.bottomPillArea}>
															<View style={styles.bottomPill} />
														</View>
													)}
												</View>
											</GestureDetector>
										</View>
									</View>,
									<View
										key='lyrics'
										style={styles.flex}
									>
										{playbackContextStore$.context.mode.get() === 'podcast' ? (
											<View
												style={[
													styles.flex,
													{
														paddingRight: isTabletScreen ? padR : 0,
														paddingBottom: immersiveMode ? 0 : bottomPad,
													},
												]}
											>
												<PodcastSubtitles
													active={index === 1}
													embedded
													topInset={headerTopInset}
													immersiveTopInset={Math.max(insets.top, 8)}
													immersiveMode={immersiveMode}
													immersiveProgress={immersiveProgress}
												/>
											</View>
										) : (
											<Lyrics
												currentIndex={index}
												onPressBackground={() => jumpTo('main')}
												externalOpenOffsetSignal={externalOpenOffsetSignal}
												contentPaddingRight={isTabletScreen ? padR : 0}
												topInset={headerTopInset}
												immersiveTopInset={0}
												bottomInset={bottomPad}
												sourcePickerRightOffset={
													isTabletScreen ? iPadFabRightOffset : undefined
												}
												sourcePickerTopOffset={headerTopInset + 6}
												sourcePickerBottomOffset={
													bottomPad + (isTabletScreen ? 12 : 6)
												}
												immersiveMode={immersiveMode}
												immersiveProgress={immersiveProgress}
											/>
										)}
									</View>,
								]}
							</AnimatedPagerView>
						</Computed>
					)}
				</Animated.View>
			</View>
		</Show>
	)
}

const styles = StyleSheet.create({
	flex: { flex: 1 },
	row: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
	},
	left: {
		flex: 0.44,
		alignItems: 'center',
		justifyContent: 'center',
		alignSelf: 'stretch',
		overflow: 'visible',
		position: 'relative',
		zIndex: 2,
	},
	leftInner: {
		flex: 1,
		width: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'visible',
	},
	coverPreviewOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
	coverPreviewSlot: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	fallbackCover: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	coverPlaceholderText: {
		fontWeight: 'bold',
		color: 'rgba(255, 255, 255, 0.7)',
	},
	right: {
		flex: 0.56,
		alignSelf: 'stretch',
	},
	page: {
		flex: 1,
		justifyContent: 'center',
		paddingHorizontal: 8,
	},
	rightMainBox: {
		width: '100%',
	},
	rightMainBoxTablet: {
		maxWidth: 520,
		alignSelf: 'center',
	},
	rightMainBoxLargeTablet: {
		maxWidth: 560,
		alignSelf: 'center',
	},
	gap: {
		marginTop: 14,
		marginBottom: 16,
	},
	gapLargeTablet: {
		marginTop: 26,
		marginBottom: 22,
	},
	gapCompact: {
		marginTop: 4,
		marginBottom: 6,
	},
	volumeWrapTablet: {
		marginTop: 18,
	},
	volumeWrapLarge: {
		marginTop: 26,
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
