import type { BilibiliDanmakuItem } from '@bbplayer/orpheus'

export interface DanmakuPlacement {
	index: number
	time: number
	end: number
	mode: number
	y: number
	width: number
	height: number
}

const PADDING_Y = 6
const LANE_GAP_X = 12
const SCROLL_DURATION_SEC = 8
const FIXED_DURATION_SEC = 4
const MAX_ACTIVE_DANMAKU = 36

/**
 * 计算某条弹幕在播放时刻 `time` 的水平位置（移植自 BiliMusic-Desktop danmakuLayout.ts）。
 */
export function danmakuX(
	item: DanmakuPlacement,
	time: number,
	width: number,
): number {
	if (item.mode === 4 || item.mode === 5) {
		return (width - item.width) / 2
	}
	const distance =
		((width + item.width) * (time - item.time)) / SCROLL_DURATION_SEC
	return item.mode === 6 ? -item.width + distance : width - distance
}

/**
 * 轻量化字宽估算（无 Canvas measureText 环境下准确区分中英文字符）。
 */
export function estimateDanmakuWidth(text: string, fontSize: number): number {
	let units = 0
	const clipped = text.slice(0, 80)
	for (let i = 0; i < clipped.length; i++) {
		const code = clipped.charCodeAt(i)
		if (code >= 0x2e80 || (code >= 0xff00 && code <= 0xffef)) {
			units += 1.02
		} else if (code >= 0x41 && code <= 0x5a) {
			units += 0.68
		} else if (code === 0x20) {
			units += 0.34
		} else {
			units += 0.56
		}
	}
	return Math.ceil(units * fontSize + 10)
}

function fits(
	previous: DanmakuPlacement,
	next: DanmakuPlacement,
	width: number,
): boolean {
	if (previous.end <= next.time) return true
	if (
		previous.mode === 4 ||
		previous.mode === 5 ||
		next.mode === 4 ||
		next.mode === 5 ||
		(previous.mode === 6) !== (next.mode === 6)
	) {
		return false
	}
	const elapsed = next.time - previous.time
	const previousSpeed = (width + previous.width) / SCROLL_DURATION_SEC
	const nextSpeed = (width + next.width) / SCROLL_DURATION_SEC
	return (
		previousSpeed * elapsed >= previous.width + LANE_GAP_X &&
		(nextSpeed <= previousSpeed ||
			width - nextSpeed * (previous.end - next.time) >= LANE_GAP_X)
	)
}

/**
 * 为排序后的弹幕计算无重叠轨道坐标。
 */
export function layoutDanmaku(
	items: BilibiliDanmakuItem[],
	width: number,
	height: number,
	density: number,
	measure: (item: BilibiliDanmakuItem) => { width: number; height: number },
): DanmakuPlacement[] {
	if (width <= 0 || height <= 0 || items.length === 0) return []
	const metrics = items.map(measure)
	const rowHeight = Math.max(
		16,
		metrics.reduce((max, m) => Math.max(max, m.height), 1),
	)
	const fraction = Math.max(0.15, Math.min(1, density))
	const hasBottom = items.some((i) => i.mode === 4)
	const bottomCount = hasBottom
		? Math.min(2, Math.max(1, Math.floor((height * 0.22) / rowHeight)))
		: 0
	const topAreaHeight = Math.min(
		height * 0.78,
		height - PADDING_Y * 2 - bottomCount * rowHeight,
	)
	const topCount = Math.max(
		1,
		Math.floor((topAreaHeight * fraction) / rowHeight),
	)

	const topLanes: DanmakuPlacement[][] = Array.from(
		{ length: topCount },
		() => [],
	)
	const bottomLanes: DanmakuPlacement[][] = Array.from(
		{ length: bottomCount },
		() => [],
	)
	const result: DanmakuPlacement[] = []
	let activeEnds: number[] = []

	for (let index = 0; index < items.length; index++) {
		const item = items[index]
		const isFixed = item.mode === 4 || item.mode === 5
		const duration = isFixed ? FIXED_DURATION_SEC : SCROLL_DURATION_SEC
		const next: DanmakuPlacement = {
			index,
			time: item.timeSeconds,
			end: item.timeSeconds + duration,
			mode: item.mode,
			y: 0,
			width: metrics[index].width,
			height: metrics[index].height,
		}
		activeEnds = activeEnds.filter((end) => end > next.time)
		if (activeEnds.length >= MAX_ACTIVE_DANMAKU) continue

		const lanes = item.mode === 4 ? bottomLanes : topLanes
		for (let lane = 0; lane < lanes.length; lane++) {
			lanes[lane] = lanes[lane].filter((p) => p.end > next.time)
			if (!lanes[lane].every((p) => fits(p, next, width))) continue
			next.y =
				item.mode === 4
					? height - PADDING_Y - (lane + 1) * rowHeight
					: PADDING_Y + lane * rowHeight
			lanes[lane].push(next)
			result.push(next)
			activeEnds.push(next.end)
			break
		}
	}

	return result
}

export function findVisiblePlacementIndices(
	placements: DanmakuPlacement[],
	time: number,
): { first: number; end: number } {
	let low = 0
	let high = placements.length
	while (low < high) {
		const mid = (low + high) >>> 1
		if (placements[mid].time <= time) low = mid + 1
		else high = mid
	}
	let first = low
	while (first > 0 && placements[first - 1].time > time - SCROLL_DURATION_SEC) {
		first--
	}
	return { first, end: low }
}
