import { useLocalSearchParams, useRouter } from 'expo-router'
import { decode } from 'he'
import {
	useCallback,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { useMMKVObject } from 'react-native-mmkv'
import { Text, useTheme } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { PlaylistError } from '@/features/playlist/remote/components/PlaylistError'
import { TrackList } from '@/features/playlist/remote/components/RemoteTrackList'
import { useTrackSelection } from '@/features/playlist/remote/hooks/useTrackSelection'
import {
	type SearchInputOverlayState,
	SearchResultHeader,
	type SearchResultHeaderHandle,
} from '@/features/playlist/remote/search-result/components/SearchResultHeader'
import { SearchUserHeader } from '@/features/playlist/remote/search-result/components/SearchUserHeader'
import { useSearchInteractions } from '@/features/playlist/remote/search-result/hooks/useSearchInteractions'
import { batchDownloadTracks } from '@/features/playlist/shared/batchDownloadTracks'
import {
	PlaylistTrackListSkeleton,
	TrackListItemSkeletonGroup,
} from '@/features/playlist/skeletons/PlaylistSkeleton'
import type { SearchHistoryItem } from '@/features/search/SearchHistory'
import SearchSuggestions from '@/features/search/SearchSuggestions'
import { useSearchResults } from '@/hooks/queries/bilibili/search'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useDoubleTapScrollToTop } from '@/hooks/ui/useDoubleTapScrollToTop'
import { analyticsService } from '@/lib/services/analyticsService'
import type { BilibiliSearchVideo } from '@/types/apis/bilibili'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { mmkv } from '@/utils/mmkv-instance'
import {
	matchSearchStrategies,
	navigateWithSearchStrategy,
} from '@/utils/search'
import { formatMMSSToSeconds } from '@/utils/time'
import toast from '@/utils/toast'

const SEARCH_HISTORY_KEY = 'bilibili_search_history'
const MAX_SEARCH_HISTORY = 10

const mapApiItemToTrack = (apiItem: BilibiliSearchVideo): BilibiliTrack => {
	return {
		id: apiItem.aid,
		uniqueKey: `bilibili::${apiItem.bvid}`,
		source: 'bilibili',
		title: apiItem.title.replace(/<em[^>]*>|<\/em>/g, ''),
		artist: {
			id: apiItem.mid,
			name: apiItem.author,
			remoteId: apiItem.mid.toString(),
			source: 'bilibili',
			createdAt: new Date(apiItem.senddate),
			updatedAt: new Date(apiItem.senddate),
		},
		coverUrl: `https:${apiItem.pic}`,
		duration: apiItem.duration ? formatMMSSToSeconds(apiItem.duration) : 0,
		createdAt: new Date(apiItem.senddate),
		updatedAt: new Date(apiItem.senddate),
		titleHtml: apiItem.title,
		bilibiliMetadata: {
			bvid: apiItem.bvid,
			cid: null,
			isMultiPage: false,
			videoIsValid: true,
		},
	}
}

export default function SearchResultsPage() {
	const isListReady = useScreenTransitionReady()
	const { colors } = useTheme()
	const { query } = useLocalSearchParams<{ query: string }>()
	const router = useRouter()

	const {
		selected,
		selectMode,
		toggle,
		enterSelectMode,
		exitSelectMode,
		setSelected,
	} = useTrackSelection()
	const selection = useMemo(
		() => ({
			active: selectMode,
			selected,
			toggle,
			enter: enterSelectMode,
			setSelected,
		}),
		[selectMode, selected, toggle, enterSelectMode, setSelected],
	)
	const [refreshing, setRefreshing] = useState(false)
	const [isSearching, setIsSearching] = useState(false)
	const [listHeight, setListHeight] = useState(0)
	const headerRef = useRef<SearchResultHeaderHandle | null>(null)
	const [searchOverlayState, setSearchOverlayState] =
		useState<SearchInputOverlayState>({
			isOpen: false,
			query: '',
			showSuggestions: false,
		})
	const deferredSuggestionQuery = useDeferredValue(searchOverlayState.query)
	const suggestionsVisible =
		searchOverlayState.showSuggestions &&
		searchOverlayState.query.trim().length > 0 &&
		deferredSuggestionQuery.trim().length > 0
	const [searchHistory, setSearchHistory] = useMMKVObject<SearchHistoryItem[]>(
		SEARCH_HISTORY_KEY,
		mmkv,
	)
	const openModal = useModalStore((state) => state.open)

	const { listRef, handleDoubleTap } = useDoubleTapScrollToTop()

	const {
		data: searchData,
		isPending: isPendingSearchData,
		isError: isErrorSearchData,
		hasNextPage,
		isFetchingNextPage,
		refetch,
		fetchNextPage,
	} = useSearchResults(query)

	useEffect(() => {
		if (query) {
			void analyticsService.logSearch('global')
		}
	}, [query])

	const { trackMenuItems, playTrack } = useSearchInteractions()

	const addSearchHistory = useCallback(
		(nextQuery: string) => {
			if (!nextQuery.trim()) return
			try {
				const newItem: SearchHistoryItem = {
					id: `history_${Date.now()}`,
					text: nextQuery,
					timestamp: Date.now(),
				}
				const currentHistory = searchHistory ?? []
				const filtered = currentHistory.filter(
					(item) => item.text.toLowerCase() !== nextQuery.toLowerCase(),
				)
				const newHistory = [newItem, ...filtered].slice(0, MAX_SEARCH_HISTORY)
				setSearchHistory(newHistory)
			} catch (error) {
				toastAndLogError('保存搜索历史失败', error, 'UI.Search')
			}
		},
		[searchHistory, setSearchHistory],
	)

	const handleSubmitSearch = useCallback(
		async (nextQuery: string) => {
			const trimmed = nextQuery.trim()
			if (!trimmed) return
			setIsSearching(true)
			try {
				const result = await matchSearchStrategies(trimmed)
				if (result.type === 'SEARCH') {
					addSearchHistory(result.query)
					router.replace({
						pathname: '/playlist/remote/search-result/global/[query]',
						params: { query: result.query },
					})
				} else if (navigateWithSearchStrategy(result, router) === 1) {
					addSearchHistory(trimmed)
				}
			} catch (error) {
				toastAndLogError('搜索失败，请重试', error, 'UI.Search')
			} finally {
				setIsSearching(false)
			}
		},
		[addSearchHistory, router],
	)

	const handleSuggestionPress = useCallback(
		(nextQuery: string) => {
			headerRef.current?.collapse(false)
			const trimmed = nextQuery.trim()
			if (!trimmed || trimmed === (query ?? '').trim()) return
			void handleSubmitSearch(trimmed)
		},
		[handleSubmitSearch, query],
	)

	const uniqueSearchData = useMemo(() => {
		if (!searchData?.pages) {
			return []
		}

		const allTracks = searchData.pages.flatMap((page) => page.result)
		const uniqueMap = new Map(
			allTracks.map((track) => [
				track.bvid,
				{
					...track,
					title: decode(track.title),
				},
			]),
		)
		const uniqueTracks = [...uniqueMap.values()]
		return uniqueTracks.map(mapApiItemToTrack)
	}, [searchData])

	const handleBatchAdd = useCallback(() => {
		const payloads = []
		for (const id of selected) {
			const track = uniqueSearchData.find((t) => t.id === id)
			if (track) {
				payloads.push({
					track: track as Track,
					artist: track.artist!,
				})
			}
		}
		openModal('BatchAddTracksToLocalPlaylist', {
			payloads,
		})
	}, [openModal, selected, uniqueSearchData])

	const isAllSelected =
		uniqueSearchData.length > 0 &&
		uniqueSearchData.every((t) => selected.has(t.id))

	const handleSelectAll = useCallback(() => {
		setSelected(
			isAllSelected ? new Set() : new Set(uniqueSearchData.map((t) => t.id)),
		)
	}, [isAllSelected, setSelected, uniqueSearchData])

	const handleInvertSelect = useCallback(() => {
		setSelected(
			new Set(
				uniqueSearchData.filter((t) => !selected.has(t.id)).map((t) => t.id),
			),
		)
	}, [selected, setSelected, uniqueSearchData])

	const handleBatchDownload = useCallback(() => {
		const selectedTracks = uniqueSearchData.filter((t) => selected.has(t.id))
		if (selectedTracks.length === 0) {
			toast.info('请先选择歌曲')
			return
		}
		void batchDownloadTracks(selectedTracks, {
			syncRemoteToLocal: true,
			scope: 'UI.Search',
		}).then((count) => {
			if (count > 0) exitSelectMode()
		})
	}, [exitSelectMode, selected, uniqueSearchData])

	const handleBatchAddToFav = useCallback(() => {
		const bvids = Array.from(
			new Set(
				uniqueSearchData
					.filter((t) => selected.has(t.id))
					.map((t) => t.bilibiliMetadata.bvid)
					.filter(Boolean),
			),
		)
		if (bvids.length === 0) {
			toast.info('请先选择歌曲')
			return
		}
		openModal('AddVideoToBilibiliFavorite', { bvids })
	}, [openModal, selected, uniqueSearchData])

	if (!isListReady) {
		return <PlaylistTrackListSkeleton animate={isListReady} />
	}

	if (isErrorSearchData) {
		return <PlaylistError text='加载失败' />
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<SearchResultHeader
				headerRef={headerRef}
				query={query ?? ''}
				selectMode={selectMode}
				selectedCount={selected.size}
				onExitSelectMode={exitSelectMode}
				onBack={() => router.back()}
				onDoubleTap={handleDoubleTap}
				onSubmitSearch={handleSubmitSearch}
				onSearchStateChange={setSearchOverlayState}
				onBatchAdd={handleBatchAdd}
				onSelectAll={handleSelectAll}
				onInvertSelect={handleInvertSelect}
				isAllSelected={isAllSelected}
				onBatchDownload={handleBatchDownload}
				onBatchAddToFav={handleBatchAddToFav}
				isSubmitting={isSearching}
			/>

			<View
				style={styles.listContainer}
				onLayout={({ nativeEvent }) => {
					const nextHeight = Math.floor(nativeEvent.layout.height)
					setListHeight((prev) => (prev === nextHeight ? prev : nextHeight))
				}}
			>
				<TrackList
					listRef={listRef}
					tracks={uniqueSearchData ?? []}
					playTrack={playTrack}
					trackMenuItems={trackMenuItems}
					selection={selection}
					onEndReached={hasNextPage ? () => fetchNextPage() : undefined}
					hasNextPage={hasNextPage}
					isFetchingNextPage={isFetchingNextPage}
					ListHeaderComponent={<SearchUserHeader query={query} />}
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							onRefresh={async () => {
								setRefreshing(true)
								await refetch()
								setRefreshing(false)
							}}
							colors={[colors.primary]}
							progressViewOffset={50}
						/>
					}
					ListEmptyComponent={
						isPendingSearchData ? (
							<View>
								<View style={styles.videoLoadingRow}>
									<Text
										variant='titleMedium'
										style={[
											styles.videoSectionTitle,
											{ color: colors.onSurface },
										]}
									>
										相关视频
									</Text>
									<ActivityIndicator
										size='small'
										style={{ marginLeft: 8 }}
									/>
								</View>
								<TrackListItemSkeletonGroup
									count={10}
									animate
								/>
							</View>
						) : (
							<Text
								style={[
									styles.emptyListText,
									{ color: colors.onSurfaceVariant },
								]}
							>
								没有找到与&thinsp;&ldquo;{query}&rdquo;&thinsp;相关的内容
							</Text>
						)
					}
				/>
				{searchOverlayState.isOpen && (
					<Pressable
						style={styles.suggestionsBackdrop}
						onPress={() => headerRef.current?.collapse(false)}
						accessibilityLabel='收起搜索建议'
					/>
				)}
				<View
					pointerEvents='box-none'
					style={styles.suggestionsOverlay}
				>
					<SearchSuggestions
						query={deferredSuggestionQuery}
						visible={suggestionsVisible}
						availableHeight={Math.max(0, listHeight - 24)}
						onSuggestionPress={handleSuggestionPress}
					/>
				</View>
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listContainer: {
		flex: 1,
		position: 'relative',
	},
	suggestionsBackdrop: {
		...StyleSheet.absoluteFill,
		zIndex: 15,
	},
	suggestionsOverlay: {
		position: 'absolute',
		top: 8,
		left: 16,
		right: 16,
		zIndex: 20,
	},
	emptyListText: {
		paddingVertical: 32,
		textAlign: 'center',
	},
	videoLoadingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		marginTop: 18,
		marginBottom: 4,
	},
	videoSectionTitle: {
		fontWeight: 'bold',
	},
})
