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

interface FairyLightSpec {
	id: string
	index: number
	angleRad: number
	cos: number
	sin: number
	isPrimary: boolean
	coreRadius: number
	glowRadius: number
	barIndex: number
	color: string
	phaseOffset: number
}

const FAIRY_LIGHT_COUNT = 14
const FAIRY_LIGHTS: readonly FairyLightSpec[] = Array.from(
	{ length: FAIRY_LIGHT_COUNT },
	(_, i) => {
		const frac = i / FAIRY_LIGHT_COUNT
		const angleRad = frac * Math.PI * 2 - Math.PI / 2
		const isPrimary = i % 2 === 0
		return {
			id: `fairy-${i}`,
			index: i,
			angleRad,
			cos: Math.cos(angleRad),
			sin: Math.sin(angleRad),
			isPrimary,
			coreRadius: isPrimary ? 2.05 : 1.5,
			glowRadius: isPrimary ? 5.2 : 3.9,
			barIndex: Math.floor(frac * BAR_COUNT) % BAR_COUNT,
			color: isPrimary ? '#FFFDF5' : '#F8D88C',
			phaseOffset: i * 1.13,
		}
	},
)

function buildCrossStarPath(cx: number, cy: number, rayLen: number) {
	'worklet'
	const builder = Skia.PathBuilder.Make()
	if (rayLen <= 0.35) {
		return builder.build()
	}
	const diagLen = rayLen * 0.42
	const inner = Math.max(0.45, rayLen * 0.16)
	builder.moveTo(cx, cy - rayLen)
	builder.lineTo(cx + inner, cy - inner)
	builder.lineTo(cx + rayLen, cy)
	builder.lineTo(cx + inner, cy + inner)
	builder.lineTo(cx, cy + rayLen)
	builder.lineTo(cx - inner, cy + inner)
	builder.lineTo(cx - rayLen, cy)
	builder.lineTo(cx - inner, cy - inner)
	builder.close()
	builder.moveTo(cx - diagLen, cy - diagLen)
	builder.lineTo(cx + diagLen, cy + diagLen)
	builder.moveTo(cx + diagLen, cy - diagLen)
	builder.lineTo(cx - diagLen, cy + diagLen)
	return builder.build()
}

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
 * 与波浪圆环完全共用的单角半径计算函数，保证灯珠 100% 严丝合缝贴合在实时波浪曲线上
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

function buildCircularHarmonicWavePath(
	center: number,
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
) {
	'worklet'
	const n = WAVE_RING_POINTS
	const xs = new Array<number>(n)
	const ys = new Array<number>(n)

	for (let i = 0; i < n; i++) {
		const theta = WAVE_RING_ANGLES[i]
		const r = computeHarmonicWaveRadiusAtAngle(
			theta,
			baseRadius,
			minRadius,
			maxWaveAmp,
			amp1,
			amp2,
			amp3,
			harm1,
			harm2,
			harm3,
			phase1,
			phase2,
			phase3,
			envelopePhase,
		)
		xs[i] = center + r * WAVE_RING_COS[i]
		ys[i] = center + r * WAVE_RING_SIN[i]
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

// waveParams layout: [bass, mid, treble, phase1, phase2, phase3, envelopePhase, beatPulse, midPulse, playBlend]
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
	const cx = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		const energy = Math.min(1, bass * 0.55 + mid * 0.3 + treble * 0.15)
		const r = computeHarmonicWaveRadiusAtAngle(
			spec.angleRad,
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
		return center + r * spec.cos
	}, [center, maxBarHeight, minRadius, spec.angleRad, spec.cos, waveParams])

	const cy = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		const energy = Math.min(1, bass * 0.55 + mid * 0.3 + treble * 0.15)
		const r = computeHarmonicWaveRadiusAtAngle(
			spec.angleRad,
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
		return center + r * spec.sin
	}, [center, maxBarHeight, minRadius, spec.angleRad, spec.sin, waveParams])

	const glowR = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		const beat = p[7]
		const midP = p[8]
		const blend = p[9]
		const pulse = spec.isPrimary ? beat : midP * 0.7 + p[2] * 0.3
		return (
			spec.glowRadius * (0.9 + pulse * (spec.isPrimary ? 0.92 : 0.6) * blend)
		)
	}, [spec.glowRadius, spec.isPrimary, waveParams])

	const coreR = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		const beat = p[7]
		const midP = p[8]
		const blend = p[9]
		const pulse = spec.isPrimary ? beat : midP * 0.65
		return (
			spec.coreRadius * (1 + pulse * (spec.isPrimary ? 0.42 : 0.25) * blend)
		)
	}, [spec.coreRadius, spec.isPrimary, waveParams])

	const glowOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		const beat = p[7]
		const midP = p[8]
		const blend = p[9]
		const idle = spec.isPrimary ? 0.26 : 0.2
		const active = spec.isPrimary
			? 0.22 + beat * 0.68
			: 0.18 + midP * 0.48 + p[2] * 0.16
		return idle * (1 - blend) + Math.min(0.95, active) * blend
	}, [spec.isPrimary, waveParams])

	const coreOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		const beat = p[7]
		const midP = p[8]
		const blend = p[9]
		const idle = spec.isPrimary ? 0.56 : 0.46
		const active = spec.isPrimary
			? 0.48 + beat * 0.52
			: 0.38 + midP * 0.46 + p[2] * 0.16
		return idle * (1 - blend) + Math.min(1, active) * blend
	}, [spec.isPrimary, waveParams])

	const starPath = useDerivedValue(() => {
		'worklet'
		if (!spec.isPrimary) return Skia.PathBuilder.Make().build()
		const p = waveParams.value
		const beat = p[7]
		const blend = p[9]
		const rayLen = (isCompact ? 4.8 : 8.8) * beat * blend
		return buildCrossStarPath(cx.value, cy.value, rayLen)
	}, [cx, cy, isCompact, spec.isPrimary, waveParams])

	const starOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return spec.isPrimary ? Math.min(1, p[7] * p[9] * 1.15) : 0
	}, [spec.isPrimary, waveParams])

	return (
		<Group>
			<Circle
				cx={cx}
				cy={cy}
				r={glowR}
				color={spec.color}
				opacity={glowOpacity}
			>
				<BlurMask
					blur={isCompact ? 3.5 : 5.5}
					style='normal'
				/>
			</Circle>
			{spec.isPrimary && (
				<Path
					path={starPath}
					color='#FFFDF2'
					style='fill'
					opacity={starOpacity}
				/>
			)}
			{spec.isPrimary && (
				<Path
					path={starPath}
					color='#FFFDF2'
					style='stroke'
					strokeWidth={0.85}
					strokeCap='round'
					opacity={starOpacity}
				/>
			)}
			<Circle
				cx={cx}
				cy={cy}
				r={coreR}
				color={spec.color}
				opacity={coreOpacity}
			/>
		</Group>
	)
})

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
	const cx = useDerivedValue(() => {
		'worklet'
		const val = frequencyData.value[spec.barIndex] || 0
		const barHeight = Math.min(
			Math.max(val * maxBarHeight, minBarHeight),
			maxBarHeight,
		)
		return center + (baseRadius + barHeight) * spec.cos
	}, [
		baseRadius,
		center,
		frequencyData,
		maxBarHeight,
		minBarHeight,
		spec.barIndex,
		spec.cos,
	])

	const cy = useDerivedValue(() => {
		'worklet'
		const val = frequencyData.value[spec.barIndex] || 0
		const barHeight = Math.min(
			Math.max(val * maxBarHeight, minBarHeight),
			maxBarHeight,
		)
		return center + (baseRadius + barHeight) * spec.sin
	}, [
		baseRadius,
		center,
		frequencyData,
		maxBarHeight,
		minBarHeight,
		spec.barIndex,
		spec.sin,
	])

	const glowR = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		const pulse = spec.isPrimary ? b[0] : b[1] * 0.7
		return (
			spec.glowRadius * (0.85 + pulse * (spec.isPrimary ? 0.9 : 0.55) * b[2])
		)
	}, [beatState, spec.glowRadius, spec.isPrimary])

	const glowOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		const blend = b[2]
		const idle = spec.isPrimary ? 0.24 : 0.18
		const active = spec.isPrimary ? 0.2 + b[0] * 0.7 : 0.18 + b[1] * 0.5
		return idle * (1 - blend) + Math.min(0.95, active) * blend
	}, [beatState, spec.isPrimary])

	const coreOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		const blend = b[2]
		const idle = spec.isPrimary ? 0.54 : 0.44
		const active = spec.isPrimary ? 0.45 + b[0] * 0.55 : 0.36 + b[1] * 0.52
		return idle * (1 - blend) + Math.min(1, active) * blend
	}, [beatState, spec.isPrimary])

	const starPath = useDerivedValue(() => {
		'worklet'
		if (!spec.isPrimary) return Skia.PathBuilder.Make().build()
		const b = beatState.value
		return buildCrossStarPath(
			cx.value,
			cy.value,
			(isCompact ? 4.5 : 8.2) * b[0] * b[2],
		)
	}, [beatState, cx, cy, isCompact, spec.isPrimary])

	const starOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return spec.isPrimary ? Math.min(1, b[0] * b[2] * 1.15) : 0
	}, [beatState, spec.isPrimary])

	return (
		<Group>
			<Circle
				cx={cx}
				cy={cy}
				r={glowR}
				color={spec.color}
				opacity={glowOpacity}
			>
				<BlurMask
					blur={isCompact ? 3.5 : 5}
					style='normal'
				/>
			</Circle>
			{spec.isPrimary && (
				<Path
					path={starPath}
					color='#FFFDF2'
					style='fill'
					opacity={starOpacity}
				/>
			)}
			<Circle
				cx={cx}
				cy={cy}
				r={spec.coreRadius}
				color={spec.color}
				opacity={coreOpacity}
			/>
		</Group>
	)
})

const RingAttachedFairyLightDot = memo(function RingAttachedFairyLightDot({
	spec,
	center,
	radiusSv,
	isCompact,
	beatState,
}: {
	spec: FairyLightSpec
	center: number
	radiusSv: SharedValue<number>
	isCompact: boolean
	beatState: SharedValue<Float32Array>
}) {
	const cx = useDerivedValue(() => {
		'worklet'
		return center + radiusSv.value * spec.cos
	}, [center, radiusSv, spec.cos])

	const cy = useDerivedValue(() => {
		'worklet'
		return center + radiusSv.value * spec.sin
	}, [center, radiusSv, spec.sin])

	const glowR = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		const pulse = spec.isPrimary ? b[0] : b[1] * 0.72
		return (
			spec.glowRadius * (0.9 + pulse * (spec.isPrimary ? 0.92 : 0.58) * b[2])
		)
	}, [beatState, spec.glowRadius, spec.isPrimary])

	const glowOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		const blend = b[2]
		const idle = spec.isPrimary ? 0.26 : 0.2
		const active = spec.isPrimary ? 0.22 + b[0] * 0.68 : 0.18 + b[1] * 0.5
		return idle * (1 - blend) + Math.min(0.95, active) * blend
	}, [beatState, spec.isPrimary])

	const coreOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		const blend = b[2]
		const idle = spec.isPrimary ? 0.56 : 0.46
		const active = spec.isPrimary ? 0.48 + b[0] * 0.52 : 0.38 + b[1] * 0.5
		return idle * (1 - blend) + Math.min(1, active) * blend
	}, [beatState, spec.isPrimary])

	const starPath = useDerivedValue(() => {
		'worklet'
		if (!spec.isPrimary) return Skia.PathBuilder.Make().build()
		const b = beatState.value
		return buildCrossStarPath(
			cx.value,
			cy.value,
			(isCompact ? 4.8 : 8.5) * b[0] * b[2],
		)
	}, [beatState, cx, cy, isCompact, spec.isPrimary])

	const starOpacity = useDerivedValue(() => {
		'worklet'
		const b = beatState.value
		return spec.isPrimary ? Math.min(1, b[0] * b[2] * 1.15) : 0
	}, [beatState, spec.isPrimary])

	return (
		<Group>
			<Circle
				cx={cx}
				cy={cy}
				r={glowR}
				color={spec.color}
				opacity={glowOpacity}
			>
				<BlurMask
					blur={isCompact ? 3.5 : 5.5}
					style='normal'
				/>
			</Circle>
			{spec.isPrimary && (
				<Path
					path={starPath}
					color='#FFFDF2'
					style='fill'
					opacity={starOpacity}
				/>
			)}
			<Circle
				cx={cx}
				cy={cy}
				r={spec.coreRadius}
				color={spec.color}
				opacity={coreOpacity}
			/>
		</Group>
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
	const canvasPadding = maxBarHeight + GAP + 4
	const isCompact = maxBarHeight < 20
	const strokeWidth = isCompact ? 2.4 : 4
	const minBarHeight = isCompact ? 2 : 4
	const reduceMotion = useReducedMotion()
	const frequencyData = useSharedValue<Float32Array>(
		new Float32Array(BAR_COUNT).fill(0),
	)
	// [beatPulse, midPulse, playBlend]
	const beatState = useSharedValue<Float32Array>(
		new Float32Array([0, 0, isPlaying ? 1 : 0]),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const prevDataRef = useRef(new Float32Array(BAR_COUNT))
	const beatTrackerRef = useRef(createBeatTrackerState(isPlaying))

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
						beatState.set(
							new Float32Array([
								tracker.beatPulse,
								tracker.midPulse,
								tracker.playBlend,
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
						beatState.set(
							new Float32Array([
								tracker.beatPulse,
								tracker.midPulse,
								tracker.playBlend,
							]),
						)
						if (tracker.playBlend > 0.003) {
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
	const canvasPadding = maxBarHeight + GAP + 4
	const containerSize = size + canvasPadding * 2
	const center = size / 2 + canvasPadding
	const minRadius = size / 2 + GAP
	const isCompact = maxBarHeight < 20
	const primaryStroke = isCompact ? 1.8 : 2.5
	const secondaryStroke = isCompact ? 1.3 : 1.8
	const tertiaryStroke = isCompact ? 1.0 : 1.25
	const glowStroke = isCompact ? 3.2 : 5.0
	const reduceMotion = useReducedMotion()

	// [bass, mid, treble, phase1, phase2, phase3, envelopePhase, beatPulse, midPulse, playBlend]
	const waveParams = useSharedValue<Float32Array>(
		new Float32Array(
			christmasTheme
				? [0.16, 0.13, 0.1, 0, 0.9, 1.8, 0, 0, 0, isPlaying ? 1 : 0]
				: [0, 0, 0, 0, 0.9, 1.8, 0, 0, 0, 0],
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
				} else if (christmasTheme) {
					// 暂停时平滑收敛为安静柔和的微光常亮状态，避免僵硬突变
					stepBeatTracker(tracker, 0, 0, 0, dt, timestamp, false)
					s.bass = s.bass + (0.14 - s.bass) * 0.08
					s.mid = s.mid + (0.11 - s.mid) * 0.08
					s.treble = s.treble + (0.08 - s.treble) * 0.08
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
						christmasTheme ? tracker.beatPulse : 0,
						christmasTheme ? tracker.midPulse : 0,
						christmasTheme ? tracker.playBlend : 0,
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
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		const energy = Math.min(1, bass * 0.55 + mid * 0.3 + treble * 0.15)
		return buildCircularHarmonicWavePath(
			center,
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
	}, [center, minRadius, maxBarHeight])

	const secondaryRingPath = useDerivedValue(() => {
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		const energy = Math.min(1, bass * 0.4 + mid * 0.42 + treble * 0.18)
		return buildCircularHarmonicWavePath(
			center,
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
	}, [center, minRadius, maxBarHeight])

	const tertiaryRingPath = useDerivedValue(() => {
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		const energy = Math.min(1, bass * 0.35 + mid * 0.35 + treble * 0.3)
		return buildCircularHarmonicWavePath(
			center,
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
	}, [center, minRadius, maxBarHeight])

	const xmasFillOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.08 + p[7] * 0.1 * p[9]
	}, [waveParams])

	const xmasGlowOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.28 + p[7] * 0.46 * p[9]
	}, [waveParams])

	const xmasPrimaryLineOpacity = useDerivedValue(() => {
		'worklet'
		const p = waveParams.value
		return 0.78 + p[7] * 0.22 * p[9]
	}, [waveParams])

	const accentColor = secondaryColor ?? color
	const centerVec = vec(center, center)
	const primaryColors = christmasTheme
		? WAVE_SWEEP_COLORS
		: [color, accentColor, color, accentColor, color]
	const altColors = christmasTheme
		? WAVE_SWEEP_COLORS_REV
		: [accentColor, color, accentColor, color, accentColor]
	const glowColor = christmasTheme ? '#F2C572' : color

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

			{/* 第 3 条辅谐波圆环 */}
			<Path
				path={tertiaryRingPath}
				style='stroke'
				strokeWidth={tertiaryStroke}
				strokeJoin='round'
				opacity={christmasTheme ? 0.36 : 0.32}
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
				opacity={christmasTheme ? 0.6 : 0.56}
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
					blur={christmasTheme ? (isCompact ? 5 : 8.5) : isCompact ? 4 : 6}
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

			{/* 圣诞节拍驱动灯珠：严丝合缝附着在实时主波浪曲线上，无跑马灯 */}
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
	const canvasPadding = maxBarHeight + GAP + 4
	const containerSize = size + canvasPadding * 2
	const center = size / 2 + canvasPadding
	const baseRadius = size / 2 + GAP + 3
	const isCompact = maxBarHeight < 20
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

	// [beatPulse, midPulse, playBlend]
	const beatState = useSharedValue<Float32Array>(
		new Float32Array([0, 0, isPlaying ? 1 : 0]),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const beatTrackerRef = useRef(createBeatTrackerState(isPlaying))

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

				beatState.set(
					new Float32Array([
						tracker.beatPulse,
						tracker.midPulse,
						tracker.playBlend,
					]),
				)

				if ((!isPlaying || reduceMotion) && tracker.playBlend < 0.004) {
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
				style='stroke'
				strokeWidth={isCompact ? 1.1 : 1.5}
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
				color='#F2C572'
				style='stroke'
				strokeWidth={isCompact ? 3.5 : 5.8}
				opacity={glowOpacity}
			>
				<BlurMask
					blur={isCompact ? 4 : 7.5}
					style='normal'
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={innerRadius}
				style='stroke'
				strokeWidth={isCompact ? 1.5 : 2.1}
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
					radiusSv={innerRadius}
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
