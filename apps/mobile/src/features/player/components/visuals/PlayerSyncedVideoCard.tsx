import { NativeSyncedVideoView, useIsPlaying } from '@bbplayer/orpheus'
import { Image } from 'expo-image'
import {
	type ComponentProps,
	memo,
	useCallback,
	useEffect,
	useRef,
	useState,
} from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Icon, Text } from 'react-native-paper'
import Animated, {
	FadeIn,
	FadeOut,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { EASING_EMPHASIZED_DECEL, SPRING_SMOOTH } from '@/constants/motion'
import {
	PLAYER_CHRISTMAS_GOLD,
	usePlayerChristmasThemeEnabled,
} from '@/features/player/components/visuals/playerChristmasTheme'
import { usePlayerVideoContext } from '@/features/player/components/visuals/PlayerVideoContext'
import { VideoDanmakuOverlay } from '@/features/player/components/visuals/VideoDanmakuOverlay'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import * as Haptics from '@/utils/haptics'

const DOUBLE_TAP_WINDOW_MS = 260
const HUD_AUTO_HIDE_MS = 3200
const LOADING_PILL_DELAY_MS = 220

export const PlayerSyncedVideoCard = memo(function PlayerSyncedVideoCard({
	width,
	height,
	borderRadius = 18,
	active,
	paused = false,
	onRequestClose,
	onRequestFullscreen,
	onLongPress,
	compact = false,
	style,
}: {
	width: number
	height: number
	borderRadius?: number
	active: boolean
	paused?: boolean
	onRequestClose: () => void
	onRequestFullscreen: () => void
	onLongPress?: () => void
	compact?: boolean
	style?: ComponentProps<typeof Animated.View>['style']
}) {
	const videoCtx = usePlayerVideoContext()
	const resizeMode = usePlayerVideoStore((state) => state.resizeMode)
	const toggleResizeMode = usePlayerVideoStore(
		(state) => state.toggleResizeMode,
	)
	const enableDanmaku = usePlayerVideoStore((state) => state.enableDanmaku)
	const toggleDanmaku = usePlayerVideoStore((state) => state.toggleDanmaku)
	const isPlaying = useIsPlaying()
	const isChristmasTheme = usePlayerChristmasThemeEnabled()

	const [hudVisible, setHudVisible] = useState(true)
	const [qualityMenuOpen, setQualityMenuOpen] = useState(false)
	const [showLoadingPill, setShowLoadingPill] = useState(false)

	const lastTapAtRef = useRef(0)
	const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const longPressHandledRef = useRef(false)
	const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const enterScale = useSharedValue(0.95)
	const fillScale = useSharedValue(1)
	const posterOpacity = useSharedValue(1)
	const hudOpacity = useSharedValue(1)

	useEffect(() => {
		enterScale.set(withSpring(1, SPRING_SMOOTH))
	}, [enterScale])

	const isFrameReady = videoCtx?.isFrameReady ?? false
	const isBuffering = videoCtx?.isBuffering ?? false
	const loading = videoCtx?.loading ?? false
	const error = videoCtx?.error ?? null
	const sourceUrl = videoCtx?.sourceUrl ?? null
	const videoAspect = videoCtx?.aspectRatio ?? 16 / 9
	const isWaiting =
		active && !paused && !error && (!isFrameReady || isBuffering || loading)

	// 小屏卡片比例接近视频比例时，cover 模式下补充轻度放大以保证“填充”有明确视觉反馈
	useEffect(() => {
		const cardAspect = width / Math.max(1, height)
		const needsExtraZoom =
			resizeMode === 'cover' && Math.abs(cardAspect / videoAspect - 1) < 0.08
		fillScale.set(
			withTiming(needsExtraZoom ? 1.16 : 1, {
				duration: 220,
				easing: EASING_EMPHASIZED_DECEL,
			}),
		)
	}, [resizeMode, width, height, videoAspect, fillScale])

	useEffect(() => {
		posterOpacity.set(
			withTiming(isFrameReady && !error ? 0 : 1, {
				duration: isFrameReady ? 240 : 160,
				easing: EASING_EMPHASIZED_DECEL,
			}),
		)
	}, [isFrameReady, error, posterOpacity])

	useEffect(() => {
		if (!isWaiting) {
			setShowLoadingPill(false)
			return
		}
		const timer = setTimeout(() => {
			setShowLoadingPill(true)
		}, LOADING_PILL_DELAY_MS)
		return () => clearTimeout(timer)
	}, [isWaiting])

	useEffect(() => {
		hudOpacity.set(
			withTiming(hudVisible ? 1 : 0, {
				duration: 180,
				easing: EASING_EMPHASIZED_DECEL,
			}),
		)
	}, [hudVisible, hudOpacity])

	const clearHudTimer = useCallback(() => {
		if (hudTimerRef.current) {
			clearTimeout(hudTimerRef.current)
			hudTimerRef.current = null
		}
	}, [])

	const scheduleHudAutoHide = useCallback(() => {
		clearHudTimer()
		if (!isPlaying || qualityMenuOpen || Boolean(error)) return
		hudTimerRef.current = setTimeout(() => {
			setHudVisible(false)
			setQualityMenuOpen(false)
		}, HUD_AUTO_HIDE_MS)
	}, [clearHudTimer, isPlaying, qualityMenuOpen, error])

	useEffect(() => {
		if (hudVisible) {
			scheduleHudAutoHide()
		} else {
			clearHudTimer()
		}
		return clearHudTimer
	}, [hudVisible, scheduleHudAutoHide, clearHudTimer])

	useEffect(() => {
		if (error) {
			setHudVisible(true)
		}
	}, [error])

	useEffect(() => {
		return () => {
			clearHudTimer()
			if (singleTapTimerRef.current) {
				clearTimeout(singleTapTimerRef.current)
				singleTapTimerRef.current = null
			}
		}
	}, [clearHudTimer])

	const handleSurfacePress = useCallback(() => {
		if (longPressHandledRef.current) {
			longPressHandledRef.current = false
			return
		}
		const now = Date.now()
		if (now - lastTapAtRef.current <= DOUBLE_TAP_WINDOW_MS) {
			lastTapAtRef.current = 0
			if (singleTapTimerRef.current) {
				clearTimeout(singleTapTimerRef.current)
				singleTapTimerRef.current = null
			}
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			onRequestClose()
			return
		}
		lastTapAtRef.current = now
		if (singleTapTimerRef.current) {
			clearTimeout(singleTapTimerRef.current)
		}
		singleTapTimerRef.current = setTimeout(() => {
			singleTapTimerRef.current = null
			setHudVisible((prev) => {
				if (prev) setQualityMenuOpen(false)
				return !prev
			})
		}, DOUBLE_TAP_WINDOW_MS)
	}, [onRequestClose])

	const handleSurfaceLongPress = useCallback(() => {
		if (!onLongPress) return
		longPressHandledRef.current = true
		if (singleTapTimerRef.current) {
			clearTimeout(singleTapTimerRef.current)
			singleTapTimerRef.current = null
		}
		lastTapAtRef.current = 0
		void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
		onLongPress()
	}, [onLongPress])

	const handleReady = useCallback(
		(event: {
			nativeEvent: { width: number; height: number; duration: number }
		}) => {
			const { width: vw, height: vh } = event.nativeEvent
			if (vw > 0 && vh > 0) {
				videoCtx?.setMeasuredAspectRatio(vw / vh)
			}
			videoCtx?.setIsFrameReady(true)
			videoCtx?.setIsBuffering(false)
		},
		[videoCtx],
	)

	const handleBuffering = useCallback(
		(event: { nativeEvent: { buffering: boolean } }) => {
			videoCtx?.setIsBuffering(event.nativeEvent.buffering)
		},
		[videoCtx],
	)

	const handleError = useCallback(
		(event: { nativeEvent: { code: number; message: string } }) => {
			videoCtx?.setIsBuffering(false)
			videoCtx?.handleNativeError(
				event.nativeEvent.code,
				event.nativeEvent.message,
			)
		},
		[videoCtx],
	)

	const containerAnimStyle = useAnimatedStyle(() => ({
		transform: [{ scale: enterScale.value }],
	}))

	const videoFillScaleStyle = useAnimatedStyle(() => ({
		transform: [{ scale: fillScale.value }],
	}))

	const posterAnimStyle = useAnimatedStyle(() => ({
		opacity: posterOpacity.value,
	}))

	const hudAnimStyle = useAnimatedStyle(() => ({
		opacity: hudOpacity.value,
	}))

	if (!videoCtx) return null

	const borderColor = isChristmasTheme
		? 'rgba(255, 214, 140, 0.28)'
		: 'rgba(255, 255, 255, 0.16)'
	const accentColor = isChristmasTheme
		? PLAYER_CHRISTMAS_GOLD.champagneBright
		: '#FFFFFF'
	const activeBtnBg = isChristmasTheme
		? 'rgba(232, 197, 123, 0.28)'
		: 'rgba(255, 255, 255, 0.24)'
	const btnSize = compact ? 30 : 34
	const iconSize = compact ? 17 : 19
	const showQualitySwitcher = videoCtx.availableQualities.length > 0
	const qualityDropdownMaxH = Math.max(76, height - (compact ? 48 : 56))

	return (
		<Animated.View
			entering={FadeIn.duration(220).easing(EASING_EMPHASIZED_DECEL)}
			exiting={FadeOut.duration(180)}
			style={[
				styles.card,
				{
					width,
					height,
					borderRadius,
					borderColor,
				},
				containerAnimStyle,
				style,
			]}
			testID='player-synced-video-card'
		>
			{sourceUrl ? (
				<Animated.View style={[StyleSheet.absoluteFill, videoFillScaleStyle]}>
					<NativeSyncedVideoView
						style={StyleSheet.absoluteFill}
						sourceUrl={sourceUrl}
						backupUrls={videoCtx.backupUrls}
						indexRangeEnd={videoCtx.indexRangeEnd}
						headers={videoCtx.headers}
						active={active && !paused}
						paused={paused}
						resizeMode={resizeMode}
						reloadNonce={videoCtx.reloadNonce}
						onReady={handleReady}
						onBuffering={handleBuffering}
						onError={handleError}
					/>
				</Animated.View>
			) : null}

			{/* B 站弹幕覆盖层 */}
			<VideoDanmakuOverlay
				items={videoCtx.danmakuItems}
				width={width}
				height={height}
				active={active && enableDanmaku && isFrameReady && !error}
				paused={paused}
				compact={compact}
			/>

			{/* 首帧就绪前展示当前封面作为过渡遮罩，避免黑屏闪烁 */}
			<Animated.View
				pointerEvents='none'
				style={[StyleSheet.absoluteFill, posterAnimStyle]}
			>
				{videoCtx.coverRef || videoCtx.coverUri ? (
					<Image
						source={
							videoCtx.coverRef ??
							(videoCtx.coverUri ? { uri: videoCtx.coverUri } : undefined)
						}
						style={StyleSheet.absoluteFill}
						contentFit='cover'
						cachePolicy='memory-disk'
						transition={0}
					/>
				) : (
					<View style={styles.emptyPoster} />
				)}
				<View style={styles.posterScrim} />
			</Animated.View>

			{/* 轻点显隐控制层，双击退出视频模式，长按切换原生/分栏布局 */}
			<Pressable
				style={StyleSheet.absoluteFill}
				onPressIn={() => {
					longPressHandledRef.current = false
				}}
				onPress={handleSurfacePress}
				onLongPress={onLongPress ? handleSurfaceLongPress : undefined}
				delayLongPress={420}
				accessibilityRole='button'
				accessibilityLabel='同步视频画面，轻点显示控制，双击返回封面，长按切换播放器布局'
			/>

			{/* 加载/缓冲提示胶囊 */}
			{showLoadingPill && !error && (
				<View
					pointerEvents='none'
					style={styles.centerOverlay}
				>
					<View style={styles.statusPill}>
						<ActivityIndicator
							size='small'
							color={accentColor}
						/>
						<Text style={styles.statusText}>
							{!isFrameReady ? '正在同步视频…' : '缓冲中…'}
						</Text>
					</View>
				</View>
			)}

			{/* 错误状态与操作 */}
			{error && (
				<View
					pointerEvents='box-none'
					style={styles.errorOverlay}
				>
					<Text
						style={styles.errorText}
						numberOfLines={2}
					>
						{error}
					</Text>
					<View style={styles.errorActions}>
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(
									Haptics.AndroidHaptics.Context_Click,
								)
								videoCtx.retry()
							}}
							style={({ pressed }) => [
								styles.actionPill,
								{ opacity: pressed ? 0.72 : 1 },
							]}
						>
							<Text style={styles.actionPillText}>重试</Text>
						</Pressable>
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(
									Haptics.AndroidHaptics.Context_Click,
								)
								onRequestClose()
							}}
							style={({ pressed }) => [
								styles.actionPillSecondary,
								{ opacity: pressed ? 0.72 : 1 },
							]}
						>
							<Text style={styles.actionPillText}>返回封面</Text>
						</Pressable>
					</View>
				</View>
			)}

			{/* 自动隐藏的顶部玻璃控制条 */}
			<Animated.View
				pointerEvents={hudVisible ? 'box-none' : 'none'}
				style={[
					styles.hudTopBar,
					compact && styles.hudTopBarCompact,
					hudAnimStyle,
				]}
			>
				<View
					pointerEvents='box-none'
					style={styles.qualityAnchor}
				>
					{showQualitySwitcher && (
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
								setQualityMenuOpen((open) => !open)
							}}
							style={({ pressed }) => [
								styles.qualityPill,
								compact && styles.qualityPillCompact,
								{ opacity: pressed ? 0.72 : 1 },
							]}
							accessibilityRole='button'
							accessibilityLabel='切换视频清晰度'
						>
							<Text
								style={[
									styles.qualityText,
									compact && styles.qualityTextCompact,
									{ color: accentColor },
								]}
							>
								{videoCtx.activeQuality?.label ?? '清晰度'}
							</Text>
							<Icon
								source={qualityMenuOpen ? 'chevron-up' : 'chevron-down'}
								size={compact ? 12 : 14}
								color={accentColor}
							/>
						</Pressable>
					)}
					{qualityMenuOpen && (
						<Animated.View
							entering={FadeIn.duration(140)}
							exiting={FadeOut.duration(120)}
							style={styles.qualityDropdown}
						>
							<ScrollView
								nestedScrollEnabled
								showsVerticalScrollIndicator={false}
								style={{ maxHeight: qualityDropdownMaxH }}
								contentContainerStyle={styles.qualityDropdownContent}
							>
								{videoCtx.availableQualities.map((q) => {
									const isSelected = videoCtx.activeQuality?.qn === q.qn
									return (
										<Pressable
											key={q.qn}
											onPress={() => {
												void Haptics.performHaptics(
													Haptics.AndroidHaptics.Clock_Tick,
												)
												videoCtx.selectQuality(q.qn)
												setQualityMenuOpen(false)
											}}
											style={({ pressed }) => [
												styles.qualityOptionPill,
												compact && styles.qualityOptionPillCompact,
												isSelected && {
													backgroundColor: activeBtnBg,
													borderColor: isChristmasTheme
														? 'rgba(255, 214, 140, 0.45)'
														: 'rgba(255, 255, 255, 0.42)',
												},
												{ opacity: pressed ? 0.72 : 1 },
											]}
										>
											<Text
												style={[
													styles.qualityText,
													compact && styles.qualityTextCompact,
													isSelected && { color: accentColor },
												]}
											>
												{q.label}
											</Text>
										</Pressable>
									)
								})}
							</ScrollView>
						</Animated.View>
					)}
				</View>

				<View style={styles.hudRightButtons}>
					<Pressable
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
							toggleDanmaku()
						}}
						hitSlop={6}
						style={({ pressed }) => [
							styles.hudIconBtn,
							{
								width: btnSize,
								height: btnSize,
								borderRadius: btnSize / 2,
								backgroundColor: enableDanmaku
									? activeBtnBg
									: 'rgba(12, 12, 16, 0.58)',
								opacity: pressed ? 0.68 : 1,
							},
						]}
						accessibilityRole='button'
						accessibilityLabel={enableDanmaku ? '关闭弹幕' : '开启弹幕'}
					>
						<Icon
							source={
								enableDanmaku ? 'comment-text-outline' : 'comment-off-outline'
							}
							size={iconSize}
							color={enableDanmaku ? accentColor : 'rgba(255, 255, 255, 0.7)'}
						/>
					</Pressable>
					<Pressable
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
							toggleResizeMode()
						}}
						hitSlop={6}
						style={({ pressed }) => [
							styles.hudIconBtn,
							{
								width: btnSize,
								height: btnSize,
								borderRadius: btnSize / 2,
								backgroundColor:
									resizeMode === 'cover'
										? activeBtnBg
										: 'rgba(12, 12, 16, 0.58)',
								opacity: pressed ? 0.68 : 1,
							},
						]}
						accessibilityRole='button'
						accessibilityLabel={
							resizeMode === 'cover' ? '切换为完整显示' : '切换为铺满画面'
						}
					>
						<Icon
							source={
								resizeMode === 'cover'
									? 'fit-to-screen-outline'
									: 'aspect-ratio'
							}
							size={iconSize}
							color={resizeMode === 'cover' ? accentColor : '#FFFFFF'}
						/>
					</Pressable>
					<Pressable
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
							onRequestFullscreen()
						}}
						hitSlop={6}
						style={({ pressed }) => [
							styles.hudIconBtn,
							{
								width: btnSize,
								height: btnSize,
								borderRadius: btnSize / 2,
								opacity: pressed ? 0.68 : 1,
							},
						]}
						accessibilityRole='button'
						accessibilityLabel='全屏观看'
					>
						<Icon
							source='arrow-expand'
							size={iconSize}
							color='#FFFFFF'
						/>
					</Pressable>
					<Pressable
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
							onRequestClose()
						}}
						hitSlop={6}
						style={({ pressed }) => [
							styles.hudIconBtn,
							{
								width: btnSize,
								height: btnSize,
								borderRadius: btnSize / 2,
								opacity: pressed ? 0.68 : 1,
							},
						]}
						accessibilityRole='button'
						accessibilityLabel='退出视频模式'
					>
						<Icon
							source='close'
							size={iconSize}
							color='#FFFFFF'
						/>
					</Pressable>
				</View>
			</Animated.View>
		</Animated.View>
	)
})

const styles = StyleSheet.create({
	card: {
		backgroundColor: '#09090C',
		overflow: 'hidden',
		borderWidth: StyleSheet.hairlineWidth,
		position: 'relative',
	},
	emptyPoster: {
		flex: 1,
		backgroundColor: '#121216',
	},
	posterScrim: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'rgba(0, 0, 0, 0.24)',
	},
	centerOverlay: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
	},
	statusPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 999,
		backgroundColor: 'rgba(12, 12, 16, 0.68)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.16)',
	},
	statusText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
	},
	errorOverlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'rgba(9, 9, 12, 0.78)',
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 16,
		gap: 12,
	},
	errorText: {
		color: 'rgba(255, 255, 255, 0.92)',
		fontSize: 13,
		textAlign: 'center',
		lineHeight: 18,
	},
	errorActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	actionPill: {
		paddingHorizontal: 14,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.22)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.28)',
	},
	actionPillSecondary: {
		paddingHorizontal: 14,
		paddingVertical: 6,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.10)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.18)',
	},
	actionPillText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
	},
	hudTopBar: {
		position: 'absolute',
		top: 10,
		left: 10,
		right: 10,
		flexDirection: 'row',
		alignItems: 'flex-start',
		justifyContent: 'space-between',
		gap: 8,
		zIndex: 10,
	},
	hudTopBarCompact: {
		top: 8,
		left: 8,
		right: 8,
	},
	qualityAnchor: {
		alignItems: 'flex-start',
		position: 'relative',
	},
	qualityPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 2,
		paddingLeft: 10,
		paddingRight: 7,
		paddingVertical: 5,
		borderRadius: 999,
		backgroundColor: 'rgba(12, 12, 16, 0.58)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.18)',
	},
	qualityPillCompact: {
		paddingLeft: 8,
		paddingRight: 5,
		paddingVertical: 4,
	},
	qualityDropdown: {
		marginTop: 6,
		borderRadius: 12,
		backgroundColor: 'rgba(12, 12, 16, 0.78)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.16)',
		overflow: 'hidden',
	},
	qualityDropdownContent: {
		padding: 4,
		gap: 4,
	},
	qualityOptionPill: {
		paddingHorizontal: 10,
		paddingVertical: 5,
		borderRadius: 8,
		backgroundColor: 'transparent',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'transparent',
		alignItems: 'center',
	},
	qualityOptionPillCompact: {
		paddingHorizontal: 8,
		paddingVertical: 4,
	},
	qualityText: {
		color: '#FFFFFF',
		fontSize: 11,
		fontWeight: '600',
		includeFontPadding: false,
	},
	qualityTextCompact: {
		fontSize: 10,
	},
	hudRightButtons: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	hudIconBtn: {
		backgroundColor: 'rgba(12, 12, 16, 0.58)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.18)',
		alignItems: 'center',
		justifyContent: 'center',
	},
})
