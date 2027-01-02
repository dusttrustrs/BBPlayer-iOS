import { NativeSyncedVideoView, Orpheus, useIsPlaying } from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { GestureDetector } from 'react-native-gesture-handler'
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
	getPlayerFestivalPalette,
	usePlayerFestivalTheme,
} from '@/features/player/components/visuals/playerChristmasTheme'
import { usePlayerVideoContext } from '@/features/player/components/visuals/PlayerVideoContext'
import {
	useVideoBrightnessVolumeControl,
	VideoBrightnessVolumeOverlay,
} from '@/features/player/components/visuals/VideoBrightnessVolumeOverlay'
import { VideoDanmakuOverlay } from '@/features/player/components/visuals/VideoDanmakuOverlay'
import {
	useVideoSeekFeedback,
	VideoSeekFeedbackOverlay,
} from '@/features/player/components/visuals/VideoSeekFeedbackOverlay'
import { useVideoSurfaceGestures } from '@/features/player/hooks/useVideoSurfaceGestures'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useCurrentTrackId from '@/hooks/player/useCurrentTrackId'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

const FULLSCREEN_HUD_AUTO_HIDE_MS = 3500
const LOADING_PILL_DELAY_MS = 220

export const PlayerFullscreenVideoModal = memo(
	function PlayerFullscreenVideoModal({
		active,
		onCloseVideo,
	}: {
		active: boolean
		onCloseVideo?: () => void
	}) {
		const insets = useSafeAreaInsets()
		const { width: screenWidth, height: screenHeight } = useWindowDimensions()
		const currentTrack = useCurrentTrack()
		const currentTrackId = useCurrentTrackId()
		const videoCtx = usePlayerVideoContext()
		const resizeMode = usePlayerVideoStore((state) => state.resizeMode)
		const toggleResizeMode = usePlayerVideoStore(
			(state) => state.toggleResizeMode,
		)
		const enableDanmaku = usePlayerVideoStore((state) => state.enableDanmaku)
		const toggleDanmaku = usePlayerVideoStore((state) => state.toggleDanmaku)
		const isRotationLocked = usePlayerVideoStore(
			(state) => state.isRotationLocked,
		)
		const toggleRotationLock = usePlayerVideoStore(
			(state) => state.toggleRotationLock,
		)
		const rotateScreenOrientation = usePlayerVideoStore(
			(state) => state.rotateScreenOrientation,
		)
		const setFullscreen = usePlayerVideoStore((state) => state.setFullscreen)
		const closeVideo = usePlayerVideoStore((state) => state.closeVideo)
		const handleCloseVideo = useCallback(() => {
			if (onCloseVideo) onCloseVideo()
			else closeVideo()
		}, [onCloseVideo, closeVideo])
		const isPlaying = useIsPlaying()
		const isPodcast = useValue(playbackContextStore$.context.mode) === 'podcast'
		const playerFestivalTheme = usePlayerFestivalTheme()

		const [hudVisible, setHudVisible] = useState(true)
		const [qualityMenuOpen, setQualityMenuOpen] = useState(false)
		const [showLoadingPill, setShowLoadingPill] = useState(false)
		const [centerFlashIcon, setCenterFlashIcon] = useState<
			'play' | 'pause' | null
		>(null)
		const [qualityAnchor, setQualityAnchor] = useState<{
			top: number
			right: number
		} | null>(null)
		const [surfaceSize, setSurfaceSize] = useState<{
			width: number
			height: number
		} | null>(null)
		const qualityPillRef = useRef<View>(null)
		const [isDraggingSlider, setIsDraggingSlider] = useState(false)
		const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
		const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
		const hudOpacity = useSharedValue(1)

		const { feedback: seekFeedback, triggerSeek } =
			useVideoSeekFeedback(currentTrackId)
		const brightnessVolume = useVideoBrightnessVolumeControl()

		const triggerCenterFlash = useCallback((icon: 'play' | 'pause') => {
			if (flashTimerRef.current) {
				clearTimeout(flashTimerRef.current)
			}
			setCenterFlashIcon(icon)
			flashTimerRef.current = setTimeout(() => {
				flashTimerRef.current = null
				setCenterFlashIcon(null)
			}, 480)
		}, [])

		useEffect(() => {
			return () => {
				if (flashTimerRef.current) {
					clearTimeout(flashTimerRef.current)
					flashTimerRef.current = null
				}
			}
		}, [])

		const handleSingleTap = useCallback(() => {
			setHudVisible((prev) => {
				if (prev) setQualityMenuOpen(false)
				return !prev
			})
		}, [])

		const handleDoubleTapLeft = useCallback(() => {
			triggerSeek('backward')
		}, [triggerSeek])

		const handleDoubleTapRight = useCallback(() => {
			triggerSeek('forward')
		}, [triggerSeek])

		const handleDoubleTapCenter = useCallback(() => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			if (isPlaying) {
				triggerCenterFlash('pause')
				void Orpheus.pause().catch(() => void 0)
			} else {
				triggerCenterFlash('play')
				void Orpheus.play().catch(() => void 0)
			}
		}, [isPlaying, triggerCenterFlash])

		const handleRotateScreenOrientation = useCallback(() => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			void rotateScreenOrientation().then((next) => {
				if (next) {
					toast.info(next === 'landscape' ? '已切换为横屏' : '已切换为竖屏', {
						id: 'video-orientation-rotate',
					})
				}
			})
		}, [rotateScreenOrientation])

		const handleToggleRotationLock = useCallback(() => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			void toggleRotationLock().then((locked) => {
				toast.info(locked ? '已锁定当前屏幕方向' : '已解锁屏幕旋转', {
					id: 'video-rotation-lock',
				})
			})
		}, [toggleRotationLock])

		const isIPhone = Math.min(screenWidth, screenHeight) < 600
		const effectiveWidth = surfaceSize?.width ?? screenWidth
		const effectiveHeight = surfaceSize?.height ?? screenHeight

		const surface = useVideoSurfaceGestures({
			width: effectiveWidth,
			height: effectiveHeight,
			resetKey: `${videoCtx?.trackKey ?? ''}|${resizeMode}|${Math.round(effectiveWidth)}x${Math.round(effectiveHeight)}`,
			onSingleTap: handleSingleTap,
			onDoubleTapLeft: handleDoubleTapLeft,
			onDoubleTapCenter: handleDoubleTapCenter,
			onDoubleTapRight: handleDoubleTapRight,
			enableVerticalControls: true,
			onVerticalControlStart: brightnessVolume.onStart,
			onVerticalControlUpdate: brightnessVolume.onUpdate,
			onVerticalControlEnd: brightnessVolume.onEnd,
		})

		const isWaiting = Boolean(
			active &&
			videoCtx &&
			!videoCtx.error &&
			(!videoCtx.isFrameReady || videoCtx.isBuffering || videoCtx.loading),
		)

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

		const videoZoomStyle = useAnimatedStyle(() => ({
			transform: [
				{ translateX: surface.translateX.value },
				{ translateY: surface.translateY.value },
				{ scale: surface.scale.value },
			],
		}))

		const hudAnimStyle = useAnimatedStyle(() => ({
			opacity: hudOpacity.value,
		}))

		if (!videoCtx) return null

		const festivalPalette = getPlayerFestivalPalette(playerFestivalTheme)
		const accentColor = festivalPalette?.accentColor ?? '#FFFFFF'
		const activeBtnBg =
			playerFestivalTheme === 'newyear'
				? 'rgba(218, 68, 80, 0.32)'
				: playerFestivalTheme === 'christmas'
					? 'rgba(232, 197, 123, 0.28)'
					: 'rgba(255, 255, 255, 0.26)'

		return (
			<Animated.View
				entering={FadeIn.duration(200).easing(EASING_EMPHASIZED_DECEL)}
				exiting={FadeOut.duration(180)}
				style={styles.overlay}
				testID='player-fullscreen-video'
			>
				{videoCtx.sourceUrl ? (
					<Animated.View style={[StyleSheet.absoluteFill, videoZoomStyle]}>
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
					</Animated.View>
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

				<GestureDetector gesture={surface.gesture}>
					<View
						style={StyleSheet.absoluteFill}
						collapsable={false}
						onLayout={(e) => {
							const w = Math.round(e.nativeEvent.layout.width)
							const h = Math.round(e.nativeEvent.layout.height)
							if (w > 0 && h > 0) {
								setSurfaceSize((prev) =>
									prev && prev.width === w && prev.height === h
										? prev
										: { width: w, height: h },
								)
							}
						}}
						accessibilityLabel='全屏视频画面，轻点显示控制，左侧上下滑调亮度，右侧上下滑调音量，双击左右快退或快进15秒，双击中间播放或暂停，双指缩放画面'
					/>
				</GestureDetector>

				<VideoSeekFeedbackOverlay
					feedback={seekFeedback}
					onTapIncrement={triggerSeek}
					accentColor={accentColor}
					centerFlashIcon={centerFlashIcon}
				/>

				<VideoBrightnessVolumeOverlay
					state={brightnessVolume.hudState}
					accentColor={accentColor}
				/>

				{showLoadingPill && surface.pinchPercent === null && (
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

				{surface.pinchPercent !== null && !videoCtx.error && (
					<View
						pointerEvents='none'
						style={styles.centerOverlay}
					>
						<View style={styles.statusPill}>
							<Text style={[styles.statusText, { color: accentColor }]}>
								{surface.pinchPercent}%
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
								onPress={() => handleCloseVideo()}
								style={styles.actionPillSecondary}
							>
								<Text style={styles.actionPillText}>退出视频</Text>
							</Pressable>
						</View>
					</View>
				)}

				{/* 左侧悬浮旋转屏幕按钮（图标保持不变） */}
				<Animated.View
					pointerEvents={hudVisible ? 'box-none' : 'none'}
					style={[
						styles.sideLockWrap,
						{ left: Math.max(insets.left, 16) },
						hudAnimStyle,
					]}
				>
					<Pressable
						onPress={handleRotateScreenOrientation}
						style={({ pressed }) => [
							styles.sideLockBtn,
							{ opacity: pressed ? 0.68 : 1 },
						]}
						accessibilityRole='button'
						accessibilityLabel='旋转屏幕方向'
						testID='fullscreen-video-rotate-orientation'
					>
						<Icon
							source='screen-rotation'
							size={20}
							color='#FFFFFF'
						/>
					</Pressable>
				</Animated.View>

				{/* 右侧悬浮锁定屏幕方向按钮 */}
				<Animated.View
					pointerEvents={hudVisible ? 'box-none' : 'none'}
					style={[
						styles.sideLockWrap,
						{ right: Math.max(insets.right, 16) },
						hudAnimStyle,
					]}
				>
					<Pressable
						onPress={handleToggleRotationLock}
						style={({ pressed }) => [
							styles.sideLockBtn,
							isRotationLocked && {
								backgroundColor: activeBtnBg,
								borderColor:
									playerFestivalTheme === 'newyear'
										? 'rgba(248, 212, 130, 0.48)'
										: playerFestivalTheme === 'christmas'
											? 'rgba(255, 214, 140, 0.45)'
											: 'rgba(255, 255, 255, 0.36)',
							},
							{ opacity: pressed ? 0.68 : 1 },
						]}
						accessibilityRole='button'
						accessibilityLabel={
							isRotationLocked ? '解锁屏幕旋转' : '锁定屏幕方向'
						}
						testID='fullscreen-video-rotation-lock'
					>
						<Icon
							source={isRotationLocked ? 'lock' : 'lock-open-variant-outline'}
							size={20}
							color={isRotationLocked ? accentColor : '#FFFFFF'}
						/>
					</Pressable>
				</Animated.View>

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
									backgroundColor: activeBtnBg,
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
									backgroundColor: activeBtnBg,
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
								handleCloseVideo()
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
												backgroundColor: activeBtnBg,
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

				{/* 缩放态底部居中“还原屏幕”按钮（参考 PiliPlus） */}
				{surface.isZoomed && (
					<Animated.View
						pointerEvents={hudVisible ? 'box-none' : 'none'}
						style={[
							styles.restoreWrap,
							{
								bottom: isIPhone
									? Math.max(insets.bottom, 10) + 74
									: Math.max(insets.bottom, 16) + 132,
							},
							hudAnimStyle,
						]}
					>
						<Pressable
							onPress={() => {
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
								surface.resetZoom(true)
							}}
							style={({ pressed }) => [
								styles.restoreBtn,
								{ opacity: pressed ? 0.72 : 1 },
							]}
							accessibilityRole='button'
							accessibilityLabel='还原屏幕'
							testID='fullscreen-video-restore-zoom'
						>
							<Icon
								source='restore'
								size={16}
								color={accentColor}
							/>
							<Text style={[styles.restoreBtnText, { color: accentColor }]}>
								还原屏幕
							</Text>
						</Pressable>
					</Animated.View>
				)}

				{/* 底部控制条 */}
				<Animated.View
					pointerEvents={hudVisible ? 'box-none' : 'none'}
					style={[
						styles.bottomBar,
						isIPhone
							? [
									styles.bottomBarIPhone,
									{
										paddingBottom: Math.max(insets.bottom, 10),
										paddingLeft: Math.max(insets.left, 14),
										paddingRight: Math.max(insets.right, 16),
									},
								]
							: {
									paddingBottom: Math.max(insets.bottom, 16),
									paddingLeft: Math.max(insets.left, 20),
									paddingRight: Math.max(insets.right, 20),
								},
						hudAnimStyle,
					]}
				>
					{isIPhone ? (
						<>
							<View style={styles.controlsWrapIPhone}>
								<MainPlaybackControls
									size='compact'
									podcast={isPodcast}
									skipSize={30}
									playSize={50}
									gap={4}
								/>
							</View>
							<View style={styles.sliderWrapIPhone}>
								<PlayerSlider
									fullWidth
									showChapterTitle={false}
									onDragStateChange={setIsDraggingSlider}
								/>
							</View>
						</>
					) : (
						<>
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
						</>
					)}
				</Animated.View>
			</Animated.View>
		)
	},
)

const styles = StyleSheet.create({
	overlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: '#000000',
		overflow: 'hidden',
		zIndex: 120,
	},
	centerOverlay: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
		zIndex: 8,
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
		zIndex: 12,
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
	sideLockWrap: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		justifyContent: 'center',
		zIndex: 18,
	},
	sideLockBtn: {
		width: 40,
		height: 40,
		borderRadius: 10,
		backgroundColor: 'rgba(0, 0, 0, 0.44)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.2)',
		alignItems: 'center',
		justifyContent: 'center',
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
	restoreWrap: {
		position: 'absolute',
		left: 0,
		right: 0,
		alignItems: 'center',
		zIndex: 22,
	},
	restoreBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 999,
		backgroundColor: 'rgba(18, 18, 22, 0.78)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.24)',
	},
	restoreBtnText: {
		color: '#FFFFFF',
		fontSize: 13,
		fontWeight: '600',
		includeFontPadding: false,
	},
	bottomBar: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		paddingTop: 14,
		backgroundColor: 'rgba(0, 0, 0, 0.52)',
		gap: 8,
		zIndex: 20,
		overflow: 'visible',
	},
	bottomBarIPhone: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingTop: 8,
		gap: 10,
	},
	controlsWrapIPhone: {
		flexShrink: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sliderWrapIPhone: {
		flex: 1,
		minWidth: 0,
		paddingTop: 6,
	},
	sliderWrap: {
		width: '100%',
	},
	controlsWrap: {
		alignItems: 'center',
	},
})
