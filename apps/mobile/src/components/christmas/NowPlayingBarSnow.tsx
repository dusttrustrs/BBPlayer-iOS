import { memo, useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import {
	getSnowBins,
	SNOW_BIN_COUNT,
	subscribeSnowBins,
} from './christmasSnowBridge'

const CAP_HEIGHT = 15
const SVG_WIDTH = 320
const BIN_EPSILON = 0.008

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

			const pts: { x: number; y: number }[] = []
			for (let i = leftIdx; i <= rightIdx; i++) {
				const val = i < start || i > end ? 0 : Math.max(0, Math.min(1, bins[i]))
				const x = i * step
				const y =
					val <= 0
						? CAP_HEIGHT + yOffset
						: Math.max(1, CAP_HEIGHT - 0.5 - val * (CAP_HEIGHT - 2.2) + yOffset)
				pts.push({ x, y })
			}

			if (pts.length < 2) continue

			let d = `M ${pts[0].x.toFixed(1)} ${(CAP_HEIGHT + yOffset).toFixed(1)}`
			for (let k = 0; k < pts.length - 1; k++) {
				const curr = pts[k]
				const next = pts[k + 1]
				const midX = (curr.x + next.x) * 0.5
				const midY = (curr.y + next.y) * 0.5
				d += ` Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`
			}
			const last = pts[pts.length - 1]
			d += ` Q ${last.x.toFixed(1)} ${last.y.toFixed(1)} ${last.x.toFixed(1)} ${(CAP_HEIGHT + yOffset).toFixed(1)}`
			d += ` L ${pts[0].x.toFixed(1)} ${(CAP_HEIGHT + yOffset).toFixed(1)} Z`
			segments.push(d)
		}
		return segments.join(' ')
	}

	const fillPath = buildPathForRuns(0)
	if (!fillPath) return null
	const shadowPath = buildPathForRuns(0.7)
	return { fillPath, shadowPath }
}

/**
 * 底部播放器栏顶缘真实物理积雪层：
 * - 初始完全干净无雪，仅在雪花落点位置逐点堆起圆润小雪堆
 * - 紧贴播放器栏顶部平坦边缘，不悬空、不遮挡封面与标题
 */
export const NowPlayingBarSnowCap = memo(function NowPlayingBarSnowCap({
	isDark,
}: NowPlayingBarSnowCapProps) {
	const [bins, setBins] = useState<number[]>(() => getSnowBins())

	useEffect(() => {
		return subscribeSnowBins((next) => {
			setBins(next)
		})
	}, [])

	const paths = useMemo(() => buildSnowMoundPaths(bins), [bins])

	if (!paths) {
		return null
	}

	const topColor = '#FFFFFF'
	const bottomColor = isDark ? '#DCEEFF' : '#D0E7FF'
	const shadowColor = isDark
		? 'rgba(180,215,250,0.4)'
		: 'rgba(116,166,214,0.45)'
	const strokeColor = isDark ? 'rgba(255,255,255,0.42)' : '#8BBBE6'

	return (
		<View
			pointerEvents='none'
			style={styles.capWrapper}
		>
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
							offset='1'
							stopColor={bottomColor}
							stopOpacity='0.93'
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
					strokeWidth={0.7}
				/>
			</Svg>
		</View>
	)
})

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
		if (bins[i] > 0.03) {
			activeIndices.push(i)
		}
	}
	if (activeIndices.length === 0) return []

	const maxClumps = 22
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
		bottom: '100%',
		marginBottom: -2,
		left: 22,
		right: 22,
		height: CAP_HEIGHT,
		zIndex: 10,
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
