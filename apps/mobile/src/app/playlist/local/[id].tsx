import { DownloadState, Orpheus } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import type { TrueSheet } from '@lodev09/react-native-true-sheet'
import Color from 'color'
import { and, eq } from 'drizzle-orm'
import { useLiveQuery } from 'drizzle-orm/expo-sqlite'
import { useImage } from 'expo-image'
import { useObserve } from 'expo-observe'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
	useCallback,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Appbar, MD3Theme, Text, useTheme } from 'react-native-paper'
import { Searchbar as SearchBar } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	ZoomIn,
	ZoomOut,
} from 'react-native-reanimated'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import {
	ReorderableFloatingCard,
	ReorderableListProvider,
	useBiliMusicReorder,
} from '@/components/common/ReorderableListAnimation'
import UniversalCheckbox from '@/components/common/UniversalCheckbox'
import { alert } from '@/components/modals/AlertModal'
import { SPRING_SMOOTH } from '@/constants/motion'
import { PlaylistHeader } from '@/features/playlist/local/components/LocalPlaylistHeader'
import { TrackListItem } from '@/features/playlist/local/components/LocalPlaylistItem'
import { LocalTrackList } from '@/features/playlist/local/components/LocalTrackList'
import { PlaylistError } from '@/features/playlist/local/components/PlaylistError'
import { PlaylistPlayerPreferenceDialog } from '@/features/playlist/local/components/PlaylistPlayerPreferenceDialog'
import { SharedPlaylistMembersSheet } from '@/features/playlist/local/components/SharedPlaylistMembersSheet'
import { SyncFailuresSheet } from '@/features/playlist/local/components/SyncFailuresSheet'
import { useLocalPlaylistMenu } from '@/features/playlist/local/hooks/useLocalPlaylistMenu'
import { useLocalPlaylistPlayer } from '@/features/playlist/local/hooks/useLocalPlaylistPlayer'
import { usePlaylistSort } from '@/features/playlist/local/hooks/usePlaylistSort'
import { useTrackSelection } from '@/features/playlist/local/hooks/useTrackSelection'
import {
	DEFAULT_PLAYLIST_SORT,
	getPlaylistSortId,
	getPlaylistSortLabel,
	isCustomSort,
	PLAYLIST_SORT_OPTIONS,
	sortTracks,
} from '@/features/playlist/local/sort'
import {
	clearBlockedTracksForPlaylist,
	isBilibiliSyncedPlaylist,
	toggleTracksBlockedInPlaylist,
	useBlockedTrackKeySet,
} from '@/features/playlist/local/utils/blockedTracks'
import { useMultiPageResume } from '@/features/playlist/resume/useMultiPageResume'
import { batchDownloadTracks } from '@/features/playlist/shared/batchDownloadTracks'
import {
	buildLocalDisplayRows,
	buildSubPartTracks,
} from '@/features/playlist/shared/multiPageHelpers'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import { PlaylistPageSkeleton } from '@/features/playlist/skeletons/PlaylistSkeleton'
import {
	useBatchDeleteTracksFromLocalPlaylist,
	useDeletePlaylist,
	useEditPlaylistMetadata,
	usePullSharedPlaylist,
	usePlaylistSync,
	useReorderLocalPlaylistTrack,
} from '@/hooks/mutations/db/playlist'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { favoriteListQueryKeys } from '@/hooks/queries/bilibili/favorite'
import {
	usePlaylistContainsTrack,
	usePlaylistContents,
	usePlaylistContentsInfinite,
	usePlaylistMetadata,
	useSearchTracksInPlaylist,
} from '@/hooks/queries/db/playlist'
import { useBatchDownloadStatus } from '@/hooks/queries/orpheus'
import { useSharedPlaylistMembers } from '@/hooks/queries/sharedPlaylistMembers'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useDoubleTapScrollToTop } from '@/hooks/ui/useDoubleTapScrollToTop'
import { type MenuBuilder, useMenuActions } from '@/hooks/ui/useMenuActions'
import { usePlaylistBackgroundColor } from '@/hooks/ui/usePlaylistBackgroundColor'
import { useIsActuallyOffline } from '@/hooks/utils/useIsActuallyOffline'
import {
	getCachedOrFetchMultiPageList,
	probeMultiPageCounts,
	useMultiPageCountMap,
} from '@/lib/cache/multiPageCache'
import { queryClient } from '@/lib/config/queryClient'
import db from '@/lib/db/db'
import * as schema from '@/lib/db/schema'
import { CustomError } from '@/lib/errors'
import { LIKED_PLAYLIST_TITLE } from '@/lib/services/likedPlaylistService'
import { playlistService } from '@/lib/services/playlistService'
import { syncLocalToBilibiliService } from '@/lib/services/syncLocalToBilibiliService'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import { resolveBilibiliImageUrl } from '@/utils/imageUrl'
import { getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

const SORT_ICON = Icon.select({
	ios: 'arrow.up.and.down.text.horizontal',
	android: import('@expo/material-symbols/sort.xml'),
})

const REORDER_ICON = Icon.select({
	ios: 'line.3.horizontal',
	android: import('@expo/material-symbols/drag_handle.xml'),
})

const EDIT_ICON = Icon.select({
	ios: 'pencil',
	android: import('@expo/material-symbols/edit.xml'),
})

const SYNC_ICON = Icon.select({
	ios: 'arrow.triangle.2.circlepath',
	android: import('@expo/material-symbols/sync.xml'),
})

const SHARE_ICON = Icon.select({
	ios: 'square.and.arrow.up',
	android: import('@expo/material-symbols/share.xml'),
})

const LINK_ICON = Icon.select({
	ios: 'link',
	android: import('@expo/material-symbols/link.xml'),
})

const DELETE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete.xml'),
})

const PIN_ICON = Icon.select({
	ios: 'pin.fill',
	android: import('@expo/material-symbols/keep.xml'),
})

const UNPIN_ICON = Icon.select({
	ios: 'pin',
	android: import('@expo/material-symbols/keep_off.xml'),
})

const PREFERRED_ICON = Icon.select({
	ios: 'headphones',
	android: import('@expo/material-symbols/headphones.xml'),
})

const ADD_ICON = Icon.select({
	ios: 'plus.circle',
	android: import('@expo/material-symbols/add.xml'),
})

const SEARCHBAR_HEIGHT = 72
const SCOPE = 'UI.Playlist.Local'

const SELECT_MODE_ITEM_HEIGHT = 68 + StyleSheet.hairlineWidth

type PlaylistContentsData = NonNullable<
	ReturnType<typeof usePlaylistContentsInfinite>['data']
>
type PlaylistMetadata = NonNullable<
	ReturnType<typeof usePlaylistMetadata>['data']
>

const deletePlaylistDialogPrompt = (
	playlistMetadata: ReturnType<typeof usePlaylistMetadata>['data'],
	colors: MD3Theme['colors'],
) => {
	if (!playlistMetadata || playlistMetadata.shareId === null)
		return '确定要删除此播放列表吗？'
	switch (playlistMetadata?.shareRole) {
		case 'owner':
			return (
				<>
					<Text>确定要删除此播放列表吗？</Text>
					<Text style={{ color: colors.error }}>
						同时所有订阅过该播放列表的人也会失去访问权限。
					</Text>
				</>
			)
		case 'editor':
			return (
				<>
					<Text>确定要删除此播放列表吗？</Text>
					<Text style={{ color: colors.error }}>
						同时你也会失去访问权限，下次需要由共享歌单的人再次邀请。
					</Text>
				</>
			)
		case 'subscriber':
			return (
				<>
					<Text>确定要删除此播放列表吗？</Text>
					<Text style={{ color: colors.error }}>
						同时你也会失去访问权限，下次需要由共享歌单的人再次邀请。
					</Text>
				</>
			)
	}
	return <Text>确定要删除此播放列表吗？</Text>
}

function SyncedFavoriteDeleteConfirmContent({
	count,
	initialSyncRemove,
	canSyncRemoveRemote,
	onSyncRemoveChange,
	colors,
}: {
	count: number
	initialSyncRemove: boolean
	canSyncRemoveRemote: boolean
	onSyncRemoveChange: (checked: boolean) => void
	colors: MD3Theme['colors']
}) {
	const [checked, setChecked] = useState(initialSyncRemove)
	const toggleChecked = () => {
		const next = !checked
		setChecked(next)
		onSyncRemoveChange(next)
	}

	return (
		<View style={styles.deleteDialogContent}>
			<Text variant='bodyMedium'>
				{`确定从播放列表移除选中的 ${count} 首歌曲？`}
			</Text>
			{canSyncRemoveRemote ? (
				<>
					<Pressable
						onPress={toggleChecked}
						style={styles.syncRemoveOptionRow}
						accessibilityRole='checkbox'
						accessibilityState={{ checked }}
					>
						<UniversalCheckbox status={checked ? 'checked' : 'unchecked'} />
						<Text variant='bodyMedium'>从 B 站收藏夹中同步移除</Text>
					</Pressable>
					<Text
						variant='bodySmall'
						style={{
							color: checked ? colors.error : colors.onSurfaceVariant,
						}}
					>
						{checked
							? '提醒：确定后将同时从 B 站收藏夹中同步移除所选歌曲。'
							: '仅从本地歌单移除，下次同步时可能会重新恢复。'}
					</Text>
				</>
			) : (
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant }}
				>
					提醒：该歌单同步自 B 站收藏夹，当前仅支持从本地移除（无法从 B
					站收藏夹中同步移除），下次同步时可能会重新恢复。
				</Text>
			)}
		</View>
	)
}

export default function LocalPlaylistPage() {
	const isListReady = useScreenTransitionReady()
	const { id } = useLocalSearchParams<{ id: string }>()
	const { markInteractive } = useObserve()
	const router = useRouter()

	useEffect(() => {
		markInteractive()
	}, [markInteractive])
	const {
		data: playlistData,
		isPending: isPlaylistDataPending,
		isError: isPlaylistDataError,
		fetchNextPage: fetchNextPagePlaylistData,
		hasNextPage: hasNextPagePlaylistData,
		isFetchingNextPage: isFetchingNextPagePlaylistData,
	} = usePlaylistContentsInfinite(Number(id), 30, 15)
	const {
		data: playlistMetadata,
		isPending: isPlaylistMetadataPending,
		isError: isPlaylistMetadataError,
	} = usePlaylistMetadata(Number(id))

	// 歌单可能在打开后被删除（本地删除或远端删除），此时查询会返回 null。
	// 自动退出该页面，避免停留在无效页面，也不要把这种情况当作错误上报
	const isPlaylistNotFound =
		!isPlaylistMetadataPending &&
		!isPlaylistMetadataError &&
		playlistMetadata === null

	useEffect(() => {
		if (!isPlaylistNotFound) return
		toast.error('播放列表不存在或已被删除')
		if (router.canGoBack()) router.back()
		else router.replace('/(tabs)')
	}, [isPlaylistNotFound, router])

	if (typeof id !== 'string') return null
	if (isPlaylistDataPending || isPlaylistMetadataPending || !isListReady)
		return <PlaylistPageSkeleton animate={isListReady} />
	if (isPlaylistDataError || isPlaylistMetadataError)
		return <PlaylistError text='加载播放列表内容失败' />
	if (!playlistData || !playlistMetadata)
		return <PlaylistError text='播放列表不存在或已被删除' />

	return (
		<LocalPlaylistContent
			id={id}
			playlistData={playlistData}
			fetchNextPagePlaylistData={fetchNextPagePlaylistData}
			hasNextPagePlaylistData={hasNextPagePlaylistData}
			isFetchingNextPagePlaylistData={isFetchingNextPagePlaylistData}
			playlistMetadata={playlistMetadata}
		/>
	)
}

function LocalPlaylistContent({
	id,
	playlistData,
	fetchNextPagePlaylistData,
	hasNextPagePlaylistData,
	isFetchingNextPagePlaylistData,
	playlistMetadata,
}: {
	id: string
	playlistData: PlaylistContentsData
	fetchNextPagePlaylistData: ReturnType<
		typeof usePlaylistContentsInfinite
	>['fetchNextPage']
	hasNextPagePlaylistData: boolean
	isFetchingNextPagePlaylistData: boolean
	playlistMetadata: PlaylistMetadata
}) {
	const theme = useTheme()
	const { colors } = theme
	const [playerPreferenceVisible, setPlayerPreferenceVisible] = useState(false)
	const [isResolvingSelection, setIsResolvingSelection] = useState(false)
	const router = useRouter()
	const bbplayerToken = useAppStore((state) => state.bbplayerToken)
	const [searchQuery, setSearchQuery] = useState('')
	const [startSearch, setStartSearch] = useState(false)
	const searchbarHeight = useSharedValue(0)
	const deferredQuery = useDeferredValue(searchQuery)
	const {
		selected,
		selectMode,
		toggle,
		enterSelectMode,
		exitSelectMode,
		setSelected,
	} = useTrackSelection()

	const { listRef, handleDoubleTap } = useDoubleTapScrollToTop()
	const currentTrack = useCurrentTrack()
	const membersSheetRef = useRef<TrueSheet>(null)
	const syncFailuresSheetRef = useRef<TrueSheet>(null)
	const [membersSheetMounted, setMembersSheetMounted] = useState(false)
	const [syncFailuresSheetMounted, setSyncFailuresSheetMounted] =
		useState(false)
	const setMembersSheetRef = useCallback((sheet: TrueSheet | null) => {
		membersSheetRef.current = sheet
		if (sheet) void sheet.present()
	}, [])
	const setSyncFailuresSheetRef = useCallback((sheet: TrueSheet | null) => {
		syncFailuresSheetRef.current = sheet
		if (sheet) void sheet.present()
	}, [])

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
	const blockedTrackKeys = useBlockedTrackKeySet(
		Number.isFinite(Number(id)) ? Number(id) : undefined,
	)
	const openModal = useModalStore((state) => state.open)

	const { data: isCurrentTrackInPlaylist } = usePlaylistContainsTrack(
		Number(id),
		currentTrack?.uniqueKey,
	)
	const allLoadedTracks = useMemo(
		() =>
			(
				playlistData?.pages as Array<{
					tracks: Track[]
					sortKeys: string[]
					nextPageFirstSortKey?: string
				}>
			)?.flatMap((page) => page.tracks) ?? [],
		[playlistData],
	)
	/** DB `sort_key` values parallel to allLoadedTracks (needed for reorder mutation) */
	const allLoadedSortKeys = useMemo(
		() =>
			(
				playlistData?.pages as Array<{
					tracks: Track[]
					sortKeys: string[]
					nextPageFirstSortKey?: string
				}>
			)?.flatMap((page) => page.sortKeys) ?? [],
		[playlistData],
	)

	const isOffline = useIsActuallyOffline()

	const [sort, setSort] = usePlaylistSort(Number(id))
	const isSorted = !isCustomSort(sort)
	const isMultiPage = playlistMetadata.type === 'multi_page'

	const {
		data: allPlaylistTracks,
		isError: isAllPlaylistTracksError,
		error: allPlaylistTracksError,
	} = usePlaylistContents(Number(id), isSorted || isMultiPage)

	const isSortedReady = isSorted && !!allPlaylistTracks
	const isSortedPending =
		isSorted && !allPlaylistTracks && !isAllPlaylistTracksError
	const isSortFallback =
		isSorted && !allPlaylistTracks && isAllPlaylistTracksError
	const effectiveSort = isSortedReady ? sort : DEFAULT_PLAYLIST_SORT

	useEffect(() => {
		if (!isAllPlaylistTracksError || !isSorted) return
		toastAndLogError(
			isSortFallback
				? '加载完整歌单失败，暂按自定义顺序显示'
				: '刷新完整歌单失败',
			allPlaylistTracksError,
			SCOPE,
		)
	}, [
		isAllPlaylistTracksError,
		allPlaylistTracksError,
		isSortFallback,
		isSorted,
	])

	const sortedAllTracks = useMemo(
		() => (isSorted ? sortTracks(allPlaylistTracks ?? [], sort) : []),
		[isSorted, allPlaylistTracks, sort],
	)

	const loadedTrackKeys = useMemo(
		() =>
			(isSortedReady ? sortedAllTracks : allLoadedTracks).map(
				(t) => t.uniqueKey,
			),
		[isSortedReady, sortedAllTracks, allLoadedTracks],
	)
	const { data: downloadStatus } = useBatchDownloadStatus(loadedTrackKeys)

	const playableOfflineKeys = useMemo(() => {
		const sourceTracks = isSortedReady ? sortedAllTracks : allLoadedTracks
		if (!sourceTracks.length) return new Set<string>()

		const keys = new Set<string>()
		const urisToCheck: { uniqueKey: string; uri: string }[] = []

		for (const track of sourceTracks) {
			if (track.source === 'local') {
				keys.add(track.uniqueKey)
				continue
			}
			const uri = getInternalPlayUri(track)
			if (uri) {
				urisToCheck.push({ uniqueKey: track.uniqueKey, uri })
			}
		}

		const validUris = new Set(
			Orpheus.getLruCachedUris(urisToCheck.map((u) => u.uri)),
		)
		for (const item of urisToCheck) {
			if (
				validUris.has(item.uri) ||
				downloadStatus?.[item.uniqueKey] === DownloadState.COMPLETED
			) {
				keys.add(item.uniqueKey)
			}
		}
		return keys
	}, [isSortedReady, sortedAllTracks, allLoadedTracks, downloadStatus])

	const {
		data: searchData,
		isError: isSearchError,
		error: searchError,
	} = useSearchTracksInPlaylist(Number(id), deferredQuery, startSearch)

	const finalPlaylistData = useMemo(() => {
		if (!startSearch || !deferredQuery.trim()) {
			return isSortedReady ? sortedAllTracks : allLoadedTracks
		}

		if (isSearchError) {
			return []
		}

		return searchData ?? []
	}, [
		startSearch,
		deferredQuery,
		isSortedReady,
		sortedAllTracks,
		allLoadedTracks,
		isSearchError,
		searchData,
	])

	useEffect(() => {
		if (startSearch && deferredQuery.trim() && isSearchError) {
			toastAndLogError('搜索失败', searchError, SCOPE)
		}
	}, [startSearch, deferredQuery, isSearchError, searchError])

	const [optimisticTracks, setOptimisticTracks] = useState<Track[] | null>(null)
	useEffect(() => {
		setOptimisticTracks(null)
	}, [playlistData])
	const displayedPlaylistData = optimisticTracks ?? finalPlaylistData

	const multiPageCountMap = useMultiPageCountMap()
	const [expandedBvids, setExpandedBvids] = useState<Set<string>>(
		() => new Set(),
	)
	const [fetchedPartsByBvid, setFetchedPartsByBvid] = useState<
		Record<string, BilibiliTrack[]>
	>({})
	const [loadingBvids, setLoadingBvids] = useState<Set<string>>(() => new Set())

	const probeKey = useMemo(() => {
		if (isOffline || isMultiPage) return ''
		return displayedPlaylistData
			.filter(
				(t): t is BilibiliTrack =>
					t.source === 'bilibili' && !t.bilibiliMetadata.cid,
			)
			.map((t) => t.bilibiliMetadata.bvid)
			.join(',')
	}, [displayedPlaylistData, isOffline, isMultiPage])

	useEffect(() => {
		if (!probeKey) return
		const controller = new AbortController()
		probeMultiPageCounts(probeKey.split(','), controller.signal)
		return () => controller.abort()
	}, [probeKey])

	const handleToggleMultiPageExpand = useCallback(
		(bvid: string, parentTrack: Track, hasLocalParts: boolean) => {
			if (!bvid) return
			let willExpand = false
			setExpandedBvids((prev) => {
				const next = new Set(prev)
				if (next.has(bvid)) {
					next.delete(bvid)
					willExpand = false
				} else {
					next.add(bvid)
					willExpand = true
				}
				return next
			})
			if (
				!willExpand ||
				hasLocalParts ||
				parentTrack.source !== 'bilibili' ||
				fetchedPartsByBvid[bvid]
			) {
				return
			}
			setLoadingBvids((prev) => {
				const next = new Set(prev)
				next.add(bvid)
				return next
			})
			void getCachedOrFetchMultiPageList(bvid)
				.then((pages) => {
					if (pages && pages.length > 0) {
						const parts = buildSubPartTracks(parentTrack, pages)
						setFetchedPartsByBvid((prev) => ({ ...prev, [bvid]: parts }))
					} else {
						setExpandedBvids((prev) => {
							const next = new Set(prev)
							next.delete(bvid)
							return next
						})
						toast.info('暂无可展开的分 P 信息')
					}
				})
				.finally(() => {
					setLoadingBvids((prev) => {
						const next = new Set(prev)
						next.delete(bvid)
						return next
					})
				})
		},
		[fetchedPartsByBvid],
	)

	const currentTrackKey = currentTrack?.uniqueKey
	const currentTrackIndex = useMemo(
		() =>
			currentTrackKey
				? displayedPlaylistData.findIndex(
						(track) => track.uniqueKey === currentTrackKey,
					)
				: -1,
		[displayedPlaylistData, currentTrackKey],
	)
	const [visibleTrackKeys, setVisibleTrackKeys] = useState<string[]>([])
	const [isLocatingCurrentTrack, setIsLocatingCurrentTrack] = useState(false)
	const lastCurrentTrackLookupPageCountRef = useRef<number | null>(null)

	const isCurrentTrackVisible =
		!currentTrackKey || visibleTrackKeys.includes(currentTrackKey)

	const locateCurrentTrack = useCallback(() => {
		lastCurrentTrackLookupPageCountRef.current = null
		setIsLocatingCurrentTrack(true)
	}, [])

	useEffect(() => {
		if (!isLocatingCurrentTrack || !currentTrackKey) return
		if (isSortedPending) return

		if (currentTrackIndex !== -1) {
			const rows = buildLocalDisplayRows(
				displayedPlaylistData,
				expandedBvids,
				multiPageCountMap,
				fetchedPartsByBvid,
				loadingBvids,
				{
					collapseEnabled: !selectMode && !startSearch && !isMultiPage,
					disableMultiPageBadges: isMultiPage,
				},
			)
			const targetRowIndex = rows.findIndex((row) => {
				if (row.kind === 'track' || row.kind === 'multipage-part') {
					return row.track.uniqueKey === currentTrackKey
				}
				if (row.kind === 'multipage-group') {
					return row.parts.some((p) => p.uniqueKey === currentTrackKey)
				}
				return false
			})
			void listRef.current?.scrollToIndex({
				index: targetRowIndex !== -1 ? targetRowIndex : currentTrackIndex,
				animated: true,
				viewPosition: 0.5,
			})
			setVisibleTrackKeys((keys) =>
				keys.includes(currentTrackKey) ? keys : [...keys, currentTrackKey],
			)
			setIsLocatingCurrentTrack(false)
			return
		}

		if (isSortedReady) {
			setIsLocatingCurrentTrack(false)
			return
		}

		if (hasNextPagePlaylistData && !isFetchingNextPagePlaylistData) {
			const loadedPageCount = playlistData?.pages.length ?? 0
			if (lastCurrentTrackLookupPageCountRef.current === loadedPageCount) {
				setIsLocatingCurrentTrack(false)
				return
			}
			lastCurrentTrackLookupPageCountRef.current = loadedPageCount
			void fetchNextPagePlaylistData().catch(() => {
				setIsLocatingCurrentTrack(false)
			})
			return
		}

		if (!hasNextPagePlaylistData) {
			setIsLocatingCurrentTrack(false)
		}
	}, [
		currentTrackIndex,
		currentTrackKey,
		displayedPlaylistData,
		expandedBvids,
		fetchNextPagePlaylistData,
		fetchedPartsByBvid,
		hasNextPagePlaylistData,
		isFetchingNextPagePlaylistData,
		isLocatingCurrentTrack,
		isMultiPage,
		isSortedPending,
		isSortedReady,
		listRef,
		loadingBvids,
		multiPageCountMap,
		playlistData?.pages.length,
		selectMode,
		startSearch,
	])

	const shareMembers = useSharedPlaylistMembers(playlistMetadata?.shareId)
	const isSharedSubscriber = playlistMetadata?.shareRole === 'subscriber'
	const isSharedLoggedOut = !!playlistMetadata?.shareId && !bbplayerToken
	const coverRef = useImage(
		resolveBilibiliImageUrl(playlistMetadata?.coverUrl) ?? '',
		{
			onError: () => void 0,
		},
	)

	const {
		backgroundColor,
		primaryButtonColor,
		primaryButtonTextColor,
		secondaryButtonContainerColor,
		secondaryButtonIconColor,
	} = usePlaylistBackgroundColor(coverRef, theme.dark, colors.background)

	const { mutate: syncPlaylist } = usePlaylistSync()
	const { mutate: deletePlaylist } = useDeletePlaylist()
	const { mutate: editPlaylistMetadata } = useEditPlaylistMetadata()
	const { mutate: deleteTrackFromLocalPlaylist } =
		useBatchDeleteTracksFromLocalPlaylist()
	const { mutate: reorderTrack, isPending: isReorderingTrack } =
		useReorderLocalPlaylistTrack()
	const { mutate: pullSharedPlaylist, isPending: isPullingShared } =
		usePullSharedPlaylist()

	const presentMembersSheet = useCallback(() => {
		if (membersSheetRef.current) {
			void membersSheetRef.current.present()
			return
		}
		setMembersSheetMounted(true)
	}, [])

	const presentSyncFailuresSheet = useCallback(() => {
		if (syncFailuresSheetRef.current) {
			void syncFailuresSheetRef.current.present()
			return
		}
		setSyncFailuresSheetMounted(true)
	}, [])

	const handlePressShareMember = () => {
		if (isSharedLoggedOut) {
			toast.error('登陆 BBPlayer 账号后才能查看共享成员')
			return
		}
		if (playlistMetadata?.shareId) {
			presentMembersSheet()
		}
	}

	const onClickDeletePlaylist = () => {
		deletePlaylist(
			{ playlistId: Number(id) },
			{
				onSuccess: () => {
					clearBlockedTracksForPlaylist(Number(id))
					router.back()
				},
			},
		)
	}

	const handleSync = () => {
		if (!playlistMetadata || !playlistMetadata.remoteSyncId) {
			toast.error(
				'无法同步，因为未找到播放列表元数据或\u2009remoteSyncId\u2009为空',
			)
			return
		}

		if (playlistMetadata.type === 'favorite') {
			const { expandMultiPageOnSync } = useAppStore.getState().settings
			if (expandMultiPageOnSync === null) {
				openModal('SyncOptions', {
					favoriteId: playlistMetadata.remoteSyncId,
				})
				return
			}
			openModal(
				'PlaylistSyncProgress',
				{
					remoteId: playlistMetadata.remoteSyncId,
					type: 'favorite',
					expandMultiPage: expandMultiPageOnSync,
				},
				{ dismissible: false },
			)
			return
		}

		if (playlistMetadata.type === 'series') {
			openModal(
				'PlaylistSyncProgress',
				{
					remoteId: playlistMetadata.remoteSyncId,
					type: 'series',
				},
				{ dismissible: false },
			)
			return
		}

		const toastId = 'sync-playlist'
		toast.show('同步中...', { id: toastId, duration: Infinity })
		syncPlaylist({
			remoteSyncId: playlistMetadata.remoteSyncId,
			type: playlistMetadata.type,
			toastId,
		})
	}

	const { playAll, handleTrackPress, playMultiPageGroup } =
		useLocalPlaylistPlayer(
			Number(id),
			isOffline,
			playableOfflineKeys,
			effectiveSort,
		)

	const multiPageParts = useMemo(
		() =>
			isMultiPage
				? (allPlaylistTracks ?? []).filter(
						(track) => track.source === 'bilibili',
					)
				: [],
		[isMultiPage, allPlaylistTracks],
	)

	const { resumePart, isResumePartInPlayer, resumeCard } = useMultiPageResume(
		multiPageParts[0]?.bilibiliMetadata.bvid,
		multiPageParts,
	)

	const [pendingLocateKey, setPendingLocateKey] = useState<string>()

	useEffect(() => {
		if (!pendingLocateKey || pendingLocateKey !== currentTrackKey) return
		setPendingLocateKey(undefined)
		locateCurrentTrack()
	}, [pendingLocateKey, currentTrackKey, locateCurrentTrack])

	const handleResume = useCallback(() => {
		if (!resumePart) return

		if (isResumePartInPlayer) {
			void Orpheus.play()
		} else {
			void playAll(resumePart.uniqueKey)
		}

		setPendingLocateKey(resumePart.uniqueKey)
	}, [resumePart, isResumePartInPlayer, playAll])
	const pullingIcon = useMemo(
		() => () => (
			<ActivityIndicator
				size='small'
				color={colors.primary}
			/>
		),
		[colors.primary],
	)

	const deleteTrack = (trackId: number) => {
		deleteTrackFromLocalPlaylist({
			trackIds: [trackId],
			playlistId: Number(id),
		})
	}

	const isSyncedBilibiliPlaylist = isBilibiliSyncedPlaylist(playlistMetadata)

	const trackMenuItems = useLocalPlaylistMenu({
		deleteTrack,
		openAddToPlaylistModal: (track) =>
			openModal('UpdateTrackLocalPlaylists', { track }),
		openEditTrackModal: (track) => openModal('EditTrackMetadata', { track }),
		playlist: playlistMetadata,
		isReadOnly: isSharedSubscriber,
		blockedTrackKeys,
	})

	const allSelectedBlocked = useMemo(() => {
		if (!isSyncedBilibiliPlaylist || selected.size === 0) return false
		const matched = allLoadedTracks.filter((t) => selected.has(t.id))
		if (matched.length === 0) return false
		return matched.every((t) => blockedTrackKeys.has(t.uniqueKey))
	}, [isSyncedBilibiliPlaylist, selected, allLoadedTracks, blockedTrackKeys])

	const batchToggleBlockSelectedTracks = async () => {
		if (selected.size === 0) {
			toast.info('请先选择歌曲')
			return
		}
		setIsResolvingSelection(true)
		try {
			const tracksResult = await playlistService.getPlaylistTracks(Number(id))
			if (tracksResult.isErr()) {
				toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
				return
			}
			const keys = tracksResult.value
				.filter((track) => selected.has(track.id))
				.map((track) => track.uniqueKey)
			if (keys.length === 0) {
				toast.info('未找到可操作的歌曲')
				return
			}
			const result = toggleTracksBlockedInPlaylist(Number(id), keys)
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			toast.success(
				result.blocked
					? `已屏蔽 ${result.count} 首曲目，将不会被加入播放队列`
					: `已取消屏蔽 ${result.count} 首曲目`,
			)
		} finally {
			setIsResolvingSelection(false)
		}
	}

	const deleteSelectedTracks = () => {
		if (selected.size === 0) return
		deleteTrackFromLocalPlaylist({
			trackIds: Array.from(selected),
			playlistId: Number(id),
		})
		exitSelectMode()
	}

	const canDeleteTracks =
		(playlistMetadata.type === 'local' && !isSharedSubscriber) ||
		isSyncedBilibiliPlaylist
	const hasBilibiliCookie = useAppStore((state) => state.hasBilibiliCookie())
	const myMid = useAppStore(
		(state) =>
			state.bilibiliCookie?.DedeUserID ??
			(state.bilibiliUserInfo?.mid
				? String(state.bilibiliUserInfo.mid)
				: undefined),
	)
	const isSyncedFavorite =
		playlistMetadata.type === 'favorite' &&
		playlistMetadata.remoteSyncId !== null
	const isOwnSyncedFavorite =
		isSyncedFavorite &&
		hasBilibiliCookie &&
		(!playlistMetadata.author?.remoteId ||
			!myMid ||
			playlistMetadata.author.remoteId === myMid)

	const executeSyncedFavoriteDelete = async (syncRemoveRemote: boolean) => {
		const selectedIds = Array.from(selected)
		if (selectedIds.length === 0) return
		if (syncRemoveRemote && playlistMetadata.remoteSyncId !== null) {
			const remoteFavId = playlistMetadata.remoteSyncId
			setIsResolvingSelection(true)
			try {
				const tracksResult = await playlistService.getPlaylistTracks(Number(id))
				if (tracksResult.isErr()) {
					toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
					return
				}
				const bvids = Array.from(
					new Set(
						tracksResult.value
							.filter(
								(track): track is BilibiliTrack =>
									selected.has(track.id) && track.source === 'bilibili',
							)
							.map((track) => track.bilibiliMetadata.bvid)
							.filter(Boolean),
					),
				)
				if (bvids.length > 0) {
					const toastId = `sync-fav-del-${Date.now()}`
					toast.loading('正在从 B 站收藏夹同步移除…', {
						id: toastId,
						duration: Infinity,
					})
					const remoteRes = await syncLocalToBilibiliService.executeBatchRemove(
						remoteFavId,
						bvids,
					)
					toast.dismiss(toastId)
					if (remoteRes.isErr()) {
						toastAndLogError(
							'从 B 站收藏夹同步移除失败（若非本人收藏夹可取消勾选同步移除）',
							remoteRes.error,
							SCOPE,
						)
						return
					}
					void queryClient.invalidateQueries({
						queryKey: favoriteListQueryKeys.infiniteFavoriteList(remoteFavId),
					})
				}
			} finally {
				setIsResolvingSelection(false)
			}
		}
		deleteTrackFromLocalPlaylist({
			trackIds: selectedIds,
			playlistId: Number(id),
		})
		exitSelectMode()
	}

	const confirmDeleteSelectedTracks = () => {
		if (selected.size === 0) {
			toast.info('请先选择歌曲')
			return
		}
		if (!isSyncedBilibiliPlaylist) {
			alert(
				'移除歌曲',
				`确定从播放列表移除选中的 ${selected.size} 首歌曲？`,
				[{ text: '取消' }, { text: '确定', onPress: deleteSelectedTracks }],
				{ cancelable: true },
			)
			return
		}
		if (isSyncedFavorite) {
			const syncRemoveChoice = { value: isOwnSyncedFavorite }
			alert(
				'移除歌曲',
				<SyncedFavoriteDeleteConfirmContent
					count={selected.size}
					initialSyncRemove={isOwnSyncedFavorite}
					canSyncRemoveRemote={isOwnSyncedFavorite}
					onSyncRemoveChange={(checked) => {
						syncRemoveChoice.value = checked
					}}
					colors={colors}
				/>,
				[
					{ text: '取消' },
					{
						text: '确定',
						onPress: () => {
							void executeSyncedFavoriteDelete(syncRemoveChoice.value)
						},
					},
				],
				{ cancelable: true },
			)
			return
		}
		alert(
			'移除歌曲',
			<View style={styles.deleteDialogContent}>
				<Text variant='bodyMedium'>
					{`确定从播放列表移除选中的 ${selected.size} 首歌曲？`}
				</Text>
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant }}
				>
					提醒：此歌单为云端同步歌单，删除仅从本地移除（不会影响 B
					站原列表），下次同步时可能会重新恢复。
				</Text>
			</View>,
			[{ text: '取消' }, { text: '确定', onPress: deleteSelectedTracks }],
			{ cancelable: true },
		)
	}

	const clearInvalidVideos = async () => {
		const tracksResult = await playlistService.getPlaylistTracks(Number(id))
		if (tracksResult.isErr()) {
			toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
			return
		}

		const invalidTrackIds = tracksResult.value
			.filter(
				(track) =>
					track.source === 'bilibili' && !track.bilibiliMetadata.videoIsValid,
			)
			.map((track) => track.id)
		if (invalidTrackIds.length === 0) {
			toast.info('没有需要清除的失效视频')
			return
		}

		deleteTrackFromLocalPlaylist({
			trackIds: invalidTrackIds,
			playlistId: Number(id),
		})
	}

	const getSelectionScopeTracks = async () => {
		const tracksResult =
			startSearch && deferredQuery.trim()
				? await playlistService.searchTrackInPlaylist(Number(id), deferredQuery)
				: await playlistService.getPlaylistTracks(Number(id))
		if (tracksResult.isErr()) {
			toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
			return null
		}
		return tracksResult.value
	}

	const selectAllTracks = async () => {
		setIsResolvingSelection(true)
		try {
			const tracks = await getSelectionScopeTracks()
			if (!tracks) {
				setIsResolvingSelection(false)
				return
			}
			const allIds = tracks.map((track) => track.id)
			const isAllSelected =
				allIds.length > 0 && allIds.every((trackId) => selected.has(trackId))
			setSelected(isAllSelected ? new Set() : new Set(allIds))
			setIsResolvingSelection(false)
		} catch {
			setIsResolvingSelection(false)
		}
	}

	const invertSelectedTracks = async () => {
		setIsResolvingSelection(true)
		try {
			const tracks = await getSelectionScopeTracks()
			if (!tracks) return
			setSelected(
				new Set(
					tracks
						.filter((track) => !selected.has(track.id))
						.map((track) => track.id),
				),
			)
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
		} finally {
			setIsResolvingSelection(false)
		}
	}

	const batchDownloadSelectedTracks = async () => {
		if (selected.size === 0) {
			toast.info('请先选择歌曲')
			return
		}
		setIsResolvingSelection(true)
		try {
			const tracksResult = await playlistService.getPlaylistTracks(Number(id))
			if (tracksResult.isErr()) {
				toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
				return
			}
			const selectedTracks = tracksResult.value.filter((track) =>
				selected.has(track.id),
			)
			const count = await batchDownloadTracks(selectedTracks, { scope: SCOPE })
			if (count > 0) {
				exitSelectMode()
			}
		} finally {
			setIsResolvingSelection(false)
		}
	}

	const likedPlaylistId = useAppStore((state) => state.settings.likedPlaylistId)
	const isLikedPlaylist =
		(typeof likedPlaylistId === 'number' &&
			playlistMetadata.id === likedPlaylistId) ||
		(playlistMetadata.type === 'local' &&
			playlistMetadata.title === LIKED_PLAYLIST_TITLE)

	const openBatchAddTracksModal = async () => {
		setIsResolvingSelection(true)
		try {
			const tracksResult = await playlistService.getPlaylistTracks(Number(id))
			if (tracksResult.isErr()) {
				toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
				setIsResolvingSelection(false)
				return
			}
			const selectedTracks = tracksResult.value.filter((track) =>
				selected.has(track.id),
			)
			openModal('BatchAddTracksToLocalPlaylist', {
				payloads: selectedTracks.map((track) => ({
					track: { ...track, artistId: track.artist?.id },
					artist: track.artist!,
				})),
			})
			setIsResolvingSelection(false)
		} catch {
			setIsResolvingSelection(false)
		}
	}

	const openBatchAddToBilibiliFavModal = async () => {
		if (selected.size === 0) return
		setIsResolvingSelection(true)
		try {
			const tracksResult = await playlistService.getPlaylistTracks(Number(id))
			if (tracksResult.isErr()) {
				toastAndLogError('获取播放列表歌曲失败', tracksResult.error, SCOPE)
				setIsResolvingSelection(false)
				return
			}
			const bvids = Array.from(
				new Set(
					tracksResult.value
						.filter(
							(track): track is BilibiliTrack =>
								selected.has(track.id) && track.source === 'bilibili',
						)
						.map((track) => track.bilibiliMetadata.bvid)
						.filter(Boolean),
				),
			)
			setIsResolvingSelection(false)
			if (bvids.length === 0) {
				toast.info('所选歌曲中没有 B 站曲目')
				return
			}
			openModal('AddVideoToBilibiliFavorite', { bvids })
		} catch {
			setIsResolvingSelection(false)
		}
	}

	/** 防止重复处理共享歌单被删除的场景 */
	const handledRemoteDeletionRef = useRef(false)

	useEffect(() => {
		handledRemoteDeletionRef.current = false
	}, [id])

	useEffect(() => {
		if (typeof id !== 'string') {
			router.replace('/+not-found')
		}
	}, [id, router])

	usePreventRemove(startSearch || selectMode, () => {
		if (startSearch) setStartSearch(false)
		if (selectMode) exitSelectMode()
	})

	useEffect(() => {
		searchbarHeight.set(
			withSpring(startSearch ? SEARCHBAR_HEIGHT : 0, SPRING_SMOOTH),
		)
	}, [searchbarHeight, startSearch])

	useEffect(() => {
		if (typeof id !== 'string') return
		if (!playlistMetadata?.shareId || !playlistMetadata.shareRole) return
		if (isOffline) return
		if (!bbplayerToken) return
		pullSharedPlaylist(
			{ playlistId: Number(id) },
			{
				onError: (error) => {
					if (
						handledRemoteDeletionRef.current ||
						!(error instanceof CustomError) ||
						error.type !== 'SharedPlaylistDeleted'
					) {
						return
					}
					handledRemoteDeletionRef.current = true
					toast.error('共享者已删除该歌单，已为你移除本地副本')
					deletePlaylist(
						{ playlistId: Number(id) },
						{
							onSuccess: () => {
								clearBlockedTracksForPlaylist(Number(id))
								router.back()
							},
						},
					)
				},
			},
		)
	}, [
		id,
		isOffline,
		playlistMetadata?.shareId,
		playlistMetadata?.shareRole,
		bbplayerToken,
		handledRemoteDeletionRef,
		deletePlaylist,
		router,
		pullSharedPlaylist,
	])

	const { data: syncFailures } = useLiveQuery(
		db
			.select({ id: schema.playlistSyncQueue.id })
			.from(schema.playlistSyncQueue)
			.where(
				and(
					eq(schema.playlistSyncQueue.playlistId, playlistMetadata?.id ?? -1),
					eq(schema.playlistSyncQueue.status, 'failed'),
				),
			)
			.limit(1),
	)
	const hasSyncFailures =
		!!playlistMetadata?.shareId && (syncFailures?.length ?? 0) > 0

	const searchbarAnimatedStyle = useAnimatedStyle(() => ({
		height: Math.max(0, searchbarHeight.value),
		opacity: Math.max(0, Math.min(1, searchbarHeight.value / SEARCHBAR_HEIGHT)),
	}))

	const listHeaderHeightRef = useRef(0)
	const displayedPlaylistDataRef = useRef(displayedPlaylistData)
	const allLoadedSortKeysRef = useRef(allLoadedSortKeys)
	const optimisticTracksRef = useRef(optimisticTracks)
	useEffect(() => {
		displayedPlaylistDataRef.current = displayedPlaylistData
	}, [displayedPlaylistData])
	useEffect(() => {
		allLoadedSortKeysRef.current = allLoadedSortKeys
	}, [allLoadedSortKeys])
	useEffect(() => {
		optimisticTracksRef.current = optimisticTracks
	}, [optimisticTracks])

	const canDragReorder =
		selectMode &&
		playlistMetadata.type === 'local' &&
		!startSearch &&
		!isSorted &&
		!isSharedSubscriber

	const getHeaderOffset = useCallback(() => listHeaderHeightRef.current, [])

	const scrollToOffset = useCallback(
		(offset: number) => {
			void listRef.current?.scrollToOffset({ offset, animated: false })
		},
		[listRef],
	)

	const handleCommitReorder = useCallback(
		(from: number, to: number) => {
			if (from === to) return
			const currentTracks = displayedPlaylistDataRef.current
			const currentSortKeys = allLoadedSortKeysRef.current
			const movedTrack = currentTracks[from]
			if (!movedTrack) return

			const clamped = Math.max(0, Math.min(to, currentTracks.length - 1))
			// 显示为 DESC 排序：index 0 = 最高 sort_key，index N-1 = 最低 sort_key
			// 向下拖（clamped > from）：新位置夹在 [clamped] 和 [clamped+1] 之间
			// 向上拖（clamped < from）：新位置夹在 [clamped-1] 和 [clamped] 之间
			let prevSortKey: string | null
			let nextSortKey: string | null
			if (to > from) {
				// 向列表底部方向移动（sort_key 降低）
				// 如果已经到了加载的末尾，且还有下一页，那么 prevSortKey 应该是下一页的第一条的 key
				const isAtEnd = clamped === currentSortKeys.length - 1
				const nextPageFirstSortKey =
					playlistData?.pages[playlistData.pages.length - 1]
						?.nextPageFirstSortKey
				prevSortKey =
					currentSortKeys[clamped + 1] ??
					(isAtEnd && hasNextPagePlaylistData ? nextPageFirstSortKey : null) ??
					null
				nextSortKey = currentSortKeys[clamped] ?? null
			} else {
				// 向列表顶部方向移动（sort_key 升高）
				prevSortKey = currentSortKeys[clamped] ?? null
				nextSortKey = currentSortKeys[clamped - 1] ?? null
			}

			const nextTracks = [...currentTracks]
			const [removed] = nextTracks.splice(from, 1)
			if (removed) {
				nextTracks.splice(clamped, 0, removed)
				setOptimisticTracks(nextTracks)
			}

			reorderTrack(
				{
					playlistId: Number(id),
					trackId: movedTrack.id,
					prevSortKey,
					nextSortKey,
				},
				{
					onError: () => setOptimisticTracks(null),
				},
			)
		},
		[hasNextPagePlaylistData, id, playlistData, reorderTrack],
	)

	const {
		activeDrag,
		isDragging,
		contextValue,
		ghostY,
		liftProgress,
		startDrag,
		updateDrag,
		endDrag,
		cancelDrag,
		handleScroll,
		handleLayout,
		handleContentSizeChange,
	} = useBiliMusicReorder({
		rowHeight: SELECT_MODE_ITEM_HEIGHT,
		itemCount: displayedPlaylistData.length,
		edgeZone: 80,
		scrollStep: 8,
		getHeaderOffset,
		scrollToOffset,
		onCommitReorder: handleCommitReorder,
	})

	useEffect(() => {
		if (!canDragReorder) {
			cancelDrag()
		}
	}, [canDragReorder, cancelDrag])

	const handleDragStart = useCallback(
		(trackIndex: number, _trackId: number, absoluteY: number) => {
			if (isReorderingTrack || optimisticTracksRef.current !== null) return
			startDrag(trackIndex, absoluteY)
		},
		[isReorderingTrack, startDrag],
	)

	const handleDragUpdate = updateDrag
	const handleDragEnd = endDrag

	const draggedTrack =
		activeDrag !== null ? displayedPlaylistData[activeDrag.from] : null

	const menuActions = useMenuActions(addPlaylistMenuItems)

	function addPlaylistMenuItems(menu: MenuBuilder) {
		const isLocal = playlistMetadata.type === 'local'

		menu.add({
			title: '播放器偏好',
			image: PREFERRED_ICON,
			onPress: () => setPlayerPreferenceVisible(true),
		})

		menu.add({
			title: '排序方式',
			image: SORT_ICON,
			subactions: PLAYLIST_SORT_OPTIONS.map((option) => ({
				id: `sort.${getPlaylistSortId(option)}`,
				title: getPlaylistSortLabel(option),
				state:
					getPlaylistSortId(option) === getPlaylistSortId(sort) ? 'on' : 'off',
				onPress: () => setSort(option),
			})),
		})

		if (isLocal && !isSharedSubscriber) {
			menu.add({
				title: '手动调整顺序',
				image: REORDER_ICON,
				onPress: () => {
					if (isSorted) {
						setSort(DEFAULT_PLAYLIST_SORT)
						toast.info('已切换回自定义顺序')
					}
					enterSelectMode()
				},
			})
		}

		if (playlistMetadata.type === 'dynamic' && !isSharedSubscriber) {
			menu.add({
				title: '添加源歌单',
				image: ADD_ICON,
				onPress: () => {
					openModal('MergePlaylists', { playlistId: playlistMetadata.id })
				},
			})
		}

		if (!isSharedSubscriber) {
			menu.add({
				title: '编辑播放列表信息',
				image: EDIT_ICON,
				onPress: () => {
					openModal('EditPlaylistMetadata', { playlist: playlistMetadata })
				},
			})
		}

		if (
			isLocal &&
			playlistMetadata.validTrackCount < playlistMetadata.itemCount &&
			!isSharedSubscriber
		) {
			menu.add({
				title: '清除失效视频',
				image: DELETE_ICON,
				attributes: { destructive: true },
				onPress: () => {
					alert(
						'清除失效视频',
						'确定从播放列表移除所有失效视频？',
						[
							{ text: '取消' },
							{ text: '确定', onPress: () => void clearInvalidVideos() },
						],
						{ cancelable: true },
					)
				},
			})
		}

		if (
			isLocal &&
			playlistMetadata.remoteSyncId === null &&
			!isSharedSubscriber
		) {
			menu.add({
				title: '同步到 B 站',
				image: SYNC_ICON,
				onPress: () => {
					openModal(
						'SyncLocalToBilibili',
						{ playlistId: playlistMetadata.id },
						{ dismissible: false },
					)
				},
			})
		}

		if (isLocal && !playlistMetadata.shareId) {
			menu.add({
				title: '设为共享歌单',
				image: SHARE_ICON,
				onPress: () => {
					openModal('EnableSharing', { playlistId: playlistMetadata.id })
				},
			})
		}

		const shareId = playlistMetadata.shareId

		if (shareId) {
			menu.add({
				title: '共享设置',
				image: LINK_ICON,
				onPress: () => {
					openModal('EnableSharing', {
						playlistId: playlistMetadata.id,
						shareId,
						shareRole: playlistMetadata.shareRole,
					})
				},
			})
		}

		menu.add({
			title: playlistMetadata.isPinned ? '取消置顶' : '置顶',
			image: playlistMetadata.isPinned ? UNPIN_ICON : PIN_ICON,
			onPress: () => {
				const nextPinned = !playlistMetadata.isPinned
				editPlaylistMetadata({
					playlistId: playlistMetadata.id,
					payload: {
						isPinned: nextPinned,
					},
				})
				if (nextPinned) {
					const currentOrder = useAppStore.getState().settings.playlistOrder
					if (currentOrder && currentOrder.length > 0) {
						useAppStore.getState().setSettings({
							playlistOrder: [
								playlistMetadata.id,
								...currentOrder.filter((pid) => pid !== playlistMetadata.id),
							],
						})
					}
				}
			},
		})

		if (!isLikedPlaylist) {
			menu.add({
				title: '删除播放列表',
				image: DELETE_ICON,
				attributes: { destructive: true },
				onPress: () => {
					alert(
						'删除播放列表',
						deletePlaylistDialogPrompt(playlistMetadata, colors),
						[
							{ text: '取消' },
							{ text: '确定', onPress: onClickDeletePlaylist },
						],
						{ cancelable: true },
					)
				},
			})
		}
	}

	return (
		<View style={[styles.container, { backgroundColor }]}>
			<PlaylistPlayerPreferenceDialog
				playlist={playlistMetadata}
				visible={playerPreferenceVisible}
				onDismiss={() => setPlayerPreferenceVisible(false)}
			/>
			<Appbar.Header
				elevated
				style={{ backgroundColor: 'transparent' }}
			>
				<Appbar.BackAction
					onPress={() => {
						if (selectMode) {
							exitSelectMode()
						} else {
							router.back()
						}
					}}
				/>
				<Appbar.Content
					title={
						selectMode
							? `已选择\u2009${selected.size}\u2009首`
							: playlistMetadata.title
					}
					onPress={handleDoubleTap}
				/>
				{selectMode ? (
					<>
						{playlistMetadata.type === 'local' &&
							!isSharedSubscriber &&
							isSorted && (
								<Appbar.Action
									icon='swap-vertical'
									accessibilityLabel='切换回自定义顺序以拖拽排序'
									onPress={() => {
										setSort(DEFAULT_PLAYLIST_SORT)
										toast.info('已切换回自定义顺序，可拖动右侧把手调整顺序')
									}}
								/>
							)}
						<MultiSelectToolbar
							actions={{
								selectAll: (() => {
									const isAllSelected =
										allLoadedTracks.length > 0 &&
										selected.size >=
											Math.max(
												allLoadedTracks.length,
												playlistMetadata.itemCount,
											)
									return {
										active: isAllSelected,
										accessibilityLabel: isAllSelected ? '取消全选' : '全选',
										disabled: isResolvingSelection,
										onPress: () => void selectAllTracks(),
									}
								})(),
								invertSelect: {
									disabled: isResolvingSelection,
									onPress: () => void invertSelectedTracks(),
								},
								addToLocal: {
									disabled: isResolvingSelection,
									onPress: () => void openBatchAddTracksModal(),
								},
								addToBilibiliFav: {
									disabled: isResolvingSelection,
									onPress: () => void openBatchAddToBilibiliFavModal(),
								},
								download: {
									disabled: isResolvingSelection,
									onPress: () => void batchDownloadSelectedTracks(),
								},
								...(isSyncedBilibiliPlaylist
									? {
											hide: {
												icon: allSelectedBlocked
													? 'eye-outline'
													: 'eye-off-outline',
												active: allSelectedBlocked,
												accessibilityLabel: allSelectedBlocked
													? '取消屏蔽所选曲目'
													: '屏蔽所选曲目',
												disabled: isResolvingSelection || selected.size === 0,
												onPress: () => void batchToggleBlockSelectedTracks(),
											},
										}
									: {}),
								...(canDeleteTracks
									? {
											delete: {
												disabled: isResolvingSelection || selected.size === 0,
												onPress: confirmDeleteSelectedTracks,
											},
										}
									: {}),
							}}
						/>
					</>
				) : (
					<>
						{playlistMetadata.shareId && hasSyncFailures && (
							<Appbar.Action
								icon='alert-circle'
								color={colors.error}
								onPress={presentSyncFailuresSheet}
								accessibilityLabel='同步失败'
							/>
						)}
						{isPullingShared && (
							<Appbar.Action
								icon={pullingIcon}
								disabled
							/>
						)}
						<Appbar.Action
							icon={startSearch ? 'close' : 'magnify'}
							onPress={() => setStartSearch((prev) => !prev)}
						/>
						<MenuView {...menuActions}>
							<Appbar.Action icon='dots-vertical' />
						</MenuView>
					</>
				)}
			</Appbar.Header>

			{/* 搜索框 */}
			<Animated.View
				style={[styles.searchbarContainer, searchbarAnimatedStyle]}
			>
				<SearchBar
					placeholder='搜索歌曲'
					onChangeText={setSearchQuery}
					value={searchQuery}
				/>
			</Animated.View>

			<View
				style={{ flex: 1, overflow: 'hidden' }}
				onLayout={(e) => {
					handleLayout(e.nativeEvent.layout.height)
				}}
			>
				<ReorderableListProvider value={contextValue}>
					<LocalTrackList
						listRef={listRef}
						isStale={searchQuery !== deferredQuery || isSortedPending}
						tracks={displayedPlaylistData ?? []}
						playlist={playlistMetadata}
						handleTrackPress={handleTrackPress}
						trackMenuItems={trackMenuItems}
						selection={selection}
						isOffline={isOffline}
						isSearching={startSearch}
						playableOfflineKeys={playableOfflineKeys}
						blockedTrackKeys={blockedTrackKeys}
						onBatchToggleBlockKeys={
							isSyncedBilibiliPlaylist
								? (keys) => {
										const result = toggleTracksBlockedInPlaylist(
											Number(id),
											keys,
										)
										void Haptics.performHaptics(
											Haptics.AndroidHaptics.Context_Click,
										)
										toast.success(
											result.blocked
												? `已屏蔽 ${result.count} 个分 P`
												: `已取消屏蔽 ${result.count} 个分 P`,
										)
									}
								: undefined
						}
						downloadStatus={downloadStatus}
						onDeleteTrack={
							playlistMetadata.type === 'local' && !isSharedSubscriber
								? deleteTrack
								: undefined
						}
						onDeleteTracks={
							playlistMetadata.type === 'local' && !isSharedSubscriber
								? (trackIds) =>
										deleteTrackFromLocalPlaylist({
											trackIds,
											playlistId: Number(id),
										})
								: undefined
						}
						expandedBvids={expandedBvids}
						fetchedPartsByBvid={fetchedPartsByBvid}
						loadingBvids={loadingBvids}
						multiPageCountMap={multiPageCountMap}
						onToggleMultiPageExpand={handleToggleMultiPageExpand}
						onPlayMultiPageGroup={playMultiPageGroup}
						currentTrackKey={currentTrackKey}
						onViewableTrackKeysChange={setVisibleTrackKeys}
						scrollEnabled={!isDragging}
						onEndReached={
							hasNextPagePlaylistData &&
							!startSearch &&
							!isSortedReady &&
							!isFetchingNextPagePlaylistData
								? () => fetchNextPagePlaylistData()
								: undefined
						}
						onDragStart={canDragReorder ? handleDragStart : undefined}
						onDragUpdate={canDragReorder ? handleDragUpdate : undefined}
						onDragEnd={canDragReorder ? handleDragEnd : undefined}
						insertAfterIndex={null}
						viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
						onScroll={(e) => {
							handleScroll(e.nativeEvent.contentOffset.y)
						}}
						onContentSizeChange={(_w, height) => {
							handleContentSizeChange(height)
						}}
						ListHeaderComponent={
							<View
								onLayout={(e) => {
									listHeaderHeightRef.current = e.nativeEvent.layout.height
								}}
							>
								<PlaylistHeader
									coverRef={coverRef}
									playlist={playlistMetadata}
									totalDuration={playlistMetadata.totalDuration}
									onClickPlayAll={playAll}
									resumeCard={resumeCard}
									onClickResume={handleResume}
									onClickSync={handleSync}
									onClickCopyToLocalPlaylist={() =>
										openModal('DuplicateLocalPlaylist', {
											sourcePlaylistId: Number(id),
											rawName: playlistMetadata.title,
										})
									}
									onPressAuthor={(author) =>
										author.remoteId &&
										router.navigate({
											pathname: '/playlist/remote/uploader/[mid]',
											params: { mid: author.remoteId },
										})
									}
									shareMembers={shareMembers}
									onPressShareMember={handlePressShareMember}
									primaryButtonColor={primaryButtonColor}
									primaryButtonTextColor={primaryButtonTextColor}
									secondaryButtonContainerColor={secondaryButtonContainerColor}
									secondaryButtonIconColor={secondaryButtonIconColor}
								/>
								{isSharedLoggedOut && (
									<View
										style={[
											styles.syncPausedNotice,
											{ backgroundColor: colors.surfaceVariant },
										]}
									>
										<Text
											variant='bodyMedium'
											style={{ color: colors.onSurfaceVariant }}
										>
											登录 BBPlayer
											账号后才能使用共享同步功能。当前修改会保存在本地，并在下次登录后继续同步。
										</Text>
									</View>
								)}
							</View>
						}
					/>
				</ReorderableListProvider>
				{isCurrentTrackInPlaylist && !startSearch && !isCurrentTrackVisible && (
					<Animated.View
						entering={ZoomIn.springify().damping(18).stiffness(320)}
						exiting={ZoomOut.duration(150)}
						style={styles.locateCurrentTrackButton}
					>
						<IconButton
							icon='crosshairs-gps'
							mode='contained'
							size={32}
							loading={isLocatingCurrentTrack}
							onPress={locateCurrentTrack}
							accessibilityLabel='定位到正在播放的歌曲'
							testID='local-playlist-scroll-to-current'
						/>
					</Animated.View>
				)}

				{activeDrag !== null && draggedTrack && (
					<ReorderableFloatingCard
						ghostY={ghostY}
						liftProgress={liftProgress}
						height={SELECT_MODE_ITEM_HEIGHT}
						liftScale={1.03}
						backgroundColor={colors.elevation.level4}
						borderColor={Color(colors.outlineVariant).alpha(0.6).rgb().string()}
					>
						<TrackListItem
							index={activeDrag.from}
							data={draggedTrack}
							playlist={playlistMetadata}
							selectMode={true}
							isSelected={selected.has(draggedTrack.id)}
							isDraggingOverlay={true}
							toggleSelected={() => void 0}
							enterSelectMode={() => void 0}
							onTrackPress={() => void 0}
							onMenuPress={() => void 0}
							onDragStart={() => void 0}
						/>
					</ReorderableFloatingCard>
				)}
			</View>

			{membersSheetMounted && (
				<SharedPlaylistMembersSheet
					ref={setMembersSheetRef}
					shareId={playlistMetadata.shareId}
				/>
			)}
			{syncFailuresSheetMounted && (
				<SyncFailuresSheet
					ref={setSyncFailuresSheetRef}
					playlistId={playlistMetadata.id}
				/>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	searchbarContainer: { overflow: 'hidden' },
	locateCurrentTrackButton: {
		position: 'absolute',
		right: 16,
		bottom: 86,
	},
	syncPausedNotice: {
		marginHorizontal: 16,
		marginBottom: 12,
		borderRadius: 8,
		paddingHorizontal: 12,
		paddingVertical: 10,
	},
	deleteDialogContent: {
		gap: 8,
	},
	syncRemoveOptionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingVertical: 2,
	},
})
