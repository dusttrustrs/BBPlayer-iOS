import ImageThemeColors, {
	type ExtractedPalette,
} from '@bbplayer/image-theme-colors'
import Color from 'color'
import { useEffect, useSyncExternalStore } from 'react'

import type { HomeTabKey } from '@/components/navigation/TabCustomBackground'
import { resolveCustomBackgroundUri } from '@/lib/theme/customBackground'
import type { Settings } from '@/types/core/appStore'
import { storage } from '@/utils/mmkv'

const STORAGE_KEY = 'tab_bg_extracted_colors' as const

let cacheSnapshot: Record<string, string> | null = null
const inflightRequests = new Map<string, Promise<string | null>>()
const listeners = new Set<() => void>()

function emitChange() {
	for (const listener of listeners) {
		listener()
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

function loadCacheSnapshot(): Record<string, string> {
	if (cacheSnapshot !== null) return cacheSnapshot
	try {
		const raw = storage.getString(STORAGE_KEY)
		if (raw) {
			const parsed = JSON.parse(raw) as unknown
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				cacheSnapshot = { ...(parsed as Record<string, string>) }
				return cacheSnapshot
			}
		}
	} catch {
		// ignore malformed cache
	}
	cacheSnapshot = {}
	return cacheSnapshot
}

function saveCacheEntry(cacheKey: string, hex: string) {
	const current = loadCacheSnapshot()
	if (current[cacheKey] === hex) return
	const next = { ...current, [cacheKey]: hex }
	const entries = Object.entries(next)
	cacheSnapshot =
		entries.length > 16 ? Object.fromEntries(entries.slice(-16)) : next
	try {
		storage.set(STORAGE_KEY, JSON.stringify(cacheSnapshot))
	} catch {
		// ignore storage write failure
	}
	emitChange()
}

/**
 * 统一读取指定主页面（「搜索」「音乐库」「我的」）生效的自定义背景图文件名，
 * 兼容独立主页背景与统一主页背景两种模式。
 */
export function getTabSavedBackground(
	settings: Pick<
		Settings,
		| 'customBackgroundSeparateTabs'
		| 'customBackgroundSearch'
		| 'customBackgroundLibrary'
		| 'customBackgroundMy'
	>,
	tab: HomeTabKey | null | undefined,
): string | null | undefined {
	if (!tab) return null
	if (settings.customBackgroundSeparateTabs === false) {
		return settings.customBackgroundSearch
	}
	if (tab === 'search') return settings.customBackgroundSearch
	if (tab === 'library') return settings.customBackgroundLibrary
	return settings.customBackgroundMy
}

/**
 * 将底部导航路由名归一化为主页 tab 键。
 */
export function resolveHomeTabFromRouteName(
	routeName: string | undefined,
): HomeTabKey {
	if (!routeName) return 'search'
	if (routeName.includes('library')) return 'library'
	if (routeName === 'my' || routeName.endsWith('/my')) return 'my'
	return 'search'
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
 * 异步提取指定主页背景图片的主色调并持久化缓存，同时通知所有订阅组件实时刷新。
 */
export async function extractTabBackgroundPrimaryColor(
	savedValue: string,
): Promise<string | null> {
	const cacheKey = savedValue.trim()
	if (!cacheKey) return null

	const cached = loadCacheSnapshot()[cacheKey]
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
 * React hook: 基于 useSyncExternalStore 响应式订阅背景图主色调缓存，
 * 彻底避免 React Compiler 缓存或并发提取竞态导致底栏/悬浮栏漏刷新的问题。
 */
export function useExtractedBackgroundThemeColor(
	savedValue: string | null | undefined,
	enabled: boolean,
): string | null {
	const cache = useSyncExternalStore(
		subscribe,
		loadCacheSnapshot,
		loadCacheSnapshot,
	)
	const normalized = savedValue?.trim() ?? ''
	const cachedHex = enabled && normalized ? (cache[normalized] ?? null) : null

	useEffect(() => {
		if (!enabled || !normalized || cachedHex) return
		void extractTabBackgroundPrimaryColor(normalized)
	}, [enabled, normalized, cachedHex])

	return cachedHex
}
