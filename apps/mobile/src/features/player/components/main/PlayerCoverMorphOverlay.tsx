import type { ImageRef } from 'expo-image'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { StyleSheet, useColorScheme } from 'react-native'
import { Text } from 'react-native-paper'
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from 'react-native-reanimated'

import { getGradientColors } from '@/utils/color'

export interface CoverRect {
	x: number
	y: number
	width: number
	height: number
	borderRadius: number
}

export function PlayerCoverMorphOverlay({
	fromRect,
	toRect,
	progress,
	coverUri,
	coverRef,
	fallbackTitle,
}: {
	fromRect: CoverRect
	toRect: CoverRect
	progress: SharedValue<number>
	coverUri: string | null | undefined
	coverRef: ImageRef | null
	fallbackTitle: string
}) {
	const isDark = useColorScheme() === 'dark'
	const { color1, color2 } = getGradientColors(fallbackTitle, isDark)
	const firstChar =
		fallbackTitle.length > 0 ? fallbackTitle.charAt(0).toUpperCase() : undefined

	const baseSize = Math.max(fromRect.width, toRect.width, 1)
	const fromCx = fromRect.x + fromRect.width / 2
	const fromCy = fromRect.y + fromRect.height / 2
	const toCx = toRect.x + toRect.width / 2
	const toCy = toRect.y + toRect.height / 2
	const fromRadiusRatio = fromRect.borderRadius / Math.max(1, fromRect.width)
	const toRadiusRatio = toRect.borderRadius / Math.max(1, toRect.width)

	const outerAnimatedStyle = useAnimatedStyle(() => {
		const t = progress.value
		const cx = fromCx + (toCx - fromCx) * t
		const cy = fromCy + (toCy - fromCy) * t
		const liftPhase = Math.min(1, t / 0.35)
		const liftScale = 1 + 0.04 * Math.sin(Math.PI * liftPhase)
		const currentSize =
			(fromRect.width + (toRect.width - fromRect.width) * t) * liftScale
		const scale = currentSize / baseSize
		const radius =
			(fromRadiusRatio + (toRadiusRatio - fromRadiusRatio) * t) * baseSize
		const flightArc = Math.sin(Math.PI * t)

		return {
			borderRadius: radius,
			shadowOpacity: 0.28 * flightArc,
			shadowRadius: 16 * flightArc,
			shadowOffset: { width: 0, height: 8 * flightArc },
			transform: [
				{ translateX: cx - baseSize / 2 },
				{ translateY: cy - baseSize / 2 },
				{ scale },
			],
		}
	})

	const innerAnimatedStyle = useAnimatedStyle(() => {
		const t = progress.value
		const radius =
			(fromRadiusRatio + (toRadiusRatio - fromRadiusRatio) * t) * baseSize
		return {
			borderRadius: radius,
		}
	})

	return (
		<Animated.View
			pointerEvents='none'
			style={[
				styles.outer,
				{
					width: baseSize,
					height: baseSize,
					shadowColor: '#000',
				},
				outerAnimatedStyle,
			]}
		>
			<Animated.View
				style={[
					styles.inner,
					{
						width: baseSize,
						height: baseSize,
					},
					innerAnimatedStyle,
				]}
			>
				{!coverUri && !coverRef ? (
					<LinearGradient
						colors={[color1, color2]}
						style={styles.fallback}
						start={{ x: 0, y: 0 }}
						end={{ x: 1, y: 1 }}
					>
						<Text
							style={[styles.placeholderText, { fontSize: baseSize * 0.45 }]}
						>
							{firstChar}
						</Text>
					</LinearGradient>
				) : (
					<Image
						source={coverUri ? { uri: coverUri } : coverRef}
						style={styles.image}
						contentFit='cover'
						cachePolicy='memory-disk'
						transition={0}
					/>
				)}
			</Animated.View>
		</Animated.View>
	)
}

const styles = StyleSheet.create({
	outer: {
		position: 'absolute',
		left: 0,
		top: 0,
		zIndex: 40,
		elevation: 10,
	},
	inner: {
		overflow: 'hidden',
	},
	image: {
		width: '100%',
		height: '100%',
	},
	fallback: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	placeholderText: {
		fontWeight: 'bold',
		color: 'rgba(255, 255, 255, 0.7)',
	},
})
