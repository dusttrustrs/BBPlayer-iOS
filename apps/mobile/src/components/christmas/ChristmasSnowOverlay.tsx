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
	getSnowSurfaceProfile,
	subscribeSnowBarRect,
	subscribeSnowSurfaceProfile,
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

function sampleSurfaceHeight(profile: number[], u: number): number {
	'worklet'
	const len = profile.length
	if (len === 0) return 0
	const clampedU = Math.max(0, Math.min(1, u))
	const f = clampedU * (len - 1)
	const i0 = Math.floor(f)
	const i1 = Math.min(len - 1, i0 + 1)
	const frac = f - i0
	return (profile[i0] ?? 0) * (1 - frac) + (profile[i1] ?? 0) * frac
}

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
			durationMs: isCrystal ? 12200 + rand() * 7800 : 9400 + rand() * 9800,
			swayAmp: isCrystal ? 16 + rand() * 14 : 10 + rand() * 14,
			swayFreq: 1.5 + rand() * 2.1,
			phase: rand(),
			opacity: isCrystal ? 0.56 + rand() * 0.34 : 0.28 + rand() * 0.44,
			isCrystal,
			rotDir: rand() > 0.5 ? 1 : -1,
			rotSpeed: 0.65 + rand() * 1.15,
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
	surfaceProfileSv: SharedValue<number[]>
}

const SnowFlakeItem = memo(function SnowFlakeItem({
	spec,
	screenWidth,
	screenHeight,
	isDark,
	active,
	barRectSv,
	surfaceProfileSv,
}: SnowFlakeItemProps) {
	const progress: SharedValue<number> = useSharedValue(spec.phase)
	const prevTSv = useSharedValue(spec.phase)
	const depositedInCycleSv = useSharedValue(false)
	const skipCycleSv = useSharedValue(false)

	const left = useMemo(
		() => Math.round(spec.xRatio * screenWidth - spec.size / 2),
		[screenWidth, spec.size, spec.xRatio],
	)

	useEffect(() => {
		if (!active) {
			cancelAnimation(progress)
			return
		}
		const initialY = -28 + spec.phase * (screenHeight + 48)
		const initialBottom = initialY + spec.size * 0.78
		const rect = barRectSv.get()
		const startsBelow = rect.active && initialBottom > rect.top + 4

		depositedInCycleSv.set(false)
		skipCycleSv.set(startsBelow)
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
	}, [
		active,
		barRectSv,
		depositedInCycleSv,
		prevTSv,
		progress,
		screenHeight,
		skipCycleSv,
		spec.durationMs,
		spec.phase,
		spec.size,
	])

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

			// Flake wrapped back to top of screen -> reset cycle flags
			if (t < prevT - 0.3) {
				depositedInCycleSv.set(false)
				skipCycleSv.set(false)
				return
			}

			if (depositedInCycleSv.value || skipCycleSv.value) return

			const rect = barRectSv.value
			if (!rect.active || rect.right <= rect.left) return

			const fallDistance = screenHeight + 48
			const sway = Math.sin(t * Math.PI * 2 * spec.swayFreq) * spec.swayAmp
			const flakeCenterX = left + spec.size * 0.5 + sway
			if (flakeCenterX < rect.left || flakeCenterX > rect.right) return

			const u = (flakeCenterX - rect.left) / (rect.right - rect.left)
			const localSnowH = sampleSurfaceHeight(surfaceProfileSv.value, u)
			const contactY = rect.top - localSnowH
			const flakeBottom = -28 + t * fallDistance + spec.size * 0.78
			const prevFlakeBottom = -28 + prevT * fallDistance + spec.size * 0.78

			if (prevFlakeBottom < contactY - 2 && flakeBottom >= contactY - 2) {
				depositedInCycleSv.set(true)
				scheduleOnRN(
					depositSnowAt,
					u,
					spec.isCrystal ? 0.065 : 0.032,
					spec.size,
					spec.isCrystal,
				)
			}
		},
		[
			barRectSv,
			depositedInCycleSv,
			left,
			prevTSv,
			screenHeight,
			skipCycleSv,
			spec.isCrystal,
			spec.size,
			spec.swayAmp,
			spec.swayFreq,
			surfaceProfileSv,
		],
	)

	const animatedStyle = useAnimatedStyle(() => {
		const raw = progress.value
		const t = raw - Math.floor(raw)
		const fallDistance = screenHeight + 48
		const y = -28 + t * fallDistance
		const sway = Math.sin(t * Math.PI * 2 * spec.swayFreq) * spec.swayAmp
		const fadeIn = t < 0.08 ? t / 0.08 : 1
		const fadeOut = t > 0.9 ? (1 - t) / 0.1 : 1
		const baseOpacity = spec.opacity * fadeIn * fadeOut

		let drawY = y
		let finalOpacity = baseOpacity
		let scaleX = 1
		let scaleY = 1

		const rect = barRectSv.value
		if (rect.active && rect.right > rect.left && !skipCycleSv.value) {
			const flakeCenterX = left + spec.size * 0.5 + sway
			if (flakeCenterX >= rect.left && flakeCenterX <= rect.right) {
				const u = (flakeCenterX - rect.left) / (rect.right - rect.left)
				const localSnowH = sampleSurfaceHeight(surfaceProfileSv.value, u)
				const contactY = rect.top - localSnowH
				const flakeBottom = y + spec.size * 0.78

				// Zero-lag synchronous contact absorption directly in UI-thread style worklet
				if (
					flakeBottom >= contactY + 2 ||
					(depositedInCycleSv.value && flakeBottom >= contactY - 1)
				) {
					return { opacity: 0 }
				}

				if (flakeBottom > contactY - 6) {
					const absorb = Math.max(
						0,
						Math.min(1, (flakeBottom - (contactY - 6)) / 8),
					)
					drawY = Math.min(y, contactY - spec.size * 0.78 + 1.5)
					finalOpacity = baseOpacity * (1 - absorb * absorb)
					scaleX = 1 + absorb * 0.25
					scaleY = 1 - absorb * 0.55
				}
			}
		}

		if (spec.isCrystal) {
			const deg = t * 360 * spec.rotDir * spec.rotSpeed
			return {
				opacity: finalOpacity,
				transform: [
					{ translateX: sway },
					{ translateY: drawY },
					{ rotate: `${deg}deg` },
					{ scaleX },
					{ scaleY },
				],
			}
		}

		return {
			opacity: finalOpacity,
			transform: [
				{ translateX: sway },
				{ translateY: drawY },
				{ scaleX },
				{ scaleY },
			],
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
 * - 在 UI 线程 useAnimatedStyle 中同步完成雪面接触压扁与融化消失（零延迟滞后）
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
	const surfaceProfileSv = useSharedValue<number[]>(getSnowSurfaceProfile())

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

	useEffect(() => {
		return subscribeSnowSurfaceProfile((profile) => {
			surfaceProfileSv.set(profile)
		})
	}, [surfaceProfileSv])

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
					surfaceProfileSv={surfaceProfileSv}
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
