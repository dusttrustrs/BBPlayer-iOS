import { LinearGradient } from 'expo-linear-gradient'
import { memo, useEffect, useRef, useState } from 'react'
import {
	type GestureResponderHandlers,
	type LayoutChangeEvent,
	PanResponder,
	type StyleProp,
	StyleSheet,
	useColorScheme,
	View,
	type ViewStyle,
} from 'react-native'
import Animated, {
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useFrameCallback,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import Svg, {
	Circle,
	Defs,
	LinearGradient as SvgLinearGradient,
	Path,
	Rect,
	Stop,
} from 'react-native-svg'

import type { ActiveFestivalThemeId } from '@/types/core/appStore'

import ChristmasSantaSleighThumb, {
	SANTA_THUMB_HEIGHT,
	SANTA_THUMB_WIDTH,
} from './ChristmasSantaSleighThumb'
import { getPlayerFestivalPalette } from './playerChristmasTheme'

interface ChristmasWavyProgressBarProps {
	style?: StyleProp<ViewStyle>
	enabled?: boolean
	theme?: ActiveFestivalThemeId
	chapterMarkers?: number[]
	progress: SharedValue<number>
	waveHeight: SharedValue<number>
	waveVelocity: SharedValue<number>
	trackThickness: SharedValue<number>
	onValueChange?: (value: number) => void
	onValueChangeFinished?: (value: number) => void
	onDragStateChange?: (dragging: boolean) => void
}

const WAVE_LENGTH = 30
const WAVE_SVG_WIDTH = 1350
const WAVE_SVG_HEIGHT = 24
const NY_THUMB_SIZE = 30

const NewYearLanternThumb = memo(function NewYearLanternThumb() {
	return (
		<Svg
			width={NY_THUMB_SIZE}
			height={NY_THUMB_SIZE}
			viewBox='0 0 30 30'
			pointerEvents='none'
		>
			<Defs>
				<SvgLinearGradient
					id='nyLanternGrad'
					x1='0%'
					y1='0%'
					x2='100%'
					y2='100%'
				>
					<Stop
						offset='0%'
						stopColor='#FF6670'
					/>
					<Stop
						offset='52%'
						stopColor='#D92F3E'
					/>
					<Stop
						offset='100%'
						stopColor='#A31D2A'
					/>
				</SvgLinearGradient>
			</Defs>
			{/* 顶部挂环与金盖 */}
			<Path
				d='M15 2.4 V5.4'
				stroke='#F4C96B'
				strokeWidth={1.3}
				strokeLinecap='round'
			/>
			<Rect
				x={10.8}
				y={5.1}
				width={8.4}
				height={2.6}
				rx={1.1}
				fill='#F2BE54'
				stroke='#C78A22'
				strokeWidth={0.5}
			/>
			{/* 圆润宫灯灯身 */}
			<Circle
				cx={15}
				cy={14.8}
				r={7.6}
				fill='url(#nyLanternGrad)'
				stroke='#F8D482'
				strokeWidth={0.85}
			/>
			{/* 纵向金骨纹路 */}
			<Path
				d='M15 7.4 V22.2 M15 7.4 C11.4 10.6 11.4 19 15 22.2 M15 7.4 C18.6 10.6 18.6 19 15 22.2'
				stroke='#F8D98A'
				strokeWidth={0.7}
				strokeOpacity={0.75}
				fill='none'
			/>
			{/* 底部金托与流苏 */}
			<Rect
				x={11.4}
				y={21.8}
				width={7.2}
				height={2.2}
				rx={1}
				fill='#F2BE54'
				stroke='#C78A22'
				strokeWidth={0.45}
			/>
			<Path
				d='M15 24 V28.1 M13.7 24.4 L13.1 27.6 M16.3 24.4 L16.9 27.6'
				stroke='#F4C96B'
				strokeWidth={1.05}
				strokeLinecap='round'
			/>
		</Svg>
	)
})

function buildSineWavePath(): string {
	const a = 4.5
	const midY = 12
	let p = `M 0 ${midY}`
	for (let i = 0; i < 45; i++) {
		const x0 = i * WAVE_LENGTH
		p += ` Q ${(x0 + WAVE_LENGTH * 0.25).toFixed(1)} ${(midY - a * 1.3).toFixed(1)}, ${(x0 + WAVE_LENGTH * 0.5).toFixed(1)} ${midY}`
		p += ` Q ${(x0 + WAVE_LENGTH * 0.75).toFixed(1)} ${(midY + a * 1.3).toFixed(1)}, ${(x0 + WAVE_LENGTH).toFixed(1)} ${midY}`
	}
	return p
}

const SINE_WAVE_PATH = buildSineWavePath()

const ChristmasWavyProgressBar = memo(function ChristmasWavyProgressBar({
	style,
	enabled = true,
	theme = 'christmas',
	chapterMarkers,
	progress,
	waveHeight,
	waveVelocity,
	trackThickness,
	onValueChange,
	onValueChangeFinished,
	onDragStateChange,
}: ChristmasWavyProgressBarProps) {
	const isDark = useColorScheme() !== 'light'
	const isNewYear = theme === 'newyear'
	const thumbWidth = isNewYear ? NY_THUMB_SIZE : SANTA_THUMB_WIDTH
	const thumbHeight = isNewYear ? NY_THUMB_SIZE : SANTA_THUMB_HEIGHT
	const palette = getPlayerFestivalPalette(theme)
	const [sliderWidth, setSliderWidth] = useState(0)
	const [panHandlers, setPanHandlers] = useState<GestureResponderHandlers>({})

	const isDraggingShared = useSharedValue(false)
	const isPendingSeekShared = useSharedValue(false)
	const pendingSeekValue = useSharedValue(0)
	const dragDirShared = useSharedValue(0)
	const localProgress = useSharedValue(0)
	const thumbScale = useSharedValue(1)
	const wavePhase = useSharedValue(0)

	const startTouchXRef = useRef(0)
	const lastTouchXRef = useRef(0)
	const sliderWidthRef = useRef(0)
	const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const latestCallbacksRef = useRef({
		enabled,
		onValueChange,
		onValueChangeFinished,
		onDragStateChange,
	})

	useEffect(() => {
		latestCallbacksRef.current = {
			enabled,
			onValueChange,
			onValueChangeFinished,
			onDragStateChange,
		}
	}, [enabled, onDragStateChange, onValueChange, onValueChangeFinished])

	useFrameCallback((frameInfo) => {
		'worklet'
		const h = waveHeight.value
		const v = waveVelocity.value
		if (h > 0.05 && v > 0 && frameInfo.timeSincePreviousFrame) {
			const dt = frameInfo.timeSincePreviousFrame / 1000
			let next = wavePhase.value - dt * v * 2.5
			if (next <= -WAVE_LENGTH) {
				next += WAVE_LENGTH
			}
			wavePhase.set(next)
		}
	})

	useEffect(() => {
		return () => {
			if (releaseTimerRef.current) {
				clearTimeout(releaseTimerRef.current)
				releaseTimerRef.current = null
			}
		}
	}, [])

	const handleLayout = (e: LayoutChangeEvent) => {
		const w = e.nativeEvent.layout.width
		setSliderWidth(w)
		sliderWidthRef.current = w
	}

	useAnimatedReaction(
		() => {
			'worklet'
			return progress.value
		},
		(current) => {
			'worklet'
			if (isDraggingShared.value) return
			if (isPendingSeekShared.value) {
				const diff = Math.abs(current - pendingSeekValue.value)
				if (diff < 0.03) {
					isPendingSeekShared.set(false)
					localProgress.set(current)
				}
				return
			}
			localProgress.set(current)
		},
		[
			isDraggingShared,
			isPendingSeekShared,
			localProgress,
			pendingSeekValue,
			progress,
		],
	)

	useEffect(() => {
		const finalizeDrag = () => {
			dragDirShared.set(0)
			thumbScale.set(withTiming(1, { duration: 150 }))
			latestCallbacksRef.current.onDragStateChange?.(false)
			const finalVal = localProgress.get()
			latestCallbacksRef.current.onValueChangeFinished?.(finalVal)
			isDraggingShared.set(false)
			isPendingSeekShared.set(true)
			pendingSeekValue.set(finalVal)
			if (releaseTimerRef.current) {
				clearTimeout(releaseTimerRef.current)
			}
			releaseTimerRef.current = setTimeout(() => {
				isPendingSeekShared.set(false)
				releaseTimerRef.current = null
			}, 1500)
		}

		const responder = PanResponder.create({
			onStartShouldSetPanResponder: () => latestCallbacksRef.current.enabled,
			onStartShouldSetPanResponderCapture: () =>
				latestCallbacksRef.current.enabled,
			onMoveShouldSetPanResponder: () => latestCallbacksRef.current.enabled,
			onMoveShouldSetPanResponderCapture: () =>
				latestCallbacksRef.current.enabled,
			onPanResponderTerminationRequest: () => false,
			onShouldBlockNativeResponder: () => true,
			onPanResponderGrant: (evt) => {
				if (releaseTimerRef.current) {
					clearTimeout(releaseTimerRef.current)
					releaseTimerRef.current = null
				}
				isDraggingShared.set(true)
				isPendingSeekShared.set(false)
				dragDirShared.set(0)
				thumbScale.set(withTiming(1.16, { duration: 150 }))
				latestCallbacksRef.current.onDragStateChange?.(true)
				const width = sliderWidthRef.current || 1
				const locationX = Math.max(
					0,
					Math.min(width, evt.nativeEvent.locationX),
				)
				startTouchXRef.current = locationX
				lastTouchXRef.current = locationX
				const fraction = locationX / width
				localProgress.set(fraction)
				latestCallbacksRef.current.onValueChange?.(fraction)
			},
			onPanResponderMove: (_, gestureState) => {
				const width = sliderWidthRef.current || 1
				const currentX = Math.max(
					0,
					Math.min(width, startTouchXRef.current + gestureState.dx),
				)
				const delta = currentX - lastTouchXRef.current
				if (delta < -0.5) {
					dragDirShared.set(-1)
					lastTouchXRef.current = currentX
				} else if (delta > 0.5) {
					dragDirShared.set(1)
					lastTouchXRef.current = currentX
				} else if (delta === 0) {
					dragDirShared.set(0)
				}
				const fraction = currentX / width
				localProgress.set(fraction)
				latestCallbacksRef.current.onValueChange?.(fraction)
			},
			onPanResponderRelease: finalizeDrag,
			onPanResponderTerminate: finalizeDrag,
		})

		setPanHandlers(responder.panHandlers)
	}, [
		dragDirShared,
		isDraggingShared,
		isPendingSeekShared,
		localProgress,
		pendingSeekValue,
		thumbScale,
	])

	const inactiveColor =
		palette !== null
			? isDark
				? palette.trackInactiveDark
				: palette.trackInactiveLight
			: 'rgba(255, 246, 228, 0.24)'
	const flatGradientColors = (palette?.flatGradientColors ?? [
		'#C89448',
		'#E9C479',
		'#FFF7E8',
	]) as [string, string, string]

	const trackAnimatedStyle = useAnimatedStyle(() => {
		'worklet'
		const h = Math.max(2, Math.min(trackThickness.value, 6))
		return {
			height: h,
			borderRadius: h / 2,
		}
	}, [trackThickness])

	const activeTrackStyle = useAnimatedStyle(() => {
		'worklet'
		if (sliderWidth <= 0) {
			return {
				width: 0,
				height: '100%',
			}
		}
		const clamped = Math.max(0, Math.min(1, localProgress.value))
		const rawLeft = clamped * sliderWidth
		const minCenter = thumbWidth / 2 - 6
		const maxCenter = Math.max(minCenter, sliderWidth - thumbWidth / 2 + 6)
		const center = Math.max(minCenter, Math.min(maxCenter, rawLeft))
		const activeW = Math.max(0, center - thumbWidth * 0.34)
		return {
			width: activeW,
			height: '100%',
		}
	}, [localProgress, sliderWidth, thumbWidth])

	const inactiveLineAnimatedStyle = useAnimatedStyle(() => {
		'worklet'
		if (sliderWidth <= 0) {
			return {
				left: 0,
				right: 4,
				opacity: 1,
			}
		}
		const clamped = Math.max(0, Math.min(1, localProgress.value))
		const rawLeft = clamped * sliderWidth
		const minCenter = thumbWidth / 2 - 6
		const maxCenter = Math.max(minCenter, sliderWidth - thumbWidth / 2 + 6)
		const center = Math.max(minCenter, Math.min(maxCenter, rawLeft))
		const inactiveLeft = Math.min(sliderWidth, center + thumbWidth * 0.36)
		return {
			left: inactiveLeft,
			right: 4,
			opacity: clamped >= 0.97 ? 0 : 1,
		}
	}, [localProgress, sliderWidth, thumbWidth])

	const flatInactiveSegmentStyle = useAnimatedStyle(() => {
		'worklet'
		if (sliderWidth <= 0) {
			return {
				left: 0,
				right: 0,
				opacity: 1,
			}
		}
		const clamped = Math.max(0, Math.min(1, localProgress.value))
		const rawLeft = clamped * sliderWidth
		const minCenter = thumbWidth / 2 - 6
		const maxCenter = Math.max(minCenter, sliderWidth - thumbWidth / 2 + 6)
		const center = Math.max(minCenter, Math.min(maxCenter, rawLeft))
		const inactiveLeft = Math.min(sliderWidth, center + thumbWidth * 0.36)
		return {
			left: inactiveLeft,
			right: 0,
			opacity: clamped >= 0.97 ? 0 : 1,
		}
	}, [localProgress, sliderWidth, thumbWidth])

	const endDotAnimatedStyle = useAnimatedStyle(() => {
		'worklet'
		const clamped = Math.max(0, Math.min(1, localProgress.value))
		return {
			opacity: clamped >= 0.97 ? 0 : 1,
		}
	}, [localProgress])

	const animatedWaveStyle = useAnimatedStyle(() => {
		'worklet'
		return {
			transform: [{ translateX: wavePhase.value }],
		}
	}, [wavePhase])

	const waveTrackVisibilityStyle = useAnimatedStyle(() => {
		'worklet'
		const h = waveHeight.value
		const scaleY = Math.max(0, Math.min(1.2, h / 6))
		return {
			opacity: h > 0.1 ? 1 : 0,
			transform: [{ scaleY }],
		}
	}, [waveHeight])

	const flatTrackVisibilityStyle = useAnimatedStyle(() => {
		'worklet'
		return {
			opacity: waveHeight.value > 0.1 ? 0 : 1,
		}
	}, [waveHeight])

	const sleighThumbStyle = useAnimatedStyle(() => {
		'worklet'
		const clamped = Math.max(0, Math.min(1, localProgress.value))
		const rawLeft = clamped * sliderWidth
		const minCenter = thumbWidth / 2 - 6
		const maxCenter = Math.max(minCenter, sliderWidth - thumbWidth / 2 + 6)
		const center = Math.max(minCenter, Math.min(maxCenter, rawLeft))
		const tiltDeg = dragDirShared.value * 4
		return {
			transform: [
				{ translateX: center - thumbWidth / 2 },
				{ scale: thumbScale.value },
				{ rotate: `${tiltDeg}deg` },
			],
		}
	}, [dragDirShared, localProgress, sliderWidth, thumbScale, thumbWidth])

	const waveGradientId = isNewYear ? 'nyWaveShimmer' : 'xmasWaveShimmer'

	return (
		<View
			style={[styles.container, style]}
			onLayout={handleLayout}
			hitSlop={{ top: 15, bottom: 15, left: 0, right: 0 }}
			{...panHandlers}
		>
			{/* 波浪轨道（播放中且未拖拽时显示，左右两端干净截断在动图外侧） */}
			<Animated.View
				pointerEvents='none'
				style={[styles.waveTrackContainer, waveTrackVisibilityStyle]}
			>
				<Animated.View
					style={[
						styles.inactiveLine,
						{ backgroundColor: inactiveColor },
						inactiveLineAnimatedStyle,
					]}
				/>
				<Animated.View
					style={[
						styles.endDot,
						{ backgroundColor: inactiveColor },
						endDotAnimatedStyle,
					]}
				/>
				<Animated.View style={[styles.waveActiveClip, activeTrackStyle]}>
					<Animated.View
						style={[
							{ width: WAVE_SVG_WIDTH, height: WAVE_SVG_HEIGHT },
							animatedWaveStyle,
						]}
					>
						<Svg
							width={WAVE_SVG_WIDTH}
							height={WAVE_SVG_HEIGHT}
							viewBox={`0 0 ${WAVE_SVG_WIDTH} ${WAVE_SVG_HEIGHT}`}
						>
							<Defs>
								{isNewYear ? (
									<SvgLinearGradient
										id='nyWaveShimmer'
										x1='0%'
										y1='0%'
										x2='100%'
										y2='0%'
									>
										<Stop
											offset='0%'
											stopColor='#C92A38'
										/>
										<Stop
											offset='15%'
											stopColor='#E6564C'
										/>
										<Stop
											offset='30%'
											stopColor='#F6CA6A'
										/>
										<Stop
											offset='44%'
											stopColor='#FFF6E2'
										/>
										<Stop
											offset='58%'
											stopColor='#C92A38'
										/>
										<Stop
											offset='74%'
											stopColor='#F2BA54'
										/>
										<Stop
											offset='88%'
											stopColor='#FFF6E2'
										/>
										<Stop
											offset='100%'
											stopColor='#D93848'
										/>
									</SvgLinearGradient>
								) : (
									<SvgLinearGradient
										id='xmasWaveShimmer'
										x1='0%'
										y1='0%'
										x2='100%'
										y2='0%'
									>
										<Stop
											offset='0%'
											stopColor='#C79246'
										/>
										<Stop
											offset='14%'
											stopColor='#E8C073'
										/>
										<Stop
											offset='28%'
											stopColor='#FFF9EC'
										/>
										<Stop
											offset='42%'
											stopColor='#E6BE70'
										/>
										<Stop
											offset='56%'
											stopColor='#C79246'
										/>
										<Stop
											offset='71%'
											stopColor='#F4D898'
										/>
										<Stop
											offset='86%'
											stopColor='#FFF9EC'
										/>
										<Stop
											offset='100%'
											stopColor='#D4A154'
										/>
									</SvgLinearGradient>
								)}
							</Defs>
							<Path
								d={SINE_WAVE_PATH}
								stroke={`url(#${waveGradientId})`}
								strokeWidth={3.4}
								strokeLinecap='round'
								strokeLinejoin='round'
								opacity={0.96}
								fill='none'
							/>
						</Svg>
					</Animated.View>
				</Animated.View>
			</Animated.View>

			{/* 平直渐变轨道（暂停/拖拽/关闭波浪时显示，同样避开节日滑块主体） */}
			<Animated.View
				pointerEvents='none'
				style={[styles.track, trackAnimatedStyle, flatTrackVisibilityStyle]}
			>
				<Animated.View style={[styles.activeTrack, activeTrackStyle]}>
					<LinearGradient
						colors={flatGradientColors}
						start={{ x: 0, y: 0.5 }}
						end={{ x: 1, y: 0.5 }}
						style={StyleSheet.absoluteFill}
					/>
				</Animated.View>
				<Animated.View
					style={[
						styles.flatInactiveSegment,
						{ backgroundColor: inactiveColor },
						flatInactiveSegmentStyle,
					]}
				/>
			</Animated.View>

			{/* 播客章节刻度 */}
			{chapterMarkers && chapterMarkers.length > 0 && (
				<View
					pointerEvents='none'
					style={styles.markerLayer}
				>
					{chapterMarkers.map((fraction) => (
						<View
							key={`chapter-${fraction.toFixed(4)}`}
							style={[
								styles.chapterMarker,
								{ left: `${Math.max(0, Math.min(1, fraction)) * 100}%` },
							]}
						/>
					))}
				</View>
			)}

			{/* 节日滑块位于播放进度指示点中心 */}
			<Animated.View
				pointerEvents='none'
				style={[
					styles.sleighThumb,
					{
						width: thumbWidth,
						height: thumbHeight,
						marginTop: -thumbHeight / 2,
					},
					sleighThumbStyle,
				]}
			>
				{isNewYear ? <NewYearLanternThumb /> : <ChristmasSantaSleighThumb />}
			</Animated.View>
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		height: 32,
		justifyContent: 'center',
		overflow: 'visible',
	},
	track: {
		position: 'absolute',
		left: 0,
		right: 0,
		borderRadius: 2,
		overflow: 'hidden',
	},
	activeTrack: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		borderRadius: 2,
		overflow: 'hidden',
	},
	flatInactiveSegment: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		borderRadius: 2,
	},
	waveTrackContainer: {
		position: 'absolute',
		left: 0,
		right: 0,
		height: 24,
		justifyContent: 'center',
		overflow: 'hidden',
	},
	inactiveLine: {
		position: 'absolute',
		height: 3,
		borderRadius: 1.5,
	},
	endDot: {
		position: 'absolute',
		right: 0,
		width: 4,
		height: 4,
		borderRadius: 2,
	},
	waveActiveClip: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		overflow: 'hidden',
	},
	markerLayer: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		bottom: 0,
		justifyContent: 'center',
	},
	chapterMarker: {
		position: 'absolute',
		width: 2,
		height: 6,
		marginLeft: -1,
		borderRadius: 1,
		backgroundColor: 'rgba(255, 248, 232, 0.55)',
	},
	sleighThumb: {
		position: 'absolute',
		top: '50%',
		marginTop: -SANTA_THUMB_HEIGHT / 2,
		left: 0,
		width: SANTA_THUMB_WIDTH,
		height: SANTA_THUMB_HEIGHT,
		zIndex: 10,
		overflow: 'visible',
	},
})

export default ChristmasWavyProgressBar
