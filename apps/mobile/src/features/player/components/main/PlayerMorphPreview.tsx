import { RepeatMode, useSpectrumVisualizerEnabled } from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { StyleSheet, useColorScheme, View } from 'react-native'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	clamp,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
} from 'react-native-reanimated'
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
import {
	type BarOrigin,
	type CoverTarget,
	type TitleTarget,
	usePlaybackClock,
} from '@/features/player/PlayerExpansion'
import { orpheusQueryKeys } from '@/hooks/queries/orpheus'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { queryClient } from '@/lib/config/queryClient'
import { SQUIRCLE_RADIUS_RATIO } from '@/theme/dimensions'
import type { ListPlayOrderMode } from '@/types/core/appStore'
import type { Track } from '@/types/core/media'
import { formatDurationToHHMMSS } from '@/utils/time'

import {
	getPlayerHeaderHeight,
	getPlayerHeaderMoreButtonMetrics,
} from './PlayerHeader'

const REPEAT_MODE_QUERY_KEY = [...orpheusQueryKeys.all, 'repeatMode'] as const

const LIST_ORDER_ICON: Record<ListPlayOrderMode, string> = {
	sequential: 'playlist-play',
	shuffle: 'shuffle-variant',
	loop: 'repeat',
}

interface PlayerMorphPreviewProps {
	windowWidth: number
	windowHeight: number
	insets: EdgeInsets
	track: Track
	isPlaying: boolean
	fallbackCoverSv: SharedValue<CoverTarget>
	fallbackTitleSv: SharedValue<TitleTarget>
	progress: SharedValue<number>
	barRectSv: SharedValue<BarOrigin>
	cover: SharedValue<CoverTarget>
	title: SharedValue<TitleTarget>
	titleTravel: SharedValue<number>
	titleHandoff: SharedValue<number>
	scrollX: SharedValue<number>
}

export const PlayerMorphPreview = memo(function PlayerMorphPreview({
	windowWidth,
	windowHeight,
	insets,
	track,
	isPlaying,
	fallbackCoverSv,
	fallbackTitleSv,
	progress,
	barRectSv,
	cover,
	title,
	titleTravel,
	titleHandoff,
	scrollX,
}: PlayerMorphPreviewProps) {
	const { colors, fonts } = useTheme()
	const isDark = useColorScheme() !== 'light'
	const enableSplitPlayerLayout = useAppStore(
		(state) => state.settings.enableSplitPlayerLayout ?? false,
	)
	const enableImmersivePlayback = useAppStore(
		(state) => state.settings.enableImmersivePlayback ?? false,
	)
	const listPlayOrderMode = useAppStore(
		(state) => state.settings.listPlayOrderMode ?? 'sequential',
	)
	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()
	const playerFestivalTheme = usePlayerFestivalTheme()
	const festivalPalette = getPlayerFestivalPalette(playerFestivalTheme)
	const isPodcast = useValue(playbackContextStore$.context.mode) === 'podcast'
	const shuffleMode =
		queryClient.getQueryData<boolean>(orpheusQueryKeys.shuffleMode()) ?? false
	const repeatMode =
		queryClient.getQueryData<RepeatMode>(REPEAT_MODE_QUERY_KEY) ??
		RepeatMode.OFF
	const { position, duration } = usePlaybackClock()

	const [timeSnapshot] = useState<{
		elapsed: number
		total: number
	}>(() => {
		const pos = position.get()
		const dur = duration.get()
		return {
			elapsed: Number.isFinite(pos) ? Math.max(0, Math.trunc(pos)) : 0,
			total:
				Number.isFinite(dur) && dur > 0
					? Math.trunc(dur)
					: Number.isFinite(track.duration)
						? Math.max(0, Math.trunc(track.duration))
						: 0,
		}
	})

	const rootRef = useRef<View>(null)
	const coverSlotRef = useRef<View>(null)
	const titleSlotRef = useRef<View>(null)

	const isLandscape = windowWidth > windowHeight
	const shortSide = Math.min(windowWidth, windowHeight)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const isTabletPortrait = isTablet && !isLandscape
	const isLargeTabletPortrait = isLargeTablet && !isLandscape
	const isPhoneLandscape = !isTablet && isLandscape
	const headerHeight = getPlayerHeaderHeight(shortSide)
	const headerTotalTop = insets.top + headerHeight
	const headerMoreMetrics = getPlayerHeaderMoreButtonMetrics(
		windowWidth,
		windowHeight,
		insets.right,
	)
	const headerPadLeft = Math.max(insets.left, headerMoreMetrics.baseInset) + 4
	const showImmersiveToggle = enableImmersivePlayback && enableSplitPlayerLayout
	const headerRightActionsWidth = showImmersiveToggle
		? headerMoreMetrics.buttonSize * 2 + 4
		: headerMoreMetrics.buttonSize
	const symmetricTitleInset =
		Math.max(
			headerPadLeft + headerMoreMetrics.buttonSize,
			headerMoreMetrics.padRight + headerRightActionsWidth,
		) + 8

	const targetBorderRadiusRatio =
		isPodcast && !enableSplitPlayerLayout ? SQUIRCLE_RADIUS_RATIO : 0.5
	const splitTitleFontSize = !isLandscape
		? isLargeTabletPortrait
			? 24
			: isTabletPortrait
				? 21
				: 16
		: isPhoneLandscape
			? 22
			: windowWidth < 520
				? 16
				: 22
	const normalTitleFontSize = isLargeTablet ? 28 : isTablet ? 24 : 22
	const targetFontSize = enableSplitPlayerLayout
		? splitTitleFontSize
		: normalTitleFontSize
	const followsScrollX = !enableSplitPlayerLayout

	const measurePreviewTargets = useCallback(() => {
		const root = rootRef.current
		if (!root) return

		if (cover.get().size <= 0) {
			coverSlotRef.current?.measureLayout(root, (x, y, w, h) => {
				if (w > 0 && h > 0) {
					fallbackCoverSv.set({
						x: x + w / 2,
						y: y + h / 2,
						size: Math.min(w, h),
						borderRadiusRatio: targetBorderRadiusRatio,
						followsScrollX,
					})
				}
			})
		}

		if (!title.get().visible) {
			titleSlotRef.current?.measureLayout(root, (x, y) => {
				fallbackTitleSv.set({
					x,
					y,
					fontSize: targetFontSize,
					visible: true,
					followsScrollX,
				})
			})
		}
	}, [
		cover,
		title,
		fallbackCoverSv,
		fallbackTitleSv,
		targetBorderRadiusRatio,
		targetFontSize,
		followsScrollX,
	])

	useLayoutEffect(() => {
		if (cover.get().size > 0 && title.get().visible) return
		measurePreviewTargets()
		const raf = requestAnimationFrame(measurePreviewTargets)
		return () => cancelAnimationFrame(raf)
	}, [
		cover,
		title,
		measurePreviewTargets,
		windowWidth,
		windowHeight,
		enableSplitPlayerLayout,
		isPodcast,
		track.uniqueKey,
	])

	const sliderTrackWidthSv = useSharedValue(0)

	const sliderFillStyle = useAnimatedStyle(() => {
		const ratio =
			duration.value > 0 ? clamp(position.value / duration.value, 0, 1) : 0
		return {
			transform: [{ scaleX: ratio }],
		}
	})

	const sliderThumbStyle = useAnimatedStyle(() => {
		const ratio =
			duration.value > 0 ? clamp(position.value / duration.value, 0, 1) : 0
		return {
			opacity: sliderTrackWidthSv.value > 0 ? 1 : 0,
			transform: [{ translateX: ratio * sliderTrackWidthSv.value - 5 }],
		}
	})

	const headerFadeStyle = useAnimatedStyle(() => ({
		opacity: clamp((progress.value - 0.14) / 0.34, 0, 1),
	}))

	const chromeFadeStyle = useAnimatedStyle(() => {
		if (!enableSplitPlayerLayout && !isLandscape && scrollX.value > 0.5) {
			return { opacity: 0 }
		}
		const alpha = clamp((progress.value - 0.14) / 0.34, 0, 1)
		return {
			opacity: alpha,
			transform: [{ translateY: (1 - alpha) * 14 }],
		}
	})

	const destinationTitleStyle = useAnimatedStyle(() => {
		if (!enableSplitPlayerLayout && !isLandscape && scrollX.value > 0.5) {
			return { opacity: 0 }
		}
		const rect = barRectSv.value
		const barTop = Math.max(0, windowHeight - rect.bottom - rect.barHeight)
		const centerY = barTop + (rect.barHeight - rect.padding) / 2
		const imageX = rect.floating ? rect.left + 24 : insets.left + 20 + 24
		const miniX = imageX + 36
		const miniY = centerY - 18
		const t = title.value.visible ? title.value : fallbackTitleSv.value
		if (!t.visible) {
			return { opacity: 0 }
		}
		const remaining = 1 - titleTravel.value
		const fontSize = t.fontSize > 0 ? t.fontSize : 22
		return {
			opacity: titleHandoff.value,
			transformOrigin: 'left top',
			transform: [
				{ translateX: (miniX - t.x) * remaining },
				{ translateY: (miniY - t.y) * remaining },
				{ scale: 1 - (1 - 14 / fontSize) * remaining },
			],
		}
	})

	const activeIconColor = festivalPalette?.accentColor ?? colors.primary
	const isSingleRepeat = repeatMode === RepeatMode.TRACK
	const effectiveListOrder: ListPlayOrderMode = isSingleRepeat
		? listPlayOrderMode
		: shuffleMode
			? 'shuffle'
			: repeatMode === RepeatMode.QUEUE
				? 'loop'
				: 'sequential'
	const playModeIcon =
		repeatMode === RepeatMode.TRACK
			? 'repeat-once'
			: shuffleMode
				? 'shuffle-variant'
				: repeatMode === RepeatMode.QUEUE
					? 'repeat'
					: 'playlist-play'
	const playModeActive = shuffleMode || repeatMode !== RepeatMode.OFF
	const sliderActiveColor = festivalPalette?.accentColor ?? colors.primary
	const sliderInactiveColor = festivalPalette
		? isDark
			? festivalPalette.trackInactiveDark
			: festivalPalette.trackInactiveLight
		: colors.surfaceVariant
	const actionCircleBg = isDark
		? 'rgba(255, 255, 255, 0.11)'
		: 'rgba(0, 0, 0, 0.06)'
	const primaryControlColor = isDark
		? 'rgba(255, 255, 255, 0.96)'
		: colors.onSurface
	const secondaryControlColor = isDark
		? 'rgba(255, 255, 255, 0.72)'
		: colors.onSurfaceVariant
	const secondaryIconSize = isLargeTablet ? 28 : isTablet ? 26 : 24
	const isBilibiliVideo = track.source === 'bilibili'

	const renderSlider = (fullWidth: boolean) => (
		<View style={styles.sliderRoot}>
			<View
				onLayout={(e) => {
					const w = e.nativeEvent.layout.width
					if (w > 0) sliderTrackWidthSv.set(w)
				}}
				style={[
					styles.sliderTrackWrap,
					fullWidth ? styles.fullWidth : styles.ninetyPercent,
				]}
			>
				<View
					style={[styles.sliderTrack, { backgroundColor: sliderInactiveColor }]}
				>
					<Animated.View
						style={[
							styles.sliderFill,
							{ backgroundColor: sliderActiveColor },
							sliderFillStyle,
						]}
					/>
				</View>
				<Animated.View
					style={[
						styles.sliderThumb,
						{ backgroundColor: sliderActiveColor },
						sliderThumbStyle,
					]}
				/>
			</View>
			<View
				style={[
					styles.timeContainer,
					fullWidth ? styles.fullWidth : styles.ninetyPercent,
				]}
			>
				<Text
					numberOfLines={1}
					style={[
						fonts.bodySmall,
						styles.timeLabel,
						{ color: colors.onSurfaceVariant },
					]}
				>
					{formatDurationToHHMMSS(timeSnapshot.elapsed)}
				</Text>
				<Text
					numberOfLines={1}
					style={[
						fonts.bodySmall,
						styles.timeLabel,
						{ color: colors.onSurfaceVariant },
					]}
				>
					{formatDurationToHHMMSS(timeSnapshot.total)}
				</Text>
			</View>
		</View>
	)

	const renderMainControls = (
		skipButtonSize: number,
		playButtonSize: number,
		gap: number,
	) => (
		<View style={[styles.mainControlsRow, { gap }]}>
			<View
				style={[
					styles.centeredIcon,
					{ width: skipButtonSize, height: skipButtonSize },
				]}
			>
				{isPodcast ? (
					<Icon
						source='rewind-15'
						size={Math.round(skipButtonSize * 0.66)}
						color={colors.onSurfaceVariant}
					/>
				) : playerFestivalTheme === 'newyear' ? (
					<NewYearPrevIcon size={skipButtonSize * 0.76} />
				) : playerFestivalTheme === 'christmas' ? (
					<ChristmasPrevIcon size={skipButtonSize * 0.76} />
				) : (
					<Icon
						source='skip-previous'
						size={Math.round(skipButtonSize * 0.8)}
						color={colors.onSurfaceVariant}
					/>
				)}
			</View>
			<View
				style={[
					styles.centeredIcon,
					styles.playCircle,
					{
						width: playButtonSize,
						height: playButtonSize,
					},
				]}
			>
				{playerFestivalTheme === 'newyear' ? (
					<NewYearPlayPauseIcon
						size={playButtonSize * 0.82}
						isPlaying={isPlaying}
					/>
				) : playerFestivalTheme === 'christmas' ? (
					<ChristmasPlayPauseIcon
						size={playButtonSize * 0.82}
						isPlaying={isPlaying}
					/>
				) : (
					<Icon
						source={isPlaying ? 'pause-circle' : 'play-circle'}
						size={playButtonSize * 0.86}
						color={activeIconColor}
					/>
				)}
			</View>
			<View
				style={[
					styles.centeredIcon,
					{ width: skipButtonSize, height: skipButtonSize },
				]}
			>
				{isPodcast ? (
					<Icon
						source='fast-forward-15'
						size={Math.round(skipButtonSize * 0.66)}
						color={colors.onSurfaceVariant}
					/>
				) : playerFestivalTheme === 'newyear' ? (
					<NewYearNextIcon size={skipButtonSize * 0.76} />
				) : playerFestivalTheme === 'christmas' ? (
					<ChristmasNextIcon size={skipButtonSize * 0.76} />
				) : (
					<Icon
						source='skip-next'
						size={Math.round(skipButtonSize * 0.8)}
						color={colors.onSurfaceVariant}
					/>
				)}
			</View>
		</View>
	)

	const renderNormalControls = () => {
		const skipButtonSize = isLargeTablet ? 58 : isTablet ? 54 : 46
		const playButtonSize = isLargeTablet ? 114 : isTablet ? 108 : 96
		const gap = isLargeTablet ? 58 : isTablet ? 52 : 40
		return (
			<View>
				<View style={{ marginTop: isLargeTablet ? 20 : 24 }}>
					{renderMainControls(skipButtonSize, playButtonSize, gap)}
				</View>
				<View
					style={[
						styles.secondaryControlsRow,
						isTablet && { gap: 48 },
						isLargeTablet && { gap: 54, marginTop: 18 },
					]}
				>
					{isPodcast ? (
						<>
							<Icon
								source='speedometer'
								size={secondaryIconSize}
								color={colors.onSurfaceVariant}
							/>
							<Icon
								source='timer-outline'
								size={secondaryIconSize}
								color={colors.onSurfaceVariant}
							/>
							<Icon
								source='book-open-page-variant-outline'
								size={secondaryIconSize}
								color={colors.onSurfaceVariant}
							/>
							<Icon
								source='format-list-bulleted'
								size={secondaryIconSize}
								color={colors.onSurfaceVariant}
							/>
						</>
					) : (
						<>
							<Icon
								source={LIST_ORDER_ICON[effectiveListOrder]}
								size={secondaryIconSize}
								color={
									!isSingleRepeat && effectiveListOrder !== 'sequential'
										? activeIconColor
										: colors.onSurfaceVariant
								}
							/>
							<Icon
								source='repeat-once'
								size={secondaryIconSize}
								color={
									isSingleRepeat ? activeIconColor : colors.onSurfaceVariant
								}
							/>
							<Icon
								source='comment-text-outline'
								size={secondaryIconSize}
								color={colors.onSurfaceVariant}
							/>
							<Icon
								source='format-list-bulleted'
								size={secondaryIconSize}
								color={colors.onSurfaceVariant}
							/>
						</>
					)}
				</View>
			</View>
		)
	}

	const renderTransportRow = ({
		transportBtnSize,
		sideIconSize,
		mainSkipSize,
		mainPlaySize,
		mainControlsGap,
	}: {
		transportBtnSize: number
		sideIconSize: number
		mainSkipSize: number
		mainPlaySize: number
		mainControlsGap: number
	}) => (
		<View style={styles.transportRow}>
			<View
				style={[
					styles.centeredIcon,
					{ width: transportBtnSize, height: transportBtnSize },
				]}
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
			</View>
			{renderMainControls(mainSkipSize, mainPlaySize, mainControlsGap)}
			<View
				style={[
					styles.centeredIcon,
					{ width: transportBtnSize, height: transportBtnSize },
				]}
			>
				<Icon
					source='playlist-music'
					size={sideIconSize}
					color={secondaryControlColor}
				/>
			</View>
		</View>
	)

	const renderVolumeBar = () => (
		<View style={styles.volumeBarRow}>
			<Icon
				source='volume-low'
				size={18}
				color={secondaryControlColor}
			/>
			<View
				style={[styles.volumeTrack, { backgroundColor: sliderInactiveColor }]}
			>
				<View
					style={[styles.volumeFill, { backgroundColor: sliderActiveColor }]}
				/>
			</View>
			<Icon
				source='volume-high'
				size={18}
				color={secondaryControlColor}
			/>
		</View>
	)

	const renderActionCircles = (btnSize: number, iconSize: number) =>
		isBilibiliVideo ? (
			<View style={styles.actionButtonsRow}>
				<View
					style={[
						styles.centeredIcon,
						{
							width: btnSize,
							height: btnSize,
							borderRadius: btnSize / 2,
							backgroundColor: actionCircleBg,
						},
					]}
				>
					<Icon
						source='heart-outline'
						size={iconSize}
						color={primaryControlColor}
					/>
				</View>
				<View
					style={[
						styles.centeredIcon,
						{
							width: btnSize,
							height: btnSize,
							borderRadius: btnSize / 2,
							backgroundColor: actionCircleBg,
						},
					]}
				>
					<Icon
						source='comment-text-outline'
						size={iconSize - 1}
						color={primaryControlColor}
					/>
				</View>
			</View>
		) : null

	const renderHeader = () => (
		<Animated.View
			style={[
				styles.headerOverlay,
				{
					top: insets.top,
					height: headerHeight,
					paddingLeft: headerPadLeft,
					paddingRight: headerMoreMetrics.padRight,
				},
				headerFadeStyle,
			]}
		>
			<View
				style={[
					styles.centeredIcon,
					{
						width: headerMoreMetrics.buttonSize,
						height: headerMoreMetrics.buttonSize,
					},
				]}
			>
				<Icon
					source='chevron-down'
					size={headerMoreMetrics.iconSize}
					color={colors.onSurface}
				/>
			</View>
			<View
				style={[
					styles.headerTitleContainer,
					{ left: symmetricTitleInset, right: symmetricTitleInset },
				]}
			>
				<Text
					variant='titleMedium'
					numberOfLines={1}
					style={styles.headerTitleText}
				>
					正在播放
				</Text>
			</View>
			<View style={styles.headerRightActions}>
				{showImmersiveToggle && (
					<View
						style={[
							styles.centeredIcon,
							{
								width: headerMoreMetrics.buttonSize,
								height: headerMoreMetrics.buttonSize,
							},
						]}
					>
						<Icon
							source='eye-outline'
							size={headerMoreMetrics.iconSize}
							color={colors.onSurface}
						/>
					</View>
				)}
				<View
					style={[
						styles.centeredIcon,
						{
							width: headerMoreMetrics.buttonSize,
							height: headerMoreMetrics.buttonSize,
						},
					]}
				>
					<Icon
						source='dots-vertical'
						size={headerMoreMetrics.iconSize}
						color={colors.onSurface}
					/>
				</View>
			</View>
		</Animated.View>
	)

	// Branch 1: Normal Portrait
	if (!enableSplitPlayerLayout && !isLandscape) {
		const tabletContentMaxWidth = isLargeTabletPortrait
			? Math.min(windowWidth - 144, 680)
			: Math.min(windowWidth - 96, 620)
		const tabletStageMaxWidth = isLargeTabletPortrait
			? Math.min(windowWidth - 144, 680)
			: Math.min(windowWidth - 96, 620)
		const portraitAvailCoverHeight = Math.max(220, windowHeight - 460)
		const largeAvailCoverHeight = Math.max(240, windowHeight - 540)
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
				: Math.floor(Math.min(windowWidth - 80, portraitAvailCoverHeight))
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
				: Math.floor(Math.min(windowWidth - 120, portraitAvailCoverHeight - 24))
		const coverSize = isPodcast ? coverSizeRect : coverSizeCircle
		const hasCoverHalo =
			!isPodcast && (enableSpectrumVisualizer || playerFestivalTheme !== null)
		const portraitSlotHeight = isLargeTabletPortrait
			? hasCoverHalo
				? Math.max(coverSize + 104, coverSizeRect + 44)
				: coverSizeRect + 36
			: hasCoverHalo
				? Math.max(coverSize + 96, coverSizeRect + 48)
				: coverSizeRect + 48

		return (
			<View
				ref={rootRef}
				collapsable={false}
				onLayout={measurePreviewTargets}
				pointerEvents='none'
				style={[
					styles.root,
					{
						width: windowWidth,
						height: windowHeight,
						paddingTop: headerTotalTop + (isLargeTabletPortrait ? 8 : 0),
						justifyContent: isLargeTabletPortrait ? 'center' : 'space-between',
					},
				]}
			>
				{renderHeader()}

				<View
					style={
						isLargeTabletPortrait
							? styles.trackInfoWrapperLargeTablet
							: styles.trackInfoWrapper
					}
				>
					<View style={[styles.coverContainer, { height: portraitSlotHeight }]}>
						<View
							ref={coverSlotRef}
							collapsable={false}
							onLayout={measurePreviewTargets}
							style={{ width: coverSize, height: coverSize }}
						/>
					</View>

					<View
						style={[
							styles.trackInfoContainer,
							isLargeTabletPortrait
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
								styles.trackTitleRow,
								isLargeTablet && styles.trackTitleRowLarge,
								isTablet && !isLargeTablet && styles.trackTitleRowTablet,
							]}
						>
							<View
								ref={titleSlotRef}
								collapsable={false}
								onLayout={measurePreviewTargets}
								style={styles.trackTitleTextCol}
							>
								<Animated.View style={destinationTitleStyle}>
									<Text
										variant='titleLarge'
										style={[
											styles.boldTitle,
											isLargeTablet && styles.trackTitleLarge,
											isTablet && !isLargeTablet && styles.trackTitleTablet,
										]}
										numberOfLines={1}
										ellipsizeMode='tail'
									>
										{track.title}
									</Text>
									{track.artist?.name ? (
										<Text
											variant='bodyMedium'
											style={[
												{ color: colors.onSurfaceVariant },
												isLargeTablet && styles.trackArtistLarge,
												isTablet && !isLargeTablet && styles.trackArtistTablet,
											]}
											numberOfLines={1}
										>
											{track.artist.name}
										</Text>
									) : null}
								</Animated.View>
							</View>
							{isBilibiliVideo && (
								<Animated.View style={[styles.likeSlot, chromeFadeStyle]}>
									<Icon
										source='heart-outline'
										size={isLargeTablet ? 28 : isTablet ? 26 : 24}
										color={colors.onSurfaceVariant}
									/>
								</Animated.View>
							)}
						</View>
					</View>
				</View>

				<Animated.View
					style={[
						styles.controlsContainer,
						{ paddingBottom: Math.max(insets.bottom + 20, 20) },
						isTabletPortrait && {
							width: '100%',
							maxWidth: tabletStageMaxWidth,
							alignSelf: 'center',
						},
						isLargeTabletPortrait && {
							paddingHorizontal: 0,
							paddingBottom: Math.max(insets.bottom + 24, 32),
						},
						chromeFadeStyle,
					]}
				>
					{renderSlider(isLargeTabletPortrait)}
					{renderNormalControls()}
					{isLargeTabletPortrait && (
						<View style={styles.volumeSliderLargeTablet}>
							{renderVolumeBar()}
						</View>
					)}
					{!isPodcast && (
						<View style={styles.bottomPillArea}>
							<View style={styles.bottomPill} />
						</View>
					)}
				</Animated.View>
			</View>
		)
	}

	// Branch 2: Split Lyrics Portrait
	if (enableSplitPlayerLayout && !isLandscape) {
		const portraitMaxContentW = isLargeTabletPortrait ? 780 : 680
		const portraitPadH = Math.max(
			insets.left,
			insets.right,
			isLargeTabletPortrait ? 56 : isTabletPortrait ? 36 : 20,
		)
		const portraitSideMargin = isTabletPortrait
			? Math.max(0, (windowWidth - portraitMaxContentW) / 2)
			: 0
		const contentPadH = portraitSideMargin + portraitPadH
		const padBottom = Math.max(
			insets.bottom,
			isLargeTabletPortrait ? 24 : isTabletPortrait ? 18 : 12,
		)
		const showPhoneHalo =
			enableSpectrumVisualizer || playerFestivalTheme !== null
		const coverSize = isTabletPortrait
			? showPhoneHalo
				? isLargeTabletPortrait
					? 78
					: 68
				: isLargeTabletPortrait
					? 92
					: 80
			: showPhoneHalo
				? windowHeight >= 840
					? 54
					: 48
				: windowHeight >= 840
					? 64
					: 56
		const coverSlotSize = showPhoneHalo
			? coverSize + (isTabletPortrait ? 38 : 28)
			: coverSize

		return (
			<View
				ref={rootRef}
				collapsable={false}
				onLayout={measurePreviewTargets}
				pointerEvents='none'
				style={[styles.root, { width: windowWidth, height: windowHeight }]}
			>
				{renderHeader()}

				<View
					style={[
						styles.splitPortraitHeader,
						{
							top: headerTotalTop,
							left: contentPadH,
							right: contentPadH,
						},
						isTabletPortrait && { paddingTop: 8, paddingBottom: 14 },
					]}
				>
					<View
						style={[
							styles.splitPortraitHeaderRow,
							isTabletPortrait && { gap: 16 },
						]}
					>
						<View
							style={[
								styles.centeredIcon,
								{ width: coverSlotSize, height: coverSlotSize },
							]}
						>
							<View
								ref={coverSlotRef}
								collapsable={false}
								onLayout={measurePreviewTargets}
								style={{ width: coverSize, height: coverSize }}
							/>
						</View>
						<View
							ref={titleSlotRef}
							collapsable={false}
							onLayout={measurePreviewTargets}
							style={styles.splitPortraitInfoCol}
						>
							<Animated.View style={destinationTitleStyle}>
								<Text
									variant={isTabletPortrait ? 'titleLarge' : 'titleMedium'}
									style={[
										styles.boldTitle,
										isLargeTabletPortrait && { fontSize: 24, lineHeight: 30 },
										isTabletPortrait &&
											!isLargeTabletPortrait && {
												fontSize: 21,
												lineHeight: 27,
											},
									]}
									numberOfLines={1}
									ellipsizeMode='tail'
								>
									{track.title}
								</Text>
								{track.artist?.name ? (
									<Text
										variant={isTabletPortrait ? 'bodyMedium' : 'bodySmall'}
										style={[
											{ color: colors.onSurfaceVariant },
											isLargeTabletPortrait && { fontSize: 16, lineHeight: 22 },
										]}
										numberOfLines={1}
									>
										{track.artist.name}
									</Text>
								) : null}
							</Animated.View>
						</View>
						<Animated.View style={chromeFadeStyle}>
							{isTabletPortrait
								? renderActionCircles(
										isLargeTabletPortrait ? 46 : 42,
										isLargeTabletPortrait ? 23 : 21,
									)
								: renderActionCircles(36, 19)}
						</Animated.View>
					</View>
				</View>

				<Animated.View
					style={[
						styles.splitPortraitBottomDeck,
						{
							left: contentPadH,
							right: contentPadH,
							paddingBottom: padBottom,
						},
						isTabletPortrait && {
							paddingTop: 12,
							gap: isLargeTabletPortrait ? 14 : 10,
						},
						chromeFadeStyle,
					]}
				>
					<View style={styles.sliderSection}>{renderSlider(true)}</View>
					{isTabletPortrait
						? renderTransportRow({
								transportBtnSize: isLargeTabletPortrait ? 48 : 44,
								sideIconSize: isLargeTabletPortrait ? 26 : 24,
								mainSkipSize: isLargeTabletPortrait ? 46 : 40,
								mainPlaySize: isLargeTabletPortrait ? 92 : 80,
								mainControlsGap: isLargeTabletPortrait ? 44 : 32,
							})
						: renderTransportRow({
								transportBtnSize: 38,
								sideIconSize: 21,
								mainSkipSize: 34,
								mainPlaySize: 66,
								mainControlsGap: 18,
							})}
					<View style={styles.phoneVolumeSection}>{renderVolumeBar()}</View>
				</Animated.View>
			</View>
		)
	}

	// Branch 3: Normal Landscape
	if (!enableSplitPlayerLayout && isLandscape) {
		const coverSize = Math.floor(
			Math.min(windowWidth * 0.34, windowHeight - headerTotalTop - 64, 340),
		)
		return (
			<View
				ref={rootRef}
				collapsable={false}
				onLayout={measurePreviewTargets}
				pointerEvents='none'
				style={[
					styles.root,
					{
						width: windowWidth,
						height: windowHeight,
						paddingTop: headerTotalTop,
						paddingBottom: Math.max(insets.bottom, 12),
						paddingLeft: Math.max(insets.left, 20),
						paddingRight: Math.max(insets.right, 20),
					},
				]}
			>
				{renderHeader()}
				<View style={styles.landscapeRow}>
					<View style={styles.landscapeLeft}>
						<View
							ref={coverSlotRef}
							collapsable={false}
							onLayout={measurePreviewTargets}
							style={{ width: coverSize, height: coverSize }}
						/>
					</View>
					<View style={styles.landscapeRight}>
						<View style={styles.trackTitleRow}>
							<View
								ref={titleSlotRef}
								collapsable={false}
								onLayout={measurePreviewTargets}
								style={styles.trackTitleTextCol}
							>
								<Animated.View style={destinationTitleStyle}>
									<Text
										variant='titleLarge'
										style={styles.boldTitle}
										numberOfLines={1}
									>
										{track.title}
									</Text>
									{track.artist?.name ? (
										<Text
											variant='bodyMedium'
											style={{ color: colors.onSurfaceVariant }}
											numberOfLines={1}
										>
											{track.artist.name}
										</Text>
									) : null}
								</Animated.View>
							</View>
							{isBilibiliVideo && (
								<Animated.View style={[styles.likeSlot, chromeFadeStyle]}>
									<Icon
										source='heart-outline'
										size={24}
										color={colors.onSurfaceVariant}
									/>
								</Animated.View>
							)}
						</View>
						<Animated.View style={chromeFadeStyle}>
							<View style={styles.landscapeSliderGap}>
								{renderSlider(false)}
							</View>
							{renderNormalControls()}
						</Animated.View>
					</View>
				</View>
			</View>
		)
	}

	// Branch 4: Split Lyrics Landscape
	const isTabletWide = windowWidth >= 760
	const isCompactWidth = windowWidth < 520
	const padLeft = Math.max(
		insets.left,
		isPhoneLandscape ? 16 : isTabletWide ? 36 : isCompactWidth ? 12 : 20,
	)
	const padRight = Math.max(
		insets.right,
		isPhoneLandscape ? 16 : isTabletWide ? 28 : isCompactWidth ? 10 : 16,
	)
	const padBottom = Math.max(insets.bottom, isPhoneLandscape ? 6 : 12)
	const columnGap = isPhoneLandscape
		? 18
		: isTabletWide
			? 24
			: isCompactWidth
				? 8
				: 16
	const usableWidth = Math.max(
		400,
		windowWidth - padLeft - padRight - columnGap,
	)
	const leftColumnWidth = isPhoneLandscape
		? Math.min(Math.max(usableWidth * 0.45, 286), 368)
		: isTabletWide
			? Math.min(Math.max(windowWidth * 0.39, 300), 430)
			: Math.max(windowWidth * (isCompactWidth ? 0.47 : 0.42), 168)
	const availHeight = Math.max(
		260,
		windowHeight - headerTotalTop - padBottom - (isPhoneLandscape ? 8 : 0),
	)
	const showPhoneLandscapeHalo =
		enableSpectrumVisualizer || playerFestivalTheme !== null
	const phoneLandscapeBaseCoverSize = Math.floor(
		Math.min(Math.max(availHeight * 0.34, 86), 116),
	)
	const phoneLandscapeCoverSize = showPhoneLandscapeHalo
		? Math.max(74, phoneLandscapeBaseCoverSize - 18)
		: phoneLandscapeBaseCoverSize
	const phoneLandscapeCoverSlotSize = showPhoneLandscapeHalo
		? phoneLandscapeCoverSize + 28
		: phoneLandscapeCoverSize
	const leftInnerPadding = isTabletWide ? 18 : isCompactWidth ? 6 : 12
	const leftContentWidth = Math.max(140, leftColumnWidth - leftInnerPadding * 2)
	const tabletCoverSize = Math.floor(
		Math.min(
			leftContentWidth * (isCompactWidth ? 0.84 : 0.78),
			Math.max(110, availHeight - (isCompactWidth ? 244 : 288)),
			isTabletWide ? 280 : 210,
		),
	)

	return (
		<View
			ref={rootRef}
			collapsable={false}
			onLayout={measurePreviewTargets}
			pointerEvents='none'
			style={[
				styles.root,
				styles.splitLandscapeRow,
				{
					width: windowWidth,
					height: windowHeight,
					paddingLeft: padLeft,
					paddingRight: isTabletWide ? 0 : padRight,
					gap: columnGap,
				},
			]}
		>
			{renderHeader()}

			{isPhoneLandscape ? (
				<View
					style={[
						styles.phoneLandscapeLeft,
						{
							width: leftColumnWidth,
							paddingTop: headerTotalTop + 4,
							paddingBottom: padBottom + 4,
						},
					]}
				>
					<View style={styles.phoneLandscapeTopRow}>
						<View
							style={[
								styles.centeredIcon,
								{
									width: phoneLandscapeCoverSlotSize,
									height: phoneLandscapeCoverSlotSize,
								},
							]}
						>
							<View
								ref={coverSlotRef}
								collapsable={false}
								onLayout={measurePreviewTargets}
								style={{
									width: phoneLandscapeCoverSize,
									height: phoneLandscapeCoverSize,
								}}
							/>
						</View>
						<View style={styles.phoneLandscapeMetaCol}>
							<View
								ref={titleSlotRef}
								collapsable={false}
								onLayout={measurePreviewTargets}
								style={styles.splitPortraitInfoCol}
							>
								<Animated.View style={destinationTitleStyle}>
									<Text
										variant='titleLarge'
										style={[styles.boldTitle, styles.phoneLandscapeTitleText]}
										numberOfLines={1}
									>
										{track.title}
									</Text>
									{track.artist?.name ? (
										<Text
											variant='bodyMedium'
											style={{ color: colors.onSurfaceVariant }}
											numberOfLines={1}
										>
											{track.artist.name}
										</Text>
									) : null}
								</Animated.View>
							</View>
							{isBilibiliVideo && (
								<Animated.View style={chromeFadeStyle}>
									{renderActionCircles(38, 20)}
								</Animated.View>
							)}
						</View>
					</View>

					<Animated.View
						style={[styles.phoneLandscapeControls, chromeFadeStyle]}
					>
						<View style={styles.sliderSection}>{renderSlider(true)}</View>
						{renderTransportRow({
							transportBtnSize: 38,
							sideIconSize: 21,
							mainSkipSize: 36,
							mainPlaySize: 68,
							mainControlsGap: 18,
						})}
						<View style={styles.phoneVolumeSection}>{renderVolumeBar()}</View>
					</Animated.View>
				</View>
			) : (
				<View
					style={[
						styles.tabletLandscapeLeft,
						{
							width: leftColumnWidth,
							paddingTop: headerTotalTop,
							paddingBottom: padBottom,
							paddingHorizontal: leftInnerPadding,
						},
					]}
				>
					<View style={styles.tabletLandscapeCoverWrap}>
						<View
							ref={coverSlotRef}
							collapsable={false}
							onLayout={measurePreviewTargets}
							style={{ width: tabletCoverSize, height: tabletCoverSize }}
						/>
					</View>
					<View style={styles.tabletLandscapeCluster}>
						<View style={styles.trackTitleRow}>
							<View
								ref={titleSlotRef}
								collapsable={false}
								onLayout={measurePreviewTargets}
								style={styles.trackTitleTextCol}
							>
								<Animated.View style={destinationTitleStyle}>
									<Text
										variant={isCompactWidth ? 'titleMedium' : 'titleLarge'}
										style={styles.boldTitle}
										numberOfLines={1}
									>
										{track.title}
									</Text>
									{track.artist?.name ? (
										<Text
											variant={isCompactWidth ? 'bodySmall' : 'bodyMedium'}
											style={{ color: colors.onSurfaceVariant }}
											numberOfLines={1}
										>
											{track.artist.name}
										</Text>
									) : null}
								</Animated.View>
							</View>
							<Animated.View style={chromeFadeStyle}>
								{renderActionCircles(
									isCompactWidth ? 34 : 38,
									isCompactWidth ? 18 : 20,
								)}
							</Animated.View>
						</View>
						<Animated.View
							style={[styles.tabletLandscapeControlsFade, chromeFadeStyle]}
						>
							<View style={styles.sliderSection}>{renderSlider(true)}</View>
							{renderTransportRow({
								transportBtnSize: isCompactWidth ? 30 : 38,
								sideIconSize: isCompactWidth ? 18 : 22,
								mainSkipSize: isCompactWidth ? 26 : 40,
								mainPlaySize: isCompactWidth ? 50 : 80,
								mainControlsGap: isCompactWidth ? 6 : 18,
							})}
							<View style={styles.phoneVolumeSection}>{renderVolumeBar()}</View>
						</Animated.View>
					</View>
				</View>
			)}
		</View>
	)
})

const styles = StyleSheet.create({
	root: {
		position: 'relative',
	},
	headerOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		zIndex: 10,
	},
	headerTitleContainer: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		justifyContent: 'center',
		alignItems: 'center',
	},
	headerTitleText: {
		textAlign: 'center',
	},
	headerRightActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	centeredIcon: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	playCircle: {
		borderRadius: 99999,
	},
	trackInfoWrapper: {
		flex: 1,
		justifyContent: 'center',
	},
	trackInfoWrapperLargeTablet: {
		flex: 0,
		marginBottom: 28,
	},
	coverContainer: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 32,
	},
	trackInfoContainer: {
		paddingHorizontal: 24,
	},
	trackTitleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		minHeight: 52,
		gap: 10,
	},
	trackTitleRowTablet: {
		minHeight: 58,
	},
	trackTitleRowLarge: {
		minHeight: 64,
	},
	trackTitleTextCol: {
		flex: 1,
		marginRight: 8,
	},
	boldTitle: {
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
	likeSlot: {
		padding: 8,
	},
	controlsContainer: {
		paddingHorizontal: 24,
	},
	sliderRoot: {
		width: '100%',
		justifyContent: 'center',
	},
	sliderSection: {
		width: '100%',
		marginTop: 2,
	},
	sliderTrackWrap: {
		height: 25,
		justifyContent: 'center',
		position: 'relative',
		alignSelf: 'center',
	},
	fullWidth: {
		width: '100%',
	},
	ninetyPercent: {
		width: '90%',
	},
	sliderTrack: {
		height: 4,
		borderRadius: 2,
		overflow: 'hidden',
		width: '100%',
	},
	sliderFill: {
		height: '100%',
		width: '100%',
		transformOrigin: 'left center',
	},
	sliderThumb: {
		position: 'absolute',
		left: 0,
		top: 7.5,
		width: 10,
		height: 10,
		borderRadius: 5,
	},
	timeContainer: {
		marginTop: 4,
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignSelf: 'center',
	},
	timeLabel: {
		fontVariant: ['tabular-nums'],
		includeFontPadding: false,
	},
	mainControlsRow: {
		flexDirection: 'row',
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
	transportRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		width: '100%',
		paddingHorizontal: 2,
		marginTop: 2,
	},
	volumeSliderLargeTablet: {
		marginTop: 24,
		marginBottom: 4,
		height: 30,
		justifyContent: 'center',
	},
	phoneVolumeSection: {
		width: '100%',
		paddingHorizontal: 2,
	},
	volumeBarRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		height: 26,
	},
	volumeTrack: {
		flex: 1,
		height: 4,
		borderRadius: 2,
		overflow: 'hidden',
	},
	volumeFill: {
		width: '65%',
		height: '100%',
		borderRadius: 2,
	},
	actionButtonsRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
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
	splitPortraitHeader: {
		position: 'absolute',
		flexDirection: 'column',
		alignItems: 'stretch',
		paddingTop: 4,
		paddingBottom: 10,
		zIndex: 10,
	},
	splitPortraitHeaderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	splitPortraitInfoCol: {
		flex: 1,
		gap: 2,
	},
	splitPortraitBottomDeck: {
		position: 'absolute',
		bottom: 0,
		paddingTop: 8,
		gap: 8,
		zIndex: 10,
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
	},
	landscapeRight: {
		flex: 0.58,
		justifyContent: 'center',
	},
	landscapeSliderGap: {
		marginTop: 16,
		marginBottom: 20,
	},
	splitLandscapeRow: {
		flexDirection: 'row',
		alignItems: 'stretch',
	},
	phoneLandscapeLeft: {
		justifyContent: 'space-between',
		gap: 8,
	},
	phoneLandscapeTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
	},
	phoneLandscapeMetaCol: {
		flex: 1,
		gap: 8,
		justifyContent: 'center',
	},
	phoneLandscapeTitleText: {
		fontSize: 19,
		lineHeight: 24,
	},
	phoneLandscapeControls: {
		width: '100%',
		gap: 6,
	},
	tabletLandscapeLeft: {
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	tabletLandscapeCoverWrap: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	tabletLandscapeCluster: {
		width: '100%',
		gap: 12,
	},
	tabletLandscapeControlsFade: {
		width: '100%',
		gap: 12,
	},
})
