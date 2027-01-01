import {
	useSpectrumVisualizerEnabled,
	type Track as OrpheusTrack,
} from '@bbplayer/orpheus'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { type ComponentProps, memo } from 'react'
import {
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated from 'react-native-reanimated'
import type { EdgeInsets } from 'react-native-safe-area-context'

import {
	ChristmasNextIcon,
	ChristmasPlayPauseIcon,
	ChristmasPrevIcon,
	NewYearNextIcon,
	NewYearPlayPauseIcon,
	NewYearPrevIcon,
} from '@/features/player/components/controls/ChristmasPlaybackIcons'
import {
	getPlayerFestivalPalette,
	usePlayerFestivalTheme,
} from '@/features/player/components/visuals/playerChristmasTheme'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import {
	SQUIRCLE_CORNER_SMOOTHING,
	SQUIRCLE_RADIUS_RATIO,
} from '@/theme/dimensions'
import { getGradientColors } from '@/utils/color'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'
import { formatDurationToHHMMSS } from '@/utils/time'

interface PlayerTrackPreviewProps {
	track: OrpheusTrack | null
	width: number
	insets: EdgeInsets
	coverAnimatedStyle?: ComponentProps<typeof Animated.View>['style']
}

export const PlayerTrackPreview = memo(function PlayerTrackPreview({
	track,
	width,
	insets,
	coverAnimatedStyle,
}: PlayerTrackPreviewProps) {
	const theme = useTheme()
	const colors = theme.colors
	const isDark = useColorScheme() === 'dark'
	const { height } = useWindowDimensions()
	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()
	const playerFestivalTheme = usePlayerFestivalTheme()
	const festivalPalette = getPlayerFestivalPalette(playerFestivalTheme)

	if (!track) return null

	const podcast = playbackContextStore$.context.mode.get() === 'podcast'
	const shortSide = Math.min(width, height)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const isTabletPortrait = isTablet && height > width
	const isLargeTabletPortrait = isLargeTablet && height > width
	const tabletContentMaxWidth = isLargeTabletPortrait
		? Math.min(width - 144, 680)
		: Math.min(width - 96, 620)
	const portraitAvailCoverHeight = Math.max(220, height - 460)
	const largeAvailCoverHeight = Math.max(240, height - 540)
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
			: Math.floor(Math.min(width - 80, portraitAvailCoverHeight))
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
			: Math.floor(Math.min(width - 120, portraitAvailCoverHeight - 24))
	const coverSize = podcast ? coverSizeRect : coverSizeCircle
	const coverRadius = podcast
		? coverSizeRect * SQUIRCLE_RADIUS_RATIO
		: coverSize / 2
	const showSpectrum =
		!podcast && (enableSpectrumVisualizer || playerFestivalTheme !== null)
	const portraitSlotHeight = isLargeTabletPortrait
		? showSpectrum
			? Math.max(coverSize + 104, coverSizeRect + 44)
			: coverSizeRect + 36
		: showSpectrum
			? Math.max(coverSize + 96, coverSizeRect + 48)
			: coverSizeRect + 48
	const rawCover = track.artwork ?? ''
	const coverUri = resolveBilibiliImageUrl(
		resolveTrackCover(track.id, rawCover) ?? rawCover,
	)

	const isBilibiliVideo = track.id.startsWith('bilibili')
	const { color1, color2 } = getGradientColors(track.title ?? '', isDark)
	const firstChar =
		track.title && track.title.length > 0
			? track.title.charAt(0).toUpperCase()
			: undefined

	const durationStr = formatDurationToHHMMSS(Math.trunc(track.duration ?? 0))
	const tabletColumnStyle = isLargeTabletPortrait
		? {
				width: '100%' as const,
				maxWidth: tabletContentMaxWidth,
				alignSelf: 'center' as const,
				paddingHorizontal: 0,
			}
		: isTabletPortrait
			? {
					width: '100%' as const,
					maxWidth: tabletContentMaxWidth,
					alignSelf: 'center' as const,
				}
			: null
	const heartSize = isLargeTablet ? 28 : isTablet ? 26 : 24
	const heartBoxSize = heartSize + 16

	return (
		<View
			style={[
				styles.container,
				isLargeTabletPortrait && styles.containerLargeTablet,
			]}
		>
			{/* 与 PlayerMainTab trackInfoWrapper + TrackInfo 100% 像素级对齐 */}
			<View
				style={[
					styles.trackInfoWrapper,
					isLargeTabletPortrait && styles.trackInfoWrapperLargeTablet,
				]}
			>
				<View style={styles.trackInfoRoot}>
					<View style={[styles.coverWrapper, { height: portraitSlotHeight }]}>
						<Animated.View
							style={[
								{ width: coverSize, height: coverSize },
								coverAnimatedStyle,
							]}
						>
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
										style={[
											styles.fallbackCover,
											{ borderRadius: coverRadius },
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
								)}
							</SquircleView>
						</Animated.View>
					</View>

					<View
						style={[
							styles.trackInfoContainer,
							tabletColumnStyle,
							isLargeTabletPortrait && { marginTop: 12 },
						]}
					>
						<View
							style={[
								styles.trackTitleContainer,
								isLargeTablet && { minHeight: 64 },
								isTablet && !isLargeTablet && { minHeight: 58 },
							]}
						>
							<View style={styles.trackTitleTextContainer}>
								<Text
									variant='titleLarge'
									numberOfLines={1}
									ellipsizeMode='tail'
									style={[
										styles.title,
										isLargeTablet && { fontSize: 28, lineHeight: 36 },
										isTablet &&
											!isLargeTablet && { fontSize: 24, lineHeight: 32 },
									]}
								>
									{track.title || '正在加载'}
								</Text>
								{Boolean(track.artist) && (
									<Text
										variant='bodyMedium'
										numberOfLines={1}
										style={[
											{ color: colors.onSurfaceVariant },
											isLargeTablet && {
												fontSize: 17,
												lineHeight: 24,
												marginTop: 4,
											},
											isTablet &&
												!isLargeTablet && {
													fontSize: 15,
													lineHeight: 22,
													marginTop: 2,
												},
										]}
									>
										{track.artist}
									</Text>
								)}
							</View>
							{isBilibiliVideo && (
								<View
									style={[
										styles.heartPlaceholder,
										{ width: heartBoxSize, height: heartBoxSize },
									]}
								>
									<Icon
										source='heart-outline'
										size={heartSize}
										color={colors.onSurfaceVariant}
									/>
								</View>
							)}
						</View>
					</View>
				</View>
			</View>

			{/* 与 PlayerMainTab controlsContainer (PlayerSlider + PlayerControls + bottomPill) 100% 像素级等高 */}
			<View
				style={[
					{
						paddingBottom: isLargeTabletPortrait
							? Math.max(insets.bottom + 24, 32)
							: Math.max(insets.bottom + 20, 20),
					},
					styles.controlsContainer,
					tabletColumnStyle,
				]}
			>
				{/* PlayerSlider 等高占位 */}
				<View style={styles.sliderRoot}>
					{podcast && <View style={styles.podcastChapterSpacer} />}
					<View
						style={
							podcast
								? styles.podcastSliderRow
								: [styles.sliderBox, isLargeTabletPortrait && { width: '100%' }]
						}
					>
						{podcast && <View style={styles.seekBtnBox} />}
						<View
							style={
								podcast || isLargeTabletPortrait
									? styles.podcastSliderInner
									: styles.sliderInner
							}
						>
							<View
								style={[
									styles.sliderTrack,
									{
										backgroundColor: festivalPalette
											? isDark
												? festivalPalette.trackInactiveDark
												: festivalPalette.trackInactiveLight
											: colors.surfaceVariant,
									},
								]}
							/>
							<View
								style={[
									styles.sliderThumb,
									{
										backgroundColor:
											festivalPalette?.accentColor ?? colors.primary,
									},
								]}
							/>
						</View>
						{podcast && <View style={styles.seekBtnBox} />}
					</View>
					<View
						style={[
							styles.timeContainer,
							(podcast || isLargeTabletPortrait) && { width: '100%' },
						]}
					>
						<Text
							variant='bodySmall'
							style={[styles.timeText, { color: colors.onSurfaceVariant }]}
						>
							00:00
						</Text>
						<Text
							variant='bodySmall'
							style={[styles.timeText, { color: colors.onSurfaceVariant }]}
						>
							{durationStr}
						</Text>
					</View>
				</View>

				{/* PlayerControls 等高占位 */}
				<View>
					<View
						style={[
							styles.mainControlsWrapper,
							isLargeTablet && { marginTop: 20 },
						]}
					>
						<View
							style={[
								styles.mainControlsRow,
								isTablet && { gap: 52 },
								isLargeTablet && { gap: 58 },
							]}
						>
							<View
								style={[
									styles.skipBtnBox,
									isTablet && { width: 54, height: 54 },
									isLargeTablet && { width: 58, height: 58 },
								]}
							>
								{playerFestivalTheme === 'newyear' ? (
									<NewYearPrevIcon
										size={Math.round(
											(isLargeTablet ? 58 : isTablet ? 54 : 46) * 0.76,
										)}
									/>
								) : playerFestivalTheme === 'christmas' ? (
									<ChristmasPrevIcon
										size={Math.round(
											(isLargeTablet ? 58 : isTablet ? 54 : 46) * 0.76,
										)}
									/>
								) : (
									<Icon
										source='skip-previous'
										size={isLargeTablet ? 38 : isTablet ? 36 : 32}
										color={colors.onSurfaceVariant}
									/>
								)}
							</View>
							<View
								style={[
									styles.playBtnBox,
									isTablet && { width: 108, height: 108 },
									isLargeTablet && { width: 114, height: 114 },
								]}
							>
								{playerFestivalTheme === 'newyear' ? (
									<NewYearPlayPauseIcon
										size={Math.round(
											(isLargeTablet ? 114 : isTablet ? 108 : 96) * 0.82,
										)}
										isPlaying={false}
									/>
								) : playerFestivalTheme === 'christmas' ? (
									<ChristmasPlayPauseIcon
										size={Math.round(
											(isLargeTablet ? 114 : isTablet ? 108 : 96) * 0.82,
										)}
										isPlaying={false}
									/>
								) : (
									<View
										style={[
											styles.playBtnCircle,
											isLargeTablet && {
												width: 72,
												height: 72,
												borderRadius: 36,
											},
											{ backgroundColor: colors.primaryContainer },
										]}
									>
										<Icon
											source='play'
											size={36}
											color={colors.onPrimaryContainer}
										/>
									</View>
								)}
							</View>
							<View
								style={[
									styles.skipBtnBox,
									isTablet && { width: 54, height: 54 },
									isLargeTablet && { width: 58, height: 58 },
								]}
							>
								{playerFestivalTheme === 'newyear' ? (
									<NewYearNextIcon
										size={Math.round(
											(isLargeTablet ? 58 : isTablet ? 54 : 46) * 0.76,
										)}
									/>
								) : playerFestivalTheme === 'christmas' ? (
									<ChristmasNextIcon
										size={Math.round(
											(isLargeTablet ? 58 : isTablet ? 54 : 46) * 0.76,
										)}
									/>
								) : (
									<Icon
										source='skip-next'
										size={isLargeTablet ? 38 : isTablet ? 36 : 32}
										color={colors.onSurfaceVariant}
									/>
								)}
							</View>
						</View>
					</View>
					<View
						style={[
							styles.secondaryControlsRow,
							isTablet && { gap: 48 },
							isLargeTablet && { gap: 54, marginTop: 18 },
						]}
					>
						{(podcast
							? [
									'speedometer',
									'timer-outline',
									'book-open-page-variant-outline',
									'format-list-bulleted',
								]
							: [
									'shuffle-disabled',
									'repeat',
									'comment-text-outline',
									'format-list-bulleted',
								]
						).map((iconName) => (
							<View
								key={iconName}
								style={styles.secondaryIconBox}
							>
								<Icon
									source={iconName}
									size={isLargeTablet ? 28 : isTablet ? 26 : 24}
									color={colors.onSurfaceVariant}
								/>
							</View>
						))}
					</View>
				</View>

				{isLargeTabletPortrait && (
					<View style={styles.volumePlaceholderLargeTablet} />
				)}
			</View>
		</View>
	)
})

const styles = StyleSheet.create({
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
	trackInfoWrapperLargeTablet: {
		flex: 0,
		marginBottom: 28,
	},
	trackInfoRoot: {
		position: 'relative',
	},
	coverWrapper: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 32,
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
	trackInfoContainer: {
		paddingHorizontal: 24,
	},
	trackTitleContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		minHeight: 52,
	},
	trackTitleTextContainer: {
		flex: 1,
		marginRight: 8,
	},
	title: {
		fontWeight: 'bold',
	},
	heartPlaceholder: {
		width: 40,
		height: 40,
		margin: 6,
		alignItems: 'center',
		justifyContent: 'center',
	},
	controlsContainer: {
		paddingHorizontal: 24,
	},
	sliderRoot: {
		width: '100%',
		justifyContent: 'center',
	},
	podcastChapterSpacer: {
		height: 24,
		marginBottom: 8,
	},
	podcastSliderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	seekBtnBox: {
		width: 48,
		height: 48,
	},
	podcastSliderInner: {
		flex: 1,
		height: 25,
		justifyContent: 'center',
	},
	sliderBox: {
		height: 25,
		width: '90%',
		alignSelf: 'center',
		justifyContent: 'center',
	},
	sliderInner: {
		height: 25,
		width: '100%',
		justifyContent: 'center',
	},
	sliderTrack: {
		height: 3,
		borderRadius: 1.5,
		width: '100%',
	},
	sliderThumb: {
		width: 12,
		height: 12,
		borderRadius: 6,
		position: 'absolute',
		left: 0,
	},
	timeContainer: {
		marginTop: 4,
		flexDirection: 'row',
		justifyContent: 'space-between',
		width: '90%',
		alignSelf: 'center',
	},
	timeText: {
		fontVariant: ['tabular-nums'],
		includeFontPadding: false,
	},
	mainControlsWrapper: {
		marginTop: 24,
	},
	mainControlsRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 40,
	},
	skipBtnBox: {
		width: 46,
		height: 46,
		alignItems: 'center',
		justifyContent: 'center',
	},
	playBtnBox: {
		width: 96,
		height: 96,
		alignItems: 'center',
		justifyContent: 'center',
	},
	playBtnCircle: {
		width: 64,
		height: 64,
		borderRadius: 32,
		alignItems: 'center',
		justifyContent: 'center',
	},
	secondaryControlsRow: {
		marginTop: 12,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 32,
	},
	secondaryIconBox: {
		width: 40,
		height: 40,
		margin: 6,
		alignItems: 'center',
		justifyContent: 'center',
	},
	volumePlaceholderLargeTablet: {
		marginTop: 24,
		marginBottom: 4,
		height: 30,
	},
})
