import {
	Orpheus,
	PlaybackState,
	useAdjacentTracks,
	useIsPlaying,
	usePlaybackState,
} from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import { Image } from 'expo-image'
import { useRouter, useSegments } from 'expo-router'
import {
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import {
	AppState,
	Platform,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import {
	Directions,
	useTapGesture,
	usePanGesture,
	useFlingGesture,
	useCompetingGestures,
	GestureDetector,
	Touchable,
} from 'react-native-gesture-handler'
import { Icon, Text, ThemeProvider, useTheme } from 'react-native-paper'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import {
	NowPlayingBarSnowCap,
	NowPlayingBarSnowShedOverlay,
	type SnowShedBurstTrigger,
} from '@/components/christmas/NowPlayingBarSnow'
import { SPRING_SMOOTH, SPRING_SNAPPY } from '@/constants/motion'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useSmoothProgress from '@/hooks/player/useSmoothProgress'
import {
	nowPlayingBarStore$,
	shouldHideNowPlayingBar,
} from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'
import {
	getTabSavedBackground,
	resolveHomeTabFromRouteName,
	useExtractedBackgroundThemeColor,
} from '@/lib/theme/tabBackgroundColor'
import * as Haptics from '@/utils/haptics'
import { resolveTrackCover } from '@/utils/imageUrl'

import ActivityIndicator from './common/ActivityIndicator'

const ProgressBar = memo(function ProgressBar() {
	const { position: sharedProgress, duration: sharedDuration } =
		useSmoothProgress(false)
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
	}, [sharedTrackViewWidth, trackViewRef])

	return (
		<View style={styles.progressBarContainer}>
			<View
				ref={trackViewRef}
				style={[
					styles.progressBarTrack,
					// { backgroundColor: colors.outlineVariant },
				]}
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

const playPause = async () => {
	void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
	const isPlaying = await Orpheus.getIsPlaying()
	if (isPlaying) {
		void Orpheus.pause()
	} else {
		await Orpheus.play()
	}
}

function NowPlayingBar() {
	const segments = useSegments()
	// hiddenScreenActive 在离开隐藏页面后会保持到返回动画结束，避免转场过程中
	// 提前显示；segments 判断则保证进入隐藏页面时立即隐藏。
	const hiddenScreenActive = useValue(nowPlayingBarStore$.hiddenScreenActive)
	const shouldShow =
		!hiddenScreenActive && !shouldHideNowPlayingBar(segments.join('/'))

	return <NowPlayingBarContent shouldShow={shouldShow} />
}

const NowPlayingBarContent = memo(function NowPlayingBarContent({
	shouldShow,
}: {
	shouldShow: boolean
}) {
	const parentTheme = useTheme()
	const colorScheme = useColorScheme()
	const isPlaying = useIsPlaying()
	const state = usePlaybackState()
	const currentTrack = useCurrentTrack()
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { width: windowWidth } = useWindowDimensions()
	const isVisible = currentTrack !== null
	const segments = useSegments()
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
	const isOnTabsRoute = segments[0] === '(tabs)'
	const isOnModalRoute = segments[0] === 'modal'
	const bottomBarHeight = isOnTabsRoute
		? tabBarHeight
		: isOnModalRoute
			? retainedBottomTabBarHeight
			: 0

	const nowPlayingBarStyle = useAppStore((s) => s.settings.nowPlayingBarStyle)
	const enableTabBackgroundThemeColor = useAppStore(
		(s) => s.settings.enableTabBackgroundThemeColor ?? false,
	)
	const enableChristmasTheme = useAppStore(
		(s) => s.settings.enableChristmasTheme ?? true,
	)
	const snowAccumulationSv = useSharedValue(0)
	const [shedBurst, setShedBurst] = useState<SnowShedBurstTrigger | null>(null)
	const burstIdRef = useRef(0)
	const prevActiveVisibleRef = useRef(false)
	const [isAppActive, setIsAppActive] = useState(
		AppState.currentState === 'active',
	)

	useEffect(() => {
		const subscription = AppState.addEventListener('change', (status) => {
			setIsAppActive(status === 'active')
		})
		return () => subscription.remove()
	}, [])

	const handleShedFinished = useCallback((id: number) => {
		setShedBurst((prev) => (prev?.id === id ? null : prev))
	}, [])

	const barGeometryRef = useRef({
		bottomOffset: 0,
		horizontalMargin: 12,
		maxWidth: undefined as number | undefined,
	})

	const startSnowAccumulation = useCallback(
		(fromValue?: number) => {
			cancelAnimation(snowAccumulationSv)
			const current =
				fromValue !== undefined ? fromValue : snowAccumulationSv.get()
			if (fromValue !== undefined) {
				snowAccumulationSv.set(fromValue)
			}
			const clamped = Math.max(0, Math.min(1, current))
			const remaining = Math.max(0.08, 1 - clamped)
			snowAccumulationSv.set(
				withTiming(1, {
					duration: 24000 * remaining,
					easing: Easing.out(Easing.quad),
				}),
			)
		},
		[snowAccumulationSv],
	)

	const triggerSwipeSnowShake = useCallback(() => {
		if (!enableChristmasTheme) return
		const currentAcc = snowAccumulationSv.get()
		if (currentAcc <= 0.2) return
		const geom = barGeometryRef.current
		setShedBurst({
			id: ++burstIdRef.current,
			intensity: currentAcc * 0.55,
			bottomOffset: geom.bottomOffset,
			horizontalMargin: geom.horizontalMargin,
			maxWidth: geom.maxWidth,
		})
		startSnowAccumulation(currentAcc * 0.65)
	}, [enableChristmasTheme, snowAccumulationSv, startSnowAccumulation])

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

	const normalOpacity = useAnimatedStyle(() => ({
		opacity: 1 - Math.min(Math.abs(dragOffset.value) / 40, 1),
	}))

	const prevIndicatorOpacity = useAnimatedStyle(() => ({
		opacity: Math.min(Math.max(dragOffset.value / 40, 0), 1),
	}))

	const nextIndicatorOpacity = useAnimatedStyle(() => ({
		opacity: Math.min(Math.max(-dragOffset.value / 40, 0), 1),
	}))

	const navigateOnPlayerUpFling = useFlingGesture({
		direction: Directions.UP,
		onActivate: () => {
			scheduleOnRN(router.navigate, '/player')
		},
	})

	const SWIPE_THRESHOLD = 80

	const panGesture = usePanGesture({
		activeOffsetX: [-10, 10],
		failOffsetY: [-20, 20],
		onUpdate: (e) => {
			'worklet'
			if (
				(e.translationX > 0 && !hasPrevSv.value) ||
				(e.translationX < 0 && !hasNextSv.value)
			) {
				return
			}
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
				scheduleOnRN(triggerSwipeSnowShake)
				scheduleOnRN(() => void Orpheus.skipToPrevious())
			} else if (dragOffset.value < -SWIPE_THRESHOLD && hasNextSv.value) {
				scheduleOnRN(triggerSwipeSnowShake)
				scheduleOnRN(() => void Orpheus.skipToNext())
			}
			dragOffset.set(withSpring(0, SPRING_SNAPPY))
			hapticFired.set(0)
		},
	})

	const outerTap = useTapGesture({
		onDeactivate: (e) => {
			if (!e.canceled) {
				scheduleOnRN(router.navigate, '/player')
			}
		},
	})

	const combinedGesture = useCompetingGestures(
		navigateOnPlayerUpFling,
		panGesture,
		outerTap,
	)

	const playerStyle =
		nowPlayingBarStyle === 'bottom'
			? [styles.nowPlayingBarBottom]
			: [styles.nowPlayingBarFloat]

	const isFloatingWide =
		nowPlayingBarStyle !== 'bottom' &&
		windowWidth - insets.left - insets.right >= 720
	const floatingWideWidth = isFloatingWide
		? Math.min(windowWidth - insets.left - insets.right - 40, 640)
		: undefined

	// 根级覆盖层使用原生 Tab 栏的完整高度，安全区只补一次。
	const isDocked = nowPlayingBarStyle === 'bottom' && Platform.OS !== 'ios'
	const bottomMargin = isDocked
		? bottomBarHeight
		: Math.max(bottomBarHeight, insets.bottom) + 10
	const bottomPadding = isDocked && bottomBarHeight === 0 ? insets.bottom : 0

	const reduceMotion = useReducedMotion()
	// 沉浸模式下播放条瞬时显示/隐藏，不做任何过渡。
	const disableTransition = reduceMotion

	const bottomMarginSv = useSharedValue(bottomMargin)
	const visibilitySv = useSharedValue(shouldShow ? 1 : 0)

	useEffect(() => {
		if (disableTransition) {
			bottomMarginSv.set(bottomMargin)
		} else {
			bottomMarginSv.set(withSpring(bottomMargin, SPRING_SMOOTH))
		}
	}, [bottomMargin, bottomMarginSv, disableTransition])

	useEffect(() => {
		if (disableTransition) {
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
	}, [shouldShow, visibilitySv, disableTransition])

	const activeVisible = shouldShow && isVisible
	const snowBarHeight =
		nowPlayingBarStyle === 'bottom' ? 70 + bottomPadding : 48
	const snowHorizontalMargin =
		nowPlayingBarStyle === 'bottom'
			? 8
			: isFloatingWide
				? 0
				: Math.max(insets.left, insets.right) + 34
	const snowMaxWidth =
		isFloatingWide && floatingWideWidth ? floatingWideWidth - 28 : undefined
	const snowBottomOffset = bottomMargin + snowBarHeight - 10

	useEffect(() => {
		barGeometryRef.current = {
			bottomOffset: snowBottomOffset,
			horizontalMargin: snowHorizontalMargin,
			maxWidth: snowMaxWidth,
		}
	}, [snowBottomOffset, snowHorizontalMargin, snowMaxWidth])

	useEffect(() => {
		const wasVisible = prevActiveVisibleRef.current
		prevActiveVisibleRef.current = activeVisible

		if (!enableChristmasTheme) {
			cancelAnimation(snowAccumulationSv)
			snowAccumulationSv.set(0)
			return
		}

		if (wasVisible && !activeVisible) {
			const currentAcc = snowAccumulationSv.get()
			if (currentAcc > 0.06) {
				setShedBurst({
					id: ++burstIdRef.current,
					intensity: currentAcc,
					bottomOffset: barGeometryRef.current.bottomOffset,
					horizontalMargin: barGeometryRef.current.horizontalMargin,
					maxWidth: barGeometryRef.current.maxWidth,
				})
			}
			cancelAnimation(snowAccumulationSv)
			snowAccumulationSv.set(withTiming(0, { duration: 120 }))
			return
		}

		if (!isAppActive) {
			cancelAnimation(snowAccumulationSv)
			return
		}

		if (activeVisible) {
			if (disableTransition) {
				cancelAnimation(snowAccumulationSv)
				snowAccumulationSv.set(0.85)
			} else if (!wasVisible) {
				startSnowAccumulation(0)
			} else {
				startSnowAccumulation()
			}
		}
	}, [
		activeVisible,
		disableTransition,
		enableChristmasTheme,
		isAppActive,
		snowAccumulationSv,
		startSnowAccumulation,
	])

	const containerAnimatedStyle = useAnimatedStyle(() => ({
		opacity: Math.max(0, Math.min(1, visibilitySv.value * 1.25)),
		transform: [
			{
				translateY:
					-bottomMarginSv.value +
					(1 - visibilitySv.value) * (bottomMarginSv.value + 92),
			},
		],
	}))

	return (
		<>
			<Animated.View
				pointerEvents={shouldShow ? 'box-none' : 'none'}
				style={[styles.nowPlayingBarContainer, containerAnimatedStyle]}
			>
				{isVisible && (
					<ThemeProvider theme={effectiveTheme}>
						<GestureDetector gesture={combinedGesture}>
							<View
								style={[
									playerStyle,
									nowPlayingBarStyle !== 'bottom' &&
										(isFloatingWide
											? {
													width: floatingWideWidth,
													flex: 0,
													alignSelf: 'center',
													marginHorizontal: 0,
												}
											: {
													marginLeft: insets.left + 20,
													marginRight: insets.right + 20,
												}),
									nowPlayingBarStyle === 'bottom' && {
										paddingLeft: insets.left + 20,
										paddingRight: insets.right + 20,
									},
									{
										backgroundColor: backgroundColor ?? colors.elevation.level2,
										borderColor: colors.outlineVariant,
										borderWidth: 0,
										paddingBottom: bottomPadding,
										height:
											nowPlayingBarStyle === 'bottom'
												? 70 + bottomPadding
												: undefined,
									},
								]}
								testID='now-playing-bar'
							>
								{enableChristmasTheme && (
									<NowPlayingBarSnowCap
										accumulationSv={snowAccumulationSv}
										isDark={effectiveTheme.dark}
										isBottomStyle={nowPlayingBarStyle === 'bottom'}
									/>
								)}
								<View style={styles.nowPlayingBarContent}>
									<Image
										source={{
											uri:
												resolveTrackCover(
													currentTrack.uniqueKey,
													currentTrack.coverUrl,
												) ?? undefined,
										}}
										style={[
											styles.nowPlayingBarImage,
											{
												borderColor: colors.primary,
												borderRadius: nowPlayingBarStyle === 'bottom' ? 12 : 24,
											},
										]}
										recyclingKey={currentTrack.uniqueKey}
										cachePolicy={'disk'}
									/>

									<View
										style={[
											styles.nowPlayingBarTextContainer,
											{ position: 'relative' },
										]}
									>
										{/* Normal state: displayed inline so the parent has height */}
										<Animated.View
											style={[
												normalOpacity,
												{ flex: 1, justifyContent: 'center' },
											]}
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
												{ justifyContent: 'center' },
											]}
											pointerEvents='none'
										>
											<Text
												variant='titleSmall'
												numberOfLines={1}
												style={{ color: colors.onSurface, fontWeight: 'bold' }}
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
												{ justifyContent: 'center' },
											]}
											pointerEvents='none'
										>
											<Text
												variant='titleSmall'
												numberOfLines={1}
												style={{ color: colors.onSurface, fontWeight: 'bold' }}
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

									<View style={styles.nowPlayingBarControls}>
										<Touchable
											style={styles.nowPlayingBarControlButton}
											onPress={() => playPause()}
										>
											{state === PlaybackState.BUFFERING ? (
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
										nowPlayingBarStyle === 'bottom'
											? { left: 0, right: 0, bottom: bottomPadding }
											: { width: '88%', left: 26, right: 0 },
									]}
								>
									<ProgressBar />
								</View>
							</View>
						</GestureDetector>
					</ThemeProvider>
				)}
			</Animated.View>
			<NowPlayingBarSnowShedOverlay
				burstTrigger={shedBurst}
				isDark={effectiveTheme.dark}
				onFinished={handleShedFinished}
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
	nowPlayingBarContainer: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
	},
	nowPlayingBarBottom: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		borderTopLeftRadius: 24,
		borderTopRightRadius: 24,
		paddingHorizontal: 20,
		position: 'relative',
		height: 70,
	},
	nowPlayingBarFloat: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		borderRadius: 24,
		marginHorizontal: 20,
		position: 'relative',
		height: 48,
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

NowPlayingBar.displayName = 'NowPlayingBar'

export default NowPlayingBar
