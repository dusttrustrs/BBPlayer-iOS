import { useObservable, useValue } from '@legendapp/state/react'
import {
	createContext,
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
	Easing,
	useDerivedValue,
	useSharedValue,
	withSpring,
	withTiming,
	type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import useSmoothProgress from '@/hooks/player/useSmoothProgress'

const PlaybackClockContext = createContext<ReturnType<
	typeof useSmoothProgress
> | null>(null)

// 迷你进度条和播放器共用一次原生订阅和一个逐帧时钟。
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

export function settlePlayer(
	progress: SharedValue<number>,
	closing: SharedValue<boolean>,
	open: boolean,
	velocity = 0,
	mode: 0 | 1 = 1,
) {
	'worklet'
	closing.set(!open)
	if (mode === 0) {
		if (Math.abs(velocity) > 0.05) {
			progress.set(
				withSpring(open ? 1 : 0, {
					mass: 1,
					stiffness: 240,
					damping: 32,
					velocity,
				}),
			)
		} else {
			progress.set(
				withTiming(open ? 1 : 0, {
					duration: open ? 400 : 350,
					easing: Easing.bezier(0.32, 0.72, 0, 1),
				}),
			)
		}
		return
	}
	progress.set(
		withSpring(open ? 1 : 0, {
			mass: 1,
			stiffness: 300,
			damping: 35,
			velocity,
		}),
	)
}

function useExpansionState() {
	const contentRef = useRef<View>(null)
	const origin$ = useObservable<BarOrigin | null>(null)
	const progress = useSharedValue(0)
	const closing = useSharedValue(false)
	// 0 = 底栏飞入/飞出动画（点击底栏、点歌直达、左上角返回、左边缘右滑返回）
	// 1 = 元素缩放变形动画（手指上滑底栏展开、手指下滑收起播放器）
	const transitionMode = useSharedValue<0 | 1>(0)
	const active$ = useObservable(false)
	const sessionVersion$ = useObservable(0)
	const handleBackRef = useRef<(() => void) | null>(null)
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
			handleBackRef,
			progress,
			closing,
			transitionMode,
			cover,
			coverRotation,
			miniTitlePosition,
			title,
			titleTravel,
			titleHandoff,
			active$,
			sessionVersion$,
			scrollX,
			hintOffset,
		}),
		[
			origin$,
			progress,
			closing,
			transitionMode,
			cover,
			coverRotation,
			miniTitlePosition,
			title,
			titleTravel,
			titleHandoff,
			active$,
			sessionVersion$,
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
	const { progress, closing, transitionMode, active$ } = usePlayerExpansion()
	const active = useValue(active$)
	const { height } = useWindowDimensions()
	const start = useSharedValue(1)
	const gestureMode = useSharedValue(0) // 0 = undecided, 1 = dismissDown, -1 = openCommentsUp
	const distance = Math.max(height * 0.72, 1)
	const canSwipeUp = enableSwipeUpComments && Boolean(onOpenComments)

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
				closing.set(false)
				cancelAnimation(progress)
				start.set(progress.value)
			}
		},
		onUpdate: (event) => {
			'worklet'
			if (gestureMode.value === 0) {
				if (event.translationY > 6) {
					gestureMode.set(1)
					transitionMode.set(1)
					closing.set(false)
					cancelAnimation(progress)
					start.set(progress.value)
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
				settlePlayer(
					progress,
					closing,
					event.canceled || progress.value + velocity * 0.18 > 0.65,
					velocity,
					1,
				)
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
