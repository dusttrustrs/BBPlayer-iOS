import { NativeSyncedVideoView, useIsPlaying } from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { Icon, Text } from 'react-native-paper'
import Animated, {
	FadeIn,
	FadeOut,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { EASING_EMPHASIZED_DECEL } from '@/constants/motion'
import { MainPlaybackControls } from '@/features/player/components/controls/PlayerControlContent'
import { PlayerSlider } from '@/features/player/components/main/PlayerSlider'
import {
	PLAYER_CHRISTMAS_GOLD,
	usePlayerChristmasThemeEnabled,
} from '@/features/player/components/visuals/playerChristmasTheme'
import { usePlayerVideoContext } from '@/features/player/components/visuals/PlayerVideoContext'
import { VideoDanmakuOverlay } from '@/features/player/components/visuals/VideoDanmakuOverlay'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import * as Haptics from '@/utils/haptics'

const FULLSCREEN_HUD_AUTO_HIDE_MS = 3500

export const PlayerFullscreenVideoModal = memo(
	function PlayerFullscreenVideoModal({ active }: { active: boolean }) {
		const insets = useSafeAreaInsets()
		const { width: screenWidth, height: screenHeight } = useWindowDimensions()
		const currentTrack = useCurrentTrack()
		const videoCtx = usePlayerVideoContext()
		const resizeMode = usePlayerVideoStore((state) => state.resizeMode)
		const toggleResizeMode = usePlayerVideoStore(
			(state) => state.toggleResizeMode,
		)
		const enableDanmaku = usePlayerVideoStore((state) => state.enableDanmaku)
		const toggleDanmaku = usePlayerVideoStore((state) => state.toggleDanmaku)
		const setFullscreen = usePlayerVideoStore((state) => state.setFullscreen)
		const closeVideo = usePlayerVideoStore((state) => state.closeVideo)
		const isPlaying = useIsPlaying()
		const isPodcast = useValue(playbackContextStore$.context.mode) === 'podcast'
		const isChristmasTheme = usePlayerChristmasThemeEnabled()

		const [hudVisible, setHudVisible] = useState(true)
		const [qualityMenuOpen, setQualityMenuOpen] = useState(false)
		const [qualityAnchor, setQualityAnchor] = useState<{
			top: number
			right: number
		} | null>(null)
		const qualityPillRef = useRef<View>(null)
		const [isDraggingSlider, setIsDraggingSlider] = useState(false)
		const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
		const hudOpacity = useSharedValue(1)

		useEffect(() => {
			hudOpacity.set(
				withTiming(hudVisible ? 1 : 0, {
					duration: 200,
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
			if (
				!isPlaying ||
				qualityMenuOpen ||
				isDraggingSlider ||
				Boolean(videoCtx?.error)
			) {
				return
			}
			hudTimerRef.current = setTimeout(() => {
				setHudVisible(false)
				setQualityMenuOpen(false)
			}, FULLSCREEN_HUD_AUTO_HIDE_MS)
		}, [
			clearHudTimer,
			isPlaying,
			qualityMenuOpen,
			isDraggingSlider,
			videoCtx?.error,
		])

		useEffect(() => {
			if (hudVisible) {
				scheduleHudAutoHide()
			} else {
				clearHudTimer()
			}
			return clearHudTimer
		}, [hudVisible, scheduleHudAutoHide, clearHudTimer])

		useEffect(() => clearHudTimer, [clearHudTimer])

		const handleToggleQualityMenu = useCallback(() => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			setQualityMenuOpen((prev) => {
				if (prev) return false
				qualityPillRef.current?.measureInWindow((x, y, w, h) => {
					if (w > 0 && h > 0) {
						setQualityAnchor({
							top: y + h + 6,
							right: Math.max(8, screenWidth - (x + w)),
						})
					}
				})
				return true
			})
		}, [screenWidth])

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

		const hudAnimStyle = useAnimatedStyle(() => ({
			opacity: hudOpacity.value,
		}))

		if (!videoCtx) return null

		const accentColor = isChristmasTheme
			? PLAYER_CHRISTMAS_GOLD.champagneBright
			: '#FFFFFF'
		const isWaiting =
			active &&
			!videoCtx.error &&
			(!videoCtx.isFrameReady || videoCtx.isBuffering || videoCtx.loading)

		return (
			<Animated.View
				entering={FadeIn.duration(200).easing(EASING_EMPHASIZED_DECEL)}
				exiting={FadeOut.duration(180)}
				style={styles.overlay}
				testID='player-fullscreen-video'
			>
				{videoCtx.sourceUrl ? (
					<NativeSyncedVideoView
						style={StyleSheet.absoluteFill}
						sourceUrl={videoCtx.sourceUrl}
						backupUrls={videoCtx.backupUrls}
						indexRangeEnd={videoCtx.indexRangeEnd}
						headers={videoCtx.headers}
						active={active}
						paused={!active}
						resizeMode={resizeMode}
						reloadNonce={videoCtx.reloadNonce}
						onReady={handleReady}
						onBuffering={handleBuffering}
						onError={handleError}
					/>
				) : null}

				{videoCtx.sourceUrl && (
					<VideoDanmakuOverlay
						items={videoCtx.danmakuItems}
						width={screenWidth}
						height={screenHeight}
						active={
							active &&
							enableDanmaku &&
							videoCtx.isFrameReady &&
							!videoCtx.error
						}
						paused={!active}
						compact={false}
					/>
				)}

				<Pressable
					style={StyleSheet.absoluteFill}
					onPress={() => {
						setHudVisible((prev) => {
							if (prev) setQualityMenuOpen(false)
							return !prev
						})
					}}
				/>

				{isWaiting && (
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
								{!videoCtx.isFrameReady ? '正在同步视频…' : '缓冲中…'}
							</Text>
						</View>
					</View>
				)}

				{videoCtx.error && (
					<View
						pointerEvents='box-none'
						style={styles.errorOverlay}
					>
						<Text style={styles.errorText}>{videoCtx.error}</Text>
						<View style={styles.errorActions}>
							<Pressable
								onPress={() => videoCtx.retry()}
								style={styles.actionPill}
							>
								<Text style={styles.actionPillText}>重试</Text>
							</Pressable>
							<Pressable
								onPress={() => closeVideo()}
								style={styles.actionPillSecondary}
							>
								<Text style={styles.actionPillText}>退出视频</Text>
							</Pressable>
						</View>
					</View>
				)}

				{/* 顶部栏 */}
				<Animated.View
					pointerEvents={hudVisible ? 'box-none' : 'none'}
					style={[
						styles.topBar,
						{
							paddingTop: Math.max(insets.top, 12),
							paddingLeft: Math.max(insets.left, 16),
							paddingRight: Math.max(insets.right, 16),
						},
						hudAnimStyle,
					]}
				>
					<Pressable
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
							setFullscreen(false)
						}}
						style={({ pressed }) => [
							styles.circleBtn,
							{ opacity: pressed ? 0.68 : 1 },
						]}
						accessibilityRole='button'
						accessibilityLabel='退出全屏'
					>
						<Icon
							source='chevron-down'
							size={24}
							color='#FFFFFF'
						/>
					</Pressable>

					<View style={styles.titleCol}>
						<Text
							style={styles.titleText}
							numberOfLines={1}
						>
							{currentTrack?.title ?? ''}
						</Text>
						{currentTrack?.artist?.name ? (
							<Text
								style={styles.artistText}
								numberOfLines={1}
							>
								{currentTrack.artist.name}
							</Text>
						) : null}
					</View>

					<View style={styles.topActions}>
						{videoCtx.availableQualities.length > 0 && (
							<View
								ref={qualityPillRef}
								collapsable={false}
							>
								<Pressable
									onPress={handleToggleQualityMenu}
									style={({ pressed }) => [
										styles.qualityPill,
										{ opacity: pressed ? 0.72 : 1 },
									]}
								>
									<Text style={[styles.qualityText, { color: accentColor }]}>
										{videoCtx.activeQuality?.label ?? '清晰度'}
									</Text>
								</Pressable>
							</View>
						)}
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
								toggleDanmaku()
							}}
							style={({ pressed }) => [
								styles.circleBtn,
								enableDanmaku && {
									backgroundColor: isChristmasTheme
										? 'rgba(232, 197, 123, 0.28)'
										: 'rgba(255, 255, 255, 0.26)',
								},
								{ opacity: pressed ? 0.68 : 1 },
							]}
							accessibilityRole='button'
							accessibilityLabel={enableDanmaku ? '关闭弹幕' : '开启弹幕'}
						>
							<Icon
								source={
									enableDanmaku ? 'comment-text-outline' : 'comment-off-outline'
								}
								size={19}
								color={
									enableDanmaku ? accentColor : 'rgba(255, 255, 255, 0.66)'
								}
							/>
						</Pressable>
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
								toggleResizeMode()
							}}
							style={({ pressed }) => [
								styles.circleBtn,
								resizeMode === 'cover' && {
									backgroundColor: isChristmasTheme
										? 'rgba(232, 197, 123, 0.28)'
										: 'rgba(255, 255, 255, 0.26)',
								},
								{ opacity: pressed ? 0.68 : 1 },
							]}
							accessibilityRole='button'
							accessibilityLabel='切换画面比例'
						>
							<Icon
								source={
									resizeMode === 'cover'
										? 'fit-to-screen-outline'
										: 'aspect-ratio'
								}
								size={20}
								color={resizeMode === 'cover' ? accentColor : '#FFFFFF'}
							/>
						</Pressable>
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(
									Haptics.AndroidHaptics.Context_Click,
								)
								closeVideo()
							}}
							style={({ pressed }) => [
								styles.circleBtn,
								{ opacity: pressed ? 0.68 : 1 },
							]}
							accessibilityRole='button'
							accessibilityLabel='退出视频模式'
						>
							<Icon
								source='close'
								size={20}
								color='#FFFFFF'
							/>
						</Pressable>
					</View>
				</Animated.View>

				{hudVisible && qualityMenuOpen && (
					<Animated.View
						entering={FadeIn.duration(140)}
						exiting={FadeOut.duration(120)}
						style={[
							styles.qualityMenu,
							{
								top: qualityAnchor?.top ?? Math.max(insets.top, 12) + 52,
								right: qualityAnchor?.right ?? Math.max(insets.right, 16),
							},
						]}
					>
						<ScrollView
							style={styles.qualityMenuScroll}
							contentContainerStyle={styles.qualityMenuContent}
							showsVerticalScrollIndicator={false}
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
											styles.qualityMenuItem,
											isSelected && {
												backgroundColor: isChristmasTheme
													? 'rgba(232, 197, 123, 0.28)'
													: 'rgba(255, 255, 255, 0.22)',
											},
											{ opacity: pressed ? 0.72 : 1 },
										]}
									>
										<Text
											style={[
												styles.qualityMenuText,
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

				{/* 底部控制条 */}
				<Animated.View
					pointerEvents={hudVisible ? 'box-none' : 'none'}
					style={[
						styles.bottomBar,
						{
							paddingBottom: Math.max(insets.bottom, 16),
							paddingLeft: Math.max(insets.left, 20),
							paddingRight: Math.max(insets.right, 20),
						},
						hudAnimStyle,
					]}
				>
					<View style={styles.sliderWrap}>
						<PlayerSlider
							fullWidth
							onDragStateChange={setIsDraggingSlider}
						/>
					</View>
					<View style={styles.controlsWrap}>
						<MainPlaybackControls
							size='compact'
							podcast={isPodcast}
						/>
					</View>
				</Animated.View>
			</Animated.View>
		)
	},
)

const styles = StyleSheet.create({
	overlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: '#000000',
		zIndex: 120,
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
		paddingHorizontal: 16,
		paddingVertical: 9,
		borderRadius: 999,
		backgroundColor: 'rgba(12, 12, 16, 0.72)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.16)',
	},
	statusText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
	},
	errorOverlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'rgba(0, 0, 0, 0.78)',
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 24,
		gap: 14,
	},
	errorText: {
		color: '#FFFFFF',
		fontSize: 14,
		textAlign: 'center',
	},
	errorActions: {
		flexDirection: 'row',
		gap: 12,
	},
	actionPill: {
		paddingHorizontal: 18,
		paddingVertical: 8,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.24)',
	},
	actionPillSecondary: {
		paddingHorizontal: 18,
		paddingVertical: 8,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.12)',
	},
	actionPillText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
	},
	topBar: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		paddingBottom: 16,
		backgroundColor: 'rgba(0, 0, 0, 0.48)',
		zIndex: 20,
		overflow: 'visible',
	},
	titleCol: {
		flex: 1,
		gap: 2,
	},
	titleText: {
		color: '#FFFFFF',
		fontSize: 15,
		fontWeight: '700',
	},
	artistText: {
		color: 'rgba(255, 255, 255, 0.74)',
		fontSize: 12,
	},
	topActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	circleBtn: {
		width: 38,
		height: 38,
		borderRadius: 19,
		backgroundColor: 'rgba(255, 255, 255, 0.14)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	qualityPill: {
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 999,
		backgroundColor: 'rgba(255, 255, 255, 0.14)',
	},
	qualityText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
	},
	qualityMenu: {
		position: 'absolute',
		padding: 6,
		borderRadius: 14,
		backgroundColor: 'rgba(18, 18, 22, 0.92)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.18)',
		minWidth: 108,
		maxHeight: 240,
		zIndex: 130,
	},
	qualityMenuScroll: {
		maxHeight: 228,
	},
	qualityMenuContent: {
		flexDirection: 'column',
		gap: 4,
	},
	qualityMenuItem: {
		paddingHorizontal: 12,
		paddingVertical: 7,
		borderRadius: 10,
		backgroundColor: 'rgba(255, 255, 255, 0.08)',
		alignItems: 'center',
	},
	qualityMenuText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
	},
	bottomBar: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		paddingTop: 14,
		backgroundColor: 'rgba(0, 0, 0, 0.52)',
		gap: 8,
	},
	sliderWrap: {
		width: '100%',
	},
	controlsWrap: {
		alignItems: 'center',
	},
})
