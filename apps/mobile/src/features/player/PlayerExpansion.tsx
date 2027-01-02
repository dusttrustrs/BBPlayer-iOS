import type { OpaqueObject } from '@legendapp/state'
import { useObservable, useValue } from '@legendapp/state/react'
import type { ImageRef } from 'expo-image'
import {
	createContext,
	useCallback,
	useContext,
	useMemo,
	useRef,
	type PropsWithChildren,
} from 'react'
import { useWindowDimensions, View, type ViewProps } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import {
	cancelAnimation,
	clamp,
	useDerivedValue,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import useSmoothProgress from '@/hooks/player/useSmoothProgress'

const PlaybackClockContext = createContext<ReturnType<
	typeof useSmoothProgress
> | null>(null)

// 迷你进度条共用一次原生订阅和一个逐帧时钟。
export function PlaybackClock({ children }: PropsWithChildren) {
	const { position, duration, buffered } = useSmoothProgress()

	const clock = useMemo(
		() => ({ position, duration, buffered }),
		[position, duration, buffered],
	)

	return <PlaybackClockContext value={clock}>{children}</PlaybackClockContext>
}

export function usePlaybackClock() {
	const clock = useContext(PlaybackClockContext)

	if (!clock) throw new Error('Missing PlaybackClock')

	return clock
}

export interface BarOrigin {
	bottom: number
	padding: number
	left: number
	right: number
	barHeight: number
	barWidth: number
	floating: boolean
	color: string
	windowWidth: number
	windowHeight: number
}

export const DEFAULT_BAR_ORIGIN: BarOrigin = {
	bottom: 10,
	padding: 0,
	left: 20,
	right: 20,
	barHeight: 48,
	barWidth: 350,
	floating: true,
	color: '#1c1b1f',
	windowWidth: 390,
	windowHeight: 844,
}

export const MORPH_SPRING = {
	mass: 1,
	stiffness: 260,
	damping: 33,
	restDisplacementThreshold: 0.006,
	restSpeedThreshold: 0.06,
} as const

export interface CoverTarget {
	x: number
	y: number
	size: number
	borderRadiusRatio: number
	followsScrollX: boolean
}

export interface TitleTarget {
	x: number
	y: number
	fontSize: number
	visible: boolean
	followsScrollX: boolean
}

export type MorphPhase = 'idle' | 'opening' | 'closing'

function useExpansionState() {
	const contentRef = useRef<View>(null)
	const origin$ = useObservable<BarOrigin | null>(null)
	const morphPhase$ = useObservable<MorphPhase>('idle')
	const active$ = useObservable(false)
	const playerMounted$ = useObservable(false)
	const currentTrackCover$ = useObservable<string | null>(null)
	const coverRef$ = useObservable<OpaqueObject<ImageRef> | null>(null)
	const playerTopColor$ = useObservable<string | null>(null)

	const progress = useSharedValue(0)
	const morphSurfaceOpacity = useSharedValue(0)
	const dismissReleaseFade = useSharedValue(1)
	const isDismissDragging = useSharedValue(false)
	const transitionMode = useSharedValue<0 | 1>(0)
	const barRectSv = useSharedValue<BarOrigin>(DEFAULT_BAR_ORIGIN)

	const startMorphDismissRef = useRef<
		| ((
				startProgress: number,
				velocity: number,
				springStartedOnUI?: boolean,
		  ) => void)
		| null
	>(null)
	const morphDismissSpringDoneRef = useRef<(() => void) | null>(null)
	const prepareMorphDismissRef = useRef<(() => void) | null>(null)
	const cancelMorphDismissRef = useRef<(() => void) | null>(null)
	const preparePlayerMorphDismissRef = useRef<(() => void) | null>(null)
	const restorePlayerSlideAnimationRef = useRef<(() => void) | null>(null)
	const popPlayerForMorphRef = useRef<((onPopped?: () => void) => void) | null>(
		null,
	)

	const scrollX = useSharedValue(0)
	const hintOffset = useSharedValue(0)
	const coverRotation = useSharedValue(0)
	const cover = useSharedValue<CoverTarget>({
		x: 0,
		y: 0,
		size: 0,
		borderRadiusRatio: 0.5,
		followsScrollX: true,
	})
	const miniTitlePosition = useSharedValue({ x: 0, y: 0 })
	const title = useSharedValue<TitleTarget>({
		x: 0,
		y: 0,
		fontSize: 22,
		visible: false,
		followsScrollX: true,
	})
	// 标题沿直线稍晚起步，给封面留出空间。两个标题使用同一进度。
	const titleTravel = useDerivedValue(() => progress.value ** 2)

	const titleHandoff = useDerivedValue(() =>
		clamp((progress.value - 0.55) / 0.18, 0, 1),
	)

	return useMemo(
		() => ({
			contentRef,
			origin$,
			morphPhase$,
			active$,
			playerMounted$,
			currentTrackCover$,
			coverRef$,
			playerTopColor$,
			progress,
			morphSurfaceOpacity,
			dismissReleaseFade,
			isDismissDragging,
			transitionMode,
			barRectSv,
			startMorphDismissRef,
			morphDismissSpringDoneRef,
			prepareMorphDismissRef,
			cancelMorphDismissRef,
			preparePlayerMorphDismissRef,
			restorePlayerSlideAnimationRef,
			popPlayerForMorphRef,
			cover,
			coverRotation,
			miniTitlePosition,
			title,
			titleTravel,
			titleHandoff,
			scrollX,
			hintOffset,
		}),
		[
			origin$,
			morphPhase$,
			active$,
			playerMounted$,
			currentTrackCover$,
			coverRef$,
			playerTopColor$,
			progress,
			morphSurfaceOpacity,
			dismissReleaseFade,
			isDismissDragging,
			transitionMode,
			barRectSv,
			cover,
			coverRotation,
			miniTitlePosition,
			title,
			titleTravel,
			titleHandoff,
			scrollX,
			hintOffset,
		],
	)
}

const ExpansionContext = createContext<ReturnType<
	typeof useExpansionState
> | null>(null)

export function PlayerExpansionProvider({ children }: PropsWithChildren) {
	const state = useExpansionState()

	return <ExpansionContext value={state}>{children}</ExpansionContext>
}

export function usePlayerExpansion() {
	const expansion = useContext(ExpansionContext)

	if (!expansion) throw new Error('Missing PlayerExpansionProvider')

	return expansion
}

export function usePlayerDismissGesture({
	enabled = true,
	enableSwipeUpComments = false,
	onOpenComments,
}: {
	enabled?: boolean
	enableSwipeUpComments?: boolean
	onOpenComments?: () => void
} = {}) {
	const {
		progress,
		morphSurfaceOpacity,
		dismissReleaseFade,
		transitionMode,
		isDismissDragging,
		active$,
		startMorphDismissRef,
		morphDismissSpringDoneRef,
		prepareMorphDismissRef,
		cancelMorphDismissRef,
	} = usePlayerExpansion()
	const active = useValue(active$)
	const { height } = useWindowDimensions()
	const start = useSharedValue(1)
	const gestureMode = useSharedValue(0) // 0 = undecided, 1 = dismissDown, -1 = openCommentsUp
	const distance = Math.max(height * 0.72, 1)
	const canSwipeUp = enableSwipeUpComments && Boolean(onOpenComments)

	const triggerMorphDismiss = useCallback(
		(startProgress: number, velocity: number, springStartedOnUI = false) => {
			startMorphDismissRef.current?.(startProgress, velocity, springStartedOnUI)
		},
		[startMorphDismissRef],
	)

	const triggerMorphDismissSpringDone = useCallback(() => {
		morphDismissSpringDoneRef.current?.()
	}, [morphDismissSpringDoneRef])

	const triggerPrepareMorphDismiss = useCallback(() => {
		prepareMorphDismissRef.current?.()
	}, [prepareMorphDismissRef])

	const triggerCancelMorphDismiss = useCallback(() => {
		cancelMorphDismissRef.current?.()
	}, [cancelMorphDismissRef])

	return usePanGesture({
		enabled: enabled && active,
		activeOffsetY: canSwipeUp ? [-14, 10] : 10,
		failOffsetX: [-12, 12],
		onActivate: () => {
			'worklet'
			gestureMode.set(0)
			if (!canSwipeUp) {
				gestureMode.set(1)
				transitionMode.set(1)
				isDismissDragging.set(true)
				cancelAnimation(progress)
				cancelAnimation(dismissReleaseFade)
				cancelAnimation(morphSurfaceOpacity)
				dismissReleaseFade.set(1)
				morphSurfaceOpacity.set(0)
				progress.set(1)
				start.set(1)
				scheduleOnRN(triggerPrepareMorphDismiss)
			}
		},
		onUpdate: (event) => {
			'worklet'
			if (gestureMode.value === 0) {
				if (event.translationY > 6) {
					gestureMode.set(1)
					transitionMode.set(1)
					isDismissDragging.set(true)
					cancelAnimation(progress)
					cancelAnimation(dismissReleaseFade)
					cancelAnimation(morphSurfaceOpacity)
					dismissReleaseFade.set(1)
					morphSurfaceOpacity.set(0)
					progress.set(1)
					start.set(1)
					scheduleOnRN(triggerPrepareMorphDismiss)
				} else if (event.translationY < -8 && canSwipeUp) {
					gestureMode.set(-1)
				}
			}
			if (gestureMode.value === 1) {
				progress.set(
					clamp(start.value - Math.max(0, event.translationY) / distance, 0, 1),
				)
			}
		},
		onDeactivate: (event) => {
			'worklet'
			if (gestureMode.value === 1) {
				const velocity = event.canceled ? 0 : -event.velocityY / distance
				const shouldStayOpen =
					event.canceled || progress.value + velocity * 0.18 > 0.65
				if (shouldStayOpen) {
					dismissReleaseFade.set(withTiming(1, { duration: 100 }))
					morphSurfaceOpacity.set(withTiming(0, { duration: 100 }))
					progress.set(
						withSpring(1, { ...MORPH_SPRING, velocity }, (finished) => {
							if (finished) {
								isDismissDragging.set(false)
								transitionMode.set(0)
								scheduleOnRN(triggerCancelMorphDismiss)
							}
						}),
					)
				} else {
					const startProgress = clamp(progress.value, 0.05, 1)
					progress.set(startProgress)
					dismissReleaseFade.set(withTiming(0, { duration: 70 }))
					morphSurfaceOpacity.set(withTiming(1, { duration: 70 }))
					progress.set(
						withSpring(0, { ...MORPH_SPRING, velocity }, (finished) => {
							if (finished) {
								scheduleOnRN(triggerMorphDismissSpringDone)
							}
						}),
					)
					scheduleOnRN(triggerMorphDismiss, startProgress, velocity, true)
				}
			} else if (
				canSwipeUp &&
				onOpenComments &&
				!event.canceled &&
				(event.translationY < -30 ||
					(event.translationY < -15 && event.velocityY < -350))
			) {
				scheduleOnRN(onOpenComments)
			}
			gestureMode.set(0)
		},
	})
}

// 只包裹标题栏、封面和播放控件。进度条与歌词保留独立手势。
export function PlayerDragArea({
	children,
	style,
	enabled = true,
}: PropsWithChildren<{ style?: ViewProps['style']; enabled?: boolean }>) {
	const gesture = usePlayerDismissGesture({ enabled })

	return (
		<GestureDetector gesture={gesture}>
			<View style={style}>{children}</View>
		</GestureDetector>
	)
}
