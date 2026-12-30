import type { ExtractedPalette } from '@bbplayer/image-theme-colors'

const PALETTE_CACHE_LIMIT = 8
const paletteCache = new Map<string, ExtractedPalette>()

export function readCachedPalette(key: string): ExtractedPalette | undefined {
	if (!key) return undefined
	const cached = paletteCache.get(key)
	if (!cached) return undefined
	paletteCache.delete(key)
	paletteCache.set(key, cached)
	return cached
}

export function writeCachedPalette(
	key: string,
	palette: ExtractedPalette,
): void {
	if (!key) return
	paletteCache.delete(key)
	paletteCache.set(key, palette)
	const oldest = paletteCache.keys().next()
	if (paletteCache.size > PALETTE_CACHE_LIMIT && !oldest.done) {
		paletteCache.delete(oldest.value)
	}
}
