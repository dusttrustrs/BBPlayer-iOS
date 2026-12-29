import { useQueries, useQuery } from '@tanstack/react-query'
import type { ResultAsync } from 'neverthrow'
import { useMemo, useRef, useState } from 'react'

import { kugouApi } from '@/lib/api/kugou/api'
import { neteaseApi } from '@/lib/api/netease/api'
import { qqMusicApi } from '@/lib/api/qqmusic/api'
import lyricService from '@/lib/services/lyricService'
import type { Track } from '@/types/core/media'
import type { LyricFileData, LyricSearchResult } from '@/types/player/lyrics'
import { withTimeoutSignal } from '@/utils/abort'
import log from '@/utils/log'

import { lyricsQueryKeys } from './keys'

export { lyricsQueryKeys }

const logger = log.extend('Lyrics.Search')
const SEARCH_TIMEOUT_MS = 15_000
const SEARCH_STALE_TIME_MS = 60_000

export type LyricSearchProvider = 'netease' | 'qqmusic' | 'kugou'

async function runProviderSearch(
	provider: LyricSearchProvider,
	signal: AbortSignal,
	request: (sig: AbortSignal) => ResultAsync<LyricSearchResult, Error>,
): Promise<LyricSearchResult> {
	const timeout = withTimeoutSignal(signal, SEARCH_TIMEOUT_MS)

	try {
		const res = await request(timeout.signal)

		if (res.isOk()) {
			return res.value
		}

		// 超时取消的是内部 controller，React Query 的 signal 并未 abort；
		// 这时抛超时原因，而不是 API 层包装后的通用错误。
		if (timeout.signal.aborted && !signal.aborted) {
			throw new Error('搜索请求超时')
		}

		// 换词/关闭弹窗导致的取消不算失败，避免日志被取消刷屏
		if (!signal.aborted) {
			logger.warning(`${provider} 歌词搜索失败`, res.error)
		}

		throw res.error
	} finally {
		timeout.dispose()
	}
}

export const useSmartFetchLyrics = (enable: boolean, track?: Track) => {
	const enabled = !!track && enable
	// oxlint-disable-next-line @tanstack/query/exhaustive-deps -- 同一 uniqueKey 的歌词是唯一缓存实体，track 仅供缓存未命中时获取歌词。
	return useQuery({
		// 缓存以曲目唯一标识为准，保证编辑、清除和偏移量调整写入的
		// lyricsQueryKeys.smartFetchLyrics(uniqueKey) 能立即更新当前歌词页。
		queryKey: lyricsQueryKeys.smartFetchLyrics(track?.uniqueKey),
		queryFn: async () => {
			const result = await lyricService.smartFetchLyrics(track!)
			if (result.isErr()) {
				if (result.error.type === 'LyricNotFound') {
					return {
						id: track!.uniqueKey,
						updateTime: Date.now(),
						lrc: undefined,
						tlyric: undefined,
						romalrc: undefined,
						errorMessage: result.error.message,
						misc: undefined,
					} satisfies LyricFileData
				}
				throw result.error
			}
			// manualSkip: 用户已手动跳过该曲目的歌词获取
			if (result.value.manualSkip) {
				return {
					id: track!.uniqueKey,
					updateTime: result.value.updateTime,
					lrc: undefined,
					tlyric: undefined,
					romalrc: undefined,
					manualSkip: true,
					errorMessage: '已跳过歌词获取，但你可以重新搜索或编辑歌词',
					misc: undefined,
				} satisfies LyricFileData
			}
			return result.value
		},
		enabled,
		staleTime: 0,
		networkMode: 'always',
	})
}

export const useManualSearchLyrics = (
	uniqueKey?: string,
	initialQuery?: string,
) => {
	// 预填的关键词要在弹窗打开时立即生效：只填进输入框而不搜索，用户会看到
	// 一个「没有找到匹配的歌词」的假结果（其实一次请求都没发出）。
	const initialSearchQuery = initialQuery?.trim() || undefined

	const [searchQuery, setSearchQuery] = useState<string | undefined>(
		initialSearchQuery,
	)

	const searchQueryRef = useRef<string | undefined>(initialSearchQuery)

	const queries = useQueries({
		queries: [
			{
				queryKey: lyricsQueryKeys.manualSearch(
					uniqueKey,
					`netease-${searchQuery}`,
				),
				queryFn: ({ signal }) =>
					searchQuery
						? runProviderSearch('netease', signal, (sig) =>
								neteaseApi.search({ keywords: searchQuery, limit: 20 }, sig),
							)
						: [],
				enabled: !!searchQuery,
				meta: { silent: true },
				networkMode: 'always',
				retry: 0,
				staleTime: SEARCH_STALE_TIME_MS,
			},
			{
				queryKey: lyricsQueryKeys.manualSearch(uniqueKey, `qq-${searchQuery}`),
				queryFn: ({ signal }) =>
					searchQuery
						? runProviderSearch('qqmusic', signal, (sig) =>
								qqMusicApi.search(searchQuery, 20, sig),
							)
						: [],
				enabled: !!searchQuery,
				meta: { silent: true },
				networkMode: 'always',
				retry: 0,
				staleTime: SEARCH_STALE_TIME_MS,
			},
			{
				queryKey: lyricsQueryKeys.manualSearch(
					uniqueKey,
					`kugou-${searchQuery}`,
				),
				queryFn: ({ signal }) =>
					searchQuery
						? runProviderSearch('kugou', signal, (sig) =>
								kugouApi.search(searchQuery, 20, sig),
							)
						: [],
				enabled: !!searchQuery,
				meta: { silent: true },
				networkMode: 'always',
				retry: 0,
				staleTime: SEARCH_STALE_TIME_MS,
			},
		],
	})

	const neteaseQuery = queries[0]
	const qqQuery = queries[1]
	const kugouQuery = queries[2]

	const neteaseData = neteaseQuery.data
	const qqData = qqQuery.data
	const kugouData = kugouQuery.data

	// 直接由三家 query 派生：来源陆续返回、重试、后台刷新都会自动反映到列表，
	// 不再维护「已处理来源」这种容易漏重置的中间状态。
	const results = useMemo(
		() => [...(neteaseData ?? []), ...(qqData ?? []), ...(kugouData ?? [])],
		[kugouData, neteaseData, qqData],
	)

	const retryFailed = () => {
		// 只重试失败的来源，已成功的结果保持在列表里
		void Promise.allSettled(
			[neteaseQuery, qqQuery, kugouQuery].flatMap((query) =>
				query.isError ? [query.refetch()] : [],
			),
		)
	}

	const triggerSearch = (rawQuery: string) => {
		const nextQuery = rawQuery.trim()

		if (!nextQuery) return

		// 与当前关键词相同时保留现有结果（重复回车不应把列表清空），
		// 但之前失败的来源要重新请求，否则失败后再按回车毫无反应。
		if (nextQuery === searchQueryRef.current) {
			retryFailed()

			return
		}

		searchQueryRef.current = nextQuery
		setSearchQuery(nextQuery)
	}

	const isSearching = queries.some((q) => q.isFetching)
	const hasSearched = searchQuery !== undefined

	// 三家都结束（成功或失败）才判定「没有找到」；重试期间 status 仍是 error，
	// 因此还要排除仍在 fetching 的请求，避免失败态与 loading 闪烁。
	const isSettled =
		hasSearched &&
		queries.every((q) => (q.isSuccess || q.isError) && !q.isFetching)

	const failedProviders = useMemo(() => {
		const failed: LyricSearchProvider[] = []

		if (neteaseQuery.isError) failed.push('netease')

		if (qqQuery.isError) failed.push('qqmusic')

		if (kugouQuery.isError) failed.push('kugou')

		return failed
	}, [kugouQuery.isError, neteaseQuery.isError, qqQuery.isError])

	return {
		search: triggerSearch,
		retryFailed,
		results,
		isSearching,
		hasSearched,
		isSettled,
		submittedQuery: searchQuery,
		failedProviders,
	}
}

export const useTrackLyricCandidates = (track?: Track, enabled = false) => {
	// oxlint-disable-next-line @tanstack/query/exhaustive-deps -- 同一 uniqueKey 对应同一曲目，缓存候选歌词列表
	return useQuery({
		queryKey: lyricsQueryKeys.trackCandidates(track?.uniqueKey),
		enabled: Boolean(track && enabled),
		staleTime: 5 * 60 * 1000,
		queryFn: async ({ signal }): Promise<LyricSearchResult> => {
			if (!track) return []
			const keyword = await lyricService.resolveSearchKeyword(track)
			const [neteaseRes, qqRes, kugouRes] = await Promise.allSettled([
				neteaseApi.search({ keywords: keyword, limit: 8 }, signal),
				qqMusicApi.search(keyword, 8, signal),
				kugouApi.search(keyword, 8, signal),
			])

			const combined: LyricSearchResult = []
			if (neteaseRes.status === 'fulfilled' && neteaseRes.value.isOk()) {
				combined.push(...neteaseRes.value.value)
			}
			if (qqRes.status === 'fulfilled' && qqRes.value.isOk()) {
				combined.push(...qqRes.value.value)
			}
			if (kugouRes.status === 'fulfilled' && kugouRes.value.isOk()) {
				combined.push(...kugouRes.value.value)
			}

			// 按时长接近度排序，让最贴合当前曲目的各源歌词排在前面
			const targetDuration = track.duration || 0
			if (targetDuration > 0) {
				combined.sort((a, b) => {
					const diffA = Math.abs((a.duration || 0) - targetDuration)
					const diffB = Math.abs((b.duration || 0) - targetDuration)
					return diffA - diffB
				})
			}

			return combined
		},
	})
}
