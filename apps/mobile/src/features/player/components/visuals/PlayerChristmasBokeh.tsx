import {
	Canvas,
	Circle,
	LinearGradient,
	RadialGradient,
	Rect,
	vec,
} from '@shopify/react-native-skia'
import { memo, useEffect, useState } from 'react'
import { AppState, StyleSheet } from 'react-native'
import {
	useDerivedValue,
	useFrameCallback,
	useReducedMotion,
	useSharedValue,
	type SharedValue,
} from 'react-native-reanimated'

import { usePlayerFestivalTheme } from './playerChristmasTheme'

interface BokehOrbSpec {
	id: string
	xRatio: number
	yRatio: number
	radiusRatio: number
	periodSec: number
	phase: number
	baseDark: number
	ampDark: number
	baseLight: number
	ampLight: number
	innerColor: string
	midColor: string
}

// 克制的角落冬夜暖意微染，避免播放器光污染
const BOKEH_ORBS: readonly BokehOrbSpec[] = [
	{
		id: 'top-left',
		xRatio: 0.12,
		yRatio: 0.14,
		radiusRatio: 0.4,
		periodSec: 8.6,
		phase: 0.2,
		baseDark: 0.028,
		ampDark: 0.011,
		baseLight: 0.018,
		ampLight: 0.008,
		innerColor: 'rgba(246, 224, 178, 0.75)',
		midColor: 'rgba(232, 196, 130, 0.22)',
	},
	{
		id: 'top-right',
		xRatio: 0.88,
		yRatio: 0.12,
		radiusRatio: 0.34,
		periodSec: 9.8,
		phase: 2.1,
		baseDark: 0.025,
		ampDark: 0.01,
		baseLight: 0.016,
		ampLight: 0.008,
		innerColor: 'rgba(246, 224, 178, 0.75)',
		midColor: 'rgba(232, 196, 130, 0.22)',
	},
	{
		id: 'bottom-right',
		xRatio: 0.86,
		yRatio: 0.88,
		radiusRatio: 0.42,
		periodSec: 10.4,
		phase: 4.0,
		baseDark: 0.03,
		ampDark: 0.012,
		baseLight: 0.02,
		ampLight: 0.008,
		innerColor: 'rgba(246, 224, 178, 0.75)',
		midColor: 'rgba(232, 196, 130, 0.22)',
	},
]

// 元旦主题：克制的朱砂绯红与流金琥珀角落暖染（零光污染）
const NEWYEAR_BOKEH_ORBS: readonly BokehOrbSpec[] = [
	{
		id: 'ny-top-left',
		xRatio: 0.1,
		yRatio: 0.12,
		radiusRatio: 0.42,
		periodSec: 9.2,
		phase: 0.4,
		baseDark: 0.03,
		ampDark: 0.01,
		baseLight: 0.02,
		ampLight: 0.007,
		innerColor: 'rgba(226, 61, 75, 0.68)',
		midColor: 'rgba(242, 184, 84, 0.18)',
	},
	{
		id: 'ny-top-right',
		xRatio: 0.9,
		yRatio: 0.14,
		radiusRatio: 0.36,
		periodSec: 10.2,
		phase: 2.3,
		baseDark: 0.026,
		ampDark: 0.009,
		baseLight: 0.016,
		ampLight: 0.006,
		innerColor: 'rgba(248, 217, 128, 0.72)',
		midColor: 'rgba(218, 68, 80, 0.16)',
	},
	{
		id: 'ny-bottom-right',
		xRatio: 0.86,
		yRatio: 0.9,
		radiusRatio: 0.42,
		periodSec: 11.0,
		phase: 4.1,
		baseDark: 0.028,
		ampDark: 0.01,
		baseLight: 0.018,
		ampLight: 0.007,
		innerColor: 'rgba(226, 61, 75, 0.62)',
		midColor: 'rgba(248, 217, 128, 0.18)',
	},
]

const UPDATE_INTERVAL_MS = 45
const TWO_PI = Math.PI * 2
const CLOCK_WRAP_SEC = 3600

interface BokehOrbProps {
	spec: BokehOrbSpec
	width: number
	height: number
	shortSide: number
	isDark: boolean
	clockSec: SharedValue<number>
}

const BokehOrb = memo(function BokehOrb({
	spec,
	width,
	height,
	shortSide,
	isDark,
	clockSec,
}: BokehOrbProps) {
	const cx = spec.xRatio * width
	const cy = spec.yRatio * height
	const r = spec.radiusRatio * shortSide
	const base = isDark ? spec.baseDark : spec.baseLight
	const amp = isDark ? spec.ampDark : spec.ampLight
	const freq = TWO_PI / spec.periodSec

	const opacity = useDerivedValue(() => {
		'worklet'
		return Math.max(
			0,
			base + amp * Math.sin(clockSec.value * freq + spec.phase),
		)
	}, [amp, base, clockSec, freq, spec.phase])

	return (
		<Circle
			cx={cx}
			cy={cy}
			r={r}
			opacity={opacity}
		>
			<RadialGradient
				c={vec(cx, cy)}
				r={r}
				colors={[spec.innerColor, spec.midColor, 'rgba(255, 232, 180, 0)']}
				positions={[0, 0.48, 1]}
			/>
		</Circle>
	)
})

interface PlayerChristmasBokehProps {
	width: number
	height: number
	active: boolean
	isDark: boolean
}

const PlayerChristmasBokeh = memo(function PlayerChristmasBokeh({
	width,
	height,
	active,
	isDark,
}: PlayerChristmasBokehProps) {
	const festivalTheme = usePlayerFestivalTheme()
	const enabled = festivalTheme !== null
	const reduceMotion = useReducedMotion()
	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)
	const clockSec = useSharedValue(0)
	const accumMs = useSharedValue(0)

	useEffect(() => {
		const sub = AppState.addEventListener('change', (state) => {
			setIsForeground(state === 'active')
		})
		return () => sub.remove()
	}, [])

	const shouldAnimate = enabled && active && isForeground && !reduceMotion

	const frameCallback = useFrameCallback((frameInfo) => {
		'worklet'
		const dtMs = frameInfo.timeSincePreviousFrame ?? 16.6
		const nextAccum = accumMs.value + dtMs
		if (nextAccum < UPDATE_INTERVAL_MS) {
			accumMs.set(nextAccum)
			return
		}
		accumMs.set(0)
		const next = clockSec.value + nextAccum / 1000
		clockSec.set(next >= CLOCK_WRAP_SEC ? next - CLOCK_WRAP_SEC : next)
	}, false)

	useEffect(() => {
		frameCallback.setActive(shouldAnimate)
		return () => {
			frameCallback.setActive(false)
		}
	}, [frameCallback, shouldAnimate])

	if (!enabled || width <= 0 || height <= 0) {
		return null
	}

	const shortSide = Math.min(width, height)
	const orbs = festivalTheme === 'newyear' ? NEWYEAR_BOKEH_ORBS : BOKEH_ORBS
	const topWashStart =
		festivalTheme === 'newyear'
			? isDark
				? 'rgba(226, 72, 82, 0.035)'
				: 'rgba(226, 72, 82, 0.022)'
			: isDark
				? 'rgba(246, 220, 168, 0.035)'
				: 'rgba(246, 220, 168, 0.02)'

	return (
		<Canvas
			style={StyleSheet.absoluteFill}
			pointerEvents='none'
		>
			{orbs.map((spec) => (
				<BokehOrb
					key={spec.id}
					spec={spec}
					width={width}
					height={height}
					shortSide={shortSide}
					isDark={isDark}
					clockSec={clockSec}
				/>
			))}
			<Rect
				x={0}
				y={0}
				width={width}
				height={height * 0.2}
			>
				<LinearGradient
					start={vec(0, 0)}
					end={vec(0, height * 0.2)}
					colors={[topWashStart, 'rgba(246, 220, 168, 0)']}
				/>
			</Rect>
		</Canvas>
	)
})

export default PlayerChristmasBokeh
