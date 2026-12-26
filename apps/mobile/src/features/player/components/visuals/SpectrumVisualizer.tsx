import { Orpheus, SPECTRUM_SIZE } from '@bbplayer/orpheus'
import {
	BlurMask,
	Canvas,
	Circle,
	Group,
	LinearGradient,
	Mask,
	Path,
	RadialGradient,
	Rect,
	Skia,
	SweepGradient,
	type Transforms3d,
	vec,
} from '@shopify/react-native-skia'
import { memo, useEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import {
	type SharedValue,
	useDerivedValue,
	useReducedMotion,
	useSharedValue,
} from 'react-native-reanimated'

import { PLAYER_CHRISTMAS_GOLD } from './playerChristmasTheme'

interface SpectrumVisualizerProps {
	isPlaying: boolean
	color?: string
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
	christmasTheme?: boolean
}

interface HarmonicWaveVisualizerProps {
	isPlaying: boolean
	color?: string
	secondaryColor?: string
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
	christmasTheme?: boolean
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

const ORIGIN_VEC = vec(0, 0)
const TWO_PI = Math.PI * 2
const STAR_BASE_RADIUS = 10

function makeConcaveStarPath() {
	const builder = Skia.PathBuilder.Make()
	builder.moveTo(0, -10)
	builder.quadTo(0.18, -1.6, 0.82, -0.82)
	builder.quadTo(1.6, -0.18, 10, 0)
	builder.quadTo(1.6, 0.18, 0.82, 0.82)
	builder.quadTo(0.18, 1.6, 0, 10)
	builder.quadTo(-0.18, 1.6, -0.82, 0.82)
	builder.quadTo(-1.6, 0.18, -10, 0)
	builder.quadTo(-1.6, -0.18, -0.82, -0.82)
	builder.quadTo(-0.18, -1.6, 0, -10)
	builder.close()
	return builder.build()
}

const STAR_MAIN_PATH = makeConcaveStarPath()

const BULB_HALO_COLORS = [
	'rgba(255, 244, 204, 0.92)',
	'rgba(255, 210, 118, 0.56)',
	'rgba(255, 174, 66, 0.2)',
	'rgba(255, 166, 48, 0)',
]
const BULB_HALO_POSITIONS = [0, 0.28, 0.6, 1]

const BULB_INNER_COLORS = [
	'rgba(255, 255, 248, 1)',
	'rgba(255, 234, 178, 0.72)',
	'rgba(255, 206, 114, 0)',
]
const BULB_INNER_POSITIONS = [0, 0.45, 1]

const STAR_GRADIENT_COLORS = [
	'#FFFFFF',
	'#FFF8E2',
	'rgba(255, 224, 148, 0.54)',
	'rgba(255, 206, 110, 0)',
]
const STAR_GRADIENT_POSITIONS = [0, 0.22, 0.58, 1]

type WaveRingIndex = 0 | 1 | 2

interface FairyLightSpec {
	id: string
	ringIndex: WaveRingIndex
	samplePos: number
	angleRad: number
	cos: number
	sin: number
	barIndex: number
	barCos: number
	barSin: number
	isPrimary: boolean
	coreRadius: number
	haloRadius: number
	starRadius: number
	twinklePeriodSec: number
	phaseOffset: number
}

interface FairyLightSeed {
	deg: number
	ringIndex: WaveRingIndex
	isPrimary: boolean
	coreRadius: number
	haloRadius: number
	starRadius: number
	twinklePeriodSec: number
	phaseOffset: number
}

// 15 颗错落分布的圣诞灯珠（ring 0 / 1 / 2 各 5 颗；6 颗主十字星芒 + 9 颗次级小灯珠）
const FAIRY_LIGHT_SEEDS: readonly FairyLightSeed[] = [
	{
		deg: 24,
		ringIndex: 0,
		isPrimary: true,
		coreRadius: 2.65,
		haloRadius: 13.5,
		starRadius: 13.0,
		twinklePeriodSec: 3.4,
		phaseOffset: 0.3,
	},
	{
		deg: 49,
		ringIndex: 2,
		isPrimary: false,
		coreRadius: 1.85,
		haloRadius: 8.6,
		starRadius: 0,
		twinklePeriodSec: 4.1,
		phaseOffset: 2.1,
	},
	{
		deg: 74,
		ringIndex: 1,
		isPrimary: true,
		coreRadius: 2.5,
		haloRadius: 12.6,
		starRadius: 11.5,
		twinklePeriodSec: 3.9,
		phaseOffset: 4.2,
	},
	{
		deg: 98,
		ringIndex: 0,
		isPrimary: false,
		coreRadius: 1.95,
		haloRadius: 9.2,
		starRadius: 0,
		twinklePeriodSec: 2.9,
		phaseOffset: 1.4,
	},
	{
		deg: 123,
		ringIndex: 2,
		isPrimary: false,
		coreRadius: 1.75,
		haloRadius: 8.2,
		starRadius: 0,
		twinklePeriodSec: 4.6,
		phaseOffset: 5.0,
	},
	{
		deg: 146,
		ringIndex: 1,
		isPrimary: false,
		coreRadius: 1.9,
		haloRadius: 9.0,
		starRadius: 0,
		twinklePeriodSec: 3.2,
		phaseOffset: 3.3,
	},
	{
		deg: 168,
		ringIndex: 2,
		isPrimary: true,
		coreRadius: 2.55,
		haloRadius: 12.8,
		starRadius: 12.2,
		twinklePeriodSec: 3.7,
		phaseOffset: 1.8,
	},
	{
		deg: 197,
		ringIndex: 0,
		isPrimary: true,
		coreRadius: 2.7,
		haloRadius: 14.0,
		starRadius: 13.5,
		twinklePeriodSec: 4.3,
		phaseOffset: 5.4,
	},
	{
		deg: 222,
		ringIndex: 1,
		isPrimary: false,
		coreRadius: 1.8,
		haloRadius: 8.5,
		starRadius: 0,
		twinklePeriodSec: 3.0,
		phaseOffset: 0.9,
	},
	{
		deg: 245,
		ringIndex: 0,
		isPrimary: false,
		coreRadius: 2.0,
		haloRadius: 9.4,
		starRadius: 0,
		twinklePeriodSec: 4.8,
		phaseOffset: 2.7,
	},
	{
		deg: 268,
		ringIndex: 2,
		isPrimary: false,
		coreRadius: 1.75,
		haloRadius: 8.4,
		starRadius: 0,
		twinklePeriodSec: 3.5,
		phaseOffset: 4.6,
	},
	{
		deg: 291,
		ringIndex: 1,
		isPrimary: true,
		coreRadius: 2.55,
		haloRadius: 13.0,
		starRadius: 12.0,
		twinklePeriodSec: 3.1,
		phaseOffset: 3.7,
	},
	{
		deg: 314,
		ringIndex: 0,
		isPrimary: false,
		coreRadius: 1.85,
		haloRadius: 8.8,
		starRadius: 0,
		twinklePeriodSec: 4.4,
		phaseOffset: 1.1,
	},
	{
		deg: 335,
		ringIndex: 2,
		isPrimary: true,
		coreRadius: 2.45,
		haloRadius: 12.2,
		starRadius: 11.2,
		twinklePeriodSec: 3.8,
		phaseOffset: 5.8,
	},
	{
		deg: 353,
		ringIndex: 1,
		isPrimary: false,
		coreRadius: 1.8,
		haloRadius: 8.4,
		starRadius: 0,
		twinklePeriodSec: 2.8,
		phaseOffset: 2.4,
	},
]

const FAIRY_LIGHTS: readonly FairyLightSpec[] = FAIRY_LIGHT_SEEDS.map(
	(seed, i) => {
		const frac = seed.deg / 360
		const angleRad = frac * TWO_PI - Math.PI / 2
		const barIndex = Math.round(frac * BAR_COUNT) % BAR_COUNT
		const barAngle = (barIndex / BAR_COUNT) * TWO_PI - Math.PI / 2
		return {
			id: `fairy-${i}`,
			ringIndex: seed.ringIndex,
			samplePos: frac * WAVE_RING_POINTS,
			angleRad,
			cos: Math.cos(angleRad),
			sin: Math.sin(angleRad),
			barIndex,
			barCos: Math.cos(barAngle),
			barSin: Math.sin(barAngle),
			isPrimary: seed.isPrimary,
			coreRadius: seed.coreRadius,
			haloRadius: seed.haloRadius,
			starRadius: seed.starRadius,
			twinklePeriodSec: seed.twinklePeriodSec,
			phaseOffset: seed.phaseOffset,
		}
	},
)

interface AmbientDustSpec {
	id: string
	cos: number
	sin: number
	radiusFrac: number
	radius: number
	periodSec: number
	phase: number
}

const AMBIENT_DUST_SECS: readonly {
	deg: number
	radiusFrac: number
	radius: number
	periodSec: number
	phase: number
}[] = [
	{ deg: 12, radiusFrac: 0.96, radius: 1.0, periodSec: 4.4, phase: 0.5 },
	{ deg: 40, radiusFrac: 1.01, radius: 1.2, periodSec: 5.3, phase: 2.2 },
	{ deg: 85, radiusFrac: 0.88, radius: 0.9, periodSec: 3.9, phase: 4.0 },
	{ deg: 112, radiusFrac: 1.02, radius: 1.15, periodSec: 5.8, phase: 1.1 },
	{ deg: 158, radiusFrac: 0.92, radius: 0.85, periodSec: 4.1, phase: 3.5 },
	{ deg: 184, radiusFrac: 0.99, radius: 1.3, periodSec: 6.2, phase: 5.1 },
	{ deg: 213, radiusFrac: 0.84, radius: 0.95, periodSec: 3.6, phase: 2.8 },
	{ deg: 256, radiusFrac: 0.97, radius: 1.1, periodSec: 4.9, phase: 0.9 },
	{ deg: 303, radiusFrac: 1.0, radius: 1.25, periodSec: 5.5, phase: 4.4 },
	{ deg: 344, radiusFrac: 0.78, radius: 0.9, periodSec: 4.2, phase: 1.9 },
]

const AMBIENT_DUST_SPECS: readonly AmbientDustSpec[] = AMBIENT_DUST_SECS.map(
	(d, i) => {
		const angleRad = (d.deg / 360) * TWO_PI - Math.PI / 2
		return {
			id: `dust-${i}`,
			cos: Math.cos(angleRad),
			sin: Math.sin(angleRad),
			radiusFrac: d.radiusFrac,
			radius: d.radius,
			periodSec: d.periodSec,
			phase: d.phase,
		}
	},
)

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

interface BeatTrackerState {
	prevBass: number
	prevMid: number
	bassAvg: number
	midAvg: number
	beatPulse: number
	midPulse: number
	lastBeatMs: number
	lastMidMs: number
	silentMs: number
	synthRatio: number
	synthClock: number
	playBlend: number
}

function createBeatTrackerState(initialPlaying: boolean): BeatTrackerState {
	return {
		prevBass: 0,
		prevMid: 0,
		bassAvg: 0.18,
		midAvg: 0.16,
		beatPulse: 0,
		midPulse: 0,
		lastBeatMs: 0,
		lastMidMs: 0,
		silentMs: 0,
		synthRatio: 0,
		synthClock: 0,
		playBlend: initialPlaying ? 1 : 0,
	}
}

function stepBeatTracker(
	state: BeatTrackerState,
	liveBass: number,
	liveMid: number,
	liveTreble: number,
	dt: number,
	nowMs: number,
	isPlaying: boolean,
): { bass: number; mid: number; treble: number } {
	if (!isPlaying) {
		state.beatPulse *= Math.exp(-dt * 7.5)
		state.midPulse *= Math.exp(-dt * 6.5)
		state.playBlend *= Math.exp(-dt * 4.5)
		if (state.beatPulse < 0.003) state.beatPulse = 0
		if (state.midPulse < 0.003) state.midPulse = 0
		if (state.playBlend < 0.003) state.playBlend = 0
		return { bass: 0, mid: 0, treble: 0 }
	}

	state.playBlend =
		state.playBlend + (1 - state.playBlend) * Math.min(1, dt * 10)
	state.synthClock += dt

	const liveEnergy = (liveBass + liveMid + liveTreble) / 3
	if (liveEnergy < 0.04) {
		state.silentMs += dt * 1000
		if (state.silentMs > 420) {
			state.synthRatio = Math.min(1, state.synthRatio + dt * 2.5)
		}
	} else {
		state.silentMs = 0
		state.synthRatio = 0
	}

	// 若音频流无 active tap（如部分 AVPlayer 流），用快起快落的 120BPM 鼓点包络驱动强弱拍
	const beatPos = (state.synthClock / 0.5) % 4
	const beatSlot = Math.floor(beatPos)
	const beatFrac = beatPos - beatSlot
	const isKick = beatSlot === 0 || beatSlot === 2
	const sKick = isKick
		? Math.exp(-beatFrac * 9.5)
		: Math.exp(-beatFrac * 12) * 0.35
	const sSnare = !isKick
		? Math.exp(-beatFrac * 8.2)
		: 0.1 * Math.exp(-((beatFrac + 0.5) % 1) * 10)
	const sHat = Math.exp(-(((beatPos * 2) % 1) * 12)) * 0.55

	const bass =
		liveBass * (1 - state.synthRatio) + (0.16 + 0.8 * sKick) * state.synthRatio
	const mid =
		liveMid * (1 - state.synthRatio) +
		(0.15 + 0.68 * sSnare + 0.18 * sKick) * state.synthRatio
	const treble =
		liveTreble * (1 - state.synthRatio) +
		(0.14 + 0.55 * sSnare + 0.28 * sHat) * state.synthRatio

	const bassFlux = Math.max(0, bass - state.prevBass)
	const midFlux = Math.max(0, mid - state.prevMid)
	state.prevBass = bass
	state.prevMid = mid
	state.bassAvg = state.bassAvg * 0.94 + bass * 0.06
	state.midAvg = state.midAvg * 0.93 + mid * 0.07

	const liveKick =
		state.synthRatio < 0.5 &&
		(bassFlux > 0.068 || bass > Math.max(0.24, state.bassAvg * 1.24 + 0.05)) &&
		nowMs - state.lastBeatMs >= 170
	const synthKick =
		state.synthRatio >= 0.5 &&
		isKick &&
		beatFrac < 0.14 &&
		nowMs - state.lastBeatMs >= 260

	if (liveKick || synthKick) {
		state.lastBeatMs = nowMs
		state.beatPulse = Math.max(state.beatPulse, 0.96)
	} else {
		state.beatPulse *= Math.exp(-dt * 8.6)
	}

	const liveSnare =
		state.synthRatio < 0.5 &&
		(midFlux > 0.058 || mid > Math.max(0.22, state.midAvg * 1.22 + 0.04)) &&
		nowMs - state.lastMidMs >= 150
	const synthSnare =
		state.synthRatio >= 0.5 &&
		!isKick &&
		beatFrac < 0.14 &&
		nowMs - state.lastMidMs >= 260

	if (liveSnare || synthSnare) {
		state.lastMidMs = nowMs
		state.midPulse = Math.max(state.midPulse, 0.92)
	} else {
		state.midPulse *= Math.exp(-dt * 6.8)
	}

	return { bass, mid, treble }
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
	const bass = christmasTheme ? 0.36 + 0.64 * p[0] : p[0]
	const mid = christmasTheme ? 0.32 + 0.68 * p[1] : p[1]
	const treble = christmasTheme ? 0.26 + 0.74 * p[2] : p[2]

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

/**
 * 精确求值闭环二次贝塞尔曲线在连续采样位置 samplePos ∈ [0, WAVE_RING_POINTS) 上的点，
 * 与 buildCircularHarmonicWavePath 的 quadTo 中心线完全重合（0px 偏移）
 */
function getRingCurvePoint(
	ringIndex: WaveRingIndex,
	samplePos: number,
	center: number,
	minRadius: number,
	maxBarHeight: number,
	p: Float32Array,
	christmasTheme: boolean,
): { x: number; y: number } {
	'worklet'
	const n = WAVE_RING_POINTS
	const wrapped = ((samplePos % n) + n) % n
	const i = Math.floor(wrapped) % n
	const u = wrapped - Math.floor(wrapped)
	const prev = (i - 1 + n) % n
	const next = (i + 1) % n

	const pPrev = getRingPoint(
		ringIndex,
		prev,
		center,
		minRadius,
		maxBarHeight,
		p,
		christmasTheme,
	)
	const pCurr = getRingPoint(
		ringIndex,
		i,
		center,
		minRadius,
		maxBarHeight,
		p,
		christmasTheme,
	)
	const pNext = getRingPoint(
		ringIndex,
		next,
		center,
		minRadius,
		maxBarHeight,
		p,
		christmasTheme,
	)

	const m0x = (pPrev.x + pCurr.x) * 0.5
	const m0y = (pPrev.y + pCurr.y) * 0.5
	const m1x = (pCurr.x + pNext.x) * 0.5
	const m1y = (pCurr.y + pNext.y) * 0.5
	const oneMinusU = 1 - u
	const w0 = oneMinusU * oneMinusU
	const w1 = 2 * oneMinusU * u
	const w2 = u * u

	return {
		x: w0 * m0x + w1 * pCurr.x + w2 * m1x,
		y: w0 * m0y + w1 * pCurr.y + w2 * m1y,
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

function computeBulbLuminosity(
	isPrimary: boolean,
	twinklePeriodSec: number,
	phaseOffset: number,
	beat: number,
	midP: number,
	treble: number,
	blend: number,
	twinkleClockSec: number,
): number {
	'worklet'
	const breath =
		0.5 +
		0.5 * Math.sin((twinkleClockSec * TWO_PI) / twinklePeriodSec + phaseOffset)
	const breathShape = Math.pow(breath, isPrimary ? 1.35 : 1.15)
	const idleLum = isPrimary
		? 0.34 + breathShape * 0.58
		: 0.24 + breathShape * 0.42
	const activeLum = isPrimary
		? 0.28 + breathShape * 0.34 + beat * 0.52 + midP * 0.14
		: 0.2 + breathShape * 0.3 + midP * 0.42 + treble * 0.22
	const clampedActive = activeLum > 1 ? 1 : activeLum
	const mixed = idleLum * (1 - blend) + clampedActive * blend
	return mixed < 0 ? 0 : mixed > 1 ? 1 : mixed
}

/**
 * 4 层通透光学圣诞灯珠（外层暖金径向光晕 + 内层暖白柔光 + 主灯珠双层尖锐十字星芒 + 高光灯芯）
 */
const OpticalFairyLightGroup = memo(function OpticalFairyLightGroup({
	spec,
	isCompact,
	positionTransform,
	lum,
}: {
	spec: FairyLightSpec
	isCompact: boolean
	positionTransform: SharedValue<Transforms3d>
	lum: SharedValue<number>
}) {
	const sizeScale = isCompact ? 0.64 : 1

	const outerHaloR = useDerivedValue(() => {
		'worklet'
		return Math.max(1, spec.haloRadius * sizeScale * (0.78 + 0.52 * lum.value))
	}, [lum, sizeScale, spec.haloRadius])

	const outerHaloOpacity = useDerivedValue(() => {
		'worklet'
		return 0.28 + 0.62 * lum.value
	}, [lum])

	const innerBloomR = useDerivedValue(() => {
		'worklet'
		return Math.max(
			1,
			spec.coreRadius * 2.4 * sizeScale * (0.82 + 0.45 * lum.value),
		)
	}, [lum, sizeScale, spec.coreRadius])

	const innerBloomOpacity = useDerivedValue(() => {
		'worklet'
		return 0.5 + 0.48 * lum.value
	}, [lum])

	const coreR = useDerivedValue(() => {
		'worklet'
		return Math.max(
			0.8,
			spec.coreRadius * sizeScale * (0.86 + 0.28 * lum.value),
		)
	}, [lum, sizeScale, spec.coreRadius])

	const coreOpacity = useDerivedValue(() => {
		'worklet'
		return 0.72 + 0.28 * lum.value
	}, [lum])

	const mainStarTransform = useDerivedValue<Transforms3d>(() => {
		'worklet'
		const starFactor = Math.max(0, (lum.value - 0.18) / 0.82)
		const s =
			((spec.starRadius * sizeScale) / STAR_BASE_RADIUS) *
			(0.38 + 0.92 * starFactor)
		return [{ scale: s }]
	}, [lum, sizeScale, spec.starRadius])

	const mainStarOpacity = useDerivedValue(() => {
		'worklet'
		const starFactor = Math.max(0, (lum.value - 0.18) / 0.82)
		return Math.min(1, starFactor * 1.12)
	}, [lum])

	const diagStarTransform = useDerivedValue<Transforms3d>(() => {
		'worklet'
		const starFactor = Math.max(0, (lum.value - 0.18) / 0.82)
		const mainS =
			((spec.starRadius * sizeScale) / STAR_BASE_RADIUS) *
			(0.38 + 0.92 * starFactor)
		return [{ rotate: Math.PI / 4 }, { scale: mainS * 0.44 }]
	}, [lum, sizeScale, spec.starRadius])

	const diagStarOpacity = useDerivedValue(() => {
		'worklet'
		const starFactor = Math.max(0, (lum.value - 0.18) / 0.82)
		return Math.min(0.45, starFactor * 0.45)
	}, [lum])

	return (
		<Group transform={positionTransform}>
			<Circle
				cx={0}
				cy={0}
				r={outerHaloR}
				opacity={outerHaloOpacity}
			>
				<RadialGradient
					c={ORIGIN_VEC}
					r={outerHaloR}
					colors={BULB_HALO_COLORS}
					positions={BULB_HALO_POSITIONS}
				/>
			</Circle>
			<Circle
				cx={0}
				cy={0}
				r={innerBloomR}
				opacity={innerBloomOpacity}
			>
				<RadialGradient
					c={ORIGIN_VEC}
					r={innerBloomR}
					colors={BULB_INNER_COLORS}
					positions={BULB_INNER_POSITIONS}
				/>
			</Circle>
			{spec.isPrimary && (
				<>
					<Group
						transform={diagStarTransform}
						opacity={diagStarOpacity}
					>
						<Path
							path={STAR_MAIN_PATH}
							style='fill'
						>
							<RadialGradient
								c={ORIGIN_VEC}
								r={STAR_BASE_RADIUS}
								colors={STAR_GRADIENT_COLORS}
								positions={STAR_GRADIENT_POSITIONS}
							/>
						</Path>
					</Group>
					<Group
						transform={mainStarTransform}
						opacity={mainStarOpacity}
					>
						<Path
							path={STAR_MAIN_PATH}
							style='fill'
						>
							<RadialGradient
								c={ORIGIN_VEC}
								r={STAR_BASE_RADIUS}
								colors={STAR_GRADIENT_COLORS}
								positions={STAR_GRADIENT_POSITIONS}
							/>
						</Path>
					</Group>
				</>
			)}
			<Circle
				cx={0}
				cy={0}
				r={coreR}
				color='#FFFDF7'
				opacity={coreOpacity}
			/>
		</Group>
	)
})

const AmbientDustDot = memo(function AmbientDustDot({
	spec,
	center,
	minRadius,
	maxBarHeight,
	isCompact,
	waveParams,
}: {
	spec: AmbientDustSpec
	center: number
	minRadius: number
	maxBarHeight: number
	isCompact: boolean
	waveParams: SharedValue<Float32Array>
}) {
	const rPos = minRadius + maxBarHeight * spec.radiusFrac
	const cx = center + rPos * spec.cos
	const cy = center + rPos * spec.sin
	const dotR = spec.radius * (isCompact ? 0.8 : 1)

	const opacity = useDerivedValue(() => {
		'worklet'
		const t = waveParams.value[10]
		const wave =
			0.5 + 0.5 * Math.sin((t * TWO_PI) / spec.periodSec + spec.phase)
		return 0.12 + wave * 0.22
	}, [spec.periodSec, spec.phase, waveParams])

	return (
		<Circle
			cx={cx}
			cy={cy}
			r={dotR}
			color='#FFEFC7'
			opacity={opacity}
		/>
	)
})

// waveParams layout: [bass, mid, treble, phase1, phase2, phase3, envelopePhase, beatPulse, midPulse, playBlend, twinkleClockSec]
const WaveAttachedFairyLightDot = memo(function WaveAttachedFairyLightDot({
	spec,
	center,
	minRadius,
	maxBarHeight,
	isCompact,
	waveParams,
}: {
	spec: FairyLightSpec
	center: number
	minRadius: number
	maxBarHeight: number
	isCompact: boolean
	waveParams: SharedValue<Float32Array>
}) {
	const positionTransform = useDerivedValue<Transforms3d>(() => {
		'worklet'
		const pt = getRingCurvePoint(
			spec.ringIndex,
			spec.samplePos,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			true,
		)
		return [{ translateX: pt.x }, { translateY: pt.y }]
	}, [
		center,
		maxBarHeight,
		minRadius,
		spec.ringIndex,
		spec.samplePos,
		waveParams,
	])

	const lum = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return computeBulbLuminosity(
			spec.isPrimary,
			spec.twinklePeriodSec,
			spec.phaseOffset,
			p[7],
			p[8],
			p[2],
			p[9],
			p[10],
		)
	}, [spec.isPrimary, spec.phaseOffset, spec.twinklePeriodSec, waveParams])

	return (
		<OpticalFairyLightGroup
			spec={spec}
			isCompact={isCompact}
			positionTransform={positionTransform}
			lum={lum}
		/>
	)
})

// beatState layout: [beatPulse, midPulse, playBlend, twinkleClockSec]
const TipAttachedFairyLightDot = memo(function TipAttachedFairyLightDot({
	spec,
	center,
	baseRadius,
	minBarHeight,
	maxBarHeight,
	isCompact,
	frequencyData,
	beatState,
}: {
	spec: FairyLightSpec
	center: number
	baseRadius: number
	minBarHeight: number
	maxBarHeight: number
	isCompact: boolean
	frequencyData: SharedValue<Float32Array>
	beatState: SharedValue<Float32Array>
}) {
	const positionTransform = useDerivedValue<Transforms3d>(() => {
		'worklet'
		const val = frequencyData.value[spec.barIndex] || 0
		const barHeight = Math.min(
			Math.max(val * maxBarHeight, minBarHeight),
			maxBarHeight,
		)
		const r = baseRadius + barHeight
		return [
			{ translateX: center + r * spec.barCos },
			{ translateY: center + r * spec.barSin },
		]
	}, [
		baseRadius,
		center,
		frequencyData,
		maxBarHeight,
		minBarHeight,
		spec.barCos,
		spec.barIndex,
		spec.barSin,
	])

	const lum = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return computeBulbLuminosity(
			spec.isPrimary,
			spec.twinklePeriodSec,
			spec.phaseOffset,
			b[0],
			b[1],
			frequencyData.value[spec.barIndex] || 0,
			b[2],
			b[3],
		)
	}, [
		beatState,
		frequencyData,
		spec.barIndex,
		spec.isPrimary,
		spec.phaseOffset,
		spec.twinklePeriodSec,
	])

	return (
		<OpticalFairyLightGroup
			spec={spec}
			isCompact={isCompact}
			positionTransform={positionTransform}
			lum={lum}
		/>
	)
})

const RingAttachedFairyLightDot = memo(function RingAttachedFairyLightDot({
	spec,
	center,
	innerRadiusSv,
	outerRadiusSv,
	isCompact,
	beatState,
}: {
	spec: FairyLightSpec
	center: number
	innerRadiusSv: SharedValue<number>
	outerRadiusSv: SharedValue<number>
	isCompact: boolean
	beatState: SharedValue<Float32Array>
}) {
	const positionTransform = useDerivedValue<Transforms3d>(() => {
		'worklet'
		const r = spec.ringIndex === 1 ? outerRadiusSv.value : innerRadiusSv.value
		return [
			{ translateX: center + r * spec.cos },
			{ translateY: center + r * spec.sin },
		]
	}, [center, innerRadiusSv, outerRadiusSv, spec.cos, spec.ringIndex, spec.sin])

	const lum = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return computeBulbLuminosity(
			spec.isPrimary,
			spec.twinklePeriodSec,
			spec.phaseOffset,
			b[0],
			b[1],
			0,
			b[2],
			b[3],
		)
	}, [beatState, spec.isPrimary, spec.phaseOffset, spec.twinklePeriodSec])

	return (
		<OpticalFairyLightGroup
			spec={spec}
			isCompact={isCompact}
			positionTransform={positionTransform}
			lum={lum}
		/>
	)
})

export const SpectrumVisualizer = memo(function SpectrumVisualizer({
	isPlaying,
	color = 'white',
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
	christmasTheme = false,
}: SpectrumVisualizerProps) {
	const isCompact = maxBarHeight < 20
	const canvasPadding =
		maxBarHeight + GAP + (christmasTheme ? (isCompact ? 10 : 18) : 4)
	const strokeWidth = isCompact ? 2.4 : 4
	const minBarHeight = isCompact ? 2 : 4
	const reduceMotion = useReducedMotion()
	const frequencyData = useSharedValue<Float32Array>(
		new Float32Array(BAR_COUNT).fill(0),
	)
	// [beatPulse, midPulse, playBlend, twinkleClockSec]
	const beatState = useSharedValue<Float32Array>(
		new Float32Array([0, 0, isPlaying ? 1 : 0, 0]),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const prevDataRef = useRef(new Float32Array(BAR_COUNT))
	const beatTrackerRef = useRef(createBeatTrackerState(isPlaying))
	const twinkleClockRef = useRef(0)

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
				const dt = Math.min(elapsed / 1000, 0.06)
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

					if (christmasTheme) {
						const liveBass = sampleBandEnergy(rawData, 1, 12, 2)
						const liveMid = sampleBandEnergy(rawData, 12, 54, 7)
						const liveTreble = sampleBandEnergy(rawData, 54, 150, 12)
						const tracker = beatTrackerRef.current
						stepBeatTracker(
							tracker,
							liveBass,
							liveMid,
							liveTreble,
							dt,
							timestamp,
							true,
						)
						twinkleClockRef.current = (twinkleClockRef.current + dt) % 3600
						beatState.set(
							new Float32Array([
								tracker.beatPulse,
								tracker.midPulse,
								tracker.playBlend,
								twinkleClockRef.current,
							]),
						)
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
					if (christmasTheme) {
						const tracker = beatTrackerRef.current
						stepBeatTracker(tracker, 0, 0, 0, dt, timestamp, false)
						if (!reduceMotion) {
							twinkleClockRef.current = (twinkleClockRef.current + dt) % 3600
						}
						beatState.set(
							new Float32Array([
								tracker.beatPulse,
								tracker.midPulse,
								tracker.playBlend,
								twinkleClockRef.current,
							]),
						)
						if (tracker.playBlend > 0.003 || !reduceMotion) {
							hasSignal = true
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
	}, [
		beatState,
		christmasTheme,
		frequencyData,
		isPlaying,
		isAppActive,
		reduceMotion,
	])

	const glowPathOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return 0.24 + b[0] * 0.4 * b[2]
	}, [beatState])

	const mainBarsOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return 0.72 + b[0] * 0.24 * b[2]
	}, [beatState])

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

	const christmasContent = (
		<Group>
			<Circle
				cx={center}
				cy={center}
				r={baseRadius}
				style='stroke'
				strokeWidth={1.2}
				opacity={0.44}
			>
				<SweepGradient
					c={centerVec}
					colors={HALO_SWEEP_COLORS}
				/>
			</Circle>
			<Path
				path={path}
				style='stroke'
				strokeWidth={strokeWidth + 2.4}
				strokeCap='round'
				opacity={glowPathOpacity}
			>
				<SweepGradient
					c={centerVec}
					colors={HALO_SWEEP_COLORS}
				/>
				<BlurMask
					blur={isCompact ? 4 : 6.5}
					style='normal'
				/>
			</Path>
			<Path
				path={path}
				style='stroke'
				strokeWidth={strokeWidth}
				strokeCap='round'
				opacity={mainBarsOpacity}
			>
				<SweepGradient
					c={centerVec}
					colors={HALO_SWEEP_COLORS}
				/>
			</Path>
			{FAIRY_LIGHTS.map((spec) => (
				<TipAttachedFairyLightDot
					key={spec.id}
					spec={spec}
					center={center}
					baseRadius={baseRadius}
					minBarHeight={minBarHeight}
					maxBarHeight={maxBarHeight}
					isCompact={isCompact}
					frequencyData={frequencyData}
					beatState={beatState}
				/>
			))}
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
				{christmasTheme ? (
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
		</View>
	)
})

/**
 * 环形谐波声波频谱（绕圆形歌曲封面一周）：
 * 3 条层叠谐波正弦圆环乘以 `|sin(θ - ψ)|^1.85` 窗函数，由低/中/高频实时 FFT 能量驱动。
 * 圣诞模式下所有暖金灯珠严格附着在实时主波浪曲线上，随重拍与人声脉冲同步提亮、绽放十字星芒（无跑马灯）。
 */
export const HarmonicWaveVisualizer = memo(function HarmonicWaveVisualizer({
	isPlaying,
	color = '#FFFFFF',
	secondaryColor,
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
	christmasTheme = false,
}: HarmonicWaveVisualizerProps) {
	const isCompact = maxBarHeight < 20
	const canvasPadding =
		maxBarHeight + GAP + (christmasTheme ? (isCompact ? 10 : 18) : 4)
	const containerSize = size + canvasPadding * 2
	const center = size / 2 + canvasPadding
	const minRadius = size / 2 + GAP
	const primaryStroke = isCompact ? 1.8 : 2.5
	const secondaryStroke = isCompact ? 1.3 : 1.8
	const tertiaryStroke = isCompact ? 1.0 : 1.25
	const glowStroke = isCompact ? 3.8 : 5.8
	const reduceMotion = useReducedMotion()

	// [bass, mid, treble, phase1, phase2, phase3, envelopePhase, beatPulse, midPulse, playBlend, twinkleClockSec]
	const waveParams = useSharedValue<Float32Array>(
		new Float32Array(
			christmasTheme
				? [0.16, 0.13, 0.1, 0, 0.9, 1.8, 0, 0, 0, isPlaying ? 1 : 0, 0]
				: [0, 0, 0, 0, 0.9, 1.8, 0, 0, 0, 0, 0],
		),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const beatTrackerRef = useRef(createBeatTrackerState(isPlaying))
	const smoothRef = useRef({
		bass: christmasTheme ? 0.16 : 0,
		mid: christmasTheme ? 0.13 : 0,
		treble: christmasTheme ? 0.1 : 0,
		phase1: 0,
		phase2: 0.9,
		phase3: 1.8,
		envelopePhase: 0,
		twinkleClock: 0,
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
				const tracker = beatTrackerRef.current
				if (isPlaying && !reduceMotion) {
					const rawData = bufferRef.current
					Orpheus.updateSpectrumData(rawData)

					const rawBass = sampleBandEnergy(rawData, 1, 12, 2)
					const rawMid = sampleBandEnergy(rawData, 12, 54, 7)
					const rawTreble = sampleBandEnergy(rawData, 54, 150, 12)

					const driven = christmasTheme
						? stepBeatTracker(
								tracker,
								rawBass,
								rawMid,
								rawTreble,
								dt,
								timestamp,
								true,
							)
						: { bass: rawBass, mid: rawMid, treble: rawTreble }

					const floorBass = Math.max(driven.bass, christmasTheme ? 0.18 : 0.14)
					const floorMid = Math.max(driven.mid, christmasTheme ? 0.14 : 0.11)
					const floorTreble = Math.max(
						driven.treble,
						christmasTheme ? 0.1 : 0.08,
					)

					s.bass = smoothWaveStep(s.bass, floorBass)
					s.mid = smoothWaveStep(s.mid, floorMid)
					s.treble = smoothWaveStep(s.treble, floorTreble)

					const energyBoost =
						1 +
						s.bass * 0.8 +
						s.mid * 0.42 +
						(christmasTheme ? tracker.beatPulse * 0.55 : 0)
					s.phase1 = (s.phase1 + dt * 2.0 * energyBoost) % (Math.PI * 200)
					s.phase2 = (s.phase2 + dt * 1.55 * energyBoost) % (Math.PI * 200)
					s.phase3 = (s.phase3 + dt * 2.55 * energyBoost) % (Math.PI * 200)
					s.envelopePhase =
						(s.envelopePhase + dt * 0.55 * (0.85 + s.bass * 0.45)) %
						(Math.PI * 200)
					if (christmasTheme) {
						s.twinkleClock = (s.twinkleClock + dt) % 3600
					}
				} else if (christmasTheme) {
					// 暂停时平滑收敛为安静柔和的微光呼吸状态，灯珠仍异步轻柔闪烁
					stepBeatTracker(tracker, 0, 0, 0, dt, timestamp, false)
					s.bass = s.bass + (0.14 - s.bass) * 0.08
					s.mid = s.mid + (0.11 - s.mid) * 0.08
					s.treble = s.treble + (0.08 - s.treble) * 0.08
					if (!reduceMotion) {
						s.phase1 = (s.phase1 + dt * 0.28) % (Math.PI * 200)
						s.phase2 = (s.phase2 + dt * 0.22) % (Math.PI * 200)
						s.phase3 = (s.phase3 + dt * 0.34) % (Math.PI * 200)
						s.envelopePhase = (s.envelopePhase + dt * 0.14) % (Math.PI * 200)
						s.twinkleClock = (s.twinkleClock + dt) % 3600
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
						christmasTheme ? tracker.beatPulse : 0,
						christmasTheme ? tracker.midPulse : 0,
						christmasTheme ? tracker.playBlend : 0,
						christmasTheme ? s.twinkleClock : 0,
					]),
				)

				if (
					(!isPlaying || reduceMotion) &&
					!christmasTheme &&
					s.bass === 0 &&
					s.mid === 0 &&
					s.treble === 0
				) {
					return
				}
				if (reduceMotion && christmasTheme && tracker.playBlend < 0.004) {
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
	}, [waveParams, isPlaying, isAppActive, christmasTheme, reduceMotion])

	const primaryRingPath = useDerivedValue(() => {
		'worklet'
		return buildCircularHarmonicWavePath(
			0,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			christmasTheme,
		)
	}, [center, christmasTheme, maxBarHeight, minRadius, waveParams])

	const secondaryRingPath = useDerivedValue(() => {
		'worklet'
		return buildCircularHarmonicWavePath(
			1,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			christmasTheme,
		)
	}, [center, christmasTheme, maxBarHeight, minRadius, waveParams])

	const tertiaryRingPath = useDerivedValue(() => {
		'worklet'
		return buildCircularHarmonicWavePath(
			2,
			center,
			minRadius,
			maxBarHeight,
			waveParams.value,
			christmasTheme,
		)
	}, [center, christmasTheme, maxBarHeight, minRadius, waveParams])

	const xmasFillOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.1 + p[7] * 0.1 * p[9]
	}, [waveParams])

	const xmasGlowOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.36 + p[7] * 0.44 * p[9]
	}, [waveParams])

	const xmasSecondaryGlowOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.24 + (p[7] * 0.16 + p[8] * 0.12) * p[9]
	}, [waveParams])

	const xmasTertiaryGlowOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.2 + p[7] * 0.18 * p[9]
	}, [waveParams])

	const xmasPrimaryLineOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.88 + p[7] * 0.12 * p[9]
	}, [waveParams])

	const xmasSpecularOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.48 + p[7] * 0.32 * p[9]
	}, [waveParams])

	const accentColor = secondaryColor ?? color
	const centerVec = vec(center, center)
	const primaryColors = christmasTheme
		? WAVE_SWEEP_COLORS
		: [color, accentColor, color, accentColor, color]
	const altColors = christmasTheme
		? WAVE_SWEEP_COLORS_REV
		: [accentColor, color, accentColor, color, accentColor]
	const glowColor = christmasTheme ? '#F5CC7D' : color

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
			{/* 外环柔光晕填充（置于封面底层，仅在封面外缘自然晕染） */}
			<Path
				path={primaryRingPath}
				style='fill'
				opacity={christmasTheme ? xmasFillOpacity : 0.14}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>

			{/* 第 3 条辅谐波圆环底光（仅圣诞模式） */}
			{christmasTheme && (
				<Path
					path={tertiaryRingPath}
					color='#F2C572'
					style='stroke'
					strokeWidth={tertiaryStroke + (isCompact ? 2.6 : 4.0)}
					strokeJoin='round'
					opacity={xmasTertiaryGlowOpacity}
				>
					<BlurMask
						blur={isCompact ? 3.5 : 5.5}
						style='normal'
					/>
				</Path>
			)}

			{/* 第 3 条辅谐波圆环 */}
			<Path
				path={tertiaryRingPath}
				style='stroke'
				strokeWidth={tertiaryStroke}
				strokeJoin='round'
				opacity={christmasTheme ? 0.64 : 0.32}
			>
				<SweepGradient
					c={centerVec}
					colors={altColors}
				/>
			</Path>

			{/* 第 2 条次谐波圆环底光（仅圣诞模式） */}
			{christmasTheme && (
				<Path
					path={secondaryRingPath}
					color='#F4CA7B'
					style='stroke'
					strokeWidth={secondaryStroke + (isCompact ? 3.0 : 4.6)}
					strokeJoin='round'
					opacity={xmasSecondaryGlowOpacity}
				>
					<BlurMask
						blur={isCompact ? 4 : 6.5}
						style='normal'
					/>
				</Path>
			)}

			{/* 第 2 条次谐波圆环（反向流转） */}
			<Path
				path={secondaryRingPath}
				style='stroke'
				strokeWidth={secondaryStroke}
				strokeJoin='round'
				opacity={christmasTheme ? 0.78 : 0.56}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>

			{/* 第 1 条主谐波圆环外柔光（圣诞模式下随重拍快速绽放与利落衰减） */}
			<Path
				path={primaryRingPath}
				color={glowColor}
				style='stroke'
				strokeWidth={glowStroke}
				strokeJoin='round'
				opacity={christmasTheme ? xmasGlowOpacity : 0.34}
			>
				<BlurMask
					blur={christmasTheme ? (isCompact ? 5.5 : 9.5) : isCompact ? 4 : 6}
					style='normal'
				/>
			</Path>

			{/* 第 1 条主谐波圆环主高光线 */}
			<Path
				path={primaryRingPath}
				style='stroke'
				strokeWidth={primaryStroke}
				strokeJoin='round'
				opacity={christmasTheme ? xmasPrimaryLineOpacity : 0.9}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>

			{/* 第 1 条主谐波圆环内细暖白高光丝线（仅圣诞模式） */}
			{christmasTheme && (
				<Path
					path={primaryRingPath}
					color='#FFFDF4'
					style='stroke'
					strokeWidth={primaryStroke * 0.5}
					strokeJoin='round'
					opacity={xmasSpecularOpacity}
				/>
			)}

			{/* 外缘零星微弱氛围星尘 */}
			{christmasTheme &&
				AMBIENT_DUST_SPECS.map((spec) => (
					<AmbientDustDot
						key={spec.id}
						spec={spec}
						center={center}
						minRadius={minRadius}
						maxBarHeight={maxBarHeight}
						isCompact={isCompact}
						waveParams={waveParams}
					/>
				))}

			{/* 15 颗多层光学圣诞灯珠：通过单一数据源严格焊死在 3 条实时波浪曲线上 */}
			{christmasTheme &&
				FAIRY_LIGHTS.map((spec) => (
					<WaveAttachedFairyLightDot
						key={spec.id}
						spec={spec}
						center={center}
						minRadius={minRadius}
						maxBarHeight={maxBarHeight}
						isCompact={isCompact}
						waveParams={waveParams}
					/>
				))}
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
		</View>
	)
})

interface ChristmasCoverHaloProps {
	isPlaying: boolean
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
}

/**
 * 关闭音频频谱时，播放器圣诞主题下的独立香槟金节拍律动灯串光环
 */
export const ChristmasCoverHalo = memo(function ChristmasCoverHalo({
	isPlaying,
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
}: ChristmasCoverHaloProps) {
	const isCompact = maxBarHeight < 20
	const canvasPadding = maxBarHeight + GAP + (isCompact ? 10 : 18)
	const containerSize = size + canvasPadding * 2
	const center = size / 2 + canvasPadding
	const baseRadius = size / 2 + GAP + 3
	const reduceMotion = useReducedMotion()

	const [isAppActive, setIsAppActive] = useState(
		AppState.currentState === 'active',
	)
	useEffect(() => {
		const sub = AppState.addEventListener('change', (nextAppState) => {
			setIsAppActive(nextAppState === 'active')
		})
		return () => sub.remove()
	}, [])

	// [beatPulse, midPulse, playBlend, twinkleClockSec]
	const beatState = useSharedValue<Float32Array>(
		new Float32Array([0, 0, isPlaying ? 1 : 0, 0]),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const beatTrackerRef = useRef(createBeatTrackerState(isPlaying))
	const twinkleClockRef = useRef(0)

	useEffect(() => {
		let rafId = 0
		let lastFrameTime = 0
		const FRAME_INTERVAL = 1000 / 30

		const tick = (timestamp: number) => {
			if (!isAppActive) return
			if (lastFrameTime === 0) {
				lastFrameTime = timestamp
			}
			const elapsed = timestamp - lastFrameTime
			if (elapsed >= FRAME_INTERVAL) {
				const dt = Math.min(elapsed / 1000, 0.06)
				lastFrameTime = timestamp - (elapsed % FRAME_INTERVAL)
				const tracker = beatTrackerRef.current

				if (isPlaying && !reduceMotion) {
					const rawData = bufferRef.current
					try {
						Orpheus.updateSpectrumData(rawData)
					} catch {
						// Fallback to synthetic beat envelope inside stepBeatTracker
					}
					const liveBass = sampleBandEnergy(rawData, 1, 12, 2)
					const liveMid = sampleBandEnergy(rawData, 12, 54, 7)
					const liveTreble = sampleBandEnergy(rawData, 54, 150, 12)
					stepBeatTracker(
						tracker,
						liveBass,
						liveMid,
						liveTreble,
						dt,
						timestamp,
						true,
					)
				} else {
					stepBeatTracker(tracker, 0, 0, 0, dt, timestamp, false)
				}

				if (!reduceMotion) {
					twinkleClockRef.current = (twinkleClockRef.current + dt) % 3600
				}
				beatState.set(
					new Float32Array([
						tracker.beatPulse,
						tracker.midPulse,
						tracker.playBlend,
						twinkleClockRef.current,
					]),
				)

				if (reduceMotion && tracker.playBlend < 0.004) {
					return
				}
			}
			rafId = requestAnimationFrame(tick)
		}

		if (isAppActive) {
			rafId = requestAnimationFrame(tick)
		}
		return () => {
			if (rafId) {
				cancelAnimationFrame(rafId)
			}
		}
	}, [beatState, isAppActive, isPlaying, reduceMotion])

	const innerRadius = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return baseRadius + b[0] * b[2] * (isCompact ? 3.2 : 5.8)
	}, [baseRadius, beatState, isCompact])

	const outerRadius = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return (
			baseRadius +
			(isCompact ? 5.2 : 8.2) +
			(b[0] * 0.7 + b[1] * 0.35) * b[2] * (isCompact ? 4.2 : 7.6)
		)
	}, [baseRadius, beatState, isCompact])

	const innerOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return 0.56 + b[0] * 0.42 * b[2]
	}, [beatState])

	const outerOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return 0.24 + (b[0] * 0.5 + b[1] * 0.26) * b[2]
	}, [beatState])

	const glowOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return 0.24 + b[0] * 0.5 * b[2]
	}, [beatState])

	const centerVec = vec(center, center)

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
				r={outerRadius}
				opacity={0.12}
			>
				<RadialGradient
					c={centerVec}
					r={baseRadius + (isCompact ? 14 : 24)}
					colors={[
						'rgba(245, 214, 148, 0.55)',
						'rgba(232, 184, 96, 0.2)',
						'rgba(232, 184, 96, 0)',
					]}
					positions={[0.55, 0.82, 1]}
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={outerRadius}
				color='#F4CA7B'
				style='stroke'
				strokeWidth={isCompact ? 3.0 : 4.6}
				opacity={outerOpacity}
			>
				<BlurMask
					blur={isCompact ? 3.8 : 6}
					style='normal'
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={outerRadius}
				style='stroke'
				strokeWidth={isCompact ? 1.2 : 1.65}
				opacity={outerOpacity}
			>
				<SweepGradient
					c={centerVec}
					colors={WAVE_SWEEP_COLORS_REV}
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={innerRadius}
				color='#F5CC7D'
				style='stroke'
				strokeWidth={isCompact ? 3.8 : 6.2}
				opacity={glowOpacity}
			>
				<BlurMask
					blur={isCompact ? 4.5 : 8.5}
					style='normal'
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={innerRadius}
				style='stroke'
				strokeWidth={isCompact ? 1.6 : 2.2}
				opacity={innerOpacity}
			>
				<SweepGradient
					c={centerVec}
					colors={HALO_SWEEP_COLORS}
				/>
			</Circle>
			{FAIRY_LIGHTS.map((spec) => (
				<RingAttachedFairyLightDot
					key={spec.id}
					spec={spec}
					center={center}
					innerRadiusSv={innerRadius}
					outerRadiusSv={outerRadius}
					isCompact={isCompact}
					beatState={beatState}
				/>
			))}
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
		</View>
	)
})
