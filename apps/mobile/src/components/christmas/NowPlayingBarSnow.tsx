import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

const CAP_HEIGHT = 18

interface NowPlayingBarSnowCapProps {
	accumulationSv: SharedValue<number>
	isDark: boolean
	isBottomStyle: boolean
}

/**
 * 底部播放器栏顶缘渐进积雪层：
 * - 模仿 LCSign 底部胶囊边缘圆润蓬松的多段积雪曲线
 * - 随 accumulationSv (0 -> 1) 缓缓堆高，右侧点缀迷你圣诞冬青与红果
 */
export const NowPlayingBarSnowCap = memo(function NowPlayingBarSnowCap({
	accumulationSv,
	isDark,
	isBottomStyle,
}: NowPlayingBarSnowCapProps) {
	const animatedStyle = useAnimatedStyle(() => {
		const acc = Math.max(0, Math.min(1, accumulationSv.value))
		const scaleY = interpolate(acc, [0, 0.08, 1], [0.08, 0.24, 1])
		const opacity = interpolate(acc, [0, 0.04, 0.22, 1], [0, 0.65, 0.94, 1])
		const translateY = (1 - scaleY) * (CAP_HEIGHT * 0.5)
		return {
			opacity,
			transform: [{ translateY }, { scaleY }],
		}
	})

	const hollyStyle = useAnimatedStyle(() => {
		const acc = Math.max(0, Math.min(1, accumulationSv.value))
		return {
			opacity: interpolate(acc, [0, 0.2, 0.5, 1], [0, 0.5, 0.95, 1]),
			transform: [{ scale: interpolate(acc, [0, 0.3, 1], [0.6, 0.92, 1]) }],
		}
	})

	const topColor = '#FFFFFF'
	const bottomColor = isDark ? '#E1F0FF' : '#D5EAFF'
	const shadowColor = isDark
		? 'rgba(180,215,250,0.45)'
		: 'rgba(116,166,214,0.5)'
	const strokeColor = isDark ? 'rgba(255,255,255,0.35)' : '#8BBBE6'

	return (
		<View
			pointerEvents='none'
			style={[
				styles.capWrapper,
				{
					left: isBottomStyle ? 8 : 14,
					right: isBottomStyle ? 8 : 14,
				},
			]}
		>
			<Animated.View style={[styles.capInner, animatedStyle]}>
				<Svg
					width='100%'
					height={CAP_HEIGHT}
					viewBox='0 0 320 22'
					preserveAspectRatio='none'
				>
					<Defs>
						<LinearGradient
							id='npSnowGrad'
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
								stopOpacity='0.92'
							/>
						</LinearGradient>
					</Defs>
					<Path
						d='M2 16 C12 7, 28 11, 44 13 C62 6, 86 2, 112 10 C134 14, 152 4, 178 9 C198 13, 218 3, 246 8 C268 12, 286 6, 306 11 C312 12, 316 14, 318 16 L318 20 C298 18, 276 21, 250 19 C220 17, 194 21, 162 19 C130 17, 102 21, 70 19 C42 17, 18 20, 2 19 Z'
						fill={shadowColor}
					/>
					<Path
						d='M2 15 C14 5, 32 9, 48 11 C66 4, 88 1, 112 8 C134 13, 154 2, 178 7 C198 12, 218 2, 246 7 C268 11, 286 5, 306 10 C313 11, 317 13, 318 15 C304 17, 282 14, 258 17 C230 19, 204 14, 172 17 C140 19, 112 14, 78 17 C48 19, 22 15, 2 17 Z'
						fill='url(#npSnowGrad)'
						stroke={strokeColor}
						strokeWidth={0.7}
					/>
					<Circle
						cx='62'
						cy='10'
						r='1.2'
						fill='#FFFFFF'
						opacity={0.9}
					/>
					<Circle
						cx='176'
						cy='11'
						r='1.1'
						fill='#FFFFFF'
						opacity={0.85}
					/>
					<Circle
						cx='244'
						cy='10'
						r='1.3'
						fill='#FFFFFF'
						opacity={0.9}
					/>
				</Svg>
			</Animated.View>
			<Animated.View style={[styles.hollyBadge, hollyStyle]}>
				<Svg
					width={20}
					height={14}
					viewBox='0 0 24 16'
				>
					<Path
						d='M12 10 C9 6, 4 5, 2 7 C4 9, 5 11, 3 13 C6 13, 9 12, 12 10 Z'
						fill='#2E8B57'
					/>
					<Path
						d='M12 10 C15 6, 20 5, 22 7 C20 9, 19 11, 21 13 C18 13, 15 12, 12 10 Z'
						fill='#257A4B'
					/>
					<Circle
						cx='10.2'
						cy='10.8'
						r='2.2'
						fill='#E03E3E'
					/>
					<Circle
						cx='13.8'
						cy='10.8'
						r='2.2'
						fill='#D12E2E'
					/>
					<Circle
						cx='12'
						cy='8.3'
						r='2.2'
						fill='#EB4B4B'
					/>
					<Circle
						cx='11.2'
						cy='7.6'
						r='0.6'
						fill='#FFFFFF'
						opacity={0.85}
					/>
				</Svg>
			</Animated.View>
		</View>
	)
})

export interface SnowShedBurstTrigger {
	id: number
	intensity: number
	bottomOffset: number
	horizontalMargin: number
	maxWidth?: number
}

interface ShedClumpSpec {
	id: number
	xRatio: number
	size: number
	vx: number
	vyPop: number
	fallY: number
	spin: number
	isCrystal: boolean
	delayRatio: number
}

function buildShedClumps(): ShedClumpSpec[] {
	const count = 20
	const items: ShedClumpSpec[] = []
	for (let i = 0; i < count; i++) {
		const seed = (i * 73 + 19) % 100
		const norm = seed / 100
		items.push({
			id: i,
			xRatio: 0.04 + (i / (count - 1)) * 0.92 + (norm - 0.5) * 0.04,
			size: i % 5 === 0 ? 9 + (seed % 4) : 4 + (seed % 5),
			vx: (norm - 0.5) * 58,
			vyPop: -(16 + (seed % 32)),
			fallY: 92 + (seed % 82),
			spin: (i % 2 === 0 ? 1 : -1) * (90 + seed * 1.8),
			isCrystal: i % 5 === 0,
			delayRatio: (seed % 22) / 100,
		})
	}
	return items
}

const SHED_CLUMPS = buildShedClumps()

interface ShedClumpItemProps {
	spec: ShedClumpSpec
	progressSv: SharedValue<number>
	intensity: number
	isDark: boolean
}

const ShedClumpItem = memo(function ShedClumpItem({
	spec,
	progressSv,
	intensity,
	isDark,
}: ShedClumpItemProps) {
	const style = useAnimatedStyle(() => {
		const raw = progressSv.value
		const local = Math.max(
			0,
			Math.min(1, (raw - spec.delayRatio) / (1 - spec.delayRatio)),
		)
		const x = spec.vx * local
		// 抛物线：先轻抖向上弹开，再受重力落下散开
		const y =
			spec.vyPop * local + (spec.fallY - spec.vyPop) * (local * local) * 1.05
		const opacity =
			local < 0.1
				? (local / 0.1) * Math.min(1, 0.45 + intensity * 0.6)
				: (1 - local) * Math.min(1, 0.45 + intensity * 0.6)
		const scale = (0.75 + intensity * 0.35) * (1 - local * 0.32)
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
					left: `${Math.max(2, Math.min(96, spec.xRatio * 100))}%`,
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
 * 底部播放器栏退出或切歌抖动时的积雪抖落粒子层
 */
export const NowPlayingBarSnowShedOverlay = memo(
	function NowPlayingBarSnowShedOverlay({
		burstTrigger,
		isDark,
		onFinished,
	}: NowPlayingBarSnowShedOverlayProps) {
		const progressSv = useSharedValue(0)

		useEffect(() => {
			if (!burstTrigger) return
			const burstId = burstTrigger.id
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
		}, [burstTrigger, onFinished, progressSv])

		if (!burstTrigger) {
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
						burstTrigger.maxWidth
							? {
									width: burstTrigger.maxWidth,
									alignSelf: 'center',
								}
							: {
									marginHorizontal: burstTrigger.horizontalMargin,
								},
					]}
				>
					{SHED_CLUMPS.map((spec) => (
						<ShedClumpItem
							key={`${burstTrigger.id}-${spec.id}`}
							spec={spec}
							progressSv={progressSv}
							intensity={burstTrigger.intensity}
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
		top: -10,
		height: CAP_HEIGHT,
		zIndex: 10,
	},
	capInner: {
		width: '100%',
		height: CAP_HEIGHT,
	},
	hollyBadge: {
		position: 'absolute',
		right: 12,
		top: -3,
	},
	shedContainer: {
		position: 'absolute',
		left: 0,
		right: 0,
		height: 20,
		zIndex: 1000,
	},
	shedTrack: {
		position: 'relative',
		height: 20,
	},
	clump: {
		position: 'absolute',
		top: 0,
	},
})
