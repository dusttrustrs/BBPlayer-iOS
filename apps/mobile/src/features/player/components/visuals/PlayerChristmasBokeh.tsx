import {
	Canvas,
	Circle,
	Group,
	LinearGradient,
	Path,
	RadialGradient,
	Rect,
	vec,
} from '@shopify/react-native-skia'
import { memo, useEffect, useMemo, useState } from 'react'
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

const PLUM_BLOSSOM_UNIT = [
	{ id: 'n', ux: 0, uy: -1 },
	{ id: 'ne', ux: 0.95, uy: -0.31 },
	{ id: 'se', ux: 0.59, uy: 0.81 },
	{ id: 'sw', ux: -0.59, uy: 0.81 },
	{ id: 'nw', ux: -0.95, uy: -0.31 },
] as const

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

const NewYearInkWashBackdrop = memo(function NewYearInkWashBackdrop({
	width,
	height,
	isDark,
}: {
	width: number
	height: number
	isDark: boolean
}) {
	const art = useMemo(() => {
		const w = width
		const h = height
		const m1 = `M 0 ${(h * 0.82).toFixed(1)} C ${(w * 0.14).toFixed(1)} ${(h * 0.72).toFixed(1)}, ${(w * 0.28).toFixed(1)} ${(h * 0.78).toFixed(1)}, ${(w * 0.44).toFixed(1)} ${(h * 0.74).toFixed(1)} C ${(w * 0.62).toFixed(1)} ${(h * 0.69).toFixed(1)}, ${(w * 0.82).toFixed(1)} ${(h * 0.76).toFixed(1)}, ${w.toFixed(1)} ${(h * 0.71).toFixed(1)} L ${w.toFixed(1)} ${h.toFixed(1)} L 0 ${h.toFixed(1)} Z`
		const m2 = `M 0 ${(h * 0.87).toFixed(1)} C ${(w * 0.18).toFixed(1)} ${(h * 0.78).toFixed(1)}, ${(w * 0.34).toFixed(1)} ${(h * 0.84).toFixed(1)}, ${(w * 0.56).toFixed(1)} ${(h * 0.79).toFixed(1)} C ${(w * 0.74).toFixed(1)} ${(h * 0.75).toFixed(1)}, ${(w * 0.88).toFixed(1)} ${(h * 0.83).toFixed(1)}, ${w.toFixed(1)} ${(h * 0.79).toFixed(1)} L ${w.toFixed(1)} ${h.toFixed(1)} L 0 ${h.toFixed(1)} Z`
		const m3 = `M 0 ${(h * 0.92).toFixed(1)} C ${(w * 0.2).toFixed(1)} ${(h * 0.86).toFixed(1)}, ${(w * 0.42).toFixed(1)} ${(h * 0.91).toFixed(1)}, ${(w * 0.66).toFixed(1)} ${(h * 0.86).toFixed(1)} C ${(w * 0.82).toFixed(1)} ${(h * 0.83).toFixed(1)}, ${(w * 0.94).toFixed(1)} ${(h * 0.88).toFixed(1)}, ${w.toFixed(1)} ${(h * 0.86).toFixed(1)} L ${w.toFixed(1)} ${h.toFixed(1)} L 0 ${h.toFixed(1)} Z`

		const bx0 = w + 8
		const by0 = h * 0.08
		const mainBranch = `M ${bx0.toFixed(1)} ${by0.toFixed(1)} C ${(w * 0.84).toFixed(1)} ${(h * 0.11).toFixed(1)}, ${(w * 0.74).toFixed(1)} ${(h * 0.17).toFixed(1)}, ${(w * 0.63).toFixed(1)} ${(h * 0.19).toFixed(1)}`
		const twig1 = `M ${(w * 0.86).toFixed(1)} ${(h * 0.12).toFixed(1)} C ${(w * 0.81).toFixed(1)} ${(h * 0.17).toFixed(1)}, ${(w * 0.77).toFixed(1)} ${(h * 0.21).toFixed(1)}, ${(w * 0.74).toFixed(1)} ${(h * 0.24).toFixed(1)}`
		const twig2 = `M ${(w * 0.75).toFixed(1)} ${(h * 0.165).toFixed(1)} C ${(w * 0.72).toFixed(1)} ${(h * 0.13).toFixed(1)}, ${(w * 0.68).toFixed(1)} ${(h * 0.115).toFixed(1)}, ${(w * 0.65).toFixed(1)} ${(h * 0.105).toFixed(1)}`

		const cloudLeft = `M ${(w * 0.02).toFixed(1)} ${(h * 0.16).toFixed(1)} C ${(w * 0.08).toFixed(1)} ${(h * 0.135).toFixed(1)}, ${(w * 0.15).toFixed(1)} ${(h * 0.14).toFixed(1)}, ${(w * 0.19).toFixed(1)} ${(h * 0.158).toFixed(1)} C ${(w * 0.24).toFixed(1)} ${(h * 0.138).toFixed(1)}, ${(w * 0.3).toFixed(1)} ${(h * 0.148).toFixed(1)}, ${(w * 0.34).toFixed(1)} ${(h * 0.165).toFixed(1)}`

		const blossoms = [
			{ id: 'tip', x: w * 0.64, y: h * 0.188, r: 6.2 },
			{ id: 'low', x: w * 0.74, y: h * 0.236, r: 5.4 },
			{ id: 'high', x: w * 0.66, y: h * 0.112, r: 4.8 },
			{ id: 'mid', x: w * 0.81, y: h * 0.136, r: 5.6 },
		]

		const sealX = w * 0.885
		const sealY = h * 0.745
		const sealSize = 18

		return {
			m1,
			m2,
			m3,
			mainBranch,
			twig1,
			twig2,
			cloudLeft,
			blossoms,
			sealX,
			sealY,
			sealSize,
		}
	}, [height, width])

	const inkTop1 = isDark ? 'rgba(18, 12, 14, 0.26)' : 'rgba(66, 56, 54, 0.085)'
	const inkTop2 = isDark ? 'rgba(14, 10, 12, 0.32)' : 'rgba(54, 46, 44, 0.115)'
	const inkTop3 = isDark ? 'rgba(10, 8, 10, 0.38)' : 'rgba(42, 36, 36, 0.14)'
	const ridgeGlow = isDark
		? 'rgba(240, 188, 92, 0.08)'
		: 'rgba(216, 74, 82, 0.08)'
	const branchColor = isDark
		? 'rgba(26, 18, 20, 0.56)'
		: 'rgba(46, 38, 36, 0.26)'
	const plumColor = isDark
		? 'rgba(222, 54, 68, 0.34)'
		: 'rgba(198, 40, 56, 0.28)'
	const stamenColor = isDark
		? 'rgba(248, 212, 124, 0.48)'
		: 'rgba(216, 152, 42, 0.45)'
	const cloudColor = isDark
		? 'rgba(248, 216, 142, 0.16)'
		: 'rgba(92, 74, 68, 0.14)'
	const sealColor = isDark
		? 'rgba(218, 52, 66, 0.26)'
		: 'rgba(194, 38, 52, 0.24)'

	return (
		<Group>
			{/* 三叠水墨远山与极淡暖金雾晕 */}
			<Path path={art.m1}>
				<LinearGradient
					start={vec(0, height * 0.7)}
					end={vec(0, height)}
					colors={[ridgeGlow, inkTop1, 'rgba(0,0,0,0)']}
					positions={[0, 0.22, 1]}
				/>
			</Path>
			<Path path={art.m2}>
				<LinearGradient
					start={vec(0, height * 0.75)}
					end={vec(0, height)}
					colors={[inkTop2, 'rgba(0,0,0,0.06)']}
				/>
			</Path>
			<Path path={art.m3}>
				<LinearGradient
					start={vec(0, height * 0.84)}
					end={vec(0, height)}
					colors={[inkTop3, 'rgba(0,0,0,0.12)']}
				/>
			</Path>

			{/* 左上水墨祥云微迹 */}
			<Path
				path={art.cloudLeft}
				style='stroke'
				strokeWidth={1.3}
				strokeCap='round'
				color={cloudColor}
			/>

			{/* 右上角水墨红梅斜枝 */}
			<Path
				path={art.mainBranch}
				style='stroke'
				strokeWidth={3.1}
				strokeCap='round'
				color={branchColor}
			/>
			<Path
				path={art.twig1}
				style='stroke'
				strokeWidth={1.7}
				strokeCap='round'
				color={branchColor}
			/>
			<Path
				path={art.twig2}
				style='stroke'
				strokeWidth={1.4}
				strokeCap='round'
				color={branchColor}
			/>
			{art.blossoms.map((b) => (
				<Group key={`ny-ink-b-${b.id}`}>
					{PLUM_BLOSSOM_UNIT.map((petal) => (
						<Circle
							key={`p-${b.id}-${petal.id}`}
							cx={b.x + petal.ux * b.r * 0.62}
							cy={b.y + petal.uy * b.r * 0.62}
							r={b.r * 0.48}
							color={plumColor}
						/>
					))}
					<Circle
						cx={b.x}
						cy={b.y}
						r={b.r * 0.24}
						color={stamenColor}
					/>
				</Group>
			))}

			{/* 山雾右隅极克制朱砂方印轮廓 */}
			<Rect
				x={art.sealX}
				y={art.sealY}
				width={art.sealSize}
				height={art.sealSize}
				style='stroke'
				strokeWidth={1.2}
				color={sealColor}
			/>
			<Rect
				x={art.sealX + 4}
				y={art.sealY + 4}
				width={art.sealSize - 8}
				height={art.sealSize - 8}
				style='stroke'
				strokeWidth={0.9}
				color={sealColor}
			/>
		</Group>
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
	const isNewYear = festivalTheme === 'newyear'
	const orbs = isNewYear ? NEWYEAR_BOKEH_ORBS : BOKEH_ORBS
	const topWashStart = isNewYear
		? isDark
			? 'rgba(226, 72, 82, 0.038)'
			: 'rgba(226, 72, 82, 0.024)'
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
			{isNewYear && (
				<NewYearInkWashBackdrop
					width={width}
					height={height}
					isDark={isDark}
				/>
			)}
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
