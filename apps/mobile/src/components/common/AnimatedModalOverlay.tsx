import { useEffect, useState } from 'react'
import type { ViewStyle } from 'react-native'
import { Pressable, StyleSheet, useWindowDimensions } from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import { useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { EASING_EMPHASIZED_DECEL, SPRING_SMOOTH } from '@/constants/motion'

interface Props {
	visible: boolean
	onDismiss: () => void
	children?: React.ReactNode
	contentStyle?: ViewStyle
}

export default function AnimatedModalOverlay({
	visible,
	onDismiss,
	children,
	contentStyle,
}: Props) {
	const insets = useSafeAreaInsets()
	const { width: windowWidth, height: windowHeight } = useWindowDimensions()
	const isLandscape = windowWidth > windowHeight
	const { height } = useReanimatedKeyboardAnimation()
	const theme = useTheme()
	const [layoutReady, setLayoutReady] = useState(false)

	const backdropOpacity = useSharedValue(0)
	const cardProgress = useSharedValue(0)

	useEffect(() => {
		if (!visible) {
			setLayoutReady(false)
			backdropOpacity.set(0)
			cardProgress.set(0)
			return
		}
		backdropOpacity.set(
			withTiming(1, { duration: 180, easing: EASING_EMPHASIZED_DECEL }),
		)
	}, [visible, backdropOpacity, cardProgress])

	useEffect(() => {
		if (visible && layoutReady) {
			cardProgress.set(withSpring(1, SPRING_SMOOTH))
		}
	}, [visible, layoutReady, cardProgress])

	const wrapperAvoiding = useAnimatedStyle(() => {
		const k = Math.max(0, Math.abs(height.value) - insets.bottom)
		return { paddingBottom: k }
	})

	const backdropStyle = useAnimatedStyle(() => ({
		opacity: backdropOpacity.value,
	}))

	const cardAnimatedStyle = useAnimatedStyle(() => ({
		opacity: Math.max(0, Math.min(1, cardProgress.value)),
		transform: [
			{ translateY: (1 - cardProgress.value) * 14 },
			{ scale: 0.93 + cardProgress.value * 0.07 },
		],
	}))

	if (!visible) return null

	const horizontalMargin = Math.max(insets.left, insets.right, 26)
	const maxModalHeight = Math.max(
		220,
		windowHeight - insets.top - insets.bottom - (isLandscape ? 20 : 48),
	)
	const maxModalWidth = isLandscape
		? Math.min(windowWidth - horizontalMargin * 2, 600)
		: undefined

	return (
		<Animated.View style={[styles.wrapper, wrapperAvoiding]}>
			<Animated.View
				pointerEvents='none'
				style={[styles.backdrop, backdropStyle]}
			/>
			<Pressable
				style={StyleSheet.absoluteFill}
				onPress={onDismiss}
			/>
			<Animated.View
				style={[
					styles.content,
					{
						marginHorizontal: horizontalMargin,
						maxHeight: maxModalHeight,
						maxWidth: maxModalWidth,
						alignSelf: isLandscape ? 'center' : 'stretch',
						width: isLandscape ? maxModalWidth : undefined,
					},
					cardAnimatedStyle,
				]}
				onLayout={(e) => {
					const hasSize =
						e.nativeEvent.layout.height > 0 && e.nativeEvent.layout.width > 0
					if (hasSize && !layoutReady) {
						setLayoutReady(true)
					}
				}}
			>
				<SquircleView
					style={[
						styles.contentInner,
						{
							backgroundColor: theme.colors.surface,
							maxHeight: maxModalHeight,
						},
						contentStyle,
					]}
					cornerSmoothing={0.6}
				>
					{children}
				</SquircleView>
			</Animated.View>
		</Animated.View>
	)
}

const styles = StyleSheet.create({
	wrapper: {
		...StyleSheet.absoluteFill,
		justifyContent: 'center',
		zIndex: 1000,
	},
	backdrop: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'rgba(0,0,0,0.5)',
	},
	content: {
		maxHeight: '85%',
	},
	contentInner: {
		paddingTop: 10,
		elevation: 24,
		borderRadius: 32,
		overflow: 'hidden',
	},
})
