import {
	fetchBilibiliDanmaku,
	type BilibiliDanmakuItem,
} from '@bbplayer/orpheus'
import { useEffect, useRef, useState } from 'react'

import log from '@/utils/log'

const logger = log.extend('Player.Danmaku')
const MAX_CACHE_ENTRIES = 16

const danmakuCache = new Map<number, BilibiliDanmakuItem[]>()
const inFlightDanmaku = new Map<number, Promise<BilibiliDanmakuItem[]>>()

function readCachedDanmaku(cid: number): BilibiliDanmakuItem[] | null {
	const entry = danmakuCache.get(cid)
	if (!entry) return null
	danmakuCache.delete(cid)
	danmakuCache.set(cid, entry)
	return entry
}

function writeCachedDanmaku(cid: number, items: BilibiliDanmakuItem[]): void {
	danmakuCache.delete(cid)
	danmakuCache.set(cid, items)
	while (danmakuCache.size > MAX_CACHE_ENTRIES) {
		const oldest = danmakuCache.keys().next().value
		if (oldest === undefined) break
		danmakuCache.delete(oldest)
	}
}

function loadDanmakuCached(
	cid: number,
	headers: Record<string, string>,
): Promise<BilibiliDanmakuItem[]> {
	const cached = readCachedDanmaku(cid)
	if (cached) return Promise.resolve(cached)

	const existing = inFlightDanmaku.get(cid)
	if (existing) return existing

	const promise = fetchBilibiliDanmaku(cid, headers)
		.then((items) => {
			writeCachedDanmaku(cid, items)
			return items
		})
		.catch((err: unknown) => {
			logger.warning('拉取 B 站弹幕失败', { cid, error: String(err) })
			return []
		})
	inFlightDanmaku.set(cid, promise)
	void promise.finally(() => {
		if (inFlightDanmaku.get(cid) === promise) {
			inFlightDanmaku.delete(cid)
		}
	})
	return promise
}

export function useVideoDanmaku({
	cid,
	enabled,
	headers,
}: {
	cid: number | null
	enabled: boolean
	headers: Record<string, string>
}): { items: BilibiliDanmakuItem[]; loading: boolean } {
	const [items, setItems] = useState<BilibiliDanmakuItem[]>([])
	const [loading, setLoading] = useState(false)
	const reqIdRef = useRef(0)

	useEffect(() => {
		if (!enabled || !cid || cid <= 0) {
			reqIdRef.current += 1
			setItems([])
			setLoading(false)
			return
		}

		const cached = readCachedDanmaku(cid)
		if (cached) {
			setItems(cached)
			setLoading(false)
			return
		}

		const reqId = ++reqIdRef.current
		setLoading(true)
		setItems([])
		void loadDanmakuCached(cid, headers).then((nextItems) => {
			if (reqIdRef.current !== reqId) return
			setItems(nextItems)
			setLoading(false)
		})
	}, [cid, enabled, headers])

	return { items, loading }
}
