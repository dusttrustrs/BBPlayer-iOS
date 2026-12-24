import { useSyncExternalStore } from 'react'

import { videoDataQueryKeys } from '@/hooks/queries/bilibili/video'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { queryClient } from '@/lib/config/queryClient'
import type { BilibiliMultipageVideo } from '@/types/apis/bilibili'
import { storage } from '@/utils/mmkv'

const STORAGE_KEY = 'bilibili_multipage_meta_v1'
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_CACHE_ENTRIES = 2000
const PROBE_CONCURRENCY = 3

interface CachedMultiPageEntry {
	count: number
	updatedAt: number
}

type PersistedMultiPageMap = Record<string, CachedMultiPageEntry>

const pagesMemoryCache = new Map<string, BilibiliMultipageVideo[]>()
const inflightPageListRequests = new Map<
	string,
	Promise<BilibiliMultipageVideo[] | null>
>()
const probingBvids = new Set<string>()
const listeners = new Set<() => void>()

let persistedCache: PersistedMultiPageMap | null = null
let countSnapshot: Record<string, number> = {}

function ensureLoaded(): PersistedMultiPageMap {
	if (persistedCache !== null) return persistedCache
	try {
		const raw = storage.getString(STORAGE_KEY)
		if (raw) {
			const parsed = JSON.parse(raw) as unknown
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				const now = Date.now()
				const next: PersistedMultiPageMap = {}
				const nextCounts: Record<string, number> = {}
				for (const [bvid, entry] of Object.entries(parsed)) {
					if (
						entry &&
						typeof entry === 'object' &&
						typeof (entry as CachedMultiPageEntry).count === 'number' &&
						typeof (entry as CachedMultiPageEntry).updatedAt === 'number' &&
						now - (entry as CachedMultiPageEntry).updatedAt < CACHE_TTL_MS
					) {
						next[bvid] = entry as CachedMultiPageEntry
						nextCounts[bvid] = (entry as CachedMultiPageEntry).count
					}
				}
				persistedCache = next
				countSnapshot = nextCounts
				return persistedCache
			}
		}
	} catch {
		// ignore corrupted cache
	}
	persistedCache = {}
	countSnapshot = {}
	return persistedCache
}

function pruneAndFlush(map: PersistedMultiPageMap) {
	const keys = Object.keys(map)
	if (keys.length > MAX_CACHE_ENTRIES) {
		const sorted = keys.sort((a, b) => map[a].updatedAt - map[b].updatedAt)
		const toRemove = keys.length - MAX_CACHE_ENTRIES
		for (let i = 0; i < toRemove; i++) {
			delete map[sorted[i]]
		}
	}
	const nextCounts: Record<string, number> = {}
	for (const [bvid, entry] of Object.entries(map)) {
		nextCounts[bvid] = entry.count
	}
	countSnapshot = nextCounts
	try {
		storage.set(STORAGE_KEY, JSON.stringify(map))
	} catch {
		// ignore storage quota errors
	}
	for (const listener of listeners) {
		listener()
	}
}

export function subscribeMultiPageCache(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function getMultiPageCountSnapshot(): Record<string, number> {
	ensureLoaded()
	return countSnapshot
}

export function useMultiPageCountMap(): Record<string, number> {
	return useSyncExternalStore(
		subscribeMultiPageCache,
		getMultiPageCountSnapshot,
		getMultiPageCountSnapshot,
	)
}

export function getCachedMultiPageCount(bvid: string): number | undefined {
	const map = ensureLoaded()
	const entry = map[bvid]
	if (!entry) return undefined
	if (Date.now() - entry.updatedAt >= CACHE_TTL_MS) return undefined
	return entry.count
}

export function recordMultiPageCount(bvid: string, count: number): void {
	if (!bvid || !Number.isFinite(count) || count < 1) return
	const map = ensureLoaded()
	const existing = map[bvid]
	const now = Date.now()
	if (
		existing &&
		existing.count === count &&
		now - existing.updatedAt < CACHE_TTL_MS / 2
	) {
		return
	}
	map[bvid] = { count, updatedAt: now }
	pruneAndFlush(map)
}

export function recordMultiPageCountsBatch(
	entries: Array<{ bvid: string; count: number }>,
): void {
	if (entries.length === 0) return
	const map = ensureLoaded()
	const now = Date.now()
	let changed = false
	for (const { bvid, count } of entries) {
		if (!bvid || !Number.isFinite(count) || count < 1) continue
		const existing = map[bvid]
		if (
			existing &&
			existing.count === count &&
			now - existing.updatedAt < CACHE_TTL_MS / 2
		) {
			continue
		}
		map[bvid] = { count, updatedAt: now }
		changed = true
	}
	if (changed) {
		pruneAndFlush(map)
	}
}

export function recordMultiPageList(
	bvid: string,
	pages: BilibiliMultipageVideo[],
): void {
	if (!bvid || pages.length === 0) return
	pagesMemoryCache.set(bvid, pages)
	queryClient.setQueryData(videoDataQueryKeys.getMultiPageList(bvid), pages)
	recordMultiPageCount(bvid, pages.length)
}

export function getCachedMultiPageListSync(
	bvid: string,
): BilibiliMultipageVideo[] | undefined {
	const mem = pagesMemoryCache.get(bvid)
	if (mem && mem.length > 0) return mem
	const rq = queryClient.getQueryData<BilibiliMultipageVideo[]>(
		videoDataQueryKeys.getMultiPageList(bvid),
	)
	if (rq && rq.length > 0) {
		pagesMemoryCache.set(bvid, rq)
		return rq
	}
	return undefined
}

export async function getCachedOrFetchMultiPageList(
	bvid: string,
): Promise<BilibiliMultipageVideo[] | null> {
	if (!bvid) return null
	const cached = getCachedMultiPageListSync(bvid)
	if (cached) return cached

	const existingPromise = inflightPageListRequests.get(bvid)
	if (existingPromise) return existingPromise

	const promise = (async () => {
		try {
			const res = await bilibiliApi.getPageList({ bvid })
			if (res.isErr()) return null
			const pages = res.value
			if (pages.length > 0) {
				recordMultiPageList(bvid, pages)
			}
			return pages
		} catch {
			return null
		} finally {
			inflightPageListRequests.delete(bvid)
		}
	})()

	inflightPageListRequests.set(bvid, promise)
	return promise
}

export function probeMultiPageCounts(
	bvids: string[],
	signal?: AbortSignal,
): void {
	if (bvids.length === 0 || signal?.aborted) return
	const map = ensureLoaded()
	const now = Date.now()
	const toProbe: string[] = []
	const seen = new Set<string>()
	for (const bvid of bvids) {
		if (!bvid || seen.has(bvid) || probingBvids.has(bvid)) continue
		seen.add(bvid)
		const existing = map[bvid]
		if (existing && now - existing.updatedAt < CACHE_TTL_MS) continue
		toProbe.push(bvid)
	}
	if (toProbe.length === 0) return

	for (const bvid of toProbe) probingBvids.add(bvid)

	let cursor = 0
	const discovered: Array<{ bvid: string; count: number }> = []

	const worker = async () => {
		while (cursor < toProbe.length) {
			if (signal?.aborted) break
			const bvid = toProbe[cursor++]
			try {
				const res = await bilibiliApi.getPageList({ bvid, signal })
				if (res.isOk() && res.value.length > 0) {
					pagesMemoryCache.set(bvid, res.value)
					queryClient.setQueryData(
						videoDataQueryKeys.getMultiPageList(bvid),
						res.value,
					)
					discovered.push({ bvid, count: res.value.length })
				}
			} catch {
				// ignore individual probe failures
			} finally {
				probingBvids.delete(bvid)
			}
		}
	}

	const workers = Array.from(
		{ length: Math.min(PROBE_CONCURRENCY, toProbe.length) },
		() => worker(),
	)
	void Promise.all(workers)
		.then(() => {
			if (discovered.length > 0) {
				recordMultiPageCountsBatch(discovered)
			}
		})
		.finally(() => {
			for (const bvid of toProbe) {
				probingBvids.delete(bvid)
			}
		})
}
