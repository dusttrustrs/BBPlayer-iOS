export const NEWYEAR_BAR_BIN_COUNT = 32
export const NEWYEAR_MAX_SETTLED_PIECES = 42
export const NEWYEAR_MAX_STACK_PX = 5.5

export type NewYearPieceKind = 'plum' | 'petal' | 'gold'

export interface NewYearBarRect {
	active: boolean
	left: number
	right: number
	top: number
}

export interface NewYearSettledPiece {
	id: number
	u: number
	stackY: number
	size: number
	rotDeg: number
	kind: NewYearPieceKind
	colorVariant: 0 | 1 | 2
}

export interface NewYearImpactEvent {
	id: number
	u: number
	stackY: number
	size: number
	kind: NewYearPieceKind
}

export interface NewYearSpillEvent {
	id: number
	side: 'left' | 'right'
	u: number
	kind: NewYearPieceKind
	colorVariant: 0 | 1 | 2
}

const DEFAULT_BAR_RECT: NewYearBarRect = {
	active: false,
	left: 0,
	right: 0,
	top: 0,
}

let currentBarRect: NewYearBarRect = { ...DEFAULT_BAR_RECT }
const rectListeners = new Set<(rect: NewYearBarRect) => void>()

let settledPieces: NewYearSettledPiece[] = []
let heightBins: number[] = Array.from(
	{ length: NEWYEAR_BAR_BIN_COUNT },
	() => 0,
)
const pieceListeners = new Set<(pieces: NewYearSettledPiece[]) => void>()

let nextPieceId = 1
let nextImpactId = 1
let nextSpillId = 1
const impactListeners = new Set<(event: NewYearImpactEvent) => void>()
const spillListeners = new Set<(event: NewYearSpillEvent) => void>()

function emitPieces() {
	const snapshot = [...settledPieces]
	for (const listener of pieceListeners) {
		listener(snapshot)
	}
}

function emitImpact(
	u: number,
	stackY: number,
	size: number,
	kind: NewYearPieceKind,
) {
	const event: NewYearImpactEvent = {
		id: nextImpactId++,
		u: Math.max(0, Math.min(1, u)),
		stackY: Math.max(0, Math.min(NEWYEAR_MAX_STACK_PX, stackY)),
		size,
		kind,
	}
	for (const listener of impactListeners) {
		listener(event)
	}
}

function emitSpill(
	side: 'left' | 'right',
	u: number,
	kind: NewYearPieceKind,
	colorVariant: 0 | 1 | 2,
) {
	const event: NewYearSpillEvent = {
		id: nextSpillId++,
		side,
		u: Math.max(0, Math.min(1, u)),
		kind,
		colorVariant,
	}
	for (const listener of spillListeners) {
		listener(event)
	}
}

function rebuildHeightBinsFromPieces() {
	const bins = Array.from({ length: NEWYEAR_BAR_BIN_COUNT }, () => 0)
	for (const p of settledPieces) {
		const idx = Math.max(
			0,
			Math.min(
				NEWYEAR_BAR_BIN_COUNT - 1,
				Math.round(p.u * (NEWYEAR_BAR_BIN_COUNT - 1)),
			),
		)
		const h = Math.min(NEWYEAR_MAX_STACK_PX, p.stackY + p.size * 0.24)
		if (h > bins[idx]) {
			bins[idx] = h
		}
	}
	heightBins = bins
}

export function updateNewYearBarRect(rect: NewYearBarRect): void {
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

export function getNewYearBarRect(): NewYearBarRect {
	return currentBarRect
}

export function subscribeNewYearBarRect(
	listener: (rect: NewYearBarRect) => void,
): () => void {
	rectListeners.add(listener)
	listener(currentBarRect)
	return () => {
		rectListeners.delete(listener)
	}
}

export function getNewYearPieces(): NewYearSettledPiece[] {
	return [...settledPieces]
}

export function subscribeNewYearPieces(
	listener: (pieces: NewYearSettledPiece[]) => void,
): () => void {
	pieceListeners.add(listener)
	listener([...settledPieces])
	return () => {
		pieceListeners.delete(listener)
	}
}

export function subscribeNewYearImpact(
	listener: (event: NewYearImpactEvent) => void,
): () => void {
	impactListeners.add(listener)
	return () => {
		impactListeners.delete(listener)
	}
}

export function subscribeNewYearSpill(
	listener: (event: NewYearSpillEvent) => void,
): () => void {
	spillListeners.add(listener)
	return () => {
		spillListeners.delete(listener)
	}
}

export function depositNewYearPieceAt(
	u: number,
	kind: NewYearPieceKind,
	size: number,
): void {
	const clampedU = Math.max(0.01, Math.min(0.99, u))
	const pos = clampedU * (NEWYEAR_BAR_BIN_COUNT - 1)
	const idx = Math.max(0, Math.min(NEWYEAR_BAR_BIN_COUNT - 1, Math.round(pos)))
	const id = nextPieceId++
	const colorVariant = (id % 3) as 0 | 1 | 2
	const curH = heightBins[idx] ?? 0
	const edgeDist = Math.min(idx, NEWYEAR_BAR_BIN_COUNT - 1 - idx)
	const maxCap =
		edgeDist <= 1
			? NEWYEAR_MAX_STACK_PX * 0.45
			: edgeDist <= 3
				? NEWYEAR_MAX_STACK_PX * 0.72
				: NEWYEAR_MAX_STACK_PX

	// If edge bin is already full, gracefully flutter the petal off the side
	if (edgeDist <= 2 && curH >= maxCap) {
		emitSpill(idx <= 2 ? 'left' : 'right', clampedU, kind, colorVariant)
		emitImpact(clampedU, curH, size, kind)
		return
	}

	const nextStackY = Math.min(maxCap, curH)
	const bump = kind === 'plum' ? 1.45 : kind === 'petal' ? 0.95 : 0.75
	heightBins[idx] = Math.min(maxCap, curH + bump)
	if (idx > 0) {
		heightBins[idx - 1] = Math.min(
			NEWYEAR_MAX_STACK_PX,
			Math.max(heightBins[idx - 1] ?? 0, heightBins[idx] * 0.55),
		)
	}
	if (idx < NEWYEAR_BAR_BIN_COUNT - 1) {
		heightBins[idx + 1] = Math.min(
			NEWYEAR_MAX_STACK_PX,
			Math.max(heightBins[idx + 1] ?? 0, heightBins[idx] * 0.55),
		)
	}

	const rotSeed = ((id * 73 + Math.round(clampedU * 97)) % 360) - 180
	const settledSize =
		kind === 'plum'
			? Math.max(7.5, Math.min(11, size * 0.95))
			: kind === 'petal'
				? Math.max(5.5, Math.min(8.5, size * 0.9))
				: Math.max(4.5, Math.min(7, size * 0.85))

	const piece: NewYearSettledPiece = {
		id,
		u: clampedU,
		stackY: nextStackY,
		size: settledSize,
		rotDeg: rotSeed,
		kind,
		colorVariant,
	}

	if (settledPieces.length >= NEWYEAR_MAX_SETTLED_PIECES) {
		const evicted = settledPieces[0]
		settledPieces = [...settledPieces.slice(1), piece]
		if (evicted && (evicted.u < 0.14 || evicted.u > 0.86)) {
			emitSpill(
				evicted.u < 0.5 ? 'left' : 'right',
				evicted.u,
				evicted.kind,
				evicted.colorVariant,
			)
		}
		rebuildHeightBinsFromPieces()
	} else {
		settledPieces = [...settledPieces, piece]
	}

	emitImpact(clampedU, nextStackY, settledSize, kind)
	emitPieces()
}

export function clearNewYearPieces(): void {
	if (settledPieces.length === 0) return
	settledPieces = []
	heightBins = Array.from({ length: NEWYEAR_BAR_BIN_COUNT }, () => 0)
	emitPieces()
}

export function trimNewYearPieces(keepRatio: number): void {
	if (settledPieces.length === 0) return
	const keepCount = Math.floor(settledPieces.length * Math.max(0, keepRatio))
	if (keepCount <= 0) {
		clearNewYearPieces()
		return
	}
	settledPieces = settledPieces.slice(settledPieces.length - keepCount)
	rebuildHeightBinsFromPieces()
	emitPieces()
}

export function hasAccumulatedNewYearPieces(): boolean {
	return settledPieces.length > 0
}
