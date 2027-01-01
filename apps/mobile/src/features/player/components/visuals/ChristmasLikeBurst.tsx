import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	Easing,
	interpolate,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'

import type { ActiveFestivalThemeId } from '@/types/core/appStore'

interface BurstParticleSpec {
	id: string
	kind: 'sparkle' | 'dot' | 'snowflake'
	angleRad: number
	distance: number
	size: number
	color: string
	spinDeg: number
}

const SPARKLE_PATH =
	'M12 1.5 L14.1 9.9 L22.5 12 L14.1 14.1 L12 22.5 L9.9 14.1 L1.5 12 L9.9 9.9 Z'
const MINI_SNOW_PATH =
	'M12 2V22 M2 12H22 M4.93 4.93L19.07 19.07 M19.07 4.93L4.93 19.07'

const BURST_PARTICLES: readonly BurstParticleSpec[] = [
	{
		id: 'sp-0',
		kind: 'sparkle',
		angleRad: -Math.PI * 0.78,
		distance: 34,
		size: 11,
		color: '#FFF7E4',
		spinDeg: 65,
	},
	{
		id: 'sp-1',
		kind: 'sparkle',
		angleRad: -Math.PI * 0.25,
		distance: 36,
		size: 10,
		color: '#F5D58E',
		spinDeg: -70,
	},
	{
		id: 'sp-2',
		kind: 'sparkle',
		angleRad: Math.PI * 0.18,
		distance: 32,
		size: 9,
		color: '#FFF7E4',
		spinDeg: 55,
	},
	{
		id: 'sp-3',
		kind: 'sparkle',
		angleRad: Math.PI * 0.72,
		distance: 33,
		size: 9.5,
		color: '#F5D58E',
		spinDeg: -50,
	},
	{
		id: 'dot-0',
		kind: 'dot',
		angleRad: -Math.PI * 0.5,
		distance: 30,
		size: 5,
		color: '#FFE8B3',
		spinDeg: 0,
	},
	{
		id: 'dot-1',
		kind: 'dot',
		angleRad: -Math.PI * 0.02,
		distance: 28,
		size: 4.5,
		color: '#E8B968',
		spinDeg: 0,
	},
	{
		id: 'dot-2',
		kind: 'dot',
		angleRad: Math.PI * 0.48,
		distance: 29,
		size: 4.5,
		color: '#FFE8B3',
		spinDeg: 0,
	},
	{
		id: 'sn-0',
		kind: 'snowflake',
		angleRad: -Math.PI * 0.96,
		distance: 35,
		size: 11,
		color: '#FFFDF7',
		spinDeg: 110,
	},
	{
		id: 'sn-1',
		kind: 'snowflake',
		angleRad: -Math.PI * 0.42,
		distance: 40,
		size: 10,
		color: '#F7DFAC',
		spinDeg: -95,
	},
	{
		id: 'sn-2',
		kind: 'snowflake',
		angleRad: Math.PI * 0.92,
		distance: 31,
		size: 9.5,
		color: '#FFFDF7',
		spinDeg: 85,
	},
]

const NEWYEAR_BURST_PARTICLES: readonly BurstParticleSpec[] = [
	{
		id: 'ny-sp-0',
		kind: 'sparkle',
		angleRad: -Math.PI * 0.78,
		distance: 35,
		size: 11.5,
		color: '#FFD262',
		spinDeg: 65,
	},
	{
		id: 'ny-sp-1',
		kind: 'sparkle',
		angleRad: -Math.PI * 0.24,
		distance: 36,
		size: 10.5,
		color: '#FFF8E6',
		spinDeg: -70,
	},
	{
		id: 'ny-sp-2',
		kind: 'sparkle',
		angleRad: Math.PI * 0.2,
		distance: 33,
		size: 10,
		color: '#E84152',
		spinDeg: 55,
	},
	{
		id: 'ny-sp-3',
		kind: 'sparkle',
		angleRad: Math.PI * 0.74,
		distance: 34,
		size: 10,
		color: '#FFD262',
		spinDeg: -50,
	},
	{
		id: 'ny-dot-0',
		kind: 'dot',
		angleRad: -Math.PI * 0.5,
		distance: 31,
		size: 5.2,
		color: '#E84152',
		spinDeg: 0,
	},
	{
		id: 'ny-dot-1',
		kind: 'dot',
		angleRad: -Math.PI * 0.02,
		distance: 29,
		size: 4.5,
		color: '#FF8C66',
		spinDeg: 0,
	},
	{
		id: 'ny-dot-2',
		kind: 'dot',
		angleRad: Math.PI * 0.5,
		distance: 29,
		size: 4.5,
		color: '#FFD262',
		spinDeg: 0,
	},
	{
		id: 'ny-fw-0',
		kind: 'snowflake',
		angleRad: -Math.PI * 0.96,
		distance: 35,
		size: 11,
		color: '#FF8C66',
		spinDeg: 100,
	},
	{
		id: 'ny-fw-1',
		kind: 'snowflake',
		angleRad: -Math.PI * 0.4,
		distance: 40,
		size: 10.5,
		color: '#FFD262',
		spinDeg: -95,
	},
	{
		id: 'ny-fw-2',
		kind: 'snowflake',
		angleRad: Math.PI * 0.92,
		distance: 32,
		size: 9.5,
		color: '#FFF8E6',
		spinDeg: 85,
	},
]

interface BurstParticleProps {
	spec: BurstParticleSpec
	progress: SharedValue<number>
}

const BurstParticle = memo(function BurstParticle({
	spec,
	progress,
}: BurstParticleProps) {
	const dx = Math.cos(spec.angleRad) * spec.distance
	const dy = Math.sin(spec.angleRad) * spec.distance

	const animatedStyle = useAnimatedStyle(() => {
		'worklet'
		const p = progress.value
		const opacity = interpolate(p, [0, 0.16, 0.72, 1], [0, 1, 0.78, 0])
		const scale = interpolate(p, [0, 0.24, 1], [0.15, 1.08, 0.35])
		const tx = dx * p
		const ty = dy * p - 10 * p
		return {
			opacity,
			transform: [
				{ translateX: tx },
				{ translateY: ty },
				{ scale },
				{ rotate: `${spec.spinDeg * p}deg` },
			],
		}
	}, [dx, dy, progress, spec.spinDeg])

	return (
		<Animated.View
			style={[
				styles.particle,
				{
					width: spec.size,
					height: spec.size,
					marginLeft: -spec.size / 2,
					marginTop: -spec.size / 2,
				},
				animatedStyle,
			]}
		>
			<Svg
				width={spec.size}
				height={spec.size}
				viewBox='0 0 24 24'
			>
				{spec.kind === 'dot' ? (
					<Circle
						cx={12}
						cy={12}
						r={9}
						fill={spec.color}
					/>
				) : spec.kind === 'sparkle' ? (
					<Path
						d={SPARKLE_PATH}
						fill={spec.color}
					/>
				) : (
					<Path
						d={MINI_SNOW_PATH}
						stroke={spec.color}
						strokeWidth={2.4}
						strokeLinecap='round'
						fill='none'
					/>
				)}
			</Svg>
		</Animated.View>
	)
})

interface ChristmasLikeBurstProps {
	enabled: boolean
	theme?: ActiveFestivalThemeId | null
	playSignal: number
}

const ChristmasLikeBurst = memo(function ChristmasLikeBurst({
	enabled,
	theme,
	playSignal,
}: ChristmasLikeBurstProps) {
	const resolvedTheme: ActiveFestivalThemeId | null =
		theme !== undefined ? theme : enabled ? 'christmas' : null
	const active = enabled && resolvedTheme !== null
	const [visible, setVisible] = useState(false)
	const lastHandledSignalRef = useRef(playSignal)
	const progress = useSharedValue(0)

	useEffect(() => {
		if (!active || playSignal <= lastHandledSignalRef.current) {
			lastHandledSignalRef.current = playSignal
			return
		}
		lastHandledSignalRef.current = playSignal

		setVisible(true)
		progress.set(0)
		progress.set(
			withTiming(1, {
				duration: 680,
				easing: Easing.out(Easing.cubic),
			}),
		)

		const hideTimer = setTimeout(() => {
			setVisible(false)
		}, 720)
		return () => {
			clearTimeout(hideTimer)
		}
	}, [active, playSignal, progress])

	if (!visible || !active) return null

	const particles =
		resolvedTheme === 'newyear' ? NEWYEAR_BURST_PARTICLES : BURST_PARTICLES

	return (
		<View
			pointerEvents='none'
			style={styles.overlay}
		>
			{particles.map((spec) => (
				<BurstParticle
					key={spec.id}
					spec={spec}
					progress={progress}
				/>
			))}
		</View>
	)
})

const styles = StyleSheet.create({
	overlay: {
		position: 'absolute',
		left: '50%',
		top: '50%',
		width: 96,
		height: 96,
		marginLeft: -48,
		marginTop: -48,
		zIndex: 12,
	},
	particle: {
		position: 'absolute',
		left: '50%',
		top: '50%',
	},
})

export default ChristmasLikeBurst
