import { useIsPlaying, useSpectrumVisualizerEnabled } from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import type { ImageRef } from 'expo-image'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import {
	memo,
	type ComponentProps,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import type { ColorSchemeName } from 'react-native'
import {
	StyleSheet,
	TouchableOpacity,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Text, TouchableRipple, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useFrameCallback,
	useSharedValue,
} from 'react-native-reanimated'

import IconButton from '@/components/common/IconButton'
import ChristmasLikeBurst from '@/features/player/components/visuals/ChristmasLikeBurst'
import { usePlayerChristmasThemeEnabled } from '@/features/player/components/visuals/playerChristmasTheme'
import SkinThumbUpBurst from '@/features/player/components/visuals/SkinThumbUpBurst'
import {
	ChristmasCoverHalo,
	HarmonicWaveVisualizer,
	SpectrumVisualizer,
} from '@/features/player/components/visuals/SpectrumVisualizer'
import { useThumbUpVideo } from '@/hooks/mutations/bilibili/video'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useGetVideoIsThumbUp } from '@/hooks/queries/bilibili/video'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { usePlayerStore } from '@/hooks/stores/usePlayerStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import {
	SQUIRCLE_CORNER_SMOOTHING,
	SQUIRCLE_RADIUS_RATIO,
} from '@/theme/dimensions'
import { getGradientColors } from '@/utils/color'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'

export const TrackInfo = memo(function TrackInfo({
	onArtistPress,
	onPressCover,
	onDoublePressCover,
	onLongPressCover,
	coverAnchorRef,
	coverHidden = false,
	coverRef,
	part = 'all',
	coverMaxSize,
	spectrumVisibleHeight,
	coverAnimatedStyle,
	forceCircle = false,
	externalThumbUpBurstSignal,
	hideSpectrum = false,
	spectrumMaxBarHeight,
	suspendVisuals = false,
}: {
	onArtistPress: () => void
	onPressCover: () => void
	onDoublePressCover?: () => void
	onLongPressCover?: () => void
	coverAnchorRef?: RefObject<View | null>
	coverHidden?: boolean
	coverRef: ImageRef | null
	/** 横屏时封面和信息分到两列，分别渲染 */
	part?: 'all' | 'cover' | 'info'
	/** 横屏时封面边长上限 */
	coverMaxSize?: number
	/** 横屏时左侧可见高度，用于对超出上下边界的音浪做模糊渐隐 */
	spectrumVisibleHeight?: number
	/** 切歌时独立的封面淡入淡出动画样式 */
	coverAnimatedStyle?: ComponentProps<typeof Animated.View>['style']
	/** 强制封面以正圆显示（用于分栏播放器布局） */
	forceCircle?: boolean
	/** 外部（如键盘快捷键）触发点赞特效信号 */
	externalThumbUpBurstSignal?: number
	/** 外部接管频谱展示时隐藏内置频谱（例如手机端紧凑分栏布局） */
	hideSpectrum?: boolean
	/** 环形频谱最大向外延展高度（用于手机紧凑封面场景） */
	spectrumMaxBarHeight?: number
	/** 布局切换动画期间暂停频谱绘制与封面旋转以减少渲染竞争 */
	suspendVisuals?: boolean
}) {
	const { colors } = useTheme()
	const { width: screenWidth, height: screenHeight } = useWindowDimensions()

	const colorScheme: ColorSchemeName = useColorScheme()
	const isDark: boolean = colorScheme === 'dark'

	const currentTrack = useCurrentTrack()
	const orpheusTrack = usePlayerStore((state) => state.orpheusTrack)
	const isPlaying = useIsPlaying()
	const isPodcast = useValue(playbackContextStore$.context.mode) === 'podcast'
	const [isTitleExpanded, setIsTitleExpanded] = useState(false)
	const [thumbUpBurstSignal, setThumbUpBurstSignal] = useState(0)
	const [failedCoverStage, setFailedCoverStage] = useState<{
		uri: string
		stage: 1 | 2
	} | null>(null)
	const activeSkin = useActiveSkin()
	const effectiveThumbUpBurstSignal =
		thumbUpBurstSignal + (externalThumbUpBurstSignal ?? 0)

	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()
	const isPlayerChristmasTheme = usePlayerChristmasThemeEnabled()
	const spectrumStyle = useAppStore((state) =>
		state.settings.spectrumVisualizerStyle === 'wave' ? 'wave' : 'native',
	)
	const rotatePlayerCover = useAppStore(
		(state) =>
			(state.settings as { rotatePlayerCover?: boolean }).rotatePlayerCover ??
			false,
	)
	const rotatePlayerCoverDirection = useAppStore(
		(state) => state.settings.rotatePlayerCoverDirection ?? 'cw',
	)
	const allowCoverRotation = rotatePlayerCover && (!isPodcast || forceCircle)

	const rotation = useSharedValue(0)
	const rotationDirection = useSharedValue(
		rotatePlayerCoverDirection === 'ccw' ? -1 : 1,
	)

	useEffect(() => {
		rotationDirection.set(rotatePlayerCoverDirection === 'ccw' ? -1 : 1)
	}, [rotatePlayerCoverDirection, rotationDirection])

	const frameCallback = useFrameCallback((frameInfo) => {
		'worklet'
		const delta = frameInfo.timeSincePreviousFrame ?? 16.6
		const step = (360 / 20000) * delta * rotationDirection.value
		rotation.set((((rotation.value + step) % 360) + 360) % 360)
	}, false)

	const animatedRotateStyle = useAnimatedStyle(() => ({
		transform: [{ rotate: `${rotation.value}deg` }],
	}))

	useLayoutEffect(() => {
		rotation.set(0)
	}, [currentTrack?.uniqueKey, rotation])

	useEffect(() => {
		const shouldAnimate = allowCoverRotation && isPlaying && !suspendVisuals
		frameCallback.setActive(shouldAnimate)
		if (!allowCoverRotation) {
			rotation.set(0)
		}
	}, [allowCoverRotation, isPlaying, suspendVisuals, frameCallback, rotation])

	const { data: isThumbUp, isPending: isThumbUpPending } = useGetVideoIsThumbUp(
		currentTrack?.source === 'bilibili'
			? currentTrack?.bilibiliMetadata.bvid
			: undefined,
	)
	const { mutate: doThumbUpAction } = useThumbUpVideo()

	const isBilibiliVideo = currentTrack?.source === 'bilibili'

	const { color1, color2 } = getGradientColors(
		currentTrack?.title ?? '',
		isDark,
	)

	const firstChar =
		currentTrack &&
		(currentTrack.title.length > 0
			? currentTrack?.title.charAt(0).toUpperCase()
			: undefined)

	const rawCoverCandidate = currentTrack
		? (resolveTrackCover(
				currentTrack.uniqueKey,
				currentTrack.coverUrl ??
					(orpheusTrack?.id === currentTrack.uniqueKey
						? orpheusTrack.artwork
						: null),
			) ?? null)
		: null
	const resizedCoverUri = resolveBilibiliImageUrl(rawCoverCandidate) ?? null
	const fallbackRawCoverUri =
		rawCoverCandidate && rawCoverCandidate.startsWith('http:')
			? rawCoverCandidate.replace('http:', 'https:')
			: rawCoverCandidate
	const currentFailedStage =
		resizedCoverUri && failedCoverStage?.uri === resizedCoverUri
			? failedCoverStage.stage
			: 0
	const effectiveCoverUri =
		currentFailedStage === 0
			? resizedCoverUri
			: currentFailedStage === 1 &&
				  fallbackRawCoverUri &&
				  fallbackRawCoverUri !== resizedCoverUri
				? fallbackRawCoverUri
				: null
	const coverImageSource = useMemo(
		() => (effectiveCoverUri ? { uri: effectiveCoverUri } : null),
		[effectiveCoverUri],
	)
	const coverRenderKey = `${currentTrack?.uniqueKey ?? 'none'}::${effectiveCoverUri ?? 'fallback'}`

	const onThumbUpPress = () => {
		if (isThumbUpPending || !isBilibiliVideo || !currentTrack) return
		if (!isThumbUp) {
			setThumbUpBurstSignal((signal) => signal + 1)
		}
		doThumbUpAction({
			bvid: currentTrack.bilibiliMetadata.bvid,
			like: !isThumbUp,
			track: currentTrack,
		})
	}

	useEffect(() => {
		setIsTitleExpanded(false)
	}, [currentTrack?.uniqueKey])

	const lastCoverTapAtRef = useRef(0)
	const singleCoverTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	)
	const longPressHandledRef = useRef(false)

	useEffect(() => {
		return () => {
			if (singleCoverTapTimerRef.current) {
				clearTimeout(singleCoverTapTimerRef.current)
				singleCoverTapTimerRef.current = null
			}
		}
	}, [])

	const handleCoverPress = useCallback(() => {
		if (longPressHandledRef.current) {
			longPressHandledRef.current = false
			return
		}
		if (!onDoublePressCover) {
			onPressCover()
			return
		}
		const now = Date.now()
		if (now - lastCoverTapAtRef.current <= 260) {
			lastCoverTapAtRef.current = 0
			if (singleCoverTapTimerRef.current) {
				clearTimeout(singleCoverTapTimerRef.current)
				singleCoverTapTimerRef.current = null
			}
			onDoublePressCover()
			return
		}
		lastCoverTapAtRef.current = now
		if (singleCoverTapTimerRef.current) {
			clearTimeout(singleCoverTapTimerRef.current)
		}
		singleCoverTapTimerRef.current = setTimeout(() => {
			singleCoverTapTimerRef.current = null
			onPressCover()
		}, 240)
	}, [onDoublePressCover, onPressCover])

	const handleCoverLongPress = useMemo(() => {
		if (!onLongPressCover) return undefined
		return () => {
			longPressHandledRef.current = true
			if (singleCoverTapTimerRef.current) {
				clearTimeout(singleCoverTapTimerRef.current)
				singleCoverTapTimerRef.current = null
			}
			lastCoverTapAtRef.current = 0
			onLongPressCover()
		}
	}, [onLongPressCover])

	if (!currentTrack) return null

	const shortSide = Math.min(screenWidth, screenHeight)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const isTabletPortrait = isTablet && screenHeight > screenWidth
	const isLargeTabletPortrait = isLargeTablet && screenHeight > screenWidth
	const tabletContentMaxWidth = isLargeTabletPortrait
		? Math.min(screenWidth - 144, 680)
		: Math.min(screenWidth - 96, 620)
	const portraitAvailCoverHeight = Math.max(220, screenHeight - 460)
	const largeAvailCoverHeight = Math.max(240, screenHeight - 540)
	const coverSizeRect = isLargeTabletPortrait
		? Math.floor(
				Math.min(
					tabletContentMaxWidth * 0.78,
					largeAvailCoverHeight * 0.68,
					520,
				),
			)
		: isTabletPortrait
			? Math.floor(
					Math.min(
						tabletContentMaxWidth * 0.72,
						portraitAvailCoverHeight * 0.62,
						420,
					),
				)
			: Math.floor(Math.min(screenWidth - 80, portraitAvailCoverHeight))
	const coverSizeCircle = isLargeTabletPortrait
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
			: Math.floor(Math.min(screenWidth - 120, portraitAvailCoverHeight - 24))

	const podcast = isPodcast
	const baseSize = podcast ? coverSizeRect : coverSizeCircle
	const coverSize = coverMaxSize ? coverMaxSize : baseSize
	const coverBorderRadius =
		podcast && !forceCircle ? coverSize * SQUIRCLE_RADIUS_RATIO : coverSize / 2
	const showSpectrum =
		!hideSpectrum && (!podcast || forceCircle) && enableSpectrumVisualizer
	const showChristmasCoverHalo =
		!hideSpectrum &&
		(!podcast || forceCircle) &&
		!enableSpectrumVisualizer &&
		isPlayerChristmasTheme
	const hasCoverHalo = showSpectrum || showChristmasCoverHalo
	const portraitSlotHeight = isLargeTabletPortrait
		? hasCoverHalo
			? Math.max(coverSize + 104, coverSizeRect + 44)
			: coverSizeRect + 36
		: hasCoverHalo
			? Math.max(coverSize + 96, coverSizeRect + 48)
			: coverSizeRect + 48

	return (
		<View
			style={[
				{
					position: 'relative',
				},
				part === 'cover'
					? { flex: 1, justifyContent: 'center', alignItems: 'center' }
					: null,
			]}
		>
			{part !== 'info' && (
				<View
					style={[
						styles.coverContainer,
						{ height: portraitSlotHeight, overflow: 'visible' },
						coverMaxSize
							? {
									width: coverMaxSize,
									height: coverMaxSize,
									paddingHorizontal: 0,
									justifyContent: 'center',
									alignItems: 'center',
									overflow: 'visible',
								}
							: null,
					]}
				>
					{hasCoverHalo && (
						<View
							pointerEvents='none'
							style={[
								StyleSheet.absoluteFill,
								{
									alignItems: 'center',
									justifyContent: 'center',
									overflow: 'visible',
									zIndex: 0,
									opacity: coverHidden ? 0 : 1,
								},
							]}
						>
							{showSpectrum ? (
								spectrumStyle === 'wave' ? (
									<HarmonicWaveVisualizer
										isPlaying={isPlaying && !suspendVisuals}
										size={coverSize}
										color={colors.primary}
										secondaryColor={colors.tertiary}
										verticalVisibleSpan={spectrumVisibleHeight}
										maxBarHeight={spectrumMaxBarHeight}
										christmasTheme={isPlayerChristmasTheme}
									/>
								) : (
									<SpectrumVisualizer
										isPlaying={isPlaying && !suspendVisuals}
										size={coverSize}
										color={colors.primary}
										verticalVisibleSpan={spectrumVisibleHeight}
										maxBarHeight={spectrumMaxBarHeight}
										christmasTheme={isPlayerChristmasTheme}
									/>
								)
							) : (
								<ChristmasCoverHalo
									isPlaying={isPlaying && !suspendVisuals}
									size={coverSize}
									verticalVisibleSpan={spectrumVisibleHeight}
									maxBarHeight={spectrumMaxBarHeight}
								/>
							)}
						</View>
					)}
					<Animated.View
						style={[
							{ width: coverSize, height: coverSize, zIndex: 1 },
							coverAnimatedStyle,
						]}
					>
						<View
							ref={coverAnchorRef}
							collapsable={false}
							style={{
								width: coverSize,
								height: coverSize,
								opacity: coverHidden ? 0 : 1,
							}}
						>
							<TouchableOpacity
								activeOpacity={0.8}
								onPress={handleCoverPress}
								onLongPress={handleCoverLongPress}
								delayLongPress={360}
								accessibilityRole='button'
								accessibilityLabel={podcast ? '查看字幕' : '查看歌词'}
								accessibilityHint={
									onDoublePressCover ? '双击切换 MV 模式' : undefined
								}
								style={{ width: coverSize, height: coverSize }}
								testID='player-cover'
							>
								<Animated.View
									style={[
										{ width: coverSize, height: coverSize },
										animatedRotateStyle,
									]}
								>
									<SquircleView
										style={{
											width: coverSize,
											height: coverSize,
											borderRadius: coverBorderRadius,
											overflow: 'hidden',
										}}
										cornerSmoothing={SQUIRCLE_CORNER_SMOOTHING}
									>
										{!coverImageSource && !coverRef ? (
											<LinearGradient
												colors={[color1, color2]}
												style={[
													styles.coverGradient,
													{ borderRadius: coverBorderRadius },
												]}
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
										) : (
											<Image
												key={coverRenderKey}
												recyclingKey={coverRenderKey}
												source={coverRef ?? coverImageSource ?? undefined}
												style={{
													width: coverSize,
													height: coverSize,
													borderRadius: coverBorderRadius,
												}}
												contentFit='cover'
												cachePolicy='memory-disk'
												priority='high'
												transition={0}
												onError={() => {
													if (!resizedCoverUri) return
													setFailedCoverStage((prev) => {
														if (
															prev?.uri === resizedCoverUri &&
															prev.stage === 1
														) {
															return { uri: resizedCoverUri, stage: 2 }
														}
														return { uri: resizedCoverUri, stage: 1 }
													})
												}}
											/>
										)}
									</SquircleView>
								</Animated.View>
							</TouchableOpacity>
						</View>
					</Animated.View>
				</View>
			)}

			{part !== 'cover' && (
				<View
					style={[
						styles.trackInfoContainer,
						coverMaxSize !== undefined || part === 'info'
							? { paddingHorizontal: 0 }
							: isLargeTabletPortrait
								? {
										width: '100%',
										maxWidth: tabletContentMaxWidth,
										alignSelf: 'center',
										paddingHorizontal: 0,
										marginTop: 12,
									}
								: isTabletPortrait
									? {
											width: '100%',
											maxWidth: tabletContentMaxWidth,
											alignSelf: 'center',
										}
									: null,
					]}
				>
					<View
						style={[
							styles.trackTitleContainer,
							isLargeTablet && styles.trackTitleContainerLarge,
							isTablet && !isLargeTablet && styles.trackTitleContainerTablet,
						]}
					>
						<View style={styles.trackTitleTextContainer}>
							<TouchableRipple
								onPress={() => setIsTitleExpanded((expanded) => !expanded)}
							>
								<Text
									variant='titleLarge'
									style={[
										styles.trackTitle,
										isLargeTablet && styles.trackTitleLarge,
										isTablet && !isLargeTablet && styles.trackTitleTablet,
									]}
									numberOfLines={isTitleExpanded ? undefined : 1}
									ellipsizeMode='tail'
								>
									{currentTrack.title}
								</Text>
							</TouchableRipple>
							{currentTrack.artist?.name && (
								<TouchableRipple onPress={onArtistPress}>
									<Text
										variant='bodyMedium'
										style={[
											{ color: colors.onSurfaceVariant },
											isLargeTablet && styles.trackArtistLarge,
											isTablet && !isLargeTablet && styles.trackArtistTablet,
										]}
										numberOfLines={1}
									>
										{currentTrack.artist.name}
									</Text>
								</TouchableRipple>
							)}
						</View>
						{isBilibiliVideo && (
							<View style={styles.thumbUpButtonContainer}>
								<SkinThumbUpBurst
									skin={activeSkin}
									playSignal={effectiveThumbUpBurstSignal}
								/>
								<ChristmasLikeBurst
									enabled={isPlayerChristmasTheme}
									playSignal={effectiveThumbUpBurstSignal}
								/>
								<IconButton
									icon={isThumbUp ? 'heart' : 'heart-outline'}
									size={isLargeTablet ? 28 : isTablet ? 26 : 24}
									iconColor={isThumbUp ? colors.error : colors.onSurfaceVariant}
									onPress={onThumbUpPress}
								/>
							</View>
						)}
					</View>
				</View>
			)}
		</View>
	)
})

const styles = StyleSheet.create({
	coverContainer: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 32,
	},
	coverGradient: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	coverPlaceholderText: {
		fontWeight: 'bold',
		color: 'rgba(255, 255, 255, 0.7)',
	},
	trackInfoContainer: {
		paddingHorizontal: 24,
	},
	trackTitleContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		minHeight: 52,
	},
	trackTitleContainerTablet: {
		minHeight: 58,
	},
	trackTitleContainerLarge: {
		minHeight: 64,
	},
	trackTitleTextContainer: {
		flex: 1,
		marginRight: 8,
	},
	trackTitle: {
		fontWeight: 'bold',
	},
	trackTitleTablet: {
		fontSize: 24,
		lineHeight: 32,
	},
	trackTitleLarge: {
		fontSize: 28,
		lineHeight: 36,
	},
	trackArtistTablet: {
		fontSize: 15,
		lineHeight: 22,
		marginTop: 2,
	},
	trackArtistLarge: {
		fontSize: 17,
		lineHeight: 24,
		marginTop: 4,
	},
	thumbUpButtonContainer: {
		position: 'relative',
		overflow: 'visible',
	},
})
