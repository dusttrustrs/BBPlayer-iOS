import { memo, useCallback, useEffect, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import { Icon, Text } from 'react-native-paper'
import Animated, {
	Easing,
	cancelAnimation,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import * as Haptics from '@/utils/haptics'

const ACTION_WIDTH = 82
const TRIGGER_THRESHOLD = 60
const MAX_PULL = 84
const LEFT_EDGE_BACK_EXCLUSION = 40

interface SwipeableTrackRowProps {
	children: React.ReactNode
	enabled: boolean
	canSelect?: boolean
	canDelete?: boolean
	onSwipeSelect?: () => void
	onSwipeDelete?: () => void
	resetKey?: string | number
}

export const SwipeableTrackRow = memo(function SwipeableTrackRow({
	children,
	enabled,
	canSelect = false,
	canDelete = false,
	onSwipeSelect,
	onSwipeDelete,
	resetKey,
}: SwipeableTrackRowProps) {
	const translateX = useSharedValue(0)
	const hasTriggeredThreshold = useSharedValue(false)
	const isHandled = useSharedValue(false)

	const showLeft = enabled && canSelect && typeof onSwipeSelect === 'function'
	const showRight = enabled && canDelete && typeof onSwipeDelete === 'function'

	useEffect(() => {
		cancelAnimation(translateX)
		translateX.set(0)
		hasTriggeredThreshold.set(false)
		isHandled.set(false)
	}, [resetKey, enabled, translateX, hasTriggeredThreshold, isHandled])

	const triggerHaptic = useCallback((isSelect: boolean) => {
		void Haptics.performHaptics(
			isSelect
				? Haptics.AndroidHaptics.Confirm
				: Haptics.AndroidHaptics.Clock_Tick,
		)
	}, [])

	const handleSelect = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		onSwipeSelect?.()
	}, [onSwipeSelect])

	const handleDelete = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
		onSwipeDelete?.()
	}, [onSwipeDelete])

	const activeOffsetX = useMemo<[number, number]>(() => {
		if (showLeft && showRight) return [-12, 12]
		if (showLeft) return [-99999, 12]
		return [-12, 99999]
	}, [showLeft, showRight])

	const panConfig = useMemo(
		() => ({
			enabled: showLeft || showRight,
			hitSlop: { left: -LEFT_EDGE_BACK_EXCLUSION },
			activeOffsetX,
			failOffsetY: [-18, 18] as [number, number],
			onActivate: () => {
				'worklet'
				isHandled.set(false)
			},
			onUpdate: (event: { translationX: number }) => {
				'worklet'
				const rawX = event.translationX
				if (rawX > 0 && showLeft) {
					translateX.set(
						rawX > MAX_PULL ? MAX_PULL + (rawX - MAX_PULL) * 0.3 : rawX,
					)
					if (rawX >= TRIGGER_THRESHOLD && !hasTriggeredThreshold.value) {
						hasTriggeredThreshold.set(true)
						scheduleOnRN(triggerHaptic, true)
					} else if (rawX < TRIGGER_THRESHOLD && hasTriggeredThreshold.value) {
						hasTriggeredThreshold.set(false)
					}
				} else if (rawX < 0 && showRight) {
					translateX.set(
						rawX < -MAX_PULL ? -MAX_PULL + (rawX + MAX_PULL) * 0.3 : rawX,
					)
					if (rawX <= -TRIGGER_THRESHOLD && !hasTriggeredThreshold.value) {
						hasTriggeredThreshold.set(true)
						scheduleOnRN(triggerHaptic, false)
					} else if (rawX > -TRIGGER_THRESHOLD && hasTriggeredThreshold.value) {
						hasTriggeredThreshold.set(false)
					}
				} else {
					translateX.set(0)
				}
			},
			onDeactivate: (event: {
				translationX: number
				velocityX: number
				canceled: boolean
			}) => {
				'worklet'
				isHandled.set(true)
				hasTriggeredThreshold.set(false)
				translateX.set(
					withTiming(0, {
						duration: 180,
						easing: Easing.out(Easing.cubic),
					}),
				)
				if (!event.canceled) {
					const isRight =
						showLeft &&
						(event.translationX >= TRIGGER_THRESHOLD ||
							(event.translationX > 28 && event.velocityX > 400))
					const isLeft =
						showRight &&
						(event.translationX <= -TRIGGER_THRESHOLD ||
							(event.translationX < -28 && event.velocityX < -400))
					if (isRight) {
						scheduleOnRN(handleSelect)
					} else if (isLeft) {
						scheduleOnRN(handleDelete)
					}
				}
			},
			onFinalize: () => {
				'worklet'
				hasTriggeredThreshold.set(false)
				if (!isHandled.value && translateX.value !== 0) {
					translateX.set(
						withTiming(0, {
							duration: 180,
							easing: Easing.out(Easing.cubic),
						}),
					)
				}
			},
		}),
		[
			activeOffsetX,
			handleDelete,
			handleSelect,
			hasTriggeredThreshold,
			isHandled,
			showLeft,
			showRight,
			translateX,
			triggerHaptic,
		],
	)

	const swipePan = usePanGesture(panConfig)

	const rForegroundStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: translateX.value }],
	}))

	const rLeftStripStyle = useAnimatedStyle(() => {
		const w = Math.max(0, translateX.value)
		return {
			width: w,
			opacity: w > 0.5 ? 1 : 0,
		}
	})

	const rLeftContentStyle = useAnimatedStyle(() => {
		const progress = Math.max(0, translateX.value) / TRIGGER_THRESHOLD
		const scale = Math.min(1.08, Math.max(0.7, progress))
		return {
			transform: [{ scale }],
		}
	})

	const rRightStripStyle = useAnimatedStyle(() => {
		const w = Math.max(0, -translateX.value)
		return {
			width: w,
			opacity: w > 0.5 ? 1 : 0,
		}
	})

	const rRightContentStyle = useAnimatedStyle(() => {
		const progress = Math.max(0, -translateX.value) / TRIGGER_THRESHOLD
		const scale = Math.min(1.08, Math.max(0.7, progress))
		return {
			transform: [{ scale }],
		}
	})

	if (!showLeft && !showRight) {
		return children
	}

	return (
		<View style={styles.container}>
			{showLeft && (
				<Animated.View
					pointerEvents='none'
					style={[styles.stripBase, styles.leftStrip, rLeftStripStyle]}
				>
					<Animated.View style={[styles.actionContent, rLeftContentStyle]}>
						<Icon
							source='checkbox-marked-circle-outline'
							size={22}
							color='#ffffff'
						/>
						<Text style={styles.actionText}>多选</Text>
					</Animated.View>
				</Animated.View>
			)}
			{showRight && (
				<Animated.View
					pointerEvents='none'
					style={[styles.stripBase, styles.rightStrip, rRightStripStyle]}
				>
					<Animated.View style={[styles.actionContent, rRightContentStyle]}>
						<Icon
							source='trash-can-outline'
							size={22}
							color='#ffffff'
						/>
						<Text style={styles.actionText}>删除</Text>
					</Animated.View>
				</Animated.View>
			)}
			<GestureDetector gesture={swipePan}>
				<Animated.View
					collapsable={false}
					style={rForegroundStyle}
				>
					{children}
				</Animated.View>
			</GestureDetector>
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		position: 'relative',
		overflow: 'hidden',
	},
	stripBase: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		overflow: 'hidden',
		justifyContent: 'center',
	},
	leftStrip: {
		left: 0,
		backgroundColor: '#10b981',
		alignItems: 'flex-start',
	},
	rightStrip: {
		right: 0,
		backgroundColor: '#ef4444',
		alignItems: 'flex-end',
	},
	actionContent: {
		width: ACTION_WIDTH,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 2,
	},
	actionText: {
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '600',
	},
})
