import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	type ReactNode,
} from 'react'
import { useWindowDimensions } from 'react-native'
import { Gesture } from 'react-native-gesture-handler'
import {
	useSharedValue,
	withSpring,
	type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

export const PLAYER_DISMISS_SPRING = {
	stiffness: 320,
	damping: 34,
	overshootClamping: true,
} as const

interface PlayerDismissContextValue {
	dismissProgress: SharedValue<number>
	screenHeightSV: SharedValue<number>
	swipeDismissEnabledSV: SharedValue<boolean>
	onSwipeDismissComplete: () => void
}

const PlayerDismissContext = createContext<PlayerDismissContextValue | null>(
	null,
)

export function PlayerDismissProvider({
	dismissProgress,
	enabled,
	onSwipeDismissComplete,
	children,
}: {
	dismissProgress: SharedValue<number>
	enabled: boolean
	onSwipeDismissComplete: () => void
	children: ReactNode
}) {
	const { height } = useWindowDimensions()
	const screenHeightSV = useSharedValue(height)
	const swipeDismissEnabledSV = useSharedValue(enabled)

	useEffect(() => {
		screenHeightSV.set(height)
	}, [height, screenHeightSV])

	useEffect(() => {
		swipeDismissEnabledSV.set(enabled)
	}, [enabled, swipeDismissEnabledSV])

	const value = useMemo<PlayerDismissContextValue>(
		() => ({
			dismissProgress,
			screenHeightSV,
			swipeDismissEnabledSV,
			onSwipeDismissComplete,
		}),
		[
			dismissProgress,
			screenHeightSV,
			swipeDismissEnabledSV,
			onSwipeDismissComplete,
		],
	)

	return (
		<PlayerDismissContext.Provider value={value}>
			{children}
		</PlayerDismissContext.Provider>
	)
}

export function usePlayerSwipeDismissGesture({
	enabled,
	enableSwipeUpComments,
	onOpenComments,
}: {
	enabled: boolean
	enableSwipeUpComments: boolean
	onOpenComments: () => void
}) {
	const ctx = useContext(PlayerDismissContext)
	const gestureModeSV = useSharedValue(0) // 0 = undecided, 1 = draggingDown, -1 = draggingUp

	return useMemo(() => {
		if (!ctx) {
			return Gesture.Pan()
				.enabled(enabled && enableSwipeUpComments)
				.activeOffsetY([-15, 15])
				.failOffsetX([-25, 25])
				.onEnd((e) => {
					'worklet'
					if (
						e.translationY < -30 ||
						(e.translationY < -15 && e.velocityY < -350)
					) {
						scheduleOnRN(onOpenComments)
					}
				})
		}

		const {
			dismissProgress,
			screenHeightSV,
			swipeDismissEnabledSV,
			onSwipeDismissComplete,
		} = ctx

		return Gesture.Pan()
			.enabled(enabled)
			.activeOffsetY(enableSwipeUpComments ? [-14, 10] : 10)
			.failOffsetX([-12, 12])
			.onStart(() => {
				'worklet'
				gestureModeSV.set(0)
			})
			.onUpdate((e) => {
				'worklet'
				if (gestureModeSV.value === 0) {
					if (e.translationY > 6 && swipeDismissEnabledSV.value) {
						gestureModeSV.set(1)
					} else if (e.translationY < -8 && enableSwipeUpComments) {
						gestureModeSV.set(-1)
					}
				}
				if (gestureModeSV.value === 1) {
					const distance = Math.max(240, screenHeightSV.value * 0.72)
					const next = Math.max(
						0,
						Math.min(1, 1 - Math.max(0, e.translationY) / distance),
					)
					dismissProgress.set(next)
				}
			})
			.onEnd((e) => {
				'worklet'
				if (gestureModeSV.value === 1) {
					const distance = Math.max(240, screenHeightSV.value * 0.72)
					const progress = dismissProgress.value
					const velocity = -e.velocityY / distance
					const stayOpen = progress + velocity * 0.18 > 0.65
					if (stayOpen) {
						dismissProgress.set(
							withSpring(1, { ...PLAYER_DISMISS_SPRING, velocity }),
						)
					} else {
						dismissProgress.set(
							withSpring(
								0,
								{ ...PLAYER_DISMISS_SPRING, velocity },
								(finished) => {
									if (finished) {
										scheduleOnRN(onSwipeDismissComplete)
									}
								},
							),
						)
					}
				} else if (
					enableSwipeUpComments &&
					(e.translationY < -30 || (e.translationY < -15 && e.velocityY < -350))
				) {
					scheduleOnRN(onOpenComments)
				}
				gestureModeSV.set(0)
			})
			.onFinalize((_e, success) => {
				'worklet'
				if (!success && gestureModeSV.value === 1) {
					dismissProgress.set(withSpring(1, PLAYER_DISMISS_SPRING))
				}
				gestureModeSV.set(0)
			})
	}, [ctx, enabled, enableSwipeUpComments, onOpenComments, gestureModeSV])
}
