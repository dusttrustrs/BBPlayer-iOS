import { useIsFocused, useRouter } from 'expo-router'
import {
	useCallback,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
	type ReactNode,
	type Ref,
} from 'react'
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import { useTheme } from 'react-native-paper'
import Animated, {
	cancelAnimation,
	clamp,
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import usePreventRemove from '@/hooks/router/usePreventRemove'
import { registerAnimatedBackHandler } from '@/hooks/stores/playerDismissRegistry'
import * as Haptics from '@/utils/haptics'

const IOS_PUSH_EASING = Easing.bezier(0.32, 0.72, 0, 1)
const IOS_SWIPE_EXIT_EASING = Easing.bezier(0.22, 0.88, 0.28, 1)
const ENTER_DURATION_MS = 360
const DISMISS_DURATION_MS = 300
const BACKDROP_MAX_OPACITY = 0.22

export interface HorizontalPushScreenHandle {
	dismiss: () => void
}

interface HorizontalPushScreenProps {
	children: ReactNode
	backgroundColor?: string
	swipeEnabled?: boolean
	ref?: Ref<HorizontalPushScreenHandle>
}

export function HorizontalPushScreen({
	children,
	backgroundColor,
	swipeEnabled = true,
	ref,
}: HorizontalPushScreenProps) {
	const { width } = useWindowDimensions()
	const insets = useSafeAreaInsets()
	const theme = useTheme()
	const router = useRouter()
	const isFocused = useIsFocused()
	const reduceMotion = useReducedMotion()

	const widthSv = useSharedValue(Math.max(width, 1))
	const translateX = useSharedValue(reduceMotion ? 0 : Math.max(width, 1))
	const isDismissing = useSharedValue(false)
	const didEnterRef = useRef(false)
	const didBackRef = useRef(false)
	const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const [isPreventingBack, setIsPreventingBack] = useState(true)

	const clearSafetyTimer = useCallback(() => {
		if (safetyTimerRef.current !== null) {
			clearTimeout(safetyTimerRef.current)
			safetyTimerRef.current = null
		}
	}, [])

	useEffect(() => {
		const nextWidth = Math.max(width, 1)
		widthSv.set(nextWidth)
		if (didEnterRef.current && !isDismissing.value) {
			translateX.set(0)
		}
	}, [width, widthSv, isDismissing, translateX])

	useEffect(() => {
		didEnterRef.current = true
		if (reduceMotion) {
			translateX.set(0)
			return
		}
		translateX.set(
			withTiming(0, {
				duration: ENTER_DURATION_MS,
				easing: IOS_PUSH_EASING,
			}),
		)
	}, [reduceMotion, translateX])

	useEffect(() => {
		return () => {
			clearSafetyTimer()
		}
	}, [clearSafetyTimer])

	const finishBack = useCallback(() => {
		if (didBackRef.current) return
		didBackRef.current = true
		clearSafetyTimer()
		if (Platform.OS === 'android') {
			setIsPreventingBack(false)
			return
		}
		if (router.canGoBack()) {
			router.back()
		}
	}, [clearSafetyTimer, router])

	const startSafetyTimer = useCallback(() => {
		clearSafetyTimer()
		safetyTimerRef.current = setTimeout(() => {
			finishBack()
		}, 450)
	}, [clearSafetyTimer, finishBack])

	const triggerHaptic = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
	}, [])

	const dismiss = useCallback(() => {
		if (didBackRef.current) return
		isDismissing.set(true)
		if (reduceMotion) {
			finishBack()
			return
		}
		cancelAnimation(translateX)
		startSafetyTimer()
		translateX.set(
			withTiming(
				Math.max(widthSv.value, 1),
				{
					duration: DISMISS_DURATION_MS,
					easing: IOS_PUSH_EASING,
				},
				(finished) => {
					if (finished) {
						scheduleOnRN(finishBack)
					}
				},
			),
		)
	}, [
		isDismissing,
		reduceMotion,
		finishBack,
		translateX,
		startSafetyTimer,
		widthSv,
	])

	useImperativeHandle(
		ref,
		() => ({
			dismiss,
		}),
		[dismiss],
	)

	useEffect(() => {
		if (!isFocused) return
		return registerAnimatedBackHandler(dismiss)
	}, [isFocused, dismiss])

	usePreventRemove(
		isFocused && isPreventingBack && Platform.OS === 'android',
		() => {
			dismiss()
		},
	)

	useEffect(() => {
		if (Platform.OS === 'android' && isFocused && !isPreventingBack) {
			if (router.canGoBack()) {
				router.back()
			}
		}
	}, [isFocused, isPreventingBack, router])

	const edgeSwipeGesture = usePanGesture({
		enabled: swipeEnabled && isFocused,
		hitSlop: { left: 0, width: Math.max(28, insets.left + 24) },
		activeOffsetX: 10,
		failOffsetY: [-14, 14],
		onActivate: () => {
			'worklet'
			if (isDismissing.value) return
			cancelAnimation(translateX)
		},
		onUpdate: (event) => {
			'worklet'
			if (isDismissing.value) return
			const maxW = Math.max(widthSv.value, 1)
			translateX.set(clamp(event.translationX, 0, maxW))
		},
		onDeactivate: (event) => {
			'worklet'
			if (isDismissing.value) return
			const w = Math.max(widthSv.value, 1)
			const shouldDismiss =
				!event.canceled && (translateX.value > w * 0.3 || event.velocityX > 480)
			if (shouldDismiss) {
				isDismissing.set(true)
				scheduleOnRN(triggerHaptic)
				scheduleOnRN(startSafetyTimer)
				const remaining = Math.max(0, w - translateX.value)
				const baseDuration = Math.round((remaining / w) * 280)
				const speedFactor =
					event.velocityX > 600
						? clamp(1 - (event.velocityX - 600) / 3600, 0.55, 1)
						: 1
				const duration = clamp(Math.round(baseDuration * speedFactor), 140, 280)
				translateX.set(
					withTiming(
						w,
						{
							duration,
							easing: IOS_SWIPE_EXIT_EASING,
						},
						(finished) => {
							if (finished) {
								scheduleOnRN(finishBack)
							}
						},
					),
				)
			} else {
				translateX.set(
					withSpring(0, {
						mass: 1,
						stiffness: 300,
						damping: 34,
						velocity: event.velocityX,
					}),
				)
			}
		},
	})

	const backdropStyle = useAnimatedStyle(() => {
		const w = Math.max(widthSv.value, 1)
		return {
			opacity: interpolate(
				translateX.value,
				[0, w],
				[BACKDROP_MAX_OPACITY, 0],
				Extrapolation.CLAMP,
			),
		}
	})

	const sheetStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: translateX.value }],
	}))

	return (
		<View style={styles.root}>
			<Animated.View
				pointerEvents='none'
				style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}
			/>
			<GestureDetector gesture={edgeSwipeGesture}>
				<Animated.View
					collapsable={false}
					style={[
						styles.sheet,
						{ backgroundColor: backgroundColor ?? theme.colors.background },
						sheetStyle,
					]}
				>
					{children}
				</Animated.View>
			</GestureDetector>
		</View>
	)
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: 'transparent',
	},
	backdrop: {
		backgroundColor: '#000',
	},
	sheet: {
		flex: 1,
		shadowColor: '#000',
		shadowOffset: {
			width: -3,
			height: 0,
		},
		shadowOpacity: 0.18,
		shadowRadius: 10,
		elevation: 8,
	},
})
