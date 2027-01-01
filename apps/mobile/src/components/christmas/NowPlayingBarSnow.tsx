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
	LinearGradient,
	Path,
	Rect,
	Stop,
} from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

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

/**
 * 元旦主题底部播放栏装饰：
 * - 顶缘纤细金红祥瑞微光饰边
 * - 左侧：红金宫灯 + 迷你爆竹串
 * - 右侧：喜庆红金福袋 + 金元宝与烟花星芒
 */
export const NowPlayingBarNewYearOrnaments = memo(
	function NowPlayingBarNewYearOrnaments() {
		return (
			<>
				<View
					pointerEvents='none'
					style={styles.nyTopTrim}
				/>
				{/* 左侧：红金宫灯 + 小爆竹串 */}
				<View
					pointerEvents='none'
					style={styles.leftOrnament}
				>
					<Svg
						width={48}
						height={48}
						viewBox='0 0 54 54'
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
									stopColor='#9E1B28'
								/>
							</LinearGradient>
						</Defs>
						{/* 提线 */}
						<Path
							d='M19 4 V11'
							stroke='#E8B84B'
							strokeWidth='1.8'
							strokeLinecap='round'
						/>
						{/* 灯笼金顶与金底 */}
						<Rect
							x='12.5'
							y='11'
							width='13'
							height='3.6'
							rx='1.6'
							fill='#E8B84B'
						/>
						<Rect
							x='13'
							y='34.5'
							width='12'
							height='3.4'
							rx='1.4'
							fill='#E8B84B'
						/>
						{/* 红灯笼主体 */}
						<Path
							d='M19 14 C7.5 14, 5.5 24.5, 5.5 24.5 C5.5 24.5, 7.5 35, 19 35 C30.5 35, 32.5 24.5, 32.5 24.5 C32.5 24.5, 30.5 14, 19 14 Z'
							fill='url(#nyBarLanternGrad)'
						/>
						{/* 金色弧形骨线 */}
						<Path
							d='M19 14.5 C13.5 18.5, 13.5 30.5, 19 34.5 M19 14.5 C24.5 18.5, 24.5 30.5, 19 34.5'
							stroke='#F6CF6E'
							strokeWidth='1.1'
							fill='none'
							opacity={0.78}
						/>
						{/* 高光 */}
						<Path
							d='M11.5 19.5 C10 22, 10 26.5, 11.5 29'
							stroke='#FFD9A8'
							strokeWidth='1.2'
							strokeLinecap='round'
							fill='none'
							opacity={0.72}
						/>
						{/* 流苏 */}
						<Path
							d='M19 38 V48 M16.5 39 L15 47 M21.5 39 L23 47'
							stroke='#F0C250'
							strokeWidth='1.6'
							strokeLinecap='round'
						/>
						<Circle
							cx='19'
							cy='39.5'
							r='1.7'
							fill='#D92638'
						/>
						{/* 右侧迷你爆竹串 */}
						<Path
							d='M39.5 18 V44'
							stroke='#E8B84B'
							strokeWidth='1.4'
							strokeLinecap='round'
						/>
						<Rect
							x='33.5'
							y='22'
							width='10'
							height='4.5'
							rx='1.5'
							fill='#E03546'
							transform='rotate(-12 38.5 24.25)'
						/>
						<Rect
							x='35.5'
							y='28.5'
							width='10'
							height='4.5'
							rx='1.5'
							fill='#C92435'
							transform='rotate(14 40.5 30.75)'
						/>
						<Rect
							x='33.5'
							y='35'
							width='10'
							height='4.5'
							rx='1.5'
							fill='#E03546'
							transform='rotate(-10 38.5 37.25)'
						/>
						<Circle
							cx='39.5'
							cy='17'
							r='2.2'
							fill='#FFD15C'
						/>
						<Path
							d='M45 14 L46 16.5 L48.5 17.5 L46 18.5 L45 21 L44 18.5 L41.5 17.5 L44 16.5 Z'
							fill='#FFE082'
						/>
					</Svg>
				</View>

				{/* 右侧：红金福袋 + 金元宝与烟花星芒 */}
				<View
					pointerEvents='none'
					style={styles.rightOrnament}
				>
					<Svg
						width={54}
						height={42}
						viewBox='0 0 54 42'
					>
						{/* 后方烟花星芒 */}
						<Path
							d='M13 7 L14.5 11 L18.5 12.5 L14.5 14 L13 18 L11.5 14 L7.5 12.5 L11.5 11 Z'
							fill='#F8D476'
						/>
						<Circle
							cx='21'
							cy='9'
							r='1.5'
							fill='#FF5A68'
						/>
						{/* 红色福袋 */}
						<Path
							d='M31 12 C27 12, 23 15, 25 18 C19 22, 18 35, 31 35 C44 35, 43 22, 37 18 C39 15, 35 12, 31 12 Z'
							fill='#D92A3C'
						/>
						<Path
							d='M26.5 16.5 Q31 19 35.5 16.5'
							stroke='#F6CF6E'
							strokeWidth='2'
							strokeLinecap='round'
							fill='none'
						/>
						<Circle
							cx='31'
							cy='26'
							r='5.5'
							fill='none'
							stroke='#F6CF6E'
							strokeWidth='1.1'
							opacity={0.9}
						/>
						<Path
							d='M31 23 L32.2 25.2 L34.4 26 L32.2 26.8 L31 29 L29.8 26.8 L27.6 26 L29.8 25.2 Z'
							fill='#FFE082'
						/>
						{/* 左侧金元宝 */}
						<Path
							d='M5 31 C5 27, 10 26.5, 13.5 29 C17 26.5, 22 27, 22 31 C22 35, 17 36, 13.5 36 C10 36, 5 35, 5 31 Z'
							fill='#F0BC4A'
						/>
						<Path
							d='M9 28.5 C10 25, 17 25, 18 28.5 Z'
							fill='#FFD873'
						/>
						<Path
							d='M8 31.5 Q13.5 33.8 19 31.5'
							stroke='#FFF2C2'
							strokeWidth='1.1'
							strokeLinecap='round'
							fill='none'
							opacity={0.8}
						/>
					</Svg>
				</View>
			</>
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
