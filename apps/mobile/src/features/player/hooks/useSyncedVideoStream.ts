import {
	Orpheus,
	prewarmSyncedVideo,
	type BilibiliCdnPreference,
} from '@bbplayer/orpheus'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'

import { useAppStore, serializeCookieObject } from '@/hooks/stores/useAppStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { BILIBILI_WEB_USER_AGENT } from '@/lib/api/bilibili/client'
import type {
	BilibiliVideoDashItem,
	BilibiliVideoStreamResponse,
} from '@/types/apis/bilibili'
import type { Track } from '@/types/core/media'
import log from '@/utils/log'

const logger = log.extend('Player.SyncedVideo')

export interface VideoQualityCandidate {
	qn: number
	label: string
	width: number
	height: number
	urls: string[]
	isProgressive: boolean
	codecs: string
	isHevc: boolean
	indexRangeEnd?: number
	avcFallback?: {
		urls: string[]
		codecs: string
		indexRangeEnd?: number
	}
}

interface CachedVideoStream {
	cid: number
	candidates: VideoQualityCandidate[]
	expiresAt: number
}

const MAX_CACHE_ENTRIES = 24
const DEFAULT_CACHE_TTL_MS = 40 * 60 * 1000
const streamCache = new Map<string, CachedVideoStream>()
const inFlightResolves = new Map<string, Promise<CachedVideoStream>>()

const QUALITY_LABELS: Record<number, string> = {
	127: '8K',
	126: '杜比视界',
	125: 'HDR',
	120: '4K',
	116: '1080P60',
	112: '1080P+',
	80: '1080P',
	74: '720P60',
	64: '720P',
	32: '480P',
	16: '360P',
}

const MAX_AUTO_QN = 116 // 上限 1080P60，兼顾移动端硬解与流量

function qualityLabel(qn: number, height: number): string {
	return QUALITY_LABELS[qn] ?? (height > 0 ? `${height}P` : `${qn}P`)
}

function hashCookie(cookie: string): string {
	if (!cookie) return 'guest'
	let h = 5381
	for (let i = 0; i < cookie.length; i++) {
		h = (h * 33) ^ cookie.charCodeAt(i)
	}
	return (h >>> 0).toString(36)
}

function buildCacheKey(
	bvid: string,
	cid: number | undefined,
	cookieHash: string,
): string {
	return `${bvid}::${typeof cid === 'number' && cid > 0 ? cid : 'auto'}::${cookieHash}`
}

function extractUrlDeadlineMs(url: string | undefined): number | null {
	if (!url) return null
	try {
		const raw = new URL(url).searchParams.get('deadline')
		if (!raw) return null
		const sec = Number(raw)
		if (Number.isFinite(sec) && sec > 1_000_000_000) {
			return sec * 1000 - 60_000
		}
		return null
	} catch {
		return null
	}
}

function parseIndexRangeEnd(item: BilibiliVideoDashItem): number | undefined {
	const raw =
		item.segment_base?.index_range ?? item.SegmentBase?.indexRange ?? ''
	if (!raw) return undefined
	const parts = raw.split('-')
	const end = Number(parts[1])
	return Number.isFinite(end) && end > 0 ? Math.floor(end) : undefined
}

function readCachedStream(key: string): CachedVideoStream | null {
	const entry = streamCache.get(key)
	if (!entry) return null
	if (entry.expiresAt <= Date.now()) {
		streamCache.delete(key)
		return null
	}
	streamCache.delete(key)
	streamCache.set(key, entry)
	return entry
}

function writeCachedStream(key: string, entry: CachedVideoStream): void {
	streamCache.delete(key)
	streamCache.set(key, entry)
	while (streamCache.size > MAX_CACHE_ENTRIES) {
		const oldestKey = streamCache.keys().next().value
		if (oldestKey === undefined) break
		streamCache.delete(oldestKey)
	}
}

function isMcdnUrl(url: string): boolean {
	try {
		const parsed = new URL(url)
		const host = parsed.hostname.toLowerCase()
		if (parsed.searchParams.get('os') === 'mcdn') return true
		if (/(^|\.)mcdn\.bilivideo\.(com|cn|net)$/.test(host)) return true
		if (
			/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) &&
			/^\/v\d+\/resource(?:\/.*)?$/.test(parsed.pathname)
		) {
			return true
		}
		return false
	} catch {
		return false
	}
}

function matchesCdnPreference(
	url: string,
	preference: BilibiliCdnPreference,
): boolean {
	if (preference === 'auto') return false
	try {
		const host = new URL(url).hostname.toLowerCase()
		switch (preference) {
			case 'akamai':
				return host === 'upos-hz-mirrorakam.akamaized.net'
			case 'ali':
				return (
					host.endsWith('.bilivideo.com') &&
					host.startsWith('upos-sz-mirrorali')
				)
			case 'tencent':
				return (
					host.endsWith('.bilivideo.com') &&
					(host.startsWith('upos-sz-mirrorcos') ||
						host === 'upos-tf-all-tx.bilivideo.com')
				)
			case 'huawei':
				return (
					host.endsWith('.bilivideo.com') &&
					(host.startsWith('upos-sz-mirrorhw') ||
						host.startsWith('upos-sz-mirror08') ||
						host === 'upos-tf-all-hw.bilivideo.com')
				)
			default:
				return false
		}
	} catch {
		return false
	}
}

function sortCandidateUrls(
	primary: string | undefined,
	backups: string[] | null | undefined,
): string[] {
	const raw = [primary, ...(backups ?? [])].filter(
		(u): u is string => typeof u === 'string' && u.trim().length > 0,
	)
	const unique: string[] = []
	const seen = new Set<string>()
	for (const url of raw) {
		if (seen.has(url)) continue
		seen.add(url)
		unique.push(url)
	}
	if (unique.length <= 1) return unique

	let preference: BilibiliCdnPreference = 'auto'
	try {
		preference = Orpheus.preferredBilibiliCdn ?? 'auto'
	} catch {
		preference = 'auto'
	}

	const regular = unique.filter((u) => !isMcdnUrl(u))
	const mcdn = unique.filter((u) => isMcdnUrl(u))
	const preferred =
		preference === 'auto'
			? []
			: regular.filter((u) => matchesCdnPreference(u, preference))
	const restRegular =
		preference === 'auto'
			? regular
			: regular.filter((u) => !matchesCdnPreference(u, preference))
	return [...preferred, ...restRegular, ...mcdn]
}

function isUnsupportedCodec(item: BilibiliVideoDashItem): boolean {
	const codec = (item.codecs ?? '').toLowerCase()
	return item.codecid === 13 || codec.startsWith('av01')
}

function isAvcCodec(item: BilibiliVideoDashItem): boolean {
	const codec = (item.codecs ?? '').toLowerCase()
	return item.codecid === 7 || codec.startsWith('avc')
}

function isHevcCodec(item: BilibiliVideoDashItem): boolean {
	const codec = (item.codecs ?? '').toLowerCase()
	return (
		item.codecid === 12 || codec.startsWith('hvc1') || codec.startsWith('hev1')
	)
}

interface ParsedVariant {
	item: BilibiliVideoDashItem
	urls: string[]
	codecs: string
	indexRangeEnd?: number
	bandwidth: number
}

function pickLowerBandwidth(
	current: ParsedVariant | undefined,
	next: ParsedVariant,
): ParsedVariant {
	if (!current) return next
	if (next.bandwidth > 0 && current.bandwidth === 0) return next
	if (current.bandwidth > 0 && next.bandwidth === 0) return current
	return next.bandwidth < current.bandwidth ? next : current
}

/**
 * 参考 BiliMusic-Desktop select_video_for_platform 策略：
 * - iOS 优先硬解码率更低、首帧更快的 HEVC (hvc1)，同时保留同清晰度 AVC 作为故障回退
 * - 同编码内优先较低有效码率，缩短开播缓冲时间
 */
function parseDashCandidates(
	response: BilibiliVideoStreamResponse,
): VideoQualityCandidate[] {
	const videoItems = response.dash?.video ?? []
	const preferHevc = Platform.OS === 'ios'
	const byQn = new Map<
		number,
		{ hevc?: ParsedVariant; avc?: ParsedVariant; other?: ParsedVariant }
	>()

	for (const item of videoItems) {
		if (isUnsupportedCodec(item)) continue
		if (item.id > MAX_AUTO_QN) continue
		const urls = sortCandidateUrls(
			item.baseUrl ?? item.base_url,
			item.backupUrl ?? item.backup_url,
		)
		if (urls.length === 0) continue

		const variant: ParsedVariant = {
			item,
			urls,
			codecs: item.codecs ?? '',
			indexRangeEnd: parseIndexRangeEnd(item),
			bandwidth: item.bandwidth ?? 0,
		}
		const bucket = byQn.get(item.id) ?? {}
		if (isHevcCodec(item)) {
			bucket.hevc = pickLowerBandwidth(bucket.hevc, variant)
		} else if (isAvcCodec(item)) {
			bucket.avc = pickLowerBandwidth(bucket.avc, variant)
		} else {
			bucket.other = pickLowerBandwidth(bucket.other, variant)
		}
		byQn.set(item.id, bucket)
	}

	return Array.from(byQn.entries())
		.map(([qn, bucket]): VideoQualityCandidate => {
			const primary = preferHevc
				? (bucket.hevc ?? bucket.avc ?? bucket.other)!
				: (bucket.avc ?? bucket.hevc ?? bucket.other)!
			const isHevc = primary === bucket.hevc
			const avcFallback =
				isHevc && bucket.avc
					? {
							urls: bucket.avc.urls,
							codecs: bucket.avc.codecs,
							indexRangeEnd: bucket.avc.indexRangeEnd,
						}
					: undefined

			return {
				qn,
				label: qualityLabel(qn, primary.item.height ?? 0),
				width: primary.item.width ?? 0,
				height: primary.item.height ?? 0,
				urls: primary.urls,
				isProgressive: false,
				codecs: primary.codecs,
				isHevc,
				indexRangeEnd: primary.indexRangeEnd,
				avcFallback,
			}
		})
		.sort((a, b) => b.qn - a.qn)
}

function parseProgressiveCandidates(
	response: BilibiliVideoStreamResponse,
	fallbackQn: number,
): VideoQualityCandidate[] {
	const durl = response.durl?.[0]
	if (!durl) return []
	const urls = sortCandidateUrls(durl.url, durl.backup_url)
	if (urls.length === 0) return []
	const qn = response.quality ?? fallbackQn
	return [
		{
			qn,
			label: qualityLabel(qn, 0),
			width: 0,
			height: 0,
			urls,
			isProgressive: true,
			codecs: '',
			isHevc: false,
		},
	]
}

function pickBestCandidate(
	candidates: VideoQualityCandidate[],
	preferredQn: number,
): VideoQualityCandidate | null {
	if (candidates.length === 0) return null
	const exact = candidates.find((c) => c.qn === preferredQn)
	if (exact) return exact
	const lowerOrEqual = candidates.find((c) => c.qn <= preferredQn)
	return lowerOrEqual ?? candidates[candidates.length - 1]
}

function buildHeaders(cookieString: string): Record<string, string> {
	const result: Record<string, string> = {
		Referer: 'https://www.bilibili.com/',
		'User-Agent': BILIBILI_WEB_USER_AGENT,
	}
	if (cookieString) {
		result.Cookie = cookieString
	}
	return result
}

function resolveVideoStreamCached(
	bvid: string,
	trackCid: number | undefined,
	cookieHash: string,
	preferredQn: number,
): Promise<CachedVideoStream> {
	const key = buildCacheKey(bvid, trackCid, cookieHash)
	const cached = readCachedStream(key)
	if (cached) {
		return Promise.resolve(cached)
	}

	const existing = inFlightResolves.get(key)
	if (existing) {
		return existing
	}

	const reqQn = Math.min(preferredQn, MAX_AUTO_QN)
	const promise = (async (): Promise<CachedVideoStream> => {
		let cid =
			typeof trackCid === 'number' && trackCid > 0 ? trackCid : undefined
		if (!cid) {
			const pageRes = await bilibiliApi.getPageList({ bvid })
			if (pageRes.isErr() || !pageRes.value[0]?.cid) {
				throw new Error('未能获取视频分 P 信息')
			}
			cid = pageRes.value[0].cid
		}

		const dashRes = await bilibiliApi.getVideoStreamInfo({
			bvid,
			cid,
			qn: reqQn,
		})

		let candidates: VideoQualityCandidate[] = []
		if (dashRes.isOk()) {
			candidates = parseDashCandidates(dashRes.value)
			if (candidates.length === 0) {
				candidates = parseProgressiveCandidates(dashRes.value, reqQn)
			}
		}

		if (candidates.length === 0) {
			const mp4Res = await bilibiliApi.getProgressiveMp4StreamInfo({
				bvid,
				cid,
				qn: Math.min(reqQn, 64),
			})
			if (mp4Res.isOk()) {
				candidates = parseProgressiveCandidates(mp4Res.value, reqQn)
			}
		}

		if (candidates.length === 0) {
			throw new Error('暂无可用的 B 站视频流')
		}

		const primaryUrl = candidates[0]?.urls[0]
		const deadlineMs = extractUrlDeadlineMs(primaryUrl)
		const defaultExpiry = Date.now() + DEFAULT_CACHE_TTL_MS
		const expiresAt =
			deadlineMs !== null ? Math.min(defaultExpiry, deadlineMs) : defaultExpiry

		const result: CachedVideoStream = { cid, candidates, expiresAt }
		writeCachedStream(key, result)
		return result
	})()

	inFlightResolves.set(key, promise)
	void promise.then(
		() => {
			if (inFlightResolves.get(key) === promise) {
				inFlightResolves.delete(key)
			}
		},
		() => {
			if (inFlightResolves.get(key) === promise) {
				inFlightResolves.delete(key)
			}
		},
	)
	return promise
}

export function prefetchSyncedVideoStream(
	track: Track | null | undefined,
): void {
	const enableSyncedVideo =
		useAppStore.getState().settings.enableSyncedVideo ?? false
	if (!enableSyncedVideo) return
	if (track?.source !== 'bilibili') return
	const bvid = track.bilibiliMetadata.bvid
	if (!bvid) return
	const trackCid = track.bilibiliMetadata.cid ?? undefined
	const cookieObj = useAppStore.getState().bilibiliCookie
	const cookie = cookieObj ? serializeCookieObject(cookieObj) : ''
	const key = buildCacheKey(bvid, trackCid, hashCookie(cookie))
	const preferredQn = usePlayerVideoStore.getState().preferredQuality
	const headers = buildHeaders(cookie)

	const prewarmBest = (resolved: CachedVideoStream) => {
		const best = pickBestCandidate(resolved.candidates, preferredQn)
		if (!best || best.isProgressive || !best.urls[0]) return
		void prewarmSyncedVideo(
			best.urls[0],
			best.urls.slice(1),
			headers,
			best.indexRangeEnd,
		)
	}

	const cached = readCachedStream(key)
	if (cached) {
		prewarmBest(cached)
		return
	}
	if (inFlightResolves.has(key)) return

	void resolveVideoStreamCached(bvid, trackCid, hashCookie(cookie), preferredQn)
		.then(prewarmBest)
		.catch(() => {
			// 后台预热失败静默忽略，实际双击切视频时会重试并反馈错误
		})
}

export interface SyncedVideoStreamState {
	trackKey: string | null
	cid: number | null
	sourceUrl: string | null
	backupUrls: string[]
	indexRangeEnd: number | undefined
	headers: Record<string, string>
	loading: boolean
	error: string | null
	availableQualities: VideoQualityCandidate[]
	activeQuality: VideoQualityCandidate | null
	reloadNonce: number
	selectQuality: (qn: number) => void
	retry: () => void
	handleNativeError: (code: number, message: string) => void
}

export function useSyncedVideoStream({
	enabled,
	track,
}: {
	enabled: boolean
	track: Track | null | undefined
}): SyncedVideoStreamState {
	const preferredQuality = usePlayerVideoStore(
		(state) => state.preferredQuality,
	)
	const setPreferredQuality = usePlayerVideoStore(
		(state) => state.setPreferredQuality,
	)
	const bilibiliCookie = useAppStore((state) => state.bilibiliCookie)

	const [loading, setLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [availableQualities, setAvailableQualities] = useState<
		VideoQualityCandidate[]
	>([])
	const [activeQuality, setActiveQuality] =
		useState<VideoQualityCandidate | null>(null)
	const [resolvedCid, setResolvedCid] = useState<number | null>(null)
	const [urlIndex, setUrlIndex] = useState(0)
	const [reloadNonce, setReloadNonce] = useState(0)
	const [fetchTrigger, setFetchTrigger] = useState(0)

	const generationRef = useRef(0)
	const triedProgressiveRef = useRef(false)
	const triedAvcFallbackRef = useRef(false)
	const resolvedCidRef = useRef<number | null>(null)
	const activeQualityRef = useRef<VideoQualityCandidate | null>(null)
	const urlIndexRef = useRef(0)
	const preferredQualityRef = useRef(preferredQuality)

	useEffect(() => {
		activeQualityRef.current = activeQuality
		urlIndexRef.current = urlIndex
		preferredQualityRef.current = preferredQuality
	}, [activeQuality, urlIndex, preferredQuality])

	const bvid =
		track?.source === 'bilibili' ? track.bilibiliMetadata.bvid : undefined
	const trackCid =
		track?.source === 'bilibili'
			? (track.bilibiliMetadata.cid ?? undefined)
			: undefined
	const trackKey = track?.uniqueKey ?? null

	const cookieString = useMemo(
		() => (bilibiliCookie ? serializeCookieObject(bilibiliCookie) : ''),
		[bilibiliCookie],
	)
	const cookieHash = useMemo(() => hashCookie(cookieString), [cookieString])
	const headers = useMemo(() => buildHeaders(cookieString), [cookieString])

	useEffect(() => {
		if (!enabled || !bvid) {
			generationRef.current += 1
			triedProgressiveRef.current = false
			triedAvcFallbackRef.current = false
			resolvedCidRef.current = null
			setResolvedCid(null)
			setLoading(false)
			setError(null)
			setAvailableQualities([])
			setActiveQuality(null)
			setUrlIndex(0)
			return
		}

		const generation = ++generationRef.current
		triedProgressiveRef.current = false
		triedAvcFallbackRef.current = false
		resolvedCidRef.current = null
		const cacheKey = buildCacheKey(bvid, trackCid, cookieHash)
		const cached = readCachedStream(cacheKey)
		if (cached) {
			resolvedCidRef.current = cached.cid
			setResolvedCid(cached.cid)
			const selected = pickBestCandidate(
				cached.candidates,
				preferredQualityRef.current,
			)
			setLoading(false)
			setError(null)
			setAvailableQualities(cached.candidates)
			setActiveQuality(selected)
			setUrlIndex(0)
			setReloadNonce((n) => n + 1)
			return
		}

		setResolvedCid(null)
		setLoading(true)
		setError(null)
		setAvailableQualities([])
		setActiveQuality(null)
		setUrlIndex(0)

		const isCurrent = () => generationRef.current === generation

		void (async () => {
			try {
				const resolved = await resolveVideoStreamCached(
					bvid,
					trackCid,
					cookieHash,
					preferredQualityRef.current,
				)
				if (!isCurrent()) return
				resolvedCidRef.current = resolved.cid
				setResolvedCid(resolved.cid)
				const selected = pickBestCandidate(
					resolved.candidates,
					preferredQualityRef.current,
				)
				setAvailableQualities(resolved.candidates)
				setActiveQuality(selected)
				setUrlIndex(0)
				setReloadNonce((n) => n + 1)
				setLoading(false)
			} catch (err) {
				if (!isCurrent()) return
				const message =
					err instanceof Error ? err.message : '视频加载失败，请稍后重试'
				logger.warning('解析同步视频流失败', { bvid, error: message })
				setError(message)
				setLoading(false)
			}
		})()
	}, [enabled, bvid, trackCid, trackKey, cookieHash, fetchTrigger])

	const selectQuality = useCallback(
		(qn: number) => {
			setPreferredQuality(qn)
			const found = availableQualities.find((c) => c.qn === qn)
			if (!found) return
			triedAvcFallbackRef.current = false
			setError(null)
			setActiveQuality(found)
			setUrlIndex(0)
			setReloadNonce((n) => n + 1)
		},
		[availableQualities, setPreferredQuality],
	)

	const retry = useCallback(() => {
		if (bvid) {
			streamCache.delete(buildCacheKey(bvid, trackCid, cookieHash))
		}
		setError(null)
		setFetchTrigger((n) => n + 1)
	}, [bvid, trackCid, cookieHash])

	const handleNativeError = useCallback(
		(code: number, message: string) => {
			const current = activeQualityRef.current
			const currentIdx = urlIndexRef.current
			logger.warning('原生视频视图播放失败', {
				bvid,
				code,
				message,
				qn: current?.qn,
				codecs: current?.codecs,
				isProgressive: current?.isProgressive,
				urlIndex: currentIdx,
			})

			// 1. 尝试当前画质的下一个备用 CDN 地址
			if (current && currentIdx + 1 < current.urls.length) {
				setUrlIndex(currentIdx + 1)
				setReloadNonce((n) => n + 1)
				return
			}

			// 2. HEVC 解码或节点异常时，优先回退到同清晰度的 AVC 兼容流
			if (
				current?.isHevc &&
				current.avcFallback &&
				!triedAvcFallbackRef.current
			) {
				triedAvcFallbackRef.current = true
				const avcCandidate: VideoQualityCandidate = {
					...current,
					urls: current.avcFallback.urls,
					codecs: current.avcFallback.codecs,
					indexRangeEnd: current.avcFallback.indexRangeEnd,
					isHevc: false,
					avcFallback: undefined,
				}
				setError(null)
				setActiveQuality(avcCandidate)
				setUrlIndex(0)
				setReloadNonce((n) => n + 1)
				return
			}

			// 3. DASH 全部失败时自动回退到渐进式 MP4 (fnval=1)，并清除可能过期的缓存
			if (bvid) {
				streamCache.delete(buildCacheKey(bvid, trackCid, cookieHash))
			}
			const cid = resolvedCidRef.current
			if (enabled && bvid && cid && !triedProgressiveRef.current) {
				triedProgressiveRef.current = true
				const generation = generationRef.current
				void (async () => {
					try {
						const mp4Res = await bilibiliApi.getProgressiveMp4StreamInfo({
							bvid,
							cid,
							qn: Math.min(preferredQualityRef.current, 64),
						})
						if (generationRef.current !== generation) {
							return
						}
						const fallbackCandidates = mp4Res.isOk()
							? parseProgressiveCandidates(mp4Res.value, 64)
							: []
						if (fallbackCandidates.length > 0) {
							setError(null)
							setAvailableQualities((prev) =>
								prev.length > 0 ? prev : fallbackCandidates,
							)
							setActiveQuality(fallbackCandidates[0])
							setUrlIndex(0)
							setReloadNonce((n) => n + 1)
						} else {
							setError('视频解码或网络加载失败，请重试')
						}
					} catch {
						if (generationRef.current === generation) {
							setError('视频解码或网络加载失败，请重试')
						}
					}
				})()
				return
			}

			setError('视频加载失败，请检查网络后重试')
		},
		[enabled, bvid, trackCid, cookieHash],
	)

	const sourceUrl = activeQuality?.urls[urlIndex] ?? null
	const backupUrls = useMemo(
		() => (activeQuality ? activeQuality.urls.slice(urlIndex + 1) : []),
		[activeQuality, urlIndex],
	)

	return {
		trackKey,
		cid: resolvedCid,
		sourceUrl,
		backupUrls,
		indexRangeEnd: activeQuality?.indexRangeEnd,
		headers,
		loading,
		error,
		availableQualities,
		activeQuality,
		reloadNonce,
		selectQuality,
		retry,
		handleNativeError,
	}
}
