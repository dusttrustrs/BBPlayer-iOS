import { useCallback, useEffect, useRef, useState } from 'react'
import type { View } from 'react-native'

import * as Haptics from '@/utils/haptics'

export type BatchSelectPaintMode = 'select' | 'deselect'

export interface UseDragBatchSelectOptions<T extends string | number = number> {
	enabled: boolean
	rowHeight: number
	itemIds: (T | null)[]
	selected: Set<T>
	onSetSelected?: (next: Set<T>) => void
	scrollToOffset?: (offset: number) => void
	edgeZone?: number
	scrollStep?: number
	containerRef?: React.RefObject<View | null>
}

export interface DragBatchSelectHandlers {
	isBatchSelecting: boolean
	startBatchSelect: (
		rowIndex: number,
		absoluteY: number,
		options?: { mode?: BatchSelectPaintMode },
	) => void
	updateBatchSelect: (absoluteY: number) => void
	endBatchSelect: () => void
	handleBatchScroll: (offsetY: number) => void
	handleBatchLayout: (height: number) => void
	handleBatchContentSizeChange: (height: number) => void
}

const AUTO_SCROLL_INTERVAL_MS = 16

export function useDragBatchSelect<T extends string | number = number>({
	enabled,
	rowHeight,
	itemIds,
	selected,
	onSetSelected,
	scrollToOffset,
	edgeZone = 56,
	scrollStep = 9,
	containerRef,
}: UseDragBatchSelectOptions<T>): DragBatchSelectHandlers {
	const [isBatchSelecting, setIsBatchSelecting] = useState(false)

	const enabledRef = useRef(enabled)
	const rowHeightRef = useRef(rowHeight)
	const itemIdsRef = useRef(itemIds)
	const selectedRef = useRef(selected)
	const onSetSelectedRef = useRef(onSetSelected)
	const scrollToOffsetRef = useRef(scrollToOffset)
	const containerRefHolder = useRef(containerRef)

	useEffect(() => {
		enabledRef.current = enabled
		rowHeightRef.current = rowHeight
		itemIdsRef.current = itemIds
		selectedRef.current = selected
		onSetSelectedRef.current = onSetSelected
		scrollToOffsetRef.current = scrollToOffset
		containerRefHolder.current = containerRef
	})

	const activeRef = useRef(false)
	const anchorIndexRef = useRef(0)
	const lastTargetIndexRef = useRef(-1)
	const startAbsYRef = useRef(0)
	const lastAbsYRef = useRef(0)
	const startScrollYRef = useRef(0)
	const paintModeRef = useRef<BatchSelectPaintMode | null>(null)
	const baseSelectedRef = useRef<Set<T>>(new Set())

	const scrollOffsetRef = useRef(0)
	const viewportHeightRef = useRef(0)
	const contentHeightRef = useRef(0)
	const containerTopYRef = useRef<number | null>(null)
	const containerBottomYRef = useRef<number | null>(null)
	const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

	const stopAutoScroll = useCallback(() => {
		if (autoScrollTimerRef.current !== null) {
			clearInterval(autoScrollTimerRef.current)
			autoScrollTimerRef.current = null
		}
	}, [])

	const applyRange = useCallback((anchor: number, target: number) => {
		const ids = itemIdsRef.current
		const setter = onSetSelectedRef.current
		const mode = paintModeRef.current
		if (!setter || !mode || ids.length === 0) return

		const min = Math.max(0, Math.min(anchor, target))
		const max = Math.min(ids.length - 1, Math.max(anchor, target))
		const next = new Set(baseSelectedRef.current)

		for (let i = min; i <= max; i++) {
			const id = ids[i]
			if (id === undefined || id === null) continue
			if (mode === 'select') {
				next.add(id)
			} else {
				next.delete(id)
			}
		}

		setter(next)
	}, [])

	const computeTargetIndex = useCallback((absY: number) => {
		const ids = itemIdsRef.current
		const effectiveRowH = Math.max(1, rowHeightRef.current)
		if (ids.length === 0) return 0
		const deltaY =
			absY -
			startAbsYRef.current +
			(scrollOffsetRef.current - startScrollYRef.current)
		const rawIndex = anchorIndexRef.current + Math.round(deltaY / effectiveRowH)
		return Math.max(0, Math.min(ids.length - 1, rawIndex))
	}, [])

	const updateTargetForAbsY = useCallback(
		(absY: number) => {
			if (!activeRef.current) return
			const target = computeTargetIndex(absY)
			if (paintModeRef.current === null) {
				if (target === anchorIndexRef.current) return
				const targetId = itemIdsRef.current[target]
				paintModeRef.current =
					targetId !== null &&
					targetId !== undefined &&
					baseSelectedRef.current.has(targetId)
						? 'deselect'
						: 'select'
				lastTargetIndexRef.current = target
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
				applyRange(anchorIndexRef.current, target)
				return
			}
			if (target === lastTargetIndexRef.current) return
			lastTargetIndexRef.current = target
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			applyRange(anchorIndexRef.current, target)
		},
		[applyRange, computeTargetIndex],
	)

	const ensureAutoScroll = useCallback(() => {
		if (autoScrollTimerRef.current !== null) return
		autoScrollTimerRef.current = setInterval(() => {
			if (!activeRef.current) {
				stopAutoScroll()
				return
			}
			const scroller = scrollToOffsetRef.current
			const topY = containerTopYRef.current
			const bottomY = containerBottomYRef.current
			if (!scroller || topY === null || bottomY === null) return

			const absY = lastAbsYRef.current
			const maxOffset = Math.max(
				0,
				contentHeightRef.current - viewportHeightRef.current,
			)
			let delta = 0
			if (absY < topY + edgeZone && scrollOffsetRef.current > 0) {
				const intensity = Math.min(
					1,
					Math.max(0.25, (topY + edgeZone - absY) / edgeZone),
				)
				delta = -scrollStep * intensity
			} else if (
				absY > bottomY - edgeZone &&
				scrollOffsetRef.current < maxOffset
			) {
				const intensity = Math.min(
					1,
					Math.max(0.25, (absY - (bottomY - edgeZone)) / edgeZone),
				)
				delta = scrollStep * intensity
			}

			if (delta === 0) return
			const nextOffset = Math.max(
				0,
				Math.min(maxOffset, scrollOffsetRef.current + delta),
			)
			if (nextOffset === scrollOffsetRef.current) return
			scrollOffsetRef.current = nextOffset
			scroller(nextOffset)
			updateTargetForAbsY(absY)
		}, AUTO_SCROLL_INTERVAL_MS)
	}, [edgeZone, scrollStep, stopAutoScroll, updateTargetForAbsY])

	const startBatchSelect = useCallback(
		(
			rowIndex: number,
			absoluteY: number,
			options?: { mode?: BatchSelectPaintMode },
		) => {
			if (!enabledRef.current || !onSetSelectedRef.current) return
			const ids = itemIdsRef.current
			if (rowIndex < 0 || rowIndex >= ids.length) return
			const anchorId = ids[rowIndex]
			if (anchorId === undefined || anchorId === null) return

			const snapshot = new Set(selectedRef.current)
			baseSelectedRef.current = snapshot
			let initialMode: BatchSelectPaintMode | null
			if (options?.mode) {
				initialMode = options.mode
			} else if (!snapshot.has(anchorId)) {
				initialMode = 'select'
			} else {
				initialMode = null
			}
			paintModeRef.current = initialMode
			activeRef.current = true
			anchorIndexRef.current = rowIndex
			lastTargetIndexRef.current = rowIndex
			startAbsYRef.current = absoluteY
			lastAbsYRef.current = absoluteY
			startScrollYRef.current = scrollOffsetRef.current

			const container = containerRefHolder.current?.current
			if (container && typeof container.measureInWindow === 'function') {
				container.measureInWindow((_x, y, _w, h) => {
					if (h > 0) {
						containerTopYRef.current = y
						containerBottomYRef.current = y + h
					}
				})
			}

			setIsBatchSelecting(true)
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			if (initialMode !== null) {
				applyRange(rowIndex, rowIndex)
			}
			ensureAutoScroll()
		},
		[applyRange, ensureAutoScroll],
	)

	const updateBatchSelect = useCallback(
		(absoluteY: number) => {
			if (!activeRef.current) return
			lastAbsYRef.current = absoluteY
			updateTargetForAbsY(absoluteY)
		},
		[updateTargetForAbsY],
	)

	const endBatchSelect = useCallback(() => {
		if (!activeRef.current) return
		activeRef.current = false
		paintModeRef.current = null
		lastTargetIndexRef.current = -1
		stopAutoScroll()
		setIsBatchSelecting(false)
	}, [stopAutoScroll])

	const handleBatchScroll = useCallback((offsetY: number) => {
		scrollOffsetRef.current = Math.max(0, offsetY)
	}, [])

	const handleBatchLayout = useCallback((height: number) => {
		if (height > 0) viewportHeightRef.current = height
	}, [])

	const handleBatchContentSizeChange = useCallback((height: number) => {
		if (height >= 0) contentHeightRef.current = height
	}, [])

	useEffect(() => {
		if (!enabled && activeRef.current) {
			activeRef.current = false
			paintModeRef.current = null
			lastTargetIndexRef.current = -1
			stopAutoScroll()
			setIsBatchSelecting(false)
		}
	}, [enabled, stopAutoScroll])

	useEffect(() => {
		return () => {
			activeRef.current = false
			stopAutoScroll()
		}
	}, [stopAutoScroll])

	return {
		isBatchSelecting,
		startBatchSelect,
		updateBatchSelect,
		endBatchSelect,
		handleBatchScroll,
		handleBatchLayout,
		handleBatchContentSizeChange,
	}
}
