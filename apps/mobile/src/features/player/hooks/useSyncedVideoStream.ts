import { Orpheus, type BilibiliCdnPreference } from '@bbplayer/orpheus'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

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
}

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

function parseDashCandidates(
	response: BilibiliVideoStreamResponse,
): VideoQualityCandidate[] {
	const videoItems = response.dash?.video ?? []
	const bestByQn = new Map<
		number,
		{ item: BilibiliVideoDashItem; urls: string[] }
	>()

	for (const item of videoItems) {
		if (isUnsupportedCodec(item)) continue
		if (item.id > MAX_AUTO_QN) continue
		const urls = sortCandidateUrls(
			item.baseUrl ?? item.base_url,
			item.backupUrl ?? item.backup_url,
		)
		if (urls.length === 0) continue

		const existing = bestByQn.get(item.id)
		if (!existing) {
			bestByQn.set(item.id, { item, urls })
			continue
		}
		const newIsAvc = isAvcCodec(item)
		const oldIsAvc = isAvcCodec(existing.item)
		// 优先选择硬解兼容性最好的 AVC，同编码下选码率更高的流
		if (newIsAvc && !oldIsAvc) {
			bestByQn.set(item.id, { item, urls })
		} else if (
			newIsAvc === oldIsAvc &&
			(item.bandwidth ?? 0) > (existing.item.bandwidth ?? 0)
		) {
			bestByQn.set(item.id, { item, urls })
		}
	}

	return Array.from(bestByQn.entries())
		.map(([qn, { item, urls }]) => ({
			qn,
			label: qualityLabel(qn, item.height ?? 0),
			width: item.width ?? 0,
			height: item.height ?? 0,
			urls,
			isProgressive: false,
		}))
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
	// candidates 已按 qn 降序排列：优先选 <= preferredQn 的最高画质，否则最低可用画质
	const lowerOrEqual = candidates.find((c) => c.qn <= preferredQn)
	return lowerOrEqual ?? candidates[candidates.length - 1]
}

export interface SyncedVideoStreamState {
	trackKey: string | null
	sourceUrl: string | null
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
	const [urlIndex, setUrlIndex] = useState(0)
	const [reloadNonce, setReloadNonce] = useState(0)
	const [fetchTrigger, setFetchTrigger] = useState(0)

	const generationRef = useRef(0)
	const abortRef = useRef<AbortController | null>(null)
	const triedProgressiveRef = useRef(false)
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
		track?.source === 'bilibili' ? track.bilibiliMetadata.cid : undefined
	const trackKey = track?.uniqueKey ?? null

	const headers = useMemo<Record<string, string>>(() => {
		const cookie = bilibiliCookie ? serializeCookieObject(bilibiliCookie) : ''
		const result: Record<string, string> = {
			Referer: 'https://www.bilibili.com/',
			'User-Agent': BILIBILI_WEB_USER_AGENT,
		}
		if (cookie) {
			result.Cookie = cookie
		}
		return result
	}, [bilibiliCookie])

	useEffect(() => {
		if (!enabled || !bvid) {
			abortRef.current?.abort()
			abortRef.current = null
			generationRef.current += 1
			triedProgressiveRef.current = false
			resolvedCidRef.current = null
			setLoading(false)
			setError(null)
			setAvailableQualities([])
			setActiveQuality(null)
			setUrlIndex(0)
			return
		}

		const controller = new AbortController()
		abortRef.current?.abort()
		abortRef.current = controller
		const generation = ++generationRef.current
		triedProgressiveRef.current = false
		resolvedCidRef.current = null

		const isCurrent = () =>
			generationRef.current === generation && !controller.signal.aborted

		setLoading(true)
		setError(null)
		setAvailableQualities([])
		setActiveQuality(null)
		setUrlIndex(0)

		const resolveAndFetch = async () => {
			try {
				let cid =
					typeof trackCid === 'number' && trackCid > 0 ? trackCid : undefined
				if (!cid) {
					const pageRes = await bilibiliApi.getPageList({
						bvid,
						signal: controller.signal,
					})
					if (!isCurrent()) return
					if (pageRes.isErr() || !pageRes.value[0]?.cid) {
						throw new Error('未能获取视频分 P 信息')
					}
					cid = pageRes.value[0].cid
				}
				resolvedCidRef.current = cid

				const reqQn = Math.min(preferredQualityRef.current, MAX_AUTO_QN)
				const dashRes = await bilibiliApi.getVideoStreamInfo({
					bvid,
					cid,
					qn: reqQn,
					signal: controller.signal,
				})
				if (!isCurrent()) return

				let candidates: VideoQualityCandidate[] = []
				if (dashRes.isOk()) {
					candidates = parseDashCandidates(dashRes.value)
					if (candidates.length === 0) {
						candidates = parseProgressiveCandidates(dashRes.value, reqQn)
					}
				}

				if (candidates.length === 0) {
					triedProgressiveRef.current = true
					const mp4Res = await bilibiliApi.getProgressiveMp4StreamInfo({
						bvid,
						cid,
						qn: Math.min(reqQn, 64),
						signal: controller.signal,
					})
					if (!isCurrent()) return
					if (mp4Res.isOk()) {
						candidates = parseProgressiveCandidates(mp4Res.value, reqQn)
					}
				}

				if (!isCurrent()) return
				if (candidates.length === 0) {
					throw new Error('暂无可用的 B 站视频流')
				}

				const selected = pickBestCandidate(
					candidates,
					preferredQualityRef.current,
				)
				setAvailableQualities(candidates)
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
		}

		void resolveAndFetch()

		return () => {
			controller.abort()
		}
	}, [enabled, bvid, trackCid, trackKey, fetchTrigger])

	const selectQuality = useCallback(
		(qn: number) => {
			setPreferredQuality(qn)
			const found = availableQualities.find((c) => c.qn === qn)
			if (!found) return
			setError(null)
			setActiveQuality(found)
			setUrlIndex(0)
			setReloadNonce((n) => n + 1)
		},
		[availableQualities, setPreferredQuality],
	)

	const retry = useCallback(() => {
		setError(null)
		setFetchTrigger((n) => n + 1)
	}, [])

	const handleNativeError = useCallback(
		(code: number, message: string) => {
			const current = activeQualityRef.current
			const currentIdx = urlIndexRef.current
			logger.warning('原生视频视图播放失败', {
				bvid,
				code,
				message,
				qn: current?.qn,
				isProgressive: current?.isProgressive,
				urlIndex: currentIdx,
			})

			// 1. 尝试当前画质的下一个备用 CDN 地址
			if (current && currentIdx + 1 < current.urls.length) {
				setUrlIndex(currentIdx + 1)
				setReloadNonce((n) => n + 1)
				return
			}

			// 2. DASH 全部失败时自动回退到渐进式 MP4 (fnval=1)
			const cid = resolvedCidRef.current
			if (enabled && bvid && cid && !triedProgressiveRef.current) {
				triedProgressiveRef.current = true
				const generation = generationRef.current
				const controller = abortRef.current
				void (async () => {
					try {
						const mp4Res = await bilibiliApi.getProgressiveMp4StreamInfo({
							bvid,
							cid,
							qn: Math.min(preferredQualityRef.current, 64),
							signal: controller?.signal,
						})
						if (
							generationRef.current !== generation ||
							controller?.signal.aborted
						) {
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
		[enabled, bvid],
	)

	const sourceUrl = activeQuality?.urls[urlIndex] ?? null

	return {
		trackKey,
		sourceUrl,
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
