export const SNOW_BIN_COUNT = 64
export const MAX_SNOW_UP_PX = 7.2
export const SNOW_PROFILE_SAMPLES = 16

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

export interface SnowImpactEvent {
	id: number
	u: number
	surfaceYOffset: number
	size: number
	isCrystal: boolean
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
const binListeners = new Set<(bins: number[], immediate?: boolean) => void>()

const profileListeners = new Set<(profile: number[]) => void>()

let nextSpillId = 1
const spillListeners = new Set<(event: SnowSpillEvent) => void>()

let nextImpactId = 1
const impactListeners = new Set<(event: SnowImpactEvent) => void>()

function getBinMaxHeight(i: number): number {
	const edgeDist = Math.min(i, SNOW_BIN_COUNT - 1 - i)
	if (edgeDist === 0) return 0.32
	if (edgeDist === 1) return 0.52
	if (edgeDist === 2) return 0.7
	if (edgeDist === 3) return 0.84
	if (edgeDist === 4) return 0.94
	return 1
}

function buildSurfaceProfile(): number[] {
	const profile: number[] = []
	const lastSample = SNOW_PROFILE_SAMPLES - 1
	const lastBin = SNOW_BIN_COUNT - 1
	for (let s = 0; s < SNOW_PROFILE_SAMPLES; s++) {
		const f = (s / lastSample) * lastBin
		const i0 = Math.floor(f)
		const i1 = Math.min(lastBin, i0 + 1)
		const frac = f - i0
		const h = snowBins[i0] * (1 - frac) + snowBins[i1] * frac
		profile.push(Math.max(0, Math.min(MAX_SNOW_UP_PX, h * MAX_SNOW_UP_PX)))
	}
	return profile
}

function emitBins(immediate = false) {
	const snapshot = [...snowBins]
	for (const listener of binListeners) {
		listener(snapshot, immediate)
	}
	if (profileListeners.size > 0) {
		const profile = buildSurfaceProfile()
		for (const listener of profileListeners) {
			listener(profile)
		}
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

function emitImpact(
	u: number,
	surfaceYOffset: number,
	size: number,
	isCrystal: boolean,
) {
	const event: SnowImpactEvent = {
		id: nextImpactId++,
		u: Math.max(0, Math.min(1, u)),
		surfaceYOffset: Math.max(0, Math.min(MAX_SNOW_UP_PX, surfaceYOffset)),
		size,
		isCrystal,
	}
	for (const listener of impactListeners) {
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
	listener: (bins: number[], immediate?: boolean) => void,
): () => void {
	binListeners.add(listener)
	listener([...snowBins], true)
	return () => {
		binListeners.delete(listener)
	}
}

export function getSnowSurfaceProfile(): number[] {
	return buildSurfaceProfile()
}

export function subscribeSnowSurfaceProfile(
	listener: (profile: number[]) => void,
): () => void {
	profileListeners.add(listener)
	listener(buildSurfaceProfile())
	return () => {
		profileListeners.delete(listener)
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

export function subscribeSnowImpact(
	listener: (event: SnowImpactEvent) => void,
): () => void {
	impactListeners.add(listener)
	return () => {
		impactListeners.delete(listener)
	}
}

export function depositSnowAt(
	u: number,
	amount: number,
	flakeSize = 6,
	isCrystal = false,
): void {
	const clampedU = Math.max(0, Math.min(1, u))
	const pos = clampedU * (SNOW_BIN_COUNT - 1)
	const centerIdx = Math.max(0, Math.min(SNOW_BIN_COUNT - 1, Math.round(pos)))
	const preSurfaceY = snowBins[centerIdx] * MAX_SNOW_UP_PX

	// Tight fine-grained Gaussian deposit (sigma = 1.15 bins across 64 bins)
	const start = Math.max(0, Math.floor(pos) - 3)
	const end = Math.min(SNOW_BIN_COUNT - 1, Math.ceil(pos) + 3)

	for (let i = start; i <= end; i++) {
		const dist = (i - pos) / 1.15
		const weight = Math.exp(-0.5 * dist * dist)
		snowBins[i] = Math.min(1.18, snowBins[i] + amount * weight)
	}

	// Fine angle-of-repose relaxation so slopes stay velvety smooth
	const relaxStart = Math.max(0, Math.floor(pos) - 5)
	const relaxEnd = Math.min(SNOW_BIN_COUNT - 1, Math.ceil(pos) + 5)
	const maxSlope = 0.14
	for (let i = relaxStart; i <= relaxEnd; i++) {
		if (i > 0) {
			const diff = snowBins[i] - snowBins[i - 1]
			if (diff > maxSlope) {
				const transfer = (diff - maxSlope) * 0.26
				snowBins[i] -= transfer
				snowBins[i - 1] = Math.min(1.18, snowBins[i - 1] + transfer)
			}
		}
		if (i < SNOW_BIN_COUNT - 1) {
			const diff = snowBins[i] - snowBins[i + 1]
			if (diff > maxSlope) {
				const transfer = (diff - maxSlope) * 0.26
				snowBins[i] -= transfer
				snowBins[i + 1] = Math.min(1.18, snowBins[i + 1] + transfer)
			}
		}
	}

	// Enforce 5-bin tapered edge ceiling & emit gentle outward spill when shoulder builds up
	let spilled = false
	for (let i = relaxStart; i <= relaxEnd; i++) {
		const cap = getBinMaxHeight(i)
		const isLeftEdge = i <= 5
		const isRightEdge = i >= SNOW_BIN_COUNT - 6
		const overCap = snowBins[i] > cap

		if (overCap) {
			const strength = snowBins[i]
			snowBins[i] = Math.max(0, cap - 0.03)
			if (!spilled && (isLeftEdge || isRightEdge)) {
				emitSpill(isLeftEdge ? 'left' : 'right', i, strength)
				spilled = true
			}
		} else if (!spilled && i >= start && i <= end) {
			if (i <= 4 && snowBins[i] >= 0.26) {
				const strength = snowBins[i]
				snowBins[i] = Math.max(0, snowBins[i] - 0.03)
				emitSpill('left', i, strength)
				spilled = true
			} else if (i >= SNOW_BIN_COUNT - 5 && snowBins[i] >= 0.26) {
				const strength = snowBins[i]
				snowBins[i] = Math.max(0, snowBins[i] - 0.03)
				emitSpill('right', i, strength)
				spilled = true
			}
		}
	}

	emitImpact(clampedU, preSurfaceY, flakeSize, isCrystal)
	emitBins(false)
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
		emitBins(true)
	}
}

export function scaleSnowBins(factor: number): void {
	let changed = false
	for (let i = 0; i < SNOW_BIN_COUNT; i++) {
		const prev = snowBins[i]
		if (prev > 0) {
			const next = prev * factor
			snowBins[i] = next < 0.01 ? 0 : next
			if (snowBins[i] !== prev) {
				changed = true
			}
		}
	}
	if (changed) {
		emitBins(false)
	}
}

export function hasAccumulatedSnow(): boolean {
	return snowBins.some((v) => v > 0.02)
}
