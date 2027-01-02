import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, {
	Circle,
	Defs,
	G,
	LinearGradient,
	Path,
	Rect,
	Stop,
} from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import {
	getNewYearPieces,
	subscribeNewYearImpact,
	subscribeNewYearPieces,
	subscribeNewYearSpill,
	type NewYearImpactEvent,
	type NewYearPieceKind,
	type NewYearSettledPiece,
	type NewYearSpillEvent,
} from '@/components/festival/newYearBarBridge'

import {
	getSnowBins,
	MAX_SNOW_UP_PX,
	SNOW_BIN_COUNT,
	subscribeSnowBins,
	subscribeSnowImpact,
	subscribeSnowSpill,
	type SnowImpactEvent,
	type SnowSpillEvent,
} from './christmasSnowBridge'

const CAP_HEIGHT = 13
const BASELINE_Y = 8.2
const MAX_SNOW_UP = MAX_SNOW_UP_PX
const SVG_WIDTH = 320
const BIN_EPSILON = 0.004

interface NowPlayingBarSnowCapProps {
	isDark: boolean
}

function buildSnowMoundPaths(bins: number[]): {
	fillPath: string
	shadowPath: string
} | null {
	const count = bins.length
	if (count < 2) return null

	const runs: [number, number][] = []
	let runStart = -1
	for (let i = 0; i < count; i++) {
		if (bins[i] > BIN_EPSILON) {
			if (runStart === -1) runStart = i
		} else if (runStart !== -1) {
			runs.push([runStart, i - 1])
			runStart = -1
		}
	}
	if (runStart !== -1) {
		runs.push([runStart, count - 1])
	}

	if (runs.length === 0) return null

	const step = SVG_WIDTH / (count - 1)
	const buildPathForRuns = (yOffset: number): string => {
		const segments: string[] = []
		for (const [start, end] of runs) {
			const leftIdx = Math.max(0, start - 1)
			const rightIdx = Math.min(count - 1, end + 1)

			const topPts: { x: number; y: number }[] = []
			const bottomPts: { x: number; y: number }[] = []

			for (let i = leftIdx; i <= rightIdx; i++) {
				const val = i < start || i > end ? 0 : Math.max(0, Math.min(1, bins[i]))
				const x = i * step
				const topY =
					val <= 0
						? BASELINE_Y + yOffset
						: Math.max(0.6, BASELINE_Y - val * MAX_SNOW_UP + yOffset)

				// Downward seepage activates progressively only after local snow thickens
				const seepFactor = Math.max(0, (val - 0.16) / 0.84)
				const seepWave =
					1.7 +
					1.15 * (0.5 + 0.5 * Math.sin(i * 0.72 + 0.5)) +
					0.45 * (0.5 + 0.5 * Math.cos(i * 1.45))
				const bottomY =
					val <= 0
						? BASELINE_Y + yOffset
						: Math.min(
								CAP_HEIGHT - 0.4,
								BASELINE_Y + seepFactor * seepWave + yOffset,
							)

				topPts.push({ x, y: topY })
				bottomPts.push({ x, y: bottomY })
			}

			if (topPts.length < 2) continue

			// Top ridge: left -> right
			let d = `M ${topPts[0].x.toFixed(1)} ${topPts[0].y.toFixed(1)}`
			for (let k = 0; k < topPts.length - 1; k++) {
				const curr = topPts[k]
				const next = topPts[k + 1]
				const midX = (curr.x + next.x) * 0.5
				const midY = (curr.y + next.y) * 0.5
				d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`
			}
			const topLast = topPts[topPts.length - 1]
			d += ` L ${topLast.x.toFixed(1)} ${topLast.y.toFixed(1)}`

			// Progressive downward seepage lip: right -> left
			for (let k = bottomPts.length - 1; k >= 1; k--) {
				const curr = bottomPts[k]
				const prev = bottomPts[k - 1]
				const midX = (curr.x + prev.x) * 0.5
				const midY = (curr.y + prev.y) * 0.5
				d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`
			}
			const botFirst = bottomPts[0]
			d += ` Q ${botFirst.x.toFixed(1)} ${botFirst.y.toFixed(1)} ${topPts[0].x.toFixed(1)} ${topPts[0].y.toFixed(1)} Z`
			segments.push(d)
		}
		return segments.join(' ')
	}

	const fillPath = buildPathForRuns(0)
	if (!fillPath) return null
	const shadowPath = buildPathForRuns(0.6)
	return { fillPath, shadowPath }
}

const LandingMeltPuff = memo(function LandingMeltPuff({
	event,
	isDark,
	onDone,
}: {
	event: SnowImpactEvent
	isDark: boolean
	onDone: (id: number) => void
}) {
	const progress = useSharedValue(0)
	const puffSize = Math.max(
		4,
		Math.min(11, event.isCrystal ? event.size * 0.72 : event.size * 1.1),
	)

	useEffect(() => {
		const id = event.id
		progress.set(0)
		progress.set(
			withTiming(
				1,
				{ duration: 340, easing: Easing.out(Easing.cubic) },
				(finished) => {
					'worklet'
					if (finished) {
						scheduleOnRN(onDone, id)
					}
				},
			),
		)
		return () => cancelAnimation(progress)
	}, [event.id, onDone, progress])

	const animatedStyle = useAnimatedStyle(() => {
		const t = progress.value
		return {
			opacity: (1 - t) * 0.82,
			transform: [
				{ translateY: t * 2.5 },
				{ scaleX: 0.9 + t * 0.75 },
				{ scaleY: Math.max(0.2, 0.9 - t * 0.62) },
			],
		}
	})

	return (
		<Animated.View
			style={[
				styles.meltPuff,
				{
					left: `${event.u * 100}%`,
					top: BASELINE_Y - event.surfaceYOffset - puffSize * 0.35,
					width: puffSize,
					height: puffSize * 0.7,
					borderRadius: puffSize * 0.5,
					marginLeft: -puffSize * 0.5,
					backgroundColor: isDark ? '#FFFFFF' : '#CBE6FD',
				},
				animatedStyle,
			]}
		/>
	)
})

const LandingMeltLayer = memo(function LandingMeltLayer({
	isDark,
}: {
	isDark: boolean
}) {
	const [puffs, setPuffs] = useState<SnowImpactEvent[]>([])

	const removePuff = useCallback((id: number) => {
		setPuffs((prev) => prev.filter((item) => item.id !== id))
	}, [])

	useEffect(() => {
		return subscribeSnowImpact((event) => {
			setPuffs((prev) => [...prev.slice(-7), event])
		})
	}, [])

	if (puffs.length === 0) return null

	return (
		<View
			pointerEvents='none'
			style={StyleSheet.absoluteFill}
		>
			{puffs.map((event) => (
				<LandingMeltPuff
					key={event.id}
					event={event}
					isDark={isDark}
					onDone={removePuff}
				/>
			))}
		</View>
	)
})

interface EdgeSpillCrumbSpec {
	id: number
	side: 'left' | 'right'
	xPercent: number
	size: number
	vx: number
	fallY: number
}

const EdgeSpillCrumb = memo(function EdgeSpillCrumb({
	spec,
	isDark,
	onDone,
}: {
	spec: EdgeSpillCrumbSpec
	isDark: boolean
	onDone: (id: number) => void
}) {
	const progress = useSharedValue(0)

	useEffect(() => {
		const crumbId = spec.id
		progress.set(0)
		progress.set(
			withTiming(
				1,
				{ duration: 820, easing: Easing.out(Easing.quad) },
				(finished) => {
					'worklet'
					if (finished) {
						scheduleOnRN(onDone, crumbId)
					}
				},
			),
		)
		return () => cancelAnimation(progress)
	}, [onDone, progress, spec.id])

	const animatedStyle = useAnimatedStyle(() => {
		const t = progress.value
		const x = spec.vx * t
		const y = -3.5 * t + (spec.fallY + 3.5) * (t * t)
		const opacity = t < 0.12 ? t / 0.12 : (1 - t) * 0.92
		const scale = 1 - t * 0.35
		return {
			opacity,
			transform: [{ translateX: x }, { translateY: y }, { scale }],
		}
	})

	return (
		<Animated.View
			style={[
				styles.spillCrumb,
				{
					left: `${spec.xPercent}%`,
					width: spec.size,
					height: spec.size,
					borderRadius: spec.size / 2,
					backgroundColor: isDark ? '#FFFFFF' : '#BCE0FA',
				},
				animatedStyle,
			]}
		/>
	)
})

const EdgeSpillLayer = memo(function EdgeSpillLayer({
	isDark,
}: {
	isDark: boolean
}) {
	const [crumbs, setCrumbs] = useState<EdgeSpillCrumbSpec[]>([])

	const removeCrumb = useCallback((id: number) => {
		setCrumbs((prev) => prev.filter((item) => item.id !== id))
	}, [])

	useEffect(() => {
		return subscribeSnowSpill((event: SnowSpillEvent) => {
			const dir = event.side === 'left' ? -1 : 1
			const nextCrumb: EdgeSpillCrumbSpec = {
				id: event.id,
				side: event.side,
				xPercent: Math.max(1, Math.min(98, event.u * 100)),
				size: 3.4 + event.strength * 2.6,
				vx: dir * (12 + (event.id % 14)),
				fallY: 42 + (event.id % 23),
			}
			setCrumbs((prev) => [...prev.slice(-5), nextCrumb])
		})
	}, [])

	if (crumbs.length === 0) return null

	return (
		<View
			pointerEvents='none'
			style={styles.spillLayer}
		>
			{crumbs.map((spec) => (
				<EdgeSpillCrumb
					key={spec.id}
					spec={spec}
					isDark={isDark}
					onDone={removeCrumb}
				/>
			))}
		</View>
	)
})

/**
 * 底部播放器栏顶缘 64-bin 细腻物理积雪层：
 * - 初始无雪，通过指数阻尼 rAF 平滑鼓起融合（静止时 0 CPU）
 * - 配合落地融化光晕，以及渐进式下渗与两侧边缘洒落
 */
export const NowPlayingBarSnowCap = memo(function NowPlayingBarSnowCap({
	isDark,
}: NowPlayingBarSnowCapProps) {
	const targetBinsRef = useRef<number[]>(getSnowBins())
	const renderedBinsRef = useRef<number[]>(getSnowBins())
	const rafIdRef = useRef<number | null>(null)
	const lastFrameMsRef = useRef<number>(0)
	const lastCommitMsRef = useRef<number>(0)
	const [displayBins, setDisplayBins] = useState<number[]>(() => getSnowBins())

	useEffect(() => {
		const stopLoop = () => {
			if (rafIdRef.current !== null) {
				cancelAnimationFrame(rafIdRef.current)
				rafIdRef.current = null
			}
		}

		const tick = (nowMs: number) => {
			const dt =
				lastFrameMsRef.current > 0
					? Math.min(50, Math.max(0, nowMs - lastFrameMsRef.current))
					: 16
			lastFrameMsRef.current = nowMs

			const alpha = 1 - Math.exp(-dt / 185)
			const target = targetBinsRef.current
			const rendered = renderedBinsRef.current
			let maxDiff = 0

			for (let i = 0; i < SNOW_BIN_COUNT; i++) {
				const tgt = target[i] ?? 0
				const cur = rendered[i] ?? 0
				const diff = tgt - cur
				const absDiff = Math.abs(diff)
				if (absDiff > maxDiff) maxDiff = absDiff
				rendered[i] = cur + diff * alpha
			}

			if (maxDiff <= 0.0018) {
				for (let i = 0; i < SNOW_BIN_COUNT; i++) {
					rendered[i] = target[i] ?? 0
				}
				setDisplayBins([...rendered])
				rafIdRef.current = null
				return
			}

			if (nowMs - lastCommitMsRef.current >= 30) {
				lastCommitMsRef.current = nowMs
				setDisplayBins([...rendered])
			}

			rafIdRef.current = requestAnimationFrame(tick)
		}

		const startLoop = () => {
			if (rafIdRef.current !== null) return
			lastFrameMsRef.current = 0
			lastCommitMsRef.current = 0
			rafIdRef.current = requestAnimationFrame(tick)
		}

		const unsubscribe = subscribeSnowBins((nextBins, immediate) => {
			targetBinsRef.current = nextBins
			if (immediate) {
				stopLoop()
				renderedBinsRef.current = [...nextBins]
				setDisplayBins([...nextBins])
				return
			}
			startLoop()
		})

		return () => {
			unsubscribe()
			stopLoop()
		}
	}, [])

	const paths = useMemo(() => buildSnowMoundPaths(displayBins), [displayBins])

	const topColor = '#FFFFFF'
	const midColor = isDark ? '#EBF5FF' : '#E2F1FF'
	const bottomColor = isDark ? '#D6EAFF' : '#CBE4FF'
	const shadowColor = isDark
		? 'rgba(180,215,250,0.36)'
		: 'rgba(116,166,214,0.42)'
	const strokeColor = isDark ? 'rgba(255,255,255,0.4)' : '#8BBBE6'

	return (
		<View
			pointerEvents='none'
			style={styles.capWrapper}
		>
			{paths && (
				<Svg
					width='100%'
					height={CAP_HEIGHT}
					viewBox={`0 0 ${SVG_WIDTH} ${CAP_HEIGHT}`}
					preserveAspectRatio='none'
				>
					<Defs>
						<LinearGradient
							id='npBinSnowGrad'
							x1='0'
							y1='0'
							x2='0'
							y2='1'
						>
							<Stop
								offset='0'
								stopColor={topColor}
								stopOpacity='0.98'
							/>
							<Stop
								offset='0.7'
								stopColor={midColor}
								stopOpacity='0.94'
							/>
							<Stop
								offset='1'
								stopColor={bottomColor}
								stopOpacity='0.8'
							/>
						</LinearGradient>
					</Defs>
					<Path
						d={paths.shadowPath}
						fill={shadowColor}
					/>
					<Path
						d={paths.fillPath}
						fill='url(#npBinSnowGrad)'
						stroke={strokeColor}
						strokeWidth={0.65}
					/>
				</Svg>
			)}
			<LandingMeltLayer isDark={isDark} />
			<EdgeSpillLayer isDark={isDark} />
		</View>
	)
})

/**
 * 底部播放器栏两侧圣诞摆件：
 * - 左侧（红圈位置）：三层积雪圣诞树 + 红白条纹糖果拐杖
 * - 右侧（黄圈位置）：四盒叠放的圣诞礼物盒堆
 */
export const NowPlayingBarChristmasOrnaments = memo(
	function NowPlayingBarChristmasOrnaments() {
		return (
			<>
				{/* 左侧：圣诞树 + 糖果拐杖 */}
				<View
					pointerEvents='none'
					style={styles.leftOrnament}
				>
					<Svg
						width={48}
						height={48}
						viewBox='0 0 54 54'
					>
						<Rect
							x='16.5'
							y='43'
							width='5.2'
							height='7.5'
							rx='1.2'
							fill='#7A4E2D'
						/>
						<Path
							d='M19 25 L4 44 L34 44 Z'
							fill='#165B3A'
						/>
						<Path
							d='M19 16 L6.8 33.5 L31.2 33.5 Z'
							fill='#1E744B'
						/>
						<Path
							d='M19 8.5 L10 23 L28 23 Z'
							fill='#288E5B'
						/>
						<Path
							d='M12 22.8 Q15.5 21.5 19 22.8 Q22.5 21.4 26 22.8'
							stroke='#FFFFFF'
							strokeWidth='1.7'
							strokeLinecap='round'
							fill='none'
							opacity={0.86}
						/>
						<Path
							d='M8.5 33.2 Q13.5 31.8 19 33.3 Q24.5 31.8 29.5 33.2'
							stroke='#FFFFFF'
							strokeWidth='1.7'
							strokeLinecap='round'
							fill='none'
							opacity={0.82}
						/>
						<Path
							d='M6 43.4 Q12.5 41.8 19 43.5 Q25.5 41.9 32 43.4'
							stroke='#FFFFFF'
							strokeWidth='1.5'
							strokeLinecap='round'
							fill='none'
							opacity={0.78}
						/>
						<Path
							d='M12 26 Q19 29.5 26 25.5 M9 36.5 Q19 41 29.5 35.8'
							stroke='#FFD54F'
							strokeWidth='1.15'
							strokeLinecap='round'
							fill='none'
							opacity={0.92}
						/>
						<Circle
							cx='16'
							cy='21'
							r='1.7'
							fill='#F25C66'
						/>
						<Circle
							cx='22.8'
							cy='27.2'
							r='1.7'
							fill='#FFD54F'
						/>
						<Circle
							cx='13.2'
							cy='30.4'
							r='1.65'
							fill='#64C5FF'
						/>
						<Circle
							cx='24.6'
							cy='38.6'
							r='1.8'
							fill='#F25C66'
						/>
						<Circle
							cx='12.2'
							cy='39.4'
							r='1.7'
							fill='#FFD54F'
						/>
						<Circle
							cx='18.8'
							cy='35.2'
							r='1.45'
							fill='#64C5FF'
						/>
						<Path
							d='M19 3.6 L20.5 7.2 L24.4 7.5 L21.4 10 L22.3 13.8 L19 11.7 L15.7 13.8 L16.6 10 L13.6 7.5 L17.5 7.2 Z'
							fill='#FFD54F'
							stroke='#FFF4B8'
							strokeWidth='0.6'
						/>
						<Path
							d='M35 49 L40 27 C41.2 21.4 48.8 21.2 48.6 27.2 C48.5 29.2 47.4 30.2 46.8 30.8'
							stroke='#FFFFFF'
							strokeWidth='5.6'
							strokeLinecap='round'
							fill='none'
						/>
						<Path
							d='M35 49 L40 27 C41.2 21.4 48.8 21.2 48.6 27.2 C48.5 29.2 47.4 30.2 46.8 30.8'
							stroke='#E53946'
							strokeWidth='4.2'
							strokeLinecap='butt'
							strokeDasharray='3.6 3.8'
							fill='none'
						/>
						<Path
							d='M35 49 L40 27 C41.2 21.4 48.8 21.2 48.6 27.2'
							stroke='rgba(255,255,255,0.48)'
							strokeWidth='1.1'
							strokeLinecap='round'
							fill='none'
						/>
						<Path
							d='M38.2 35.5 L34.2 33.4 L34.8 37.8 Z M38.6 35.5 L42.5 33.4 L42 37.8 Z'
							fill='#2E9B5B'
						/>
						<Circle
							cx='38.4'
							cy='35.5'
							r='1.45'
							fill='#E53946'
						/>
					</Svg>
				</View>

				{/* 右侧：礼物盒堆 */}
				<View
					pointerEvents='none'
					style={styles.rightOrnament}
				>
					<Svg
						width={52}
						height={34}
						viewBox='0 0 58 38'
					>
						<Rect
							x='8'
							y='8'
							width='20'
							height='27'
							rx='2'
							fill='#1E8A52'
						/>
						<Rect
							x='6.5'
							y='5.5'
							width='23'
							height='5.5'
							rx='1.5'
							fill='#28A464'
						/>
						<Rect
							x='16.3'
							y='5.5'
							width='3.4'
							height='29.5'
							fill='#FFD54F'
						/>
						<Path
							d='M18 5.5 C14.5 0.8, 10.5 2.5, 13.5 5.5 Z M18 5.5 C21.5 0.8, 25.5 2.5, 22.5 5.5 Z'
							fill='#FFD54F'
						/>
						<Path
							d='M8 6.8 H28'
							stroke='#FFFFFF'
							strokeWidth='1.1'
							strokeLinecap='round'
							opacity={0.72}
						/>

						<Rect
							x='41'
							y='21'
							width='13.5'
							height='14'
							rx='1.6'
							fill='#F4B400'
						/>
						<Rect
							x='39.8'
							y='18.8'
							width='15.9'
							height='4'
							rx='1.2'
							fill='#FFCA28'
						/>
						<Rect
							x='46.5'
							y='18.8'
							width='2.6'
							height='16.2'
							fill='#E03E46'
						/>
						<Path
							d='M47.8 18.8 C45 15.2, 42.6 16.6, 45 18.8 Z M47.8 18.8 C50.6 15.2, 53 16.6, 50.6 18.8 Z'
							fill='#E03E46'
						/>

						<Rect
							x='23'
							y='15.5'
							width='21'
							height='19.5'
							rx='2'
							fill='#D93845'
						/>
						<Rect
							x='21.5'
							y='13'
							width='24'
							height='5'
							rx='1.4'
							fill='#EE4C59'
						/>
						<Rect
							x='31.8'
							y='13'
							width='3.4'
							height='22'
							fill='#FFE082'
						/>
						<Rect
							x='23'
							y='23.8'
							width='21'
							height='2.8'
							fill='#FFE082'
							opacity={0.9}
						/>
						<Path
							d='M33.5 13 C29.2 7.2, 24.4 9.5, 28.5 13 Z M33.5 13 C37.8 7.2, 42.6 9.5, 38.5 13 Z'
							fill='#FFE082'
						/>
						<Circle
							cx='33.5'
							cy='12.8'
							r='1.7'
							fill='#FFF3C4'
						/>
						<Path
							d='M23.5 14 H43.5'
							stroke='#FFFFFF'
							strokeWidth='1.1'
							strokeLinecap='round'
							opacity={0.75}
						/>

						<Rect
							x='3'
							y='22'
							width='16'
							height='13'
							rx='1.6'
							fill='#4DA6E8'
						/>
						<Rect
							x='1.8'
							y='19.8'
							width='18.4'
							height='4'
							rx='1.2'
							fill='#69BBF5'
						/>
						<Rect
							x='9.6'
							y='19.8'
							width='2.8'
							height='15.2'
							fill='#E53946'
						/>
						<Path
							d='M11 19.8 C7.8 15.8, 5 17.5, 7.8 19.8 Z M11 19.8 C14.2 15.8, 17 17.5, 14.2 19.8 Z'
							fill='#E53946'
						/>
						<Path
							d='M3.2 21 H18.5'
							stroke='#FFFFFF'
							strokeWidth='1'
							strokeLinecap='round'
							opacity={0.78}
						/>
					</Svg>
				</View>
			</>
		)
	},
)

const NY_PLUM_PATH =
	'M12 12 C9.5 7, 10.5 2.5, 12 2.5 C13.5 2.5, 14.5 7, 12 12 Z ' +
	'M12 12 C16.5 8.5, 21 8.5, 21.3 10.2 C21.6 11.9, 17.5 13.8, 12 12 Z ' +
	'M12 12 C16.8 14.6, 18.8 19.3, 17.2 20.4 C15.6 21.5, 12.6 17.8, 12 12 Z ' +
	'M12 12 C11.4 17.8, 8.4 21.5, 6.8 20.4 C5.2 19.3, 7.2 14.6, 12 12 Z ' +
	'M12 12 C6.5 13.8, 2.4 11.9, 2.7 10.2 C3 8.5, 7.5 8.5, 12 12 Z'
const NY_PETAL_PATH =
	'M12 2.5 C18.5 5, 20 13.2, 12 21.5 C4 13.2, 5.5 5, 12 2.5 Z'
const NY_GOLD_PATH = 'M5 3.5 L15.5 2 L20.5 11.5 L16 21 L4.5 18.5 L3 10 Z'

function getNewYearPieceColor(
	kind: NewYearPieceKind,
	variant: 0 | 1 | 2,
	isDark: boolean,
): string {
	if (kind === 'gold') {
		return variant === 0
			? isDark
				? '#F8D476'
				: '#D99B22'
			: isDark
				? '#ECC052'
				: '#C88B1C'
	}
	if (variant === 2 && kind === 'petal') {
		return isDark ? '#F498A0' : '#DA6878'
	}
	return variant === 0
		? isDark
			? '#DC3242'
			: '#C42032'
		: isDark
			? '#EB4F5E'
			: '#D63848'
}

const NewYearSettledGlyph = memo(function NewYearSettledGlyph({
	kind,
	size,
	color,
}: {
	kind: NewYearPieceKind
	size: number
	color: string
}) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 24 24'
		>
			{kind === 'plum' ? (
				<>
					<Path
						d={NY_PLUM_PATH}
						fill={color}
					/>
					<Circle
						cx={12}
						cy={12}
						r={2.2}
						fill='#F8D476'
					/>
				</>
			) : kind === 'petal' ? (
				<Path
					d={NY_PETAL_PATH}
					fill={color}
				/>
			) : (
				<Path
					d={NY_GOLD_PATH}
					fill={color}
					stroke='#FFF3C6'
					strokeWidth={0.9}
					strokeOpacity={0.75}
				/>
			)}
		</Svg>
	)
})

const NewYearLandingSpark = memo(function NewYearLandingSpark({
	event,
	onDone,
}: {
	event: NewYearImpactEvent
	onDone: (id: number) => void
}) {
	const progress = useSharedValue(0)
	const puffSize = Math.max(5, Math.min(11, event.size * 0.9))

	useEffect(() => {
		const id = event.id
		progress.set(0)
		progress.set(
			withTiming(
				1,
				{ duration: 360, easing: Easing.out(Easing.cubic) },
				(finished) => {
					'worklet'
					if (finished) {
						scheduleOnRN(onDone, id)
					}
				},
			),
		)
		return () => cancelAnimation(progress)
	}, [event.id, onDone, progress])

	const animatedStyle = useAnimatedStyle(() => {
		const t = progress.value
		return {
			opacity: (1 - t) * 0.85,
			transform: [{ translateY: -t * 2 }, { scale: 0.75 + t * 0.7 }],
		}
	})

	return (
		<Animated.View
			style={[
				styles.meltPuff,
				{
					left: `${event.u * 100}%`,
					top: 8 - event.stackY - puffSize * 0.5,
					width: puffSize,
					height: puffSize,
					borderRadius: puffSize / 2,
					marginLeft: -puffSize / 2,
					backgroundColor:
						event.kind === 'gold'
							? 'rgba(248, 212, 118, 0.9)'
							: 'rgba(235, 92, 102, 0.7)',
				},
				animatedStyle,
			]}
		/>
	)
})

const NewYearEdgeFlutter = memo(function NewYearEdgeFlutter({
	spec,
	isDark,
	onDone,
}: {
	spec: NewYearSpillEvent
	isDark: boolean
	onDone: (id: number) => void
}) {
	const progress = useSharedValue(0)
	const dir = spec.side === 'left' ? -1 : 1
	const vx = dir * (14 + (spec.id % 14))
	const fallY = 44 + (spec.id % 20)

	useEffect(() => {
		const id = spec.id
		progress.set(0)
		progress.set(
			withTiming(
				1,
				{ duration: 920, easing: Easing.out(Easing.quad) },
				(finished) => {
					'worklet'
					if (finished) {
						scheduleOnRN(onDone, id)
					}
				},
			),
		)
		return () => cancelAnimation(progress)
	}, [onDone, progress, spec.id])

	const animatedStyle = useAnimatedStyle(() => {
		const t = progress.value
		return {
			opacity: t < 0.1 ? t / 0.1 : (1 - t) * 0.92,
			transform: [
				{ translateX: vx * t },
				{ translateY: -4 * t + (fallY + 4) * t * t },
				{ rotate: `${dir * t * 180}deg` },
			],
		}
	})

	return (
		<Animated.View
			style={[
				styles.spillCrumb,
				{
					left: `${Math.max(1, Math.min(97, spec.u * 100))}%`,
				},
				animatedStyle,
			]}
		>
			<NewYearSettledGlyph
				kind={spec.kind}
				size={spec.kind === 'plum' ? 9 : 7}
				color={getNewYearPieceColor(spec.kind, spec.colorVariant, isDark)}
			/>
		</Animated.View>
	)
})

/**
 * 元旦主题底部播放栏顶缘落梅与金箔渐进累积层（初始为空，随飘落逐一沉积）
 */
export const NowPlayingBarNewYearPetalsCap = memo(
	function NowPlayingBarNewYearPetalsCap({ isDark }: { isDark: boolean }) {
		const [pieces, setPieces] = useState<NewYearSettledPiece[]>(() =>
			getNewYearPieces(),
		)
		const [sparks, setSparks] = useState<NewYearImpactEvent[]>([])
		const [flutters, setFlutters] = useState<NewYearSpillEvent[]>([])

		const removeSpark = useCallback((id: number) => {
			setSparks((prev) => prev.filter((item) => item.id !== id))
		}, [])
		const removeFlutter = useCallback((id: number) => {
			setFlutters((prev) => prev.filter((item) => item.id !== id))
		}, [])

		useEffect(() => {
			const unsubPieces = subscribeNewYearPieces(setPieces)
			const unsubImpact = subscribeNewYearImpact((ev) => {
				setSparks((prev) => [...prev.slice(-5), ev])
			})
			const unsubSpill = subscribeNewYearSpill((ev) => {
				setFlutters((prev) => [...prev.slice(-5), ev])
			})
			return () => {
				unsubPieces()
				unsubImpact()
				unsubSpill()
			}
		}, [])

		if (pieces.length === 0 && sparks.length === 0 && flutters.length === 0) {
			return null
		}

		return (
			<View
				pointerEvents='none'
				style={styles.nyPetalsWrapper}
			>
				{pieces.map((p) => (
					<View
						key={p.id}
						style={[
							styles.nySettledPiece,
							{
								left: `${p.u * 100}%`,
								bottom: p.stackY,
								marginLeft: -p.size / 2,
								transform: [{ rotate: `${p.rotDeg}deg` }],
							},
						]}
					>
						<NewYearSettledGlyph
							kind={p.kind}
							size={p.size}
							color={getNewYearPieceColor(p.kind, p.colorVariant, isDark)}
						/>
					</View>
				))}
				{sparks.map((ev) => (
					<NewYearLandingSpark
						key={ev.id}
						event={ev}
						onDone={removeSpark}
					/>
				))}
				{flutters.map((ev) => (
					<NewYearEdgeFlutter
						key={ev.id}
						spec={ev}
						isDark={isDark}
						onDone={removeFlutter}
					/>
				))}
			</View>
		)
	},
)

/**
 * 元旦中国风底部播放栏装饰：
 * - 顶缘水墨祥云与流金细饰边
 * - 左侧：水墨红梅枝 + 盛开五瓣红梅 + 悬挂红金宫灯流苏
 * - 右侧：朱砂菱形「福」挂牌 + 水墨祥云 + 鎏金元宝与迷你红爆竹
 */
export const NowPlayingBarNewYearOrnaments = memo(
	function NowPlayingBarNewYearOrnaments({
		isDark = true,
	}: {
		isDark?: boolean
	}) {
		const inkStroke = isDark ? 'rgba(24, 18, 18, 0.88)' : '#322B29'
		const inkEdge = isDark
			? 'rgba(232, 184, 75, 0.42)'
			: 'rgba(130, 86, 48, 0.36)'
		const cloudFill = isDark
			? 'rgba(42, 34, 34, 0.42)'
			: 'rgba(120, 108, 102, 0.16)'
		const cloudStroke = isDark
			? 'rgba(246, 207, 110, 0.68)'
			: 'rgba(182, 126, 42, 0.66)'

		return (
			<>
				<View
					pointerEvents='none'
					style={[styles.nyTopTrim, { backgroundColor: inkEdge }]}
				/>
				<View
					pointerEvents='none'
					style={styles.nyTopCloudLine}
				>
					<Svg
						width={48}
						height={10}
						viewBox='0 0 48 10'
					>
						<Path
							d='M2 8 C8 2.5, 16 2.5, 22 6.5 C27 2, 36 2, 46 7.5'
							fill={cloudFill}
							stroke={cloudStroke}
							strokeWidth={1}
							strokeLinecap='round'
						/>
					</Svg>
				</View>
				{/* 左侧：水墨红梅枝 + 悬挂六角红金宫灯 */}
				<View
					pointerEvents='none'
					style={styles.leftOrnament}
				>
					<Svg
						width={62}
						height={52}
						viewBox='0 0 68 56'
					>
						<Defs>
							<LinearGradient
								id='nyBarLanternGrad'
								x1='0'
								y1='0'
								x2='1'
								y2='1'
							>
								<Stop
									offset='0%'
									stopColor='#FF5E6B'
								/>
								<Stop
									offset='55%'
									stopColor='#D92638'
								/>
								<Stop
									offset='100%'
									stopColor='#921825'
								/>
							</LinearGradient>
						</Defs>
						{/* 水墨梅枝主干与细梢 */}
						<Path
							d='M3 53 C10 38, 17 24, 34 15 C42 11, 52 9, 64 10'
							stroke={inkStroke}
							strokeWidth='3.2'
							strokeLinecap='round'
							fill='none'
						/>
						<Path
							d='M3 53 C10 38, 17 24, 34 15 C42 11, 52 9, 64 10'
							stroke={cloudStroke}
							strokeWidth='0.7'
							strokeLinecap='round'
							fill='none'
							opacity={0.55}
						/>
						<Path
							d='M20 26 C18 19, 14 14, 9 11'
							stroke={inkStroke}
							strokeWidth='1.8'
							strokeLinecap='round'
							fill='none'
						/>
						<Path
							d='M38 14 C44 18, 49 21, 55 21'
							stroke={inkStroke}
							strokeWidth='1.5'
							strokeLinecap='round'
							fill='none'
						/>
						{/* 三朵五瓣红梅 */}
						<G transform='translate(10 11) scale(0.46)'>
							<Path
								d={NY_PLUM_PATH}
								fill='#E03546'
								transform='translate(-12 -12)'
							/>
							<Circle
								cx={0}
								cy={0}
								r={2.2}
								fill='#F8D476'
							/>
						</G>
						<G transform='translate(28 16) scale(0.38)'>
							<Path
								d={NY_PLUM_PATH}
								fill='#EE5262'
								transform='translate(-12 -12)'
							/>
							<Circle
								cx={0}
								cy={0}
								r={2.1}
								fill='#F8D476'
							/>
						</G>
						<G transform='translate(57 10) scale(0.32)'>
							<Path
								d={NY_PLUM_PATH}
								fill='#DC2E40'
								transform='translate(-12 -12)'
							/>
							<Circle
								cx={0}
								cy={0}
								r={2}
								fill='#FFE082'
							/>
						</G>
						{/* 从梅枝垂挂的六角红金宫灯 */}
						<Path
							d='M40 13 V19'
							stroke='#E8B84B'
							strokeWidth='1.5'
							strokeLinecap='round'
						/>
						<Rect
							x='34'
							y='19'
							width='12'
							height='3'
							rx='1.2'
							fill='#E8B84B'
						/>
						<Path
							d='M35 22 H45 L49 30 L45 38 H35 L31 30 Z'
							fill='url(#nyBarLanternGrad)'
							stroke='#F6CF6E'
							strokeWidth='0.8'
						/>
						<Path
							d='M40 22 V38 M35.5 22.5 L34.5 30 L35.5 37.5 M44.5 22.5 L45.5 30 L44.5 37.5'
							stroke='#F6CF6E'
							strokeWidth='0.8'
							fill='none'
							opacity={0.75}
						/>
						<Rect
							x='35'
							y='38'
							width='10'
							height='2.6'
							rx='1'
							fill='#E8B84B'
						/>
						<Circle
							cx='40'
							cy='42'
							r='1.4'
							fill='#D92638'
						/>
						<Path
							d='M40 43.4 V52 M37.8 44 L36.6 50.8 M42.2 44 L43.4 50.8'
							stroke='#F0C250'
							strokeWidth='1.35'
							strokeLinecap='round'
						/>
					</Svg>
				</View>

				{/* 右侧：朱砂菱形「福」挂牌 + 水墨祥云 + 鎏金元宝与小爆竹 */}
				<View
					pointerEvents='none'
					style={styles.rightOrnament}
				>
					<Svg
						width={64}
						height={48}
						viewBox='0 0 66 48'
					>
						{/* 背后水墨祥云 */}
						<Path
							d='M4 34 C10 26, 22 26, 28 31 C34 25, 48 25, 56 32 C60 35, 62 39, 58 42 H8 C4 41, 2 37, 4 34 Z'
							fill={cloudFill}
							stroke={cloudStroke}
							strokeWidth='1'
						/>
						{/* 朱砂菱形「福」挂牌 */}
						<Path
							d='M45 6 L59 20 L45 34 L31 20 Z'
							fill='#C92435'
							stroke='#F4C96B'
							strokeWidth='1.3'
						/>
						<Path
							d='M45 9.5 L55.5 20 L45 30.5 L34.5 20 Z'
							fill='none'
							stroke='#F8D980'
							strokeWidth='0.75'
							opacity={0.85}
						/>
						{/* 简笔金字印纹（福意象形笔触） */}
						<Path
							d='M40.5 14.5 H43 M39.5 18 H43.5 L40 23.5 M41.8 18 V26 M45 14.5 H50 M45.5 17.5 H49.5 V20 H45.5 Z M45 21.8 H50 V26 H45 Z M47.5 21.8 V26 M45 23.9 H50'
							stroke='#FFE49C'
							strokeWidth='1.15'
							strokeLinecap='round'
							strokeLinejoin='round'
							fill='none'
						/>
						{/* 菱形下流苏 */}
						<Path
							d='M45 34 V44 M43 35 L42 42.5 M47 35 L48 42.5'
							stroke='#F0C250'
							strokeWidth='1.3'
							strokeLinecap='round'
						/>
						{/* 左上迷你爆竹 */}
						<Path
							d='M19 10 V31'
							stroke='#E8B84B'
							strokeWidth='1.3'
							strokeLinecap='round'
						/>
						<Rect
							x='14'
							y='13'
							width='9.5'
							height='4'
							rx='1.4'
							fill='#E03546'
							transform='rotate(-14 18.75 15)'
						/>
						<Rect
							x='16'
							y='19'
							width='9.5'
							height='4'
							rx='1.4'
							fill='#C92435'
							transform='rotate(14 20.75 21)'
						/>
						<Rect
							x='14'
							y='25'
							width='9.5'
							height='4'
							rx='1.4'
							fill='#E03546'
							transform='rotate(-10 18.75 27)'
						/>
						<Circle
							cx='19'
							cy='9.5'
							r='2'
							fill='#FFD15C'
						/>
						{/* 左下鎏金元宝 */}
						<Path
							d='M6 38 C6 34.5, 11 33.8, 14.5 36.2 C18 33.8, 23 34.5, 23 38 C23 41.8, 18 42.8, 14.5 42.8 C11 42.8, 6 41.8, 6 38 Z'
							fill='#F0BC4A'
						/>
						<Path
							d='M10 35.8 C11 32.8, 18 32.8, 19 35.8 Z'
							fill='#FFD873'
						/>
					</Svg>
				</View>
			</>
		)
	},
)

export interface NewYearShedBurstTrigger {
	id: number
	pieces: NewYearSettledPiece[]
	bottomOffset: number
	leftOffset: number
	width: number
}

const NewYearShedPieceItem = memo(function NewYearShedPieceItem({
	piece,
	progressSv,
	isDark,
	seed,
}: {
	piece: NewYearSettledPiece
	progressSv: SharedValue<number>
	isDark: boolean
	seed: number
}) {
	const vx = ((seed % 100) / 100 - 0.5) * 62
	const vyPop = -(14 + (seed % 22))
	const fallY = 76 + (seed % 64)
	const spin = (seed % 2 === 0 ? 1 : -1) * (120 + (seed % 180))
	const delayRatio = (seed % 18) / 100

	const style = useAnimatedStyle(() => {
		const raw = progressSv.value
		const local = Math.max(
			0,
			Math.min(1, (raw - delayRatio) / (1 - delayRatio)),
		)
		const opacity = local < 0.1 ? local / 0.1 : 1 - local
		return {
			opacity,
			transform: [
				{ translateX: vx * local },
				{ translateY: vyPop * local + (fallY - vyPop) * local * local },
				{ rotate: `${piece.rotDeg + spin * local}deg` },
				{ scale: 1 - local * 0.25 },
			],
		}
	})

	return (
		<Animated.View
			style={[
				styles.clump,
				{
					left: `${Math.max(1, Math.min(97, piece.u * 100))}%`,
					bottom: piece.stackY,
					marginLeft: -piece.size / 2,
				},
				style,
			]}
		>
			<NewYearSettledGlyph
				kind={piece.kind}
				size={piece.size}
				color={getNewYearPieceColor(piece.kind, piece.colorVariant, isDark)}
			/>
		</Animated.View>
	)
})

/**
 * 元旦主题底部播放栏退出/切歌抖动时，将已沉积的红梅花瓣与金箔优雅拂散
 */
export const NowPlayingBarNewYearShedOverlay = memo(
	function NowPlayingBarNewYearShedOverlay({
		burstTrigger,
		isDark,
		onFinished,
	}: {
		burstTrigger: NewYearShedBurstTrigger | null
		isDark: boolean
		onFinished: (id: number) => void
	}) {
		const progressSv = useSharedValue(0)
		const activePieces = useMemo(
			() => (burstTrigger ? burstTrigger.pieces.slice(-26) : []),
			[burstTrigger],
		)

		useEffect(() => {
			if (!burstTrigger) return
			const burstId = burstTrigger.id
			if (activePieces.length === 0) {
				onFinished(burstId)
				return
			}
			cancelAnimation(progressSv)
			progressSv.set(0)
			progressSv.set(
				withTiming(
					1,
					{ duration: 860, easing: Easing.out(Easing.quad) },
					(finished) => {
						'worklet'
						if (finished) {
							scheduleOnRN(onFinished, burstId)
						}
					},
				),
			)
			return () => cancelAnimation(progressSv)
		}, [activePieces.length, burstTrigger, onFinished, progressSv])

		if (!burstTrigger || activePieces.length === 0) return null

		return (
			<View
				pointerEvents='none'
				style={[styles.shedContainer, { bottom: burstTrigger.bottomOffset }]}
			>
				<View
					style={[
						styles.shedTrack,
						{
							marginLeft: burstTrigger.leftOffset,
							width: burstTrigger.width,
						},
					]}
				>
					{activePieces.map((piece, idx) => (
						<NewYearShedPieceItem
							key={`${burstTrigger.id}-${piece.id}`}
							piece={piece}
							progressSv={progressSv}
							isDark={isDark}
							seed={(piece.id * 73 + idx * 31 + burstTrigger.id * 17) % 360}
						/>
					))}
				</View>
			</View>
		)
	},
)

export interface SnowShedBurstTrigger {
	id: number
	bins: number[]
	bottomOffset: number
	snowLeft: number
	snowWidth: number
}

interface ShedClumpSpec {
	id: string
	xRatio: number
	size: number
	vx: number
	vyPop: number
	fallY: number
	spin: number
	isCrystal: boolean
	delayRatio: number
	strength: number
}

function buildShedClumpsFromBins(
	bins: number[],
	burstId: number,
): ShedClumpSpec[] {
	const count = Math.min(bins.length, SNOW_BIN_COUNT)
	const activeIndices: number[] = []
	for (let i = 0; i < count; i++) {
		if (bins[i] > 0.025) {
			activeIndices.push(i)
		}
	}
	if (activeIndices.length === 0) return []

	const maxClumps = 24
	const result: ShedClumpSpec[] = []
	const stride =
		activeIndices.length > maxClumps ? activeIndices.length / maxClumps : 1
	const targetCount = Math.min(maxClumps, activeIndices.length)

	for (let k = 0; k < targetCount; k++) {
		const idx =
			activeIndices[Math.min(activeIndices.length - 1, Math.floor(k * stride))]
		const strength = Math.max(0.1, Math.min(1, bins[idx]))
		const seed = (idx * 73 + k * 31 + burstId * 17) % 100
		const norm = seed / 100
		const u = count > 1 ? idx / (count - 1) : 0.5
		const isCrystal = k % 5 === 0
		result.push({
			id: `${burstId}-${idx}-${k}`,
			xRatio: u,
			size: isCrystal ? 8 + strength * 4 : 3.5 + strength * 4.5,
			vx: (norm - 0.5) * 52,
			vyPop: -(12 + strength * 24 + (seed % 14)),
			fallY: 86 + (seed % 76),
			spin: (k % 2 === 0 ? 1 : -1) * (80 + seed * 1.6),
			isCrystal,
			delayRatio: (seed % 20) / 100,
			strength,
		})
	}
	return result
}

interface ShedClumpItemProps {
	spec: ShedClumpSpec
	progressSv: SharedValue<number>
	isDark: boolean
}

const ShedClumpItem = memo(function ShedClumpItem({
	spec,
	progressSv,
	isDark,
}: ShedClumpItemProps) {
	const style = useAnimatedStyle(() => {
		const raw = progressSv.value
		const local = Math.max(
			0,
			Math.min(1, (raw - spec.delayRatio) / (1 - spec.delayRatio)),
		)
		const x = spec.vx * local
		const y =
			spec.vyPop * local + (spec.fallY - spec.vyPop) * (local * local) * 1.05
		const peakOpacity = Math.min(1, 0.55 + spec.strength * 0.45)
		const opacity =
			local < 0.1 ? (local / 0.1) * peakOpacity : (1 - local) * peakOpacity
		const scale = (0.75 + spec.strength * 0.3) * (1 - local * 0.3)
		return {
			opacity,
			transform: [
				{ translateX: x },
				{ translateY: y },
				{ rotate: `${spec.spin * local}deg` },
				{ scale },
			],
		}
	})

	const color = isDark ? '#FFFFFF' : '#B7D9F6'
	const crystalStroke = isDark ? '#FFFFFF' : '#7CB6E6'

	return (
		<Animated.View
			style={[
				styles.clump,
				{
					left: `${Math.max(1, Math.min(97, spec.xRatio * 100))}%`,
					width: spec.size,
					height: spec.size,
				},
				style,
			]}
		>
			{spec.isCrystal ? (
				<Svg
					width={spec.size}
					height={spec.size}
					viewBox='0 0 24 24'
					fill='none'
				>
					<Path
						d='M12 2V22 M2 12H22 M4.93 4.93L19.07 19.07 M19.07 4.93L4.93 19.07'
						stroke={crystalStroke}
						strokeWidth={2}
						strokeLinecap='round'
					/>
				</Svg>
			) : (
				<View
					style={{
						width: spec.size,
						height: spec.size,
						borderRadius: spec.size / 2,
						backgroundColor: color,
					}}
				/>
			)}
		</Animated.View>
	)
})

interface NowPlayingBarSnowShedOverlayProps {
	burstTrigger: SnowShedBurstTrigger | null
	isDark: boolean
	onFinished: (id: number) => void
}

/**
 * 底部播放器栏退出或切歌抖动时，仅从真实积雪位置抖落的雪团粒子层
 */
export const NowPlayingBarSnowShedOverlay = memo(
	function NowPlayingBarSnowShedOverlay({
		burstTrigger,
		isDark,
		onFinished,
	}: NowPlayingBarSnowShedOverlayProps) {
		const progressSv = useSharedValue(0)

		const clumps = useMemo(() => {
			if (!burstTrigger) return []
			return buildShedClumpsFromBins(burstTrigger.bins, burstTrigger.id)
		}, [burstTrigger])

		useEffect(() => {
			if (!burstTrigger) return
			const burstId = burstTrigger.id
			if (clumps.length === 0) {
				onFinished(burstId)
				return
			}
			cancelAnimation(progressSv)
			progressSv.set(0)
			progressSv.set(
				withTiming(
					1,
					{ duration: 780, easing: Easing.out(Easing.quad) },
					(finished) => {
						'worklet'
						if (finished) {
							scheduleOnRN(onFinished, burstId)
						}
					},
				),
			)
			return () => {
				cancelAnimation(progressSv)
			}
		}, [burstTrigger, clumps.length, onFinished, progressSv])

		if (!burstTrigger || clumps.length === 0) {
			return null
		}

		return (
			<View
				pointerEvents='none'
				style={[
					styles.shedContainer,
					{
						bottom: burstTrigger.bottomOffset,
					},
				]}
			>
				<View
					style={[
						styles.shedTrack,
						{
							marginLeft: burstTrigger.snowLeft,
							width: burstTrigger.snowWidth,
						},
					]}
				>
					{clumps.map((spec) => (
						<ShedClumpItem
							key={spec.id}
							spec={spec}
							progressSv={progressSv}
							isDark={isDark}
						/>
					))}
				</View>
			</View>
		)
	},
)

const styles = StyleSheet.create({
	capWrapper: {
		position: 'absolute',
		top: -BASELINE_Y,
		left: 20,
		right: 20,
		height: CAP_HEIGHT,
		zIndex: 10,
	},
	meltPuff: {
		position: 'absolute',
		zIndex: 12,
	},
	spillLayer: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: BASELINE_Y - 2,
		height: 10,
		zIndex: 11,
	},
	spillCrumb: {
		position: 'absolute',
		top: 0,
	},
	nyPetalsWrapper: {
		position: 'absolute',
		top: -10,
		left: 20,
		right: 20,
		height: 14,
		zIndex: 10,
	},
	nySettledPiece: {
		position: 'absolute',
	},
	nyTopTrim: {
		position: 'absolute',
		top: 0,
		left: 24,
		right: 24,
		height: 1.5,
		borderRadius: 1,
		backgroundColor: 'rgba(240, 194, 80, 0.52)',
		zIndex: 10,
	},
	nyTopCloudLine: {
		position: 'absolute',
		top: -7,
		alignSelf: 'center',
		zIndex: 11,
	},
	leftOrnament: {
		position: 'absolute',
		bottom: '100%',
		marginBottom: -3,
		left: 6,
		zIndex: 11,
	},
	rightOrnament: {
		position: 'absolute',
		bottom: '100%',
		marginBottom: -2,
		right: 12,
		zIndex: 11,
	},
	shedContainer: {
		position: 'absolute',
		left: 0,
		right: 0,
		height: CAP_HEIGHT,
		zIndex: 1000,
	},
	shedTrack: {
		position: 'relative',
		height: CAP_HEIGHT,
	},
	clump: {
		position: 'absolute',
		bottom: 0,
	},
})
