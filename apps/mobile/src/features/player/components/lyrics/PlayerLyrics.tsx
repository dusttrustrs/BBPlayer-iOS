import {
	isNativeLyricsViewSupported,
	NativeLyricsView,
	type NativeLyricLine,
} from '@bbplayer/orpheus'
import { parseAndMergeLyrics, type LyricLine } from '@bbplayer/splash'
import MaskedView from '@react-native-masked-view/masked-view'
import { LinearGradient } from 'expo-linear-gradient'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text as RNText,
	useWindowDimensions,
	View,
} from 'react-native'
import { Text, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedScrollHandler,
	useDerivedValue,
	useSharedValue,
	type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { LyricsChristmasDecor } from '@/components/christmas/PlayerSurfaceChristmasDecor'
import ActivityIndicator from '@/components/common/ActivityIndicator'
import { getPlayerHeaderMoreButtonMetrics } from '@/features/player/components/main/PlayerHeader'
import { usePlayerFestivalTheme } from '@/features/player/components/visuals/playerChristmasTheme'
import useLyricSync from '@/features/player/hooks/useLyricSync'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useSmoothProgress from '@/hooks/player/useSmoothProgress'
import { lyricsQueryKeys, useSmartFetchLyrics } from '@/hooks/queries/lyrics'
import useAppStore from '@/hooks/stores/useAppStore'
import { useLyricsOffsetKeyboardStore } from '@/hooks/stores/useLyricsOffsetKeyboardStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useLyricsCustomFontFamily } from '@/hooks/ui/useLyricsCustomFontFamily'
import { queryClient } from '@/lib/config/queryClient'
import lyricService from '@/lib/services/lyricService'
import { toastAndLogError } from '@/utils/error-handling'

import { ModernLyricLineItem } from './LyricLineItem'
import { LyricsControlOverlay } from './LyricsControlOverlay'
import { LyricsOffsetControl } from './LyricsOffsetControl'
import { LyricSourcePicker } from './LyricSourcePicker'

function buildNativeLines(
	lines: LyricLine[],
	preferredLyricType: 'translation' | 'romaji',
	enableVerbatimLyrics: boolean,
): NativeLyricLine[] {
	return lines.map((line) => {
		const subText =
			preferredLyricType === 'romaji'
				? line.romaji || line.translation || line.translations?.[0]
				: line.translation || line.romaji || line.translations?.[0]

		return {
			startTime: line.startTime,
			endTime: line.endTime,
			content: line.content,
			subText,
			spans:
				enableVerbatimLyrics && line.isDynamic
					? line.spans.map((span) => ({
							text: span.text,
							startTime: span.startTime,
							endTime: span.endTime,
						}))
					: [],
		}
	})
}

const LYRIC_SOURCE_PICKER_FAB_SIZE = 46

const Lyrics = memo(function Lyrics({
	currentIndex,
	onPressBackground,
	splitMode = false,
	externalOpenOffsetSignal,
	topInset = 0,
	bottomInset,
	sourcePickerBottomOffset,
	sourcePickerRightOffset,
	sourcePickerTopOffset,
	contentPaddingLeft = 0,
	contentPaddingRight = 0,
	immersiveMode = false,
	immersiveProgress,
	immersiveTopInset,
}: {
	currentIndex: number
	onPressBackground?: () => void
	splitMode?: boolean
	externalOpenOffsetSignal?: number
	topInset?: number
	bottomInset?: number
	sourcePickerBottomOffset?: number
	sourcePickerRightOffset?: number
	sourcePickerTopOffset?: number
	contentPaddingLeft?: number
	contentPaddingRight?: number
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
	immersiveTopInset?: number
}) {
	const insets = useSafeAreaInsets()
	const dimensions = useWindowDimensions()
	const windowHeight = dimensions.height
	const isLandscape = dimensions.width > dimensions.height
	const isTabletPortrait = dimensions.width >= 600 && !isLandscape && !splitMode
	const isPortraitSplit = splitMode && dimensions.height >= dimensions.width
	const headerMoreMetrics = getPlayerHeaderMoreButtonMetrics(
		dimensions.width,
		dimensions.height,
		insets.right,
	)
	const isPortraitImmersive = immersiveMode && !isLandscape
	const useSimpleFade = isLandscape || splitMode || isPortraitImmersive
	const portraitControlsPaddingBottom = Math.max(insets.bottom + 14, 24)
	const portraitBottomClearance = portraitControlsPaddingBottom + 136
	const portraitBottomFadeHeight = 28
	const portraitBottomScrollPadding =
		portraitBottomClearance + portraitBottomFadeHeight + 80
	const hasExplicitImmersiveTop =
		immersiveMode && immersiveTopInset !== undefined
	const effectiveTopInset = immersiveMode ? (immersiveTopInset ?? 0) : topInset
	const effectiveBottomInset = immersiveMode
		? 0
		: bottomInset !== undefined
			? bottomInset
			: useSimpleFade
				? 0
				: portraitBottomClearance
	const effectiveFadeTop = hasExplicitImmersiveTop
		? 28
		: isPortraitImmersive
			? Math.max(insets.top + 14, 44)
			: isLandscape && immersiveMode
				? Math.max(insets.top + 12, 32)
				: isPortraitSplit
					? 36
					: 60
	const effectiveFadeBottom = isPortraitImmersive
		? Math.max(insets.bottom + 10, 32)
		: isLandscape && immersiveMode
			? Math.max(insets.bottom + 10, 28)
			: isPortraitSplit
				? 36
				: useSimpleFade
					? 60
					: portraitBottomFadeHeight
	const theme = useTheme()
	const colors = theme.colors
	const playerFestivalTheme = usePlayerFestivalTheme()
	const scrollViewRef = useRef<Animated.ScrollView>(null)
	const itemLayoutsRef = useRef<{ [index: number]: number }>({})
	const useNativeLyrics = useAppStore(
		(state) =>
			isNativeLyricsViewSupported &&
			(state.settings.enableAppleStyleLyrics ?? true),
	)
	const lyricsFontFamily = useLyricsCustomFontFamily()
	const lyricsTextAlign = useAppStore(
		(state) => state.settings.lyricsTextAlign ?? 'left',
	)
	const lyricsLineSpacing = useAppStore(
		(state) => state.settings.lyricsLineSpacing ?? 'normal',
	)

	const scrollToIndex = useCallback(
		(index: number, animated = true) => {
			const y = itemLayoutsRef.current[index]
			if (y !== undefined && scrollViewRef.current) {
				const anchorRatio = splitMode ? 0.25 : 0.18
				scrollViewRef.current.scrollTo({
					y: Math.max(0, y - windowHeight * anchorRatio),
					animated,
				})
			}
		},
		[windowHeight, splitMode],
	)

	const [offsetMenuVisible, setOffsetMenuVisible] = useState(false)
	const lastHandledOffsetSignalRef = useRef(externalOpenOffsetSignal ?? 0)
	const closeOffsetMenuRef = useRef<() => void>(() => void 0)

	useEffect(() => {
		if (immersiveMode && offsetMenuVisible) {
			closeOffsetMenuRef.current()
		}
	}, [immersiveMode, offsetMenuVisible])

	useEffect(() => {
		if (
			externalOpenOffsetSignal !== undefined &&
			externalOpenOffsetSignal > lastHandledOffsetSignalRef.current
		) {
			lastHandledOffsetSignalRef.current = externalOpenOffsetSignal
			if (offsetMenuVisible) {
				closeOffsetMenuRef.current()
			} else if (currentIndex === 1 && !immersiveMode) {
				setOffsetMenuVisible(true)
			}
		}
	}, [externalOpenOffsetSignal, currentIndex, offsetMenuVisible, immersiveMode])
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
	const tempOffsetRef = useRef(0)

	useEffect(() => {
		const initialOffset = lyrics?.misc?.userOffset ?? 0
		tempOffsetRef.current = initialOffset
		setTempOffset(initialOffset)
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

	const syncableLyrics = useMemo(
		() =>
			(
				(finalLyrics ?? []) as (LyricLine & { isPaddingItem?: boolean })[]
			).filter((l) => !l.isPaddingItem),
		[finalLyrics],
	)

	const {
		currentLyricIndex,
		onUserScrollEnd,
		onUserScrollStart,
		handleJumpToLyric,
	} = useLyricSync(
		syncableLyrics,
		scrollToIndex,
		-tempOffset,
		currentIndex === 1 && !useNativeLyrics,
		adjustedCurrentTime,
	)

	const nativeLines = useMemo(
		() =>
			useNativeLyrics
				? buildNativeLines(
						syncableLyrics,
						preferredLyricType,
						enableVerbatimLyrics,
					)
				: [],
		[useNativeLyrics, syncableLyrics, preferredLyricType, enableVerbatimLyrics],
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
		const nextOffset = Number((tempOffsetRef.current + delta).toFixed(1))
		tempOffsetRef.current = nextOffset
		setTempOffset(nextOffset)
	}

	const handleCloseOffsetMenu = () => {
		setOffsetMenuVisible(false)
		if (!lyrics || !track) return

		const offsetToSave = tempOffsetRef.current
		requestAnimationFrame(async () => {
			const currentLyrics = lyrics
			const newLyrics = {
				...currentLyrics,
				misc: {
					...currentLyrics.misc,
					userOffset: offsetToSave,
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
	const changeOffsetRef = useRef<(delta: number) => void>(() => void 0)
	useEffect(() => {
		changeOffsetRef.current = handleChangeOffset
		closeOffsetMenuRef.current = handleCloseOffsetMenu
	})

	useEffect(() => {
		if (!offsetMenuVisible) {
			useLyricsOffsetKeyboardStore.getState().unregister()
			return
		}
		useLyricsOffsetKeyboardStore.getState().register({
			adjustOffset: (delta) => changeOffsetRef.current(delta),
			confirmAndClose: () => closeOffsetMenuRef.current(),
		})
		return () => {
			useLyricsOffsetKeyboardStore.getState().unregister()
		}
	}, [offsetMenuVisible])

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

	const isPhoneLandscape =
		isLandscape && Math.min(dimensions.width, dimensions.height) < 600
	const isPhonePortraitSplit =
		isPortraitSplit && Math.min(dimensions.width, dimensions.height) < 600
	const isIPadPortraitSplit =
		isPortraitSplit && Math.min(dimensions.width, dimensions.height) >= 600
	const iPadFabRightOffset = Math.max(
		4,
		headerMoreMetrics.centerFromScreenRight - LYRIC_SOURCE_PICKER_FAB_SIZE / 2,
	)
	const sourcePickerNode = (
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
			bottomOffset={
				sourcePickerBottomOffset ??
				(isPortraitSplit
					? isIPadPortraitSplit
						? 8
						: 4
					: isLandscape
						? isPhoneLandscape
							? 6
							: 12
						: portraitControlsPaddingBottom + 140)
			}
			rightOffset={
				sourcePickerRightOffset ??
				(isPortraitSplit
					? isIPadPortraitSplit
						? iPadFabRightOffset
						: 0
					: isLandscape
						? isPhoneLandscape
							? 6
							: headerMoreMetrics.isTablet
								? iPadFabRightOffset
								: 12
						: isTabletPortrait
							? iPadFabRightOffset
							: 16)
			}
			topOffset={sourcePickerTopOffset ?? topInset}
			compact={
				isPhoneLandscape ||
				isPhonePortraitSplit ||
				(!splitMode && !isTabletPortrait)
			}
			immersiveMode={immersiveMode}
			immersiveProgress={immersiveProgress}
		/>
	)

	if (isPending) {
		return (
			<View
				style={[styles.pendingContainer, { paddingTop: effectiveTopInset }]}
			>
				<ActivityIndicator size={'large'} />
				{sourcePickerNode}
			</View>
		)
	}

	if (isError) {
		return (
			<View style={styles.lyricsContainer}>
				<ScrollView
					style={[styles.errorScrollView, { paddingTop: effectiveTopInset }]}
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
					style={[styles.errorScrollView, { paddingTop: effectiveTopInset }]}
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
							paddingTop:
								effectiveTopInset +
								(hasExplicitImmersiveTop
									? 12
									: isPortraitImmersive
										? Math.max(insets.top + 28, windowHeight * 0.06)
										: windowHeight * 0.05),
							paddingBottom:
								effectiveBottomInset +
								(useSimpleFade
									? isPortraitImmersive
										? Math.max(insets.bottom + 24, 48)
										: Math.max(windowHeight * 0.25, 120)
									: Math.max(windowHeight * 0.56, portraitBottomScrollPadding)),
						},
					]}
					scrollEventThrottle={16}
					onScroll={scrollHandler}
				>
					<RNText
						style={[
							styles.rawLyricsText,
							{ color: colors.onSurface, textAlign: lyricsTextAlign },
							lyricsFontFamily ? { fontFamily: lyricsFontFamily } : undefined,
						]}
					>
						{lyrics ? '原始歌词：' : ''}
						{lyrics.lrc}
						{lyrics.tlyric ? `\n\n翻译歌词：${lyrics.tlyric}` : ''}
					</RNText>
				</Animated.ScrollView>
			)
		}

		const lyricLines = finalLyrics as (LyricLine & {
			isPaddingItem?: boolean
		})[]

		return (
			<Animated.ScrollView
				nestedScrollEnabled
				ref={scrollViewRef}
				contentContainerStyle={{
					justifyContent: 'center',
					pointerEvents: offsetMenuVisible ? 'none' : 'auto',
					paddingTop:
						effectiveTopInset +
						(hasExplicitImmersiveTop
							? 8
							: isPortraitImmersive
								? Math.max(insets.top + 24, windowHeight * 0.05)
								: splitMode
									? windowHeight * 0.08
									: windowHeight * 0.04),
					paddingHorizontal: isTabletPortrait ? 56 : 0,
				}}
				showsVerticalScrollIndicator={false}
				scrollEventThrottle={16}
				onScroll={scrollHandler}
			>
				{lyricLines.map((item, index) => {
					if (item.isPaddingItem) {
						return (
							<Pressable
								key='padding_item'
								style={{
									height: isPortraitImmersive
										? Math.max(windowHeight * 0.34, insets.bottom + 80)
										: splitMode
											? effectiveBottomInset +
												Math.max(windowHeight * 0.24, 100)
											: isLandscape
												? 80
												: Math.max(
														windowHeight * 0.56,
														portraitBottomScrollPadding,
													),
								}}
								onPress={immersiveMode ? undefined : onPressBackground}
							/>
						)
					}

					return (
						<View
							// oxlint-disable-next-line eslint/react/no-array-index-key -- lyrics might have duplicate start times, index is needed for uniqueness
							key={`${index}_${item.startTime}`}
							onLayout={(e) => {
								itemLayoutsRef.current[index] = e.nativeEvent.layout.y
							}}
						>
							<ModernLyricLineItem
								item={item}
								currentHighlightIndex={currentLyricIndex}
								index={index}
								jumpToThisLyric={handleJumpToLyric}
								onPressBackground={
									immersiveMode ? undefined : onPressBackground
								}
								currentTime={adjustedCurrentTime}
								enableVerbatimLyrics={enableVerbatimLyrics}
								preferredLyricType={preferredLyricType}
								fontFamily={lyricsFontFamily}
								immersiveMode={immersiveMode}
								textAlign={lyricsTextAlign}
								lineSpacing={lyricsLineSpacing}
							/>
						</View>
					)
				})}
			</Animated.ScrollView>
		)
	}

	const isDarkLyricsSurface = theme.dark
	const showNativeLyrics =
		useNativeLyrics && !lyrics.errorMessage && !!lyrics.lrc && !!finalLyrics

	const renderNativeLyrics = () => (
		<NativeLyricsView
			style={{ flex: 1, pointerEvents: offsetMenuVisible ? 'none' : 'auto' }}
			lines={nativeLines}
			offset={tempOffset}
			paused={currentIndex !== 1}
			color={isDarkLyricsSurface ? '#FFFFFF' : '#000000'}
			blendMode={isDarkLyricsSurface ? 'plus' : 'normal'}
			fontSize={
				isIPadPortraitSplit
					? Math.min(dimensions.width, dimensions.height) >= 900
						? 40
						: 35
					: undefined
			}
			fadeTop={effectiveFadeTop}
			fadeBottom={effectiveFadeBottom}
			topInset={effectiveTopInset}
			bottomInset={effectiveBottomInset}
			fontFamily={lyricsFontFamily ?? ''}
			textAlign={lyricsTextAlign}
			lineSpacing={lyricsLineSpacing}
			onLinePress={({ nativeEvent }) => {
				void handleJumpToLyric(nativeEvent.index)
			}}
			onBackgroundPress={immersiveMode ? undefined : onPressBackground}
		/>
	)

	return (
		<View
			style={styles.lyricsContainer}
			testID='player-lyrics-view'
		>
			<View
				style={[
					styles.lyricsContent,
					{
						paddingLeft: contentPaddingLeft,
						paddingRight: contentPaddingRight,
					},
				]}
			>
				{showNativeLyrics ? (
					renderNativeLyrics()
				) : (
					<MaskedView
						style={{ flex: 1 }}
						maskElement={
							<View
								style={{ flex: 1 }}
								pointerEvents='none'
							>
								<View
									style={{
										height: effectiveTopInset,
										backgroundColor: 'transparent',
									}}
								/>
								<LinearGradient
									style={{ height: effectiveFadeTop }}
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

								<LinearGradient
									style={{ height: effectiveFadeBottom }}
									start={{ x: 0, y: 0 }}
									end={{ x: 0, y: 1 }}
									colors={[colors.background, 'transparent']}
									locations={[0, 1]}
								/>
								<View
									style={{
										height: effectiveBottomInset,
										backgroundColor: 'transparent',
									}}
								/>
							</View>
						}
					>
						{renderLyrics()}
					</MaskedView>
				)}
			</View>

			{playerFestivalTheme && (
				<LyricsChristmasDecor
					theme={playerFestivalTheme}
					splitMode={splitMode}
					topInset={effectiveTopInset}
					bottomInset={effectiveBottomInset}
					immersiveMode={immersiveMode}
				/>
			)}

			{/* 播放器控件覆盖层（分栏模式由左侧控制区接管，不再重复渲染） */}
			{!splitMode && (
				<LyricsControlOverlay
					immersiveMode={immersiveMode}
					immersiveProgress={immersiveProgress}
				/>
			)}

			{/* 分栏模式右下角圆形歌词源切换按钮与浮层 */}
			{sourcePickerNode}

			{/* 歌词偏移量调整面板 */}
			<LyricsOffsetControl
				visible={!immersiveMode && offsetMenuVisible}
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
		fontSize: 14,
		lineHeight: 20,
		textAlign: 'center',
	},
	lyricsContainer: {
		flex: 1,
	},
	lyricsContent: {
		flex: 1,
		flexDirection: 'column',
	},
})

Lyrics.displayName = 'Lyrics'

export default Lyrics
