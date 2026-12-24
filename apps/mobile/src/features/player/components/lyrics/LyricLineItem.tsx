import { type LyricLine } from '@bbplayer/splash'
import { memo, useRef, useState } from 'react'
import {
	Pressable,
	StyleSheet,
	View,
	type GestureResponderEvent,
} from 'react-native'
import { useTheme } from 'react-native-paper'
import Animated, {
	createAnimatedComponent,
	interpolateColor,
	type SharedValue,
	useAnimatedReaction,
	useAnimatedStyle,
	useDerivedValue,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { KaraokeWord } from './KaraokeWord'

const AnimatedPressable = createAnimatedComponent(Pressable)

function useLyricColor(
	isHighlighted: SharedValue<boolean>,
	immediate: boolean,
	activeColor: string,
	inactiveColor: string,
	enabled = true,
) {
	const progress = useDerivedValue(() => {
		const target = isHighlighted.value && enabled ? 1 : 0
		return immediate ? target : withTiming(target, { duration: 300 })
	})

	return useDerivedValue(() => {
		// Keep invalid animation progress away from native color props.
		if (!Number.isFinite(progress.value)) {
			return isHighlighted.value && enabled ? activeColor : inactiveColor
		}
		return interpolateColor(
			Math.max(0, Math.min(1, progress.value)),
			[0, 1],
			[inactiveColor, activeColor],
		)
	})
}

export interface LyricLineItemProps {
	item: LyricLine & { isPaddingItem?: boolean }
	currentHighlightIndex: SharedValue<number>
	jumpToThisLyric: (index: number) => void
	index: number
	onPressBackground?: (() => void) | undefined
	currentTime: SharedValue<number>
	enableVerbatimLyrics: boolean
	preferredLyricType?: 'translation' | 'romaji'
	fontFamily?: string | null
	immersiveMode?: boolean
	textAlign?: 'left' | 'center' | 'right'
	lineSpacing?: 'compact' | 'normal' | 'relaxed'
}

export const ModernLyricLineItem = memo(function ModernLyricLineItem({
	item,
	currentHighlightIndex,
	jumpToThisLyric,
	index,
	onPressBackground,
	currentTime,
	enableVerbatimLyrics,
	preferredLyricType = 'translation',
	fontFamily,
	immersiveMode = false,
	textAlign = 'left',
	lineSpacing = 'normal',
}: LyricLineItemProps) {
	const theme = useTheme()
	const lyricsFontStyle = fontFamily ? { fontFamily } : undefined
	const alignItems =
		textAlign === 'center'
			? 'center'
			: textAlign === 'right'
				? 'flex-end'
				: 'flex-start'
	const justifyContent = alignItems
	const verticalPad =
		lineSpacing === 'compact' ? 5 : lineSpacing === 'relaxed' ? 12 : 8
	const subGap =
		lineSpacing === 'compact' ? 2 : lineSpacing === 'relaxed' ? 10 : 6
	const highlightShiftX =
		textAlign === 'center' ? 0 : textAlign === 'right' ? -12 : 12

	const isHighlighted = useDerivedValue(() => {
		return currentHighlightIndex.value === index
	})

	const [isVerbatim, setIsVerbatim] = useState(false)
	const [isHighlightedRState, setIsHighlightedRState] = useState(false)

	useAnimatedReaction(
		() => currentHighlightIndex.value,
		(currentVal) => {
			scheduleOnRN(
				setIsVerbatim,
				enableVerbatimLyrics &&
					item.isDynamic &&
					item.spans &&
					item.spans.length > 0 &&
					currentVal === index,
			)
			scheduleOnRN(setIsHighlightedRState, currentVal === index)
		},
	)

	const containerAnimatedStyle = useAnimatedStyle(() => {
		if (isHighlighted.value) {
			return {
				opacity: withTiming(1, { duration: 300 }),
				transform: [
					{ scale: withTiming(1.05, { duration: 300 }) },
					{ translateX: withTiming(highlightShiftX, { duration: 300 }) },
				],
			}
		}

		return {
			opacity: withTiming(0.7, { duration: 300 }),
			transform: [
				{ scale: withTiming(1, { duration: 300 }) },
				{ translateX: withTiming(0, { duration: 300 }) },
			],
		}
	})

	const lyricColor = useLyricColor(
		isHighlighted,
		isVerbatim,
		theme.colors.primary,
		theme.colors.onSurfaceDisabled,
		isHighlightedRState,
	)
	const textAnimatedStyle = useAnimatedStyle(() => ({
		color: lyricColor.value,
	}))

	const renderContent = () => {
		if (isVerbatim) {
			return (
				<View
					style={{
						flexDirection: 'row',
						flexWrap: 'wrap',
						justifyContent,
					}}
				>
					{item.spans.map((span, idx) => (
						<KaraokeWord
							// oxlint-disable-next-line react/no-array-index-key
							key={`${index}_${idx}`}
							span={span}
							currentTime={currentTime}
							baseStyle={[styles.modernItemText, { textAlign }]}
							activeColor={theme.colors.primary}
							inactiveColor={theme.colors.onSurfaceDisabled}
							fontFamily={fontFamily}
						/>
					))}
				</View>
			)
		}

		return (
			<Animated.Text
				style={[
					styles.modernItemText,
					{ textAlign },
					lyricsFontStyle,
					textAnimatedStyle,
				]}
			>
				{item.content}
			</Animated.Text>
		)
	}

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
			// 水平位移超过 8px 或垂直位移超过 12px 说明是在右滑返回或滚动，忽略点击跳转
			if (dx > 8 || dy > 12) {
				return
			}
		}
		jumpToThisLyric(index)
	}

	return (
		<View style={[styles.modernItemWrapper, { paddingVertical: verticalPad }]}>
			<Pressable
				style={StyleSheet.absoluteFill}
				onTouchStart={immersiveMode ? handleTouchStart : undefined}
				onPress={immersiveMode ? handlePress : onPressBackground}
			/>
			<AnimatedPressable
				style={[
					styles.modernItemButton,
					{
						alignItems,
						alignSelf: alignItems,
						gap: subGap,
					},
					containerAnimatedStyle,
				]}
				onTouchStart={handleTouchStart}
				onPress={handlePress}
			>
				{renderContent()}
				{subText && (
					<Animated.Text
						style={[
							styles.modernItemTranslation,
							{ textAlign },
							lyricsFontStyle,
							textAnimatedStyle,
						]}
					>
						{subText}
					</Animated.Text>
				)}
			</AnimatedPressable>
		</View>
	)
})

const styles = StyleSheet.create({
	modernItemWrapper: {
		flexDirection: 'column',
		alignItems: 'stretch',
	},
	modernItemButton: {
		flexDirection: 'column',
		alignItems: 'flex-start',
		gap: 6,
		borderRadius: 8,
		paddingVertical: 2,
		marginHorizontal: 30,
		paddingLeft: 8,
		paddingRight: 8,
		alignSelf: 'flex-start',
	},
	modernItemText: {
		textAlign: 'left',
		fontSize: 24,
		fontWeight: '700',
		letterSpacing: 0,
		lineHeight: 32,
	},
	modernItemTranslation: {
		textAlign: 'left',
		fontSize: 18,
		fontWeight: '400',
		letterSpacing: 0,
		lineHeight: 26,
	},
})
