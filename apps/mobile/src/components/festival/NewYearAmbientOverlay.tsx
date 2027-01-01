import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withRepeat,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, { Circle, G, Line, Path } from 'react-native-svg'

interface PetalSpec {
	id: string
	xRatio: number
	size: number
	durationMs: number
	delayMs: number
	swayAmp: number
	spinDeg: number
	colorDark: string
	colorLight: string
	opacityDark: number
	opacityLight: number
	kind: 'petal' | 'ribbon' | 'diamond'
}

interface StarMoteSpec {
	id: string
	xRatio: number
	size: number
	durationMs: number
	delayMs: number
	swayAmp: number
	twinkleFreq: number
	colorDark: string
	colorLight: string
	opacityDark: number
	opacityLight: number
}

interface FireworkBloomSpec {
	id: string
	xRatio: number
	yRatio: number
	size: number
	cycleMs: number
	delayMs: number
	primaryColor: string
	secondaryColor: string
}

const PETAL_SPECS: readonly PetalSpec[] = [
	{
		id: 'ny-p-1',
		xRatio: 0.06,
		size: 9,
		durationMs: 11200,
		delayMs: 0,
		swayAmp: 18,
		spinDeg: 320,
		colorDark: '#E54454',
		colorLight: '#D93444',
		opacityDark: 0.56,
		opacityLight: 0.5,
		kind: 'petal',
	},
	{
		id: 'ny-p-2',
		xRatio: 0.14,
		size: 7.5,
		durationMs: 12800,
		delayMs: 2400,
		swayAmp: 14,
		spinDeg: -260,
		colorDark: '#F6C85F',
		colorLight: '#D99E2B',
		opacityDark: 0.62,
		opacityLight: 0.52,
		kind: 'diamond',
	},
	{
		id: 'ny-p-3',
		xRatio: 0.22,
		size: 10,
		durationMs: 10500,
		delayMs: 5200,
		swayAmp: 22,
		spinDeg: 390,
		colorDark: '#FF926E',
		colorLight: '#E86E48',
		opacityDark: 0.48,
		opacityLight: 0.44,
		kind: 'ribbon',
	},
	{
		id: 'ny-p-4',
		xRatio: 0.3,
		size: 7,
		durationMs: 13600,
		delayMs: 1200,
		swayAmp: 16,
		spinDeg: -310,
		colorDark: '#FFF2D6',
		colorLight: '#E6B242',
		opacityDark: 0.52,
		opacityLight: 0.44,
		kind: 'petal',
	},
	{
		id: 'ny-p-5',
		xRatio: 0.38,
		size: 8.5,
		durationMs: 11800,
		delayMs: 6800,
		swayAmp: 20,
		spinDeg: 280,
		colorDark: '#E54454',
		colorLight: '#D93444',
		opacityDark: 0.46,
		opacityLight: 0.42,
		kind: 'diamond',
	},
	{
		id: 'ny-p-6',
		xRatio: 0.45,
		size: 8,
		durationMs: 14200,
		delayMs: 3600,
		swayAmp: 15,
		spinDeg: -340,
		colorDark: '#F6C85F',
		colorLight: '#D99E2B',
		opacityDark: 0.54,
		opacityLight: 0.46,
		kind: 'petal',
	},
	{
		id: 'ny-p-7',
		xRatio: 0.53,
		size: 9.5,
		durationMs: 10900,
		delayMs: 7900,
		swayAmp: 19,
		spinDeg: 360,
		colorDark: '#FF926E',
		colorLight: '#E86E48',
		opacityDark: 0.45,
		opacityLight: 0.4,
		kind: 'ribbon',
	},
	{
		id: 'ny-p-8',
		xRatio: 0.61,
		size: 7.5,
		durationMs: 13200,
		delayMs: 800,
		swayAmp: 17,
		spinDeg: -290,
		colorDark: '#E54454',
		colorLight: '#D93444',
		opacityDark: 0.5,
		opacityLight: 0.45,
		kind: 'petal',
	},
	{
		id: 'ny-p-9',
		xRatio: 0.69,
		size: 8,
		durationMs: 11600,
		delayMs: 4400,
		swayAmp: 21,
		spinDeg: 300,
		colorDark: '#F6C85F',
		colorLight: '#D99E2B',
		opacityDark: 0.58,
		opacityLight: 0.48,
		kind: 'diamond',
	},
	{
		id: 'ny-p-10',
		xRatio: 0.77,
		size: 9,
		durationMs: 12400,
		delayMs: 6100,
		swayAmp: 16,
		spinDeg: -350,
		colorDark: '#FFF2D6',
		colorLight: '#E6B242',
		opacityDark: 0.48,
		opacityLight: 0.4,
		kind: 'ribbon',
	},
	{
		id: 'ny-p-11',
		xRatio: 0.85,
		size: 7.5,
		durationMs: 13900,
		delayMs: 1900,
		swayAmp: 18,
		spinDeg: 270,
		colorDark: '#E54454',
		colorLight: '#D93444',
		opacityDark: 0.52,
		opacityLight: 0.46,
		kind: 'petal',
	},
	{
		id: 'ny-p-12',
		xRatio: 0.93,
		size: 8.5,
		durationMs: 11000,
		delayMs: 5600,
		swayAmp: 15,
		spinDeg: -320,
		colorDark: '#F6C85F',
		colorLight: '#D99E2B',
		opacityDark: 0.56,
		opacityLight: 0.48,
		kind: 'diamond',
	},
	{
		id: 'ny-p-13',
		xRatio: 0.1,
		size: 6.5,
		durationMs: 15000,
		delayMs: 8800,
		swayAmp: 12,
		spinDeg: 240,
		colorDark: '#FF926E',
		colorLight: '#E86E48',
		opacityDark: 0.42,
		opacityLight: 0.36,
		kind: 'petal',
	},
	{
		id: 'ny-p-14',
		xRatio: 0.26,
		size: 7,
		durationMs: 14600,
		delayMs: 10200,
		swayAmp: 14,
		spinDeg: -260,
		colorDark: '#F6C85F',
		colorLight: '#D99E2B',
		opacityDark: 0.46,
		opacityLight: 0.4,
		kind: 'ribbon',
	},
	{
		id: 'ny-p-15',
		xRatio: 0.42,
		size: 6.5,
		durationMs: 15400,
		delayMs: 9300,
		swayAmp: 13,
		spinDeg: 310,
		colorDark: '#E54454',
		colorLight: '#D93444',
		opacityDark: 0.44,
		opacityLight: 0.38,
		kind: 'diamond',
	},
	{
		id: 'ny-p-16',
		xRatio: 0.58,
		size: 7.5,
		durationMs: 14800,
		delayMs: 3100,
		swayAmp: 15,
		spinDeg: -290,
		colorDark: '#FFF2D6',
		colorLight: '#E6B242',
		opacityDark: 0.46,
		opacityLight: 0.38,
		kind: 'petal',
	},
	{
		id: 'ny-p-17',
		xRatio: 0.74,
		size: 6.5,
		durationMs: 15200,
		delayMs: 7400,
		swayAmp: 12,
		spinDeg: 250,
		colorDark: '#FF926E',
		colorLight: '#E86E48',
		opacityDark: 0.4,
		opacityLight: 0.36,
		kind: 'ribbon',
	},
	{
		id: 'ny-p-18',
		xRatio: 0.89,
		size: 7,
		durationMs: 14100,
		delayMs: 11100,
		swayAmp: 16,
		spinDeg: -330,
		colorDark: '#F6C85F',
		colorLight: '#D99E2B',
		opacityDark: 0.48,
		opacityLight: 0.42,
		kind: 'petal',
	},
]

const STAR_MOTES: readonly StarMoteSpec[] = Array.from(
	{ length: 14 },
	(_, i) => ({
		id: `ny-s-${i}`,
		xRatio: ((i * 0.6180339 + 0.09) % 0.92) + 0.04,
		size: 7 + (i % 3) * 2.2,
		durationMs: 12600 + (i % 5) * 1450,
		delayMs: (i * 980) % 10500,
		swayAmp: 10 + (i % 4) * 4,
		twinkleFreq: 2 + (i % 3),
		colorDark: i % 3 === 0 ? '#FFF6DF' : '#F8D476',
		colorLight: i % 3 === 0 ? '#E8A534' : '#D98E20',
		opacityDark: 0.42 + (i % 3) * 0.12,
		opacityLight: 0.36 + (i % 3) * 0.08,
	}),
)

const FIREWORK_BLOOMS: readonly FireworkBloomSpec[] = [
	{
		id: 'ny-fw-left',
		xRatio: 0.16,
		yRatio: 0.15,
		size: 62,
		cycleMs: 7400,
		delayMs: 400,
		primaryColor: '#F8D374',
		secondaryColor: '#EE5362',
	},
	{
		id: 'ny-fw-right',
		xRatio: 0.84,
		yRatio: 0.19,
		size: 54,
		cycleMs: 8400,
		delayMs: 3200,
		primaryColor: '#FF8E6B',
		secondaryColor: '#FFE8A8',
	},
	{
		id: 'ny-fw-top',
		xRatio: 0.64,
		yRatio: 0.12,
		size: 46,
		cycleMs: 6800,
		delayMs: 5600,
		primaryColor: '#FFF3D4',
		secondaryColor: '#F0B64C',
	},
]

const ConfettiPetalItem = memo(function ConfettiPetalItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
}: {
	spec: PetalSpec
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	speedMultiplier: number
}) {
	const progress = useSharedValue(0)
	const duration = Math.max(4000, Math.round(spec.durationMs / speedMultiplier))

	useEffect(() => {
		cancelAnimation(progress)
		if (!active) return
		progress.set(0)
		progress.set(
			withDelay(
				Math.round(spec.delayMs / speedMultiplier),
				withRepeat(
					withTiming(1, { duration, easing: Easing.linear }),
					-1,
					false,
				),
			),
		)
		return () => cancelAnimation(progress)
	}, [active, duration, progress, spec.delayMs, speedMultiplier])

	const baseLeft = spec.xRatio * screenWidth
	const maxOpacity = isDark ? spec.opacityDark : spec.opacityLight
	const fillColor = isDark ? spec.colorDark : spec.colorLight

	const animStyle = useAnimatedStyle(() => {
		const p = progress.value
		const y = -28 + p * (screenHeight + 56)
		const x = Math.sin(p * Math.PI * 3.5) * spec.swayAmp
		const fadeIn = Math.min(1, p / 0.08)
		const fadeOut = Math.min(1, (1 - p) / 0.14)
		return {
			opacity: maxOpacity * fadeIn * fadeOut,
			transform: [
				{ translateY: y },
				{ translateX: x },
				{ rotate: `${p * spec.spinDeg}deg` },
			],
		}
	})

	return (
		<Animated.View
			style={[
				styles.itemWrap,
				{
					left: baseLeft - spec.size / 2,
					width: spec.size,
					height: spec.size,
				},
				animStyle,
			]}
		>
			<Svg
				width={spec.size}
				height={spec.size}
				viewBox='0 0 12 12'
			>
				{spec.kind === 'petal' ? (
					<Path
						d='M6 1 C9.5 2.5, 10.5 7, 6 11 C1.5 7, 2.5 2.5, 6 1 Z'
						fill={fillColor}
					/>
				) : spec.kind === 'ribbon' ? (
					<Path
						d='M2 3 C5 1, 7 5, 10 3 L10 6 C7 8, 5 4, 2 6 Z'
						fill={fillColor}
					/>
				) : (
					<Path
						d='M6 1 L10.5 6 L6 11 L1.5 6 Z'
						fill={fillColor}
					/>
				)}
			</Svg>
		</Animated.View>
	)
})

const StarMoteItem = memo(function StarMoteItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
}: {
	spec: StarMoteSpec
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	speedMultiplier: number
}) {
	const progress = useSharedValue(0)
	const duration = Math.max(4500, Math.round(spec.durationMs / speedMultiplier))

	useEffect(() => {
		cancelAnimation(progress)
		if (!active) return
		progress.set(0)
		progress.set(
			withDelay(
				Math.round(spec.delayMs / speedMultiplier),
				withRepeat(
					withTiming(1, { duration, easing: Easing.linear }),
					-1,
					false,
				),
			),
		)
		return () => cancelAnimation(progress)
	}, [active, duration, progress, spec.delayMs, speedMultiplier])

	const baseLeft = spec.xRatio * screenWidth
	const maxOpacity = isDark ? spec.opacityDark : spec.opacityLight
	const fillColor = isDark ? spec.colorDark : spec.colorLight

	const animStyle = useAnimatedStyle(() => {
		const p = progress.value
		const y = -20 + p * (screenHeight + 40)
		const x = Math.cos(p * Math.PI * 3) * spec.swayAmp
		const twinkle =
			0.45 + 0.55 * (0.5 + 0.5 * Math.sin(p * Math.PI * 2 * spec.twinkleFreq))
		const fadeIn = Math.min(1, p / 0.1)
		const fadeOut = Math.min(1, (1 - p) / 0.14)
		return {
			opacity: maxOpacity * twinkle * fadeIn * fadeOut,
			transform: [
				{ translateY: y },
				{ translateX: x },
				{ scale: 0.72 + 0.34 * twinkle },
			],
		}
	})

	return (
		<Animated.View
			style={[
				styles.itemWrap,
				{
					left: baseLeft - spec.size / 2,
					width: spec.size,
					height: spec.size,
				},
				animStyle,
			]}
		>
			<Svg
				width={spec.size}
				height={spec.size}
				viewBox='0 0 12 12'
			>
				<Path
					d='M6 0.5 L7.2 4.8 L11.5 6 L7.2 7.2 L6 11.5 L4.8 7.2 L0.5 6 L4.8 4.8 Z'
					fill={fillColor}
				/>
			</Svg>
		</Animated.View>
	)
})

const FIREWORK_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const

const FireworkBloomItem = memo(function FireworkBloomItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
}: {
	spec: FireworkBloomSpec
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	speedMultiplier: number
}) {
	const cycle = useSharedValue(0)
	const duration = Math.max(4200, Math.round(spec.cycleMs / speedMultiplier))

	useEffect(() => {
		cancelAnimation(cycle)
		if (!active) return
		cycle.set(0)
		cycle.set(
			withDelay(
				Math.round(spec.delayMs / speedMultiplier),
				withRepeat(
					withTiming(1, { duration, easing: Easing.linear }),
					-1,
					false,
				),
			),
		)
		return () => cancelAnimation(cycle)
	}, [active, cycle, duration, spec.delayMs, speedMultiplier])

	const maxOpacity = isDark ? 0.42 : 0.32
	const animStyle = useAnimatedStyle(() => {
		const t = cycle.value
		// Burst occupies the first 34% of each cycle; remaining 66% stays quiet.
		if (t > 0.34) {
			return { opacity: 0, transform: [{ scale: 0.2 }] }
		}
		const b = t / 0.34
		const easeOut = 1 - (1 - b) ** 2.4
		const fade = b < 0.16 ? b / 0.16 : 1 - (b - 0.16) / 0.84
		return {
			opacity: Math.max(0, maxOpacity * fade),
			transform: [{ scale: 0.15 + 0.85 * easeOut }],
		}
	})

	const half = spec.size / 2
	return (
		<Animated.View
			style={[
				styles.fireworkWrap,
				{
					left: spec.xRatio * screenWidth - half,
					top: spec.yRatio * screenHeight - half,
					width: spec.size,
					height: spec.size,
				},
				animStyle,
			]}
		>
			<Svg
				width={spec.size}
				height={spec.size}
				viewBox='0 0 64 64'
			>
				<G>
					{FIREWORK_ANGLES.map((deg, idx) => {
						const rad = (deg * Math.PI) / 180
						const rInner = idx % 2 === 0 ? 9 : 7
						const rOuter = idx % 2 === 0 ? 26 : 19
						const x1 = 32 + Math.cos(rad) * rInner
						const y1 = 32 + Math.sin(rad) * rInner
						const x2 = 32 + Math.cos(rad) * rOuter
						const y2 = 32 + Math.sin(rad) * rOuter
						const color =
							idx % 2 === 0 ? spec.primaryColor : spec.secondaryColor
						return (
							<G key={deg}>
								<Line
									x1={x1}
									y1={y1}
									x2={x2}
									y2={y2}
									stroke={color}
									strokeWidth={idx % 2 === 0 ? 1.5 : 1.15}
									strokeLinecap='round'
								/>
								<Circle
									cx={x2}
									cy={y2}
									r={idx % 2 === 0 ? 1.6 : 1.25}
									fill={color}
								/>
							</G>
						)
					})}
					<Circle
						cx={32}
						cy={32}
						r={2}
						fill='#FFF9E8'
					/>
				</G>
			</Svg>
		</Animated.View>
	)
})

interface NewYearAmbientOverlayProps {
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	speedMultiplier: number
}

/**
 * 元旦主题全局氛围层（纯 UI 线程 Reanimated，零 Skia 开销）：
 * - 18 片赤金彩瓣/缎带飘落
 * - 14 枚闪烁暖金四角星屑
 * - 3 处克制的角落远景微光烟花绽放
 */
export const NewYearAmbientOverlay = memo(function NewYearAmbientOverlay({
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
}: NewYearAmbientOverlayProps) {
	return (
		<View
			pointerEvents='none'
			style={styles.overlay}
		>
			{FIREWORK_BLOOMS.map((spec) => (
				<FireworkBloomItem
					key={spec.id}
					spec={spec}
					screenWidth={screenWidth}
					screenHeight={screenHeight}
					isDark={isDark}
					active={active}
					speedMultiplier={speedMultiplier}
				/>
			))}
			{STAR_MOTES.map((spec) => (
				<StarMoteItem
					key={spec.id}
					spec={spec}
					screenWidth={screenWidth}
					screenHeight={screenHeight}
					isDark={isDark}
					active={active}
					speedMultiplier={speedMultiplier}
				/>
			))}
			{PETAL_SPECS.map((spec) => (
				<ConfettiPetalItem
					key={spec.id}
					spec={spec}
					screenWidth={screenWidth}
					screenHeight={screenHeight}
					isDark={isDark}
					active={active}
					speedMultiplier={speedMultiplier}
				/>
			))}
		</View>
	)
})

const styles = StyleSheet.create({
	overlay: {
		...StyleSheet.absoluteFill,
		overflow: 'hidden',
		zIndex: 999,
	},
	itemWrap: {
		position: 'absolute',
		top: 0,
	},
	fireworkWrap: {
		position: 'absolute',
	},
})

export type { SharedValue }
export default NewYearAmbientOverlay
