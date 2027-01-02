import { Orpheus, useAdjacentTracks } from '@bbplayer/orpheus'
import { opaqueObject } from '@legendapp/state'
import { useValue } from '@legendapp/state/react'
import { Image, type ImageRef } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter, useSegments } from 'expo-router'
import {
	memo,
	startTransition,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import {
	Platform,
	Pressable,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import {
	GestureDetector,
	Touchable,
	useCompetingGestures,
	usePanGesture,
	useTapGesture,
} from 'react-native-gesture-handler'
import { Icon, Text, ThemeProvider, useTheme } from 'react-native-paper'
import Animated, {
	cancelAnimation,
	clamp,
	Easing,
	useAnimatedReaction,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import {
	clearSnowBins,
	getSnowBins,
	hasAccumulatedSnow,
	scaleSnowBins,
	updateSnowBarRect,
} from '@/components/christmas/christmasSnowBridge'
import {
	NowPlayingBarChristmasOrnaments,
	NowPlayingBarNewYearOrnaments,
	NowPlayingBarNewYearPetalsCap,
	NowPlayingBarNewYearShedOverlay,
	NowPlayingBarSnowCap,
	NowPlayingBarSnowShedOverlay,
	type NewYearShedBurstTrigger,
	type SnowShedBurstTrigger,
} from '@/components/christmas/NowPlayingBarSnow'
import ActivityIndicator from '@/components/common/ActivityIndicator'
import {
	clearNewYearPieces,
	getNewYearPieces,
	hasAccumulatedNewYearPieces,
	trimNewYearPieces,
	updateNewYearBarRect,
} from '@/components/festival/newYearBarBridge'
import { SPRING_SMOOTH, SPRING_SNAPPY } from '@/constants/motion'
import { PlayerMorphPreview } from '@/features/player/components/main/PlayerMorphPreview'
import {
	type BarOrigin,
	type CoverTarget,
	MORPH_SPRING,
	PlaybackClock,
	type TitleTarget,
	usePlaybackClock,
	usePlayerExpansion,
} from '@/features/player/PlayerExpansion'
import { readCachedPalette } from '@/features/player/playerPaletteCache'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useHasCurrentTrack from '@/hooks/player/useHasCurrentTrack'
import useStablePlaybackIndicator from '@/hooks/player/useStablePlaybackIndicator'
import {
	nowPlayingBarStore$,
	shouldHideNowPlayingBar,
} from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerStore } from '@/hooks/stores/usePlayerStore'
import {
	checkSequentialBoundaryAndToast,
	skipTrackWithBoundaryCheck,
} from '@/lib/player/skipTrack'
import {
	useActiveFestivalTheme,
	useFestivalAmbientConfig,
} from '@/lib/theme/festivalTheme'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'
import {
	getTabSavedBackground,
	resolveHomeTabFromRouteName,
	useExtractedBackgroundThemeColor,
} from '@/lib/theme/tabBackgroundColor'
import * as Haptics from '@/utils/haptics'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'

const BAR_HEIGHT_BOTTOM = 70
const BAR_HEIGHT_FLOAT = 48
const BAR_MARGIN = 10

const ProgressBar = memo(function ProgressBar() {
	const { position: sharedProgress, duration: sharedDuration } =
		usePlaybackClock()
	const sharedTrackViewWidth = useSharedValue(0)
	const trackViewRef = useRef<View>(null)
	const { colors } = useTheme()

	const animatedStyle = useAnimatedStyle(() => {
		const progressRatio = Math.min(
			sharedProgress.value / Math.max(sharedDuration.value, 1),
			1,
		)
		// 靠 transform 实现滑动效果，避免掉 reflow
		return {
			transform: [
				{
					translateX: (progressRatio - 1) * sharedTrackViewWidth.value,
				},
			],
		}
	})

	useLayoutEffect(() => {
		trackViewRef.current?.measure((_x, _y, width) => {
			sharedTrackViewWidth.set(width)
		})
	}, [sharedTrackViewWidth])

	return (
		<View style={styles.progressBarContainer}>
			<View
				ref={trackViewRef}
				style={styles.progressBarTrack}
			>
				<Animated.View
					style={[
						animatedStyle,
						styles.progressBarIndicator,
						{ backgroundColor: colors.primary },
					]}
				/>
			</View>
		</View>
	)
})

// 按显示的图标决定操作：短暂缓冲时原生 isPlaying 会变成 false，但图标仍是暂停，点了应该暂停
const playPause = async (showingPause: boolean) => {
	void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)

	if (showingPause) {
		void Orpheus.pause()
	} else {
		await Orpheus.play()
	}
}

function PlayerContainer() {
	const hasTrack = useHasCurrentTrack()

	return hasTrack ? (
		<PlaybackClock>
			<PlayerContent />
		</PlaybackClock>
	) : null
}

const PlayerContent = memo(function PlayerContent() {
	const parentTheme = useTheme()
	const colorScheme = useColorScheme()
	const { isPlaying, isBuffering } = useStablePlaybackIndicator()
	const currentTrack = useCurrentTrack()
	const orpheusTrack = usePlayerStore((state) => state.orpheusTrack)
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { width: windowWidth, height } = useWindowDimensions()

	const {
		miniTitlePosition,
		progress,
		morphSurfaceOpacity,
		isDismissDragging,
		transitionMode,
		barRectSv,
		origin$,
		morphPhase$,
		dismissDragging$,
		playerMounted$,
		currentTrackCover$,
		coverRef$,
		playerTopColor$,
		startMorphDismissRef,
		morphDismissSpringDoneRef: ctxMorphDismissSpringDoneRef,
		prepareMorphDismissRef,
		cancelMorphDismissRef,
		preparePlayerMorphDismissRef,
		restorePlayerSlideAnimationRef,
		popPlayerForMorphRef,
		cover,
		coverRotation,
		title,
		scrollX,
		hintOffset,
		titleTravel,
		titleHandoff,
	} = usePlayerExpansion()

	const origin = useValue(origin$)
	const morphPhase = useValue(morphPhase$)
	const playerMounted = useValue(playerMounted$)
	const playerTopColor = useValue(playerTopColor$)
	const isMorphing = morphPhase !== 'idle'
	const [dismissPreviewMounted, setDismissPreviewMounted] = useState(false)
	const showMorphPreview = isMorphing || dismissPreviewMounted
	const segments = useSegments()

	const rawCurrentTrackCover =
		currentTrack?.coverUrl ??
		(orpheusTrack?.id === currentTrack?.uniqueKey
			? orpheusTrack?.artwork
			: null)
	const currentTrackCover =
		resolveBilibiliImageUrl(
			currentTrack
				? resolveTrackCover(currentTrack.uniqueKey, rawCurrentTrackCover)
				: null,
		) ?? null

	const [loadedCover, setLoadedCover] = useState<{
		url: string
		ref: ImageRef
	} | null>(null)
	const activeCoverRefHandle = useRef<ImageRef | null>(null)

	useEffect(() => {
		if (!currentTrackCover) {
			const prev = activeCoverRefHandle.current
			activeCoverRefHandle.current = null
			setLoadedCover(null)
			if (prev) {
				queueMicrotask(() => {
					prev.release()
				})
			}
			return
		}

		let cancelled = false
		void Image.loadAsync(currentTrackCover)
			.then((loaded) => {
				if (cancelled) {
					loaded.release()
					return
				}
				const prev = activeCoverRefHandle.current
				activeCoverRefHandle.current = loaded
				setLoadedCover({ url: currentTrackCover, ref: loaded })
				if (prev && prev !== loaded) {
					queueMicrotask(() => {
						prev.release()
					})
				}
			})
			.catch(() => {
				if (cancelled) return
				const prev = activeCoverRefHandle.current
				activeCoverRefHandle.current = null
				setLoadedCover(null)
				if (prev) {
					queueMicrotask(() => {
						prev.release()
					})
				}
			})

		return () => {
			cancelled = true
		}
	}, [currentTrackCover])

	useEffect(() => {
		return () => {
			const prev = activeCoverRefHandle.current
			activeCoverRefHandle.current = null
			prev?.release()
		}
	}, [])

	const coverRef =
		loadedCover && loadedCover.url === currentTrackCover
			? loadedCover.ref
			: null
	const hasArtwork = Boolean(currentTrackCover)
	const coverRenderKey = `${currentTrack?.uniqueKey ?? 'none'}::${currentTrackCover ?? 'fallback'}`

	useEffect(() => {
		currentTrackCover$.set(currentTrackCover)
	}, [currentTrackCover, currentTrackCover$])

	useEffect(() => {
		coverRef$.set(coverRef ? opaqueObject(coverRef) : null)
	}, [coverRef, coverRef$])

	useEffect(() => {
		return () => {
			currentTrackCover$.set(null)
			coverRef$.set(null)
		}
	}, [currentTrackCover$, coverRef$])

	const hiddenScreenActive = useValue(nowPlayingBarStore$.hiddenScreenActive)
	const isOnTabsRoute = segments[0] === '(tabs)'
	const isOnModalRoute = segments[0] === 'modal'

	const shouldShow =
		!hiddenScreenActive && !shouldHideNowPlayingBar(segments.join('/'))

	const backgroundColor = useValue(nowPlayingBarStore$.backgroundColor)
	const tabBarHeight = useValue(nowPlayingBarStore$.bottomTabBarHeight)
	const retainedBottomTabBarHeight = useValue(
		nowPlayingBarStore$.retainedBottomTabBarHeight,
	)
	const activeHomeTab = useValue(nowPlayingBarStore$.activeHomeTab)
	const tabThemePrimaryColor = useValue(
		nowPlayingBarStore$.tabThemePrimaryColor,
	)
	const retainedTabThemePrimaryColor = useValue(
		nowPlayingBarStore$.retainedTabThemePrimaryColor,
	)

	const bottomBarHeight = isOnTabsRoute
		? tabBarHeight
		: isOnModalRoute
			? retainedBottomTabBarHeight
			: 0

	const nowPlayingBarStyle = useAppStore((s) => s.settings.nowPlayingBarStyle)
	const enableTabBackgroundThemeColor = useAppStore(
		(s) => s.settings.enableTabBackgroundThemeColor ?? false,
	)
	const activeFestivalTheme = useActiveFestivalTheme()
	const { enabled: isAmbientEnabled } = useFestivalAmbientConfig()
	const enableSplitPlayerLayout = useAppStore(
		(s) => s.settings.enableSplitPlayerLayout ?? false,
	)
	const isChristmasSnowActive =
		activeFestivalTheme === 'christmas' && isAmbientEnabled
	const isNewYearAmbientActive =
		activeFestivalTheme === 'newyear' && isAmbientEnabled
	const reduceMotion = useReducedMotion()

	const [shedBurst, setShedBurst] = useState<SnowShedBurstTrigger | null>(null)
	const [newYearShedBurst, setNewYearShedBurst] =
		useState<NewYearShedBurstTrigger | null>(null)
	const burstIdRef = useRef(0)
	const newYearBurstIdRef = useRef(0)
	const prevBarVisibleRef = useRef(false)

	const handleShedFinished = useCallback((id: number) => {
		setShedBurst((prev) => (prev?.id === id ? null : prev))
	}, [])

	const handleNewYearShedFinished = useCallback((id: number) => {
		setNewYearShedBurst((prev) => (prev?.id === id ? null : prev))
	}, [])

	const barGeometryRef = useRef({
		bottomOffset: 0,
		snowLeft: 22,
		snowWidth: 0,
	})

	const triggerSwipeSnowShake = useCallback(() => {
		const geom = barGeometryRef.current
		if (isChristmasSnowActive && hasAccumulatedSnow()) {
			setShedBurst({
				id: ++burstIdRef.current,
				bins: getSnowBins(),
				bottomOffset: geom.bottomOffset,
				snowLeft: geom.snowLeft,
				snowWidth: geom.snowWidth,
			})
			scaleSnowBins(0.55)
		}
		if (isNewYearAmbientActive && hasAccumulatedNewYearPieces()) {
			setNewYearShedBurst({
				id: ++newYearBurstIdRef.current,
				pieces: getNewYearPieces(),
				bottomOffset: geom.bottomOffset,
				leftOffset: geom.snowLeft,
				width: geom.snowWidth,
			})
			trimNewYearPieces(0.55)
		}
	}, [isChristmasSnowActive, isNewYearAmbientActive])

	const secondSegment = (segments as readonly string[])[1]
	const currentHomeTab = isOnTabsRoute
		? secondSegment
			? resolveHomeTabFromRouteName(secondSegment)
			: activeHomeTab
		: isOnModalRoute
			? activeHomeTab
			: null

	const activeTabSavedBg = useAppStore((s) =>
		getTabSavedBackground(s.settings, currentHomeTab),
	)
	const shouldExtractTabColor =
		enableTabBackgroundThemeColor &&
		currentHomeTab !== null &&
		Boolean(activeTabSavedBg)
	const directTabPrimary = useExtractedBackgroundThemeColor(
		activeTabSavedBg,
		shouldExtractTabColor,
	)

	const activeTabPrimary = enableTabBackgroundThemeColor
		? (directTabPrimary ??
			(isOnTabsRoute
				? tabThemePrimaryColor
				: isOnModalRoute
					? retainedTabThemePrimaryColor
					: null))
		: null

	const effectiveTheme = useMemo(() => {
		if (!activeTabPrimary) {
			return parentTheme
		}
		return {
			...parentTheme,
			colors: buildMaterial3PaperColors(colorScheme, activeTabPrimary, true),
		}
	}, [activeTabPrimary, parentTheme, colorScheme])
	const { colors } = effectiveTheme

	const finalPlayingIndicator = isPlaying ? 'pause' : 'play'

	const {
		adjacent: { previous: prevTrack, next: nextTrack },
		refresh: refreshAdjacent,
	} = useAdjacentTracks()

	useEffect(() => {
		refreshAdjacent()
	}, [refreshAdjacent])

	const hasPrevSv = useSharedValue(false)
	const hasNextSv = useSharedValue(false)

	useEffect(() => {
		hasPrevSv.set(prevTrack != null)
		hasNextSv.set(nextTrack != null)
	}, [hasPrevSv, hasNextSv, prevTrack, nextTrack])

	const dragOffset = useSharedValue(0)
	const hapticFired = useSharedValue(0)
	const boundarySwipeDir = useSharedValue(0)

	const handleSwipeSkipPrev = useCallback(() => {
		triggerSwipeSnowShake()
		void skipTrackWithBoundaryCheck('prev')
	}, [triggerSwipeSnowShake])

	const handleSwipeSkipNext = useCallback(() => {
		triggerSwipeSnowShake()
		void skipTrackWithBoundaryCheck('next')
	}, [triggerSwipeSnowShake])

	const handleBoundarySwipeToast = useCallback((dir: 'prev' | 'next') => {
		void checkSequentialBoundaryAndToast(dir)
	}, [])

	const normalOpacity = useAnimatedStyle(() => ({
		opacity: 1 - Math.min(Math.abs(dragOffset.value) / 40, 1),
	}))

	const prevIndicatorOpacity = useAnimatedStyle(() => ({
		opacity: Math.min(Math.max(dragOffset.value / 40, 0), 1),
	}))

	const nextIndicatorOpacity = useAnimatedStyle(() => ({
		opacity: Math.min(Math.max(-dragOffset.value / 40, 0), 1),
	}))

	const isFloating = nowPlayingBarStyle !== 'bottom'
	const isDocked = !isFloating && Platform.OS !== 'ios'
	const computedBottomMargin = isDocked
		? bottomBarHeight
		: Math.max(bottomBarHeight, insets.bottom) + BAR_MARGIN
	const computedBottomPadding =
		isDocked && bottomBarHeight === 0 ? insets.bottom : 0
	const isFloatingWide =
		isFloating && windowWidth - insets.left - insets.right >= 720
	const computedBarWidth = isFloating
		? isFloatingWide
			? Math.min(windowWidth - insets.left - insets.right - 40, 640)
			: Math.max(0, windowWidth - insets.left - insets.right - 40)
		: windowWidth
	const computedLeft = isFloating
		? isFloatingWide
			? (windowWidth - computedBarWidth) / 2
			: insets.left + 20
		: 0
	const computedRight = isFloating
		? Math.max(0, windowWidth - computedLeft - computedBarWidth)
		: 0
	const computedBarHeight =
		(isFloating ? BAR_HEIGHT_FLOAT : BAR_HEIGHT_BOTTOM) + computedBottomPadding
	const defaultBarColor = backgroundColor ?? colors.elevation.level2

	// 当屏幕旋转导致尺寸变化时，不沿用旧方向的矩形 origin，避免收起位置偏移。
	const lockedOrigin =
		origin &&
		Math.abs(origin.windowWidth - windowWidth) < 1 &&
		Math.abs(origin.windowHeight - height) < 1
			? origin
			: null

	const floating = lockedOrigin ? lockedOrigin.floating : isFloating
	const bottomMargin = lockedOrigin ? lockedOrigin.bottom : computedBottomMargin
	const bottomPadding = lockedOrigin
		? lockedOrigin.padding
		: computedBottomPadding
	const left = lockedOrigin ? lockedOrigin.left : computedLeft
	const right = lockedOrigin ? lockedOrigin.right : computedRight
	const barWidth = lockedOrigin ? lockedOrigin.barWidth : computedBarWidth
	const barHeight = lockedOrigin ? lockedOrigin.barHeight : computedBarHeight
	const barColor = origin?.color ?? defaultBarColor

	const barTop = height - bottomMargin - barHeight
	const centerY = barTop + (barHeight - bottomPadding) / 2
	const imageX = floating ? left + 24 : insets.left + 20 + 24
	const titleX = imageX + 36
	const titleY = centerY - 18

	useLayoutEffect(() => {
		miniTitlePosition.set({ x: titleX, y: titleY })
	}, [miniTitlePosition, titleX, titleY])

	const bottomMarginSv = useSharedValue(bottomMargin)
	useEffect(() => {
		if (reduceMotion || lockedOrigin !== null) {
			bottomMarginSv.set(bottomMargin)
		} else {
			bottomMarginSv.set(withSpring(bottomMargin, SPRING_SMOOTH))
		}
	}, [bottomMargin, bottomMarginSv, reduceMotion, lockedOrigin])

	const visibilitySv = useSharedValue(shouldShow ? 1 : 0)
	useEffect(() => {
		if (isMorphing) return
		if (reduceMotion) {
			visibilitySv.set(shouldShow ? 1 : 0)
		} else {
			visibilitySv.set(
				withSpring(shouldShow ? 1 : 0, {
					damping: 19,
					stiffness: 180,
					mass: 0.88,
				}),
			)
		}
	}, [shouldShow, isMorphing, reduceMotion, visibilitySv])

	const morphSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const morphDismissRaf1Ref = useRef<number | null>(null)
	const morphDismissRaf2Ref = useRef<number | null>(null)
	const morphOpenSpringDoneRef = useRef(false)
	const morphOpenFadingRef = useRef(false)
	const morphDismissFinalizedRef = useRef(false)
	const morphDismissSpringDoneRef = useRef(false)
	const morphDismissPoppedRef = useRef(false)
	const lastVisibleBarOriginRef = useRef<BarOrigin | null>(null)
	const morphBusySv = useSharedValue(false)
	const morphOpenNavTriggeredSv = useSharedValue(false)

	useEffect(() => {
		if (!shouldShow || isMorphing) return
		const rect: BarOrigin = {
			bottom: computedBottomMargin,
			padding: computedBottomPadding,
			left: computedLeft,
			right: computedRight,
			barHeight: computedBarHeight,
			barWidth: computedBarWidth,
			floating: isFloating,
			color: defaultBarColor,
			windowWidth,
			windowHeight: height,
		}
		lastVisibleBarOriginRef.current = rect
		barRectSv.set(rect)
	}, [
		shouldShow,
		isMorphing,
		computedBottomMargin,
		computedBottomPadding,
		computedLeft,
		computedRight,
		computedBarHeight,
		computedBarWidth,
		isFloating,
		defaultBarColor,
		windowWidth,
		height,
		barRectSv,
	])

	const clearMorphSafetyTimer = useCallback(() => {
		if (morphSafetyTimerRef.current !== null) {
			clearTimeout(morphSafetyTimerRef.current)
			morphSafetyTimerRef.current = null
		}
		if (morphDismissRaf1Ref.current !== null) {
			cancelAnimationFrame(morphDismissRaf1Ref.current)
			morphDismissRaf1Ref.current = null
		}
		if (morphDismissRaf2Ref.current !== null) {
			cancelAnimationFrame(morphDismissRaf2Ref.current)
			morphDismissRaf2Ref.current = null
		}
	}, [])

	useEffect(() => {
		return () => {
			clearMorphSafetyTimer()
		}
	}, [clearMorphSafetyTimer])

	const captureCurrentOrigin = useCallback((): BarOrigin => {
		const cached = lastVisibleBarOriginRef.current
		if (
			!shouldShow &&
			cached &&
			Math.abs(cached.windowWidth - windowWidth) < 1 &&
			Math.abs(cached.windowHeight - height) < 1
		) {
			return { ...cached, color: defaultBarColor }
		}
		return {
			bottom: computedBottomMargin,
			padding: computedBottomPadding,
			left: computedLeft,
			right: computedRight,
			barHeight: computedBarHeight,
			barWidth: computedBarWidth,
			floating: isFloating,
			color: defaultBarColor,
			windowWidth,
			windowHeight: height,
		}
	}, [
		shouldShow,
		computedBottomMargin,
		computedBottomPadding,
		computedLeft,
		computedRight,
		computedBarHeight,
		computedBarWidth,
		isFloating,
		defaultBarColor,
		windowWidth,
		height,
	])

	const morphLayoutKey = `${enableSplitPlayerLayout}:${Math.round(windowWidth)}x${Math.round(height)}`
	const prevMorphLayoutKeyRef = useRef(morphLayoutKey)

	useEffect(() => {
		if (prevMorphLayoutKeyRef.current === morphLayoutKey) return
		prevMorphLayoutKeyRef.current = morphLayoutKey
		if (morphPhase$.peek() !== 'idle' || playerMounted$.peek()) return
		cover.set({
			x: 0,
			y: 0,
			size: 0,
			borderRadiusRatio: 0.5,
			followsScrollX: !enableSplitPlayerLayout,
		})
		title.set({
			x: 0,
			y: 0,
			fontSize: 22,
			visible: false,
			followsScrollX: !enableSplitPlayerLayout,
		})
	}, [
		morphLayoutKey,
		enableSplitPlayerLayout,
		morphPhase$,
		playerMounted$,
		cover,
		title,
	])

	const finalizeMorphOpen = useCallback(() => {
		clearMorphSafetyTimer()
		morphOpenSpringDoneRef.current = false
		morphOpenFadingRef.current = false
		morphOpenNavTriggeredSv.set(false)
		setDismissPreviewMounted(false)
		dismissDragging$.set(false)
		morphBusySv.set(false)
		transitionMode.set(0)
		progress.set(0)
		origin$.set(null)
		morphPhase$.set('idle')
	}, [
		clearMorphSafetyTimer,
		morphOpenNavTriggeredSv,
		dismissDragging$,
		morphBusySv,
		transitionMode,
		progress,
		origin$,
		morphPhase$,
	])

	const completeMorphOpenFade = useCallback(() => {
		if (morphOpenFadingRef.current) return
		morphOpenFadingRef.current = true
		clearMorphSafetyTimer()
		visibilitySv.set(0)
		morphSurfaceOpacity.set(
			withTiming(
				0,
				{
					duration: 105,
					easing: Easing.out(Easing.cubic),
				},
				(finished) => {
					if (finished) {
						scheduleOnRN(finalizeMorphOpen)
					}
				},
			),
		)
	}, [
		clearMorphSafetyTimer,
		visibilitySv,
		morphSurfaceOpacity,
		finalizeMorphOpen,
	])

	const finishMorphCancel = useCallback(() => {
		clearMorphSafetyTimer()
		morphOpenSpringDoneRef.current = false
		morphOpenFadingRef.current = false
		morphDismissSpringDoneRef.current = false
		morphDismissPoppedRef.current = false
		morphOpenNavTriggeredSv.set(false)
		setDismissPreviewMounted(false)
		dismissDragging$.set(false)
		morphBusySv.set(false)
		morphSurfaceOpacity.set(0)
		isDismissDragging.set(false)
		transitionMode.set(0)
		progress.set(0)
		origin$.set(null)
		morphPhase$.set('idle')
	}, [
		clearMorphSafetyTimer,
		morphOpenNavTriggeredSv,
		dismissDragging$,
		morphBusySv,
		morphSurfaceOpacity,
		isDismissDragging,
		transitionMode,
		progress,
		origin$,
		morphPhase$,
	])

	const startMorphOpen = useCallback(() => {
		clearMorphSafetyTimer()
		morphOpenSpringDoneRef.current = false
		morphOpenFadingRef.current = false
		origin$.set(captureCurrentOrigin())
		morphPhase$.set('opening')
	}, [clearMorphSafetyTimer, origin$, captureCurrentOrigin, morphPhase$])

	const commitMorphOpen = useCallback(() => {
		router.navigate({ pathname: '/player', params: { transition: 'morph' } })
		clearMorphSafetyTimer()
		morphSafetyTimerRef.current = setTimeout(() => {
			completeMorphOpenFade()
		}, 800)
	}, [router, clearMorphSafetyTimer, completeMorphOpenFade])

	useAnimatedReaction(
		() =>
			morphBusySv.value &&
			!morphOpenNavTriggeredSv.value &&
			transitionMode.value === 1 &&
			!isDismissDragging.value &&
			progress.value >= 0.84,
		(shouldNavigate, prev) => {
			if (shouldNavigate && !prev) {
				morphOpenNavTriggeredSv.set(true)
				scheduleOnRN(commitMorphOpen)
			}
		},
	)

	const markMorphOpenSpringDone = useCallback(() => {
		clearMorphSafetyTimer()
		morphOpenSpringDoneRef.current = true
		if (playerMounted$.peek()) {
			completeMorphOpenFade()
		} else if (!morphOpenNavTriggeredSv.get()) {
			morphOpenNavTriggeredSv.set(true)
			commitMorphOpen()
		} else {
			morphSafetyTimerRef.current = setTimeout(() => {
				completeMorphOpenFade()
			}, 800)
		}
	}, [
		clearMorphSafetyTimer,
		playerMounted$,
		completeMorphOpenFade,
		morphOpenNavTriggeredSv,
		commitMorphOpen,
	])

	const armMorphOpenFailsafe = useCallback(() => {
		clearMorphSafetyTimer()
		morphSafetyTimerRef.current = setTimeout(() => {
			markMorphOpenSpringDone()
		}, 1400)
	}, [clearMorphSafetyTimer, markMorphOpenSpringDone])

	useEffect(() => {
		if (
			morphPhase === 'opening' &&
			playerMounted &&
			morphOpenSpringDoneRef.current
		) {
			completeMorphOpenFade()
		}
	}, [morphPhase, playerMounted, completeMorphOpenFade])

	const prepareMorphDismiss = useCallback(() => {
		dismissDragging$.set(true)
		preparePlayerMorphDismissRef.current?.()
		startTransition(() => {
			setDismissPreviewMounted(true)
		})
	}, [dismissDragging$, preparePlayerMorphDismissRef])

	const cancelMorphDismiss = useCallback(() => {
		dismissDragging$.set(false)
		setDismissPreviewMounted(false)
		restorePlayerSlideAnimationRef.current?.()
	}, [dismissDragging$, restorePlayerSlideAnimationRef])

	useEffect(() => {
		prepareMorphDismissRef.current = prepareMorphDismiss
		cancelMorphDismissRef.current = cancelMorphDismiss
		return () => {
			if (prepareMorphDismissRef.current === prepareMorphDismiss) {
				prepareMorphDismissRef.current = null
			}
			if (cancelMorphDismissRef.current === cancelMorphDismiss) {
				cancelMorphDismissRef.current = null
			}
		}
	}, [
		prepareMorphDismissRef,
		cancelMorphDismissRef,
		prepareMorphDismiss,
		cancelMorphDismiss,
	])

	const finalizeMorphDismiss = useCallback(() => {
		if (morphDismissFinalizedRef.current) return
		morphDismissFinalizedRef.current = true
		clearMorphSafetyTimer()
		morphDismissSpringDoneRef.current = false
		morphDismissPoppedRef.current = false
		nowPlayingBarStore$.hiddenScreenActive.set(false)
		visibilitySv.set(1)
		morphSurfaceOpacity.set(0)
		setDismissPreviewMounted(false)
		dismissDragging$.set(false)
		isDismissDragging.set(false)
		morphBusySv.set(false)
		transitionMode.set(0)
		progress.set(0)
		origin$.set(null)
		morphPhase$.set('idle')
	}, [
		clearMorphSafetyTimer,
		visibilitySv,
		morphSurfaceOpacity,
		dismissDragging$,
		isDismissDragging,
		morphBusySv,
		transitionMode,
		progress,
		origin$,
		morphPhase$,
	])

	const tryFinalizeMorphDismiss = useCallback(() => {
		if (morphDismissSpringDoneRef.current && morphDismissPoppedRef.current) {
			finalizeMorphDismiss()
		}
	}, [finalizeMorphDismiss])

	const markMorphDismissSpringDone = useCallback(() => {
		morphDismissSpringDoneRef.current = true
		tryFinalizeMorphDismiss()
	}, [tryFinalizeMorphDismiss])

	const markMorphDismissPopped = useCallback(() => {
		morphDismissPoppedRef.current = true
		tryFinalizeMorphDismiss()
	}, [tryFinalizeMorphDismiss])

	useEffect(() => {
		ctxMorphDismissSpringDoneRef.current = markMorphDismissSpringDone
		return () => {
			if (ctxMorphDismissSpringDoneRef.current === markMorphDismissSpringDone) {
				ctxMorphDismissSpringDoneRef.current = null
			}
		}
	}, [ctxMorphDismissSpringDoneRef, markMorphDismissSpringDone])

	const startMorphDismiss = useCallback(
		(startProgress: number, velocity: number, springStartedOnUI = false) => {
			clearMorphSafetyTimer()
			morphDismissFinalizedRef.current = false
			morphDismissSpringDoneRef.current = false
			morphDismissPoppedRef.current = false
			morphBusySv.set(true)
			setDismissPreviewMounted(true)
			origin$.set(captureCurrentOrigin())
			morphPhase$.set('closing')
			transitionMode.set(1)
			visibilitySv.set(0)
			if (!springStartedOnUI) {
				progress.set(clamp(startProgress, 0.05, 1))
				morphSurfaceOpacity.set(1)
				// 立即在 UI 线程启动收起弹簧，消除松手停顿。
				progress.set(
					withSpring(0, { ...MORPH_SPRING, velocity }, (finished) => {
						if (finished) {
							scheduleOnRN(markMorphDismissSpringDone)
						}
					}),
				)
			}

			// 待 morphSurfaceOpacity=1 绘制后的下一帧再弹出 /player。
			morphDismissRaf1Ref.current = requestAnimationFrame(() => {
				morphDismissRaf1Ref.current = null
				const popFn = popPlayerForMorphRef.current
				if (popFn) {
					popFn(markMorphDismissPopped)
				} else {
					markMorphDismissPopped()
				}
			})
			morphSafetyTimerRef.current = setTimeout(() => {
				finalizeMorphDismiss()
			}, 1000)
		},
		[
			clearMorphSafetyTimer,
			morphBusySv,
			origin$,
			captureCurrentOrigin,
			morphPhase$,
			transitionMode,
			visibilitySv,
			progress,
			morphSurfaceOpacity,
			markMorphDismissSpringDone,
			popPlayerForMorphRef,
			markMorphDismissPopped,
			finalizeMorphDismiss,
		],
	)

	useEffect(() => {
		startMorphDismissRef.current = startMorphDismiss
		return () => {
			if (startMorphDismissRef.current === startMorphDismiss) {
				startMorphDismissRef.current = null
			}
		}
	}, [startMorphDismissRef, startMorphDismiss])

	const distance = Math.max(height * 0.72, 1)
	const start = useSharedValue(0)

	const expand = usePanGesture({
		enabled: shouldShow,
		activeOffsetY: -10,
		failOffsetX: [-12, 12],
		onActivate: () => {
			'worklet'
			if (morphBusySv.value) return
			transitionMode.set(1)
			isDismissDragging.set(false)
			morphOpenNavTriggeredSv.set(false)
			scrollX.set(0)
			cancelAnimation(progress)
			cancelAnimation(morphSurfaceOpacity)
			progress.set(0)
			start.set(0)
			morphSurfaceOpacity.set(1)
			scheduleOnRN(startMorphOpen)
		},
		onUpdate: (event) => {
			'worklet'
			if (morphBusySv.value) return
			progress.set(clamp(start.value - event.translationY / distance, 0, 1))
		},
		onDeactivate: (event) => {
			'worklet'
			if (morphBusySv.value) return
			const velocity = event.canceled ? 0 : -event.velocityY / distance
			const shouldOpen =
				!event.canceled && progress.value + velocity * 0.18 > 0.35
			if (shouldOpen) {
				morphBusySv.set(true)
				scheduleOnRN(armMorphOpenFailsafe)
				progress.set(
					withSpring(1, { ...MORPH_SPRING, velocity }, (finished) => {
						if (finished) {
							scheduleOnRN(markMorphOpenSpringDone)
						}
					}),
				)
			} else {
				progress.set(
					withSpring(0, { ...MORPH_SPRING, velocity }, (finished) => {
						if (finished) {
							scheduleOnRN(finishMorphCancel)
						}
					}),
				)
			}
		},
	})

	const SWIPE_THRESHOLD = 80

	const panGesture = usePanGesture({
		activeOffsetX: [-10, 10],
		failOffsetY: [-20, 20],
		onUpdate: (e) => {
			'worklet'
			if (e.translationX > 0 && !hasPrevSv.value) {
				boundarySwipeDir.set(e.translationX > SWIPE_THRESHOLD ? 1 : 0)
				return
			}
			if (e.translationX < 0 && !hasNextSv.value) {
				boundarySwipeDir.set(e.translationX < -SWIPE_THRESHOLD ? -1 : 0)
				return
			}
			boundarySwipeDir.set(0)
			dragOffset.set(e.translationX)
			if (
				e.translationX > SWIPE_THRESHOLD &&
				hapticFired.value !== 1 &&
				hasPrevSv.value
			) {
				hapticFired.set(1)
				scheduleOnRN(
					Haptics.performHaptics,
					Haptics.AndroidHaptics.Context_Click,
				)
			} else if (
				e.translationX < -SWIPE_THRESHOLD &&
				hapticFired.value !== -1 &&
				hasNextSv.value
			) {
				hapticFired.set(-1)
				scheduleOnRN(
					Haptics.performHaptics,
					Haptics.AndroidHaptics.Context_Click,
				)
			}
		},
		onDeactivate: () => {
			'worklet'
			if (dragOffset.value > SWIPE_THRESHOLD && hasPrevSv.value) {
				scheduleOnRN(handleSwipeSkipPrev)
			} else if (dragOffset.value < -SWIPE_THRESHOLD && hasNextSv.value) {
				scheduleOnRN(handleSwipeSkipNext)
			} else if (boundarySwipeDir.value === 1 && !hasPrevSv.value) {
				scheduleOnRN(handleBoundarySwipeToast, 'prev')
			} else if (boundarySwipeDir.value === -1 && !hasNextSv.value) {
				scheduleOnRN(handleBoundarySwipeToast, 'next')
			}
			dragOffset.set(withSpring(0, SPRING_SNAPPY))
			hapticFired.set(0)
			boundarySwipeDir.set(0)
		},
	})

	const outerTap = useTapGesture({
		onDeactivate: (e) => {
			if (!e.canceled) {
				scheduleOnRN(router.navigate, '/player')
			}
		},
	})

	const combinedGesture = useCompetingGestures(expand, panGesture, outerTap)

	const barVisible = currentTrack !== null && shouldShow && !isMorphing
	const snowLeft = left + 20
	const snowWidth = Math.max(0, barWidth - 40)
	const snowTopFromTop = height - bottomMargin - barHeight
	const snowBottomOffset = bottomMargin + barHeight - 2

	useEffect(() => {
		barGeometryRef.current = {
			bottomOffset: snowBottomOffset,
			snowLeft,
			snowWidth,
		}
		updateSnowBarRect({
			active:
				isChristmasSnowActive && barVisible && !reduceMotion && snowWidth > 0,
			left: snowLeft,
			right: snowLeft + snowWidth,
			top: snowTopFromTop,
		})
		updateNewYearBarRect({
			active:
				isNewYearAmbientActive && barVisible && !reduceMotion && snowWidth > 0,
			left: snowLeft,
			right: snowLeft + snowWidth,
			top: snowTopFromTop,
		})
	}, [
		barVisible,
		reduceMotion,
		isChristmasSnowActive,
		isNewYearAmbientActive,
		snowBottomOffset,
		snowLeft,
		snowTopFromTop,
		snowWidth,
	])

	useEffect(() => {
		return () => {
			updateSnowBarRect({ active: false, left: 0, right: 0, top: 0 })
			updateNewYearBarRect({ active: false, left: 0, right: 0, top: 0 })
		}
	}, [])

	useEffect(() => {
		const wasVisible = prevBarVisibleRef.current
		prevBarVisibleRef.current = barVisible

		if (!isChristmasSnowActive) {
			clearSnowBins()
			setShedBurst(null)
		} else if (wasVisible && !barVisible) {
			if (hasAccumulatedSnow()) {
				setShedBurst({
					id: ++burstIdRef.current,
					bins: getSnowBins(),
					bottomOffset: barGeometryRef.current.bottomOffset,
					snowLeft: barGeometryRef.current.snowLeft,
					snowWidth: barGeometryRef.current.snowWidth,
				})
			}
			clearSnowBins()
		} else if (!wasVisible && barVisible) {
			clearSnowBins()
		}

		if (!isNewYearAmbientActive) {
			clearNewYearPieces()
			setNewYearShedBurst(null)
		} else if (wasVisible && !barVisible) {
			if (hasAccumulatedNewYearPieces()) {
				setNewYearShedBurst({
					id: ++newYearBurstIdRef.current,
					pieces: getNewYearPieces(),
					bottomOffset: barGeometryRef.current.bottomOffset,
					leftOffset: barGeometryRef.current.snowLeft,
					width: barGeometryRef.current.snowWidth,
				})
			}
			clearNewYearPieces()
		} else if (!wasVisible && barVisible) {
			clearNewYearPieces()
		}
	}, [barVisible, isChristmasSnowActive, isNewYearAmbientActive])

	const miniBarOffset = useAnimatedStyle(() => {
		if (morphSurfaceOpacity.value > 0 && transitionMode.value === 1) {
			return {
				opacity: 1,
				transform: [{ translateY: -(bottomMarginSv.value - bottomMargin) }],
			}
		}
		const vis = visibilitySv.value
		return {
			opacity: Math.max(0, Math.min(1, vis * 1.25)),
			transform: [
				{
					translateY:
						-(bottomMarginSv.value - bottomMargin) +
						(1 - vis) * (bottomMarginSv.value + 92),
				},
			],
		}
	})

	const miniFade = useAnimatedStyle(() => ({
		opacity:
			morphSurfaceOpacity.value > 0 && transitionMode.value === 1
				? clamp(1 - progress.value * 5, 0, 1)
				: 1,
	}))

	const cachedPalette = currentTrackCover
		? readCachedPalette(currentTrackCover)
		: undefined
	const morphBgColor =
		playerTopColor ??
		(colorScheme === 'light'
			? (cachedPalette?.lightMuted?.hex ?? cachedPalette?.muted?.hex)
			: (cachedPalette?.darkMuted?.hex ?? cachedPalette?.muted?.hex)) ??
		colors.background

	const shortSide = Math.min(windowWidth, height)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const isTabletPortrait = isTablet && height > windowWidth
	const isLargeTabletPortrait = isLargeTablet && height > windowWidth
	const tabletContentMaxWidth = isLargeTabletPortrait
		? Math.min(windowWidth - 144, 680)
		: Math.min(windowWidth - 96, 620)
	const portraitAvailCoverHeight = Math.max(220, height - 460)
	const largeAvailCoverHeight = Math.max(240, height - 540)
	const fallbackCoverSize = isLargeTabletPortrait
		? Math.floor(
				Math.min(
					tabletContentMaxWidth * 0.72,
					largeAvailCoverHeight * 0.62,
					480,
				),
			)
		: isTabletPortrait
			? Math.floor(
					Math.min(
						tabletContentMaxWidth * 0.66,
						portraitAvailCoverHeight * 0.56,
						380,
					),
				)
			: Math.floor(Math.min(windowWidth - 120, portraitAvailCoverHeight - 24))
	const fallbackCoverX = windowWidth / 2
	const headerHeight = isLargeTablet ? 56 : 52
	const fallbackCoverY = insets.top + headerHeight + fallbackCoverSize / 2 + 24
	const artworkSize = Math.max(48, Math.min(windowWidth, height, 480))
	const fallbackCoverSv = useSharedValue<CoverTarget>({
		x: fallbackCoverX,
		y: fallbackCoverY,
		size: fallbackCoverSize,
		borderRadiusRatio: 0.5,
		followsScrollX: !enableSplitPlayerLayout,
	})
	const fallbackTitleSv = useSharedValue<TitleTarget>({
		x: 24,
		y: fallbackCoverY + fallbackCoverSize / 2 + 44,
		fontSize: isLargeTablet ? 28 : isTablet ? 24 : 22,
		visible: true,
		followsScrollX: !enableSplitPlayerLayout,
	})

	useEffect(() => {
		fallbackCoverSv.set({
			x: fallbackCoverX,
			y: fallbackCoverY,
			size: fallbackCoverSize,
			borderRadiusRatio: 0.5,
			followsScrollX: !enableSplitPlayerLayout,
		})
		fallbackTitleSv.set({
			x: 24,
			y: fallbackCoverY + fallbackCoverSize / 2 + 44,
			fontSize: isLargeTablet ? 28 : isTablet ? 24 : 22,
			visible: true,
			followsScrollX: !enableSplitPlayerLayout,
		})
	}, [
		fallbackCoverSv,
		fallbackTitleSv,
		fallbackCoverX,
		fallbackCoverY,
		fallbackCoverSize,
		enableSplitPlayerLayout,
		isLargeTablet,
		isTablet,
	])

	const morphSurfaceLayerStyle = useAnimatedStyle(() => ({
		opacity: morphSurfaceOpacity.value,
	}))

	const morphSurfaceRectStyle = useAnimatedStyle(() => {
		const p = clamp(progress.value, 0, 1)
		const remaining = 1 - p
		const rect = barRectSv.value
		const resolvedBarTop = Math.max(0, height - rect.bottom - rect.barHeight)
		return {
			top: resolvedBarTop * remaining,
			bottom: rect.bottom * remaining,
			left: rect.left * remaining,
			right: rect.right * remaining,
			borderTopLeftRadius: 24 * remaining,
			borderTopRightRadius: 24 * remaining,
			borderBottomLeftRadius: (rect.floating ? 24 : 0) * remaining,
			borderBottomRightRadius: (rect.floating ? 24 : 0) * remaining,
		}
	})

	const morphBodyCounterShiftStyle = useAnimatedStyle(() => {
		const p = clamp(progress.value, 0, 1)
		const remaining = 1 - p
		const rect = barRectSv.value
		const resolvedBarTop = Math.max(0, height - rect.bottom - rect.barHeight)
		return {
			transform: [
				{ translateX: -rect.left * remaining },
				{ translateY: -resolvedBarTop * remaining },
			],
		}
	})

	const morphBarTintStyle = useAnimatedStyle(() => {
		const p = clamp(progress.value, 0, 1)
		return {
			opacity: 1 - clamp(p / 0.24, 0, 1),
			backgroundColor: barRectSv.value.color,
		}
	})

	const morphMiniBarChromeStyle = useAnimatedStyle(() => ({
		opacity: clamp(1 - progress.value * 4.5, 0, 1),
	}))

	const morphElementsLayerStyle = useAnimatedStyle(() => {
		const showForSurface = morphSurfaceOpacity.value
		const showForDismissDrag =
			isDismissDragging.value &&
			transitionMode.value === 1 &&
			progress.value < 0.995
				? 1
				: 0
		return {
			opacity: Math.max(showForSurface, showForDismissDrag),
		}
	})

	const morphCoverStyle = useAnimatedStyle(() => {
		const p = clamp(progress.value, 0, 1)
		const rect = barRectSv.value
		const resolvedBarTop = Math.max(0, height - rect.bottom - rect.barHeight)
		const resolvedCenterY = resolvedBarTop + (rect.barHeight - rect.padding) / 2
		const resolvedImageX = rect.floating
			? rect.left + 24
			: insets.left + 20 + 24
		const measured = cover.value
		const hasMeasuredTarget = measured.size > 0
		const target = hasMeasuredTarget ? measured : fallbackCoverSv.value
		const size = target.size > 0 ? target.size : fallbackCoverSize
		const x = target.size > 0 ? target.x : fallbackCoverX
		const y = target.size > 0 ? target.y : fallbackCoverY
		const targetRadiusRatio = target.borderRadiusRatio
		const growth = p * p * (2 - p)
		const scale = (48 + (size - 48) * growth) / artworkSize
		const pageShift =
			hasMeasuredTarget && target.followsScrollX
				? scrollX.value * windowWidth
				: 0
		const rawRot = ((coverRotation.value % 360) + 360) % 360
		const signedRot = rawRot > 180 ? rawRot - 360 : rawRot
		const opacity = hasArtwork
			? hasMeasuredTarget && target.followsScrollX && scrollX.value > 0.5
				? 1 - clamp((p - 0.45) / 0.35, 0, 1)
				: 1
			: 0

		return {
			opacity,
			borderRadius:
				artworkSize *
				((rect.floating ? 0.5 : 0.25) * (1 - p) + targetRadiusRatio * p),
			transform: [
				{
					translateX:
						(resolvedImageX - imageX) * (1 - growth) +
						(x - imageX - pageShift + hintOffset.value) * growth,
				},
				{
					translateY: (resolvedCenterY - centerY) * (1 - p) + (y - centerY) * p,
				},
				{ scale },
				{ rotate: `${hasMeasuredTarget ? signedRot * p : 0}deg` },
			],
		}
	})

	const morphTitleStyle = useAnimatedStyle(() => {
		const p = clamp(progress.value, 0, 1)
		const rect = barRectSv.value
		const resolvedBarTop = Math.max(0, height - rect.bottom - rect.barHeight)
		const resolvedCenterY = resolvedBarTop + (rect.barHeight - rect.padding) / 2
		const resolvedImageX = rect.floating
			? rect.left + 24
			: insets.left + 20 + 24
		const resolvedTitleX = resolvedImageX + 36
		const resolvedTitleY = resolvedCenterY - 18
		const measured = title.value
		const t = measured.visible ? measured : fallbackTitleSv.value
		const canMorphTitle =
			t.visible && (!t.followsScrollX || scrollX.value <= 0.5)
		if (!canMorphTitle) {
			return {
				opacity: clamp(1 - p * 4, 0, 1),
				transform: [
					{ translateX: resolvedTitleX - titleX },
					{ translateY: resolvedTitleY - titleY },
					{ scale: 1 },
				],
			}
		}
		const travel = titleTravel.value
		const targetFontSize = t.fontSize > 0 ? t.fontSize : 22
		return {
			opacity: 1 - titleHandoff.value,
			transform: [
				{
					translateX:
						(resolvedTitleX - titleX) * (1 - travel) + (t.x - titleX) * travel,
				},
				{
					translateY:
						(resolvedTitleY - titleY) * (1 - travel) + (t.y - titleY) * travel,
				},
				{ scale: 1 + (targetFontSize / 14 - 1) * travel },
			],
		}
	})

	const playerStyle = floating
		? styles.nowPlayingBarFloat
		: styles.nowPlayingBarBottom

	return (
		<>
			<View
				pointerEvents='box-none'
				style={StyleSheet.absoluteFill}
			>
				{currentTrack && (
					<Animated.View
						pointerEvents={shouldShow && !isMorphing ? 'box-none' : 'none'}
						aria-hidden={!shouldShow || isMorphing}
						style={[
							styles.nowPlayingBarAnchor,
							{
								left,
								right,
								bottom: bottomMargin,
								height: barHeight,
							},
							miniBarOffset,
						]}
					>
						<ThemeProvider theme={effectiveTheme}>
							<GestureDetector gesture={combinedGesture}>
								<Animated.View
									style={[
										playerStyle,
										!floating && {
											paddingLeft: insets.left + 20,
											paddingRight: insets.right + 20,
										},
										{
											paddingBottom: bottomPadding,
											height: barHeight,
										},
										miniFade,
									]}
									testID='now-playing-bar'
								>
									<View
										style={[
											StyleSheet.absoluteFill,
											floating ? styles.floatSurface : styles.bottomSurface,
											{
												backgroundColor: barColor,
												borderColor: colors.outlineVariant,
												borderWidth: 0,
											},
										]}
									/>
									<View
										pointerEvents='none'
										style={StyleSheet.absoluteFill}
									>
										{isChristmasSnowActive && (
											<NowPlayingBarSnowCap isDark={effectiveTheme.dark} />
										)}
										{isNewYearAmbientActive && (
											<NowPlayingBarNewYearPetalsCap
												isDark={effectiveTheme.dark}
											/>
										)}
										{activeFestivalTheme === 'christmas' && (
											<NowPlayingBarChristmasOrnaments />
										)}
										{activeFestivalTheme === 'newyear' && (
											<NowPlayingBarNewYearOrnaments
												isDark={effectiveTheme.dark}
											/>
										)}
									</View>

									<View
										style={[
											styles.nowPlayingBarContent,
											Platform.OS === 'ios' &&
												styles.nowPlayingBarContentAboveProgress,
										]}
									>
										{/* 触摸由外层手势处理（点按、上滑打开播放器，左右滑切歌）；这一层只给遥控器 / 键盘提供焦点入口。 */}
										<Pressable
											style={styles.nowPlayingBarOpener}
											pointerEvents={Platform.isTV ? 'auto' : 'none'}
											testID='now-playing-open-player'
											onPress={() => {
												router.navigate('/player')
											}}
											accessibilityRole='button'
											accessibilityLabel='打开播放器'
										>
											<View style={styles.nowPlayingBarImageSlot}>
												<Image
													key={coverRenderKey}
													source={
														coverRef ??
														(currentTrackCover
															? { uri: currentTrackCover }
															: undefined)
													}
													style={[
														styles.nowPlayingBarImage,
														{
															borderColor: colors.primary,
															borderRadius: floating ? 24 : 12,
														},
														Platform.OS === 'ios' && {
															backgroundColor: colors.surfaceVariant,
														},
													]}
													recyclingKey={coverRenderKey}
													cachePolicy='memory-disk'
													contentFit='cover'
													priority='high'
													transition={0}
												/>
											</View>

											<View
												style={[
													styles.nowPlayingBarTextContainer,
													styles.relativeContainer,
												]}
											>
												{/* Normal state: displayed inline so the parent has height */}
												<Animated.View
													style={[normalOpacity, styles.normalTextContent]}
													pointerEvents='none'
												>
													<Text
														variant='titleSmall'
														numberOfLines={1}
														style={{ color: colors.onSurface }}
													>
														{currentTrack.title ?? '未知曲目'}
													</Text>
													<Text
														variant='bodySmall'
														numberOfLines={1}
														style={{ color: colors.onSurfaceVariant }}
													>
														{currentTrack.artist?.name ?? '未知'}
													</Text>
												</Animated.View>

												{/* Prev/next indicators: absolutely positioned on top */}
												<Animated.View
													style={[
														prevIndicatorOpacity,
														StyleSheet.absoluteFill,
														styles.centeredText,
													]}
													pointerEvents='none'
												>
													<Text
														variant='titleSmall'
														numberOfLines={1}
														style={{
															color: colors.onSurface,
															fontWeight: 'bold',
														}}
													>
														上一首
													</Text>
													<Text
														variant='bodySmall'
														numberOfLines={1}
														style={{ color: colors.onSurfaceVariant }}
													>
														{prevTrack?.title ?? ''}
													</Text>
												</Animated.View>

												<Animated.View
													style={[
														nextIndicatorOpacity,
														StyleSheet.absoluteFill,
														styles.centeredText,
													]}
													pointerEvents='none'
												>
													<Text
														variant='titleSmall'
														numberOfLines={1}
														style={{
															color: colors.onSurface,
															fontWeight: 'bold',
														}}
													>
														下一首
													</Text>
													<Text
														variant='bodySmall'
														numberOfLines={1}
														style={{ color: colors.onSurfaceVariant }}
													>
														{nextTrack?.title ?? ''}
													</Text>
												</Animated.View>
											</View>
										</Pressable>

										<View style={styles.nowPlayingBarControls}>
											<Touchable
												testID='now-playing-play-pause'
												style={styles.nowPlayingBarControlButton}
												onPress={() => void playPause(isPlaying)}
											>
												{isBuffering ? (
													<ActivityIndicator size='small' />
												) : (
													<Icon
														source={finalPlayingIndicator}
														size={24}
														color={colors.onSurface}
													/>
												)}
											</Touchable>

											<Touchable
												testID='now-playing-open-queue'
												style={styles.nowPlayingBarControlButton}
												onPress={() =>
													void usePlayerQueueSheetStore.getState().open({
														overridePrimaryColor: activeTabPrimary,
													})
												}
											>
												<Icon
													source='format-list-bulleted'
													size={20}
													color={colors.onSurface}
												/>
											</Touchable>
										</View>
									</View>

									<View
										style={[
											styles.nowPlayingBarProgressContainer,
											!floating
												? { left: 0, right: 0, bottom: bottomPadding }
												: { width: '88%', left: 26, right: 0 },
										]}
									>
										<ProgressBar />
									</View>
								</Animated.View>
							</GestureDetector>
						</ThemeProvider>
					</Animated.View>
				)}
			</View>

			{currentTrack && (
				<>
					<Animated.View
						pointerEvents='none'
						style={[
							StyleSheet.absoluteFill,
							styles.morphOverlayRoot,
							morphSurfaceLayerStyle,
						]}
					>
						<Animated.View style={[styles.morphSurface, morphSurfaceRectStyle]}>
							<Animated.View
								style={[
									{ width: windowWidth, height },
									morphBodyCounterShiftStyle,
								]}
							>
								<LinearGradient
									colors={[morphBgColor, parentTheme.colors.background]}
									start={{ x: 0, y: 0 }}
									end={{ x: 0, y: 1 }}
									style={StyleSheet.absoluteFill}
								/>
								<LinearGradient
									colors={
										colorScheme === 'light'
											? ['rgba(255, 255, 255, 0.4)', 'rgba(255, 255, 255, 0)']
											: ['rgba(0, 0, 0, 0.4)', 'rgba(0, 0, 0, 0)']
									}
									start={{ x: 0, y: 0 }}
									end={{ x: 0, y: 1 }}
									style={{
										position: 'absolute',
										top: 0,
										left: 0,
										right: 0,
										height: height * 0.5,
									}}
								/>
								{showMorphPreview && (
									<PlayerMorphPreview
										windowWidth={windowWidth}
										windowHeight={height}
										insets={insets}
										track={currentTrack}
										isPlaying={isPlaying}
										fallbackCoverSv={fallbackCoverSv}
										fallbackTitleSv={fallbackTitleSv}
										progress={progress}
										barRectSv={barRectSv}
										cover={cover}
										title={title}
										titleTravel={titleTravel}
										titleHandoff={titleHandoff}
										scrollX={scrollX}
									/>
								)}
							</Animated.View>
							<Animated.View
								style={[StyleSheet.absoluteFill, morphBarTintStyle]}
							/>
							{showMorphPreview && (
								<Animated.View
									style={[
										styles.morphMiniChromeRoot,
										{
											width: barWidth,
											height: barHeight,
											paddingBottom: bottomPadding,
										},
										!floating && {
											paddingLeft: insets.left + 20,
											paddingRight: insets.right + 20,
										},
										morphMiniBarChromeStyle,
									]}
								>
									<ThemeProvider theme={effectiveTheme}>
										<View
											style={[
												styles.nowPlayingBarContent,
												Platform.OS === 'ios' &&
													styles.nowPlayingBarContentAboveProgress,
											]}
										>
											<View style={styles.nowPlayingBarOpener}>
												<View style={styles.nowPlayingBarImageSlot} />
												<View style={styles.nowPlayingBarTextContainer}>
													<Text
														variant='titleSmall'
														numberOfLines={1}
														style={styles.morphHiddenTitleSpacer}
													>
														{currentTrack.title ?? '未知曲目'}
													</Text>
													<Text
														variant='bodySmall'
														numberOfLines={1}
														style={{ color: colors.onSurfaceVariant }}
													>
														{currentTrack.artist?.name ?? '未知'}
													</Text>
												</View>
											</View>
											<View style={styles.nowPlayingBarControls}>
												<View style={styles.nowPlayingBarControlButton}>
													<Icon
														source={finalPlayingIndicator}
														size={24}
														color={colors.onSurface}
													/>
												</View>
												<View style={styles.nowPlayingBarControlButton}>
													<Icon
														source='format-list-bulleted'
														size={20}
														color={colors.onSurface}
													/>
												</View>
											</View>
										</View>
										<View
											style={[
												styles.nowPlayingBarProgressContainer,
												!floating
													? { left: 0, right: 0, bottom: bottomPadding }
													: { width: '88%', left: 26, right: 0 },
											]}
										>
											<ProgressBar />
										</View>
									</ThemeProvider>
								</Animated.View>
							)}
						</Animated.View>
					</Animated.View>

					<Animated.View
						pointerEvents='none'
						style={[
							StyleSheet.absoluteFill,
							styles.morphElementsRoot,
							morphElementsLayerStyle,
						]}
					>
						<Animated.View
							style={[
								{
									position: 'absolute',
									left: imageX - artworkSize / 2,
									top: centerY - artworkSize / 2,
									width: artworkSize,
									height: artworkSize,
									overflow: 'hidden',
								},
								morphCoverStyle,
							]}
						>
							<Image
								key={`morph::${coverRenderKey}`}
								source={
									coverRef ??
									(currentTrackCover ? { uri: currentTrackCover } : undefined)
								}
								style={StyleSheet.absoluteFill}
								recyclingKey={`morph::${coverRenderKey}`}
								cachePolicy='memory-disk'
								contentFit='cover'
								priority='high'
								transition={0}
							/>
						</Animated.View>
						<Animated.View
							style={[
								styles.morphTitleAnchor,
								{
									left: titleX,
									top: titleY,
									maxWidth: Math.max(120, windowWidth - titleX - 24),
								},
								morphTitleStyle,
							]}
						>
							<Text
								variant='titleSmall'
								numberOfLines={1}
								style={{ color: colors.onSurface }}
							>
								{currentTrack.title ?? '未知曲目'}
							</Text>
						</Animated.View>
					</Animated.View>
				</>
			)}

			<NowPlayingBarSnowShedOverlay
				burstTrigger={shedBurst}
				isDark={effectiveTheme.dark}
				onFinished={handleShedFinished}
			/>
			<NowPlayingBarNewYearShedOverlay
				burstTrigger={newYearShedBurst}
				isDark={effectiveTheme.dark}
				onFinished={handleNewYearShedFinished}
			/>
		</>
	)
})

const styles = StyleSheet.create({
	progressBarContainer: {
		width: '100%',
	},
	progressBarTrack: {
		height: 2,
		overflow: 'hidden',
		position: 'relative',
	},
	progressBarIndicator: {
		height: 2,
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		right: 0,
	},
	morphOverlayRoot: {
		zIndex: 998,
	},
	morphElementsRoot: {
		zIndex: 999,
	},
	morphSurface: {
		position: 'absolute',
		overflow: 'hidden',
	},
	morphMiniChromeRoot: {
		position: 'absolute',
		top: 0,
		left: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
	morphHiddenTitleSpacer: {
		opacity: 0,
	},
	morphTitleAnchor: {
		position: 'absolute',
		transformOrigin: 'left top',
	},
	nowPlayingBarAnchor: {
		position: 'absolute',
		zIndex: 1,
	},
	nowPlayingBarBottom: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 20,
		position: 'relative',
		height: BAR_HEIGHT_BOTTOM,
	},
	nowPlayingBarFloat: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		borderRadius: 24,
		position: 'relative',
		height: BAR_HEIGHT_FLOAT,
	},
	bottomSurface: {
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		shadowColor: '#000',
		shadowOffset: {
			width: 0,
			height: -3,
		},
		shadowOpacity: 0.28,
		shadowRadius: 6,
		elevation: 8,
	},
	floatSurface: {
		borderRadius: 24,
		shadowColor: '#000',
		shadowOffset: {
			width: 0,
			height: 3,
		},
		shadowOpacity: 0.29,
		shadowRadius: 4.65,
		elevation: 7,
	},
	nowPlayingBarContent: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	// iOS 上封面的 zIndex 只在自己的父视图内生效，整块内容要提到进度条之上。
	nowPlayingBarContentAboveProgress: {
		zIndex: 2,
	},
	nowPlayingBarOpener: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
	},
	nowPlayingBarImageSlot: {
		width: 48,
		height: 48,
	},
	nowPlayingBarImage: {
		height: 48,
		width: 48,
		borderWidth: 1,
		zIndex: 2,
	},
	nowPlayingBarTextContainer: {
		marginLeft: 12,
		flex: 1,
		justifyContent: 'center',
		marginRight: 8,
	},
	relativeContainer: {
		position: 'relative',
	},
	normalTextContent: {
		flex: 1,
		justifyContent: 'center',
	},
	centeredText: {
		justifyContent: 'center',
	},
	nowPlayingBarControls: {
		flexDirection: 'row',
		alignItems: 'center',
		marginRight: 4,
	},
	nowPlayingBarControlButton: {
		borderRadius: 99999,
		padding: 10,
	},
	nowPlayingBarProgressContainer: {
		alignSelf: 'center',
		position: 'absolute',
		bottom: 0,
		zIndex: 1,
	},
})

PlayerContainer.displayName = 'PlayerContainer'

export default PlayerContainer
