import { memo, useEffect, useState } from 'react'
import {
	AppState,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withRepeat,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg'

import { useFestivalAmbientConfig } from '@/lib/theme/festivalTheme'

type DepthTier = 'far' | 'mid' | 'fore'

interface DepthFlakeSpec {
	id: string
	tier: DepthTier
	xRatio: number
	size: number
	durationMs: number
	swayAmp: number
	swayFreq: number
	swayPhase: number
	phase: number
	opacity: number
	rotDir: 1 | -1
	rotSpeed: number
}

const CRYSTAL_PATH =
	'M12 2V22 M2 12H22 M4.93 4.93L19.07 19.07 M19.07 4.93L4.93 19.07 ' +
	'M12 5.2L10 3.2 M12 5.2L14 3.2 M12 18.8L10 20.8 M12 18.8L14 20.8 ' +
	'M5.2 12L3.2 10 M5.2 12L3.2 14 M18.8 12L20.8 10 M18.8 12L20.8 14 ' +
	'M7.2 7.2L7.2 4.9 M7.2 7.2L4.9 7.2 M16.8 16.8L16.8 19.1 M16.8 16.8L19.1 16.8 ' +
	'M16.8 7.2L16.8 4.9 M16.8 7.2L19.1 7.2 M7.2 16.8L7.2 19.1 M7.2 16.8L4.9 16.8'

function seededRand(seed: number): () => number {
	let s = seed >>> 0
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0
		return s / 4294967296
	}
}

function buildFarFlakes(): DepthFlakeSpec[] {
	const rand = seededRand(20261226)
	const count = 20
	const xs = Array.from(
		{ length: count },
		(_, i) => 0.03 + ((i + 0.15 + rand() * 0.7) / count) * 0.94,
	)
	for (let i = xs.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1))
		const temp = xs[i]
		xs[i] = xs[j]
		xs[j] = temp
	}
	return Array.from({ length: count }, (_, i) => ({
		id: `far-${i}`,
		tier: 'far',
		xRatio: xs[i] ?? 0.5,
		size: 2.2 + rand() * 1.6,
		durationMs: 15500 + rand() * 7000,
		swayAmp: 6 + rand() * 6,
		swayFreq: 1.1 + rand() * 1.1,
		swayPhase: rand(),
		phase: rand(),
		opacity: 0.16 + rand() * 0.16,
		rotDir: rand() > 0.5 ? 1 : -1,
		rotSpeed: 0,
	}))
}

function buildMidFlakes(): DepthFlakeSpec[] {
	const rand = seededRand(20261227)
	const count = 10
	const xs = Array.from(
		{ length: count },
		(_, i) => 0.05 + ((i + 0.2 + rand() * 0.6) / count) * 0.9,
	)
	for (let i = xs.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1))
		const temp = xs[i]
		xs[i] = xs[j]
		xs[j] = temp
	}
	return Array.from({ length: count }, (_, i) => ({
		id: `mid-${i}`,
		tier: 'mid',
		xRatio: xs[i] ?? 0.5,
		size: 8.5 + rand() * 4.0,
		durationMs: 11500 + rand() * 5000,
		swayAmp: 12 + rand() * 8,
		swayFreq: 1.4 + rand() * 1.4,
		swayPhase: rand(),
		phase: rand(),
		opacity: 0.36 + rand() * 0.22,
		rotDir: rand() > 0.5 ? 1 : -1,
		rotSpeed: 0.45 + rand() * 0.65,
	}))
}

const FAR_FLAKES = buildFarFlakes()
const MID_FLAKES = buildMidFlakes()

// 前景仅 3 片大号柔焦雪花，严格限制在左右边缘掠过，不遮挡歌名和播放键
const FORE_FLAKES: readonly DepthFlakeSpec[] = [
	{
		id: 'fore-left-edge',
		tier: 'fore',
		xRatio: 0.055,
		size: 23,
		durationMs: 9600,
		swayAmp: 7,
		swayFreq: 1.25,
		swayPhase: 0.12,
		phase: 0.08,
		opacity: 0.26,
		rotDir: 1,
		rotSpeed: 0.35,
	},
	{
		id: 'fore-right-edge',
		tier: 'fore',
		xRatio: 0.945,
		size: 20,
		durationMs: 11200,
		swayAmp: 8,
		swayFreq: 1.05,
		swayPhase: 0.54,
		phase: 0.46,
		opacity: 0.24,
		rotDir: -1,
		rotSpeed: 0.42,
	},
	{
		id: 'fore-left-inner-edge',
		tier: 'fore',
		xRatio: 0.105,
		size: 18,
		durationMs: 12400,
		swayAmp: 9,
		swayFreq: 1.35,
		swayPhase: 0.81,
		phase: 0.78,
		opacity: 0.19,
		rotDir: 1,
		rotSpeed: 0.3,
	},
]

function usePlayerSnowRuntime(active: boolean) {
	const {
		theme,
		enabled: isAmbientEnabled,
		speed: rawSpeed,
	} = useFestivalAmbientConfig()
	const speedMultiplier = Math.max(0.5, Math.min(1.5, rawSpeed))
	const reduceMotion = useReducedMotion()
	const isDark = useColorScheme() !== 'light'
	const { width, height } = useWindowDimensions()
	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)

	useEffect(() => {
		const sub = AppState.addEventListener('change', (state) => {
			setIsForeground(state === 'active')
		})
		return () => sub.remove()
	}, [])

	const ambientEnabled = theme !== null && isAmbientEnabled && !reduceMotion

	return {
		theme,
		shouldRender: ambientEnabled,
		shouldAnimate: ambientEnabled && active && isForeground,
		speedMultiplier,
		isDark,
		width,
		height,
	}
}

interface DepthFlakeItemProps {
	spec: DepthFlakeSpec
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	speedMultiplier: number
}

const DepthFlakeItem = memo(function DepthFlakeItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
}: DepthFlakeItemProps) {
	const progress: SharedValue<number> = useSharedValue(spec.phase)
	const hasStartedSv = useSharedValue(false)
	const effectiveDurationMs = Math.max(
		2400,
		Math.round(spec.durationMs / speedMultiplier),
	)

	useEffect(() => {
		if (!active) {
			cancelAnimation(progress)
			hasStartedSv.set(false)
			return
		}

		const cur = hasStartedSv.get() ? progress.get() : spec.phase
		const startT = Number.isFinite(cur) ? cur - Math.floor(cur) : spec.phase
		cancelAnimation(progress)
		progress.set(startT)
		hasStartedSv.set(true)
		progress.set(
			withRepeat(
				withTiming(startT + 1, {
					duration: effectiveDurationMs,
					easing: Easing.linear,
				}),
				-1,
				false,
			),
		)

		return () => {
			cancelAnimation(progress)
		}
	}, [active, effectiveDurationMs, hasStartedSv, progress, spec.phase])

	const animatedStyle = useAnimatedStyle(() => {
		'worklet'
		const raw = progress.value
		const t = raw - Math.floor(raw)
		const y = -spec.size - 16 + t * (screenHeight + spec.size + 44)
		const sway =
			Math.sin((t * spec.swayFreq + spec.swayPhase) * Math.PI * 2) *
			spec.swayAmp
		const x = spec.xRatio * screenWidth + sway - spec.size / 2
		const fadeTop = Math.min(1, t / 0.08)
		const fadeBottom = Math.min(1, (1 - t) / 0.08)
		const opacity = spec.opacity * fadeTop * fadeBottom

		if (spec.tier === 'far') {
			return {
				opacity,
				transform: [{ translateX: x }, { translateY: y }],
			}
		}

		const rotDeg = t * 360 * spec.rotDir * spec.rotSpeed
		return {
			opacity,
			transform: [
				{ translateX: x },
				{ translateY: y },
				{ rotate: `${rotDeg}deg` },
			],
		}
	}, [
		progress,
		screenHeight,
		screenWidth,
		spec.opacity,
		spec.rotDir,
		spec.rotSpeed,
		spec.size,
		spec.swayAmp,
		spec.swayFreq,
		spec.swayPhase,
		spec.tier,
		spec.xRatio,
	])

	if (spec.tier === 'far') {
		return (
			<Animated.View
				pointerEvents='none'
				style={[
					styles.flakeWrap,
					{
						width: spec.size,
						height: spec.size,
						borderRadius: spec.size / 2,
						backgroundColor: isDark
							? 'rgba(255, 251, 242, 0.92)'
							: 'rgba(170, 194, 224, 0.85)',
					},
					animatedStyle,
				]}
			/>
		)
	}

	const strokeColor = isDark ? '#FFF9EE' : '#94B0D0'
	const gradientId = `fore-bokeh-${spec.id}`

	return (
		<Animated.View
			pointerEvents='none'
			style={[
				styles.flakeWrap,
				{ width: spec.size, height: spec.size },
				animatedStyle,
			]}
		>
			{spec.tier === 'fore' ? (
				<Svg
					width={spec.size}
					height={spec.size}
					viewBox='0 0 24 24'
				>
					<Defs>
						<RadialGradient
							id={gradientId}
							cx='50%'
							cy='50%'
							r='50%'
						>
							<Stop
								offset='0%'
								stopColor={isDark ? '#FFF9EC' : '#B7CAE0'}
								stopOpacity='0.48'
							/>
							<Stop
								offset='58%'
								stopColor={isDark ? '#FBE9C2' : '#9EB8D6'}
								stopOpacity='0.18'
							/>
							<Stop
								offset='100%'
								stopColor={isDark ? '#FBE9C2' : '#9EB8D6'}
								stopOpacity='0'
							/>
						</RadialGradient>
					</Defs>
					<Circle
						cx={12}
						cy={12}
						r={11}
						fill={`url(#${gradientId})`}
					/>
					<Path
						d={CRYSTAL_PATH}
						stroke={strokeColor}
						strokeWidth={3.4}
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeOpacity={0.28}
						fill='none'
					/>
					<Path
						d={CRYSTAL_PATH}
						stroke={strokeColor}
						strokeWidth={1.3}
						strokeLinecap='round'
						strokeLinejoin='round'
						strokeOpacity={0.62}
						fill='none'
					/>
				</Svg>
			) : (
				<Svg
					width={spec.size}
					height={spec.size}
					viewBox='0 0 24 24'
				>
					<Path
						d={CRYSTAL_PATH}
						stroke={strokeColor}
						strokeWidth={1.15}
						strokeLinecap='round'
						strokeLinejoin='round'
						fill='none'
					/>
				</Svg>
			)}
		</Animated.View>
	)
})

interface PlayerDepthSnowLayerProps {
	active: boolean
}

const NewYearDepthMoteItem = memo(function NewYearDepthMoteItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
}: DepthFlakeItemProps) {
	const progress: SharedValue<number> = useSharedValue(spec.phase)
	const effectiveDurationMs = Math.max(
		3000,
		Math.round((spec.durationMs * 1.15) / speedMultiplier),
	)

	useEffect(() => {
		cancelAnimation(progress)
		if (!active) return
		const startPhase = progress.get()
		progress.set(
			withTiming(
				1,
				{
					duration: Math.max(
						400,
						Math.round((1 - startPhase) * effectiveDurationMs),
					),
					easing: Easing.linear,
				},
				(finished) => {
					'worklet'
					if (!finished) return
					progress.set(0)
					progress.set(
						withRepeat(
							withTiming(1, {
								duration: effectiveDurationMs,
								easing: Easing.linear,
							}),
							-1,
							false,
						),
					)
				},
			),
		)
		return () => cancelAnimation(progress)
	}, [active, effectiveDurationMs, progress])

	const animatedStyle = useAnimatedStyle(() => {
		const p = progress.value
		// Far warm embers drift gently upward; mid/fore petals & bokeh drift downward
		const travel = spec.tier === 'far' ? 1 - p : p
		const y = -36 + travel * (screenHeight + 72)
		const x =
			spec.xRatio * screenWidth +
			Math.sin(p * Math.PI * 2 * spec.swayFreq + spec.swayPhase) * spec.swayAmp
		const edgeFade = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.12)
		const alphaScale = isDark ? 1 : 0.78
		return {
			opacity: Math.min(0.65, spec.opacity * 1.15) * edgeFade * alphaScale,
			transform: [
				{ translateY: y },
				{ translateX: x - spec.size / 2 },
				{ rotate: `${p * 260 * spec.rotDir * spec.rotSpeed}deg` },
			],
		}
	})

	const gradId = `nyDepth-${spec.id}`
	const colorIdx = spec.id.charCodeAt(spec.id.length - 1) % 3
	const moteColor =
		colorIdx === 0
			? isDark
				? '#F8D476'
				: '#D99E2B'
			: colorIdx === 1
				? isDark
					? '#EB5362'
					: '#D43848'
				: isDark
					? '#FFF3D4'
					: '#E5B24C'

	return (
		<Animated.View
			style={[
				styles.flakeWrap,
				{ width: spec.size, height: spec.size },
				animatedStyle,
			]}
		>
			<Svg
				width={spec.size}
				height={spec.size}
				viewBox='0 0 24 24'
			>
				{spec.tier === 'far' ? (
					<Circle
						cx={12}
						cy={12}
						r={8}
						fill={moteColor}
					/>
				) : spec.tier === 'mid' ? (
					colorIdx === 0 ? (
						<>
							<Path
								d='M12 12 C9.5 7, 10.5 2.5, 12 2.5 C13.5 2.5, 14.5 7, 12 12 Z M12 12 C16.5 8.5, 21 8.5, 21.3 10.2 C21.6 11.9, 17.5 13.8, 12 12 Z M12 12 C16.8 14.6, 18.8 19.3, 17.2 20.4 C15.6 21.5, 12.6 17.8, 12 12 Z M12 12 C11.4 17.8, 8.4 21.5, 6.8 20.4 C5.2 19.3, 7.2 14.6, 12 12 Z M12 12 C6.5 13.8, 2.4 11.9, 2.7 10.2 C3 8.5, 7.5 8.5, 12 12 Z'
								fill={isDark ? '#E03546' : '#C82234'}
							/>
							<Circle
								cx={12}
								cy={12}
								r={2.1}
								fill='#F8D476'
							/>
						</>
					) : colorIdx === 1 ? (
						<Path
							d='M12 2.5 C18.5 5, 20 13.2, 12 21.5 C4 13.2, 5.5 5, 12 2.5 Z'
							fill={moteColor}
						/>
					) : (
						<Path
							d='M5 3.5 L15.5 2 L20.5 11.5 L16 21 L4.5 18.5 L3 10 Z'
							fill={isDark ? '#F6C95E' : '#D89B22'}
							stroke='#FFF3C6'
							strokeWidth={0.9}
							strokeOpacity={0.68}
						/>
					)
				) : (
					<>
						<Defs>
							<RadialGradient
								id={gradId}
								cx='50%'
								cy='50%'
								rx='50%'
								ry='50%'
							>
								<Stop
									offset='0%'
									stopColor='#FFF3D2'
									stopOpacity='0.95'
								/>
								<Stop
									offset='55%'
									stopColor='#F5C45A'
									stopOpacity='0.35'
								/>
								<Stop
									offset='100%'
									stopColor='#E85462'
									stopOpacity='0'
								/>
							</RadialGradient>
						</Defs>
						<Circle
							cx={12}
							cy={12}
							r={11}
							fill={`url(#${gradId})`}
						/>
					</>
				)}
			</Svg>
		</Animated.View>
	)
})

/**
 * 播放页远景与中景氛围层（位于专辑封面、歌名、进度条与播放控件之下）
 * 根据当前节日主题渲染雪花（圣诞）或暖金星屑彩瓣（元旦）。
 */
export const PlayerBackgroundSnowLayer = memo(
	function PlayerBackgroundSnowLayer({ active }: PlayerDepthSnowLayerProps) {
		const {
			theme,
			shouldRender,
			shouldAnimate,
			speedMultiplier,
			isDark,
			width,
			height,
		} = usePlayerSnowRuntime(active)

		if (!shouldRender || !theme) return null

		const Item = theme === 'newyear' ? NewYearDepthMoteItem : DepthFlakeItem

		return (
			<View
				pointerEvents='none'
				style={styles.bgOverlay}
			>
				{FAR_FLAKES.map((spec) => (
					<Item
						key={spec.id}
						spec={spec}
						screenWidth={width}
						screenHeight={height}
						isDark={isDark}
						active={shouldAnimate}
						speedMultiplier={speedMultiplier}
					/>
				))}
				{MID_FLAKES.map((spec) => (
					<Item
						key={spec.id}
						spec={spec}
						screenWidth={width}
						screenHeight={height}
						isDark={isDark}
						active={shouldAnimate}
						speedMultiplier={speedMultiplier}
					/>
				))}
			</View>
		)
	},
)

/**
 * 播放页前景失焦氛围层（仅 3 枚柔和边缘元素，pointerEvents='none'，不拦截手势）
 */
export const PlayerForegroundSnowLayer = memo(
	function PlayerForegroundSnowLayer({ active }: PlayerDepthSnowLayerProps) {
		const {
			theme,
			shouldRender,
			shouldAnimate,
			speedMultiplier,
			isDark,
			width,
			height,
		} = usePlayerSnowRuntime(active)

		if (!shouldRender || !theme) return null

		const Item = theme === 'newyear' ? NewYearDepthMoteItem : DepthFlakeItem

		return (
			<View
				pointerEvents='none'
				style={styles.fgOverlay}
			>
				{FORE_FLAKES.map((spec) => (
					<Item
						key={spec.id}
						spec={spec}
						screenWidth={width}
						screenHeight={height}
						isDark={isDark}
						active={shouldAnimate}
						speedMultiplier={speedMultiplier}
					/>
				))}
			</View>
		)
	},
)

const styles = StyleSheet.create({
	bgOverlay: {
		...StyleSheet.absoluteFill,
		overflow: 'hidden',
	},
	fgOverlay: {
		...StyleSheet.absoluteFill,
		overflow: 'hidden',
		zIndex: 40,
	},
	flakeWrap: {
		position: 'absolute',
		top: 0,
	},
})
