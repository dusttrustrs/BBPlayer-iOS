import { Orpheus, SPECTRUM_SIZE } from '@bbplayer/orpheus'
import {
	BlurMask,
	Canvas,
	LinearGradient,
	Mask,
	Path,
	Rect,
	Skia,
	vec,
} from '@shopify/react-native-skia'
import { useEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import { useDerivedValue, useSharedValue } from 'react-native-reanimated'

interface SpectrumVisualizerProps {
	isPlaying: boolean
	color?: string
	size: number
	verticalVisibleSpan?: number
	maxBarHeight?: number
}

interface HarmonicWaveVisualizerProps {
	isPlaying: boolean
	color?: string
	secondaryColor?: string
	width: number
	height?: number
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

// 谐波声波：预计算采样坐标 u ∈ [0, 1] 与 sin(uπ)^1.85 边缘窗函数
const WAVE_SEGMENTS = 68
const WAVE_U = Array.from(
	{ length: WAVE_SEGMENTS + 1 },
	(_, i) => i / WAVE_SEGMENTS,
)
const WAVE_EDGE_WINDOW = WAVE_U.map((u) =>
	Math.pow(Math.max(0, Math.sin(u * Math.PI)), 1.85),
)

export const SpectrumVisualizer = ({
	isPlaying,
	color = 'white',
	size,
	verticalVisibleSpan,
	maxBarHeight = MAX_BAR_HEIGHT,
}: SpectrumVisualizerProps) => {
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
	const alpha = target > curr ? 0.26 : 0.12
	return curr + (target - curr) * alpha
}

function buildHarmonicWavePath(
	width: number,
	midY: number,
	maxAmp: number,
	amp1: number,
	amp2: number,
	amp3: number,
	freq1: number,
	freq2: number,
	freq3: number,
	phase1: number,
	phase2: number,
	phase3: number,
	closeToBaseline = false,
) {
	'worklet'
	const builder = Skia.PathBuilder.Make()
	const twoPi = Math.PI * 2
	const count = WAVE_U.length

	let prevX = 0
	let prevY = midY
	builder.moveTo(0, midY)

	for (let i = 1; i < count; i++) {
		const u = WAVE_U[i]
		const env = WAVE_EDGE_WINDOW[i]
		const harmonic =
			amp1 * Math.sin(twoPi * freq1 * u - phase1) +
			amp2 * Math.sin(twoPi * freq2 * u + phase2) +
			amp3 * Math.sin(twoPi * freq3 * u - phase3)
		const x = u * width
		const y = midY + env * maxAmp * harmonic

		if (i === 1) {
			builder.lineTo(x, y)
		} else {
			const cx = (prevX + x) * 0.5
			const cy = (prevY + y) * 0.5
			builder.quadTo(prevX, prevY, cx, cy)
		}
		prevX = x
		prevY = y
	}

	builder.lineTo(width, midY)
	if (closeToBaseline) {
		builder.lineTo(0, midY)
		builder.close()
	}
	return builder.build()
}

/**
 * 谐波声波频谱：
 * 使用 3 条叠加正弦谐波并乘以 `sin(uπ)^1.85` 边缘窗函数，
 * 由实时音频低/中/高频能量驱动起伏与相位推进，并自动融入当前播放器主题色。
 */
export const HarmonicWaveVisualizer = ({
	isPlaying,
	color = '#FFFFFF',
	secondaryColor,
	width,
	height = 48,
}: HarmonicWaveVisualizerProps) => {
	// [bass, mid, treble, phase1, phase2, phase3]
	const waveParams = useSharedValue<Float32Array>(
		new Float32Array([0, 0, 0, 0, 0.9, 1.8]),
	)
	const bufferRef = useRef(new Float32Array(SPECTRUM_SIZE))
	const smoothRef = useRef({
		bass: 0,
		mid: 0,
		treble: 0,
		phase1: 0,
		phase2: 0.9,
		phase3: 1.8,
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
				if (isPlaying) {
					const rawData = bufferRef.current
					Orpheus.updateSpectrumData(rawData)

					const targetBass = sampleBandEnergy(rawData, 1, 12, 2)
					const targetMid = sampleBandEnergy(rawData, 12, 54, 7)
					const targetTreble = sampleBandEnergy(rawData, 54, 150, 12)

					// 保留柔和的呼吸基线，确保轻柔段落也有优雅的音浪起伏而不杂乱
					const floorBass = Math.max(targetBass, 0.14)
					const floorMid = Math.max(targetMid, 0.11)
					const floorTreble = Math.max(targetTreble, 0.08)

					s.bass = smoothWaveStep(s.bass, floorBass)
					s.mid = smoothWaveStep(s.mid, floorMid)
					s.treble = smoothWaveStep(s.treble, floorTreble)

					const energyBoost = 1 + s.bass * 0.85 + s.mid * 0.45
					s.phase1 = (s.phase1 + dt * 2.3 * energyBoost) % (Math.PI * 200)
					s.phase2 = (s.phase2 + dt * 1.75 * energyBoost) % (Math.PI * 200)
					s.phase3 = (s.phase3 + dt * 2.95 * energyBoost) % (Math.PI * 200)
				} else {
					s.bass *= 0.86
					s.mid *= 0.86
					s.treble *= 0.86
					s.phase1 += dt * 0.65
					s.phase2 += dt * 0.5
					s.phase3 += dt * 0.8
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
					]),
				)

				if (!isPlaying && s.bass === 0 && s.mid === 0 && s.treble === 0) {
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
	}, [waveParams, isPlaying, isAppActive])

	const safeWidth = Math.max(80, width)
	const safeHeight = Math.max(24, height)
	const midY = safeHeight * 0.5
	const maxAmp = safeHeight * 0.42

	const primaryWavePath = useDerivedValue(() => {
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		return buildHarmonicWavePath(
			safeWidth,
			midY,
			maxAmp,
			0.56 * bass + 0.14 * mid,
			0.3 * mid + 0.08 * bass,
			0.16 * treble + 0.06 * mid,
			1.55,
			2.9,
			4.35,
			p[3],
			p[4],
			p[5],
		)
	}, [safeWidth, midY, maxAmp])

	const primaryFillPath = useDerivedValue(() => {
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		return buildHarmonicWavePath(
			safeWidth,
			midY,
			maxAmp,
			0.56 * bass + 0.14 * mid,
			0.3 * mid + 0.08 * bass,
			0.16 * treble + 0.06 * mid,
			1.55,
			2.9,
			4.35,
			p[3],
			p[4],
			p[5],
			true,
		)
	}, [safeWidth, midY, maxAmp])

	const secondaryWavePath = useDerivedValue(() => {
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		return buildHarmonicWavePath(
			safeWidth,
			midY,
			maxAmp * 0.84,
			0.48 * mid + 0.16 * bass,
			0.32 * bass + 0.1 * treble,
			0.18 * treble + 0.06 * mid,
			2.05,
			3.45,
			4.9,
			-p[3] * 0.82 + 1.15,
			-p[4] * 1.08 + 0.4,
			p[5] * 0.88 + 2.0,
		)
	}, [safeWidth, midY, maxAmp])

	const tertiaryWavePath = useDerivedValue(() => {
		const p = waveParams.value
		const bass = p[0]
		const mid = p[1]
		const treble = p[2]
		return buildHarmonicWavePath(
			safeWidth,
			midY,
			maxAmp * 0.66,
			0.46 * bass + 0.12 * treble,
			0.34 * mid + 0.08 * bass,
			0.2 * treble,
			1.2,
			2.4,
			3.85,
			p[3] * 0.62 + 2.35,
			p[4] * 0.78 + 1.4,
			-p[5] * 1.12 + 0.6,
		)
	}, [safeWidth, midY, maxAmp])

	const accentColor = secondaryColor ?? color

	return (
		<View
			style={{
				width: safeWidth,
				height: safeHeight,
				pointerEvents: 'none',
			}}
		>
			<Canvas style={{ flex: 1 }}>
				{/* 柔光主波填充，增强起伏层次 */}
				<Path
					path={primaryFillPath}
					style='fill'
					opacity={0.14}
				>
					<LinearGradient
						start={vec(0, 0)}
						end={vec(safeWidth, 0)}
						colors={[
							'transparent',
							accentColor,
							color,
							accentColor,
							'transparent',
						]}
						positions={[0, 0.2, 0.5, 0.8, 1]}
					/>
				</Path>

				{/* 第 3 条辅谐波（轻盈背景层次） */}
				<Path
					path={tertiaryWavePath}
					style='stroke'
					strokeWidth={1.3}
					strokeCap='round'
					strokeJoin='round'
					opacity={0.32}
				>
					<LinearGradient
						start={vec(0, 0)}
						end={vec(safeWidth, 0)}
						colors={[
							'transparent',
							accentColor,
							color,
							accentColor,
							'transparent',
						]}
						positions={[0, 0.18, 0.5, 0.82, 1]}
					/>
				</Path>

				{/* 第 2 条次谐波（错相律动） */}
				<Path
					path={secondaryWavePath}
					style='stroke'
					strokeWidth={1.8}
					strokeCap='round'
					strokeJoin='round'
					opacity={0.56}
				>
					<LinearGradient
						start={vec(0, 0)}
						end={vec(safeWidth, 0)}
						colors={['transparent', color, accentColor, color, 'transparent']}
						positions={[0, 0.16, 0.5, 0.84, 1]}
					/>
				</Path>

				{/* 第 1 条主谐波柔光晕 */}
				<Path
					path={primaryWavePath}
					color={color}
					style='stroke'
					strokeWidth={4.2}
					strokeCap='round'
					strokeJoin='round'
					opacity={0.34}
				>
					<BlurMask
						blur={6}
						style='normal'
					/>
				</Path>

				{/* 第 1 条主谐波高光主线 */}
				<Path
					path={primaryWavePath}
					style='stroke'
					strokeWidth={2.4}
					strokeCap='round'
					strokeJoin='round'
					opacity={0.92}
				>
					<LinearGradient
						start={vec(0, 0)}
						end={vec(safeWidth, 0)}
						colors={[
							'transparent',
							accentColor,
							color,
							accentColor,
							'transparent',
						]}
						positions={[0, 0.15, 0.5, 0.85, 1]}
					/>
				</Path>
			</Canvas>
		</View>
	)
}
