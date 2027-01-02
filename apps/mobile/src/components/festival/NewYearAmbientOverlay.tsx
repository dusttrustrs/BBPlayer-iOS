import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withRepeat,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, { Circle, G, Path } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import {
	depositNewYearPieceAt,
	type NewYearBarRect,
	type NewYearPieceKind,
} from './newYearBarBridge'

type AmbientFallKind = NewYearPieceKind | 'ribbon'

interface FallingSpec {
	id: string
	xRatio: number
	size: number
	durationMs: number
	phase: number
	swayAmp: number
	swayFreq: number
	swayPhase: number
	spinDir: 1 | -1
	spinSpeed: number
	colorDark: string
	colorLight: string
	opacityDark: number
	opacityLight: number
	kind: AmbientFallKind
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

const PLUM_BLOSSOM_PATH =
	'M12 12 C9.5 7, 10.5 2.5, 12 2.5 C13.5 2.5, 14.5 7, 12 12 Z ' +
	'M12 12 C16.5 8.5, 21 8.5, 21.3 10.2 C21.6 11.9, 17.5 13.8, 12 12 Z ' +
	'M12 12 C16.8 14.6, 18.8 19.3, 17.2 20.4 C15.6 21.5, 12.6 17.8, 12 12 Z ' +
	'M12 12 C11.4 17.8, 8.4 21.5, 6.8 20.4 C5.2 19.3, 7.2 14.6, 12 12 Z ' +
	'M12 12 C6.5 13.8, 2.4 11.9, 2.7 10.2 C3 8.5, 7.5 8.5, 12 12 Z'

const SINGLE_PETAL_PATH =
	'M12 2.5 C18.5 5, 20 13.2, 12 21.5 C4 13.2, 5.5 5, 12 2.5 Z'

const GOLD_FOIL_PATH = 'M5 3.5 L15.5 2 L20.5 11.5 L16 21 L4.5 18.5 L3 10 Z'

const SILK_RIBBON_PATH =
	'M2 7 C6.5 2.5, 10.5 10.5, 15.5 6.5 C18.5 4, 21 5.5, 22 8 L21.2 12.5 C17.5 9.5, 13.5 15.5, 9 11.5 C5.8 9, 3.6 11, 2 11.5 Z'

function seededRand(seed: number): () => number {
	let s = seed >>> 0
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0
		return s / 4294967296
	}
}

function buildFallingSpecs(): FallingSpec[] {
	const rand = seededRand(20270101)
	const count = 24
	const xs = Array.from(
		{ length: count },
		(_, i) => 0.03 + ((i + 0.15 + rand() * 0.7) / count) * 0.94,
	)
	for (let i = xs.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1))
		const tmp = xs[i]
		xs[i] = xs[j]
		xs[j] = tmp
	}

	const kinds: AmbientFallKind[] = [
		'plum',
		'petal',
		'gold',
		'petal',
		'plum',
		'gold',
		'ribbon',
		'petal',
	]

	return Array.from({ length: count }, (_, i) => {
		const kind = kinds[i % kinds.length]
		const isPlum = kind === 'plum'
		const isGold = kind === 'gold'
		const isRibbon = kind === 'ribbon'
		const isLightPink = i % 5 === 0 && kind === 'petal'
		return {
			id: `ny-f-${i}`,
			xRatio: xs[i] ?? 0.5,
			size: isPlum
				? 11 + rand() * 3.5
				: isRibbon
					? 10.5 + rand() * 3
					: isGold
						? 6 + rand() * 2.8
						: 8.5 + rand() * 3,
			durationMs: isPlum
				? 11800 + rand() * 4800
				: isGold
					? 10200 + rand() * 4600
					: 11200 + rand() * 5200,
			phase: rand(),
			swayAmp: isPlum ? 18 + rand() * 14 : 13 + rand() * 13,
			swayFreq: 1.3 + rand() * 1.5,
			swayPhase: rand(),
			spinDir: rand() > 0.5 ? 1 : -1,
			spinSpeed: isGold ? 1.1 + rand() * 0.9 : 0.65 + rand() * 0.85,
			colorDark: isGold
				? '#F6C95E'
				: isRibbon
					? '#E85A56'
					: isLightPink
						? '#F498A0'
						: i % 2 === 0
							? '#DF3446'
							: '#E84D5C',
			colorLight: isGold
				? '#D89B22'
				: isRibbon
					? '#C93844'
					: isLightPink
						? '#DC6C7A'
						: '#C82234',
			opacityDark: isPlum ? 0.62 : isGold ? 0.58 : isRibbon ? 0.44 : 0.56,
			opacityLight: isPlum ? 0.56 : isGold ? 0.5 : isRibbon ? 0.38 : 0.5,
			kind,
		}
	})
}

const FALLING_SPECS = buildFallingSpecs()

const STAR_MOTES: readonly StarMoteSpec[] = Array.from(
	{ length: 12 },
	(_, i) => ({
		id: `ny-s-${i}`,
		xRatio: ((i * 0.6180339 + 0.08) % 0.92) + 0.04,
		size: 6.5 + (i % 3) * 2.1,
		durationMs: 13000 + (i % 5) * 1450,
		delayMs: (i * 980) % 10500,
		swayAmp: 10 + (i % 4) * 4,
		twinkleFreq: 2 + (i % 3),
		colorDark: i % 3 === 0 ? '#FFF6DF' : '#F8D476',
		colorLight: i % 3 === 0 ? '#D99422' : '#C97E18',
		opacityDark: 0.38 + (i % 3) * 0.11,
		opacityLight: 0.32 + (i % 3) * 0.08,
	}),
)

const FIREWORK_BLOOMS: readonly FireworkBloomSpec[] = [
	{
		id: 'ny-fw-left',
		xRatio: 0.15,
		yRatio: 0.14,
		size: 74,
		cycleMs: 7800,
		delayMs: 300,
		primaryColor: '#F8D374',
		secondaryColor: '#E84A5A',
	},
	{
		id: 'ny-fw-right',
		xRatio: 0.85,
		yRatio: 0.18,
		size: 66,
		cycleMs: 8600,
		delayMs: 3100,
		primaryColor: '#FF9A72',
		secondaryColor: '#FFE8A8',
	},
	{
		id: 'ny-fw-top',
		xRatio: 0.56,
		yRatio: 0.11,
		size: 56,
		cycleMs: 7100,
		delayMs: 5400,
		primaryColor: '#FFF3D4',
		secondaryColor: '#EFA848',
	},
	{
		id: 'ny-fw-mid',
		xRatio: 0.28,
		yRatio: 0.24,
		size: 50,
		cycleMs: 9200,
		delayMs: 1800,
		primaryColor: '#F4C462',
		secondaryColor: '#DC3B4C',
	},
]

function computeFallCenterX(
	xRatio: number,
	cycleCount: number,
	t: number,
	swayFreq: number,
	swayPhase: number,
	swayAmp: number,
	screenWidth: number,
): number {
	'worklet'
	const uBase = (xRatio - 0.02) / 0.96
	const shifted = uBase + cycleCount * 0.6180339887
	const xRatioCycle = 0.02 + (shifted - Math.floor(shifted)) * 0.96
	const sway =
		Math.sin((t * swayFreq + swayPhase + cycleCount * 0.37) * Math.PI * 2) *
		swayAmp
	return xRatioCycle * screenWidth + sway
}

const FallingItem = memo(function FallingItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
	barRectSv,
}: {
	spec: FallingSpec
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	speedMultiplier: number
	barRectSv: SharedValue<NewYearBarRect>
}) {
	const progress: SharedValue<number> = useSharedValue(spec.phase)
	const prevTSv = useSharedValue(spec.phase)
	const cycleCountSv = useSharedValue(0)
	const depositedInCycleSv = useSharedValue(false)
	const skipCycleSv = useSharedValue(false)
	const hasStartedSv = useSharedValue(false)

	const canAccumulate = spec.kind !== 'ribbon'
	const effectiveDurationMs = Math.max(
		3000,
		Math.round(spec.durationMs / speedMultiplier),
	)

	useEffect(() => {
		if (!active) {
			cancelAnimation(progress)
			hasStartedSv.set(false)
			return
		}

		if (!hasStartedSv.get()) {
			const initialY = -28 + spec.phase * (screenHeight + 56)
			const initialBottom = initialY + spec.size * 0.72
			const rect = barRectSv.get()
			const startsBelow = rect.active && initialBottom > rect.top + 3

			depositedInCycleSv.set(false)
			skipCycleSv.set(startsBelow)
			prevTSv.set(spec.phase)
			progress.set(spec.phase)
			hasStartedSv.set(true)
			progress.set(
				withRepeat(
					withTiming(spec.phase + 1, {
						duration: effectiveDurationMs,
						easing: Easing.linear,
					}),
					-1,
					false,
				),
			)
		} else {
			const cur = progress.get()
			const curT = Number.isFinite(cur) ? cur - Math.floor(cur) : spec.phase
			cancelAnimation(progress)
			progress.set(curT)
			prevTSv.set(curT)
			progress.set(
				withRepeat(
					withTiming(curT + 1, {
						duration: effectiveDurationMs,
						easing: Easing.linear,
					}),
					-1,
					false,
				),
			)
		}

		return () => cancelAnimation(progress)
	}, [
		active,
		barRectSv,
		depositedInCycleSv,
		effectiveDurationMs,
		hasStartedSv,
		prevTSv,
		progress,
		screenHeight,
		skipCycleSv,
		spec.phase,
		spec.size,
	])

	useAnimatedReaction(
		() => {
			'worklet'
			const raw = progress.value
			return raw - Math.floor(raw)
		},
		(t) => {
			'worklet'
			const prevT = prevTSv.value
			prevTSv.set(t)

			if (t < prevT - 0.3) {
				cycleCountSv.set(cycleCountSv.value + 1)
				depositedInCycleSv.set(false)
				skipCycleSv.set(false)
				return
			}

			if (!canAccumulate || depositedInCycleSv.value || skipCycleSv.value) {
				return
			}

			const rect = barRectSv.value
			if (!rect.active || rect.right <= rect.left) return

			const fallDistance = screenHeight + 56
			const centerX = computeFallCenterX(
				spec.xRatio,
				cycleCountSv.value,
				t,
				spec.swayFreq,
				spec.swayPhase,
				spec.swayAmp,
				screenWidth,
			)
			if (centerX < rect.left || centerX > rect.right) return

			const u = (centerX - rect.left) / (rect.right - rect.left)
			const contactY = rect.top
			const bottom = -28 + t * fallDistance + spec.size * 0.72
			const prevBottom = -28 + prevT * fallDistance + spec.size * 0.72

			if (prevBottom < contactY - 1 && bottom >= contactY - 1) {
				depositedInCycleSv.set(true)
				scheduleOnRN(
					depositNewYearPieceAt,
					u,
					spec.kind as NewYearPieceKind,
					spec.size,
				)
			}
		},
		[
			barRectSv,
			canAccumulate,
			cycleCountSv,
			depositedInCycleSv,
			prevTSv,
			screenHeight,
			screenWidth,
			skipCycleSv,
			spec.kind,
			spec.size,
			spec.swayAmp,
			spec.swayFreq,
			spec.swayPhase,
			spec.xRatio,
		],
	)

	const maxOpacity = isDark ? spec.opacityDark : spec.opacityLight
	const fillColor = isDark ? spec.colorDark : spec.colorLight

	const animStyle = useAnimatedStyle(() => {
		const raw = progress.value
		const t = raw - Math.floor(raw)
		const fallDistance = screenHeight + 56
		const y = -28 + t * fallDistance
		const centerX = computeFallCenterX(
			spec.xRatio,
			cycleCountSv.value,
			t,
			spec.swayFreq,
			spec.swayPhase,
			spec.swayAmp,
			screenWidth,
		)
		const translateX = centerX - spec.size * 0.5
		const fadeIn = Math.min(1, t / 0.08)
		const fadeOut = Math.min(1, (1 - t) / 0.14)
		let finalOpacity = maxOpacity * fadeIn * fadeOut
		let drawY = y
		let scale = 1

		if (canAccumulate && !skipCycleSv.value) {
			const rect = barRectSv.value
			if (
				rect.active &&
				rect.right > rect.left &&
				centerX >= rect.left &&
				centerX <= rect.right
			) {
				const contactY = rect.top
				const bottom = y + spec.size * 0.72
				if (
					bottom >= contactY + 2 ||
					(depositedInCycleSv.value && bottom >= contactY - 1)
				) {
					return { opacity: 0 }
				}
				if (bottom > contactY - 6) {
					const absorb = Math.max(0, Math.min(1, (bottom - (contactY - 6)) / 8))
					drawY = Math.min(y, contactY - spec.size * 0.72 + 1)
					finalOpacity *= 1 - absorb * absorb
					scale = 1 - absorb * 0.16
				}
			}
		}

		return {
			opacity: finalOpacity,
			transform: [
				{ translateX },
				{ translateY: drawY },
				{ rotate: `${t * 300 * spec.spinDir * spec.spinSpeed}deg` },
				{ scale },
			],
		}
	})

	return (
		<Animated.View
			style={[
				styles.itemWrap,
				{ width: spec.size, height: spec.size },
				animStyle,
			]}
		>
			<Svg
				width={spec.size}
				height={spec.size}
				viewBox='0 0 24 24'
			>
				{spec.kind === 'plum' ? (
					<>
						<Path
							d={PLUM_BLOSSOM_PATH}
							fill={fillColor}
						/>
						<Circle
							cx={12}
							cy={12}
							r={2.1}
							fill='#F8D476'
						/>
					</>
				) : spec.kind === 'petal' ? (
					<Path
						d={SINGLE_PETAL_PATH}
						fill={fillColor}
					/>
				) : spec.kind === 'gold' ? (
					<Path
						d={GOLD_FOIL_PATH}
						fill={fillColor}
						stroke='#FFF3C6'
						strokeWidth={0.9}
						strokeOpacity={0.7}
					/>
				) : (
					<Path
						d={SILK_RIBBON_PATH}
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

const OUTER_CHRYS_ANGLES = [
	0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330,
] as const
const INNER_CHRYS_ANGLES = [15, 75, 135, 195, 255, 315] as const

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
	const duration = Math.max(4400, Math.round(spec.cycleMs / speedMultiplier))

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

	const maxOpacity = isDark ? 0.38 : 0.28
	const animStyle = useAnimatedStyle(() => {
		const t = cycle.value
		if (t > 0.36) {
			return { opacity: 0, transform: [{ scale: 0.2 }] }
		}
		const b = t / 0.36
		const easeOut = 1 - (1 - b) ** 2.3
		const fade = b < 0.16 ? b / 0.16 : 1 - (b - 0.16) / 0.84
		return {
			opacity: Math.max(0, maxOpacity * fade),
			transform: [{ translateY: b * 6 }, { scale: 0.16 + 0.84 * easeOut }],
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
				viewBox='0 0 72 72'
			>
				<G>
					{OUTER_CHRYS_ANGLES.map((deg, idx) => {
						const rad = (deg * Math.PI) / 180
						const r1 = idx % 2 === 0 ? 11 : 13
						const r2 = idx % 2 === 0 ? 30 : 24
						const x1 = 36 + Math.cos(rad) * r1
						const y1 = 36 + Math.sin(rad) * r1
						const mx = 36 + Math.cos(rad) * ((r1 + r2) * 0.56)
						const my = 36 + Math.sin(rad) * ((r1 + r2) * 0.56) - 0.8
						const x2 = 36 + Math.cos(rad) * r2
						const y2 = 36 + Math.sin(rad) * r2 + 2.6
						const color =
							idx % 2 === 0 ? spec.primaryColor : spec.secondaryColor
						return (
							<G key={`o-${deg}`}>
								<Path
									d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`}
									stroke={color}
									strokeWidth={idx % 2 === 0 ? 1.45 : 1.1}
									strokeLinecap='round'
									fill='none'
								/>
								<Circle
									cx={x2}
									cy={y2}
									r={idx % 2 === 0 ? 1.65 : 1.25}
									fill={color}
								/>
							</G>
						)
					})}
					{INNER_CHRYS_ANGLES.map((deg) => {
						const rad = (deg * Math.PI) / 180
						const x1 = 36 + Math.cos(rad) * 5
						const y1 = 36 + Math.sin(rad) * 5
						const x2 = 36 + Math.cos(rad) * 14
						const y2 = 36 + Math.sin(rad) * 14 + 0.8
						return (
							<G key={`i-${deg}`}>
								<Path
									d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`}
									stroke='#FFF5DC'
									strokeWidth={1}
									strokeLinecap='round'
								/>
								<Circle
									cx={x2}
									cy={y2}
									r={1.05}
									fill='#FFF5DC'
								/>
							</G>
						)
					})}
					<Circle
						cx={36}
						cy={36}
						r={2.2}
						fill='#FFF9EA'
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
	barRectSv: SharedValue<NewYearBarRect>
}

/**
 * 元旦中国风全局氛围层（纯 UI 线程 Reanimated）：
 * - 24 枚红梅花/梅瓣/鎏金箔片/朱砂丝带飘落，并实时沉积于底栏播放器顶缘
 * - 12 枚闪烁暖金四角星屑
 * - 4 处克制的国风双层菊花微光烟花绽放
 */
export const NewYearAmbientOverlay = memo(function NewYearAmbientOverlay({
	screenWidth,
	screenHeight,
	isDark,
	active,
	speedMultiplier,
	barRectSv,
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
			{FALLING_SPECS.map((spec) => (
				<FallingItem
					key={spec.id}
					spec={spec}
					screenWidth={screenWidth}
					screenHeight={screenHeight}
					isDark={isDark}
					active={active}
					speedMultiplier={speedMultiplier}
					barRectSv={barRectSv}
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
