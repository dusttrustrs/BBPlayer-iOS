export const SNOW_BIN_COUNT = 28

export interface SnowBarRect {
	active: boolean
	left: number
	right: number
	top: number
}

export interface SnowSpillEvent {
	id: number
	side: 'left' | 'right'
	u: number
	strength: number
}

const DEFAULT_BAR_RECT: SnowBarRect = {
	active: false,
	left: 0,
	right: 0,
	top: 0,
}

let currentBarRect: SnowBarRect = { ...DEFAULT_BAR_RECT }
const rectListeners = new Set<(rect: SnowBarRect) => void>()

let snowBins: number[] = Array.from({ length: SNOW_BIN_COUNT }, () => 0)
const binListeners = new Set<(bins: number[]) => void>()

let nextSpillId = 1
const spillListeners = new Set<(event: SnowSpillEvent) => void>()

function getBinMaxHeight(i: number): number {
	if (i === 0 || i === SNOW_BIN_COUNT - 1) return 0.48
	if (i === 1 || i === SNOW_BIN_COUNT - 2) return 0.74
	if (i === 2 || i === SNOW_BIN_COUNT - 3) return 0.9
	return 1
}

function emitBins() {
	const snapshot = [...snowBins]
	for (const listener of binListeners) {
		listener(snapshot)
	}
}

function emitSpill(side: 'left' | 'right', i: number, strength: number) {
	const event: SnowSpillEvent = {
		id: nextSpillId++,
		side,
		u: SNOW_BIN_COUNT > 1 ? i / (SNOW_BIN_COUNT - 1) : side === 'left' ? 0 : 1,
		strength: Math.max(0.35, Math.min(1, strength)),
	}
	for (const listener of spillListeners) {
		listener(event)
	}
}

export function updateSnowBarRect(rect: SnowBarRect): void {
	if (
		currentBarRect.active === rect.active &&
		Math.abs(currentBarRect.left - rect.left) <= 0.5 &&
		Math.abs(currentBarRect.right - rect.right) <= 0.5 &&
		Math.abs(currentBarRect.top - rect.top) <= 0.5
	) {
		return
	}
	currentBarRect = { ...rect }
	for (const listener of rectListeners) {
		listener(currentBarRect)
	}
}

export function getSnowBarRect(): SnowBarRect {
	return currentBarRect
}

export function subscribeSnowBarRect(
	listener: (rect: SnowBarRect) => void,
): () => void {
	rectListeners.add(listener)
	listener(currentBarRect)
	return () => {
		rectListeners.delete(listener)
	}
}

export function getSnowBins(): number[] {
	return [...snowBins]
}

export function subscribeSnowBins(
	listener: (bins: number[]) => void,
): () => void {
	binListeners.add(listener)
	listener([...snowBins])
	return () => {
		binListeners.delete(listener)
	}
}

export function subscribeSnowSpill(
	listener: (event: SnowSpillEvent) => void,
): () => void {
	spillListeners.add(listener)
	return () => {
		spillListeners.delete(listener)
	}
}

export function depositSnowAt(u: number, amount: number): void {
	const clampedU = Math.max(0, Math.min(1, u))
	const pos = clampedU * (SNOW_BIN_COUNT - 1)
	const start = Math.max(0, Math.floor(pos) - 2)
	const end = Math.min(SNOW_BIN_COUNT - 1, Math.ceil(pos) + 2)

	for (let i = start; i <= end; i++) {
		const dist = (i - pos) / 0.85
		const weight = Math.exp(-0.5 * dist * dist)
		snowBins[i] = Math.min(1.25, snowBins[i] + amount * weight)
	}

	// Local angle-of-repose relaxation so mounds look soft while untouched spots stay 0
	const relaxStart = Math.max(0, Math.floor(pos) - 3)
	const relaxEnd = Math.min(SNOW_BIN_COUNT - 1, Math.ceil(pos) + 3)
	const maxSlope = 0.22
	for (let i = relaxStart; i <= relaxEnd; i++) {
		if (i > 0) {
			const diff = snowBins[i] - snowBins[i - 1]
			if (diff > maxSlope) {
				const transfer = (diff - maxSlope) * 0.28
				snowBins[i] -= transfer
				snowBins[i - 1] = Math.min(1.25, snowBins[i - 1] + transfer)
			}
		}
		if (i < SNOW_BIN_COUNT - 1) {
			const diff = snowBins[i] - snowBins[i + 1]
			if (diff > maxSlope) {
				const transfer = (diff - maxSlope) * 0.28
				snowBins[i] -= transfer
				snowBins[i + 1] = Math.min(1.25, snowBins[i + 1] + transfer)
			}
		}
	}

	// Enforce height ceiling & emit gentle outward spill when edge snow builds up
	let spilled = false
	for (let i = relaxStart; i <= relaxEnd; i++) {
		const cap = getBinMaxHeight(i)
		const isLeftEdge = i <= 3
		const isRightEdge = i >= SNOW_BIN_COUNT - 4
		const overCap = snowBins[i] > cap

		if (overCap) {
			const strength = snowBins[i]
			snowBins[i] = Math.max(0, cap - 0.04)
			if (!spilled && (isLeftEdge || isRightEdge)) {
				emitSpill(isLeftEdge ? 'left' : 'right', i, strength)
				spilled = true
			}
		} else if (!spilled && i >= start && i <= end) {
			if (i <= 2 && snowBins[i] >= 0.28) {
				const strength = snowBins[i]
				snowBins[i] = Math.max(0, snowBins[i] - 0.04)
				emitSpill('left', i, strength)
				spilled = true
			} else if (i >= SNOW_BIN_COUNT - 3 && snowBins[i] >= 0.28) {
				const strength = snowBins[i]
				snowBins[i] = Math.max(0, snowBins[i] - 0.04)
				emitSpill('right', i, strength)
				spilled = true
			}
		}
	}

	emitBins()
}

export function clearSnowBins(): void {
	let hadSnow = false
	for (let i = 0; i < SNOW_BIN_COUNT; i++) {
		if (snowBins[i] > 0) {
			snowBins[i] = 0
			hadSnow = true
		}
	}
	if (hadSnow) {
		emitBins()
	}
}

export function scaleSnowBins(factor: number): void {
	let changed = false
	for (let i = 0; i < SNOW_BIN_COUNT; i++) {
		const prev = snowBins[i]
		if (prev > 0) {
			const next = prev * factor
			snowBins[i] = next < 0.015 ? 0 : next
			if (snowBins[i] !== prev) {
				changed = true
			}
		}
	}
	if (changed) {
		emitBins()
	}
}

export function hasAccumulatedSnow(): boolean {
	return snowBins.some((v) => v > 0.025)
}
