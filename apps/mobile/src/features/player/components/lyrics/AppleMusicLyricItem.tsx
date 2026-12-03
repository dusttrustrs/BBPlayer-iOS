import type { LyricLine, LyricSpan } from '@bbplayer/splash'
import MaskedView from '@react-native-masked-view/masked-view'
import { LinearGradient } from 'expo-linear-gradient'
import { memo, useCallback, useRef, useState } from 'react'
import {
	Pressable,
	StyleSheet,
	Text,
	View,
	type GestureResponderEvent,
	type LayoutChangeEvent,
	type StyleProp,
	type TextStyle,
} from 'react-native'
import { useTheme } from 'react-native-paper'
import Animated, {
	createAnimatedComponent,
	Easing,
	Extrapolation,
	interpolate,
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useDerivedValue,
	useSharedValue,
	withDelay,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import type { LyricLineItemProps } from './LyricLineItem'

const AnimatedPressable = createAnimatedComponent(Pressable)

/**
 * 参考 amll-dev/applemusic-like-lyrics (AMLL) 物理弹簧参数：
 * - Scale 弹簧：{ mass: 2, damping: 25, stiffness: 100 }（厚重顺滑、零多余回弹）
 * - Cascade 弹簧：{ mass: 0.9, damping: 15, stiffness: 90 }（逐行涟漪波浪）
 */
const AMLL_SCALE_SPRING = {
	mass: 1.8,
	damping: 24,
	stiffness: 110,
}

const AMLL_WAVE_SPRING = {
	mass: 0.9,
	damping: 16,
	stiffness: 95,
}

const AMLL_PRESS_SPRING = {
	mass: 0.6,
	damping: 18,
	stiffness: 260,
}

const FEATHER_WIDTH = 22
const EMPHASIZE_MIN_DURATION_MS = 950
const EMPHASIZE_LAST_WORD_MIN_MS = 650
const INTERLUDE_ENTER_MS = 520
const INTERLUDE_EXIT_MS = 680
const DOT_INDICES = [0, 1, 2] as const

interface AppleMusicWordProps {
	span: LyricSpan
	isLastWord: boolean
	currentTime: SharedValue<number>
	baseStyle: StyleProp<TextStyle>
	activeColor: string
	inactiveColor: string
	isDark: boolean
}

/**
 * 复刻 AMLL 逐字渲染器（dom/lyric-line.ts + float + emphasize）：
 * 1. 柔边水平渐变光带扫描（MaskedView + LinearGradient 22px 羽化边缘，纯 GPU translateX）；
 * 2. AMLL `createFloatAnimation`：唱到该字时沿 ease-out 曲线向上轻浮并保持至本行结束；
 * 3. AMLL `createEmphasizeAnimation`：长音节（>=950ms）或句尾延音（>=650ms）触发呼吸放大与辉光绽放。
 */
const AppleMusicWord = memo(function AppleMusicWord({
	span,
	isLastWord,
	currentTime,
	baseStyle,
	activeColor,
	inactiveColor,
	isDark,
}: AppleMusicWordProps) {
	const [measuredWidth, setMeasuredWidth] = useState(0)
	const wordWidth = useSharedValue(0)

	const durationMs = Math.max(1, span.endTime - span.startTime)
	const trimmed = span.text.trim()
	const isPunctuationOnly =
		trimmed.length === 0 || /^[\p{P}\p{S}\s]+$/u.test(trimmed)
	const shouldEmphasize =
		!isPunctuationOnly &&
		(durationMs >= EMPHASIZE_MIN_DURATION_MS ||
			(isLastWord && durationMs >= EMPHASIZE_LAST_WORD_MIN_MS))
	// AMLL emphasize 强度系数（长音/尾音上限 1.2）
	const emphasizeAmount = shouldEmphasize
		? Math.min(1.15, (durationMs / 1000) * 0.52 + (isLastWord ? 0.24 : 0))
		: 0

	const handleLayout = useCallback(
		(e: LayoutChangeEvent) => {
			const w = e.nativeEvent.layout.width
			if (w > 0 && Math.abs(w - wordWidth.value) > 0.5) {
				wordWidth.set(w)
				setMeasuredWidth(Math.ceil(w))
			}
		},
		[wordWidth],
	)

	const wordProgress = useDerivedValue(() => {
		const timeMs = currentTime.value * 1000
		if (timeMs <= span.startTime) return 0
		if (timeMs >= span.endTime) return 1
		return (timeMs - span.startTime) / durationMs
	}, [span.startTime, span.endTime, durationMs])

	// AMLL 持续上浮 + 长音强调缩放
	const motionStyle = useAnimatedStyle(() => {
		const timeMs = currentTime.value * 1000
		const p = wordProgress.value

		// 1. Float-up: duration = max(850ms, wordDuration)，保持在浮起位置直到本行结束
		const floatDur = Math.max(850, durationMs)
		const rawFloatT = (timeMs - span.startTime) / floatDur
		const floatT = rawFloatT < 0 ? 0 : rawFloatT > 1 ? 1 : rawFloatT
		const floatEase = 1 - Math.pow(1 - floatT, 2.2)
		let translateY = -2.2 * floatEase

		// 2. Emphasize bloom（长音/句尾延音钟形缩放 + 额外托举）
		let scale = 1
		if (shouldEmphasize && p > 0 && p < 1) {
			const bell = Math.sin(Math.pow(p, 0.78) * Math.PI)
			scale = 1 + 0.085 * emphasizeAmount * bell
			translateY -= 1.6 * emphasizeAmount * bell
		}

		return {
			transform: [{ translateY }, { scale }],
		}
	})

	// 柔边遮罩滑块：仅操作 GPU translateX，零重排
	const maskSliderStyle = useAnimatedStyle(() => {
		const w = wordWidth.value
		if (w <= 0) {
			return { transform: [{ translateX: -FEATHER_WIDTH }] }
		}
		const p = wordProgress.value
		const totalSlide = w + FEATHER_WIDTH
		const tx = p <= 0 ? -totalSlide : p >= 1 ? 0 : -totalSlide * (1 - p)
		return {
			transform: [{ translateX: tx }],
		}
	})

	// 发光背层：在音节扫过或长音强调时泛起柔和 Apple Music 辉光
	const glowStyle = useAnimatedStyle(() => {
		if (!isDark) return { opacity: 0 }
		const p = wordProgress.value
		if (p <= 0) return { opacity: 0 }
		if (shouldEmphasize && p < 1) {
			const bell = Math.sin(Math.pow(p, 0.78) * Math.PI)
			return { opacity: 0.22 + 0.68 * bell }
		}
		if (p < 1) {
			return { opacity: 0.24 + 0.36 * Math.sin(p * Math.PI) }
		}
		return { opacity: 0.24 }
	})

	const showFeatheredMask = measuredWidth > 0 && span.text.length <= 28

	return (
		<Animated.View
			style={[styles.wordContainer, motionStyle]}
			onLayout={handleLayout}
		>
			{/* 底层未唱半透明歌词 */}
			<Text
				style={[baseStyle, { color: inactiveColor }]}
				numberOfLines={span.text.length <= 28 ? 1 : undefined}
			>
				{span.text}
			</Text>

			{/* 暗色模式柔光晕染层（位于高亮层下方，营造 AMLL 通透辉光） */}
			{isDark && showFeatheredMask ? (
				<Animated.View
					style={[styles.wordOverlay, glowStyle]}
					pointerEvents='none'
				>
					<Text
						style={[
							baseStyle,
							styles.emphasizeHaloText,
							{ color: activeColor },
						]}
						numberOfLines={1}
					>
						{span.text}
					</Text>
				</Animated.View>
			) : null}

			{/* 柔边渐变扫描高亮层 */}
			{showFeatheredMask ? (
				<View
					style={styles.wordOverlay}
					pointerEvents='none'
				>
					<MaskedView
						style={{ width: measuredWidth, height: '100%' }}
						maskElement={
							<View style={styles.maskClip}>
								<Animated.View
									style={[
										styles.maskSlider,
										{ width: measuredWidth + FEATHER_WIDTH },
										maskSliderStyle,
									]}
								>
									<View style={[styles.maskSolid, { width: measuredWidth }]} />
									<LinearGradient
										colors={['#000000', 'transparent']}
										start={{ x: 0, y: 0 }}
										end={{ x: 1, y: 0 }}
										style={styles.maskFeather}
									/>
								</Animated.View>
							</View>
						}
					>
						<Text
							style={[
								baseStyle,
								isDark && styles.activeGlowText,
								{ color: activeColor },
							]}
							numberOfLines={1}
						>
							{span.text}
						</Text>
					</MaskedView>
				</View>
			) : null}
		</Animated.View>
	)
})

interface AppleMusicInterludeDotsProps {
	gapStartMs: number
	gapEndMs: number
	currentTime: SharedValue<number>
	dotColor: string
}

/**
 * 复刻 AMLL 三阶段谐波呼吸间奏点（dom/interlude-dots.ts + base/interlude-dots.ts）：
 * 1. Enter（前 520ms）：三点按 80ms 交错淡入弹起；
 * 2. Body（主体间奏）：全局谐波呼吸缩放（1.0 ↔ 1.08）+ 三点顺序逐一点亮；
 * 3. Exit（末尾 680ms）：先蓄力微膨（1.0 → 1.16），再干脆收缩淡出（1.16 → 0.45）迎接人声入场。
 */
const InterludeDot = memo(function InterludeDot({
	dotIndex,
	gapStartMs,
	gapEndMs,
	currentTime,
	dotColor,
}: {
	dotIndex: number
	gapStartMs: number
	gapEndMs: number
	currentTime: SharedValue<number>
	dotColor: string
}) {
	const durationMs = Math.max(1, gapEndMs - gapStartMs)

	const dotStyle = useAnimatedStyle(() => {
		const timeMs = currentTime.value * 1000
		const elapsed = timeMs - gapStartMs
		const remaining = gapEndMs - timeMs

		if (elapsed < 0 || remaining <= 0) {
			return { opacity: 0, transform: [{ scale: 0.6 }] }
		}

		// 1. 顺序点亮进度（dot 0: 0..33%, dot 1: 33..66%, dot 2: 66..94%）
		const bodyDuration = Math.max(1, durationMs - INTERLUDE_EXIT_MS * 0.4)
		const overallP = Math.min(1, Math.max(0, elapsed / bodyDuration))
		const segStart = dotIndex / 3
		const segEnd = (dotIndex + 1) / 3
		const fill = interpolate(
			overallP,
			[segStart, segEnd],
			[0, 1],
			Extrapolation.CLAMP,
		)

		// 2. 入场交错（80ms * dotIndex）
		const enterDelay = dotIndex * 80
		const enterT = interpolate(
			elapsed - enterDelay,
			[0, INTERLUDE_ENTER_MS - 160],
			[0, 1],
			Extrapolation.CLAMP,
		)
		const enterEase = 1 - Math.pow(1 - enterT, 3)

		// 3. 全局谐波呼吸（1.4s 周期，与 AMLL breathingProgress 视觉一致）
		const breath = 1 + 0.07 * Math.sin((elapsed / 1400) * Math.PI * 2)

		// 4. 离场蓄力膨胀 + 瞬时收拢（AMLL signature exit）
		let exitScale = 1
		let exitOpacity = 1
		if (remaining < INTERLUDE_EXIT_MS) {
			const exitP = 1 - remaining / INTERLUDE_EXIT_MS
			if (exitP < 0.42) {
				// 蓄力上扬 1.0 → 1.16
				const swellT = exitP / 0.42
				exitScale = 1 + 0.16 * Math.sin(swellT * Math.PI * 0.5)
			} else {
				// 干脆收缩 1.16 → 0.45 并淡出
				const shrinkT = (exitP - 0.42) / 0.58
				const shrinkEase = shrinkT * shrinkT
				exitScale = 1.16 - 0.71 * shrinkEase
				exitOpacity = 1 - shrinkEase
			}
		}

		const baseOpacity = 0.26 + 0.74 * fill
		const baseScale = (0.76 + 0.24 * enterEase) * (0.9 + 0.12 * fill) * breath

		return {
			opacity: baseOpacity * enterEase * exitOpacity,
			transform: [{ scale: baseScale * exitScale }],
		}
	})

	return (
		<Animated.View
			style={[styles.interludeDot, { backgroundColor: dotColor }, dotStyle]}
		/>
	)
})

export const AppleMusicInterludeDots = memo(function AppleMusicInterludeDots({
	gapStartMs,
	gapEndMs,
	currentTime,
	dotColor,
}: AppleMusicInterludeDotsProps) {
	const isActive = useDerivedValue(() => {
		const timeMs = currentTime.value * 1000
		return timeMs >= gapStartMs && timeMs < gapEndMs - 60
	}, [gapStartMs, gapEndMs])

	const containerStyle = useAnimatedStyle(() => ({
		height: withTiming(isActive.value ? 36 : 0, {
			duration: 360,
			easing: Easing.out(Easing.cubic),
		}),
		opacity: withTiming(isActive.value ? 1 : 0, { duration: 240 }),
		marginVertical: withTiming(isActive.value ? 6 : 0, {
			duration: 360,
			easing: Easing.out(Easing.cubic),
		}),
	}))

	return (
		<Animated.View
			style={[styles.interludeContainer, containerStyle]}
			pointerEvents='none'
		>
			{DOT_INDICES.map((dotIndex) => (
				<InterludeDot
					key={dotIndex}
					dotIndex={dotIndex}
					gapStartMs={gapStartMs}
					gapEndMs={gapEndMs}
					currentTime={currentTime}
					dotColor={dotColor}
				/>
			))}
		</Animated.View>
	)
})

export interface AppleMusicLyricLineItemProps extends LyricLineItemProps {
	compact?: boolean
	isUserScrolling?: SharedValue<boolean>
}

export const AppleMusicLyricLineItem = memo(function AppleMusicLyricLineItem({
	item,
	currentHighlightIndex,
	jumpToThisLyric,
	index,
	onPressBackground,
	currentTime,
	enableVerbatimLyrics,
	preferredLyricType = 'translation',
	compact = false,
	isUserScrolling,
}: AppleMusicLyricLineItemProps) {
	const theme = useTheme()
	const isDark = theme.dark

	const activeColor = isDark ? '#FFFFFF' : '#111111'
	const inactiveColor = isDark
		? 'rgba(255, 255, 255, 0.38)'
		: 'rgba(17, 17, 17, 0.30)'
	const activeSubColor = isDark
		? 'rgba(255, 255, 255, 0.78)'
		: 'rgba(17, 17, 17, 0.68)'
	const pressedBg = isDark
		? 'rgba(255, 255, 255, 0.10)'
		: 'rgba(17, 17, 17, 0.06)'

	const [isVerbatimActive, setIsVerbatimActive] = useState(false)
	const [isActiveLine, setIsActiveLine] = useState(false)
	const pressScale = useSharedValue(1)
	const pressHighlight = useSharedValue(0)
	const waveOffsetY = useSharedValue(0)

	// 追踪高亮行切换：同步 React 态挂载柔边逐字层 + 触发 AMLL 逐行波浪交错弹性
	useAnimatedReaction(
		() => currentHighlightIndex.value,
		(nextIdx, prevIdx) => {
			const active = nextIdx === index
			scheduleOnRN(setIsActiveLine, active)
			scheduleOnRN(
				setIsVerbatimActive,
				active &&
					enableVerbatimLyrics &&
					item.isDynamic &&
					Boolean(item.spans) &&
					item.spans.length > 0,
			)

			// AMLL 逐行交错涟漪波浪（仅对视口附近 6 行施加轻微弹性冲量，性能极低开销）
			if (prevIdx !== null && prevIdx !== nextIdx) {
				const signedDist = index - nextIdx
				const absDist = Math.abs(signedDist)
				if (absDist <= 6) {
					const direction = nextIdx > prevIdx ? 1 : -1
					const staggerMs = Math.min(absDist * 42, 260)
					waveOffsetY.set(direction * 7)
					waveOffsetY.set(withDelay(staggerMs, withSpring(0, AMLL_WAVE_SPRING)))
				}
			}
		},
		[enableVerbatimLyrics, index, item.isDynamic, item.spans],
	)

	// AMLL 层次景深 + 手动滚动全行清晰透亮 + 左侧锚点厚重弹簧缩放
	const containerAnimatedStyle = useAnimatedStyle(() => {
		const distance = Math.abs(currentHighlightIndex.value - index)
		const scrolling = isUserScrolling ? isUserScrolling.value : false
		const staggerMs = scrolling ? 0 : Math.min(distance * 36, 220)

		let targetOpacity: number
		if (distance === 0) {
			targetOpacity = 1
		} else if (scrolling) {
			// 用户拖动浏览歌词时，非当前行立刻透亮以便清晰寻句点跳
			targetOpacity = distance === 1 ? 0.86 : 0.76
		} else if (distance === 1) {
			targetOpacity = 0.46
		} else if (distance === 2) {
			targetOpacity = 0.3
		} else if (distance === 3) {
			targetOpacity = 0.2
		} else {
			targetOpacity = 0.13
		}

		// AMLL 以 1.0 为当前行基准，非当前行缩至 0.945~0.91，保证放大不虚化、右侧永不裁切
		const targetScale =
			distance === 0
				? 1.0
				: distance === 1
					? 0.945
					: distance === 2
						? 0.93
						: 0.915

		return {
			opacity: withDelay(
				staggerMs,
				withTiming(targetOpacity, {
					duration: scrolling ? 200 : 340,
					easing: Easing.out(Easing.quad),
				}),
			),
			backgroundColor: pressHighlight.value > 0.05 ? pressedBg : 'transparent',
			transform: [
				{ translateY: waveOffsetY.value },
				{
					scale: withDelay(
						staggerMs,
						withSpring(targetScale, AMLL_SCALE_SPRING),
					),
				},
				{ scale: pressScale.value },
			],
		}
	})

	const subText =
		preferredLyricType === 'romaji'
			? item.romaji || item.translation || item.translations?.[0]
			: item.translation || item.romaji || item.translations?.[0]

	const touchStartRef = useRef<{ x: number; y: number } | null>(null)

	const handleTouchStart = (e: GestureResponderEvent) => {
		touchStartRef.current = {
			x: e.nativeEvent.pageX,
			y: e.nativeEvent.pageY,
		}
	}

	const handlePressIn = () => {
		pressScale.set(withSpring(0.97, AMLL_PRESS_SPRING))
		pressHighlight.set(withTiming(1, { duration: 110 }))
	}

	const handlePressOut = () => {
		pressScale.set(withSpring(1, AMLL_PRESS_SPRING))
		pressHighlight.set(withTiming(0, { duration: 180 }))
	}

	const handlePress = (e: GestureResponderEvent) => {
		if (touchStartRef.current) {
			const dx = Math.abs(e.nativeEvent.pageX - touchStartRef.current.x)
			const dy = Math.abs(e.nativeEvent.pageY - touchStartRef.current.y)
			if (dx > 8 || dy > 12) {
				return
			}
		}
		jumpToThisLyric(index)
	}

	const textStyle = compact ? styles.appleItemTextCompact : styles.appleItemText
	const spanCount = item.spans?.length ?? 0

	return (
		<View style={styles.appleItemWrapper}>
			<Pressable
				style={StyleSheet.absoluteFill}
				onPress={onPressBackground}
			/>
			<AnimatedPressable
				style={[styles.appleItemButton, containerAnimatedStyle]}
				onTouchStart={handleTouchStart}
				onPressIn={handlePressIn}
				onPressOut={handlePressOut}
				onPress={handlePress}
			>
				{isVerbatimActive ? (
					<View style={styles.verbatimRow}>
						{item.spans.map((span, idx) => (
							<AppleMusicWord
								// oxlint-disable-next-line react/no-array-index-key
								key={`${index}_${idx}`}
								span={span}
								isLastWord={idx === spanCount - 1}
								currentTime={currentTime}
								baseStyle={textStyle}
								activeColor={activeColor}
								inactiveColor={inactiveColor}
								isDark={isDark}
							/>
						))}
					</View>
				) : (
					<Text
						style={[
							textStyle,
							{ color: isActiveLine ? activeColor : inactiveColor },
							isActiveLine && isDark && styles.activeGlowText,
						]}
					>
						{item.content}
					</Text>
				)}
				{subText ? (
					<Text
						style={[
							compact
								? styles.appleItemTranslationCompact
								: styles.appleItemTranslation,
							{ color: isActiveLine ? activeSubColor : inactiveColor },
						]}
					>
						{subText}
					</Text>
				) : null}
			</AnimatedPressable>
		</View>
	)
})

export function computeInterludeGapMs(
	prevLine: LyricLine | undefined,
	nextLine: LyricLine | undefined,
): { startMs: number; endMs: number } | null {
	if (!nextLine) return null
	if (!prevLine) {
		// 歌曲前奏间奏点（>= 4 秒）
		if (nextLine.startTime >= 4000) {
			return { startMs: 300, endMs: nextLine.startTime }
		}
		return null
	}

	const prevEnd =
		prevLine.endTime && prevLine.endTime > prevLine.startTime
			? prevLine.endTime
			: prevLine.spans && prevLine.spans.length > 0
				? (prevLine.spans.at(-1)?.endTime ?? prevLine.startTime)
				: prevLine.startTime + 2500

	if (nextLine.startTime - prevEnd >= 5000) {
		return { startMs: prevEnd + 350, endMs: nextLine.startTime }
	}
	return null
}

const styles = StyleSheet.create({
	appleItemWrapper: {
		flexDirection: 'column',
		alignItems: 'stretch',
		marginVertical: 9,
		paddingVertical: 2,
	},
	appleItemButton: {
		flexDirection: 'column',
		alignItems: 'flex-start',
		gap: 6,
		borderRadius: 14,
		paddingVertical: 7,
		marginHorizontal: 22,
		paddingHorizontal: 10,
		alignSelf: 'flex-start',
		transformOrigin: 'left center',
	},
	verbatimRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'baseline',
	},
	wordContainer: {
		position: 'relative',
		justifyContent: 'center',
		alignItems: 'flex-start',
	},
	wordOverlay: {
		...StyleSheet.absoluteFill,
	},
	maskClip: {
		flex: 1,
		overflow: 'hidden',
	},
	maskSlider: {
		flex: 1,
		flexDirection: 'row',
	},
	maskSolid: {
		height: '100%',
		backgroundColor: '#000000',
	},
	maskFeather: {
		width: FEATHER_WIDTH,
		height: '100%',
	},
	appleItemText: {
		textAlign: 'left',
		fontSize: 28,
		fontWeight: '800',
		letterSpacing: -0.35,
		lineHeight: 37,
	},
	appleItemTextCompact: {
		textAlign: 'left',
		fontSize: 24,
		fontWeight: '800',
		letterSpacing: -0.25,
		lineHeight: 32,
	},
	appleItemTranslation: {
		textAlign: 'left',
		fontSize: 17,
		fontWeight: '600',
		letterSpacing: -0.1,
		lineHeight: 24,
		marginTop: 2,
	},
	appleItemTranslationCompact: {
		textAlign: 'left',
		fontSize: 15,
		fontWeight: '600',
		letterSpacing: -0.05,
		lineHeight: 21,
		marginTop: 2,
	},
	activeGlowText: {
		textShadowColor: 'rgba(255, 255, 255, 0.34)',
		textShadowOffset: { width: 0, height: 0 },
		textShadowRadius: 10,
	},
	emphasizeHaloText: {
		textShadowColor: 'rgba(255, 255, 255, 0.72)',
		textShadowOffset: { width: 0, height: 0 },
		textShadowRadius: 18,
	},
	interludeContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 11,
		marginHorizontal: 32,
		overflow: 'visible',
	},
	interludeDot: {
		width: 11,
		height: 11,
		borderRadius: 5.5,
	},
})
