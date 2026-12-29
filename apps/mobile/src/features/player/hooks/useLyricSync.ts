import type { LyricLine } from '@bbplayer/splash'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
	type SharedValue,
	useAnimatedReaction,
	useSharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import useCurrentTrackId from '@/hooks/player/useCurrentTrackId'
import { seekWithinTrack } from '@/lib/player/seek'

/**
 * 基于 UI 线程高精度平滑进度（120fps）实时同步歌词行索引，彻底消除 JS 定时轮询带来的高亮延迟。
 */
export default function useLyricSync(
	lyrics: LyricLine[],
	scrollToIndex: (index: number, animated?: boolean) => void,
	offset: number, // 单位秒（与 adjustedCurrentTime = position + offset 保持一致）
	enabled: boolean,
	adjustedCurrentTime: SharedValue<number>,
) {
	const currentLyricIndex = useSharedValue(-1)
	const isUserScrolling = useSharedValue(false)
	const trackId = useCurrentTrackId()
	const manualScrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	)
	const latestJumpRequestRef = useRef(0)

	// 预提取纯数字时间轴数组供 Reanimated worklet 直接零开销二分查找
	const startTimesMs = useMemo(
		() => lyrics.map((line) => line.startTime),
		[lyrics],
	)

	const onUserScrollStart = useCallback(() => {
		if (!lyrics.length) return
		if (manualScrollTimeoutRef.current) {
			clearTimeout(manualScrollTimeoutRef.current)
			manualScrollTimeoutRef.current = null
		}
		isUserScrolling.set(true)
	}, [lyrics.length, isUserScrolling])

	const onUserScrollEnd = useCallback(() => {
		if (!lyrics.length) return
		if (manualScrollTimeoutRef.current) {
			clearTimeout(manualScrollTimeoutRef.current)
		}

		manualScrollTimeoutRef.current = setTimeout(() => {
			manualScrollTimeoutRef.current = null
			isUserScrolling.set(false)
			const targetIndex = Math.max(0, currentLyricIndex.get())
			scrollToIndex(targetIndex, true)
		}, 2000)
	}, [lyrics.length, scrollToIndex, currentLyricIndex, isUserScrolling])

	const handleJumpToLyric = useCallback(
		async (index: number) => {
			if (lyrics.length === 0 || !trackId || !lyrics[index]) return
			const requestId = ++latestJumpRequestRef.current
			const targetSec = Math.max(0, lyrics[index].startTime / 1000 - offset)
			// 走 seekWithinTrack：它会广播带 seeked 标记的进度，避免时钟把这次回退当成采样滞后
			const target = await seekWithinTrack(trackId, targetSec)
			// 等待期间切了歌，跳转没有发生，歌词界面也不能假装跳过去
			if (target === null) return
			if (latestJumpRequestRef.current !== requestId) return
			if (manualScrollTimeoutRef.current) {
				clearTimeout(manualScrollTimeoutRef.current)
				manualScrollTimeoutRef.current = null
			}
			isUserScrolling.set(false)
			currentLyricIndex.set(index)
			if (!enabled) return
			scrollToIndex(index, true)
		},
		[
			lyrics,
			offset,
			enabled,
			scrollToIndex,
			currentLyricIndex,
			isUserScrolling,
			trackId,
		],
	)

	// UI 线程 60/120fps 实时二分查找当前行，实现 0ms 零延迟切行高亮
	useAnimatedReaction(
		() => {
			if (!enabled || startTimesMs.length === 0) return -1
			const timeMs = adjustedCurrentTime.value * 1000
			if (timeMs < startTimesMs[0]) {
				// 若首句前存在明显前奏（>= 1.2s），前奏阶段不高亮第一行，与 Apple Music / AMLL 一致
				return startTimesMs[0] >= 1200 ? -1 : 0
			}
			let lo = 0
			let hi = startTimesMs.length - 1
			let ans = 0
			while (lo <= hi) {
				const mid = (lo + hi) >> 1
				if (startTimesMs[mid] <= timeMs) {
					ans = mid
					lo = mid + 1
				} else {
					hi = mid - 1
				}
			}
			return ans
		},
		(nextIndex) => {
			if (nextIndex !== currentLyricIndex.value) {
				currentLyricIndex.set(nextIndex)
			}
		},
		[enabled, startTimesMs, adjustedCurrentTime, currentLyricIndex],
	)

	// 行索引变化时平滑自动滚动到聚焦位置
	useAnimatedReaction(
		() => currentLyricIndex.value,
		(index, prevIndex) => {
			if (index === prevIndex) return
			if (!enabled || isUserScrolling.value) return
			scheduleOnRN(scrollToIndex, Math.max(0, index), true)
		},
		[enabled, scrollToIndex, isUserScrolling],
	)

	// 切入歌词页或新歌词加载完成时，立即对齐当前行
	useEffect(() => {
		if (!enabled || lyrics.length === 0) return
		const idx = Math.max(0, currentLyricIndex.get())
		const raf = requestAnimationFrame(() => {
			if (!isUserScrolling.get()) {
				scrollToIndex(idx, false)
			}
		})
		return () => cancelAnimationFrame(raf)
	}, [enabled, lyrics, scrollToIndex, currentLyricIndex, isUserScrolling])

	useEffect(() => {
		return () => {
			if (manualScrollTimeoutRef.current) {
				clearTimeout(manualScrollTimeoutRef.current)
			}
		}
	}, [])

	return {
		currentLyricIndex,
		isUserScrolling,
		handleJumpToLyric,
		onUserScrollStart,
		onUserScrollEnd,
	}
}
