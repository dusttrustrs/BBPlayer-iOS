import {
	Orpheus,
	RepeatMode,
	useSpectrumVisualizerEnabled,
} from '@bbplayer/orpheus'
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

import { PlayerCommentsCard } from '@/features/player/components/comments/PlayerCommentsCard'
import { AppVolumeSlider } from '@/features/player/components/controls/AppVolumeSlider'
import { MainPlaybackControls } from '@/features/player/components/controls/PlayerControlContent'
import Lyrics from '@/features/player/components/lyrics/PlayerLyrics'
import { PodcastSubtitles } from '@/features/player/components/lyrics/PodcastSubtitles'
import SkinThumbUpBurst from '@/features/player/components/visuals/SkinThumbUpBurst'
import type { TrackSwitchRequest } from '@/features/player/hooks/usePlayerKeyboardShortcuts'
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
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { analyticsService } from '@/lib/services/analyticsService'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

import { PlayerSlider } from './PlayerSlider'
import { TrackInfo } from './PlayerTrackInfo'

export function SplitLyricsPlayer({
	imageRef,
	isFocused,
	externalTrackSwitchSignal,
	externalThumbUpBurstSignal,
	externalOpenOffsetSignal,
	onLongPressCover,
	coverAnchorRef,
	coverHidden = false,
	suppressEntranceAnimation = false,
	immersiveMode = false,
	immersiveProgress,
}: {
	imageRef: ImageRef | null
	isFocused: boolean
	externalTrackSwitchSignal?: TrackSwitchRequest | null
	externalThumbUpBurstSignal?: number
	externalOpenOffsetSignal?: number
	onLongPressCover?: () => void
	coverAnchorRef?: RefObject<View | null>
	coverHidden?: boolean
	suppressEntranceAnimation?: boolean
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
}) {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { colors } = useTheme()
	const isDark = useColorScheme() === 'dark'
	const { width, height } = useWindowDimensions()

	const currentTrack = useCurrentTrack()
	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()
	const isPodcast = useValue(playbackContextStore$.context.mode) === 'podcast'
	const { shuffle: shuffleMode, repeat: repeatMode } = usePlaybackOptions()
	const setSettings = useAppStore((state) => state.setSettings)
	const isCommentsOpen = usePlayerCommentsStore((state) => state.isOpen)
	const activeSkin = useActiveSkin()

	const [isTitleExpanded, setIsTitleExpanded] = useState(false)
	const [thumbUpBurstSignal, setThumbUpBurstSignal] = useState(0)
	const effectiveThumbUpBurstSignal =
		thumbUpBurstSignal + (externalThumbUpBurstSignal ?? 0)

	const isBilibiliVideo = currentTrack?.source === 'bilibili'
	const bvid = isBilibiliVideo ? currentTrack.bilibiliMetadata.bvid : undefined

	const { data: isThumbUp, isPending: isThumbUpPending } =
		useGetVideoIsThumbUp(bvid)
	const { mutate: doThumbUpAction } = useThumbUpVideo()

	const coverSwipeY = useSharedValue(0)
	const coverSwipeOpacity = useSharedValue(1)
	const pendingSwitchDirectionRef = useRef<'prev' | 'next' | null>(null)
	const lastHandledSwitchSeqRef = useRef(0)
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
			void Orpheus.skipToPrevious()
			void analyticsService.logPlayerAction('skip_prev')
		} else {
			void Orpheus.skipToNext()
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

	const portraitHeaderHeightSV = useSharedValue(88)
	const portraitBottomHeightSV = useSharedValue(210)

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
			marginTop: -p * portraitHeaderHeightSV.value,
			transform: [{ scale: 0.96 + 0.04 * entrance.value }],
		}
	})

	const portraitBottomImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity:
				(0.4 + 0.6 * entrance.value) *
				interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
			marginBottom: -p * portraitBottomHeightSV.value,
			transform: [{ scale: 0.96 + 0.04 * entrance.value }],
		}
	})

	const controlsImmersiveStyle = useAnimatedStyle(() => {
		const p = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, 18], Extrapolation.CLAMP),
				},
			],
		}
	})

	const handleThumbUpPress = useCallback(() => {
		if (isThumbUpPending || !isBilibiliVideo || !currentTrack) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (!isThumbUp) {
			setThumbUpBurstSignal((signal) => signal + 1)
		}
		doThumbUpAction({
			bvid: currentTrack.bilibiliMetadata.bvid,
			like: !isThumbUp,
		})
	}, [
		isThumbUpPending,
		isBilibiliVideo,
		currentTrack,
		isThumbUp,
		doThumbUpAction,
	])

	const handleToggleComments = useCallback(() => {
		if (!isBilibiliVideo) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		const store = usePlayerCommentsStore.getState()
		if (store.isOpen) {
			store.close()
		} else {
			store.open()
		}
	}, [isBilibiliVideo])

	const handleCyclePlayMode = useCallback(async () => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		try {
			// 循环顺序：顺序播放 -> 随机播放 -> 列表循环 -> 单曲循环 -> 顺序播放
			if (repeatMode === RepeatMode.TRACK) {
				await setPlayerShuffleMode(false)
				await setPlayerRepeatMode(RepeatMode.OFF)
				setSettings({ listPlayOrderMode: 'sequential' })
				toast.show('顺序播放')
			} else if (shuffleMode) {
				await setPlayerShuffleMode(false)
				await setPlayerRepeatMode(RepeatMode.QUEUE)
				setSettings({ listPlayOrderMode: 'loop' })
				toast.show('列表循环')
			} else if (repeatMode === RepeatMode.QUEUE) {
				await setPlayerShuffleMode(false)
				await setPlayerRepeatMode(RepeatMode.TRACK)
				toast.show('单曲循环')
			} else {
				await setPlayerShuffleMode(true)
				await setPlayerRepeatMode(RepeatMode.QUEUE)
				setSettings({ listPlayOrderMode: 'shuffle' })
				toast.show('随机播放')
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

	const isIPad = Math.min(width, height) >= 600
	const isPortrait = height >= width
	const isIPadPortrait = isIPad && isPortrait
	const isLargeIPadPortrait = isIPadPortrait && Math.min(width, height) >= 900
	const isPhoneLandscape = !isIPad && width > height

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

	const renderLyricsOrComments = () =>
		isCommentsOpen ? (
			<PlayerCommentsCard
				bvid={bvid}
				isLandscape={true}
			/>
		) : (
			<Computed>
				{() =>
					playbackContextStore$.context.mode.get() === 'podcast' ? (
						<PodcastSubtitles
							active={isFocused}
							embedded
						/>
					) : (
						<Lyrics
							currentIndex={1}
							splitMode
							externalOpenOffsetSignal={externalOpenOffsetSignal}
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
							backgroundColor: isCommentsOpen
								? colors.primaryContainer
								: actionCircleBg,
							opacity: pressed ? 0.72 : 1,
						},
					]}
					accessibilityRole='button'
					accessibilityLabel='评论'
				>
					<Icon
						source='comment-text-outline'
						size={iconSize - 1}
						color={
							isCommentsOpen ? colors.onPrimaryContainer : primaryControlColor
						}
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
					color={playModeActive ? colors.primary : secondaryControlColor}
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

	// 竖屏分栏布局（iPhone 竖屏与 iPad 竖屏共用：顶部紧凑封面+歌曲信息，中部全宽沉浸歌词/评论，底部黄金比例操控区）
	if (isPortrait) {
		const padH = Math.max(
			insets.left,
			insets.right,
			isLargeIPadPortrait ? 56 : isIPadPortrait ? 36 : 20,
		)
		const padBottom = Math.max(
			insets.bottom,
			isLargeIPadPortrait ? 24 : isIPadPortrait ? 18 : 12,
		)
		const showPhoneHalo = enableSpectrumVisualizer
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

		return (
			<Show if={playbackContextStore$.ready}>
				<View
					style={[
						styles.phonePortraitRoot,
						{
							paddingHorizontal: padH,
						},
						isIPadPortrait && {
							width: '100%',
							maxWidth: isLargeIPadPortrait ? 780 : 680,
							alignSelf: 'center',
						},
					]}
					testID='split-lyrics-player'
				>
					<Animated.View
						pointerEvents={immersiveMode ? 'none' : 'auto'}
						onLayout={(e) => {
							const h = e.nativeEvent.layout.height
							if (h > 0) portraitHeaderHeightSV.set(h)
						}}
						style={[
							styles.phonePortraitHeader,
							isIPadPortrait && {
								gap: 16,
								paddingTop: 8,
								paddingBottom: 14,
							},
							portraitHeaderImmersiveStyle,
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
								onLongPressCover={onLongPressCover}
								coverAnchorRef={coverAnchorRef}
								coverHidden={coverHidden}
								coverRef={imageRef}
								coverAnimatedStyle={coverSwipeStyle}
							/>
						</View>
						<View style={styles.phonePortraitInfoCol}>
							<TouchableRipple
								onPress={() => setIsTitleExpanded((prev) => !prev)}
							>
								<Text
									variant={isIPadPortrait ? 'titleLarge' : 'titleMedium'}
									style={[
										styles.trackTitle,
										isLargeIPadPortrait && { fontSize: 24, lineHeight: 30 },
										isIPadPortrait &&
											!isLargeIPadPortrait && { fontSize: 21, lineHeight: 27 },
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
											isLargeIPadPortrait && { fontSize: 16, lineHeight: 22 },
										]}
										numberOfLines={1}
									>
										{currentTrack.artist.name}
									</Text>
								</TouchableRipple>
							)}
						</View>
						{isIPadPortrait
							? renderActionButtons(
									isLargeIPadPortrait ? 46 : 42,
									isLargeIPadPortrait ? 23 : 21,
								)
							: renderActionButtons(36, 19)}
					</Animated.View>

					<Animated.View
						style={[styles.phonePortraitLyricsStage, rightAnimStyle]}
					>
						{renderLyricsOrComments()}
					</Animated.View>

					<Animated.View
						pointerEvents={immersiveMode ? 'none' : 'auto'}
						onLayout={(e) => {
							const h = e.nativeEvent.layout.height
							if (h > 0) portraitBottomHeightSV.set(h)
						}}
						style={[
							styles.phonePortraitBottomDeck,
							{ paddingBottom: padBottom },
							isIPadPortrait && {
								paddingTop: 12,
								gap: isLargeIPadPortrait ? 14 : 10,
							},
							portraitBottomImmersiveStyle,
						]}
					>
						<View style={styles.sliderSection}>
							<PlayerSlider fullWidth />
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
				</View>
			</Show>
		)
	}

	// iPhone 横屏分栏布局：专为 375~440pt 矮屏定制的左控右词双栏，无需滚动、组件比例均衡
	if (isPhoneLandscape) {
		const padLeft = Math.max(insets.left, 16)
		const padRight = Math.max(insets.right, 16)
		const padBottom = Math.max(insets.bottom, 6)
		const columnGap = 18
		const usableWidth = Math.max(400, width - padLeft - padRight - columnGap)
		const leftColumnWidth = Math.min(Math.max(usableWidth * 0.45, 286), 368)
		const availHeight = Math.max(260, height - insets.top - 52 - padBottom)
		const showPhoneLandscapeHalo = enableSpectrumVisualizer
		const baseCoverSize = Math.floor(
			Math.min(Math.max(availHeight * 0.34, 86), 116),
		)
		const coverSize = showPhoneLandscapeHalo
			? Math.max(74, baseCoverSize - 18)
			: baseCoverSize
		const coverSlotSize = showPhoneLandscapeHalo ? coverSize + 28 : coverSize

		return (
			<Show if={playbackContextStore$.ready}>
				<View
					style={[
						styles.rootRow,
						{
							paddingLeft: padLeft,
							paddingRight: padRight,
							paddingBottom: padBottom,
							gap: columnGap,
						},
					]}
					testID='split-lyrics-player'
				>
					<Animated.View
						style={[
							styles.phoneLandscapeLeft,
							{ width: leftColumnWidth },
							leftAnimStyle,
						]}
					>
						<View style={styles.phoneLandscapeTopRow}>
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
									spectrumMaxBarHeight={10}
									coverMaxSize={coverSize}
									onArtistPress={() => void 0}
									onPressCover={() => void 0}
									onLongPressCover={onLongPressCover}
									coverAnchorRef={coverAnchorRef}
									coverHidden={coverHidden}
									coverRef={imageRef}
									coverAnimatedStyle={coverSwipeStyle}
								/>
							</View>
							<View style={styles.phoneLandscapeMetaCol}>
								<View style={styles.infoTextCol}>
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
								</View>
								{renderActionButtons(38, 20)}
							</View>
						</View>

						<Animated.View
							pointerEvents={immersiveMode ? 'none' : 'auto'}
							style={[styles.phoneLandscapeControls, controlsImmersiveStyle]}
						>
							<View style={styles.sliderSection}>
								<PlayerSlider fullWidth />
							</View>
							{renderTransportRow({
								transportBtnSize: 38,
								sideIconSize: 21,
								mainSkipSize: 36,
								mainPlaySize: 68,
								mainControlsGap: 18,
								compactSize: false,
							})}
							<View style={styles.phoneVolumeSection}>
								<AppVolumeSlider />
							</View>
						</Animated.View>
					</Animated.View>

					<Animated.View style={[styles.rightColumn, rightAnimStyle]}>
						{renderLyricsOrComments()}
					</Animated.View>
				</View>
			</Show>
		)
	}

	// iPad 布局（完全保留原有参数与比例，不受影响）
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
	const padBottom = Math.max(insets.bottom, 12)
	const availHeight = Math.max(300, height - insets.top - 56 - padBottom)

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
			{/* 左上方：圆形歌曲封面（兼容频谱光环与唱片旋转） */}
			<View
				style={[
					styles.coverWrapper,
					isTallPortrait && { flex: 0 },
					{
						minHeight: coverSize + (isCompactWidth ? 12 : 24),
					},
				]}
			>
				<TrackInfo
					part='cover'
					forceCircle
					coverMaxSize={coverSize}
					spectrumVisibleHeight={Math.max(coverSize + 90, availHeight * 0.56)}
					onArtistPress={() => void 0}
					onPressCover={() => void 0}
					onLongPressCover={onLongPressCover}
					coverAnchorRef={coverAnchorRef}
					coverHidden={coverHidden}
					coverRef={imageRef}
					coverAnimatedStyle={coverSwipeStyle}
				/>
			</View>

			{/* 左下方：歌曲信息 + 进度条 + 播放控制 + App 独立音量控制条 */}
			<View style={styles.controlsCluster}>
				{/* 标题、歌手与操作圆钮 */}
				<View style={styles.infoRow}>
					<View style={styles.infoTextCol}>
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
					</View>

					{renderActionButtons(
						isCompactWidth ? 34 : 38,
						isCompactWidth ? 18 : 20,
					)}
				</View>

				<Animated.View
					pointerEvents={immersiveMode ? 'none' : 'auto'}
					style={[styles.controlsImmersiveWrap, controlsImmersiveStyle]}
				>
					{/* 进度条 */}
					<View style={styles.sliderSection}>
						<PlayerSlider fullWidth />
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
						paddingRight: padRight,
						paddingBottom: padBottom,
						gap: isTabletWide ? 24 : isCompactWidth ? 8 : 16,
					},
				]}
				testID='split-lyrics-player'
			>
				{/* 左侧：圆形封面 + 控制区 + App 独立音量条 */}
				<Animated.View
					style={[styles.leftColumn, { width: leftColumnWidth }, leftAnimStyle]}
				>
					{needsVerticalScroll ? (
						<ScrollView
							style={styles.flex}
							contentContainerStyle={styles.scrollLeftContent}
							showsVerticalScrollIndicator={false}
						>
							{leftColumnContent}
						</ScrollView>
					) : (
						leftColumnContent
					)}
				</Animated.View>

				{/* 右侧：常驻歌词界面 + 右下角圆形歌词源切换按钮（开启评论时展示评论卡片） */}
				<Animated.View style={[styles.rightColumn, rightAnimStyle]}>
					{renderLyricsOrComments()}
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
	},
	leftColumn: {
		alignSelf: 'stretch',
		justifyContent: 'center',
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
		flexDirection: 'column',
		alignItems: 'stretch',
		overflow: 'hidden',
	},
	phonePortraitHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingTop: 4,
		paddingBottom: 10,
		zIndex: 2,
	},
	phonePortraitInfoCol: {
		flex: 1,
		gap: 2,
	},
	phonePortraitLyricsStage: {
		flex: 1,
		position: 'relative',
		minHeight: 160,
	},
	phonePortraitBottomDeck: {
		width: '100%',
		paddingTop: 8,
		gap: 8,
	},
	phoneVolumeSection: {
		width: '100%',
		paddingHorizontal: 2,
	},
	phoneLandscapeLeft: {
		alignSelf: 'stretch',
		justifyContent: 'space-between',
		paddingVertical: 4,
		gap: 8,
		zIndex: 2,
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
})
