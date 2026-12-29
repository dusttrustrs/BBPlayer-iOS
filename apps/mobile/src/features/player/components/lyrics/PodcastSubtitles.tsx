import { useValue } from '@legendapp/state/react'
import MaskedView from '@react-native-masked-view/masked-view'
import { LinearGradient } from 'expo-linear-gradient'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import {
	ActivityIndicator,
	Dialog,
	List,
	Portal,
	Text,
	useTheme,
} from 'react-native-paper'
import Animated, {
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import Button from '@/components/common/Button'
import { EASING_EMPHASIZED_DECEL } from '@/constants/motion'
import { MainPlaybackControls } from '@/features/player/components/controls/PlayerControlContent'
import { PlayerSlider } from '@/features/player/components/main/PlayerSlider'
import { usePlayerSubtitles } from '@/features/player/hooks/usePlayerSubtitles'
import { useSubtitlePlayback } from '@/features/player/hooks/useSubtitlePlayback'
import { createSubtitleReaderStore } from '@/features/player/stores/subtitleReaderStore'
import { exportSubtitles } from '@/features/player/utils/exportSubtitles'
import { subtitleLabel } from '@/features/player/utils/subtitles'
import useAppStore from '@/hooks/stores/useAppStore'
import { toastAndLogError } from '@/utils/error-handling'

import {
	SubtitleLocateButton,
	SubtitleReaderToolbar,
	SubtitleTranscript,
} from './SubtitleReader'

const TOOLBAR_AUTO_COLLAPSE_MS = 3500

export function PodcastSubtitles({
	active,
	embedded = false,
	immersiveMode = false,
	immersiveProgress,
	topInset,
	immersiveTopInset,
	collapsibleToolbar = false,
	videoSpacerHeight,
	toolbarHeightSV,
	toolbarHorizontalPadding,
}: {
	active: boolean
	embedded?: boolean
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
	topInset?: number
	immersiveTopInset?: number
	collapsibleToolbar?: boolean
	videoSpacerHeight?: number
	toolbarHeightSV?: SharedValue<number>
	toolbarHorizontalPadding?: number
}) {
	const data = usePlayerSubtitles(active)
	const { lines, trackId } = data
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const { width, height: windowHeight } = useWindowDimensions()
	const isLandscape = width > windowHeight
	const [pickerVisible, setPickerVisible] = useState(false)
	const [exporting, setExporting] = useState(false)
	const exportingRef = useRef(false)
	const [height, setHeight] = useState(0)
	const [controlsHeight, setControlsHeight] = useState(0)
	const hasBilibiliCookie = useAppStore((state) => state.hasBilibiliCookie())
	const sourceKey = `${data.key}:${data.selected?.id_str ?? data.selected?.id}`

	const store = useMemo(
		() => createSubtitleReaderStore(lines, trackId ?? undefined, sourceKey),
		[lines, trackId, sourceKey],
	)

	useSubtitlePlayback(store, active)
	const playbackReady = useValue(store.state$.ready)
	const searchVisible = useValue(store.state$.searchVisible)
	const searchQuery = useValue(store.state$.search)
	const useVideoCollapsibleToolbar =
		collapsibleToolbar && videoSpacerHeight !== undefined

	const [toolbarExpanded, setToolbarExpanded] = useState(true)
	const [measuredToolbarHeight, setMeasuredToolbarHeight] = useState(52)
	const localToolbarHeightSV = useSharedValue(
		useVideoCollapsibleToolbar ? 52 : 0,
	)
	const toolbarOpacitySV = useSharedValue(1)

	useEffect(() => {
		if (useVideoCollapsibleToolbar && active) {
			setToolbarExpanded(true)
		}
	}, [useVideoCollapsibleToolbar, active, sourceKey])

	useEffect(() => {
		if (
			!useVideoCollapsibleToolbar ||
			!active ||
			!toolbarExpanded ||
			searchVisible ||
			searchQuery.trim() ||
			pickerVisible ||
			data.lines.length === 0
		) {
			return
		}
		const timer = setTimeout(() => {
			setToolbarExpanded(false)
		}, TOOLBAR_AUTO_COLLAPSE_MS)
		return () => clearTimeout(timer)
	}, [
		useVideoCollapsibleToolbar,
		active,
		toolbarExpanded,
		searchVisible,
		searchQuery,
		pickerVisible,
		data.lines.length,
	])

	useEffect(() => {
		const targetH = useVideoCollapsibleToolbar
			? toolbarExpanded
				? measuredToolbarHeight
				: 0
			: 0
		localToolbarHeightSV.set(
			withTiming(targetH, {
				duration: 260,
				easing: EASING_EMPHASIZED_DECEL,
			}),
		)
		toolbarHeightSV?.set(
			withTiming(targetH, {
				duration: 260,
				easing: EASING_EMPHASIZED_DECEL,
			}),
		)
		toolbarOpacitySV.set(
			withTiming(!useVideoCollapsibleToolbar || toolbarExpanded ? 1 : 0, {
				duration: 220,
				easing: EASING_EMPHASIZED_DECEL,
			}),
		)
	}, [
		useVideoCollapsibleToolbar,
		toolbarExpanded,
		measuredToolbarHeight,
		localToolbarHeightSV,
		toolbarHeightSV,
		toolbarOpacitySV,
	])

	useEffect(() => {
		if (!useVideoCollapsibleToolbar) {
			toolbarHeightSV?.set(0)
		}
	}, [useVideoCollapsibleToolbar, toolbarHeightSV])

	const handleScrollReachTop = useCallback(() => {
		if (useVideoCollapsibleToolbar) {
			setToolbarExpanded(true)
		}
	}, [useVideoCollapsibleToolbar])

	const handleScrollDownIntent = useCallback(() => {
		if (
			useVideoCollapsibleToolbar &&
			!searchVisible &&
			!searchQuery.trim() &&
			!pickerVisible
		) {
			setToolbarExpanded(false)
		}
	}, [useVideoCollapsibleToolbar, searchVisible, searchQuery, pickerVisible])

	const showControls =
		!embedded && !isLandscape && height - insets.bottom >= 520
	const controlsPaddingBottom = Math.max(insets.bottom + 14, 24)
	const effectiveControlsHeight = showControls
		? controlsHeight > 0
			? controlsHeight
			: controlsPaddingBottom + 148
		: 0
	const collapsedBottomPadding = Math.max(insets.bottom + 8, 16)
	const openPicker = useCallback(() => setPickerVisible(true), [])

	const collapsibleToolbarAnimStyle = useAnimatedStyle(
		() => ({
			height: localToolbarHeightSV.value,
			opacity: toolbarOpacitySV.value,
		}),
		[localToolbarHeightSV, toolbarOpacitySV],
	)

	const containerAnimStyle = useAnimatedStyle(() => {
		if (
			(topInset === undefined || topInset <= 0) &&
			immersiveTopInset === undefined
		) {
			return {}
		}
		const p = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		const startTop = topInset ?? 0
		const targetTop =
			immersiveTopInset !== undefined
				? immersiveTopInset
				: Math.max(insets.top + 44, startTop - 8)
		return {
			paddingTop: interpolate(
				p,
				[0, 1],
				[startTop, targetTop],
				Extrapolation.CLAMP,
			),
		}
	}, [
		topInset,
		immersiveTopInset,
		insets.top,
		immersiveProgress,
		immersiveMode,
	])

	const transcriptAnimStyle = useAnimatedStyle(() => {
		if (!showControls) {
			return {}
		}
		const p = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		return {
			paddingBottom: interpolate(
				p,
				[0, 1],
				[effectiveControlsHeight, collapsedBottomPadding],
				Extrapolation.CLAMP,
			),
		}
	}, [
		showControls,
		effectiveControlsHeight,
		collapsedBottomPadding,
		immersiveProgress,
		immersiveMode,
	])

	const controlsAnimStyle = useAnimatedStyle(() => {
		const p = immersiveProgress
			? immersiveProgress.value
			: immersiveMode
				? 1
				: 0
		return {
			opacity: interpolate(p, [0, 1], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(p, [0, 1], [0, 32], Extrapolation.CLAMP),
				},
			],
		}
	}, [immersiveProgress, immersiveMode])

	useEffect(() => {
		setPickerVisible(false)
	}, [data.key, active])

	const handleExport = async () => {
		if (exportingRef.current || !data.selected || !data.lines.length) return
		exportingRef.current = true
		setExporting(true)

		try {
			await exportSubtitles(
				data.lines,
				data.title,
				subtitleLabel(data.selected),
			)
		} catch (error) {
			toastAndLogError('字幕导出失败', error, 'Player.Subtitles')
		}

		exportingRef.current = false
		setExporting(false)
	}

	return (
		<Animated.View
			pointerEvents={useVideoCollapsibleToolbar ? 'box-none' : 'auto'}
			style={[styles.container, containerAnimStyle]}
			onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
			testID='player-subtitles-view'
		>
			{useVideoCollapsibleToolbar ? (
				<>
					<Animated.View
						pointerEvents={toolbarExpanded ? 'auto' : 'none'}
						style={[styles.collapsibleToolbarClip, collapsibleToolbarAnimStyle]}
					>
						<View
							style={styles.collapsibleToolbarMeasure}
							onLayout={(event) => {
								const h = Math.ceil(event.nativeEvent.layout.height)
								if (h > 0) {
									setMeasuredToolbarHeight((prev) =>
										Math.abs(prev - h) > 1 ? h : prev,
									)
								}
							}}
						>
							<SubtitleReaderToolbar
								store={store}
								label={
									data.selected ? subtitleLabel(data.selected) : 'B 站字幕'
								}
								canSelect={!!data.tracks.length}
								canSearch={!!data.lines.length}
								onSelect={openPicker}
								horizontalPadding={toolbarHorizontalPadding}
							/>
						</View>
					</Animated.View>
					<View
						pointerEvents='none'
						style={{ height: videoSpacerHeight + 8 }}
					/>
				</>
			) : (
				<SubtitleReaderToolbar
					store={store}
					label={data.selected ? subtitleLabel(data.selected) : 'B 站字幕'}
					canSelect={!!data.tracks.length}
					canSearch={!!data.lines.length}
					onSelect={openPicker}
					horizontalPadding={toolbarHorizontalPadding}
				/>
			)}
			<Animated.View style={[styles.transcript, transcriptAnimStyle]}>
				{data.isLoading || (data.lines.length > 0 && !playbackReady) ? (
					<View style={styles.message}>
						<ActivityIndicator />
						<Text>正在加载字幕…</Text>
					</View>
				) : data.isError ? (
					<View style={styles.message}>
						<Text>字幕加载失败，播放不受影响</Text>
						<Button
							testID='subtitles-retry'
							onPress={() => {
								void data.retry()
							}}
						>
							重试
						</Button>
					</View>
				) : !data.lines.length ? (
					<View style={styles.message}>
						<Text>
							{data.isLocal
								? '本地音频不支持 B 站字幕'
								: data.selected
									? '这份字幕暂无内容，可尝试切换其他字幕'
									: '此视频暂无可用字幕'}
						</Text>
						{!data.isLocal && !hasBilibiliCookie && (
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								部分字幕需要先在「我的」登录 B 站账号
							</Text>
						)}
					</View>
				) : (
					<MaskedView
						style={styles.transcript}
						maskElement={
							<View
								style={styles.transcript}
								pointerEvents='none'
							>
								<LinearGradient
									style={
										useVideoCollapsibleToolbar
											? styles.edgeFadeCompact
											: styles.edgeFade
									}
									colors={['transparent', '#000']}
									start={{ x: 0, y: 0 }}
									end={{ x: 0, y: 1 }}
								/>
								<View style={styles.maskSolid} />
								<LinearGradient
									style={styles.edgeFade}
									colors={['#000', 'transparent']}
									start={{ x: 0, y: 0 }}
									end={{ x: 0, y: 1 }}
								/>
							</View>
						}
					>
						<SubtitleTranscript
							key={sourceKey}
							store={store}
							active={active}
							compactTop={useVideoCollapsibleToolbar}
							onScrollReachTop={handleScrollReachTop}
							onScrollDownIntent={handleScrollDownIntent}
						/>
					</MaskedView>
				)}
				{playbackReady &&
					!data.isLoading &&
					!data.isError &&
					data.lines.length > 0 && <SubtitleLocateButton store={store} />}
			</Animated.View>
			{showControls && (
				<Animated.View
					pointerEvents={immersiveMode ? 'none' : 'auto'}
					onLayout={(event) => {
						const h = Math.round(event.nativeEvent.layout.height)
						if (h > 0) {
							setControlsHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev))
						}
					}}
					style={[
						styles.controlsOverlay,
						{ paddingBottom: controlsPaddingBottom },
						controlsAnimStyle,
					]}
				>
					<PlayerSlider showChapterTitle={false} />
					<MainPlaybackControls
						podcast
						size='compact'
					/>
				</Animated.View>
			)}
			<Portal>
				<Dialog
					visible={pickerVisible && active}
					onDismiss={() => setPickerVisible(false)}
				>
					<Dialog.Title>选择字幕</Dialog.Title>
					<Dialog.Content>
						<Text variant='bodyMedium'>
							记住你的语言偏好；没有对应字幕时优先使用人工字幕。
						</Text>
					</Dialog.Content>
					<Dialog.ScrollArea style={{ maxHeight: 320 }}>
						<ScrollView>
							{data.tracks.map((track) => (
								<List.Item
									testID='subtitles-track-option'
									key={track.id_str ?? String(track.id)}
									title={subtitleLabel(track)}
									titleNumberOfLines={3}
									accessibilityRole='radio'
									accessibilityState={{ checked: track === data.selected }}
									right={(props) => (
										<List.Icon
											{...props}
											icon={
												track === data.selected
													? 'radiobox-marked'
													: 'radiobox-blank'
											}
											color={
												track === data.selected
													? colors.primary
													: colors.onSurfaceVariant
											}
										/>
									)}
									onPress={() => {
										data.select(track)
										setPickerVisible(false)
									}}
								/>
							))}
						</ScrollView>
					</Dialog.ScrollArea>
					<Dialog.Actions>
						<Button
							icon='download-outline'
							loading={exporting}
							disabled={
								exporting ||
								data.isLoading ||
								data.isError ||
								!data.lines.length
							}
							onPress={() => {
								void handleExport()
							}}
							testID='subtitle-export-lrc'
						>
							导出 LRC
						</Button>
						<Button onPress={() => setPickerVisible(false)}>完成</Button>
					</Dialog.Actions>
				</Dialog>
			</Portal>
		</Animated.View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	transcript: { flex: 1 },
	controlsOverlay: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
		paddingHorizontal: 24,
		zIndex: 2,
	},
	edgeFade: { height: 60 },
	edgeFadeCompact: { height: 28 },
	collapsibleToolbarClip: {
		overflow: 'hidden',
		position: 'relative',
	},
	collapsibleToolbarMeasure: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
	},
	maskSolid: { flex: 1, backgroundColor: '#000' },
	message: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
		padding: 24,
		gap: 16,
	},
})
