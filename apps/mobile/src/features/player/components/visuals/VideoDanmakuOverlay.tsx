import {
	Orpheus,
	useIsPlaying,
	type BilibiliDanmakuItem,
} from '@bbplayer/orpheus'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'

import {
	danmakuX,
	estimateDanmakuWidth,
	findVisiblePlacementIndices,
	layoutDanmaku,
	type DanmakuPlacement,
} from '@/features/player/utils/danmakuLayout'

const SCROLL_DURATION_SEC = 8

function formatDanmakuColor(color: number): string {
	const safe = Number.isFinite(color)
		? Math.max(0, Math.min(0xffffff, color))
		: 0xffffff
	return `#${Math.round(safe).toString(16).padStart(6, '0')}`
}

const DanmakuRowItem = memo(function DanmakuRowItem({
	placement,
	item,
	containerWidth,
	fontSize,
	playbackTime,
	playbackSpeed,
	isMoving,
	syncEpoch,
}: {
	placement: DanmakuPlacement
	item: BilibiliDanmakuItem
	containerWidth: number
	fontSize: number
	playbackTime: number
	playbackSpeed: number
	isMoving: boolean
	syncEpoch: number
}) {
	const isFixed = placement.mode === 4 || placement.mode === 5
	const translateX = useSharedValue(
		danmakuX(placement, playbackTime, containerWidth),
	)

	useEffect(() => {
		let cancelled = false
		cancelAnimation(translateX)
		void Orpheus.getPosition()
			.then((rawPos) => {
				if (cancelled) return
				const currentPos = Number.isFinite(rawPos) && rawPos >= 0 ? rawPos : 0
				const currentX = danmakuX(placement, currentPos, containerWidth)
				translateX.set(currentX)
				if (isFixed || !isMoving) return

				const remainingSec = Math.max(0.05, placement.end - currentPos)
				const safeSpeed = Math.max(0.25, Math.min(3, playbackSpeed))
				const durationMs = Math.max(50, (remainingSec / safeSpeed) * 1000)
				const endX = danmakuX(
					placement,
					placement.time + SCROLL_DURATION_SEC,
					containerWidth,
				)
				translateX.set(
					withTiming(endX, {
						duration: durationMs,
						easing: Easing.linear,
					}),
				)
			})
			.catch(() => void 0)
		return () => {
			cancelled = true
			cancelAnimation(translateX)
		}
	}, [
		placement,
		containerWidth,
		isFixed,
		isMoving,
		playbackSpeed,
		syncEpoch,
		translateX,
	])

	const animStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: translateX.value }],
	}))

	const colorHex = useMemo(() => formatDanmakuColor(item.color), [item.color])

	return (
		<Animated.Text
			numberOfLines={1}
			style={[
				styles.itemText,
				{
					top: placement.y,
					fontSize,
					lineHeight: Math.round(fontSize * 1.28),
					color: colorHex,
				},
				animStyle,
			]}
		>
			{item.text.slice(0, 80)}
		</Animated.Text>
	)
})

export const VideoDanmakuOverlay = memo(function VideoDanmakuOverlay({
	items,
	width,
	height,
	active,
	paused,
	compact = false,
}: {
	items: BilibiliDanmakuItem[]
	width: number
	height: number
	active: boolean
	paused: boolean
	compact?: boolean
}) {
	const isPlaying = useIsPlaying()
	const [clock, setClock] = useState({ time: 0, speed: 1, syncEpoch: 0 })
	const lastTimeRef = useRef<number | null>(null)
	const lastMovingRef = useRef<boolean>(false)

	const scale = compact ? 0.56 : 0.72
	const density = compact ? 0.52 : 0.7

	const placements = useMemo(() => {
		if (!items.length || width <= 0 || height <= 0) return []
		return layoutDanmaku(items, width, height, density, (item) => {
			const fs = Math.max(
				compact ? 11 : 13,
				Math.min(compact ? 15 : 21, Math.round(item.fontSize * scale)),
			)
			return {
				width: estimateDanmakuWidth(item.text, fs),
				height: Math.ceil(fs * 1.38),
			}
		})
	}, [items, width, height, density, scale, compact])

	const isMoving = active && !paused && isPlaying

	useEffect(() => {
		if (!active || placements.length === 0) {
			lastTimeRef.current = null
			return
		}

		let cancelled = false
		const sample = (forceEpoch: boolean) => {
			void Promise.all([Orpheus.getPosition(), Orpheus.getPlaybackSpeed()])
				.then(([rawPos, rawSpeed]) => {
					if (cancelled) return
					const pos = Number.isFinite(rawPos) && rawPos >= 0 ? rawPos : 0
					const speed =
						Number.isFinite(rawSpeed) && rawSpeed > 0.1
							? Math.min(Math.max(rawSpeed, 0.25), 3)
							: 1
					const prev = lastTimeRef.current
					const jumped =
						prev === null || pos < prev - 0.5 || pos - prev > speed * 1.1 + 0.6
					const movingChanged = lastMovingRef.current !== isMoving
					lastTimeRef.current = pos
					lastMovingRef.current = isMoving

					setClock((old) => ({
						time: pos,
						speed,
						syncEpoch:
							forceEpoch || jumped || movingChanged || old.speed !== speed
								? old.syncEpoch + 1
								: old.syncEpoch,
					}))
				})
				.catch(() => void 0)
		}

		sample(true)
		if (!isMoving) {
			return () => {
				cancelled = true
			}
		}
		const timer = setInterval(() => sample(false), 250)
		return () => {
			cancelled = true
			clearInterval(timer)
		}
	}, [active, isMoving, placements.length])

	const visibleEntries = useMemo(() => {
		if (!active || placements.length === 0) return []
		const { first, end } = findVisiblePlacementIndices(placements, clock.time)
		const out: Array<{
			placement: DanmakuPlacement
			item: BilibiliDanmakuItem
		}> = []
		for (let i = first; i < end; i++) {
			const p = placements[i]
			if (clock.time >= p.end) continue
			const item = items[p.index]
			if (!item) continue
			out.push({ placement: p, item })
		}
		return out
	}, [active, placements, clock.time, items])

	if (!active || visibleEntries.length === 0) return null

	return (
		<View
			pointerEvents='none'
			style={StyleSheet.absoluteFill}
		>
			{visibleEntries.map(({ placement, item }) => {
				const fs = Math.max(
					compact ? 11 : 13,
					Math.min(compact ? 15 : 21, Math.round(item.fontSize * scale)),
				)
				return (
					<DanmakuRowItem
						key={`${placement.index}-${item.timeSeconds}`}
						placement={placement}
						item={item}
						containerWidth={width}
						fontSize={fs}
						playbackTime={clock.time}
						playbackSpeed={clock.speed}
						isMoving={isMoving}
						syncEpoch={clock.syncEpoch}
					/>
				)
			})}
		</View>
	)
})

const styles = StyleSheet.create({
	itemText: {
		position: 'absolute',
		left: 0,
		fontWeight: '600',
		opacity: 0.86,
		textShadowColor: 'rgba(0, 0, 0, 0.88)',
		textShadowOffset: { width: 0, height: 1 },
		textShadowRadius: 2.5,
		includeFontPadding: false,
	},
})
