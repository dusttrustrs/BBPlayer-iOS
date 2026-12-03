import type { LyricLine, LyricSpan } from '@bbplayer/splash'
import { memo, useCallback, useRef } from 'react'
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
	interpolateColor,
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useDerivedValue,
	useSharedValue,
	withDelay,
	withSpring,
	withTiming,
} from 'react-native-reanimated'

import type { LyricLineItemProps } from './LyricLineItem'

const AnimatedPressable = createAnimatedComponent(Pressable)

/**
 * 参考 amll-dev/applemusic-like-lyrics (AMLL) 物理弹簧与时序参数：
 * - 无模糊光晕：严格遵循 Apple Music 原生锐利字形与清晰对比度；
 * - 0ms 零延迟激活：纯 UI 线程 Reanimated 驱动，无任何 React setState / MaskedView 挂载卡顿；
 * - 弹簧响应：当前行零延迟立即聚焦（scale 1.0），非当前行柔和退让（scale 0.935~0.92）。
 */
const AMLL_FOCUS_SPRING = {
	mass: 1.0,
	damping: 22,
	stiffness: 190,
}

const AMLL_WAVE_SPRING = {
	mass: 0.85,
	damping: 18,
	stiffness: 120,
}

const AMLL_PRESS_SPRING = {
	mass: 0.5,
	damping: 18,
	stiffness: 280,
}

const EMPHASIZE_MIN_DURATION_MS = 1000
const INTERLUDE_ENTER_MS = 480
const INTERLUDE_EXIT_MS = 640
const DOT_INDICES = [0, 1, 2] as const

interface AppleMusicWordProps {
	span: LyricSpan
	lineIndex: number
	currentHighlightIndex: SharedValue<number>
	currentTime: SharedValue<number>
	baseStyle: StyleProp<TextStyle>
	activeColor: string
	inactiveColor: string
}

/**
 * 极速无延迟 AMLL 逐字渲染器（零 useState / 零 MaskedView / 零文字光晕）：
 * - 预挂载极轻量纯 Reanimated 节点，布局宽度在首次排版即写入 SharedValue，唱到该行第 0ms 即同步点亮；
 * - 短单字（如快速中文音节）采用顺滑透明度点亮，长音节/英文词采用精准左向右扫光填充；
 * - 遵循 AMLL `createFloatAnimation`：唱到该字时沿缓出曲线轻浮 -2px 并保持至本行结束，切行后平滑回落；
 * - 长音节（>=1000ms）附带克制的呼吸微放大（上限 1.045x），无任何糊边白光晕。
 */
const AppleMusicWord = memo(function AppleMusicWord({
	span,
	lineIndex,
	currentHighlightIndex,
	currentTime,
	baseStyle,
	activeColor,
	inactiveColor,
}: AppleMusicWordProps) {
	const wordWidth = useSharedValue(0)
	const durationMs = Math.max(1, span.endTime - span.startTime)
	const trimmed = span.text.trim()
	const isPunctuationOnly =
		trimmed.length === 0 || /^[\p{P}\p{S}\s]+$/u.test(trimmed)
	const isShortSingleChar = trimmed.length === 1 && durationMs < 420
	const isLongWrappedSpan = span.text.length > 28
	const isFadeWord = isShortSingleChar || isLongWrappedSpan
	const shouldEmphasize =
		!isPunctuationOnly &&
		!isLongWrappedSpan &&
		durationMs >= EMPHASIZE_MIN_DURATION_MS

	const handleLayout = useCallback(
		(e: LayoutChangeEvent) => {
			const w = e.nativeEvent.layout.width
			if (w > 0 && Math.abs(w - wordWidth.value) > 0.5) {
				wordWidth.set(w)
			}
		},
		[wordWidth],
	)

	// 逐字轻浮 + 长音克制缩放（纯 UI 线程计算，切离本行时平滑复位）
	const motionStyle = useAnimatedStyle(() => {
		if (currentHighlightIndex.value !== lineIndex) {
			return {
				transform: [
					{ translateY: withTiming(0, { duration: 260 }) },
					{ scale: withTiming(1, { duration: 260 }) },
				],
			}
		}

		const timeMs = currentTime.value * 1000
		if (timeMs <= span.startTime) {
			return {
				transform: [{ translateY: 0 }, { scale: 1 }],
			}
		}

		const p = Math.min(1, (timeMs - span.startTime) / durationMs)
		const floatDur = Math.max(650, durationMs)
		const floatT = Math.min(1, (timeMs - span.startTime) / floatDur)
		const floatEase = 1 - Math.pow(1 - floatT, 2.4)
		let translateY = -2.0 * floatEase

		let scale = 1
		if (shouldEmphasize && p > 0 && p < 1) {
			const bell = Math.sin(Math.pow(p, 0.76) * Math.PI)
			scale = 1 + 0.045 * bell
			translateY -= 1.0 * bell
		}

		return {
			transform: [{ translateY }, { scale }],
		}
	})

	// 精准高亮覆盖层：短单字柔滑渐亮，多字/长音顺滑左向右扫光
	const highlightClipStyle = useAnimatedStyle(() => {
		if (currentHighlightIndex.value !== lineIndex) {
			return { opacity: 0, width: 0 }
		}

		const timeMs = currentTime.value * 1000
		if (timeMs <= span.startTime) {
			return { opacity: 0, width: 0 }
		}

		const w = wordWidth.value
		const fullW = w > 0 ? Math.ceil(w) + 2 : undefined
		if (timeMs >= span.endTime) {
			return { opacity: 1, width: fullW }
		}

		const p = (timeMs - span.startTime) / durationMs
		if (isFadeWord || w <= 0) {
			return {
				opacity: Math.pow(p, 0.7),
				width: fullW,
			}
		}

		return {
			opacity: p < 0.08 ? p / 0.08 : 1,
			width: (Math.ceil(w) + 2) * p,
		}
	})

	const innerActiveTextStyle = useAnimatedStyle(() => ({
		width:
			!isLongWrappedSpan && wordWidth.value > 0
				? Math.ceil(wordWidth.value) + 2
				: undefined,
	}))

	return (
		<Animated.View
			style={[styles.wordContainer, motionStyle]}
			onLayout={handleLayout}
		>
			<Text
				style={[baseStyle, { color: inactiveColor }]}
				numberOfLines={isLongWrappedSpan ? undefined : 1}
			>
				{span.text}
			</Text>
			<Animated.View
				style={[styles.wordHighlightClip, highlightClipStyle]}
				pointerEvents='none'
			>
				<Animated.Text
					style={[baseStyle, { color: activeColor }, innerActiveTextStyle]}
					numberOfLines={isLongWrappedSpan ? undefined : 1}
				>
					{span.text}
				</Animated.Text>
			</Animated.View>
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
 * 复刻 AMLL 三阶段呼吸间奏点（Enter / Body / Exit），无光晕、简洁利落。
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

		const enterDelay = dotIndex * 75
		const enterT = interpolate(
			elapsed - enterDelay,
			[0, INTERLUDE_ENTER_MS - 150],
			[0, 1],
			Extrapolation.CLAMP,
		)
		const enterEase = 1 - Math.pow(1 - enterT, 3)

		const breath = 1 + 0.06 * Math.sin((elapsed / 1400) * Math.PI * 2)

		let exitScale = 1
		let exitOpacity = 1
		if (remaining < INTERLUDE_EXIT_MS) {
			const exitP = 1 - remaining / INTERLUDE_EXIT_MS
			if (exitP < 0.42) {
				const swellT = exitP / 0.42
				exitScale = 1 + 0.14 * Math.sin(swellT * Math.PI * 0.5)
			} else {
				const shrinkT = (exitP - 0.42) / 0.58
				const shrinkEase = shrinkT * shrinkT
				exitScale = 1.14 - 0.68 * shrinkEase
				exitOpacity = 1 - shrinkEase
			}
		}

		const baseOpacity = 0.25 + 0.75 * fill
		const baseScale = (0.78 + 0.22 * enterEase) * (0.9 + 0.1 * fill) * breath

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
		return timeMs >= gapStartMs && timeMs < gapEndMs - 50
	}, [gapStartMs, gapEndMs])

	const containerStyle = useAnimatedStyle(() => ({
		height: withTiming(isActive.value ? 32 : 0, {
			duration: 320,
			easing: Easing.out(Easing.cubic),
		}),
		opacity: withTiming(isActive.value ? 1 : 0, { duration: 220 }),
		marginVertical: withTiming(isActive.value ? 6 : 0, {
			duration: 320,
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
		? 'rgba(255, 255, 255, 0.36)'
		: 'rgba(17, 17, 17, 0.30)'
	const activeSubColor = isDark
		? 'rgba(255, 255, 255, 0.76)'
		: 'rgba(17, 17, 17, 0.68)'
	const pressedBg = isDark
		? 'rgba(255, 255, 255, 0.10)'
		: 'rgba(17, 17, 17, 0.06)'

	const hasVerbatimSpans =
		enableVerbatimLyrics &&
		item.isDynamic &&
		Boolean(item.spans) &&
		item.spans.length > 0

	const pressScale = useSharedValue(1)
	const pressHighlight = useSharedValue(0)
	const waveOffsetY = useSharedValue(0)

	// 纯 UI 线程计算当前行激活态，彻底消除 React setState 跨线程延迟
	const activeProgress = useDerivedValue(() => {
		const active = currentHighlightIndex.value === index ? 1 : 0
		return withTiming(active, {
			duration: active === 1 ? 150 : 280,
			easing: Easing.out(Easing.quad),
		})
	}, [index])

	// AMLL 轻微逐行涟漪波浪：当前行 0ms 零延迟直达，仅周边 5 行跟随弹性位移
	useAnimatedReaction(
		() => currentHighlightIndex.value,
		(nextIdx, prevIdx) => {
			if (prevIdx === null || prevIdx === nextIdx) return
			const absDist = Math.abs(index - nextIdx)
			if (absDist === 0) {
				waveOffsetY.set(withSpring(0, AMLL_FOCUS_SPRING))
				return
			}
			if (absDist <= 5) {
				const direction = nextIdx > prevIdx ? 1 : -1
				const staggerMs = Math.min(absDist * 28, 140)
				waveOffsetY.set(direction * 5)
				waveOffsetY.set(withDelay(staggerMs, withSpring(0, AMLL_WAVE_SPRING)))
			}
		},
		[index],
	)

	// Apple Music 原生景深层级：当前行 0ms 立即高亮放大，周边行自然淡化；手动滚动时全行清晰可读
	const containerAnimatedStyle = useAnimatedStyle(() => {
		const distance = Math.abs(currentHighlightIndex.value - index)
		const scrolling = isUserScrolling ? isUserScrolling.value : false
		const isActive = distance === 0

		let targetOpacity: number
		if (isActive) {
			targetOpacity = 1
		} else if (scrolling) {
			targetOpacity = distance === 1 ? 0.84 : 0.74
		} else if (distance === 1) {
			targetOpacity = 0.42
		} else if (distance === 2) {
			targetOpacity = 0.28
		} else if (distance === 3) {
			targetOpacity = 0.2
		} else {
			targetOpacity = 0.14
		}

		const targetScale = isActive
			? 1.0
			: scrolling
				? 0.96
				: distance === 1
					? 0.94
					: distance === 2
						? 0.93
						: 0.92

		return {
			opacity: withTiming(targetOpacity, {
				duration: isActive || scrolling ? 160 : 300,
				easing: Easing.out(Easing.quad),
			}),
			backgroundColor: pressHighlight.value > 0.05 ? pressedBg : 'transparent',
			transform: [
				{ translateY: waveOffsetY.value },
				{ scale: withSpring(targetScale, AMLL_FOCUS_SPRING) },
				{ scale: pressScale.value },
			],
		}
	})

	// 普通逐行歌词颜色动画（纯 UI 线程，无任何光晕与延迟）
	const mainTextAnimatedStyle = useAnimatedStyle(() => ({
		color: interpolateColor(
			activeProgress.value,
			[0, 1],
			[inactiveColor, activeColor],
		),
	}))

	// 翻译 / 罗马音颜色动画
	const subTextAnimatedStyle = useAnimatedStyle(() => ({
		color: interpolateColor(
			activeProgress.value,
			[0, 1],
			[inactiveColor, activeSubColor],
		),
	}))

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
		pressScale.set(withSpring(0.975, AMLL_PRESS_SPRING))
		pressHighlight.set(withTiming(1, { duration: 100 }))
	}

	const handlePressOut = () => {
		pressScale.set(withSpring(1, AMLL_PRESS_SPRING))
		pressHighlight.set(withTiming(0, { duration: 160 }))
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
				{hasVerbatimSpans ? (
					<View style={styles.verbatimRow}>
						{item.spans.map((span, idx) => (
							<AppleMusicWord
								// oxlint-disable-next-line eslint/react/no-array-index-key -- spans within a line can repeat text/timestamps
								key={`${index}_${idx}`}
								span={span}
								lineIndex={index}
								currentHighlightIndex={currentHighlightIndex}
								currentTime={currentTime}
								baseStyle={textStyle}
								activeColor={activeColor}
								inactiveColor={inactiveColor}
							/>
						))}
					</View>
				) : (
					<Animated.Text style={[textStyle, mainTextAnimatedStyle]}>
						{item.content}
					</Animated.Text>
				)}
				{subText ? (
					<Animated.Text
						style={[
							compact
								? styles.appleItemTranslationCompact
								: styles.appleItemTranslation,
							subTextAnimatedStyle,
						]}
					>
						{subText}
					</Animated.Text>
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
		marginVertical: 10,
		paddingVertical: 1,
	},
	appleItemButton: {
		flexDirection: 'column',
		alignItems: 'flex-start',
		gap: 5,
		borderRadius: 12,
		paddingVertical: 6,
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
	wordHighlightClip: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		overflow: 'hidden',
	},
	appleItemText: {
		textAlign: 'left',
		fontSize: 28,
		fontWeight: '700',
		letterSpacing: -0.3,
		lineHeight: 36,
	},
	appleItemTextCompact: {
		textAlign: 'left',
		fontSize: 24,
		fontWeight: '700',
		letterSpacing: -0.2,
		lineHeight: 31,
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
	interludeContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginHorizontal: 32,
		overflow: 'visible',
	},
	interludeDot: {
		width: 10,
		height: 10,
		borderRadius: 5,
	},
})
