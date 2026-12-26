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
	useFrameCallback,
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

interface FairyLightSpec {
	id: string
	angleRad: number
	radialJitter: number
	coreRadius: number
	glowRadius: number
	twinkleFreq: number
	phase: number
	color: string
}

const FAIRY_LIGHT_COUNT = 14
const FAIRY_LIGHTS: readonly FairyLightSpec[] = Array.from(
	{ length: FAIRY_LIGHT_COUNT },
	(_, i) => {
		const frac = i / FAIRY_LIGHT_COUNT
		const angleRad =
			frac * Math.PI * 2 - Math.PI / 2 + (i % 2 === 0 ? 0.04 : -0.05)
		const isWarmWhite = i % 2 === 0
		return {
			id: `fairy-${i}`,
			angleRad,
			radialJitter: (i % 3) * 1.4,
			coreRadius: isWarmWhite ? 1.55 : 1.9,
			glowRadius: isWarmWhite ? 4.4 : 5.4,
			twinkleFreq: 1.2 + (i % 5) * 0.28,
			phase: i * 1.37,
			color: isWarmWhite ? '#FFFDF5' : '#F8D88C',
		}
	},
)

const FairyLightDot = memo(function FairyLightDot({
	spec,
	center,
	radius,
	twinklePhase,
}: {
	spec: FairyLightSpec
	center: number
	radius: number
	twinklePhase: SharedValue<number>
}) {
	const r = radius + spec.radialJitter
	const cx = center + Math.cos(spec.angleRad) * r
	const cy = center + Math.sin(spec.angleRad) * r

	const coreOpacity = useDerivedValue(() => {
		'worklet'
		const wave =
			0.5 + 0.5 * Math.sin(twinklePhase.value * spec.twinkleFreq + spec.phase)
		return 0.24 + wave * 0.72
	}, [spec.phase, spec.twinkleFreq, twinklePhase])

	const glowOpacity = useDerivedValue(() => {
		'worklet'
		const wave =
			0.5 + 0.5 * Math.sin(twinklePhase.value * spec.twinkleFreq + spec.phase)
		return 0.14 + wave * 0.46
	}, [spec.phase, spec.twinkleFreq, twinklePhase])

	return (
		<Group>
			<Circle
				cx={cx}
				cy={cy}
				r={spec.glowRadius}
				color={spec.color}
				opacity={glowOpacity}
			>
				<BlurMask
					blur={4}
					style='normal'
				/>
			</Circle>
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

const FairyLightRing = memo(function FairyLightRing({
	center,
	radius,
	twinklePhase,
}: {
	center: number
	radius: number
	twinklePhase: SharedValue<number>
}) {
	return (
		<Group>
			{FAIRY_LIGHTS.map((spec) => (
				<FairyLightDot
					key={spec.id}
					spec={spec}
					center={center}
					radius={radius}
					twinklePhase={twinklePhase}
				/>
			))}
		</Group>
	)
})

function useTwinkleClock(active: boolean): SharedValue<number> {
	const reduceMotion = useReducedMotion()
	const twinklePhase = useSharedValue(0)
	const accumMs = useSharedValue(0)

	const frameCallback = useFrameCallback((frameInfo) => {
		'worklet'
		const dtMs = frameInfo.timeSincePreviousFrame ?? 16.6
		const nextAccum = accumMs.value + dtMs
		if (nextAccum < 48) {
			accumMs.set(nextAccum)
			return
		}
		accumMs.set(0)
		const next = twinklePhase.value + nextAccum / 1000
		twinklePhase.set(next > 3600 ? next - 3600 : next)
	}, false)

	useEffect(() => {
		frameCallback.setActive(active && !reduceMotion)
		return () => {
			frameCallback.setActive(false)
		}
	}, [active, frameCallback, reduceMotion])

	return twinklePhase
}

export const SpectrumVisualizer = memo(function SpectrumVisualizer({
	isPlaying,
	color = 'white',
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
	christmasTheme = false,
}: SpectrumVisualizerProps) {
	const canvasPadding = maxBarHeight + GAP + 4
	const strokeWidth = maxBarHeight < 20 ? 2.4 : 4
	const minBarHeight = maxBarHeight < 20 ? 2 : 4
	const frequencyData = useSharedValue<Float32Array>(
		new Float32Array(BAR_COUNT).fill(0),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const prevDataRef = useRef(new Float32Array(BAR_COUNT))

	const [isAppActive, setIsAppActive] = useState(
		AppState.currentState === 'active',
	)
	const twinklePhase = useTwinkleClock(christmasTheme && isAppActive)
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
		let animationFrameId: number
		let lastFrameTime = 0
		const TARGET_FPS = 30
		const FRAME_INTERVAL = 1000 / TARGET_FPS
		const DECAY_FACTOR = 0.9

		const animate = (timestamp: number) => {
			if (!isAppActive) return

			const elapsed = timestamp - lastFrameTime

			if (elapsed >= FRAME_INTERVAL) {
				lastFrameTime = timestamp - (elapsed % FRAME_INTERVAL)

				const newData = new Float32Array(BAR_COUNT)
				const rawData = bufferRef.current
				let hasSignal = false

				if (isPlaying) {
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

				if (!isPlaying && !hasSignal) {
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
	}, [frequencyData, isPlaying, isAppActive])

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
	const centerVec = vec(center, center)
	const haloSweepColors = [...PLAYER_CHRISTMAS_GOLD.haloSweepColors]

	const christmasContent = (
		<Group>
			<Circle
				cx={center}
				cy={center}
				r={size / 2 + GAP}
				style='stroke'
				strokeWidth={1.2}
				opacity={0.42}
			>
				<SweepGradient
					c={centerVec}
					colors={haloSweepColors}
				/>
			</Circle>
			<Path
				path={path}
				style='stroke'
				strokeWidth={strokeWidth + 2.2}
				strokeCap='round'
				opacity={0.34}
			>
				<SweepGradient
					c={centerVec}
					colors={haloSweepColors}
				/>
				<BlurMask
					blur={maxBarHeight < 20 ? 4 : 6}
					style='normal'
				/>
			</Path>
			<Path
				path={path}
				style='stroke'
				strokeWidth={strokeWidth}
				strokeCap='round'
				opacity={0.82}
			>
				<SweepGradient
					c={centerVec}
					colors={haloSweepColors}
				/>
			</Path>
			<FairyLightRing
				center={center}
				radius={size / 2 + GAP + Math.min(maxBarHeight * 0.42, 12)}
				twinklePhase={twinklePhase}
			/>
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
	const alpha = target > curr ? 0.26 : 0.12
	return curr + (target - curr) * alpha
}

/**
 * 构建绕封面一周的无缝闭合谐波圆环路径：
 * 每条波环由 3 条整数倍角频率正弦波叠加，并乘以平滑旋转的 `|sin(θ - ψ)|^1.85` 窗函数包络，
 * 再以闭合二次贝塞尔插值连接，确保 360° 无缝顺滑起伏且不杂乱。
 */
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
		// 周期为 π 的窗函数包络：在圆环上形成对称流转的柔和波峰，同时保持 360° 全周活跃且无缝闭合
		const envWave = Math.pow(Math.abs(Math.sin(theta - envelopePhase)), 1.85)
		const envelope = 0.44 + 0.56 * envWave

		const harmonic =
			amp1 * Math.sin(harm1 * theta - phase1) +
			amp2 * Math.sin(harm2 * theta + phase2) +
			amp3 * Math.sin(harm3 * theta - phase3)

		// 以正向外展为主、辅以柔和内收起伏，形成紧贴封面外缘流淌的声波圆环
		const radialOffset = envelope * maxWaveAmp * (0.48 + 0.52 * harmonic)
		const r = Math.max(minRadius, baseRadius + radialOffset)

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

/**
 * 环形谐波声波频谱（绕圆形歌曲封面一周）：
 * 3 条层叠谐波正弦圆环乘以 `|sin(θ - ψ)|^1.85` 窗函数，由低/中/高频实时 FFT 能量驱动起伏与旋转，
 * 自动融合当前播放器的主题色。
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
	const glowStroke = isCompact ? 3.0 : 4.6

	// [bass, mid, treble, phase1, phase2, phase3, envelopePhase]
	const waveParams = useSharedValue<Float32Array>(
		new Float32Array(
			christmasTheme
				? [0.16, 0.13, 0.1, 0, 0.9, 1.8, 0]
				: [0, 0, 0, 0, 0.9, 1.8, 0],
		),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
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
	const twinklePhase = useTwinkleClock(christmasTheme && isAppActive)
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
				if (isPlaying) {
					const rawData = bufferRef.current
					Orpheus.updateSpectrumData(rawData)

					const targetBass = sampleBandEnergy(rawData, 1, 12, 2)
					const targetMid = sampleBandEnergy(rawData, 12, 54, 7)
					const targetTreble = sampleBandEnergy(rawData, 54, 150, 12)

					const floorBass = Math.max(targetBass, christmasTheme ? 0.18 : 0.14)
					const floorMid = Math.max(targetMid, christmasTheme ? 0.14 : 0.11)
					const floorTreble = Math.max(
						targetTreble,
						christmasTheme ? 0.1 : 0.08,
					)

					s.bass = smoothWaveStep(s.bass, floorBass)
					s.mid = smoothWaveStep(s.mid, floorMid)
					s.treble = smoothWaveStep(s.treble, floorTreble)

					const energyBoost = 1 + s.bass * 0.8 + s.mid * 0.42
					s.phase1 = (s.phase1 + dt * 2.0 * energyBoost) % (Math.PI * 200)
					s.phase2 = (s.phase2 + dt * 1.55 * energyBoost) % (Math.PI * 200)
					s.phase3 = (s.phase3 + dt * 2.55 * energyBoost) % (Math.PI * 200)
					s.envelopePhase =
						(s.envelopePhase + dt * 0.55 * (0.85 + s.bass * 0.45)) %
						(Math.PI * 200)
				} else if (christmasTheme) {
					// 圣诞模式下暂停时保持柔和呼吸光环，不完全消失
					s.bass = s.bass + (0.16 - s.bass) * 0.08
					s.mid = s.mid + (0.13 - s.mid) * 0.08
					s.treble = s.treble + (0.1 - s.treble) * 0.08
					s.phase1 = (s.phase1 + dt * 0.52) % (Math.PI * 200)
					s.phase2 = (s.phase2 + dt * 0.38) % (Math.PI * 200)
					s.phase3 = (s.phase3 + dt * 0.62) % (Math.PI * 200)
					s.envelopePhase = (s.envelopePhase + dt * 0.22) % (Math.PI * 200)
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
					!isPlaying &&
					!christmasTheme &&
					s.bass === 0 &&
					s.mid === 0 &&
					s.treble === 0
				) {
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
	}, [waveParams, isPlaying, isAppActive, christmasTheme])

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

	const accentColor = secondaryColor ?? color
	const centerVec = vec(center, center)
	const primaryColors = christmasTheme
		? [...PLAYER_CHRISTMAS_GOLD.waveSweepColors]
		: [color, accentColor, color, accentColor, color]
	const altColors = christmasTheme
		? PLAYER_CHRISTMAS_GOLD.waveSweepColors.toReversed()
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
				opacity={christmasTheme ? 0.11 : 0.14}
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

			{/* 第 1 条主谐波圆环外柔光 */}
			<Path
				path={primaryRingPath}
				color={glowColor}
				style='stroke'
				strokeWidth={glowStroke}
				strokeJoin='round'
				opacity={christmasTheme ? 0.42 : 0.34}
			>
				<BlurMask
					blur={christmasTheme ? (isCompact ? 5 : 8) : isCompact ? 4 : 6}
					style='normal'
				/>
			</Path>

			{/* 第 1 条主谐波圆环主高光线 */}
			<Path
				path={primaryRingPath}
				style='stroke'
				strokeWidth={primaryStroke}
				strokeJoin='round'
				opacity={christmasTheme ? 0.94 : 0.9}
			>
				<SweepGradient
					c={centerVec}
					colors={primaryColors}
				/>
			</Path>

			{christmasTheme && (
				<FairyLightRing
					center={center}
					radius={minRadius + Math.min(maxBarHeight * 0.34, 10)}
					twinklePhase={twinklePhase}
				/>
			)}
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
 * 关闭音频频谱时，播放器圣诞主题下的独立香槟金呼吸灯串光环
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

	const twinklePhase = useTwinkleClock(isAppActive)
	const breathPhase = useSharedValue(0)
	const breathAccumMs = useSharedValue(0)

	const breathCallback = useFrameCallback((frameInfo) => {
		'worklet'
		const dtMs = frameInfo.timeSincePreviousFrame ?? 16.6
		const nextAccum = breathAccumMs.value + dtMs
		if (nextAccum < 48) {
			breathAccumMs.set(nextAccum)
			return
		}
		breathAccumMs.set(0)
		const speed = isPlaying ? 1.35 : 0.72
		const next = breathPhase.value + (nextAccum / 1000) * speed
		breathPhase.set(next > 3600 ? next - 3600 : next)
	}, false)

	useEffect(() => {
		breathCallback.setActive(isAppActive && !reduceMotion)
		return () => {
			breathCallback.setActive(false)
		}
	}, [breathCallback, isAppActive, reduceMotion])

	const innerRadius = useDerivedValue(() => {
		'worklet'
		return baseRadius + Math.sin(breathPhase.value) * (isCompact ? 1.4 : 2.3)
	}, [baseRadius, breathPhase, isCompact])

	const outerRadius = useDerivedValue(() => {
		'worklet'
		return (
			baseRadius +
			(isCompact ? 5.5 : 8.5) +
			Math.sin(breathPhase.value + 1.1) * (isCompact ? 1.8 : 2.8)
		)
	}, [baseRadius, breathPhase, isCompact])

	const innerOpacity = useDerivedValue(() => {
		'worklet'
		return 0.62 + 0.22 * (0.5 + 0.5 * Math.sin(breathPhase.value))
	}, [breathPhase])

	const outerOpacity = useDerivedValue(() => {
		'worklet'
		return 0.28 + 0.18 * (0.5 + 0.5 * Math.sin(breathPhase.value + 1.1))
	}, [breathPhase])

	const centerVec = vec(center, center)
	const haloSweepColors = [...PLAYER_CHRISTMAS_GOLD.haloSweepColors]
	const altSweepColors = PLAYER_CHRISTMAS_GOLD.waveSweepColors.toReversed()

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
				opacity={0.1}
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
					colors={altSweepColors}
				/>
			</Circle>
			<Circle
				cx={center}
				cy={center}
				r={innerRadius}
				color='#F2C572'
				style='stroke'
				strokeWidth={isCompact ? 3.5 : 5.5}
				opacity={0.34}
			>
				<BlurMask
					blur={isCompact ? 4 : 7}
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
					colors={haloSweepColors}
				/>
			</Circle>
			<FairyLightRing
				center={center}
				radius={baseRadius + (isCompact ? 4.5 : 7)}
				twinklePhase={twinklePhase}
			/>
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
