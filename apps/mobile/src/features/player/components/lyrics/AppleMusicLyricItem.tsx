import type { LyricLine, LyricSpan } from '@bbplayer/splash'
import { memo, useRef, useState } from 'react'
import {
	Pressable,
	StyleSheet,
	Text,
	View,
	type GestureResponderEvent,
	type StyleProp,
	type TextStyle,
} from 'react-native'
import { useTheme } from 'react-native-paper'
import Animated, {
	createAnimatedComponent,
	Extrapolation,
	interpolate,
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useDerivedValue,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import type { LyricLineItemProps } from './LyricLineItem'

const AnimatedPressable = createAnimatedComponent(Pressable)
const AnimatedText = createAnimatedComponent(Text)

const APPLE_SPRING_CONFIG = {
	damping: 20,
	stiffness: 180,
	mass: 0.85,
}

interface AppleMusicWordProps {
	span: LyricSpan
	currentTime: SharedValue<number>
	baseStyle: StyleProp<TextStyle>
	activeColor: string
	inactiveColor: string
	isDark: boolean
}

const AppleMusicWord = memo(function AppleMusicWord({
	span,
	currentTime,
	baseStyle,
	activeColor,
	inactiveColor,
	isDark,
}: AppleMusicWordProps) {
	const layoutWidth = useSharedValue(0)

	const localProgress = useDerivedValue(() => {
		const timeMs = currentTime.value * 1000
		if (timeMs < span.startTime) return 0
		if (timeMs >= span.endTime || span.endTime <= span.startTime) return 1
		return interpolate(
			timeMs,
			[span.startTime, span.endTime],
			[0, 1],
			Extrapolation.CLAMP,
		)
	}, [span])

	const liftStyle = useAnimatedStyle(() => {
		const p = localProgress.value
		const lift = p > 0 && p < 1 ? -1.8 * Math.sin(p * Math.PI) : 0
		return {
			transform: [{ translateY: lift }],
		}
	})

	const maskStyle = useAnimatedStyle(() => ({
		width: layoutWidth.value * localProgress.value,
		opacity: currentTime.value >= 0 ? 1 : 0,
	}))

	const activeTextStyle = useAnimatedStyle(() => ({
		width: layoutWidth.value,
		color: activeColor,
	}))

	return (
		<Animated.View
			style={[styles.wordContainer, liftStyle]}
			onLayout={(e) => {
				layoutWidth.set(e.nativeEvent.layout.width)
			}}
		>
			<Text
				style={[baseStyle, { color: inactiveColor }]}
				numberOfLines={1}
			>
				{span.text}
			</Text>
			<Animated.View style={[styles.wordMask, maskStyle]}>
				<AnimatedText
					style={[baseStyle, isDark && styles.activeGlowText, activeTextStyle]}
					numberOfLines={1}
				>
					{span.text}
				</AnimatedText>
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

const DOT_INDICES = [0, 1, 2] as const

const InterludeDot = memo(function InterludeDot({
	dotIndex,
	progress,
	dotColor,
}: {
	dotIndex: number
	progress: SharedValue<number>
	dotColor: string
}) {
	const dotStyle = useAnimatedStyle(() => {
		const p = progress.value
		const start = dotIndex / 3
		const end = (dotIndex + 1) / 3
		const fill = interpolate(p, [start, end], [0, 1], Extrapolation.CLAMP)
		const pulse =
			p > 0 && p < 1 ? 0.08 * Math.sin((p * 6 - dotIndex * 0.6) * Math.PI) : 0
		return {
			opacity: 0.28 + 0.72 * fill,
			transform: [{ scale: 0.82 + 0.26 * fill + pulse }],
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
	const durationMs = Math.max(1, gapEndMs - gapStartMs)

	const isActive = useDerivedValue(() => {
		const timeMs = currentTime.value * 1000
		return timeMs >= gapStartMs && timeMs < gapEndMs - 250
	}, [gapStartMs, gapEndMs])

	const progress = useDerivedValue(() => {
		const timeMs = currentTime.value * 1000
		if (timeMs <= gapStartMs) return 0
		if (timeMs >= gapEndMs) return 1
		return (timeMs - gapStartMs) / durationMs
	}, [gapStartMs, gapEndMs, durationMs])

	const containerStyle = useAnimatedStyle(() => ({
		height: withTiming(isActive.value ? 34 : 0, { duration: 320 }),
		opacity: withTiming(isActive.value ? 1 : 0, { duration: 260 }),
		marginVertical: withTiming(isActive.value ? 6 : 0, { duration: 320 }),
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
					progress={progress}
					dotColor={dotColor}
				/>
			))}
		</Animated.View>
	)
})

export interface AppleMusicLyricLineItemProps extends LyricLineItemProps {
	compact?: boolean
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
}: AppleMusicLyricLineItemProps) {
	const theme = useTheme()
	const isDark = theme.dark

	const activeColor = isDark ? '#FFFFFF' : '#111111'
	const inactiveColor = isDark
		? 'rgba(255, 255, 255, 0.42)'
		: 'rgba(17, 17, 17, 0.34)'
	const activeSubColor = isDark
		? 'rgba(255, 255, 255, 0.82)'
		: 'rgba(17, 17, 17, 0.72)'

	const [isVerbatimActive, setIsVerbatimActive] = useState(false)
	const [isActiveLine, setIsActiveLine] = useState(false)

	useAnimatedReaction(
		() => currentHighlightIndex.value === index,
		(active) => {
			scheduleOnRN(setIsActiveLine, active)
			scheduleOnRN(
				setIsVerbatimActive,
				active &&
					enableVerbatimLyrics &&
					item.isDynamic &&
					Boolean(item.spans) &&
					item.spans.length > 0,
			)
		},
		[enableVerbatimLyrics, index, item.isDynamic, item.spans],
	)

	const containerAnimatedStyle = useAnimatedStyle(() => {
		const distance = Math.abs(currentHighlightIndex.value - index)
		const targetOpacity =
			distance === 0 ? 1 : distance === 1 ? 0.56 : distance === 2 ? 0.36 : 0.22
		const targetScale =
			distance === 0
				? 1.04
				: distance === 1
					? 0.98
					: distance === 2
						? 0.96
						: 0.94
		const targetTranslateX = distance === 0 ? 4 : 0

		return {
			opacity: withTiming(targetOpacity, { duration: 280 }),
			transform: [
				{ scale: withSpring(targetScale, APPLE_SPRING_CONFIG) },
				{ translateX: withSpring(targetTranslateX, APPLE_SPRING_CONFIG) },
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
				onPress={handlePress}
			>
				{isVerbatimActive ? (
					<View style={styles.verbatimRow}>
						{item.spans.map((span, idx) => (
							<AppleMusicWord
								// oxlint-disable-next-line react/no-array-index-key
								key={`${index}_${idx}`}
								span={span}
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
		return { startMs: prevEnd + 400, endMs: nextLine.startTime }
	}
	return null
}

const styles = StyleSheet.create({
	appleItemWrapper: {
		flexDirection: 'column',
		alignItems: 'stretch',
		marginVertical: 7,
		paddingVertical: 2,
	},
	appleItemButton: {
		flexDirection: 'column',
		alignItems: 'flex-start',
		gap: 5,
		borderRadius: 12,
		paddingVertical: 4,
		marginHorizontal: 28,
		paddingHorizontal: 6,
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
	wordMask: {
		...StyleSheet.absoluteFill,
		overflow: 'hidden',
	},
	appleItemText: {
		textAlign: 'left',
		fontSize: 27,
		fontWeight: '800',
		letterSpacing: -0.3,
		lineHeight: 35,
	},
	appleItemTextCompact: {
		textAlign: 'left',
		fontSize: 23,
		fontWeight: '800',
		letterSpacing: -0.2,
		lineHeight: 30,
	},
	appleItemTranslation: {
		textAlign: 'left',
		fontSize: 17,
		fontWeight: '500',
		letterSpacing: 0,
		lineHeight: 24,
		marginTop: 2,
	},
	appleItemTranslationCompact: {
		textAlign: 'left',
		fontSize: 15,
		fontWeight: '500',
		letterSpacing: 0,
		lineHeight: 21,
		marginTop: 2,
	},
	activeGlowText: {
		textShadowColor: 'rgba(255, 255, 255, 0.35)',
		textShadowOffset: { width: 0, height: 0 },
		textShadowRadius: 10,
	},
	interludeContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginHorizontal: 34,
		overflow: 'hidden',
	},
	interludeDot: {
		width: 10,
		height: 10,
		borderRadius: 5,
	},
})
