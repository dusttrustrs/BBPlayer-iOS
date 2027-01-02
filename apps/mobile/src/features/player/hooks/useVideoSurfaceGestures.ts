import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Gesture } from 'react-native-gesture-handler'
import {
	cancelAnimation,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { EASING_EMPHASIZED_DECEL } from '@/constants/motion'

const MIN_ZOOM_SCALE = 0.75
const MAX_ZOOM_SCALE = 3.0
const SNAP_TO_ONE_THRESHOLD = 0.06
const DOUBLE_TAP_EDGE_RATIO = 0.3
const VERTICAL_CONTROL_EDGE_X = 16
const VERTICAL_CONTROL_EDGE_Y = 22
const VERTICAL_CONTROL_STEP = 0.005

export type VerticalControlKind = 'brightness' | 'volume'

interface UseVideoSurfaceGesturesOptions {
	width: number
	height: number
	resetKey: string
	onSingleTap: () => void
	onDoubleTapLeft: () => void
	onDoubleTapCenter: () => void
	onDoubleTapRight: () => void
	onLongPress?: () => void
	onZoomActiveChange?: (zoomed: boolean) => void
	enableVerticalControls?: boolean
	onVerticalControlStart?: (kind: VerticalControlKind) => void
	onVerticalControlUpdate?: (
		kind: VerticalControlKind,
		deltaRatio: number,
	) => void
	onVerticalControlEnd?: () => void
}

export function useVideoSurfaceGestures({
	width,
	height,
	resetKey,
	onSingleTap,
	onDoubleTapLeft,
	onDoubleTapCenter,
	onDoubleTapRight,
	onLongPress,
	onZoomActiveChange,
	enableVerticalControls = false,
	onVerticalControlStart,
	onVerticalControlUpdate,
	onVerticalControlEnd,
}: UseVideoSurfaceGesturesOptions) {
	const [isZoomed, setIsZoomed] = useState(false)
	const [pinchPercent, setPinchPercent] = useState<number | null>(null)

	const prevReportedZoomedRef = useRef(false)
	useEffect(() => {
		if (prevReportedZoomedRef.current !== isZoomed) {
			prevReportedZoomedRef.current = isZoomed
			onZoomActiveChange?.(isZoomed)
		}
	}, [isZoomed, onZoomActiveChange])

	const scale = useSharedValue(1)
	const translateX = useSharedValue(0)
	const translateY = useSharedValue(0)

	const anchorScaleSV = useSharedValue(1)
	const anchorEventScaleSV = useSharedValue(1)
	const prevFocalXSV = useSharedValue(0)
	const prevFocalYSV = useSharedValue(0)
	const pinchAnchorPointersSV = useSharedValue(0)
	const pinchAnchorValidSV = useSharedValue(false)
	const isPinchingSV = useSharedValue(false)

	const panLastTxSV = useSharedValue(0)
	const panLastTySV = useSharedValue(0)
	const panActiveSV = useSharedValue(false)

	const verticalKindSV = useSharedValue(0) // 0 = none, 1 = brightness, 2 = volume
	const verticalLastStepSV = useSharedValue(0)

	const lastReportedPercentSV = useSharedValue(-1)
	const widthSV = useSharedValue(Math.max(1, width))
	const heightSV = useSharedValue(Math.max(1, height))

	useEffect(() => {
		widthSV.set(Math.max(1, width))
		heightSV.set(Math.max(1, height))
	}, [width, height, widthSV, heightSV])

	const reportZoomActive = useCallback((zoomed: boolean) => {
		setIsZoomed((prev) => (prev === zoomed ? prev : zoomed))
	}, [])

	const reportPinchPercent = useCallback((percent: number | null) => {
		setPinchPercent((prev) => (prev === percent ? prev : percent))
	}, [])

	const invokeLongPress = useCallback(() => {
		onLongPress?.()
	}, [onLongPress])

	const invokeVerticalStart = useCallback(
		(kind: VerticalControlKind) => {
			onVerticalControlStart?.(kind)
		},
		[onVerticalControlStart],
	)

	const invokeVerticalUpdate = useCallback(
		(kind: VerticalControlKind, deltaRatio: number) => {
			onVerticalControlUpdate?.(kind, deltaRatio)
		},
		[onVerticalControlUpdate],
	)

	const invokeVerticalEnd = useCallback(() => {
		onVerticalControlEnd?.()
	}, [onVerticalControlEnd])

	const resetZoom = useCallback(
		(animated = true) => {
			cancelAnimation(scale)
			cancelAnimation(translateX)
			cancelAnimation(translateY)
			if (animated) {
				const timingConfig = {
					duration: 255,
					easing: EASING_EMPHASIZED_DECEL,
				}
				scale.set(withTiming(1, timingConfig))
				translateX.set(withTiming(0, timingConfig))
				translateY.set(withTiming(0, timingConfig))
			} else {
				scale.set(1)
				translateX.set(0)
				translateY.set(0)
			}
			anchorScaleSV.set(1)
			anchorEventScaleSV.set(1)
			pinchAnchorValidSV.set(false)
			pinchAnchorPointersSV.set(0)
			panActiveSV.set(false)
			lastReportedPercentSV.set(-1)
			reportPinchPercent(null)
			reportZoomActive(false)
		},
		[
			scale,
			translateX,
			translateY,
			anchorScaleSV,
			anchorEventScaleSV,
			pinchAnchorValidSV,
			pinchAnchorPointersSV,
			panActiveSV,
			lastReportedPercentSV,
			reportPinchPercent,
			reportZoomActive,
		],
	)

	useEffect(() => {
		resetZoom(false)
	}, [resetKey, resetZoom])

	const hasLongPress = Boolean(onLongPress)
	const hasVerticalHandlers = Boolean(
		enableVerticalControls && onVerticalControlStart && onVerticalControlUpdate,
	)

	const gesture = useMemo(() => {
		const pinchGesture = Gesture.Pinch()
			.onStart((e) => {
				'worklet'
				cancelAnimation(scale)
				cancelAnimation(translateX)
				cancelAnimation(translateY)
				isPinchingSV.set(true)
				panActiveSV.set(false)
				if (verticalKindSV.value !== 0) {
					verticalKindSV.set(0)
					scheduleOnRN(invokeVerticalEnd)
				}
				pinchAnchorValidSV.set(false)
				if (
					e.numberOfPointers !== 1 &&
					Number.isFinite(e.focalX) &&
					Number.isFinite(e.focalY) &&
					Number.isFinite(e.scale) &&
					e.scale > 0
				) {
					anchorScaleSV.set(scale.value)
					anchorEventScaleSV.set(e.scale)
					prevFocalXSV.set(e.focalX - widthSV.value * 0.5)
					prevFocalYSV.set(e.focalY - heightSV.value * 0.5)
					pinchAnchorPointersSV.set(e.numberOfPointers)
					pinchAnchorValidSV.set(true)
				}
				const pct = Math.round((scale.value * 100) / 5) * 5
				lastReportedPercentSV.set(pct)
				scheduleOnRN(reportPinchPercent, pct)
			})
			.onUpdate((e) => {
				'worklet'
				if (
					!Number.isFinite(e.scale) ||
					e.scale <= 0 ||
					!Number.isFinite(e.focalX) ||
					!Number.isFinite(e.focalY)
				) {
					return
				}
				// iOS 双指抬起其中一指时 UIPinchGestureRecognizer 仍会发送 numberOfPointers === 1 的尾帧，
				// 若继续采信 focalX/Y，中点会瞬移到剩余手指导致画面大幅偏移
				if (
					e.numberOfPointers === 1 ||
					(e.numberOfPointers === 0 && pinchAnchorPointersSV.value >= 2)
				) {
					pinchAnchorValidSV.set(false)
					return
				}
				if (
					!pinchAnchorValidSV.value ||
					e.numberOfPointers !== pinchAnchorPointersSV.value
				) {
					anchorScaleSV.set(scale.value)
					anchorEventScaleSV.set(e.scale)
					prevFocalXSV.set(e.focalX - widthSV.value * 0.5)
					prevFocalYSV.set(e.focalY - heightSV.value * 0.5)
					pinchAnchorPointersSV.set(e.numberOfPointers)
					pinchAnchorValidSV.set(true)
					return
				}
				const relScale = e.scale / Math.max(0.01, anchorEventScaleSV.value)
				const nextScale = Math.max(
					MIN_ZOOM_SCALE,
					Math.min(MAX_ZOOM_SCALE, anchorScaleSV.value * relScale),
				)
				const curFocalX = e.focalX - widthSV.value * 0.5
				const curFocalY = e.focalY - heightSV.value * 0.5
				let nextTx = 0
				let nextTy = 0
				if (nextScale > 1) {
					const prevEffectiveScale = Math.max(1, scale.value)
					const effectiveRatio = nextScale / prevEffectiveScale
					const rawTx =
						curFocalX - (prevFocalXSV.value - translateX.value) * effectiveRatio
					const rawTy =
						curFocalY - (prevFocalYSV.value - translateY.value) * effectiveRatio
					const maxPanX = (nextScale - 1) * widthSV.value * 0.5
					const maxPanY = (nextScale - 1) * heightSV.value * 0.5
					nextTx = Math.max(-maxPanX, Math.min(maxPanX, rawTx))
					nextTy = Math.max(-maxPanY, Math.min(maxPanY, rawTy))
				}
				prevFocalXSV.set(curFocalX)
				prevFocalYSV.set(curFocalY)
				scale.set(nextScale)
				translateX.set(nextTx)
				translateY.set(nextTy)
				const pct = Math.round((nextScale * 100) / 5) * 5
				if (pct !== lastReportedPercentSV.value) {
					lastReportedPercentSV.set(pct)
					scheduleOnRN(reportPinchPercent, pct)
				}
			})
			.onEnd(() => {
				'worklet'
				isPinchingSV.set(false)
				pinchAnchorValidSV.set(false)
				lastReportedPercentSV.set(-1)
				scheduleOnRN(reportPinchPercent, null)
				if (Math.abs(scale.value - 1) < SNAP_TO_ONE_THRESHOLD) {
					const timingConfig = {
						duration: 220,
						easing: EASING_EMPHASIZED_DECEL,
					}
					scale.set(withTiming(1, timingConfig))
					translateX.set(withTiming(0, timingConfig))
					translateY.set(withTiming(0, timingConfig))
					anchorScaleSV.set(1)
					anchorEventScaleSV.set(1)
					scheduleOnRN(reportZoomActive, false)
				} else {
					const clampedScale = Math.max(
						MIN_ZOOM_SCALE,
						Math.min(MAX_ZOOM_SCALE, scale.value),
					)
					let clampedX = 0
					let clampedY = 0
					if (clampedScale > 1) {
						const maxPanX = (clampedScale - 1) * widthSV.value * 0.5
						const maxPanY = (clampedScale - 1) * heightSV.value * 0.5
						clampedX = Math.max(-maxPanX, Math.min(maxPanX, translateX.value))
						clampedY = Math.max(-maxPanY, Math.min(maxPanY, translateY.value))
					}
					scale.set(clampedScale)
					translateX.set(clampedX)
					translateY.set(clampedY)
					anchorScaleSV.set(clampedScale)
					anchorEventScaleSV.set(1)
					scheduleOnRN(reportZoomActive, clampedScale !== 1)
				}
			})
			.onFinalize(() => {
				'worklet'
				isPinchingSV.set(false)
				pinchAnchorValidSV.set(false)
				lastReportedPercentSV.set(-1)
				scheduleOnRN(reportPinchPercent, null)
			})

		const panGesture = Gesture.Pan()
			.enabled(isZoomed)
			.minPointers(1)
			.maxPointers(1)
			.activeOffsetX([-8, 8])
			.activeOffsetY([-8, 8])
			.onStart((e) => {
				'worklet'
				if (
					isPinchingSV.value ||
					e.numberOfPointers !== 1 ||
					scale.value <= 1.02
				) {
					panActiveSV.set(false)
					return
				}
				cancelAnimation(translateX)
				cancelAnimation(translateY)
				panLastTxSV.set(e.translationX)
				panLastTySV.set(e.translationY)
				panActiveSV.set(true)
			})
			.onUpdate((e) => {
				'worklet'
				if (
					!panActiveSV.value ||
					isPinchingSV.value ||
					e.numberOfPointers !== 1 ||
					scale.value <= 1.02
				) {
					return
				}
				const dx = e.translationX - panLastTxSV.value
				const dy = e.translationY - panLastTySV.value
				panLastTxSV.set(e.translationX)
				panLastTySV.set(e.translationY)
				const maxPanX = (scale.value - 1) * widthSV.value * 0.5
				const maxPanY = (scale.value - 1) * heightSV.value * 0.5
				const nextX = translateX.value + dx
				const nextY = translateY.value + dy
				translateX.set(Math.max(-maxPanX, Math.min(maxPanX, nextX)))
				translateY.set(Math.max(-maxPanY, Math.min(maxPanY, nextY)))
			})
			.onEnd(() => {
				'worklet'
				panActiveSV.set(false)
			})
			.onFinalize(() => {
				'worklet'
				panActiveSV.set(false)
			})

		const verticalControlPan = Gesture.Pan()
			.enabled(hasVerticalHandlers && !isZoomed)
			.minPointers(1)
			.maxPointers(1)
			.activeOffsetY([-10, 10])
			.failOffsetX([-16, 16])
			.onStart((e) => {
				'worklet'
				if (isPinchingSV.value || e.numberOfPointers !== 1) {
					verticalKindSV.set(0)
					return
				}
				const w = widthSV.value
				const h = heightSV.value
				const startX = e.x - e.translationX
				const startY = e.y - e.translationY
				if (
					startX < VERTICAL_CONTROL_EDGE_X ||
					startX > w - VERTICAL_CONTROL_EDGE_X
				) {
					verticalKindSV.set(0)
					return
				}
				if (
					h > 260 &&
					(startY < VERTICAL_CONTROL_EDGE_Y ||
						startY > h - VERTICAL_CONTROL_EDGE_Y)
				) {
					verticalKindSV.set(0)
					return
				}
				const kindCode = startX < w * 0.5 ? 1 : 2
				verticalKindSV.set(kindCode)
				verticalLastStepSV.set(0)
				scheduleOnRN(
					invokeVerticalStart,
					kindCode === 1 ? 'brightness' : 'volume',
				)
			})
			.onUpdate((e) => {
				'worklet'
				const kindCode = verticalKindSV.value
				if (kindCode === 0 || isPinchingSV.value || e.numberOfPointers !== 1) {
					return
				}
				const travel = Math.max(140, Math.min(heightSV.value * 0.58, 340))
				const rawDelta = -e.translationY / travel
				const quantized =
					Math.round(rawDelta / VERTICAL_CONTROL_STEP) * VERTICAL_CONTROL_STEP
				if (quantized !== verticalLastStepSV.value) {
					verticalLastStepSV.set(quantized)
					scheduleOnRN(
						invokeVerticalUpdate,
						kindCode === 1 ? 'brightness' : 'volume',
						quantized,
					)
				}
			})
			.onEnd(() => {
				'worklet'
				if (verticalKindSV.value !== 0) {
					verticalKindSV.set(0)
					scheduleOnRN(invokeVerticalEnd)
				}
			})
			.onFinalize(() => {
				'worklet'
				if (verticalKindSV.value !== 0) {
					verticalKindSV.set(0)
					scheduleOnRN(invokeVerticalEnd)
				}
			})

		const doubleTapGesture = Gesture.Tap()
			.numberOfTaps(2)
			.maxDelay(250)
			.maxDistance(28)
			.onEnd((e) => {
				'worklet'
				const ratio = e.x / Math.max(1, widthSV.value)
				if (ratio < DOUBLE_TAP_EDGE_RATIO) {
					scheduleOnRN(onDoubleTapLeft)
				} else if (ratio > 1 - DOUBLE_TAP_EDGE_RATIO) {
					scheduleOnRN(onDoubleTapRight)
				} else {
					scheduleOnRN(onDoubleTapCenter)
				}
			})

		const singleTapGesture = Gesture.Tap()
			.numberOfTaps(1)
			.maxDistance(16)
			.onEnd(() => {
				'worklet'
				scheduleOnRN(onSingleTap)
			})

		const longPressGesture = Gesture.LongPress()
			.enabled(hasLongPress)
			.numberOfPointers(1)
			.minDuration(420)
			.maxDistance(18)
			.onStart(() => {
				'worklet'
				scheduleOnRN(invokeLongPress)
			})

		return Gesture.Race(
			pinchGesture,
			panGesture,
			verticalControlPan,
			longPressGesture,
			Gesture.Exclusive(doubleTapGesture, singleTapGesture),
		)
	}, [
		isZoomed,
		hasLongPress,
		hasVerticalHandlers,
		scale,
		translateX,
		translateY,
		anchorScaleSV,
		anchorEventScaleSV,
		prevFocalXSV,
		prevFocalYSV,
		pinchAnchorPointersSV,
		pinchAnchorValidSV,
		isPinchingSV,
		panLastTxSV,
		panLastTySV,
		panActiveSV,
		verticalKindSV,
		verticalLastStepSV,
		lastReportedPercentSV,
		widthSV,
		heightSV,
		reportPinchPercent,
		reportZoomActive,
		onSingleTap,
		onDoubleTapLeft,
		onDoubleTapCenter,
		onDoubleTapRight,
		invokeLongPress,
		invokeVerticalStart,
		invokeVerticalUpdate,
		invokeVerticalEnd,
	])

	return {
		gesture,
		scale,
		translateX,
		translateY,
		isZoomed,
		pinchPercent,
		resetZoom,
	}
}
