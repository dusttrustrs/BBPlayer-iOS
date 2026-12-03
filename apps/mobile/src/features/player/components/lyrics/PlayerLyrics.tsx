import { parseAndMergeLyrics, type LyricLine } from '@bbplayer/splash'
import MaskedView from '@react-native-masked-view/masked-view'
import { LinearGradient } from 'expo-linear-gradient'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { Text, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedScrollHandler,
	useSharedValue,
	useDerivedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import useLyricSync from '@/features/player/hooks/useLyricSync'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useSmoothProgress from '@/hooks/player/useSmoothProgress'
import { lyricsQueryKeys, useSmartFetchLyrics } from '@/hooks/queries/lyrics'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { queryClient } from '@/lib/config/queryClient'
import lyricService from '@/lib/services/lyricService'
import { toastAndLogError } from '@/utils/error-handling'

import {
	AppleMusicInterludeDots,
	AppleMusicLyricLineItem,
	computeInterludeGapMs,
} from './AppleMusicLyricItem'
import { ModernLyricLineItem, OldSchoolLyricLineItem } from './LyricLineItem'
import { LyricsControlOverlay } from './LyricsControlOverlay'
import { LyricsOffsetControl } from './LyricsOffsetControl'
import { LyricSourcePicker } from './LyricSourcePicker'

const Lyrics = memo(function Lyrics({
	currentIndex,
	onPressBackground,
	splitMode = false,
	externalOpenOffsetSignal,
}: {
	currentIndex: number
	onPressBackground?: () => void
	splitMode?: boolean
	externalOpenOffsetSignal?: number
}) {
	const insets = useSafeAreaInsets()
	const dimensions = useWindowDimensions()
	const windowHeight = dimensions.height
	const isLandscape = dimensions.width > dimensions.height
	const isTabletPortrait = dimensions.width >= 600 && !isLandscape && !splitMode
	const useSimpleFade = isLandscape || splitMode
	const portraitControlsPaddingBottom = Math.max(insets.bottom + 14, 24)
	const portraitBottomClearance = portraitControlsPaddingBottom + 136
	const portraitBottomFadeHeight = 28
	const portraitBottomScrollPadding =
		portraitBottomClearance + portraitBottomFadeHeight + 80
	const theme = useTheme()
	const colors = theme.colors
	const scrollViewRef = useRef<Animated.ScrollView>(null)
	const itemLayoutsRef = useRef<{ [index: number]: number }>({})
	const enableOldSchoolStyleLyric = useAppStore(
		(state) => state.settings.enableOldSchoolStyleLyric,
	)
	const enableAppleStyleLyrics = useAppStore(
		(state) => state.settings.enableAppleStyleLyrics ?? true,
	)

	const scrollToIndex = useCallback(
		(index: number, animated = true) => {
			const y = itemLayoutsRef.current[index]
			if (y !== undefined && scrollViewRef.current) {
				const anchorRatio = splitMode
					? 0.25
					: enableAppleStyleLyrics && !enableOldSchoolStyleLyric
						? 0.26
						: 0.18
				scrollViewRef.current.scrollTo({
					y: Math.max(0, y - windowHeight * anchorRatio),
					animated,
				})
			}
		},
		[
			windowHeight,
			splitMode,
			enableAppleStyleLyrics,
			enableOldSchoolStyleLyric,
		],
	)

	const [offsetMenuVisible, setOffsetMenuVisible] = useState(false)
	const lastHandledOffsetSignalRef = useRef(externalOpenOffsetSignal ?? 0)

	useEffect(() => {
		if (
			externalOpenOffsetSignal !== undefined &&
			externalOpenOffsetSignal > lastHandledOffsetSignalRef.current
		) {
			lastHandledOffsetSignalRef.current = externalOpenOffsetSignal
			if (currentIndex === 1) {
				setOffsetMenuVisible(true)
			}
		}
	}, [externalOpenOffsetSignal, currentIndex])
	const track = useCurrentTrack()
	const enableVerbatimLyrics = useAppStore(
		(state) => state.settings.enableVerbatimLyrics,
	)

	const { position: currentTime } = useSmoothProgress()

	useEffect(() => {
		itemLayoutsRef.current = {}
	}, [track?.uniqueKey])

	const {
		data: lyrics,
		isPending,
		isError,
		error,
	} = useSmartFetchLyrics(currentIndex === 1, track ?? undefined)
	const [preferredLyricType, setPreferredLyricType] = useState<
		'translation' | 'romaji'
	>('translation')

	const [tempOffset, setTempOffset] = useState(0)

	useEffect(() => {
		if (lyrics?.misc?.userOffset !== undefined) {
			setTempOffset(lyrics.misc.userOffset)
		} else {
			setTempOffset(0)
		}
	}, [lyrics?.misc?.userOffset])

	const offsetSharedValue = useSharedValue(0)
	useEffect(() => {
		offsetSharedValue.set(tempOffset)
	}, [tempOffset, offsetSharedValue])

	const adjustedCurrentTime = useDerivedValue(() => {
		return currentTime.value - offsetSharedValue.value
	})

	const finalLyrics = useMemo(() => {
		if (!lyrics?.lrc) return []

		let parsedLines
		try {
			parsedLines = parseAndMergeLyrics({
				lrc: lyrics.lrc,
				tlyric: lyrics.tlyric,
				romalrc: lyrics.romalrc,
			})
		} catch (_e) {
			return null
		}

		if (parsedLines.length === 0) return null

		const lastLine = parsedLines.at(-1)
		const paddingTimestamp =
			(lastLine ? lastLine.startTime : 0) + Number.EPSILON
		return [
			...parsedLines,
			{
				startTime: paddingTimestamp,
				endTime: paddingTimestamp,
				content: '',
				translations: [],
				isDynamic: false,
				spans: [],
				isPaddingItem: true,
			} as LyricLine & { isPaddingItem?: boolean },
		]
	}, [lyrics])

	const {
		currentLyricIndex,
		isUserScrolling,
		onUserScrollEnd,
		onUserScrollStart,
		handleJumpToLyric,
	} = useLyricSync(
		((finalLyrics ?? []) as (LyricLine & { isPaddingItem?: boolean })[]).filter(
			(l) => !l.isPaddingItem,
		),
		scrollToIndex,
		-tempOffset,
		currentIndex === 1,
	)

	const scrollHandler = useAnimatedScrollHandler({
		onBeginDrag: () => {
			scheduleOnRN(onUserScrollStart)
		},
		onEndDrag: () => {
			scheduleOnRN(onUserScrollEnd)
		},
	})

	const handleChangeOffset = (delta: number) => {
		setTempOffset((prev) => prev + delta)
	}

	const handleCloseOffsetMenu = () => {
		setOffsetMenuVisible(false)
		if (!lyrics || !track) return

		requestAnimationFrame(async () => {
			const currentLyrics = lyrics
			const newLyrics = {
				...currentLyrics,
				misc: {
					...currentLyrics.misc,
					userOffset: tempOffset,
				},
			}
			queryClient.setQueryData(
				lyricsQueryKeys.smartFetchLyrics(track.uniqueKey),
				newLyrics,
			)

			const saveResult = await lyricService.saveLyricsToFile(
				newLyrics,
				track.uniqueKey,
			)
			if (saveResult.isErr()) {
				toastAndLogError('保存歌词偏移量失败', saveResult.error, 'Lyrics')
			}
		})
	}

	const handleEditLyrics = () => {
		if (!track || !lyrics) return
		useModalStore.getState().open('EditLyrics', {
			uniqueKey: track.uniqueKey,
			lyrics: lyrics,
		})
	}

	const handleOpenOffsetMenu = useCallback(() => {
		setOffsetMenuVisible(true)
	}, [])

	if (!track) return null

	const showSourcePicker = splitMode || !isLandscape
	const sourcePickerNode = showSourcePicker ? (
		<LyricSourcePicker
			track={track}
			currentLyrics={lyrics}
			showTranslationToggle={!!lyrics?.tlyric && !!lyrics?.romalrc}
			translationType={preferredLyricType}
			onToggleTranslation={() =>
				setPreferredLyricType((prev) =>
					prev === 'translation' ? 'romaji' : 'translation',
				)
			}
			onEditLyrics={handleEditLyrics}
			onOpenOffsetMenu={handleOpenOffsetMenu}
			bottomOffset={splitMode ? undefined : portraitControlsPaddingBottom + 140}
			rightOffset={
				splitMode
					? 12
					: isTabletPortrait
						? Math.max(
								(dimensions.width - Math.min(dimensions.width - 96, 620)) / 2,
								24,
							)
						: 16
			}
			compact={!splitMode && !isTabletPortrait}
		/>
	) : null

	if (isPending) {
		return (
			<View style={styles.pendingContainer}>
				<ActivityIndicator size={'large'} />
				{sourcePickerNode}
			</View>
		)
	}

	if (isError) {
		return (
			<View style={styles.lyricsContainer}>
				<ScrollView
					style={styles.errorScrollView}
					contentContainerStyle={styles.errorContentContainer}
				>
					<Text
						variant='bodyMedium'
						style={styles.errorText}
					>
						歌词加载失败：{error.message}
					</Text>
				</ScrollView>
				{sourcePickerNode}
			</View>
		)
	}

	const renderLyrics = () => {
		if (lyrics.errorMessage) {
			return (
				<ScrollView
					style={styles.errorScrollView}
					contentContainerStyle={styles.errorContentContainer}
				>
					<Text
						variant='bodyMedium'
						style={styles.errorText}
					>
						{lyrics.errorMessage}
					</Text>
				</ScrollView>
			)
		}

		if (!lyrics.lrc || !finalLyrics) {
			return (
				<Animated.ScrollView
					contentContainerStyle={[
						styles.rawLyricsScrollViewContainer,
						{
							paddingTop: windowHeight * 0.05,
							paddingBottom: useSimpleFade
								? Math.max(windowHeight * 0.25, 120)
								: Math.max(windowHeight * 0.56, portraitBottomScrollPadding),
						},
					]}
					scrollEventThrottle={16}
					onScroll={scrollHandler}
				>
					<Text
						variant='bodyMedium'
						style={styles.rawLyricsText}
					>
						{lyrics ? '原始歌词：' : ''}
						{lyrics.lrc}
						{lyrics.tlyric ? `\n\n翻译歌词：${lyrics.tlyric}` : ''}
					</Text>
				</Animated.ScrollView>
			)
		}
		const useAppleStyle = enableAppleStyleLyrics && !enableOldSchoolStyleLyric
		const lyricLines = finalLyrics as (LyricLine & {
			isPaddingItem?: boolean
		})[]
		const interludeDotColor = theme.dark
			? 'rgba(255, 255, 255, 0.85)'
			: 'rgba(17, 17, 17, 0.72)'
		const introGap = useAppleStyle
			? computeInterludeGapMs(
					undefined,
					lyricLines[0]?.isPaddingItem ? undefined : lyricLines[0],
				)
			: null

		return (
			<Animated.ScrollView
				nestedScrollEnabled
				ref={scrollViewRef}
				contentContainerStyle={{
					justifyContent: 'center',
					pointerEvents: offsetMenuVisible ? 'none' : 'auto',
					paddingTop: useAppleStyle
						? windowHeight * (splitMode ? 0.12 : 0.15)
						: splitMode
							? windowHeight * 0.08
							: windowHeight * 0.04,
					paddingHorizontal: isTabletPortrait ? 56 : 0,
				}}
				showsVerticalScrollIndicator={false}
				scrollEventThrottle={16}
				onScroll={scrollHandler}
			>
				{introGap ? (
					<AppleMusicInterludeDots
						gapStartMs={introGap.startMs}
						gapEndMs={introGap.endMs}
						currentTime={adjustedCurrentTime}
						dotColor={interludeDotColor}
					/>
				) : null}
				{lyricLines.map((item, index) => {
					if (item.isPaddingItem) {
						return (
							<Pressable
								key='padding_item'
								style={{
									height: splitMode
										? Math.max(windowHeight * 0.36, 160)
										: isLandscape
											? 80
											: Math.max(
													windowHeight * 0.56,
													portraitBottomScrollPadding,
												),
								}}
								onPress={onPressBackground}
							/>
						)
					}

					const nextItem = lyricLines[index + 1]
					const interludeGap = useAppleStyle
						? computeInterludeGapMs(
								item,
								nextItem?.isPaddingItem ? undefined : nextItem,
							)
						: null

					return (
						<View
							// oxlint-disable-next-line eslint/react/no-array-index-key -- lyrics might have duplicate start times, index is needed for uniqueness
							key={`${index}_${item.startTime}`}
							onLayout={(e) => {
								itemLayoutsRef.current[index] = e.nativeEvent.layout.y
							}}
						>
							{enableOldSchoolStyleLyric ? (
								<OldSchoolLyricLineItem
									item={item}
									currentHighlightIndex={currentLyricIndex}
									index={index}
									jumpToThisLyric={handleJumpToLyric}
									onPressBackground={onPressBackground}
									currentTime={adjustedCurrentTime}
									enableVerbatimLyrics={enableVerbatimLyrics}
									preferredLyricType={preferredLyricType}
								/>
							) : useAppleStyle ? (
								<AppleMusicLyricLineItem
									item={item}
									currentHighlightIndex={currentLyricIndex}
									index={index}
									jumpToThisLyric={handleJumpToLyric}
									onPressBackground={onPressBackground}
									currentTime={adjustedCurrentTime}
									enableVerbatimLyrics={enableVerbatimLyrics}
									preferredLyricType={preferredLyricType}
									compact={splitMode || isLandscape}
									isUserScrolling={isUserScrolling}
								/>
							) : (
								<ModernLyricLineItem
									item={item}
									currentHighlightIndex={currentLyricIndex}
									index={index}
									jumpToThisLyric={handleJumpToLyric}
									onPressBackground={onPressBackground}
									currentTime={adjustedCurrentTime}
									enableVerbatimLyrics={enableVerbatimLyrics}
									preferredLyricType={preferredLyricType}
								/>
							)}
							{interludeGap ? (
								<AppleMusicInterludeDots
									gapStartMs={interludeGap.startMs}
									gapEndMs={interludeGap.endMs}
									currentTime={adjustedCurrentTime}
									dotColor={interludeDotColor}
								/>
							) : null}
						</View>
					)
				})}
			</Animated.ScrollView>
		)
	}

	return (
		<View
			style={styles.lyricsContainer}
			testID='player-lyrics-view'
		>
			<View style={styles.lyricsContent}>
				<MaskedView
					style={{ flex: 1 }}
					maskElement={
						<View
							style={{ flex: 1 }}
							pointerEvents='none'
						>
							<LinearGradient
								style={[styles.gradient]}
								start={{ x: 0, y: 0 }}
								end={{ x: 0, y: 1 }}
								colors={['transparent', colors.background]}
								locations={[0, 1]}
							/>

							<View
								style={{
									flex: 1,
									backgroundColor: colors.background,
								}}
							/>

							{useSimpleFade ? (
								<LinearGradient
									style={styles.gradient}
									start={{ x: 0, y: 0 }}
									end={{ x: 0, y: 1 }}
									colors={[colors.background, 'transparent']}
									locations={[0, 1]}
								/>
							) : (
								<>
									<LinearGradient
										style={{ height: portraitBottomFadeHeight }}
										start={{ x: 0, y: 0 }}
										end={{ x: 0, y: 1 }}
										colors={[colors.background, 'transparent']}
										locations={[0, 1]}
									/>
									<View
										style={{
											height: portraitBottomClearance,
											backgroundColor: 'transparent',
										}}
									/>
								</>
							)}
						</View>
					}
				>
					{renderLyrics()}
				</MaskedView>
			</View>

			{/* 播放器控件覆盖层（分栏模式由左侧控制区接管，不再重复渲染） */}
			{!splitMode && <LyricsControlOverlay />}

			{/* 分栏模式右下角圆形歌词源切换按钮与浮层 */}
			{sourcePickerNode}

			{/* 歌词偏移量调整面板 */}
			<LyricsOffsetControl
				visible={offsetMenuVisible}
				offset={tempOffset}
				onChangeOffset={handleChangeOffset}
				onClose={handleCloseOffsetMenu}
			/>
		</View>
	)
})

const styles = StyleSheet.create({
	pendingContainer: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	errorScrollView: {
		flex: 1,
		marginHorizontal: 30,
	},
	errorContentContainer: {
		justifyContent: 'center',
		alignItems: 'center',
		marginTop: 40, // 不被渐变 mask 遮挡到
	},
	errorText: {
		textAlign: 'center',
	},
	rawLyricsScrollViewContainer: {
		justifyContent: 'center',
		alignItems: 'center',
	},
	rawLyricsText: {
		textAlign: 'center',
	},
	lyricsContainer: {
		flex: 1,
	},
	lyricsContent: {
		flex: 1,
		flexDirection: 'column',
	},
	gradient: {
		height: 60,
	},
})

Lyrics.displayName = 'Lyrics'

export default Lyrics
