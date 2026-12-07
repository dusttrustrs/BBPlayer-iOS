import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native'
import Animated, {
	Easing,
	type SharedValue,
	cancelAnimation,
	interpolate,
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import * as Haptics from '@/utils/haptics'

export interface ReorderableListContextValue {
	dragFromIndex: SharedValue<number>
	dragToIndex: SharedValue<number>
	rowHeight: number
}

const ReorderableListContext =
	createContext<ReorderableListContextValue | null>(null)

export function ReorderableListProvider({
	value,
	children,
}: {
	value: ReorderableListContextValue
	children: ReactNode
}) {
	return (
		<ReorderableListContext.Provider value={value}>
			{children}
		</ReorderableListContext.Provider>
	)
}

export function ReorderableOverlayNeutralProvider({
	children,
}: {
	children: ReactNode
}) {
	return (
		<ReorderableListContext.Provider value={null}>
			{children}
		</ReorderableListContext.Provider>
	)
}

function ReorderableRowInner({
	index,
	children,
	style,
	context,
}: {
	index: number
	children: ReactNode
	style?: StyleProp<ViewStyle>
	context: ReorderableListContextValue
}) {
	const { dragFromIndex, dragToIndex, rowHeight } = context
	const shiftY = useSharedValue(0)

	useAnimatedReaction(
		() => {
			'worklet'
			const from = dragFromIndex.value
			const to = dragToIndex.value
			if (from < 0 || to < 0 || index < 0) {
				return { active: false, target: 0 }
			}
			if (index === from) {
				return { active: true, target: 0 }
			}
			if (from < to && index > from && index <= to) {
				return { active: true, target: -rowHeight }
			}
			if (from > to && index >= to && index < from) {
				return { active: true, target: rowHeight }
			}
			return { active: true, target: 0 }
		},
		(curr, prev) => {
			'worklet'
			if (!curr.active) {
				cancelAnimation(shiftY)
				shiftY.set(0)
				return
			}
			if (!prev || !prev.active) {
				// 拖拽启动或 LegendList 复用行到新下标时立即对齐，避免旧位残留过渡
				cancelAnimation(shiftY)
				shiftY.set(curr.target)
				return
			}
			if (curr.target !== prev.target) {
				shiftY.set(
					withTiming(curr.target, {
						duration: 200,
						easing: Easing.out(Easing.cubic),
					}),
				)
			}
		},
		[index, rowHeight, dragFromIndex, dragToIndex],
	)

	const animatedStyle = useAnimatedStyle(() => {
		const isDraggedSource = dragFromIndex.value === index && index >= 0
		return {
			opacity: isDraggedSource ? 0 : 1,
			transform: [{ translateY: shiftY.value }],
		}
	}, [index, dragFromIndex, shiftY])

	return (
		<Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
	)
}

export function ReorderableRow({
	index,
	children,
	style,
}: {
	index: number
	children: ReactNode
	style?: StyleProp<ViewStyle>
}) {
	const context = useContext(ReorderableListContext)
	if (!context || index < 0) {
		if (style) {
			return <View style={style}>{children}</View>
		}
		return <>{children}</>
	}

	return (
		<ReorderableRowInner
			index={index}
			style={style}
			context={context}
		>
			{children}
		</ReorderableRowInner>
	)
}

export function ReorderableFloatingCard({
	ghostY,
	liftProgress,
	height,
	liftScale = 1.035,
	backgroundColor,
	borderColor,
	style,
	children,
}: {
	ghostY: SharedValue<number>
	liftProgress: SharedValue<number>
	height: number
	liftScale?: number
	backgroundColor: string
	borderColor: string
	style?: StyleProp<ViewStyle>
	children: ReactNode
}) {
	const cardStyle = useAnimatedStyle(() => {
		const p = liftProgress.value
		return {
			transform: [
				{ translateY: ghostY.value },
				{ scale: interpolate(p, [0, 1], [1, liftScale]) },
			],
			borderRadius: interpolate(p, [0, 1], [0, 12]),
			shadowOpacity: interpolate(p, [0, 1], [0, 0.24]),
			shadowRadius: interpolate(p, [0, 1], [0, 12]),
			elevation: interpolate(p, [0, 1], [0, 8]),
		}
	}, [ghostY, liftProgress, liftScale])

	const borderOverlayStyle = useAnimatedStyle(
		() => ({
			opacity: liftProgress.value,
		}),
		[liftProgress],
	)

	return (
		<Animated.View
			pointerEvents='none'
			style={[
				styles.floatingCard,
				{ height, backgroundColor },
				style,
				cardStyle,
			]}
		>
			<ReorderableOverlayNeutralProvider>
				<View style={styles.floatingClip}>{children}</View>
			</ReorderableOverlayNeutralProvider>
			<Animated.View
				pointerEvents='none'
				style={[
					StyleSheet.absoluteFill,
					styles.floatingBorder,
					{ borderColor },
					borderOverlayStyle,
				]}
			/>
		</Animated.View>
	)
}

export interface UseBiliMusicReorderOptions {
	rowHeight: number
	itemCount: number
	minIndex?: number
	edgeZone?: number
	scrollStep?: number
	getHeaderOffset?: () => number
	scrollToOffset: (offset: number) => void
	onCommitReorder: (from: number, to: number) => void
	onDragStateChange?: (isDragging: boolean) => void
}

export function useBiliMusicReorder({
	rowHeight,
	itemCount,
	minIndex = 0,
	edgeZone = 64,
	scrollStep = 9,
	getHeaderOffset,
	scrollToOffset,
	onCommitReorder,
	onDragStateChange,
}: UseBiliMusicReorderOptions) {
	const [activeDrag, setActiveDrag] = useState<{
		from: number
		to: number
	} | null>(null)

	const dragFromIndex = useSharedValue(-1)
	const dragToIndex = useSharedValue(-1)
	const ghostY = useSharedValue(0)
	const liftProgress = useSharedValue(0)

	const optionsRef = useRef({
		rowHeight,
		itemCount,
		minIndex,
		edgeZone,
		scrollStep,
		getHeaderOffset,
		scrollToOffset,
		onCommitReorder,
		onDragStateChange,
	})
	useEffect(() => {
		optionsRef.current = {
			rowHeight,
			itemCount,
			minIndex,
			edgeZone,
			scrollStep,
			getHeaderOffset,
			scrollToOffset,
			onCommitReorder,
			onDragStateChange,
		}
	}, [
		rowHeight,
		itemCount,
		minIndex,
		edgeZone,
		scrollStep,
		getHeaderOffset,
		scrollToOffset,
		onCommitReorder,
		onDragStateChange,
	])

	const mountedRef = useRef(true)
	const dragRef = useRef<{ from: number; to: number } | null>(null)
	const isSettlingRef = useRef(false)
	const settleTokenRef = useRef(0)

	const scrollOffsetRef = useRef(0)
	const listHeightRef = useRef(0)
	const contentHeightRef = useRef(0)
	const dragOriginYRef = useRef(0)
	const dragStartPointerRef = useRef(0)
	const lastPointerRef = useRef(0)
	const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
	const scrollDirectionRef = useRef<-1 | 0 | 1>(0)

	const stopAutoScroll = useCallback(() => {
		if (autoScrollTimerRef.current !== null) {
			clearInterval(autoScrollTimerRef.current)
			autoScrollTimerRef.current = null
		}
		scrollDirectionRef.current = 0
	}, [])

	useEffect(() => {
		mountedRef.current = true
		return () => {
			mountedRef.current = false
			stopAutoScroll()
		}
	}, [stopAutoScroll])

	useLayoutEffect(() => {
		if (activeDrag === null && !isSettlingRef.current) {
			dragFromIndex.set(-1)
			dragToIndex.set(-1)
			liftProgress.set(0)
		}
	}, [activeDrag, dragFromIndex, dragToIndex, liftProgress])

	const recomputeTarget = useCallback(
		(pointerY: number) => {
			const active = dragRef.current
			if (!active || isSettlingRef.current) return

			const opts = optionsRef.current
			const headerOffset = opts.getHeaderOffset?.() ?? 0
			const rawGhostTop =
				dragOriginYRef.current + (pointerY - dragStartPointerRef.current)

			const minItemY =
				headerOffset +
				opts.minIndex * opts.rowHeight -
				scrollOffsetRef.current -
				opts.rowHeight * 0.2
			const clampMin = Math.max(-opts.rowHeight * 0.25, minItemY)
			const maxItemY =
				headerOffset +
				Math.max(opts.minIndex, opts.itemCount - 1) * opts.rowHeight -
				scrollOffsetRef.current +
				opts.rowHeight * 0.25
			const maxViewportY =
				listHeightRef.current > 0
					? listHeightRef.current - opts.rowHeight * 0.75
					: maxItemY
			const clampMax = Math.max(clampMin, Math.min(maxViewportY, maxItemY))
			const clampedGhostTop = Math.max(
				clampMin,
				Math.min(clampMax, rawGhostTop),
			)

			ghostY.set(clampedGhostTop)

			const ghostCenterInRows =
				clampedGhostTop +
				opts.rowHeight / 2 +
				scrollOffsetRef.current -
				headerOffset
			const rawTo = Math.floor(ghostCenterInRows / opts.rowHeight)
			const to = Math.max(opts.minIndex, Math.min(opts.itemCount - 1, rawTo))

			if (to !== active.to) {
				dragRef.current = { from: active.from, to }
				dragToIndex.set(to)
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			}
		},
		[dragToIndex, ghostY],
	)

	const startDrag = useCallback(
		(index: number, pointerY: number) => {
			const opts = optionsRef.current
			if (isSettlingRef.current || dragRef.current) return
			if (
				index < opts.minIndex ||
				index >= opts.itemCount ||
				opts.itemCount - opts.minIndex < 2
			) {
				return
			}

			const headerOffset = opts.getHeaderOffset?.() ?? 0
			const originY =
				headerOffset + index * opts.rowHeight - scrollOffsetRef.current

			dragOriginYRef.current = originY
			dragStartPointerRef.current = pointerY
			lastPointerRef.current = pointerY
			dragRef.current = { from: index, to: index }

			cancelAnimation(ghostY)
			cancelAnimation(liftProgress)
			ghostY.set(originY)
			dragFromIndex.set(index)
			dragToIndex.set(index)
			liftProgress.set(0)
			liftProgress.set(
				withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }),
			)

			setActiveDrag({ from: index, to: index })
			opts.onDragStateChange?.(true)
			void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
		},
		[dragFromIndex, dragToIndex, ghostY, liftProgress],
	)

	const updateDrag = useCallback(
		(pointerY: number) => {
			const active = dragRef.current
			if (!active || isSettlingRef.current) return

			lastPointerRef.current = pointerY
			recomputeTarget(pointerY)

			const opts = optionsRef.current
			const ghostCenter =
				dragOriginYRef.current +
				(pointerY - dragStartPointerRef.current) +
				opts.rowHeight / 2

			const direction: -1 | 0 | 1 =
				ghostCenter < opts.edgeZone
					? -1
					: listHeightRef.current > 0 &&
						  ghostCenter > listHeightRef.current - opts.edgeZone
						? 1
						: 0

			if (direction === scrollDirectionRef.current) return
			stopAutoScroll()

			if (direction !== 0) {
				scrollDirectionRef.current = direction
				autoScrollTimerRef.current = setInterval(() => {
					const latestOpts = optionsRef.current
					const maxOffset = Math.max(
						0,
						contentHeightRef.current - listHeightRef.current,
					)
					const next = Math.max(
						0,
						Math.min(
							maxOffset,
							scrollOffsetRef.current + direction * latestOpts.scrollStep,
						),
					)
					if (next === scrollOffsetRef.current) return
					latestOpts.scrollToOffset(next)
					scrollOffsetRef.current = next
					recomputeTarget(lastPointerRef.current)
				}, 16)
			}
		},
		[recomputeTarget, stopAutoScroll],
	)

	const finishSettle = useCallback(
		(from: number, to: number, expectedToken: number) => {
			if (!mountedRef.current || settleTokenRef.current !== expectedToken) {
				return
			}
			dragRef.current = null
			isSettlingRef.current = false
			const opts = optionsRef.current
			if (from !== to) {
				opts.onCommitReorder(from, to)
				void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
			}
			setActiveDrag(null)
			opts.onDragStateChange?.(false)
		},
		[],
	)

	const endDrag = useCallback(() => {
		stopAutoScroll()
		const active = dragRef.current
		if (!active || isSettlingRef.current) return

		isSettlingRef.current = true
		const token = ++settleTokenRef.current
		const opts = optionsRef.current
		const headerOffset = opts.getHeaderOffset?.() ?? 0
		const targetY =
			headerOffset + active.to * opts.rowHeight - scrollOffsetRef.current

		cancelAnimation(ghostY)
		cancelAnimation(liftProgress)
		ghostY.set(
			withTiming(targetY, { duration: 180, easing: Easing.out(Easing.cubic) }),
		)
		liftProgress.set(
			withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }, () => {
				'worklet'
				scheduleOnRN(finishSettle, active.from, active.to, token)
			}),
		)
	}, [finishSettle, ghostY, liftProgress, stopAutoScroll])

	const cancelDrag = useCallback(() => {
		settleTokenRef.current += 1
		stopAutoScroll()
		dragRef.current = null
		isSettlingRef.current = false
		cancelAnimation(ghostY)
		cancelAnimation(liftProgress)
		dragFromIndex.set(-1)
		dragToIndex.set(-1)
		liftProgress.set(0)
		setActiveDrag(null)
		optionsRef.current.onDragStateChange?.(false)
	}, [dragFromIndex, dragToIndex, ghostY, liftProgress, stopAutoScroll])

	const handleScroll = useCallback(
		(offsetY: number) => {
			scrollOffsetRef.current = offsetY
			if (dragRef.current && !isSettlingRef.current) {
				recomputeTarget(lastPointerRef.current)
			}
		},
		[recomputeTarget],
	)

	const handleLayout = useCallback((height: number) => {
		listHeightRef.current = height
	}, [])

	const handleContentSizeChange = useCallback((height: number) => {
		contentHeightRef.current = height
	}, [])

	const contextValue = useMemo<ReorderableListContextValue>(
		() => ({ dragFromIndex, dragToIndex, rowHeight }),
		[dragFromIndex, dragToIndex, rowHeight],
	)

	return {
		activeDrag,
		isDragging: activeDrag !== null,
		contextValue,
		ghostY,
		liftProgress,
		startDrag,
		updateDrag,
		endDrag,
		cancelDrag,
		handleScroll,
		handleLayout,
		handleContentSizeChange,
	}
}

const styles = StyleSheet.create({
	floatingCard: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 6 },
		zIndex: 20,
	},
	floatingClip: {
		flex: 1,
		borderRadius: 12,
		overflow: 'hidden',
	},
	floatingBorder: {
		borderRadius: 12,
		borderWidth: StyleSheet.hairlineWidth,
	},
})
