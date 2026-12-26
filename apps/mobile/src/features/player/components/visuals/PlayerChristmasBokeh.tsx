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

import { usePlayerChristmasThemeEnabled } from './playerChristmasTheme'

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

// 避开歌名与控件中心高对比区，模拟虚化的冬夜暖金圣诞树彩灯
const BOKEH_ORBS: readonly BokehOrbSpec[] = [
	{
		id: 'top-left',
		xRatio: 0.14,
		yRatio: 0.16,
		radiusRatio: 0.42,
		periodSec: 7.4,
		phase: 0.2,
		baseDark: 0.095,
		ampDark: 0.055,
		baseLight: 0.065,
		ampLight: 0.04,
		innerColor: 'rgba(245, 216, 155, 0.92)',
		midColor: 'rgba(233, 185, 109, 0.36)',
	},
	{
		id: 'top-right',
		xRatio: 0.88,
		yRatio: 0.12,
		radiusRatio: 0.34,
		periodSec: 8.8,
		phase: 1.9,
		baseDark: 0.085,
		ampDark: 0.05,
		baseLight: 0.06,
		ampLight: 0.035,
		innerColor: 'rgba(255, 243, 214, 0.88)',
		midColor: 'rgba(242, 201, 125, 0.34)',
	},
	{
		id: 'upper-mid-right',
		xRatio: 0.92,
		yRatio: 0.42,
		radiusRatio: 0.32,
		periodSec: 6.4,
		phase: 3.1,
		baseDark: 0.08,
		ampDark: 0.045,
		baseLight: 0.055,
		ampLight: 0.035,
		innerColor: 'rgba(233, 185, 109, 0.9)',
		midColor: 'rgba(217, 155, 82, 0.32)',
	},
	{
		id: 'mid-left',
		xRatio: 0.06,
		yRatio: 0.48,
		radiusRatio: 0.3,
		periodSec: 9.6,
		phase: 4.5,
		baseDark: 0.075,
		ampDark: 0.045,
		baseLight: 0.05,
		ampLight: 0.032,
		innerColor: 'rgba(252, 230, 184, 0.86)',
		midColor: 'rgba(233, 185, 109, 0.3)',
	},
	{
		id: 'bottom-left',
		xRatio: 0.18,
		yRatio: 0.86,
		radiusRatio: 0.38,
		periodSec: 10.2,
		phase: 0.95,
		baseDark: 0.085,
		ampDark: 0.05,
		baseLight: 0.06,
		ampLight: 0.035,
		innerColor: 'rgba(217, 155, 82, 0.9)',
		midColor: 'rgba(233, 185, 109, 0.32)',
	},
	{
		id: 'bottom-right',
		xRatio: 0.84,
		yRatio: 0.82,
		radiusRatio: 0.44,
		periodSec: 7.9,
		phase: 2.6,
		baseDark: 0.09,
		ampDark: 0.055,
		baseLight: 0.06,
		ampLight: 0.038,
		innerColor: 'rgba(242, 201, 125, 0.9)',
		midColor: 'rgba(252, 230, 184, 0.3)',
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
	const enabled = usePlayerChristmasThemeEnabled()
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

	return (
		<Canvas
			style={StyleSheet.absoluteFill}
			pointerEvents='none'
		>
			{BOKEH_ORBS.map((spec) => (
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
				height={height * 0.28}
			>
				<LinearGradient
					start={vec(0, 0)}
					end={vec(0, height * 0.28)}
					colors={[
						isDark ? 'rgba(246, 214, 152, 0.11)' : 'rgba(246, 214, 152, 0.08)',
						'rgba(246, 214, 152, 0)',
					]}
				/>
			</Rect>
			<Rect
				x={0}
				y={height * 0.78}
				width={width}
				height={height * 0.22}
			>
				<LinearGradient
					start={vec(0, height * 0.78)}
					end={vec(0, height)}
					colors={[
						'rgba(232, 184, 102, 0)',
						isDark ? 'rgba(232, 184, 102, 0.08)' : 'rgba(232, 184, 102, 0.05)',
					]}
				/>
			</Rect>
		</Canvas>
	)
})

export default PlayerChristmasBokeh
