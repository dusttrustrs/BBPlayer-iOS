import ImageThemeColors, {
	type ExtractedPalette,
} from '@bbplayer/image-theme-colors'
import Color from 'color'
import { useEffect, useState } from 'react'

import { resolveCustomBackgroundUri } from '@/lib/theme/customBackground'
import { storage } from '@/utils/mmkv'

const STORAGE_KEY = 'tab_bg_extracted_colors' as const

let memoryCache: Record<string, string> | null = null
const inflightRequests = new Map<string, Promise<string | null>>()

function loadCache(): Record<string, string> {
	if (memoryCache) return memoryCache
	try {
		const raw = storage.getString(STORAGE_KEY)
		if (raw) {
			const parsed = JSON.parse(raw) as unknown
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				memoryCache = { ...(parsed as Record<string, string>) }
				return memoryCache
			}
		}
	} catch {
		// ignore malformed cache
	}
	memoryCache = {}
	return memoryCache
}

function saveCacheEntry(cacheKey: string, hex: string) {
	const cache = loadCache()
	cache[cacheKey] = hex
	try {
		// Keep cache compact (at most 16 recent background entries)
		const entries = Object.entries(cache)
		const trimmed =
			entries.length > 16 ? Object.fromEntries(entries.slice(-16)) : cache
		memoryCache = trimmed
		storage.set(STORAGE_KEY, JSON.stringify(trimmed))
	} catch {
		// ignore storage write failure
	}
}

function pickPrimaryFromPalette(
	palette: ExtractedPalette | null,
): string | null {
	if (!palette) return null

	const candidates = [
		palette.vibrant?.hex,
		palette.lightVibrant?.hex,
		palette.dominant?.hex,
		palette.darkVibrant?.hex,
		palette.muted?.hex,
		...(palette.swatches ?? []).slice(0, 6).map((s) => s.hex),
	].filter((hex): hex is string => Boolean(hex && hex.trim()))

	// Prefer a swatch that has real color saturation and isn't nearly pure black or pure white
	for (const hex of candidates) {
		try {
			const c = Color(hex)
			const l = c.lightness()
			const s = c.saturationl()
			if (s >= 18 && l >= 18 && l <= 86) {
				return c.hex().toUpperCase()
			}
		} catch {
			// skip invalid hex
		}
	}

	// Fallback to the first valid hex
	for (const hex of candidates) {
		try {
			return Color(hex).hex().toUpperCase()
		} catch {
			// skip
		}
	}

	return null
}

/**
 * 异步提取指定主页背景图片的主色调并持久化缓存。
 */
export async function extractTabBackgroundPrimaryColor(
	savedValue: string,
): Promise<string | null> {
	const cacheKey = savedValue.trim()
	if (!cacheKey) return null

	const cached = loadCache()[cacheKey]
	if (cached) return cached

	const existing = inflightRequests.get(cacheKey)
	if (existing) return existing

	const uri = resolveCustomBackgroundUri(cacheKey)
	if (!uri) return null

	const promise = ImageThemeColors.extractThemeColorAsync(uri)
		.then((palette) => {
			const picked = pickPrimaryFromPalette(palette)
			if (picked) {
				saveCacheEntry(cacheKey, picked)
			}
			return picked
		})
		.catch(() => null)
		.finally(() => {
			inflightRequests.delete(cacheKey)
		})

	inflightRequests.set(cacheKey, promise)
	return promise
}

/**
 * React hook: 根据已保存的自定义背景文件名同步读取缓存或异步提取主色调。
 */
export function useExtractedBackgroundThemeColor(
	savedValue: string | null | undefined,
	enabled: boolean,
): string | null {
	const normalized = savedValue?.trim() ?? ''
	const cachedHex =
		enabled && normalized ? (loadCache()[normalized] ?? null) : null

	const [extracted, setExtracted] = useState<{
		key: string
		hex: string | null
	}>(() => ({ key: normalized, hex: cachedHex }))

	useEffect(() => {
		if (!enabled || !normalized) return
		if (loadCache()[normalized]) return

		let cancelled = false
		void extractTabBackgroundPrimaryColor(normalized).then((hex) => {
			if (!cancelled) {
				setExtracted({ key: normalized, hex })
			}
		})

		return () => {
			cancelled = true
		}
	}, [enabled, normalized])

	if (!enabled || !normalized) return null
	if (cachedHex) return cachedHex
	return extracted.key === normalized ? extracted.hex : null
}
