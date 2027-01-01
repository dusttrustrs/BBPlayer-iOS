import { RepeatMode, useSpectrumVisualizerEnabled } from '@bbplayer/orpheus'
import { Computed, Show, useValue } from '@legendapp/state/react'
import type { ImageRef } from 'expo-image'
import { useRouter } from 'expo-router'
import {
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import { GestureDetector } from 'react-native-gesture-handler'
import { Icon, Text, TouchableRipple, useTheme } from 'react-native-paper'
import Animated, {
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { AppVolumeSlider } from '@/features/player/components/controls/AppVolumeSlider'
import { MainPlaybackControls } from '@/features/player/components/controls/PlayerControlContent'
import Lyrics from '@/features/player/components/lyrics/PlayerLyrics'
import { PodcastSubtitles } from '@/features/player/components/lyrics/PodcastSubtitles'
import ChristmasLikeBurst from '@/features/player/components/visuals/ChristmasLikeBurst'
import {
	getPlayerFestivalPalette,
	usePlayerFestivalTheme,
} from '@/features/player/components/visuals/playerChristmasTheme'
import { PlayerSyncedVideoCard } from '@/features/player/components/visuals/PlayerSyncedVideoCard'
import { usePlayerVideoContext } from '@/features/player/components/visuals/PlayerVideoContext'
import SkinThumbUpBurst from '@/features/player/components/visuals/SkinThumbUpBurst'
import type { TrackSwitchRequest } from '@/features/player/hooks/usePlayerKeyboardShortcuts'
import {
	usePlayerDismissGesture,
	usePlayerExpansion,
} from '@/features/player/PlayerExpansion'
import { useThumbUpVideo } from '@/hooks/mutations/bilibili/video'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import {
	setPlayerRepeatMode,
	setPlayerShuffleMode,
	usePlaybackOptions,
} from '@/hooks/player/usePlaybackOptions'
import { useGetVideoIsThumbUp } from '@/hooks/queries/bilibili/video'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { skipTrackWithBoundaryCheck } from '@/lib/player/skipTrack'
import { analyticsService } from '@/lib/services/analyticsService'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

import { getPlayerHeaderMoreButtonMetrics } from './PlayerHeader'
import { PlayerSlider } from './PlayerSlider'
import { TrackInfo } from './PlayerTrackInfo'

export function SplitLyricsPlayer({
	imageRef,
	isFocused,
	isActive = true,
	externalTrackSwitchSignal,
	externalThumbUpBurstSignal,
	externalOpenOffsetSignal,
	onLongPressCover,
	onDoublePressCover,
	isVideoMode = false,
	isVideoPaused = false,
	onCloseVideo,
	coverAnchorRef,
	coverHidden = false,
	suppressEntranceAnimation = false,
	headerTopInset = 0,
	immersiveMode = false,
	immersiveProgress,
	suspendVisuals = false,
	canSwipeDismiss = true,
	reportExpansionTarget = true,
}: {
	imageRef: ImageRef | null
	isFocused: boolean
	isActive?: boolean
	externalTrackSwitchSignal?: TrackSwitchRequest | null
	externalThumbUpBurstSignal?: number
	externalOpenOffsetSignal?: number
	onLongPressCover?: () => void
	onDoublePressCover?: () => void
	isVideoMode?: boolean
	isVideoPaused?: boolean
	onCloseVideo?: () => void
	coverAnchorRef?: RefObject<View | null>
	coverHidden?: boolean
	suppressEntranceAnimation?: boolean
	headerTopInset?: number
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
	suspendVisuals?: boolean
	canSwipeDismiss?: boolean
	reportExpansionTarget?: boolean
}) {
	const videoCtx = usePlayerVideoContext()
	const videoAspectRatio = videoCtx?.aspectRatio ?? 16 / 9
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { colors } = useTheme()
	const isDark = useColorScheme() === 'dark'
	const { width, height } = useWindowDimensions()
	const isIPad = Math.min(width, height) >= 600
	const isPortrait = height >= width
	const isIPadPortrait = isIPad && isPortrait
	const isLargeIPadPortrait = isIPadPortrait && Math.min(width, height) >= 900
	const isPhoneLandscape = !isIPad && width > height
	const padBottomTablet = Math.max(insets.bottom, 12)
	const padBottomPhoneLandscape = Math.max(insets.bottom, 6)

	const [portraitHeaderMeasured, setPortraitHeaderMeasured] = useState<
		number | null
	>(null)
	const [portraitHeaderRowMeasured, setPortraitHeaderRowMeasured] = useState<
		number | null
	>(null)
	const [portraitBottomMeasured, setPortraitBottomMeasured] = useState<
		number | null
	>(null)
	const portraitHeaderRowHeight =
		portraitHeaderRowMeasured ?? (isIPadPortrait ? 104 : 84)
	const portraitHeaderHeight =
		portraitHeaderMeasured ?? (isIPadPortrait ? 104 : 84)
	const portraitBottomHeight =
		portraitBottomMeasured ?? (isIPadPortrait ? 236 : 206)

	const currentTrack = useCurrentTrack()
	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()
	const playerFestivalTheme = usePlayerFestivalTheme()
	const festivalPalette = getPlayerFestivalPalette(playerFestivalTheme)
	const isPodcast = useValue(playbackContextStore$.context.mode) === 'podcast'
	const podcastToolbarHeightSV = useSharedValue(0)
	const isPodcastVideoSV = useSharedValue(isVideoMode && isPodcast)
	useEffect(() => {
		isPodcastVideoSV.set(isVideoMode && isPodcast)
	}, [isVideoMode, isPodcast, isPodcastVideoSV])
	useEffect(() => {
		if (!isVideoMode || !isPodcast) {
			podcastToolbarHeightSV.set(0)
		}
	}, [isVideoMode, isPodcast, podcastToolbarHeightSV])
	const { shuffle: shuffleMode, repeat: repeatMode } = usePlaybackOptions()
	const setSettings = useAppStore((state) => state.setSettings)
	const activeSkin = useActiveSkin()
	const {
		contentRef,
		transitionMode,
		cover,
		title,
		miniTitlePosition,
		titleTravel,
		titleHandoff,
	} = usePlayerExpansion()
	const splitTitleRef = useRef<View>(null)

	const [isTitleExpanded, setIsTitleExpanded] = useState(false)
	const [thumbUpBurstSignal, setThumbUpBurstSignal] = useState(0)
	const effectiveThumbUpBurstSignal =
		thumbUpBurstSignal + (externalThumbUpBurstSignal ?? 0)

	const isBilibiliVideo = currentTrack?.source === 'bilibili'
	const bvid = isBilibiliVideo ? currentTrack.bilibiliMetadata.bvid : undefined

	const { data: isThumbUp, isPending: isThumbUpPending } = useGetVideoIsThumbUp(
		isActive ? bvid : undefined,
	)
	const { mutate: doThumbUpAction } = useThumbUpVideo()

	const coverSwipeY = useSharedValue(0)
	const coverSwipeOpacity = useSharedValue(1)
	const pendingSwitchDirectionRef = useRef<'prev' | 'next' | null>(null)
	const lastHandledSwitchSeqRef = useRef(externalTrackSwitchSignal?.seq ?? 0)
	const settledTrackKeyRef = useRef(currentTrack?.uniqueKey)

	useLayoutEffect(() => {
		if (settledTrackKeyRef.current === currentTrack?.uniqueKey) return
		settledTrackKeyRef.current = currentTrack?.uniqueKey
		const dir = pendingSwitchDirectionRef.current
		pendingSwitchDirectionRef.current = null
		if (!dir) return
		coverSwipeY.set(dir === 'prev' ? -48 : 48)
		coverSwipeOpacity.set(0.35)
		coverSwipeY.set(
			withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) }),
		)
		coverSwipeOpacity.set(
			withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) }),
		)
	}, [currentTrack?.uniqueKey, coverSwipeY, coverSwipeOpacity])

	const performSplitTrackSwitch = useCallback((direction: 'prev' | 'next') => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (direction === 'prev') {
			void skipTrackWithBoundaryCheck('prev')
			void analyticsService.logPlayerAction('skip_prev')
		} else {
			void skipTrackWithBoundaryCheck('next')
			void analyticsService.logPlayerAction('skip_next')
		}
	}, [])

	useEffect(() => {
		if (
			!externalTrackSwitchSignal ||
			externalTrackSwitchSignal.seq <= lastHandledSwitchSeqRef.current
		) {
			return
		}
		lastHandledSwitchSeqRef.current = externalTrackSwitchSignal.seq
		if (suspendVisuals) return
		const direction = externalTrackSwitchSignal.direction
		pendingSwitchDirectionRef.current = direction

		const exitY = direction === 'prev' ? 56 : -56
		coverSwipeOpacity.set(
			withTiming(0.25, { duration: 170, easing: Easing.out(Easing.cubic) }),
		)
		coverSwipeY.set(
			withTiming(
				exitY,
				{ duration: 170, easing: Easing.out(Easing.cubic) },
				(finished) => {
					if (finished) {
						scheduleOnRN(performSplitTrackSwitch, direction)
					}
				},
			),
		)

		const fallbackTimer = setTimeout(() => {
			if (pendingSwitchDirectionRef.current === direction) {
				pendingSwitchDirectionRef.current = null
				coverSwipeY.set(
					withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }),
				)
				coverSwipeOpacity.set(
					withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic) }),
				)
			}
		}, 650)

		return () => clearTimeout(fallbackTimer)
	}, [
		externalTrackSwitchSignal,
		suspendVisuals,
		coverSwipeY,
		coverSwipeOpacity,
		performSplitTrackSwitch,
	])

	const coverSwipeStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: coverSwipeY.value }],
		opacity: coverSwipeOpacity.value,
	}))

	useEffect(() => {
		setIsTitleExpanded(false)
	}, [currentTrack?.uniqueKey])

	const entrance = useSharedValue(suppressEntranceAnimation ? 1 : 0)
	useEffect(() => {
		if (entrance.value >= 1) return
		if (suppressEntranceAnimation) {
			entrance.set(1)
			return
		}
		entrance.set(
			withTiming(1, {
				duration: 360,
				easing: Easing.bezier(0.2, 0.8, 0.2, 1),
			}),
		)
	}, [entrance, suppressEntranceAnimation])

	const phoneLandscapeTopHeightSV = useSharedValue(110)
	const ipadControlsHeightSV = useSharedValue(215)
	const [isDraggingSlider, setIsDraggingSlider] = useState(false)
	const bottomDismissGesture = usePlayerDismissGesture({
		enabled: canSwipeDismiss && !isDraggingSlider && !immersiveMode,
	})

	const leftAnimStyle = useAnimatedStyle(() => ({
		opacity: 0.4 + 0.6 * entrance.value,
		transform: [{ scale: 0.96 + 0.04 * entrance.value }],
	}))

	const rightAnimStyle = useAnimatedStyle(() => ({
		opacity: 0.4 + 0.6 * entrance.value,
		transform: [{ translateX: 28 * (1 - entrance.value) }],
	}))

	const portraitHeaderImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity:
				(0.4 + 0.6 * entrance.value) *
				interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, -24], Extrapolation.CLAMP),
				},
				{ scale: 0.96 + 0.04 * entrance.value },
			],
		}
	})

	const portraitBottomImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity:
				(0.4 + 0.6 * entrance.value) *
				interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, 36], Extrapolation.CLAMP),
				},
				{ scale: 0.96 + 0.04 * entrance.value },
			],
		}
	})

	const controlsImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, 24], Extrapolation.CLAMP),
				},
			],
		}
	})

	const phoneLandscapePadLeft = Math.max(insets.left, 16)
	const phoneLandscapePadRight = Math.max(insets.right, 16)
	const phoneLandscapePadBottom = padBottomPhoneLandscape
	const phoneLandscapeColumnGap = 18
	const phoneLandscapeUsableWidth = Math.max(
		400,
		width -
			phoneLandscapePadLeft -
			phoneLandscapePadRight -
			phoneLandscapeColumnGap,
	)
	const phoneLandscapeLeftColumnWidth = Math.min(
		Math.max(phoneLandscapeUsableWidth * 0.45, 286),
		368,
	)
	const phoneLandscapeAvailHeight = Math.max(
		260,
		height - headerTopInset - phoneLandscapePadBottom - 8,
	)
	const showPhoneLandscapeHalo =
		enableSpectrumVisualizer || playerFestivalTheme !== null
	const phoneLandscapeBaseCoverSize = Math.floor(
		Math.min(Math.max(phoneLandscapeAvailHeight * 0.34, 86), 116),
	)
	const phoneLandscapeCoverSize = showPhoneLandscapeHalo
		? Math.max(74, phoneLandscapeBaseCoverSize - 18)
		: phoneLandscapeBaseCoverSize
	const phoneLandscapeCoverSlotSize = showPhoneLandscapeHalo
		? phoneLandscapeCoverSize + 28
		: phoneLandscapeCoverSize
	const phoneLandscapeVideoHeight = Math.max(
		116,
		Math.min(
			phoneLandscapeLeftColumnWidth / videoAspectRatio,
			phoneLandscapeAvailHeight - (phoneLandscapeAvailHeight < 310 ? 118 : 154),
		),
	)
	const phoneLandscapeImmersiveCoverScale = Math.min(
		1.48,
		Math.max(1.18, (height * 0.41) / Math.max(phoneLandscapeCoverSlotSize, 1)),
	)
	const phoneLandscapeImmersiveCoverTargetY =
		height * 0.43 - insets.bottom * 0.15
	const phoneLandscapeImmersiveMetaTop = Math.max(
		headerTopInset + 12,
		phoneLandscapeImmersiveCoverTargetY +
			(phoneLandscapeCoverSlotSize * phoneLandscapeImmersiveCoverScale) / 2 +
			(showPhoneLandscapeHalo ? 12 : 16),
	)
	const phoneLandscapeVideoTargetCenterY = (height - insets.bottom * 0.25) / 2
	const phoneLandscapeVideoImmersiveMetaTop = Math.max(
		headerTopInset + 12,
		phoneLandscapeVideoTargetCenterY +
			(phoneLandscapeVideoHeight * 1.06) / 2 +
			16,
	)

	const phoneLandscapeCoverImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		const startCenterX = phoneLandscapeCoverSlotSize / 2
		const startCenterY =
			headerTopInset + 4 + phoneLandscapeTopHeightSV.value / 2
		const deltaX = phoneLandscapeLeftColumnWidth / 2 - startCenterX
		const deltaY = phoneLandscapeImmersiveCoverTargetY - startCenterY
		return {
			transform: [
				{
					translateX: interpolate(p, [0, 1], [0, deltaX], Extrapolation.CLAMP),
				},
				{
					translateY: interpolate(p, [0, 1], [0, deltaY], Extrapolation.CLAMP),
				},
				{
					scale: interpolate(
						p,
						[0, 1],
						[1, phoneLandscapeImmersiveCoverScale],
						Extrapolation.CLAMP,
					),
				},
			],
		}
	}, [
		headerTopInset,
		phoneLandscapeCoverSlotSize,
		phoneLandscapeImmersiveCoverScale,
		phoneLandscapeImmersiveCoverTargetY,
		phoneLandscapeLeftColumnWidth,
	])

	const phoneLandscapeSideMetaFadeStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(p, [0, 0.42], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateX: interpolate(p, [0, 0.42], [0, 12], Extrapolation.CLAMP),
				},
			],
		}
	})

	const phoneLandscapeCenteredMetaStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(p, [0.38, 1], [0, 1], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(p, [0.38, 1], [12, 0], Extrapolation.CLAMP),
				},
			],
		}
	})

	const phoneLandscapeVideoImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		const startCenterY = headerTopInset + 4 + phoneLandscapeVideoHeight / 2
		const deltaY = phoneLandscapeVideoTargetCenterY - startCenterY
		return {
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, deltaY], Extrapolation.CLAMP),
				},
				{
					scale: interpolate(p, [0, 1], [1, 1.06], Extrapolation.CLAMP),
				},
			],
		}
	}, [
		headerTopInset,
		phoneLandscapeVideoHeight,
		phoneLandscapeVideoTargetCenterY,
	])

	const ipadCoverImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		const deltaY =
			(ipadControlsHeightSV.value + padBottomTablet - headerTopInset) / 2
		return {
			transform: [
				{
					translateY: interpolate(
						p,
						[0, 1],
						[0, deltaY - 8],
						Extrapolation.CLAMP,
					),
				},
				{ scale: interpolate(p, [0, 1], [1, 1.1], Extrapolation.CLAMP) },
			],
		}
	}, [padBottomTablet, headerTopInset])

	const ipadVideoImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		const deltaY =
			(ipadControlsHeightSV.value + padBottomTablet - headerTopInset) / 2
		return {
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, deltaY], Extrapolation.CLAMP),
				},
				{ scale: interpolate(p, [0, 1], [1, 1.05], Extrapolation.CLAMP) },
			],
		}
	}, [padBottomTablet, headerTopInset])

	const ipadMetaShiftStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		const deltaY =
			(ipadControlsHeightSV.value + padBottomTablet - headerTopInset) / 2
		return {
			transform: [
				{
					translateY: interpolate(
						p,
						[0, 1],
						[0, deltaY + 12],
						Extrapolation.CLAMP,
					),
				},
			],
		}
	}, [padBottomTablet, headerTopInset])

	const ipadInfoRowFadeStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(p, [0, 0.45], [1, 0], Extrapolation.CLAMP),
		}
	})

	const ipadCenteredMetaStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(p, [0.35, 1], [0, 1], Extrapolation.CLAMP),
		}
	})

	const portraitMaxContentW = isLargeIPadPortrait ? 780 : 680
	const portraitPadH = Math.max(
		insets.left,
		insets.right,
		isLargeIPadPortrait ? 56 : isIPadPortrait ? 36 : 20,
	)
	const portraitSideMargin = isIPadPortrait
		? Math.max(0, (width - portraitMaxContentW) / 2)
		: 0
	const portraitContentPadH = portraitSideMargin + portraitPadH
	const portraitContentWidth = Math.max(200, width - portraitContentPadH * 2)
	const portraitVideoHeight = Math.max(
		128,
		Math.min(
			portraitContentWidth / videoAspectRatio,
			isIPadPortrait ? height * 0.3 : height * 0.25,
		),
	)
	const portraitVideoNormalTop = headerTopInset + portraitHeaderRowHeight + 10
	const portraitVideoImmersiveTop = Math.max(
		insets.top + 46,
		headerTopInset - 2,
	)

	const portraitVideoImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		return {
			opacity: 0.4 + 0.6 * entrance.value,
			transform: [
				{
					translateY:
						interpolate(
							p,
							[0, 1],
							[0, portraitVideoImmersiveTop - portraitVideoNormalTop],
							Extrapolation.CLAMP,
						) + (isPodcastVideoSV.value ? podcastToolbarHeightSV.value : 0),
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
	])

	const podcastPortraitImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		const expandedTop = isVideoMode
			? portraitVideoNormalTop
			: headerTopInset + portraitHeaderHeight
		const collapsedTop = isVideoMode
			? portraitVideoImmersiveTop
			: Math.max(insets.top + 44, headerTopInset - 4)
		const collapsedBottom = Math.max(insets.bottom + 8, 16)
		return {
			paddingTop: interpolate(
				p,
				[0, 1],
				[expandedTop, collapsedTop],
				Extrapolation.CLAMP,
			),
			paddingBottom: interpolate(
				p,
				[0, 1],
				[portraitBottomHeight, collapsedBottom],
				Extrapolation.CLAMP,
			),
		}
	}, [
		immersiveProgress,
		immersiveMode,
		isVideoMode,
		portraitVideoNormalTop,
		portraitVideoImmersiveTop,
		headerTopInset,
		portraitHeaderHeight,
		portraitBottomHeight,
		insets.top,
		insets.bottom,
	])

	const handleThumbUpPress = useCallback(() => {
		if (isThumbUpPending || !isBilibiliVideo || !currentTrack) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (!isThumbUp) {
			setThumbUpBurstSignal((signal) => signal + 1)
		}
		doThumbUpAction({
			bvid: currentTrack.bilibiliMetadata.bvid,
			like: !isThumbUp,
			track: currentTrack,
		})
	}, [
		isThumbUpPending,
		isBilibiliVideo,
		currentTrack,
		isThumbUp,
		doThumbUpAction,
	])

	const handleToggleComments = useCallback(() => {
		if (!isBilibiliVideo || !bvid) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		router.navigate({
			pathname: '/comments/[bvid]',
			params: { bvid },
		})
	}, [isBilibiliVideo, bvid, router])

	const shouldHideCoverTarget = immersiveMode || (isVideoMode && !isPortrait)
	const shouldHideTitleTarget =
		immersiveMode || (isPhoneLandscape && isVideoMode)
	const splitTitleFontSize = isPortrait
		? isLargeIPadPortrait
			? 24
			: isIPadPortrait
				? 21
				: 16
		: isPhoneLandscape
			? 22
			: width < 520
				? 16
				: 22

	const measureSplitTitle = useCallback(() => {
		const content = contentRef.current
		if (!content || !reportExpansionTarget || shouldHideTitleTarget) return
		splitTitleRef.current?.measureLayout(content, (x, y) => {
			title.set({
				x,
				y,
				fontSize: splitTitleFontSize,
				visible: true,
				followsScrollX: false,
			})
		})
	}, [
		contentRef,
		reportExpansionTarget,
		shouldHideTitleTarget,
		splitTitleFontSize,
		title,
	])

	useEffect(() => {
		if (!reportExpansionTarget) return
		if (shouldHideCoverTarget) {
			cover.set({
				x: 0,
				y: 0,
				size: 0,
				borderRadiusRatio: 0.5,
				followsScrollX: false,
			})
		}
		if (shouldHideTitleTarget) {
			title.set({
				x: 0,
				y: 0,
				fontSize: 22,
				visible: false,
				followsScrollX: false,
			})
		}
	}, [
		reportExpansionTarget,
		shouldHideCoverTarget,
		shouldHideTitleTarget,
		cover,
		title,
	])

	useLayoutEffect(() => {
		if (!reportExpansionTarget || shouldHideTitleTarget) return
		measureSplitTitle()
		const raf = requestAnimationFrame(measureSplitTitle)
		return () => cancelAnimationFrame(raf)
	}, [
		reportExpansionTarget,
		shouldHideTitleTarget,
		measureSplitTitle,
		width,
		height,
		isPortrait,
		isPhoneLandscape,
		isActive,
		currentTrack?.uniqueKey,
	])

	const splitTitleReveal = useAnimatedStyle(() => {
		if (
			transitionMode.value === 0 ||
			!reportExpansionTarget ||
			shouldHideTitleTarget
		) {
			return {
				opacity: 1,
				transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }],
			}
		}
		const remaining = 1 - titleTravel.value
		const fontSize = title.value.fontSize > 0 ? title.value.fontSize : 22
		return {
			opacity: titleHandoff.value,
			transformOrigin: 'left top',
			transform: [
				{
					translateX: (miniTitlePosition.value.x - title.value.x) * remaining,
				},
				{
					translateY: (miniTitlePosition.value.y - title.value.y) * remaining,
				},
				{ scale: 1 - (1 - 14 / fontSize) * remaining },
			],
		}
	}, [reportExpansionTarget, shouldHideTitleTarget])

	const handleCyclePlayMode = useCallback(async () => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		try {
			// 循环顺序：顺序播放 -> 随机播放 -> 列表循环 -> 单曲循环 -> 顺序播放
			if (repeatMode === RepeatMode.TRACK) {
				await setPlayerShuffleMode(false)
				await setPlayerRepeatMode(RepeatMode.OFF)
				setSettings({ listPlayOrderMode: 'sequential' })
				toast.showOnce('toast_shown_play_order_sequential', '顺序播放')
			} else if (shuffleMode) {
				await setPlayerShuffleMode(false)
				await setPlayerRepeatMode(RepeatMode.QUEUE)
				setSettings({ listPlayOrderMode: 'loop' })
				toast.showOnce('toast_shown_play_order_loop', '列表循环')
			} else if (repeatMode === RepeatMode.QUEUE) {
				await setPlayerShuffleMode(false)
				await setPlayerRepeatMode(RepeatMode.TRACK)
				toast.showOnce('toast_shown_play_order_repeat_track', '单曲循环')
			} else {
				await setPlayerShuffleMode(true)
				await setPlayerRepeatMode(RepeatMode.QUEUE)
				setSettings({ listPlayOrderMode: 'shuffle' })
				toast.showOnce('toast_shown_play_order_shuffle', '随机播放')
			}
		} catch (error) {
			toastAndLogError('切换播放模式失败', error, 'SplitPlayer.Controls')
		}
	}, [shuffleMode, repeatMode, setSettings])

	const handleOpenQueue = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		void usePlayerQueueSheetStore.getState().open()
		void analyticsService.logPlayerQueueAction('open_queue')
	}, [])

	if (!currentTrack) return null

	const playModeIcon =
		repeatMode === RepeatMode.TRACK
			? 'repeat-once'
			: shuffleMode
				? 'shuffle-variant'
				: repeatMode === RepeatMode.QUEUE
					? 'repeat'
					: 'playlist-play'
	const playModeActive = shuffleMode || repeatMode !== RepeatMode.OFF

	const actionCircleBg = isDark
		? 'rgba(255, 255, 255, 0.11)'
		: 'rgba(0, 0, 0, 0.06)'
	const primaryControlColor = isDark
		? 'rgba(255, 255, 255, 0.96)'
		: colors.onSurface
	const secondaryControlColor = isDark
		? 'rgba(255, 255, 255, 0.72)'
		: colors.onSurfaceVariant

	const headerMoreMetrics = getPlayerHeaderMoreButtonMetrics(
		width,
		height,
		insets.right,
	)
	const iPadFabRightOffset = Math.max(
		4,
		headerMoreMetrics.centerFromScreenRight - 23,
	)

	const renderLyricsOrSubtitles = ({
		lyricsTopInset,
		lyricsBottomInset,
		pickerBottomOffset,
		pickerRightOffset,
		pickerTopOffset,
		lyricsImmersiveTopInset,
		lyricsPaddingLeft = 0,
		lyricsPaddingRight = 0,
		fallbackPaddingTop,
		fallbackPaddingBottom,
		fallbackPaddingHorizontal = 0,
		fallbackPaddingRight,
		animatePodcastPortraitInsets = false,
	}: {
		lyricsTopInset: number
		lyricsBottomInset: number
		pickerBottomOffset?: number
		pickerRightOffset?: number
		pickerTopOffset?: number
		lyricsImmersiveTopInset?: number
		lyricsPaddingLeft?: number
		lyricsPaddingRight?: number
		fallbackPaddingTop: number
		fallbackPaddingBottom: number
		fallbackPaddingHorizontal?: number
		fallbackPaddingRight?: number
		animatePodcastPortraitInsets?: boolean
	}) => (
		<Computed>
			{() =>
				playbackContextStore$.context.mode.get() === 'podcast' ? (
					animatePodcastPortraitInsets ? (
						<Animated.View
							pointerEvents={isVideoMode ? 'box-none' : 'auto'}
							style={[
								{
									flex: 1,
									paddingLeft: fallbackPaddingHorizontal,
									paddingRight:
										fallbackPaddingRight ?? fallbackPaddingHorizontal,
								},
								podcastPortraitImmersiveStyle,
							]}
						>
							<PodcastSubtitles
								active={isActive}
								embedded
								immersiveMode={immersiveMode}
								immersiveProgress={immersiveProgress}
								collapsibleToolbar={isVideoMode}
								videoSpacerHeight={
									isVideoMode ? portraitVideoHeight : undefined
								}
								toolbarHeightSV={
									isVideoMode ? podcastToolbarHeightSV : undefined
								}
								toolbarHorizontalPadding={isVideoMode ? 0 : undefined}
							/>
						</Animated.View>
					) : (
						<View
							style={{
								flex: 1,
								paddingTop: fallbackPaddingTop,
								paddingBottom: fallbackPaddingBottom,
								paddingLeft: fallbackPaddingHorizontal,
								paddingRight: fallbackPaddingRight ?? fallbackPaddingHorizontal,
							}}
						>
							<PodcastSubtitles
								active={isActive}
								embedded
								immersiveMode={immersiveMode}
								immersiveProgress={immersiveProgress}
							/>
						</View>
					)
				) : (
					<Lyrics
						currentIndex={1}
						splitMode
						externalOpenOffsetSignal={externalOpenOffsetSignal}
						topInset={lyricsTopInset}
						bottomInset={lyricsBottomInset}
						sourcePickerBottomOffset={pickerBottomOffset}
						sourcePickerRightOffset={pickerRightOffset}
						sourcePickerTopOffset={pickerTopOffset}
						immersiveTopInset={lyricsImmersiveTopInset}
						contentPaddingLeft={lyricsPaddingLeft}
						contentPaddingRight={lyricsPaddingRight}
						immersiveMode={immersiveMode}
						immersiveProgress={immersiveProgress}
					/>
				)
			}
		</Computed>
	)

	const renderActionButtons = (btnSize: number, iconSize: number) =>
		isBilibiliVideo ? (
			<View style={styles.actionButtonsCol}>
				<View style={styles.thumbUpWrap}>
					<SkinThumbUpBurst
						skin={activeSkin}
						playSignal={effectiveThumbUpBurstSignal}
					/>
					<ChristmasLikeBurst
						enabled={playerFestivalTheme !== null}
						theme={playerFestivalTheme}
						playSignal={effectiveThumbUpBurstSignal}
					/>
					<Pressable
						onPress={handleThumbUpPress}
						style={({ pressed }) => [
							styles.circleActionBtn,
							{
								width: btnSize,
								height: btnSize,
								borderRadius: btnSize / 2,
								backgroundColor: actionCircleBg,
								opacity: pressed ? 0.72 : 1,
							},
						]}
						accessibilityRole='button'
						accessibilityLabel={isThumbUp ? '取消点赞' : '点赞'}
					>
						<Icon
							source={isThumbUp ? 'heart' : 'heart-outline'}
							size={iconSize}
							color={isThumbUp ? colors.error : primaryControlColor}
						/>
					</Pressable>
				</View>
				<Pressable
					onPress={handleToggleComments}
					style={({ pressed }) => [
						styles.circleActionBtn,
						{
							width: btnSize,
							height: btnSize,
							borderRadius: btnSize / 2,
							backgroundColor: actionCircleBg,
							opacity: pressed ? 0.72 : 1,
						},
					]}
					accessibilityRole='button'
					accessibilityLabel='评论'
				>
					<Icon
						source='comment-text-outline'
						size={iconSize - 1}
						color={primaryControlColor}
					/>
				</Pressable>
			</View>
		) : null

	const renderTransportRow = ({
		transportBtnSize,
		sideIconSize,
		mainSkipSize,
		mainPlaySize,
		mainControlsGap,
		compactSize,
	}: {
		transportBtnSize: number
		sideIconSize: number
		mainSkipSize: number
		mainPlaySize: number
		mainControlsGap: number
		compactSize: boolean
	}) => (
		<View style={styles.transportRow}>
			<Pressable
				onPress={() => void handleCyclePlayMode()}
				hitSlop={8}
				style={({ pressed }) => [
					styles.transportBtn,
					{
						width: transportBtnSize,
						height: transportBtnSize,
						borderRadius: transportBtnSize / 2,
						opacity: pressed ? 0.6 : 1,
					},
				]}
				accessibilityRole='button'
				accessibilityLabel='切换播放模式'
				testID='split-player-mode'
			>
				<Icon
					source={playModeIcon}
					size={sideIconSize}
					color={
						playModeActive
							? (festivalPalette?.accentColor ?? colors.primary)
							: secondaryControlColor
					}
				/>
			</Pressable>

			<MainPlaybackControls
				size={compactSize ? 'compact' : 'normal'}
				podcast={isPodcast}
				skipSize={mainSkipSize}
				playSize={mainPlaySize}
				gap={mainControlsGap}
			/>

			<Pressable
				onPress={handleOpenQueue}
				hitSlop={8}
				style={({ pressed }) => [
					styles.transportBtn,
					{
						width: transportBtnSize,
						height: transportBtnSize,
						borderRadius: transportBtnSize / 2,
						opacity: pressed ? 0.6 : 1,
					},
				]}
				accessibilityRole='button'
				accessibilityLabel='播放列表'
				testID='split-player-queue'
			>
				<Icon
					source='playlist-music'
					size={sideIconSize}
					color={secondaryControlColor}
				/>
			</Pressable>
		</View>
	)

	// 竖屏分栏布局（iPhone 竖屏与 iPad 竖屏共用：底层全屏歌词/评论，顶部和底部控件浮层在沉浸模式下平滑退场）
	if (isPortrait) {
		const padH = portraitPadH
		const contentPadH = portraitContentPadH
		const sideMargin = portraitSideMargin
		const padBottom = Math.max(
			insets.bottom,
			isLargeIPadPortrait ? 24 : isIPadPortrait ? 18 : 12,
		)
		const showPhoneHalo =
			enableSpectrumVisualizer || playerFestivalTheme !== null
		const coverSize = isIPadPortrait
			? showPhoneHalo
				? isLargeIPadPortrait
					? 78
					: 68
				: isLargeIPadPortrait
					? 92
					: 80
			: showPhoneHalo
				? height >= 840
					? 54
					: 48
				: height >= 840
					? 64
					: 56
		const coverSlotSize = showPhoneHalo
			? coverSize + (isIPadPortrait ? 38 : 28)
			: coverSize

		const portraitLyricsTop = isVideoMode
			? portraitVideoNormalTop + portraitVideoHeight + 8
			: headerTopInset + portraitHeaderHeight
		const portraitLyricsImmersiveTop = isVideoMode
			? portraitVideoImmersiveTop + portraitVideoHeight + 8
			: undefined

		return (
			<Show if={playbackContextStore$.ready}>
				<View
					style={[styles.phonePortraitRoot, { width: '100%' }]}
					testID='split-lyrics-player'
				>
					<Animated.View
						style={[styles.phonePortraitLyricsBase, rightAnimStyle]}
					>
						{renderLyricsOrSubtitles({
							lyricsTopInset: portraitLyricsTop,
							lyricsBottomInset: portraitBottomHeight,
							pickerBottomOffset:
								portraitBottomHeight + (isIPadPortrait ? 8 : 4),
							pickerRightOffset: isIPadPortrait ? iPadFabRightOffset : padH,
							pickerTopOffset: headerTopInset + 4,
							lyricsImmersiveTopInset: portraitLyricsImmersiveTop,
							lyricsPaddingLeft: sideMargin,
							lyricsPaddingRight: sideMargin,
							fallbackPaddingTop: portraitLyricsTop,
							fallbackPaddingBottom: portraitBottomHeight,
							fallbackPaddingHorizontal: contentPadH,
							animatePodcastPortraitInsets: true,
						})}
					</Animated.View>

					<Animated.View
						pointerEvents={immersiveMode ? 'none' : 'auto'}
						onLayout={(e) => {
							const h = Math.round(e.nativeEvent.layout.height)
							if (h > 0) {
								setPortraitHeaderRowMeasured((prev) =>
									prev !== null && Math.abs(prev - h) <= 1 ? prev : h,
								)
								if (!isVideoMode) {
									setPortraitHeaderMeasured((prev) =>
										prev !== null && Math.abs(prev - h) <= 1 ? prev : h,
									)
								}
							}
						}}
						style={[
							styles.phonePortraitHeader,
							{
								top: headerTopInset,
								left: contentPadH,
								right: contentPadH,
							},
							isIPadPortrait && {
								paddingTop: 8,
								paddingBottom: 14,
							},
							portraitHeaderImmersiveStyle,
						]}
					>
						<View
							style={[
								styles.phonePortraitHeaderRow,
								isIPadPortrait && { gap: 16 },
							]}
						>
							<View
								style={{
									width: coverSlotSize,
									height: coverSlotSize,
									alignItems: 'center',
									justifyContent: 'center',
								}}
							>
								<TrackInfo
									part='cover'
									forceCircle
									spectrumMaxBarHeight={isIPadPortrait ? 14 : 10}
									coverMaxSize={coverSize}
									onArtistPress={() => void 0}
									onPressCover={() => void 0}
									onDoublePressCover={onDoublePressCover}
									onLongPressCover={onLongPressCover}
									coverAnchorRef={coverAnchorRef}
									coverHidden={coverHidden}
									coverRef={imageRef}
									coverAnimatedStyle={coverSwipeStyle}
									suspendVisuals={suspendVisuals}
									reportExpansionTarget={
										reportExpansionTarget && !shouldHideCoverTarget
									}
									coverFollowsScrollX={false}
								/>
							</View>
							<View
								ref={splitTitleRef}
								collapsable={false}
								onLayout={measureSplitTitle}
								style={styles.phonePortraitInfoCol}
							>
								<Animated.View style={splitTitleReveal}>
									<TouchableRipple
										onPress={() => setIsTitleExpanded((prev) => !prev)}
									>
										<Text
											variant={isIPadPortrait ? 'titleLarge' : 'titleMedium'}
											style={[
												styles.trackTitle,
												isLargeIPadPortrait && { fontSize: 24, lineHeight: 30 },
												isIPadPortrait &&
													!isLargeIPadPortrait && {
														fontSize: 21,
														lineHeight: 27,
													},
											]}
											numberOfLines={isTitleExpanded ? 2 : 1}
											ellipsizeMode='tail'
										>
											{currentTrack.title}
										</Text>
									</TouchableRipple>
									{currentTrack.artist?.name && (
										<TouchableRipple
											onPress={() =>
												currentTrack.artist?.remoteId
													? router.navigate({
															pathname: '/playlist/remote/uploader/[mid]',
															params: { mid: currentTrack.artist.remoteId },
														})
													: void 0
											}
										>
											<Text
												variant={isIPadPortrait ? 'bodyMedium' : 'bodySmall'}
												style={[
													{ color: colors.onSurfaceVariant },
													isLargeIPadPortrait && {
														fontSize: 16,
														lineHeight: 22,
													},
												]}
												numberOfLines={1}
											>
												{currentTrack.artist.name}
											</Text>
										</TouchableRipple>
									)}
								</Animated.View>
							</View>
							{isIPadPortrait
								? renderActionButtons(
										isLargeIPadPortrait ? 46 : 42,
										isLargeIPadPortrait ? 23 : 21,
									)
								: renderActionButtons(36, 19)}
						</View>
					</Animated.View>

					{isVideoMode && (
						<Animated.View
							style={[
								styles.phonePortraitFloatingVideo,
								{
									top: portraitVideoNormalTop,
									left: contentPadH,
									right: contentPadH,
								},
								portraitVideoImmersiveStyle,
							]}
						>
							<PlayerSyncedVideoCard
								width={portraitContentWidth}
								height={portraitVideoHeight}
								borderRadius={isIPadPortrait ? 18 : 14}
								active={isFocused && !suspendVisuals}
								paused={isVideoPaused || suspendVisuals || !isFocused}
								onRequestClose={() =>
									onCloseVideo
										? onCloseVideo()
										: usePlayerVideoStore.getState().closeVideo()
								}
								onRequestFullscreen={() =>
									usePlayerVideoStore.getState().setFullscreen(true)
								}
								onLongPress={onLongPressCover}
								compact={!isIPadPortrait}
							/>
						</Animated.View>
					)}

					<GestureDetector gesture={bottomDismissGesture}>
						<Animated.View
							pointerEvents={immersiveMode ? 'none' : 'auto'}
							onLayout={(e) => {
								const h = Math.round(e.nativeEvent.layout.height)
								if (h > 0) {
									setPortraitBottomMeasured((prev) =>
										prev !== null && Math.abs(prev - h) <= 1 ? prev : h,
									)
								}
							}}
							style={[
								styles.phonePortraitBottomDeck,
								{
									left: contentPadH,
									right: contentPadH,
									paddingBottom: padBottom,
								},
								isIPadPortrait && {
									paddingTop: 12,
									gap: isLargeIPadPortrait ? 14 : 10,
								},
								portraitBottomImmersiveStyle,
							]}
						>
							<View style={styles.sliderSection}>
								<PlayerSlider
									fullWidth
									onDragStateChange={setIsDraggingSlider}
								/>
							</View>
							{isIPadPortrait
								? renderTransportRow({
										transportBtnSize: isLargeIPadPortrait ? 48 : 44,
										sideIconSize: isLargeIPadPortrait ? 26 : 24,
										mainSkipSize: isLargeIPadPortrait ? 46 : 40,
										mainPlaySize: isLargeIPadPortrait ? 92 : 80,
										mainControlsGap: isLargeIPadPortrait ? 44 : 32,
										compactSize: false,
									})
								: renderTransportRow({
										transportBtnSize: 38,
										sideIconSize: 21,
										mainSkipSize: 34,
										mainPlaySize: 66,
										mainControlsGap: 18,
										compactSize: false,
									})}
							<View style={styles.phoneVolumeSection}>
								<AppVolumeSlider />
							</View>
						</Animated.View>
					</GestureDetector>
				</View>
			</Show>
		)
	}

	// iPhone 横屏分栏布局：专为 375~440pt 矮屏定制的左控右词双栏，无需滚动、组件比例均衡
	if (isPhoneLandscape) {
		const padLeft = phoneLandscapePadLeft
		const padRight = phoneLandscapePadRight
		const padBottom = phoneLandscapePadBottom
		const columnGap = phoneLandscapeColumnGap
		const leftColumnWidth = phoneLandscapeLeftColumnWidth
		const availHeight = phoneLandscapeAvailHeight
		const coverSize = phoneLandscapeCoverSize
		const coverSlotSize = phoneLandscapeCoverSlotSize
		const immersiveMetaTop = isVideoMode
			? phoneLandscapeVideoImmersiveMetaTop
			: phoneLandscapeImmersiveMetaTop

		return (
			<Show if={playbackContextStore$.ready}>
				<View
					style={[
						styles.rootRow,
						{
							paddingLeft: padLeft,
							paddingRight: padRight,
							gap: columnGap,
						},
					]}
					testID='split-lyrics-player'
				>
					<Animated.View
						style={[
							styles.phoneLandscapeLeft,
							{
								width: leftColumnWidth,
								paddingTop: headerTopInset + 4,
								paddingBottom: padBottom + 4,
							},
							leftAnimStyle,
						]}
					>
						{isVideoMode ? (
							<Animated.View style={phoneLandscapeVideoImmersiveStyle}>
								<PlayerSyncedVideoCard
									width={leftColumnWidth}
									height={phoneLandscapeVideoHeight}
									borderRadius={14}
									active={isFocused && !suspendVisuals}
									paused={isVideoPaused || suspendVisuals || !isFocused}
									onRequestClose={() =>
										onCloseVideo
											? onCloseVideo()
											: usePlayerVideoStore.getState().closeVideo()
									}
									onRequestFullscreen={() =>
										usePlayerVideoStore.getState().setFullscreen(true)
									}
									onLongPress={onLongPressCover}
									compact
								/>
							</Animated.View>
						) : (
							<View
								onLayout={(e) => {
									const h = e.nativeEvent.layout.height
									if (h > 0) phoneLandscapeTopHeightSV.set(h)
								}}
								style={styles.phoneLandscapeTopRow}
							>
								<Animated.View
									style={[
										{
											width: coverSlotSize,
											height: coverSlotSize,
											alignItems: 'center',
											justifyContent: 'center',
											zIndex: 2,
										},
										phoneLandscapeCoverImmersiveStyle,
									]}
								>
									<TrackInfo
										part='cover'
										forceCircle
										spectrumMaxBarHeight={10}
										coverMaxSize={coverSize}
										onArtistPress={() => void 0}
										onPressCover={() => void 0}
										onDoublePressCover={onDoublePressCover}
										onLongPressCover={onLongPressCover}
										coverAnchorRef={coverAnchorRef}
										coverHidden={coverHidden}
										coverRef={imageRef}
										coverAnimatedStyle={coverSwipeStyle}
										suspendVisuals={suspendVisuals}
										reportExpansionTarget={
											reportExpansionTarget && !shouldHideCoverTarget
										}
										coverFollowsScrollX={false}
									/>
								</Animated.View>
								<Animated.View
									pointerEvents={immersiveMode ? 'none' : 'auto'}
									style={[
										styles.phoneLandscapeMetaCol,
										phoneLandscapeSideMetaFadeStyle,
									]}
								>
									<View
										ref={splitTitleRef}
										collapsable={false}
										onLayout={measureSplitTitle}
										style={styles.phoneLandscapeTextCol}
									>
										<Animated.View style={splitTitleReveal}>
											<TouchableRipple
												onPress={() => setIsTitleExpanded((prev) => !prev)}
											>
												<Text
													variant='titleLarge'
													style={[
														styles.trackTitle,
														styles.phoneLandscapeTitleText,
													]}
													numberOfLines={isTitleExpanded ? 2 : 1}
													ellipsizeMode='tail'
												>
													{currentTrack.title}
												</Text>
											</TouchableRipple>
											{currentTrack.artist?.name && (
												<TouchableRipple
													onPress={() =>
														currentTrack.artist?.remoteId
															? router.navigate({
																	pathname: '/playlist/remote/uploader/[mid]',
																	params: { mid: currentTrack.artist.remoteId },
																})
															: void 0
													}
												>
													<Text
														variant='bodyMedium'
														style={{ color: colors.onSurfaceVariant }}
														numberOfLines={1}
													>
														{currentTrack.artist.name}
													</Text>
												</TouchableRipple>
											)}
										</Animated.View>
									</View>
									{isBilibiliVideo && renderActionButtons(38, 20)}
								</Animated.View>
							</View>
						)}

						{!isVideoMode && (
							<Animated.View
								pointerEvents={immersiveMode ? 'auto' : 'none'}
								style={[
									styles.phoneLandscapeCenteredMetaOverlay,
									{ top: immersiveMetaTop },
									phoneLandscapeCenteredMetaStyle,
								]}
							>
								<TouchableRipple
									onPress={() => setIsTitleExpanded((prev) => !prev)}
								>
									<Text
										variant='titleLarge'
										style={[styles.trackTitle, styles.centeredMetaText]}
										numberOfLines={2}
										ellipsizeMode='tail'
									>
										{currentTrack.title}
									</Text>
								</TouchableRipple>
								{currentTrack.artist?.name && (
									<TouchableRipple
										onPress={() =>
											currentTrack.artist?.remoteId
												? router.navigate({
														pathname: '/playlist/remote/uploader/[mid]',
														params: { mid: currentTrack.artist.remoteId },
													})
												: void 0
										}
									>
										<Text
											variant='bodyMedium'
											style={[
												{ color: colors.onSurfaceVariant },
												styles.centeredMetaText,
											]}
											numberOfLines={1}
										>
											{currentTrack.artist.name}
										</Text>
									</TouchableRipple>
								)}
							</Animated.View>
						)}

						<GestureDetector gesture={bottomDismissGesture}>
							<Animated.View
								pointerEvents={immersiveMode ? 'none' : 'auto'}
								style={[styles.phoneLandscapeControls, controlsImmersiveStyle]}
							>
								<View style={styles.sliderSection}>
									<PlayerSlider
										fullWidth
										onDragStateChange={setIsDraggingSlider}
									/>
								</View>
								{renderTransportRow({
									transportBtnSize: 38,
									sideIconSize: 21,
									mainSkipSize: 36,
									mainPlaySize: 68,
									mainControlsGap: 18,
									compactSize: false,
								})}
								{(!isVideoMode || availHeight >= 310) && (
									<View style={styles.phoneVolumeSection}>
										<AppVolumeSlider />
									</View>
								)}
							</Animated.View>
						</GestureDetector>
					</Animated.View>

					<Animated.View style={[styles.rightColumn, rightAnimStyle]}>
						{renderLyricsOrSubtitles({
							lyricsTopInset: headerTopInset,
							lyricsBottomInset: 0,
							pickerTopOffset: headerTopInset + 6,
							fallbackPaddingTop: headerTopInset,
							fallbackPaddingBottom: padBottom,
						})}
					</Animated.View>
				</View>
			</Show>
		)
	}

	// iPad 布局（完全保留原有参数与比例，沉浸模式左侧展示居中放大的封面与居中歌曲信息）
	const isTabletWide = width >= 760
	const isTallPortrait = height > width
	const isCompactWidth = width < 520

	const padLeft = Math.max(
		insets.left,
		isTabletWide ? 36 : isCompactWidth ? 12 : 20,
	)
	const padRight = Math.max(
		insets.right,
		isTabletWide ? 28 : isCompactWidth ? 10 : 16,
	)
	const padBottom = padBottomTablet
	const availHeight = Math.max(300, height - headerTopInset - padBottom)

	const leftRatio = isTabletWide
		? isTallPortrait
			? 0.42
			: 0.39
		: isCompactWidth
			? 0.47
			: 0.42
	const leftColumnWidth = isTabletWide
		? Math.min(Math.max(width * leftRatio, 300), 430)
		: Math.max(width * leftRatio, 168)
	const leftInnerPadding = isTabletWide ? 18 : isCompactWidth ? 6 : 12
	const leftContentWidth = Math.max(140, leftColumnWidth - leftInnerPadding * 2)

	// 预留给下方控制区域的高度（信息行 + 进度条 + 5键控制行 + 音量条 + 间距）
	const reservedBottomHeight = isCompactWidth ? 244 : 288
	const maxCoverByHeight = Math.max(110, availHeight - reservedBottomHeight)
	const maxCoverByWidth = leftContentWidth * (isCompactWidth ? 0.84 : 0.78)
	const coverSize = Math.floor(
		Math.min(maxCoverByWidth, maxCoverByHeight, isTabletWide ? 280 : 210),
	)
	const needsVerticalScroll =
		availHeight < coverSize + reservedBottomHeight + 16
	const coverToControlsGap = Math.min(
		Math.max((availHeight - coverSize - reservedBottomHeight) * 0.18, 16),
		48,
	)

	const isWideControls = !isCompactWidth && leftContentWidth >= 310
	const mainSkipSize = isCompactWidth ? 26 : isWideControls ? 40 : 32
	const mainPlaySize = isCompactWidth ? 50 : isWideControls ? 80 : 66
	const mainControlsGap = isCompactWidth ? 6 : isWideControls ? 18 : 10
	const sideIconSize = isCompactWidth ? 18 : 22
	const transportBtnSize = isCompactWidth ? 30 : 38
	const ipadVideoHeight = Math.max(
		150,
		Math.min(leftContentWidth / videoAspectRatio, availHeight * 0.56),
	)

	const leftColumnContent = (
		<View
			style={[
				styles.leftInner,
				{
					paddingHorizontal: leftInnerPadding,
					justifyContent: isTallPortrait ? 'center' : 'space-between',
					gap: isTallPortrait ? coverToControlsGap : 0,
					minHeight: needsVerticalScroll ? undefined : availHeight - 12,
				},
			]}
		>
			{/* 左上方：视频卡片或圆形歌曲封面（兼容频谱光环与唱片旋转） */}
			<Animated.View
				style={[
					styles.coverWrapper,
					isTallPortrait && { flex: 0 },
					!isVideoMode && {
						minHeight: coverSize + (isCompactWidth ? 12 : 24),
					},
					isVideoMode ? ipadVideoImmersiveStyle : ipadCoverImmersiveStyle,
				]}
			>
				{isVideoMode ? (
					<PlayerSyncedVideoCard
						width={leftContentWidth}
						height={ipadVideoHeight}
						borderRadius={16}
						active={isFocused && !suspendVisuals}
						paused={isVideoPaused || suspendVisuals || !isFocused}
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
						forceCircle
						coverMaxSize={coverSize}
						spectrumVisibleHeight={Math.max(coverSize + 90, availHeight * 0.56)}
						onArtistPress={() => void 0}
						onPressCover={() => void 0}
						onDoublePressCover={onDoublePressCover}
						onLongPressCover={onLongPressCover}
						coverAnchorRef={coverAnchorRef}
						coverHidden={coverHidden}
						coverRef={imageRef}
						coverAnimatedStyle={coverSwipeStyle}
						suspendVisuals={suspendVisuals}
						reportExpansionTarget={
							reportExpansionTarget && !shouldHideCoverTarget
						}
						coverFollowsScrollX={false}
					/>
				)}
			</Animated.View>

			{/* 左下方：歌曲信息 + 进度条 + 播放控制 + App 独立音量控制条 */}
			<View style={styles.controlsCluster}>
				{/* 标题、歌手与操作圆钮 */}
				<Animated.View style={[styles.ipadMetaContainer, ipadMetaShiftStyle]}>
					<Animated.View
						pointerEvents={immersiveMode ? 'none' : 'auto'}
						style={[styles.infoRow, ipadInfoRowFadeStyle]}
					>
						<View
							ref={splitTitleRef}
							collapsable={false}
							onLayout={measureSplitTitle}
							style={styles.infoTextCol}
						>
							<Animated.View style={splitTitleReveal}>
								<TouchableRipple
									onPress={() => setIsTitleExpanded((prev) => !prev)}
								>
									<Text
										variant={isCompactWidth ? 'titleMedium' : 'titleLarge'}
										style={styles.trackTitle}
										numberOfLines={isTitleExpanded ? undefined : 1}
										ellipsizeMode='tail'
									>
										{currentTrack.title}
									</Text>
								</TouchableRipple>
								{currentTrack.artist?.name && (
									<TouchableRipple
										onPress={() =>
											currentTrack.artist?.remoteId
												? router.navigate({
														pathname: '/playlist/remote/uploader/[mid]',
														params: { mid: currentTrack.artist.remoteId },
													})
												: void 0
										}
									>
										<Text
											variant={isCompactWidth ? 'bodySmall' : 'bodyMedium'}
											style={{ color: colors.onSurfaceVariant }}
											numberOfLines={1}
										>
											{currentTrack.artist.name}
										</Text>
									</TouchableRipple>
								)}
							</Animated.View>
						</View>

						{renderActionButtons(
							isCompactWidth ? 34 : 38,
							isCompactWidth ? 18 : 20,
						)}
					</Animated.View>

					{!isVideoMode && (
						<Animated.View
							pointerEvents={immersiveMode ? 'auto' : 'none'}
							style={[styles.ipadCenteredMetaOverlay, ipadCenteredMetaStyle]}
						>
							<TouchableRipple
								onPress={() => setIsTitleExpanded((prev) => !prev)}
							>
								<Text
									variant={isCompactWidth ? 'titleLarge' : 'headlineSmall'}
									style={[styles.trackTitle, styles.centeredMetaText]}
									numberOfLines={isTitleExpanded ? undefined : 2}
									ellipsizeMode='tail'
								>
									{currentTrack.title}
								</Text>
							</TouchableRipple>
							{currentTrack.artist?.name && (
								<TouchableRipple
									onPress={() =>
										currentTrack.artist?.remoteId
											? router.navigate({
													pathname: '/playlist/remote/uploader/[mid]',
													params: { mid: currentTrack.artist.remoteId },
												})
											: void 0
									}
								>
									<Text
										variant={isCompactWidth ? 'bodyMedium' : 'bodyLarge'}
										style={[
											{ color: colors.onSurfaceVariant },
											styles.centeredMetaText,
										]}
										numberOfLines={1}
									>
										{currentTrack.artist.name}
									</Text>
								</TouchableRipple>
							)}
						</Animated.View>
					)}
				</Animated.View>

				<GestureDetector gesture={bottomDismissGesture}>
					<Animated.View
						pointerEvents={immersiveMode ? 'none' : 'auto'}
						onLayout={(e) => {
							const h = e.nativeEvent.layout.height
							if (h > 0) ipadControlsHeightSV.set(h)
						}}
						style={[styles.controlsImmersiveWrap, controlsImmersiveStyle]}
					>
						{/* 进度条 */}
						<View style={styles.sliderSection}>
							<PlayerSlider
								fullWidth
								onDragStateChange={setIsDraggingSlider}
							/>
						</View>

						{/* 5 键单行播放控制 */}
						{renderTransportRow({
							transportBtnSize,
							sideIconSize,
							mainSkipSize,
							mainPlaySize,
							mainControlsGap,
							compactSize: isCompactWidth,
						})}

						{/* 最下方：App 独立音量控制条 */}
						<View style={styles.volumeSection}>
							<AppVolumeSlider />
						</View>
					</Animated.View>
				</GestureDetector>
			</View>
		</View>
	)

	return (
		<Show if={playbackContextStore$.ready}>
			<View
				style={[
					styles.rootRow,
					{
						paddingLeft: padLeft,
						paddingRight: isTabletWide ? 0 : padRight,
						gap: isTabletWide ? 24 : isCompactWidth ? 8 : 16,
					},
				]}
				testID='split-lyrics-player'
			>
				{/* 左侧：圆形封面 + 控制区 + App 独立音量条 */}
				<Animated.View
					style={[
						styles.leftColumn,
						{
							width: leftColumnWidth,
							paddingTop: headerTopInset,
							paddingBottom: padBottom,
						},
						leftAnimStyle,
					]}
				>
					{needsVerticalScroll ? (
						<ScrollView
							style={styles.flex}
							contentContainerStyle={styles.scrollLeftContent}
							showsVerticalScrollIndicator={false}
							scrollEnabled={!immersiveMode}
						>
							{leftColumnContent}
						</ScrollView>
					) : (
						leftColumnContent
					)}
				</Animated.View>

				{/* 右侧：常驻歌词界面 + 右下角圆形歌词源切换按钮 */}
				<Animated.View style={[styles.rightColumn, rightAnimStyle]}>
					{renderLyricsOrSubtitles({
						lyricsTopInset: headerTopInset,
						lyricsBottomInset: 0,
						pickerRightOffset: headerMoreMetrics.isTablet
							? iPadFabRightOffset
							: undefined,
						pickerTopOffset: headerTopInset + 6,
						lyricsPaddingRight: isTabletWide ? padRight : 0,
						fallbackPaddingTop: headerTopInset,
						fallbackPaddingBottom: padBottom,
						fallbackPaddingRight: isTabletWide ? padRight : 0,
					})}
				</Animated.View>
			</View>
		</Show>
	)
}

const styles = StyleSheet.create({
	flex: {
		flex: 1,
	},
	rootRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'stretch',
		overflow: 'visible',
	},
	leftColumn: {
		alignSelf: 'stretch',
		justifyContent: 'center',
		overflow: 'visible',
		zIndex: 2,
	},
	scrollLeftContent: {
		flexGrow: 1,
		justifyContent: 'center',
	},
	leftInner: {
		flex: 1,
		width: '100%',
		justifyContent: 'space-between',
		alignItems: 'center',
		paddingTop: 6,
		paddingBottom: 6,
		overflow: 'visible',
	},
	coverWrapper: {
		flex: 1,
		width: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'visible',
	},
	controlsCluster: {
		width: '100%',
		gap: 12,
		overflow: 'visible',
	},
	ipadMetaContainer: {
		position: 'relative',
		width: '100%',
		justifyContent: 'center',
	},
	ipadCenteredMetaOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		alignItems: 'center',
		gap: 4,
	},
	centeredMetaText: {
		textAlign: 'center',
	},
	controlsImmersiveWrap: {
		width: '100%',
		gap: 12,
	},
	infoRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	infoTextCol: {
		flex: 1,
		gap: 4,
	},
	trackTitle: {
		fontWeight: '700',
	},
	actionButtonsCol: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	thumbUpWrap: {
		position: 'relative',
		overflow: 'visible',
	},
	circleActionBtn: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	sliderSection: {
		width: '100%',
		marginTop: 2,
	},
	transportRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		width: '100%',
		paddingHorizontal: 2,
		marginTop: 2,
	},
	transportBtn: {
		width: 40,
		height: 40,
		alignItems: 'center',
		justifyContent: 'center',
		borderRadius: 20,
	},
	volumeSection: {
		width: '100%',
		marginTop: 4,
		paddingHorizontal: 2,
	},
	rightColumn: {
		flex: 1,
		alignSelf: 'stretch',
		position: 'relative',
	},
	phonePortraitRoot: {
		flex: 1,
		position: 'relative',
		overflow: 'hidden',
	},
	phonePortraitLyricsBase: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
	},
	phonePortraitHeader: {
		position: 'absolute',
		flexDirection: 'column',
		alignItems: 'stretch',
		paddingTop: 4,
		paddingBottom: 10,
		zIndex: 10,
	},
	phonePortraitHeaderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	phonePortraitFloatingVideo: {
		position: 'absolute',
		zIndex: 11,
	},
	phonePortraitInfoCol: {
		flex: 1,
		gap: 2,
	},
	phonePortraitBottomDeck: {
		position: 'absolute',
		bottom: 0,
		paddingTop: 8,
		gap: 8,
		zIndex: 10,
	},
	phoneVolumeSection: {
		width: '100%',
		paddingHorizontal: 2,
	},
	phoneLandscapeLeft: {
		alignSelf: 'stretch',
		justifyContent: 'space-between',
		gap: 8,
		overflow: 'visible',
		zIndex: 2,
	},
	phoneLandscapeTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		overflow: 'visible',
	},
	phoneLandscapeMetaCol: {
		flex: 1,
		gap: 8,
		justifyContent: 'center',
	},
	phoneLandscapeTextCol: {
		gap: 4,
	},
	phoneLandscapeTitleText: {
		fontSize: 19,
		lineHeight: 24,
	},
	phoneLandscapeControls: {
		width: '100%',
		gap: 6,
	},
	phoneLandscapeCenteredMetaOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 6,
	},
	phoneLandscapeVideoCaptionTitle: {
		fontSize: 16,
		lineHeight: 21,
	},
})
