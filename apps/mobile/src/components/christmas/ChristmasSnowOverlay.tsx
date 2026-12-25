import { memo, useEffect, useMemo, useState } from 'react'
import {
	AppState,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedReaction,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withRepeat,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'

import useAppStore from '@/hooks/stores/useAppStore'

import {
	depositSnowAt,
	getSnowBarRect,
	subscribeSnowBarRect,
	type SnowBarRect,
} from './christmasSnowBridge'

interface SnowflakeSpec {
	id: number
	xRatio: number
	size: number
	durationMs: number
	swayAmp: number
	swayFreq: number
	phase: number
	opacity: number
	isCrystal: boolean
	rotDir: 1 | -1
	rotSpeed: number
}

const FLAKE_COUNT = 34
const CRYSTAL_COUNT = 10

function seededRand(seed: number): () => number {
	let s = seed >>> 0
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0
		return s / 4294967296
	}
}

function buildSnowflakes(): SnowflakeSpec[] {
	const rand = seededRand(20261225)
	const list: SnowflakeSpec[] = []
	for (let i = 0; i < FLAKE_COUNT; i++) {
		const isCrystal = i < CRYSTAL_COUNT
		list.push({
			id: i,
			xRatio: 0.03 + rand() * 0.94,
			size: isCrystal ? 10.5 + rand() * 4.5 : 2.6 + rand() * 2.8,
			durationMs: isCrystal ? 9500 + rand() * 6200 : 7200 + rand() * 7800,
			swayAmp: isCrystal ? 16 + rand() * 14 : 10 + rand() * 14,
			swayFreq: 1.5 + rand() * 2.1,
			phase: rand(),
			opacity: isCrystal ? 0.56 + rand() * 0.34 : 0.28 + rand() * 0.44,
			isCrystal,
			rotDir: rand() > 0.5 ? 1 : -1,
			rotSpeed: 0.8 + rand() * 1.4,
		})
	}
	return list
}

const SNOWFLAKES = buildSnowflakes()

const CRYSTAL_PATH =
	'M12 2V22 M2 12H22 M4.93 4.93L19.07 19.07 M19.07 4.93L4.93 19.07 ' +
	'M12 5.2L10 3.2 M12 5.2L14 3.2 M12 18.8L10 20.8 M12 18.8L14 20.8 ' +
	'M5.2 12L3.2 10 M5.2 12L3.2 14 M18.8 12L20.8 10 M18.8 12L20.8 14 ' +
	'M7.2 7.2L7.2 4.9 M7.2 7.2L4.9 7.2 M16.8 16.8L16.8 19.1 M16.8 16.8L19.1 16.8 ' +
	'M16.8 7.2L16.8 4.9 M16.8 7.2L19.1 7.2 M7.2 16.8L7.2 19.1 M7.2 16.8L4.9 16.8'

interface SnowFlakeItemProps {
	spec: SnowflakeSpec
	screenWidth: number
	screenHeight: number
	isDark: boolean
	active: boolean
	barRectSv: SharedValue<SnowBarRect>
}

const SnowFlakeItem = memo(function SnowFlakeItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	barRectSv,
}: SnowFlakeItemProps) {
	const progress: SharedValue<number> = useSharedValue(spec.phase)
	const landedSv = useSharedValue(false)
	const prevTSv = useSharedValue(spec.phase)

	const left = useMemo(
		() => Math.round(spec.xRatio * screenWidth - spec.size / 2),
		[screenWidth, spec.size, spec.xRatio],
	)

	useEffect(() => {
		if (!active) {
			cancelAnimation(progress)
			return
		}
		landedSv.set(false)
		prevTSv.set(spec.phase)
		progress.set(spec.phase)
		progress.set(
			withRepeat(
				withTiming(spec.phase + 1, {
					duration: spec.durationMs,
					easing: Easing.linear,
				}),
				-1,
				false,
			),
		)
		return () => {
			cancelAnimation(progress)
		}
	}, [active, landedSv, prevTSv, progress, spec.durationMs, spec.phase])

	useAnimatedReaction(
		() => {
			'worklet'
			const raw = progress.value
			return raw - Math.floor(raw)
		},
		(t) => {
			'worklet'
			const prevT = prevTSv.value
			prevTSv.set(t)

			// Flake wrapped back to top of the screen
			if (t < prevT - 0.3) {
				landedSv.set(false)
				return
			}

			if (landedSv.value) return

			const rect = barRectSv.value
			if (!rect.active || rect.right <= rect.left) return

			const tHit = (rect.top + 28) / (screenHeight + 48)
			if (tHit <= 0.05 || tHit >= 0.98) return

			if (prevT < tHit && t >= tHit) {
				const sway = Math.sin(tHit * Math.PI * 2 * spec.swayFreq) * spec.swayAmp
				const flakeCenterX = left + spec.size * 0.5 + sway
				if (flakeCenterX >= rect.left && flakeCenterX <= rect.right) {
					const u = (flakeCenterX - rect.left) / (rect.right - rect.left)
					landedSv.set(true)
					scheduleOnRN(depositSnowAt, u, spec.isCrystal ? 0.15 : 0.09)
				}
			}
		},
		[
			barRectSv,
			landedSv,
			left,
			prevTSv,
			screenHeight,
			spec.isCrystal,
			spec.size,
			spec.swayAmp,
			spec.swayFreq,
		],
	)

	const animatedStyle = useAnimatedStyle(() => {
		if (landedSv.value) {
			return {
				opacity: 0,
			}
		}

		const raw = progress.value
		const t = raw - Math.floor(raw)
		const fallDistance = screenHeight + 48
		const y = -28 + t * fallDistance
		const sway = Math.sin(t * Math.PI * 2 * spec.swayFreq) * spec.swayAmp
		const fadeIn = t < 0.08 ? t / 0.08 : 1
		const fadeOut = t > 0.9 ? (1 - t) / 0.1 : 1
		const opacity = spec.opacity * fadeIn * fadeOut

		if (spec.isCrystal) {
			const deg = t * 360 * spec.rotDir * spec.rotSpeed
			return {
				opacity,
				transform: [
					{ translateX: sway },
					{ translateY: y },
					{ rotate: `${deg}deg` },
				],
			}
		}

		return {
			opacity,
			transform: [{ translateX: sway }, { translateY: y }],
		}
	})

	const crystalColor = isDark ? '#FFFFFF' : '#7CB6E6'
	const dotColor = isDark ? '#FFFFFF' : '#A5CEEE'

	return (
		<Animated.View
			style={[
				styles.flakeWrap,
				{
					left,
					width: spec.size,
					height: spec.size,
				},
				animatedStyle,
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
						d={CRYSTAL_PATH}
						stroke={crystalColor}
						strokeWidth={1.65}
						strokeLinecap='round'
						strokeLinejoin='round'
					/>
				</Svg>
			) : (
				<View
					style={{
						width: spec.size,
						height: spec.size,
						borderRadius: spec.size / 2,
						backgroundColor: dotColor,
					}}
				/>
			)}
		</Animated.View>
	)
})

/**
 * 全局 LCSign 风格圣诞落雪特效层：
 * - 10 枚旋转晶透六角雪花 + 24 枚柔光散景小雪点
 * - 撞击底部播放器栏顶缘时实时向对应位置累加积雪并融入雪堆
 */
const ChristmasSnowOverlay = memo(function ChristmasSnowOverlay() {
	const enableChristmasTheme = useAppStore(
		(state) => state.settings.enableChristmasTheme ?? true,
	)
	const reduceMotion = useReducedMotion()
	const colorScheme = useColorScheme()
	const isDark = colorScheme === 'dark'
	const { width, height } = useWindowDimensions()
	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)
	const barRectSv = useSharedValue<SnowBarRect>(getSnowBarRect())

	useEffect(() => {
		const sub = AppState.addEventListener('change', (state) => {
			setIsForeground(state === 'active')
		})
		return () => sub.remove()
	}, [])

	useEffect(() => {
		return subscribeSnowBarRect((rect) => {
			barRectSv.set(rect)
		})
	}, [barRectSv])

	if (!enableChristmasTheme || reduceMotion) {
		return null
	}

	return (
		<View
			pointerEvents='none'
			style={styles.overlay}
		>
			{SNOWFLAKES.map((spec) => (
				<SnowFlakeItem
					key={spec.id}
					spec={spec}
					screenWidth={width}
					screenHeight={height}
					isDark={isDark}
					active={isForeground}
					barRectSv={barRectSv}
				/>
			))}
		</View>
	)
})

const styles = StyleSheet.create({
	overlay: {
		...StyleSheet.absoluteFill,
		overflow: 'hidden',
		zIndex: 999,
	},
	flakeWrap: {
		position: 'absolute',
		top: 0,
	},
})

export default ChristmasSnowOverlay
