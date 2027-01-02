import { Orpheus, SPECTRUM_SIZE } from '@bbplayer/orpheus'
import {
	BlurMask,
	Canvas,
	Circle,
	Group,
	LinearGradient,
	Mask,
	Path,
	Rect,
	Skia,
	SweepGradient,
	vec,
} from '@shopify/react-native-skia'
import { memo, useEffect, useRef, useState } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import {
	useDerivedValue,
	useReducedMotion,
	useSharedValue,
} from 'react-native-reanimated'
import Svg, {
	Circle as SvgCircle,
	G,
	Line,
	Path as SvgPath,
} from 'react-native-svg'

import type { ActiveFestivalThemeId } from '@/types/core/appStore'

import {
	PLAYER_CHRISTMAS_GOLD,
	PLAYER_NEWYEAR_PALETTE,
} from './playerChristmasTheme'

interface SpectrumVisualizerProps {
	isPlaying: boolean
	color?: string
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
	christmasTheme?: boolean
	festivalTheme?: ActiveFestivalThemeId | null
}

interface HarmonicWaveVisualizerProps {
	isPlaying: boolean
	color?: string
	secondaryColor?: string
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
	christmasTheme?: boolean
	festivalTheme?: ActiveFestivalThemeId | null
}

const BAR_COUNT = 60
const HALF_BAR_COUNT = BAR_COUNT / 2
const MAX_BAR_HEIGHT = 36
const SMOOTHING_FACTOR = 0.3
const GAP = 4
export const SPECTRUM_CANVAS_PADDING = MAX_BAR_HEIGHT + GAP + 4

// 原生全圆频谱：预计算严格递增的音乐频段查找表（聚焦 43 Hz ~ 8.5 kHz 核心能量区，配合高频倾斜补偿使全圆频谱均衡跃动）
const MIN_MUSICAL_BIN = 1
const MAX_MUSICAL_BIN = Math.max(
	MIN_MUSICAL_BIN + HALF_BAR_COUNT,
	Math.min(SPECTRUM_SIZE - 1, Math.floor(SPECTRUM_SIZE * 0.36)),
)
const LINEAR_SPAN = HALF_BAR_COUNT
const CURVE_SPAN = Math.max(1, MAX_MUSICAL_BIN - MIN_MUSICAL_BIN - LINEAR_SPAN)

const mapBandIndexToBin = (idx: number) => {
	const t = idx / HALF_BAR_COUNT
	return Math.min(
		MAX_MUSICAL_BIN,
		Math.round(MIN_MUSICAL_BIN + idx + CURVE_SPAN * Math.pow(t, 2.2)),
	)
}

const NATIVE_SPECTRUM_BANDS = Array.from({ length: HALF_BAR_COUNT }, (_, i) => {
	const t = i / (HALF_BAR_COUNT - 1)
	const startBin = Math.min(MAX_MUSICAL_BIN - 1, mapBandIndexToBin(i))
	const endBin = Math.max(startBin + 1, mapBandIndexToBin(i + 1))
	const trebleTiltDb = t * 14
	return { startBin, endBin, trebleTiltDb }
})

// 环形谐波声波：预计算 360° 采样角与单位圆方向向量，保证闭环无缝平滑
const WAVE_RING_POINTS = 96
const WAVE_RING_ANGLES = Array.from(
	{ length: WAVE_RING_POINTS },
	(_, i) => (i / WAVE_RING_POINTS) * Math.PI * 2 - Math.PI / 2,
)
const WAVE_RING_COS = WAVE_RING_ANGLES.map((a) => Math.cos(a))
const WAVE_RING_SIN = WAVE_RING_ANGLES.map((a) => Math.sin(a))

const HALO_SWEEP_COLORS = [...PLAYER_CHRISTMAS_GOLD.haloSweepColors]
const WAVE_SWEEP_COLORS = [...PLAYER_CHRISTMAS_GOLD.waveSweepColors]
const WAVE_SWEEP_COLORS_REV = PLAYER_CHRISTMAS_GOLD.waveSweepColors.toReversed()
const NY_HALO_SWEEP_COLORS = [...PLAYER_NEWYEAR_PALETTE.haloSweepColors]
const NY_WAVE_SWEEP_COLORS = [...PLAYER_NEWYEAR_PALETTE.waveSweepColors]
const NY_WAVE_SWEEP_COLORS_REV =
	PLAYER_NEWYEAR_PALETTE.waveSweepColors.toReversed()

type WaveRingIndex = 0 | 1 | 2

function sampleBandEnergy(
	rawData: Float32Array,
	startBin: number,
	endBin: number,
	gainDb: number,
): number {
	let sum = 0
	let peak = 0
	let count = 0
	for (let j = startBin; j < endBin && j < SPECTRUM_SIZE; j++) {
		const s = rawData[j]
		sum += s
		if (s > peak) peak = s
		count++
	}
	if (count === 0) return 0
	const magnitude = peak * 0.65 + (sum / count) * 0.35
	const db = 20 * Math.log10(magnitude + 0.0001) + gainDb
	const norm = (db + 62) / 54
	if (norm <= 0) return 0
	if (norm >= 1) return 1
	return Math.pow(norm, 0.9)
}

function smoothWaveStep(curr: number, target: number): number {
	const alpha = target > curr ? 0.34 : 0.14
	return curr + (target - curr) * alpha
}

/**
 * 与波浪圆环完全共用的单角半径计算函数
 */
function computeHarmonicWaveRadiusAtAngle(
	theta: number,
	baseRadius: number,
	minRadius: number,
	maxWaveAmp: number,
	amp1: number,
	amp2: number,
	amp3: number,
	harm1: number,
	harm2: number,
	harm3: number,
	phase1: number,
	phase2: number,
	phase3: number,
	envelopePhase: number,
): number {
	'worklet'
	const envWave = Math.pow(Math.abs(Math.sin(theta - envelopePhase)), 1.85)
	const envelope = 0.44 + 0.56 * envWave
	const harmonic =
		amp1 * Math.sin(harm1 * theta - phase1) +
		amp2 * Math.sin(harm2 * theta + phase2) +
		amp3 * Math.sin(harm3 * theta - phase3)
	const radialOffset = envelope * maxWaveAmp * (0.48 + 0.52 * harmonic)
	return Math.max(minRadius, baseRadius + radialOffset)
}

/**
 * 单一数据源：计算指定谐波圆环第 sampleIdx 个采样点的绝对坐标
 */
function getRingPoint(
	ringIndex: WaveRingIndex,
	sampleIdx: number,
	center: number,
	minRadius: number,
	maxBarHeight: number,
	p: Float32Array,
	christmasTheme: boolean,
): { x: number; y: number } {
	'worklet'
	const theta = WAVE_RING_ANGLES[sampleIdx]
	const bass = christmasTheme ? 0.32 + 0.68 * p[0] : p[0]
	const mid = christmasTheme ? 0.28 + 0.72 * p[1] : p[1]
	const treble = christmasTheme ? 0.24 + 0.76 * p[2] : p[2]

	let r: number
	if (ringIndex === 0) {
		const energy = Math.min(1, bass * 0.55 + mid * 0.3 + treble * 0.15)
		r = computeHarmonicWaveRadiusAtAngle(
			theta,
			minRadius + energy * maxBarHeight * 0.16,
			minRadius,
			maxBarHeight * 0.82 * energy,
			0.56 * bass + 0.14 * mid,
			0.3 * mid + 0.08 * bass,
			0.16 * treble + 0.06 * mid,
			3,
			5,
			8,
			p[3],
			p[4],
			p[5],
			p[6],
		)
	} else if (ringIndex === 1) {
		const energy = Math.min(1, bass * 0.4 + mid * 0.42 + treble * 0.18)
		r = computeHarmonicWaveRadiusAtAngle(
			theta,
			minRadius + energy * maxBarHeight * 0.12,
			minRadius,
			maxBarHeight * 0.68 * energy,
			0.5 * mid + 0.16 * bass,
			0.32 * bass + 0.1 * treble,
			0.18 * treble + 0.06 * mid,
			2,
			4,
			7,
			-p[3] * 0.82 + 1.15,
			-p[4] * 1.08 + 0.4,
			p[5] * 0.88 + 2.0,
			-p[6] * 0.75 + 1.05,
		)
	} else {
		const energy = Math.min(1, bass * 0.35 + mid * 0.35 + treble * 0.3)
		r = computeHarmonicWaveRadiusAtAngle(
			theta,
			minRadius + energy * maxBarHeight * 0.08,
			minRadius,
			maxBarHeight * 0.52 * energy,
			0.48 * bass + 0.12 * treble,
			0.32 * mid + 0.08 * bass,
			0.2 * treble,
			2,
			3,
			6,
			p[3] * 0.62 + 2.35,
			p[4] * 0.78 + 1.4,
			-p[5] * 1.12 + 0.6,
			p[6] * 0.55 + 2.1,
		)
	}

	if (christmasTheme) {
		r = Math.min(minRadius + maxBarHeight * 0.94, Math.max(minRadius, r))
	}

	return {
		x: center + r * WAVE_RING_COS[sampleIdx],
		y: center + r * WAVE_RING_SIN[sampleIdx],
	}
}

function buildCircularHarmonicWavePath(
	ringIndex: WaveRingIndex,
	center: number,
	minRadius: number,
	maxBarHeight: number,
	p: Float32Array,
	christmasTheme: boolean,
) {
	'worklet'
	const n = WAVE_RING_POINTS
	const xs = new Array<number>(n)
	const ys = new Array<number>(n)

	for (let i = 0; i < n; i++) {
		const pt = getRingPoint(
			ringIndex,
			i,
			center,
			minRadius,
			maxBarHeight,
			p,
			christmasTheme,
		)
		xs[i] = pt.x
		ys[i] = pt.y
	}

	const builder = Skia.PathBuilder.Make()
	const startMidX = (xs[n - 1] + xs[0]) * 0.5
	const startMidY = (ys[n - 1] + ys[0]) * 0.5
	builder.moveTo(startMidX, startMidY)

	for (let i = 0; i < n; i++) {
		const next = (i + 1) % n
		const midX = (xs[i] + xs[next]) * 0.5
		const midY = (ys[i] + ys[next]) * 0.5
		builder.quadTo(xs[i], ys[i], midX, midY)
	}

	builder.close()
	return builder.build()
}

function FineSnowflakeGlyph({
	r,
	color,
	opacity,
	strokeWidth = 1,
}: {
	r: number
	color: string
	opacity: number
	strokeWidth?: number
}) {
	const branch = r * 0.44
	const angles = [0, 60, 120]
	return (
		<G opacity={opacity}>
			{angles.map((deg) => {
				const rad = (deg * Math.PI) / 180
				const dx = Math.cos(rad) * r
				const dy = Math.sin(rad) * r
				const px = -Math.sin(rad) * branch * 0.52
				const py = Math.cos(rad) * branch * 0.52
				const mx = Math.cos(rad) * r * 0.58
				const my = Math.sin(rad) * r * 0.58
				return (
					<G key={deg}>
						<Line
							x1={-dx}
							y1={-dy}
							x2={dx}
							y2={dy}
							stroke={color}
							strokeWidth={strokeWidth}
							strokeLinecap='round'
						/>
						<Line
							x1={mx}
							y1={my}
							x2={mx + Math.cos(rad) * branch * 0.5 + px}
							y2={my + Math.sin(rad) * branch * 0.5 + py}
							stroke={color}
							strokeWidth={strokeWidth * 0.78}
							strokeLinecap='round'
						/>
						<Line
							x1={mx}
							y1={my}
							x2={mx + Math.cos(rad) * branch * 0.5 - px}
							y2={my + Math.sin(rad) * branch * 0.5 - py}
							stroke={color}
							strokeWidth={strokeWidth * 0.78}
							strokeLinecap='round'
						/>
						<Line
							x1={-mx}
							y1={-my}
							x2={-mx - Math.cos(rad) * branch * 0.5 + px}
							y2={-my - Math.sin(rad) * branch * 0.5 + py}
							stroke={color}
							strokeWidth={strokeWidth * 0.78}
							strokeLinecap='round'
						/>
						<Line
							x1={-mx}
							y1={-my}
							x2={-mx - Math.cos(rad) * branch * 0.5 - px}
							y2={-my - Math.sin(rad) * branch * 0.5 - py}
							stroke={color}
							strokeWidth={strokeWidth * 0.78}
							strokeLinecap='round'
						/>
					</G>
				)
			})}
		</G>
	)
}

function FireworkStarGlyph({
	r,
	color,
	opacity,
	strokeWidth = 1.05,
}: {
	r: number
	color: string
	opacity: number
	strokeWidth?: number
}) {
	return (
		<G opacity={opacity}>
			<Line
				x1={0}
				y1={-r}
				x2={0}
				y2={r}
				stroke={color}
				strokeWidth={strokeWidth}
				strokeLinecap='round'
			/>
			<Line
				x1={-r}
				y1={0}
				x2={r}
				y2={0}
				stroke={color}
				strokeWidth={strokeWidth}
				strokeLinecap='round'
			/>
			<Line
				x1={-r * 0.52}
				y1={-r * 0.52}
				x2={r * 0.52}
				y2={r * 0.52}
				stroke='#FFF6E2'
				strokeWidth={strokeWidth * 0.78}
				strokeLinecap='round'
			/>
			<Line
				x1={r * 0.52}
				y1={-r * 0.52}
				x2={-r * 0.52}
				y2={r * 0.52}
				stroke='#FFF6E2'
				strokeWidth={strokeWidth * 0.78}
				strokeLinecap='round'
			/>
			<SvgCircle
				cx={0}
				cy={0}
				r={Math.max(1.1, r * 0.16)}
				fill='#FFF8E8'
			/>
		</G>
	)
}

/**
 * 封面外缘零光晕节日装饰（圣诞：冬青/金铃/雪花；元旦：迷你宫灯/红结/金色烟花星）
 */
const CoverChristmasOrnaments = memo(function CoverChristmasOrnaments({
	size,
	canvasPadding,
	isCompact,
	theme = 'christmas',
}: {
	size: number
	canvasPadding: number
	isCompact: boolean
	theme?: ActiveFestivalThemeId
}) {
	const containerSize = size + canvasPadding * 2
	const center = containerSize / 2
	const rimRadius = size / 2 + GAP + (isCompact ? 3 : 6)
	const scale = isCompact ? 0.72 : 1

	const hollyAngle = (-135 * Math.PI) / 180
	const hollyX = center + rimRadius * Math.cos(hollyAngle)
	const hollyY = center + rimRadius * Math.sin(hollyAngle)

	const bellAngle = (45 * Math.PI) / 180
	const bellX = center + rimRadius * Math.cos(bellAngle)
	const bellY = center + rimRadius * Math.sin(bellAngle)

	const flakeTopRightAngle = (-38 * Math.PI) / 180
	const flakeTrX =
		center + (rimRadius + 4 * scale) * Math.cos(flakeTopRightAngle)
	const flakeTrY =
		center + (rimRadius + 4 * scale) * Math.sin(flakeTopRightAngle)

	const flakeBottomLeftAngle = (142 * Math.PI) / 180
	const flakeBlX =
		center + (rimRadius + 4 * scale) * Math.cos(flakeBottomLeftAngle)
	const flakeBlY =
		center + (rimRadius + 4 * scale) * Math.sin(flakeBottomLeftAngle)

	if (theme === 'newyear') {
		return (
			<View
				pointerEvents='none'
				style={StyleSheet.absoluteFill}
			>
				<Svg
					width={containerSize}
					height={containerSize}
					viewBox={`0 0 ${containerSize} ${containerSize}`}
				>
					{/* 左上 (~10:30)：墨梅折枝 + 悬挂六角宫灯 */}
					<G
						transform={`translate(${hollyX} ${hollyY}) rotate(-14) scale(${scale})`}
					>
						<SvgPath
							d='M-14 -7 Q-2 -14 11 -10'
							stroke='#23191A'
							strokeWidth={2.2}
							strokeLinecap='round'
							fill='none'
						/>
						<SvgPath
							d='M-6 -10 Q-10 -15 -14 -16'
							stroke='#23191A'
							strokeWidth={1.3}
							strokeLinecap='round'
							fill='none'
						/>
						<SvgPath
							d='M-11 -13.5 C-13 -16.5, -11.5 -19, -10.5 -19 C-9.5 -19, -8 -16.5, -10.5 -13.5 Z'
							fill='#E03546'
						/>
						<Line
							x1={2}
							y1={-11}
							x2={2}
							y2={-7}
							stroke='#F2C360'
							strokeWidth={1.1}
							strokeLinecap='round'
						/>
						<SvgPath
							d='M-1.5 -7 H5.5 V-4.8 H-1.5 Z'
							fill='#F2C360'
						/>
						<SvgPath
							d='M-2 -4.8 H6 L9 1.5 L6 7.8 H-2 L-5 1.5 Z'
							fill='#D92838'
							stroke='#F8D980'
							strokeWidth={0.9}
						/>
						<Line
							x1={2}
							y1={-4.6}
							x2={2}
							y2={7.6}
							stroke='#F8D980'
							strokeWidth={0.75}
							opacity={0.75}
						/>
						<SvgPath
							d='M-1 7.8 H5 V9.8 H-1 Z'
							fill='#F2C360'
						/>
						<Line
							x1={2}
							y1={9.8}
							x2={2}
							y2={15.2}
							stroke='#F4C96B'
							strokeWidth={1.15}
							strokeLinecap='round'
						/>
					</G>

					{/* 右下 (~4:30)：盘长中国结与金红双流苏 */}
					<G
						transform={`translate(${bellX} ${bellY}) rotate(-12) scale(${scale})`}
					>
						<SvgPath
							d='M0 -8.5 L8 0 L0 8.5 L-8 0 Z'
							fill='#D92838'
							stroke='#F4C96B'
							strokeWidth={0.95}
						/>
						<SvgPath
							d='M0 -4.5 L4.5 0 L0 4.5 L-4.5 0 Z'
							fill='none'
							stroke='#FFF6E2'
							strokeWidth={0.75}
							opacity={0.85}
						/>
						<SvgCircle
							cx={0}
							cy={-9.2}
							r={1.6}
							fill='#F8D980'
						/>
						<Line
							x1={0}
							y1={8.5}
							x2={0}
							y2={14}
							stroke='#E23D4B'
							strokeWidth={1.15}
							strokeLinecap='round'
						/>
						<Line
							x1={-2.2}
							y1={9}
							x2={-3}
							y2={13}
							stroke='#F4C96B'
							strokeWidth={0.85}
							strokeLinecap='round'
						/>
						<Line
							x1={2.2}
							y1={9}
							x2={3}
							y2={13}
							stroke='#F4C96B'
							strokeWidth={0.85}
							strokeLinecap='round'
						/>
					</G>

					{/* 右上 (~1:45)：水墨祥云与金菊烟花星 */}
					<G transform={`translate(${flakeTrX} ${flakeTrY})`}>
						<SvgPath
							d='M-11 5 C-6 0, 2 1, 6 4 C10 1, 14 3, 15 6'
							fill='none'
							stroke='rgba(246, 207, 110, 0.56)'
							strokeWidth={1.05 * scale}
							strokeLinecap='round'
						/>
						<FireworkStarGlyph
							r={8 * scale}
							color='#F8D980'
							opacity={0.8}
							strokeWidth={isCompact ? 0.9 : 1.15}
						/>
					</G>

					{/* 左下 (~7:45)：五瓣红梅花 */}
					<G
						transform={`translate(${flakeBlX - 7 * scale} ${flakeBlY - 7 * scale}) scale(${0.6 * scale})`}
					>
						<SvgPath
							d='M12 12 C9.5 7, 10.5 2.5, 12 2.5 C13.5 2.5, 14.5 7, 12 12 Z M12 12 C16.5 8.5, 21 8.5, 21.3 10.2 C21.6 11.9, 17.5 13.8, 12 12 Z M12 12 C16.8 14.6, 18.8 19.3, 17.2 20.4 C15.6 21.5, 12.6 17.8, 12 12 Z M12 12 C11.4 17.8, 8.4 21.5, 6.8 20.4 C5.2 19.3, 7.2 14.6, 12 12 Z M12 12 C6.5 13.8, 2.4 11.9, 2.7 10.2 C3 8.5, 7.5 8.5, 12 12 Z'
							fill='#E03546'
						/>
						<SvgCircle
							cx={12}
							cy={12}
							r={2.1}
							fill='#F8D980'
						/>
					</G>
				</Svg>
			</View>
		)
	}

	return (
		<View
			pointerEvents='none'
			style={StyleSheet.absoluteFill}
		>
			<Svg
				width={containerSize}
				height={containerSize}
				viewBox={`0 0 ${containerSize} ${containerSize}`}
			>
				{/* 左上 (~10:30)：冬青叶与三颗红果 */}
				<G
					transform={`translate(${hollyX} ${hollyY}) rotate(-42) scale(${scale})`}
				>
					<SvgPath
						d='M 0 0 C -6 -10 -17 -9 -20 -1 C -13 -1 -7 4 0 0 Z'
						fill='#2E7D4F'
					/>
					<SvgPath
						d='M -1.5 -0.4 L -16.5 -1.4'
						stroke='#E0B764'
						strokeWidth={0.7}
						strokeLinecap='round'
						opacity={0.7}
					/>
					<SvgPath
						d='M 0 0 C 6 -10 17 -9 20 -1 C 13 -1 7 4 0 0 Z'
						fill='#3B9661'
					/>
					<SvgPath
						d='M 1.5 -0.4 L 16.5 -1.4'
						stroke='#E0B764'
						strokeWidth={0.7}
						strokeLinecap='round'
						opacity={0.7}
					/>
					<SvgCircle
						cx={0}
						cy={1.6}
						r={3.5}
						fill='#D93848'
					/>
					<SvgCircle
						cx={-4.4}
						cy={4.1}
						r={2.9}
						fill='#C72C3C'
					/>
					<SvgCircle
						cx={4.4}
						cy={4.1}
						r={2.9}
						fill='#C72C3C'
					/>
					<SvgCircle
						cx={-1}
						cy={0.5}
						r={0.9}
						fill='#FFD5D9'
					/>
					<SvgCircle
						cx={-5.1}
						cy={3.2}
						r={0.7}
						fill='#FFD5D9'
					/>
					<SvgCircle
						cx={3.7}
						cy={3.2}
						r={0.7}
						fill='#FFD5D9'
					/>
				</G>

				{/* 右下 (~4:30)：哑光古金铃铛与红丝带蝴蝶结 */}
				<G
					transform={`translate(${bellX} ${bellY}) rotate(-22) scale(${scale})`}
				>
					<SvgPath
						d='M 0 -8 C -5.2 -8 -7.4 -3.2 -8 4.4 L -10.4 7.6 H 10.4 L 8 4.4 C 7.4 -3.2 5.2 -8 0 -8 Z'
						fill='#E0B764'
						stroke='#B88635'
						strokeWidth={0.9}
						strokeLinejoin='round'
					/>
					<Line
						x1={-7.8}
						y1={3.8}
						x2={7.8}
						y2={3.8}
						stroke='#B88635'
						strokeWidth={1.1}
					/>
					<SvgCircle
						cx={0}
						cy={9.4}
						r={2.5}
						fill='#B88635'
					/>
					<SvgPath
						d='M -1.4 -8 C -6.8 -12.6 -10.6 -7.2 -2.6 -6.2 Z'
						fill='#D93848'
					/>
					<SvgPath
						d='M 1.4 -8 C 6.8 -12.6 10.6 -7.2 2.6 -6.2 Z'
						fill='#D93848'
					/>
					<SvgCircle
						cx={0}
						cy={-7.8}
						r={1.9}
						fill='#B82434'
					/>
				</G>

				{/* 右上 (~1:45)：细线六瓣雪花 */}
				<G transform={`translate(${flakeTrX} ${flakeTrY})`}>
					<FineSnowflakeGlyph
						r={8.5 * scale}
						color='#FFF6E5'
						opacity={0.68}
						strokeWidth={isCompact ? 0.85 : 1.05}
					/>
				</G>

				{/* 左下 (~7:45)：细线六瓣雪花 */}
				<G transform={`translate(${flakeBlX} ${flakeBlY})`}>
					<FineSnowflakeGlyph
						r={6.8 * scale}
						color='#FFF6E5'
						opacity={0.52}
						strokeWidth={isCompact ? 0.8 : 0.95}
					/>
				</G>
			</Svg>
		</View>
	)
})

export const SpectrumVisualizer = memo(function SpectrumVisualizer({
	isPlaying,
	color = 'white',
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
	christmasTheme = false,
	festivalTheme,
}: SpectrumVisualizerProps) {
	const resolvedFestival: ActiveFestivalThemeId | null =
		festivalTheme !== undefined
			? festivalTheme
			: christmasTheme
				? 'christmas'
				: null
	const hasFestivalTheme = resolvedFestival !== null
	const isCompact = maxBarHeight < 20
	const canvasPadding =
		maxBarHeight + GAP + (hasFestivalTheme ? (isCompact ? 8 : 12) : 4)
	const strokeWidth = isCompact ? 2.4 : 4
	const minBarHeight = isCompact ? 2 : 4
	const reduceMotion = useReducedMotion()
	const frequencyData = useSharedValue<Float32Array>(
		new Float32Array(BAR_COUNT).fill(0),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const prevDataRef = useRef(new Float32Array(BAR_COUNT))

	const [isAppActive, setIsAppActive] = useState(
		AppState.currentState === 'active',
	)
	useEffect(() => {
		const subscription = AppState.addEventListener('change', (nextAppState) => {
			setIsAppActive(nextAppState === 'active')
		})

		return () => {
			subscription.remove()
		}
	}, [])

	const geometry = useDerivedValue(() => {
		const center = size / 2 + canvasPadding
		const radius = size / 2 + GAP
		const result = new Float32Array(BAR_COUNT * 4)

		for (let i = 0; i < BAR_COUNT; i++) {
			const angle = (i / BAR_COUNT) * 2 * Math.PI - Math.PI / 2
			result[i * 4] = center + radius * Math.cos(angle)
			result[i * 4 + 1] = center + radius * Math.sin(angle)
			result[i * 4 + 2] = Math.cos(angle)
			result[i * 4 + 3] = Math.sin(angle)
		}
		return result
	}, [size, canvasPadding])

	const path = useDerivedValue(() => {
		const skPath = Skia.PathBuilder.Make()
		const geo = geometry.value
		const freq = frequencyData.value

		for (let i = 0; i < BAR_COUNT; i++) {
			const val = freq[i] || 0
			const barHeight = Math.min(
				Math.max(val * maxBarHeight, minBarHeight),
				maxBarHeight,
			)

			const px = geo[i * 4]
			const py = geo[i * 4 + 1]
			const nx = geo[i * 4 + 2]
			const ny = geo[i * 4 + 3]

			skPath.moveTo(px, py)
			skPath.lineTo(px + nx * barHeight, py + ny * barHeight)
		}

		return skPath.build()
	}, [geometry, maxBarHeight, minBarHeight])

	useEffect(() => {
		let animationFrameId = 0
		let lastFrameTime = 0
		const TARGET_FPS = 30
		const FRAME_INTERVAL = 1000 / TARGET_FPS
		const DECAY_FACTOR = 0.9

		const animate = (timestamp: number) => {
			if (!isAppActive) return

			if (lastFrameTime === 0) {
				lastFrameTime = timestamp
			}
			const elapsed = timestamp - lastFrameTime

			if (elapsed >= FRAME_INTERVAL) {
				lastFrameTime = timestamp - (elapsed % FRAME_INTERVAL)

				const newData = new Float32Array(BAR_COUNT)
				const rawData = bufferRef.current
				let hasSignal = false

				if (isPlaying && !reduceMotion) {
					Orpheus.updateSpectrumData(rawData)

					for (let i = 0; i < HALF_BAR_COUNT; i++) {
						const { startBin, endBin, trebleTiltDb } = NATIVE_SPECTRUM_BANDS[i]
						let sum = 0
						let peak = 0
						let count = 0
						for (let j = startBin; j < endBin && j < SPECTRUM_SIZE; j++) {
							const sample = rawData[j]
							sum += sample
							if (sample > peak) peak = sample
							count++
						}

						let val = 0
						if (count > 0) {
							const magnitude = peak * 0.72 + (sum / count) * 0.28
							const db = 20 * Math.log10(magnitude + 0.0001) + trebleTiltDb
							val = (db + 62) / 56
						}

						if (val < 0) val = 0
						else if (val > 1.0) val = 1.0
						else val = Math.pow(val, 0.92)

						const mirrorIdx = BAR_COUNT - 1 - i

						const smoothL =
							prevDataRef.current[i] * SMOOTHING_FACTOR +
							val * (1 - SMOOTHING_FACTOR)
						prevDataRef.current[i] = smoothL
						newData[i] = smoothL

						const smoothR =
							prevDataRef.current[mirrorIdx] * SMOOTHING_FACTOR +
							val * (1 - SMOOTHING_FACTOR)
						prevDataRef.current[mirrorIdx] = smoothR
						newData[mirrorIdx] = smoothR

						if (smoothL > 0.001 || smoothR > 0.001) {
							hasSignal = true
						}
					}
				} else {
					for (let i = 0; i < BAR_COUNT; i++) {
						const decayed = prevDataRef.current[i] * DECAY_FACTOR
						if (decayed > 0.001) {
							prevDataRef.current[i] = decayed
							newData[i] = decayed
							hasSignal = true
						} else {
							prevDataRef.current[i] = 0
							newData[i] = 0
						}
					}
				}

				frequencyData.set(newData)

				if ((!isPlaying || reduceMotion) && !hasSignal) {
					return
				}
			}

			animationFrameId = requestAnimationFrame(animate)
		}

		if (isAppActive) {
			animationFrameId = requestAnimationFrame(animate)
		}

		return () => {
			if (animationFrameId) {
				cancelAnimationFrame(animationFrameId)
			}
		}
	}, [frequencyData, isPlaying, isAppActive, reduceMotion])

	const containerSize = size + canvasPadding * 2
	const overflowEachSide =
		verticalVisibleSpan !== undefined
			? Math.max(0, (containerSize - verticalVisibleSpan) / 2)
			: 0
	const needsVerticalEdgeBlur = overflowEachSide > 2

	const topEdge = Math.max(
		0.02,
		Math.min(0.32, (overflowEachSide - 6) / containerSize),
	)
	const topSharpStart = Math.max(
		topEdge + 0.04,
		Math.min(0.44, (overflowEachSide + 20) / containerSize),
	)
	const topBlurEnd = Math.min(0.48, topSharpStart + 0.03)
	const bottomBlurStart = 1 - topBlurEnd
	const bottomSharpEnd = 1 - topSharpStart
	const bottomEdge = 1 - topEdge

	const center = size / 2 + canvasPadding
	const baseRadius = size / 2 + GAP
	const centerVec = vec(center, center)

	const haloColors =
		resolvedFestival === 'newyear' ? NY_HALO_SWEEP_COLORS : HALO_SWEEP_COLORS

	const christmasContent = (
		<Group>
			<Circle
				cx={center}
				cy={center}
				r={baseRadius}
				style='stroke'
				strokeWidth={1.1}
				opacity={0.34}
			>
				<SweepGradient
					c={centerVec}
					colors={haloColors}
				/>
			</Circle>
			<Path
				path={path}
				style='stroke'
				strokeWidth={strokeWidth}
				strokeCap='round'
				opacity={0.78}
			>
				<SweepGradient
					c={centerVec}
					colors={haloColors}
				/>
			</Path>
		</Group>
	)

	return (
		<View
			style={{
				width: containerSize,
				height: containerSize,
				pointerEvents: 'none',
			}}
		>
			<Canvas style={{ flex: 1 }}>
				{hasFestivalTheme ? (
					needsVerticalEdgeBlur ? (
						<Mask
							mode='alpha'
							mask={
								<Rect
									x={0}
									y={0}
									width={containerSize}
									height={containerSize}
								>
									<LinearGradient
										start={vec(0, 0)}
										end={vec(0, containerSize)}
										colors={['transparent', 'white', 'white', 'transparent']}
										positions={[
											topEdge,
											topSharpStart,
											bottomSharpEnd,
											bottomEdge,
										]}
									/>
								</Rect>
							}
						>
							{christmasContent}
						</Mask>
					) : (
						christmasContent
					)
				) : needsVerticalEdgeBlur ? (
					<>
						<Mask
							mode='alpha'
							mask={
								<Rect
									x={0}
									y={0}
									width={containerSize}
									height={containerSize}
								>
									<LinearGradient
										start={vec(0, 0)}
										end={vec(0, containerSize)}
										colors={['transparent', 'white', 'white', 'transparent']}
										positions={[
											topEdge,
											topSharpStart,
											bottomSharpEnd,
											bottomEdge,
										]}
									/>
								</Rect>
							}
						>
							<Path
								path={path}
								color={color}
								style='stroke'
								strokeWidth={strokeWidth}
								strokeCap='round'
								opacity={0.6}
							/>
						</Mask>
						<Mask
							mode='alpha'
							mask={
								<Rect
									x={0}
									y={0}
									width={containerSize}
									height={containerSize}
								>
									<LinearGradient
										start={vec(0, 0)}
										end={vec(0, containerSize)}
										colors={[
											'rgba(255, 255, 255, 0.2)',
											'rgba(255, 255, 255, 0.92)',
											'transparent',
											'transparent',
											'rgba(255, 255, 255, 0.92)',
											'rgba(255, 255, 255, 0.2)',
										]}
										positions={[
											0,
											topEdge,
											topBlurEnd,
											bottomBlurStart,
											bottomEdge,
											1,
										]}
									/>
								</Rect>
							}
						>
							<Path
								path={path}
								color={color}
								style='stroke'
								strokeWidth={strokeWidth}
								strokeCap='round'
								opacity={0.62}
							>
								<BlurMask
									blur={7}
									style='normal'
								/>
							</Path>
						</Mask>
					</>
				) : (
					<Path
						path={path}
						color={color}
						style='stroke'
						strokeWidth={strokeWidth}
						strokeCap='round'
						opacity={0.6}
					/>
				)}
			</Canvas>
			{resolvedFestival && (
				<CoverChristmasOrnaments
					size={size}
					canvasPadding={canvasPadding}
					isCompact={isCompact}
					theme={resolvedFestival}
				/>
			)}
		</View>
	)
})

/**
 * 环形谐波声波频谱（绕圆形歌曲封面一周）：
 * 3 条层叠谐波正弦圆环乘以 `|sin(θ - ψ)|^1.85` 窗函数，由低/中/高频实时 FFT 能量驱动。
 * 节日模式下移除节拍闪光与灯珠，采用清晰无光晕渐变丝线配封面外缘节日挂件。
 */
export const HarmonicWaveVisualizer = memo(function HarmonicWaveVisualizer({
	isPlaying,
	color = '#FFFFFF',
	secondaryColor,
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
	christmasTheme = false,
	festivalTheme,
}: HarmonicWaveVisualizerProps) {
	const resolvedFestival: ActiveFestivalThemeId | null =
		festivalTheme !== undefined
			? festivalTheme
			: christmasTheme
				? 'christmas'
				: null
	const hasFestivalTheme = resolvedFestival !== null
	const isCompact = maxBarHeight < 20
	const canvasPadding =
		maxBarHeight + GAP + (hasFestivalTheme ? (isCompact ? 8 : 12) : 4)
	const containerSize = size + canvasPadding * 2
	const center = size / 2 + canvasPadding
	const minRadius = size / 2 + GAP
	const primaryStroke = isCompact ? 1.8 : 2.4
	const secondaryStroke = isCompact ? 1.25 : 1.75
	const tertiaryStroke = isCompact ? 0.95 : 1.2
	const glowStroke = isCompact ? 3.8 : 5.8
	const reduceMotion = useReducedMotion()

	// [bass, mid, treble, phase1, phase2, phase3, envelopePhase]
	const waveParams = useSharedValue<Float32Array>(
		new Float32Array(
			hasFestivalTheme
				? [0.12, 0.1, 0.07, 0, 0.9, 1.8, 0]
				: [0, 0, 0, 0, 0.9, 1.8, 0],
		),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const smoothRef = useRef({
		bass: hasFestivalTheme ? 0.12 : 0,
		mid: hasFestivalTheme ? 0.1 : 0,
		treble: hasFestivalTheme ? 0.07 : 0,
		phase1: 0,
		phase2: 0.9,
		phase3: 1.8,
		envelopePhase: 0,
	})

	const [isAppActive, setIsAppActive] = useState(
		AppState.currentState === 'active',
	)
	useEffect(() => {
		const subscription = AppState.addEventListener('change', (nextAppState) => {
			setIsAppActive(nextAppState === 'active')
		})
		return () => {
			subscription.remove()
		}
	}, [])

	useEffect(() => {
		let animationFrameId = 0
		let lastFrameTime = 0
		const TARGET_FPS = 45
		const FRAME_INTERVAL = 1000 / TARGET_FPS

		const animate = (timestamp: number) => {
			if (!isAppActive) return

			if (lastFrameTime === 0) {
				lastFrameTime = timestamp
			}
			const elapsed = timestamp - lastFrameTime

			if (elapsed >= FRAME_INTERVAL) {
				const dt = Math.min(elapsed / 1000, 0.06)
				lastFrameTime = timestamp - (elapsed % FRAME_INTERVAL)

				const s = smoothRef.current
				if (isPlaying && !reduceMotion) {
					const rawData = bufferRef.current
					Orpheus.updateSpectrumData(rawData)

					const rawBass = sampleBandEnergy(rawData, 1, 12, 2)
					const rawMid = sampleBandEnergy(rawData, 12, 54, 7)
					const rawTreble = sampleBandEnergy(rawData, 54, 150, 12)

					const floorBass = Math.max(rawBass, hasFestivalTheme ? 0.16 : 0.14)
					const floorMid = Math.max(rawMid, hasFestivalTheme ? 0.13 : 0.11)
					const floorTreble = Math.max(
						rawTreble,
						hasFestivalTheme ? 0.09 : 0.08,
					)

					s.bass = smoothWaveStep(s.bass, floorBass)
					s.mid = smoothWaveStep(s.mid, floorMid)
					s.treble = smoothWaveStep(s.treble, floorTreble)

					const energyBoost = 1 + s.bass * 0.72 + s.mid * 0.38
					s.phase1 = (s.phase1 + dt * 2.0 * energyBoost) % (Math.PI * 200)
					s.phase2 = (s.phase2 + dt * 1.55 * energyBoost) % (Math.PI * 200)
					s.phase3 = (s.phase3 + dt * 2.55 * energyBoost) % (Math.PI * 200)
					s.envelopePhase =
						(s.envelopePhase + dt * 0.55 * (0.85 + s.bass * 0.45)) %
						(Math.PI * 200)
				} else if (hasFestivalTheme) {
					s.bass = s.bass + (0.12 - s.bass) * 0.08
					s.mid = s.mid + (0.1 - s.mid) * 0.08
					s.treble = s.treble + (0.07 - s.treble) * 0.08
					if (!reduceMotion) {
						s.phase1 = (s.phase1 + dt * 0.28) % (Math.PI * 200)
						s.phase2 = (s.phase2 + dt * 0.22) % (Math.PI * 200)
						s.phase3 = (s.phase3 + dt * 0.34) % (Math.PI * 200)
						s.envelopePhase = (s.envelopePhase + dt * 0.14) % (Math.PI * 200)
					}
				} else {
					s.bass *= 0.86
					s.mid *= 0.86
					s.treble *= 0.86
					s.phase1 += dt * 0.45
					s.phase2 += dt * 0.35
					s.phase3 += dt * 0.55
					s.envelopePhase += dt * 0.18
					if (s.bass < 0.002) s.bass = 0
					if (s.mid < 0.002) s.mid = 0
					if (s.treble < 0.002) s.treble = 0
				}

				waveParams.set(
					new Float32Array([
						s.bass,
						s.mid,
						s.treble,
						s.phase1,
						s.phase2,
						s.phase3,
						s.envelopePhase,
					]),
				)

				if (
					(!isPlaying || reduceMotion) &&
					!hasFestivalTheme &&
					s.bass === 0 &&
					s.mid === 0 &&
					s.treble === 0
				) {
					return
				}
				if (reduceMotion && hasFestivalTheme) {
					return
				}
			}

			animationFrameId = requestAnimationFrame(animate)
		}

		if (isAppActive) {
			animationFrameId = requestAnimationFrame(animate)
		}

		return () => {
			if (animationFrameId) {
				cancelAnimationFrame(animationFrameId)
			}
		}
	}, [waveParams, isPlaying, isAppActive, hasFestivalTheme, reduceMotion])

	const primaryRingPath = useDerivedValue(() => {
		'worklet'
		return buildCircularHarmonicWavePath(
			0,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			hasFestivalTheme,
		)
	}, [center, hasFestivalTheme, maxBarHeight, minRadius, waveParams])

	const secondaryRingPath = useDerivedValue(() => {
		'worklet'
		return buildCircularHarmonicWavePath(
			1,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			hasFestivalTheme,
		)
	}, [center, hasFestivalTheme, maxBarHeight, minRadius, waveParams])

	const tertiaryRingPath = useDerivedValue(() => {
		'worklet'
		return buildCircularHarmonicWavePath(
			2,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			hasFestivalTheme,
		)
	}, [center, hasFestivalTheme, maxBarHeight, minRadius, waveParams])

	const accentColor = secondaryColor ?? color
	const centerVec = vec(center, center)
	const primaryColors =
		resolvedFestival === 'newyear'
			? NY_WAVE_SWEEP_COLORS
			: resolvedFestival === 'christmas'
				? WAVE_SWEEP_COLORS
				: [color, accentColor, color, accentColor, color]
	const altColors =
		resolvedFestival === 'newyear'
			? NY_WAVE_SWEEP_COLORS_REV
			: resolvedFestival === 'christmas'
				? WAVE_SWEEP_COLORS_REV
				: [accentColor, color, accentColor, color, accentColor]

	const overflowEachSide =
		verticalVisibleSpan !== undefined
			? Math.max(0, (containerSize - verticalVisibleSpan) / 2)
			: 0
	const needsVerticalEdgeBlur = overflowEachSide > 2

	const topEdge = Math.max(
		0.02,
		Math.min(0.32, (overflowEachSide - 6) / containerSize),
	)
	const topSharpStart = Math.max(
		topEdge + 0.04,
		Math.min(0.44, (overflowEachSide + 20) / containerSize),
	)
	const bottomSharpEnd = 1 - topSharpStart
	const bottomEdge = 1 - topEdge

	const waveContent = (
		<Group>
			{/* 外环浅填充 */}
			<Path
				path={primaryRingPath}
				style='fill'
				opacity={hasFestivalTheme ? 0.045 : 0.14}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>

			{/* 第 3 条辅谐波圆环 */}
			<Path
				path={tertiaryRingPath}
				style='stroke'
				strokeWidth={tertiaryStroke}
				strokeJoin='round'
				opacity={hasFestivalTheme ? 0.42 : 0.32}
			>
				<SweepGradient
					c={centerVec}
					colors={altColors}
				/>
			</Path>

			{/* 第 2 条次谐波圆环（反向流转） */}
			<Path
				path={secondaryRingPath}
				style='stroke'
				strokeWidth={secondaryStroke}
				strokeJoin='round'
				opacity={hasFestivalTheme ? 0.62 : 0.56}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>

			{/* 非节日模式保留柔和外晕；节日模式完全取消模糊光晕以防刺眼闪光 */}
			{!hasFestivalTheme && (
				<Path
					path={primaryRingPath}
					color={color}
					style='stroke'
					strokeWidth={glowStroke}
					strokeJoin='round'
					opacity={0.34}
				>
					<BlurMask
						blur={isCompact ? 4 : 6}
						style='normal'
					/>
				</Path>
			)}

			{/* 第 1 条主谐波圆环主线 */}
			<Path
				path={primaryRingPath}
				style='stroke'
				strokeWidth={primaryStroke}
				strokeJoin='round'
				opacity={hasFestivalTheme ? 0.85 : 0.9}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>
		</Group>
	)

	return (
		<View
			style={{
				width: containerSize,
				height: containerSize,
				pointerEvents: 'none',
			}}
		>
			<Canvas style={{ flex: 1 }}>
				{needsVerticalEdgeBlur ? (
					<Mask
						mode='alpha'
						mask={
							<Rect
								x={0}
								y={0}
								width={containerSize}
								height={containerSize}
							>
								<LinearGradient
									start={vec(0, 0)}
									end={vec(0, containerSize)}
									colors={['transparent', 'white', 'white', 'transparent']}
									positions={[
										topEdge,
										topSharpStart,
										bottomSharpEnd,
										bottomEdge,
									]}
								/>
							</Rect>
						}
					>
						{waveContent}
					</Mask>
				) : (
					waveContent
				)}
			</Canvas>
			{resolvedFestival && (
				<CoverChristmasOrnaments
					size={size}
					canvasPadding={canvasPadding}
					isCompact={isCompact}
					theme={resolvedFestival}
				/>
			)}
		</View>
	)
})

interface ChristmasCoverHaloProps {
	isPlaying: boolean
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
	festivalTheme?: ActiveFestivalThemeId
}

/**
 * 关闭音频频谱时，播放器节日主题下的安静双环细线花环与零光晕挂件
 */
export const ChristmasCoverHalo = memo(function ChristmasCoverHalo({
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
	festivalTheme = 'christmas',
}: ChristmasCoverHaloProps) {
	const isCompact = maxBarHeight < 20
	const canvasPadding = maxBarHeight + GAP + (isCompact ? 8 : 12)
	const containerSize = size + canvasPadding * 2
	const center = size / 2 + canvasPadding
	const baseRadius = size / 2 + GAP + 3
	const centerVec = vec(center, center)
	const outerColors =
		festivalTheme === 'newyear'
			? NY_WAVE_SWEEP_COLORS_REV
			: WAVE_SWEEP_COLORS_REV
	const innerColors =
		festivalTheme === 'newyear' ? NY_HALO_SWEEP_COLORS : HALO_SWEEP_COLORS

	const overflowEachSide =
		verticalVisibleSpan !== undefined
			? Math.max(0, (containerSize - verticalVisibleSpan) / 2)
			: 0
	const needsVerticalEdgeBlur = overflowEachSide > 2

	const topEdge = Math.max(
		0.02,
		Math.min(0.32, (overflowEachSide - 6) / containerSize),
	)
	const topSharpStart = Math.max(
		topEdge + 0.04,
		Math.min(0.44, (overflowEachSide + 20) / containerSize),
	)
	const bottomSharpEnd = 1 - topSharpStart
	const bottomEdge = 1 - topEdge

	const haloContent = (
		<Group>
			<Circle
				cx={center}
				cy={center}
				r={baseRadius + (isCompact ? 5 : 8)}
				style='stroke'
				strokeWidth={isCompact ? 0.95 : 1.25}
				opacity={0.28}
			>
				<SweepGradient
					c={centerVec}
					colors={outerColors}
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={baseRadius}
				style='stroke'
				strokeWidth={isCompact ? 1.3 : 1.8}
				opacity={0.58}
			>
				<SweepGradient
					c={centerVec}
					colors={innerColors}
				/>
			</Circle>
		</Group>
	)

	return (
		<View
			style={{
				width: containerSize,
				height: containerSize,
				pointerEvents: 'none',
			}}
		>
			<Canvas style={{ flex: 1 }}>
				{needsVerticalEdgeBlur ? (
					<Mask
						mode='alpha'
						mask={
							<Rect
								x={0}
								y={0}
								width={containerSize}
								height={containerSize}
							>
								<LinearGradient
									start={vec(0, 0)}
									end={vec(0, containerSize)}
									colors={['transparent', 'white', 'white', 'transparent']}
									positions={[
										topEdge,
										topSharpStart,
										bottomSharpEnd,
										bottomEdge,
									]}
								/>
							</Rect>
						}
					>
						{haloContent}
					</Mask>
				) : (
					haloContent
				)}
			</Canvas>
			<CoverChristmasOrnaments
				size={size}
				canvasPadding={canvasPadding}
				isCompact={isCompact}
				theme={festivalTheme}
			/>
		</View>
	)
})
