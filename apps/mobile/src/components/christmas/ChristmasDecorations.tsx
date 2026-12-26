import {
	Orpheus,
	SPECTRUM_SIZE,
	useIsPlaying,
	type NativeTabBarPillFrame,
} from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import { useSegments } from 'expo-router'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
	AppState,
	Platform,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withRepeat,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, {
	Circle,
	Defs,
	LinearGradient,
	Path,
	Rect,
	Stop,
} from 'react-native-svg'

import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'

const LIGHT_STRIP_PAD = 7
const LIGHT_BULB_COUNT = 24
const DARK_BULB_COLORS = ['#FF4D5A', '#FFD54F', '#36D67E', '#5CC8FF'] as const
const LIGHT_BULB_COLORS = ['#E83546', '#F5B400', '#1DB964', '#269CE8'] as const

interface StadiumBulb {
	id: string
	x: number
	y: number
	colorIndex: number
	groupIndex: 0 | 1 | 2 | 3
}

function clamp01(v: number): number {
	return v < 0 ? 0 : v > 1 ? 1 : v
}

function computeBandEnergy(
	raw: Float32Array,
	startBin: number,
	endBin: number,
	tiltDb: number,
): number {
	let sum = 0
	let peak = 0
	let count = 0
	const upper = Math.min(raw.length - 1, endBin)
	for (let i = startBin; i <= upper; i++) {
		const sample = raw[i] ?? 0
		sum += sample
		if (sample > peak) peak = sample
		count++
	}
	if (count === 0) return 0
	const magnitude = peak * 0.7 + (sum / count) * 0.3
	const db = 20 * Math.log10(magnitude + 0.0001) + tiltDb
	return clamp01((db + 62) / 52)
}

function extractFourBands(raw: Float32Array): [number, number, number, number] {
	return [
		computeBandEnergy(raw, 1, 6, 0),
		computeBandEnergy(raw, 7, 18, 0),
		computeBandEnergy(raw, 19, 56, 4),
		computeBandEnergy(raw, 57, 140, 9),
	]
}

function buildStadiumBulbs(width: number, height: number): StadiumBulb[] {
	const r = height / 2
	const straightLen = Math.max(0, width - height)
	const arcLen = Math.PI * r
	const perimeter = straightLen * 2 + arcLen * 2
	const cxLeft = LIGHT_STRIP_PAD + r
	const cxRight = LIGHT_STRIP_PAD + width - r
	const cy = LIGHT_STRIP_PAD + r

	const bulbs: StadiumBulb[] = []
	for (let i = 0; i < LIGHT_BULB_COUNT; i++) {
		let d = (i / LIGHT_BULB_COUNT) * perimeter
		let x = 0
		let y = 0

		if (d <= straightLen) {
			// Top edge left -> right
			x = cxLeft + d
			y = cy - r
		} else if ((d -= straightLen) <= arcLen) {
			// Right semicircle top -> bottom
			const theta = -Math.PI / 2 + (d / arcLen) * Math.PI
			x = cxRight + r * Math.cos(theta)
			y = cy + r * Math.sin(theta)
		} else if ((d -= arcLen) <= straightLen) {
			// Bottom edge right -> left
			x = cxRight - d
			y = cy + r
		} else {
			// Left semicircle bottom -> top
			d -= straightLen
			const theta = Math.PI / 2 + (d / arcLen) * Math.PI
			x = cxLeft + r * Math.cos(theta)
			y = cy + r * Math.sin(theta)
		}

		bulbs.push({
			id: `led-${i}`,
			x,
			y,
			colorIndex: i % 4,
			groupIndex: (i % 4) as 0 | 1 | 2 | 3,
		})
	}
	return bulbs
}

interface BulbGroupSvgProps {
	bulbs: StadiumBulb[]
	totalW: number
	totalH: number
	palette: readonly string[]
	isDark: boolean
}

const BulbGroupSvg = memo(function BulbGroupSvg({
	bulbs,
	totalW,
	totalH,
	palette,
	isDark,
}: BulbGroupSvgProps) {
	return (
		<Svg
			width={totalW}
			height={totalH}
		>
			{bulbs.map((b) => (
				<Circle
					key={`${b.id}-halo`}
					cx={b.x}
					cy={b.y}
					r={5.2}
					fill={palette[b.colorIndex]}
					opacity={isDark ? 0.34 : 0.24}
				/>
			))}
			{bulbs.map((b) => (
				<Circle
					key={`${b.id}-core`}
					cx={b.x}
					cy={b.y}
					r={2.25}
					fill={palette[b.colorIndex]}
				/>
			))}
			{bulbs.map((b) => (
				<Circle
					key={`${b.id}-spec`}
					cx={b.x - 0.5}
					cy={b.y - 0.5}
					r={0.72}
					fill='#FFFFFF'
					opacity={0.92}
				/>
			))}
		</Svg>
	)
})

interface LiquidGlassChristmasLightsProps {
	width: number
	height: number
	isDark: boolean
}

/**
 * 环绕底栏一周的圣诞彩色 LED 灯带 + 左上角花体发光 "Merry Christmas" 字样灯带
 * 支持未播放（常亮 / 固定节奏闪灭）与播放中（音乐律动花样 / 固定节奏闪灭 / 常亮）独立控制
 */
export const LiquidGlassChristmasLights = memo(
	function LiquidGlassChristmasLights({
		width,
		height,
		isDark,
	}: LiquidGlassChristmasLightsProps) {
		const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
		const idleMode = useAppStore(
			(s) => s.settings.christmasLightsIdleMode ?? 'steady',
		)
		const playingMode = useAppStore(
			(s) => s.settings.christmasLightsPlayingMode ?? 'steady',
		)
		const isPlaying = useIsPlaying()
		const reduceMotion = useReducedMotion()
		const [isForeground, setIsForeground] = useState(
			AppState.currentState === 'active',
		)

		const activeMode = reduceMotion
			? 'steady'
			: isPlaying
				? playingMode
				: idleMode

		const modeSv = useSharedValue(
			activeMode === 'steady' ? 0 : activeMode === 'rhythm' ? 1 : 2,
		)
		const phaseSv = useSharedValue(0)
		const g0Sv = useSharedValue(0.94)
		const g1Sv = useSharedValue(0.94)
		const g2Sv = useSharedValue(0.94)
		const g3Sv = useSharedValue(0.94)
		const beatBloomSv = useSharedValue(0)
		const neonGlowSv = useSharedValue(0.85)
		const neonCoreSv = useSharedValue(1)
		const spectrumBufRef = useRef(new Float32Array(SPECTRUM_SIZE))

		useEffect(() => {
			const sub = AppState.addEventListener('change', (state) => {
				setIsForeground(state === 'active')
			})
			return () => sub.remove()
		}, [])

		useEffect(() => {
			const nextModeCode =
				activeMode === 'steady' ? 0 : activeMode === 'rhythm' ? 1 : 2
			modeSv.set(nextModeCode)
			cancelAnimation(phaseSv)

			if (!enabled || !isForeground) {
				beatBloomSv.set(0)
				return
			}

			if (activeMode === 'steady') {
				g0Sv.set(withTiming(0.94, { duration: 240 }))
				g1Sv.set(withTiming(0.94, { duration: 240 }))
				g2Sv.set(withTiming(0.94, { duration: 240 }))
				g3Sv.set(withTiming(0.94, { duration: 240 }))
				beatBloomSv.set(withTiming(0, { duration: 220 }))
				neonGlowSv.set(withTiming(0.85, { duration: 240 }))
				neonCoreSv.set(withTiming(1, { duration: 240 }))
				return
			}

			if (activeMode === 'rhythm') {
				beatBloomSv.set(withTiming(0, { duration: 200 }))
				phaseSv.set(0)
				phaseSv.set(
					withRepeat(
						withTiming(1, {
							duration: 1500,
							easing: Easing.linear,
						}),
						-1,
						false,
					),
				)
				return () => {
					cancelAnimation(phaseSv)
				}
			}

			// Beat-driven rhythmic lighting engine (no marquee chase)
			let rafId = 0
			let lastTickMs = 0
			let prevMs = 0
			let silentMs = 0
			let synthRatio = 0
			let synthClock = 0
			let pattern = 0
			let patternElapsedMs = 0
			let beatCount = 0
			let lastKickMs = 0
			let lastSnareMs = 0
			let prevBass = 0
			let prevMid = 0
			let bassAvg = 0.2
			let midAvg = 0.2
			let kickPulse = 0
			let snarePulse = 0
			const smoothed: [number, number, number, number] = [0, 0, 0, 0]
			const out: [number, number, number, number] = [0.24, 0.24, 0.24, 0.24]

			const tick = (nowMs: number) => {
				if (lastTickMs > 0 && nowMs - lastTickMs < 36) {
					rafId = requestAnimationFrame(tick)
					return
				}
				const dtMs =
					prevMs > 0 ? Math.min(100, Math.max(16, nowMs - prevMs)) : 36
				const dtSec = dtMs / 1000
				prevMs = nowMs
				lastTickMs = nowMs
				synthClock += dtSec
				patternElapsedMs += dtMs

				const raw = spectrumBufRef.current
				let liveBands: [number, number, number, number] = [0, 0, 0, 0]
				try {
					Orpheus.updateSpectrumData(raw)
					liveBands = extractFourBands(raw)
				} catch {
					// Fallback smoothly to synthetic beat envelope below
				}

				const liveEnergy =
					(liveBands[0] + liveBands[1] + liveBands[2] + liveBands[3]) * 0.25
				if (liveEnergy < 0.04) {
					silentMs += dtMs
					if (silentMs > 450) {
						synthRatio = Math.min(1, synthRatio + dtMs / 400)
					}
				} else {
					silentMs = 0
					synthRatio = 0
				}

				// Sharp drum-beat synthetic envelope when AVPlayer stream has no active audio tap
				const bpm = 120
				const beatPeriod = 60 / bpm
				const beatPos = (synthClock / beatPeriod) % 4
				const beatFrac = beatPos - Math.floor(beatPos)
				const beatSlot = Math.floor(beatPos)
				const isKickSlot = beatSlot === 0 || beatSlot === 2
				const sKick = isKickSlot
					? Math.exp(-beatFrac * 9.5)
					: Math.exp(-beatFrac * 12) * 0.35
				const sSnare = !isKickSlot
					? Math.exp(-beatFrac * 8.5)
					: 0.08 * Math.exp(-((beatFrac + 0.5) % 1) * 10)
				const sHat = Math.exp(-(((beatPos * 2) % 1) * 12)) * 0.55
				const sBands: [number, number, number, number] = [
					0.16 + 0.82 * sKick,
					0.16 + 0.62 * sKick + 0.2 * sSnare,
					0.16 + 0.72 * sSnare + 0.14 * sHat,
					0.16 + 0.6 * sSnare + 0.26 * sHat,
				]

				for (let i = 0; i < 4; i++) {
					const target =
						liveBands[i] * (1 - synthRatio) + sBands[i] * synthRatio
					const coeff = target > smoothed[i] ? 0.68 : 0.24
					smoothed[i] = smoothed[i] + (target - smoothed[i]) * coeff
				}

				const bass = smoothed[0]
				const lowMid = smoothed[1]
				const highMid = smoothed[2]
				const treble = smoothed[3]
				const energy = (bass + lowMid + highMid + treble) * 0.25

				const bassFlux = Math.max(0, bass - prevBass)
				const midFlux = Math.max(0, highMid - prevMid)
				prevBass = bass
				prevMid = highMid
				bassAvg = bassAvg * 0.94 + bass * 0.06
				midAvg = midAvg * 0.93 + highMid * 0.07

				const hitLiveKick =
					synthRatio < 0.5 &&
					(bassFlux > 0.07 || bass > Math.max(0.24, bassAvg * 1.24 + 0.05)) &&
					nowMs - lastKickMs >= 170
				const hitSynthKick =
					synthRatio >= 0.5 &&
					isKickSlot &&
					beatFrac < 0.14 &&
					nowMs - lastKickMs >= 260

				if (hitLiveKick || hitSynthKick) {
					lastKickMs = nowMs
					kickPulse =
						Math.max(kickPulse, 0.84) + (1 - Math.max(kickPulse, 0.84)) * 0.9
					beatCount += 1
					if (beatCount % 8 === 0) {
						pattern = (pattern + 1) % 3
						patternElapsedMs = 0
					}
				} else {
					kickPulse *= Math.exp(-dtSec * 9.6)
				}

				const hitLiveSnare =
					synthRatio < 0.5 &&
					(midFlux > 0.06 || highMid > Math.max(0.22, midAvg * 1.22 + 0.04)) &&
					nowMs - lastSnareMs >= 150
				const hitSynthSnare =
					synthRatio >= 0.5 &&
					!isKickSlot &&
					beatFrac < 0.14 &&
					nowMs - lastSnareMs >= 260

				if (hitLiveSnare || hitSynthSnare) {
					lastSnareMs = nowMs
					snarePulse = 1
				} else {
					snarePulse *= Math.exp(-dtSec * 7.8)
				}

				if (patternElapsedMs >= 6500) {
					pattern = (pattern + 1) % 3
					patternElapsedMs = 0
				}

				if (pattern === 0) {
					// 重拍全域冲击脉冲（全灯同步快起快落）
					const mainFlash = 0.22 + kickPulse * 0.78 + bass * 0.14
					const offSpark = snarePulse * 0.28 + treble * 0.12
					out[0] = clamp01(mainFlash + offSpark * 0.35)
					out[1] = clamp01(mainFlash + offSpark * 0.9)
					out[2] = clamp01(mainFlash + offSpark * 0.35)
					out[3] = clamp01(mainFlash + offSpark * 0.9)
				} else if (pattern === 1) {
					// 高低频对撞分组脉冲（红金响应底鼓低频，绿蓝响应军鼓与人声高频）
					const warm = clamp01(0.16 + kickPulse * 0.8 + bass * 0.22)
					const cool = clamp01(
						0.16 + snarePulse * 0.76 + highMid * 0.18 + treble * 0.14,
					)
					out[0] = warm
					out[1] = warm
					out[2] = cool
					out[3] = cool
				} else {
					// 四频段瞬态电平脉动（各颜色独立跟随频段并叠加鼓点冲击）
					const kickAccent = kickPulse * 0.24
					out[0] = clamp01(0.16 + bass * 0.82 + kickAccent)
					out[1] = clamp01(0.16 + lowMid * 0.8 + kickAccent * 0.85)
					out[2] = clamp01(0.16 + highMid * 0.82 + snarePulse * 0.22)
					out[3] = clamp01(0.16 + treble * 0.84 + snarePulse * 0.26)
				}

				g0Sv.set(out[0])
				g1Sv.set(out[1])
				g2Sv.set(out[2])
				g3Sv.set(out[3])
				beatBloomSv.set(
					clamp01(
						Math.min(
							0.75,
							kickPulse * (0.48 + bass * 0.36) + snarePulse * 0.18,
						),
					),
				)
				neonGlowSv.set(clamp01(0.46 + energy * 0.26 + kickPulse * 0.42))
				neonCoreSv.set(clamp01(0.82 + energy * 0.1 + kickPulse * 0.16))

				rafId = requestAnimationFrame(tick)
			}

			rafId = requestAnimationFrame(tick)
			return () => {
				cancelAnimationFrame(rafId)
			}
		}, [
			activeMode,
			beatBloomSv,
			enabled,
			g0Sv,
			g1Sv,
			g2Sv,
			g3Sv,
			isForeground,
			modeSv,
			neonCoreSv,
			neonGlowSv,
			phaseSv,
		])

		const group0Style = useAnimatedStyle(() => {
			if (modeSv.value === 1) {
				const wave = 0.5 + 0.5 * Math.sin(phaseSv.value * Math.PI * 2)
				return { opacity: 0.22 + 0.78 * wave }
			}
			return { opacity: g0Sv.value }
		})

		const group1Style = useAnimatedStyle(() => {
			if (modeSv.value === 1) {
				const wave = 0.5 - 0.5 * Math.sin(phaseSv.value * Math.PI * 2)
				return { opacity: 0.22 + 0.78 * wave }
			}
			return { opacity: g1Sv.value }
		})

		const group2Style = useAnimatedStyle(() => {
			if (modeSv.value === 1) {
				const wave = 0.5 + 0.5 * Math.sin(phaseSv.value * Math.PI * 2)
				return { opacity: 0.22 + 0.78 * wave }
			}
			return { opacity: g2Sv.value }
		})

		const group3Style = useAnimatedStyle(() => {
			if (modeSv.value === 1) {
				const wave = 0.5 - 0.5 * Math.sin(phaseSv.value * Math.PI * 2)
				return { opacity: 0.22 + 0.78 * wave }
			}
			return { opacity: g3Sv.value }
		})

		const beatBloomStyle = useAnimatedStyle(() => ({
			opacity: modeSv.value === 2 ? beatBloomSv.value : 0,
		}))

		const neonGlowStyle = useAnimatedStyle(() => {
			if (modeSv.value === 1) {
				const pulse = 0.5 + 0.5 * Math.sin(phaseSv.value * Math.PI * 2)
				return { opacity: 0.62 + 0.38 * pulse }
			}
			return { opacity: neonGlowSv.value }
		})

		const neonCoreStyle = useAnimatedStyle(() => {
			if (modeSv.value === 1) {
				const pulse = 0.5 + 0.5 * Math.sin(phaseSv.value * Math.PI * 2)
				return { opacity: 0.86 + 0.14 * pulse }
			}
			return { opacity: neonCoreSv.value }
		})

		const { allBulbs, g0, g1, g2, g3 } = useMemo(() => {
			const all = buildStadiumBulbs(width, height)
			return {
				allBulbs: all,
				g0: all.filter((b) => b.groupIndex === 0),
				g1: all.filter((b) => b.groupIndex === 1),
				g2: all.filter((b) => b.groupIndex === 2),
				g3: all.filter((b) => b.groupIndex === 3),
			}
		}, [width, height])

		if (!enabled || width <= height) return null

		const totalW = width + LIGHT_STRIP_PAD * 2
		const totalH = height + LIGHT_STRIP_PAD * 2
		const palette = isDark ? DARK_BULB_COLORS : LIGHT_BULB_COLORS
		const cordColor = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(60,82,70,0.34)'
		const signLeft = LIGHT_STRIP_PAD + Math.max(18, Math.round(height / 2) - 6)

		return (
			<View
				pointerEvents='none'
				style={[
					styles.ledStripWrap,
					{
						width: totalW,
						height: totalH,
					},
				]}
			>
				<Svg
					width={totalW}
					height={totalH}
					style={StyleSheet.absoluteFill}
				>
					<Rect
						x={LIGHT_STRIP_PAD}
						y={LIGHT_STRIP_PAD}
						width={width}
						height={height}
						rx={height / 2}
						ry={height / 2}
						fill='none'
						stroke={cordColor}
						strokeWidth={1.35}
					/>
				</Svg>
				<Animated.View style={[StyleSheet.absoluteFill, beatBloomStyle]}>
					<Svg
						width={totalW}
						height={totalH}
					>
						{allBulbs.map((b) => (
							<Circle
								key={`${b.id}-bloom`}
								cx={b.x}
								cy={b.y}
								r={7.6}
								fill={palette[b.colorIndex]}
								opacity={isDark ? 0.42 : 0.3}
							/>
						))}
					</Svg>
				</Animated.View>
				<Animated.View style={[StyleSheet.absoluteFill, group0Style]}>
					<BulbGroupSvg
						bulbs={g0}
						totalW={totalW}
						totalH={totalH}
						palette={palette}
						isDark={isDark}
					/>
				</Animated.View>
				<Animated.View style={[StyleSheet.absoluteFill, group1Style]}>
					<BulbGroupSvg
						bulbs={g1}
						totalW={totalW}
						totalH={totalH}
						palette={palette}
						isDark={isDark}
					/>
				</Animated.View>
				<Animated.View style={[StyleSheet.absoluteFill, group2Style]}>
					<BulbGroupSvg
						bulbs={g2}
						totalW={totalW}
						totalH={totalH}
						palette={palette}
						isDark={isDark}
					/>
				</Animated.View>
				<Animated.View style={[StyleSheet.absoluteFill, group3Style]}>
					<BulbGroupSvg
						bulbs={g3}
						totalW={totalW}
						totalH={totalH}
						palette={palette}
						isDark={isDark}
					/>
				</Animated.View>

				{/* 蓝圈处：花体英文 "Merry Christmas" 发光字样灯带 */}
				<View
					pointerEvents='none'
					style={[styles.neonSignWrap, { left: signLeft }]}
				>
					<View style={[styles.neonEndNode, styles.neonEndNodeRed]} />
					<View style={styles.neonTextBox}>
						<Animated.Text
							numberOfLines={1}
							style={[
								styles.neonTextBase,
								styles.neonTextGlow,
								isDark ? styles.neonGlowDark : styles.neonGlowLight,
								neonGlowStyle,
							]}
						>
							Merry Christmas
						</Animated.Text>
						<Animated.Text
							numberOfLines={1}
							style={[
								styles.neonTextBase,
								styles.neonTextCore,
								isDark ? styles.neonCoreDark : styles.neonCoreLight,
								neonCoreStyle,
							]}
						>
							Merry Christmas
						</Animated.Text>
					</View>
					<View style={[styles.neonEndNode, styles.neonEndNodeGold]} />
				</View>
			</View>
		)
	},
)

/**
 * iOS 26 原生液态玻璃底栏 360° 贴边环绕圣诞彩色 LED 灯带（动态测量原生胶囊尺寸）
 */
export const NativeTabBarChristmasOverlay = memo(
	function NativeTabBarChristmasOverlay() {
		const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
		const enableFloatingTabBar = useAppStore(
			(s) => s.settings.enableFloatingTabBar ?? false,
		)
		const segments = useSegments()
		const tabBarHeight = useValue(nowPlayingBarStore$.bottomTabBarHeight)
		const insets = useSafeAreaInsets()
		const { width: windowWidth, height: windowHeight } = useWindowDimensions()
		const colorScheme = useColorScheme()
		const isDark = colorScheme === 'dark'
		const [measuredEntry, setMeasuredEntry] = useState<{
			key: string
			frame: NativeTabBarPillFrame
		} | null>(null)
		const lockedLayoutKeyRef = useRef<string | null>(null)

		const isOnTabs = segments[0] === '(tabs)'
		const shouldShow =
			Platform.OS === 'ios' && enabled && !enableFloatingTabBar && isOnTabs
		const layoutKey = `${Math.round(windowWidth)}x${Math.round(windowHeight)}:${Math.round(insets.left)},${Math.round(insets.right)},${Math.round(insets.bottom)}`

		useEffect(() => {
			if (!shouldShow || !Orpheus.getNativeTabBarPillFrame) {
				return
			}
			if (lockedLayoutKeyRef.current === layoutKey) {
				return
			}

			let cancelled = false
			const measure = (lockOnSuccess: boolean) => {
				if (cancelled || lockedLayoutKeyRef.current === layoutKey) return
				const fn = Orpheus.getNativeTabBarPillFrame
				if (!fn) return
				void fn()
					.then((frame) => {
						if (cancelled) return
						if (
							frame &&
							frame.width >= 180 &&
							frame.height >= 48 &&
							frame.height <= 80
						) {
							setMeasuredEntry((prev) =>
								prev &&
								prev.key === layoutKey &&
								Math.abs(prev.frame.x - frame.x) <= 0.5 &&
								Math.abs(prev.frame.bottom - frame.bottom) <= 0.5 &&
								Math.abs(prev.frame.width - frame.width) <= 0.5 &&
								Math.abs(prev.frame.height - frame.height) <= 0.5
									? prev
									: { key: layoutKey, frame },
							)
							if (lockOnSuccess) {
								lockedLayoutKeyRef.current = layoutKey
							}
						}
					})
					.catch(() => {
						// Fallback geometry remains active if native measurement fails
					})
			}

			measure(false)
			const t1 = setTimeout(() => measure(true), 400)
			const t2 = setTimeout(() => {
				if (lockedLayoutKeyRef.current !== layoutKey) {
					measure(true)
				}
			}, 900)
			return () => {
				cancelled = true
				clearTimeout(t1)
				clearTimeout(t2)
			}
		}, [shouldShow, layoutKey])

		if (!shouldShow) {
			return null
		}

		const measuredFrame =
			measuredEntry?.key === layoutKey ? measuredEntry.frame : null

		const availWidth = Math.max(260, windowWidth - insets.left - insets.right)
		const fallbackHeight = 62
		const fallbackWidth =
			availWidth >= 500
				? Math.min(availWidth - 140, 290)
				: Math.min(Math.max(availWidth - 126, 256), 278)
		const effectiveTop = tabBarHeight > 0 ? tabBarHeight : insets.bottom + 50
		const fallbackBottom = Math.max(12, effectiveTop - fallbackHeight - 2)
		const fallbackLeft = (windowWidth - fallbackWidth) / 2

		const pillX = measuredFrame?.x ?? fallbackLeft
		const pillBottom = measuredFrame?.bottom ?? fallbackBottom
		const pillWidth = measuredFrame?.width ?? fallbackWidth
		const pillHeight = measuredFrame?.height ?? fallbackHeight

		return (
			<View
				pointerEvents='none'
				style={[
					styles.nativePillOverlay,
					{
						left: pillX,
						bottom: pillBottom,
						width: pillWidth,
						height: pillHeight,
					},
				]}
			>
				<LiquidGlassChristmasLights
					width={pillWidth}
					height={pillHeight}
					isDark={isDark}
				/>
			</View>
		)
	},
)

interface SearchBarChristmasDecorProps {
	isDark: boolean
	compact?: boolean
}

/**
 * 搜索框顶缘圣诞积雪与冬青红果角标
 */
export const SearchBarChristmasDecor = memo(function SearchBarChristmasDecor({
	isDark,
	compact = false,
}: SearchBarChristmasDecorProps) {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	if (!enabled) return null

	const stroke = isDark ? 'rgba(255,255,255,0.4)' : '#8EBBE4'
	const endColor = isDark ? '#E7F3FF' : '#D5EAFF'

	return (
		<View
			pointerEvents='none'
			style={[
				styles.searchDecorWrap,
				compact ? styles.searchDecorCompact : styles.searchDecorFull,
			]}
		>
			<View style={styles.searchSnowLeft}>
				<Svg
					width={compact ? 42 : 68}
					height={compact ? 11 : 14}
					viewBox='0 0 68 14'
				>
					<Defs>
						<LinearGradient
							id='searchSnowGrad'
							x1='0'
							y1='0'
							x2='0'
							y2='1'
						>
							<Stop
								offset='0'
								stopColor='#FFFFFF'
								stopOpacity='0.96'
							/>
							<Stop
								offset='1'
								stopColor={endColor}
								stopOpacity='0.9'
							/>
						</LinearGradient>
					</Defs>
					<Path
						d='M2 10 C8 3, 20 2, 32 6 C42 2, 54 4, 65 9 C54 12, 40 9, 28 11 C18 12, 8 11, 2 10 Z'
						fill='url(#searchSnowGrad)'
						stroke={stroke}
						strokeWidth={0.75}
					/>
				</Svg>
			</View>
			<View
				style={[
					styles.searchHollyRight,
					compact ? { right: 8, top: -5 } : { right: 24, top: -6 },
				]}
			>
				<Svg
					width={compact ? 18 : 22}
					height={compact ? 13 : 16}
					viewBox='0 0 24 16'
				>
					<Path
						d='M12 10 C9 6, 4 5, 2 7 C4 9, 5 11, 3 13 C6 13, 9 12, 12 10 Z'
						fill='#2E8B57'
					/>
					<Path
						d='M12 10 C15 6, 20 5, 22 7 C20 9, 19 11, 21 13 C18 13, 15 12, 12 10 Z'
						fill='#227042'
					/>
					<Circle
						cx='10.2'
						cy='10.8'
						r='2.1'
						fill='#E03E3E'
					/>
					<Circle
						cx='13.8'
						cy='10.8'
						r='2.1'
						fill='#CC2A2A'
					/>
					<Circle
						cx='12'
						cy='8.3'
						r='2.1'
						fill='#EE4D4D'
					/>
					<Circle
						cx='11.2'
						cy='7.6'
						r='0.55'
						fill='#FFFFFF'
						opacity={0.85}
					/>
				</Svg>
			</View>
		</View>
	)
})

interface ChristmasTitleOrnamentProps {
	kind: 'tree' | 'holly' | 'snowflake'
	size?: number
}

/**
 * 首页顶部标题旁的小型圣诞元素图标（圣诞树 / 冬青 / 晶雪）
 */
export const ChristmasTitleOrnament = memo(function ChristmasTitleOrnament({
	kind,
	size = 21,
}: ChristmasTitleOrnamentProps) {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	const colorScheme = useColorScheme()
	const isDark = colorScheme === 'dark'
	if (!enabled) return null

	if (kind === 'tree') {
		return (
			<Svg
				width={size}
				height={size}
				viewBox='0 0 24 24'
			>
				<Path
					d='M12 2L13.1 4.4L15.6 4.7L13.7 6.4L14.2 8.8L12 7.5L9.8 8.8L10.3 6.4L8.4 4.7L10.9 4.4Z'
					fill='#FFD54F'
				/>
				<Path
					d='M12 5.5L7.5 11.2H16.5L12 5.5Z'
					fill='#2E8B57'
				/>
				<Path
					d='M12 9L6 15.2H18L12 9Z'
					fill='#277A4C'
				/>
				<Path
					d='M12 12.8L4.6 19.2H19.4L12 12.8Z'
					fill='#1F6840'
				/>
				<Path
					d='M10.4 19.2H13.6V22H10.4V19.2Z'
					fill='#7C5335'
				/>
				<Circle
					cx='10.5'
					cy='12.8'
					r='1.05'
					fill='#EF5350'
				/>
				<Circle
					cx='13.8'
					cy='15.6'
					r='1.05'
					fill='#FFD54F'
				/>
				<Circle
					cx='9.2'
					cy='17.6'
					r='1'
					fill='#FFFFFF'
				/>
				<Circle
					cx='15.4'
					cy='17.9'
					r='0.95'
					fill='#EF5350'
				/>
			</Svg>
		)
	}

	if (kind === 'holly') {
		return (
			<Svg
				width={size + 2}
				height={size}
				viewBox='0 0 24 20'
			>
				<Path
					d='M12 12 C8.5 7, 3.5 6, 1.5 8.5 C3.5 10.5, 4.5 13, 2.5 15.5 C6 15.5, 9.5 14, 12 12 Z'
					fill='#2E8B57'
				/>
				<Path
					d='M12 12 C15.5 7, 20.5 6, 22.5 8.5 C20.5 10.5, 19.5 13, 21.5 15.5 C18 15.5, 14.5 14, 12 12 Z'
					fill='#227042'
				/>
				<Circle
					cx='10'
					cy='12.5'
					r='2.3'
					fill='#E03E3E'
				/>
				<Circle
					cx='14'
					cy='12.5'
					r='2.3'
					fill='#C92B2B'
				/>
				<Circle
					cx='12'
					cy='9.8'
					r='2.3'
					fill='#EE4F4F'
				/>
				<Circle
					cx='11.2'
					cy='9'
					r='0.6'
					fill='#FFFFFF'
					opacity={0.85}
				/>
			</Svg>
		)
	}

	const flakeColor = isDark ? '#DCEEFF' : '#64A9E0'
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 24 24'
			fill='none'
		>
			<Path
				d='M12 2V22 M2 12H22 M4.93 4.93L19.07 19.07 M19.07 4.93L4.93 19.07 M12 5.4L9.9 3.3 M12 5.4L14.1 3.3 M12 18.6L9.9 20.7 M12 18.6L14.1 20.7 M5.4 12L3.3 9.9 M5.4 12L3.3 14.1 M18.6 12L20.7 9.9 M18.6 12L20.7 14.1'
				stroke={flakeColor}
				strokeWidth={1.8}
				strokeLinecap='round'
				strokeLinejoin='round'
			/>
			<Circle
				cx='12'
				cy='12'
				r='1.7'
				fill='#FFFFFF'
				stroke={flakeColor}
				strokeWidth={0.8}
			/>
		</Svg>
	)
})

interface SantaHatBadgeProps {
	variant?: 'red' | 'green'
	size?: 'small' | 'large'
}

/**
 * 头像左上角的迷你圣诞帽挂件（支持红 / 绿配色与小 / 大尺寸）
 */
export const SantaHatBadge = memo(function SantaHatBadge({
	variant = 'red',
	size = 'small',
}: SantaHatBadgeProps) {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	if (!enabled) return null

	const bodyFill = variant === 'green' ? '#248F52' : '#D9383A'
	const highlightStroke = variant === 'green' ? '#55D98B' : '#F26D6D'
	const svgWidth = size === 'large' ? 42 : 28
	const svgHeight = size === 'large' ? 36 : 24

	return (
		<View
			pointerEvents='none'
			style={size === 'large' ? styles.santaHatWrapLarge : styles.santaHatWrap}
		>
			<Svg
				width={svgWidth}
				height={svgHeight}
				viewBox='0 0 32 28'
			>
				<Path
					d='M6 20 C8 9, 17 4, 27 8 C23 9, 21 12, 23 19 Z'
					fill={bodyFill}
				/>
				<Path
					d='M10 17 C12 10, 17 7, 23 9'
					stroke={highlightStroke}
					strokeWidth={1.5}
					strokeLinecap='round'
					fill='none'
					opacity={0.75}
				/>
				<Circle
					cx='27.5'
					cy='10.5'
					r='3.6'
					fill='#FFFFFF'
					stroke='#DCE6F0'
					strokeWidth={0.45}
				/>
				<Path
					d='M3.5 21 C3.5 18.6, 5.5 17.5, 8 17.8 L22 17.8 C24.5 17.5, 26.2 19, 25.8 21.4 C25.4 23.2, 23.8 24, 21.6 24 L7.6 24 C5.2 24, 3.5 22.8, 3.5 21 Z'
					fill='#FFFFFF'
					stroke='#DCE6F0'
					strokeWidth={0.45}
				/>
			</Svg>
		</View>
	)
})

const styles = StyleSheet.create({
	nativePillOverlay: {
		position: 'absolute',
		zIndex: 997,
	},
	ledStripWrap: {
		position: 'absolute',
		left: -LIGHT_STRIP_PAD,
		top: -LIGHT_STRIP_PAD,
		zIndex: 12,
	},
	neonSignWrap: {
		position: 'absolute',
		top: LIGHT_STRIP_PAD - 11.5,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
		zIndex: 14,
	},
	neonEndNode: {
		width: 4,
		height: 4,
		borderRadius: 2,
		shadowOffset: { width: 0, height: 0 },
		shadowOpacity: 0.95,
		shadowRadius: 3.5,
	},
	neonEndNodeRed: {
		backgroundColor: '#FF5A67',
		shadowColor: '#FF4D5A',
	},
	neonEndNodeGold: {
		backgroundColor: '#FFE082',
		shadowColor: '#FFD54F',
	},
	neonTextBox: {
		position: 'relative',
		justifyContent: 'center',
	},
	neonTextBase: {
		fontFamily: Platform.OS === 'ios' ? 'Snell Roundhand' : 'serif',
		fontWeight: '700',
		fontStyle: 'italic',
		fontSize: 13.5,
		lineHeight: 17,
		letterSpacing: 0.2,
		paddingHorizontal: 2,
	},
	neonTextGlow: {
		position: 'absolute',
		left: 0,
		top: 0,
		textShadowOffset: { width: 0, height: 0 },
		textShadowRadius: 8,
	},
	neonGlowDark: {
		color: '#FFD54F',
		textShadowColor: 'rgba(255, 196, 61, 0.95)',
	},
	neonGlowLight: {
		color: '#E53946',
		textShadowColor: 'rgba(255, 160, 40, 0.85)',
	},
	neonTextCore: {
		textShadowOffset: { width: 0, height: 0 },
		textShadowRadius: 4,
	},
	neonCoreDark: {
		color: '#FFF9E6',
		textShadowColor: 'rgba(255, 90, 103, 0.85)',
	},
	neonCoreLight: {
		color: '#FFFFFF',
		textShadowColor: 'rgba(229, 57, 70, 0.92)',
	},
	searchDecorWrap: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		zIndex: 10,
	},
	searchDecorFull: {
		height: 14,
	},
	searchDecorCompact: {
		height: 11,
	},
	searchSnowLeft: {
		position: 'absolute',
		left: 26,
		top: -6,
	},
	searchHollyRight: {
		position: 'absolute',
	},
	santaHatWrap: {
		position: 'absolute',
		top: -11,
		left: -9,
		transform: [{ rotate: '-18deg' }],
		zIndex: 8,
	},
	santaHatWrapLarge: {
		position: 'absolute',
		top: -16,
		left: -12,
		transform: [{ rotate: '-18deg' }],
		zIndex: 8,
	},
})
