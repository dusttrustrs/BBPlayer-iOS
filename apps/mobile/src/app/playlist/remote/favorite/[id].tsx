import { useImage } from 'expo-image'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshControl, StyleSheet, View } from 'react-native'
import { Appbar, useTheme } from 'react-native-paper'

import { alert } from '@/components/modals/AlertModal'
import { PlaylistError } from '@/features/playlist/remote/components/PlaylistError'
import { PlaylistHeader } from '@/features/playlist/remote/components/PlaylistHeader'
import { TrackList } from '@/features/playlist/remote/components/RemoteTrackList'
import useCheckLinkedToPlaylist from '@/features/playlist/remote/hooks/useCheckLinkedToLocalPlaylist'
import { usePlaylistMenu } from '@/features/playlist/remote/hooks/usePlaylistMenu'
import { useRemotePlaylist } from '@/features/playlist/remote/hooks/useRemotePlaylist'
import { useTrackSelection } from '@/features/playlist/remote/hooks/useTrackSelection'
import { batchDownloadTracks } from '@/features/playlist/shared/batchDownloadTracks'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import { PlaylistPageSkeleton } from '@/features/playlist/skeletons/PlaylistSkeleton'
import { useBatchDeleteFavoriteListContents } from '@/hooks/mutations/bilibili/favorite'
import { useInfiniteFavoriteList } from '@/hooks/queries/bilibili/favorite'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useDoubleTapScrollToTop } from '@/hooks/ui/useDoubleTapScrollToTop'
import { usePlaylistBackgroundColor } from '@/hooks/ui/usePlaylistBackgroundColor'
import { bv2av } from '@/lib/api/bilibili/utils'
import { recordMultiPageCountsBatch } from '@/lib/cache/multiPageCache'
import type { BilibiliFavoriteListContent } from '@/types/apis/bilibili'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { resolveBilibiliImageUrl } from '@/utils/imageUrl'
import toast from '@/utils/toast'

const mapApiItemToTrack = (
	apiItem: BilibiliFavoriteListContent,
): BilibiliTrack => {
	return {
		id: bv2av(apiItem.bvid),
		uniqueKey: `bilibili::${apiItem.bvid}`,
		source: 'bilibili',
		title: apiItem.title,
		artist: {
			id: apiItem.upper.mid,
			name: apiItem.upper.name,
			remoteId: apiItem.upper.mid.toString(),
			source: 'bilibili',
			avatarUrl: apiItem.upper.face,
			createdAt: new Date(apiItem.pubdate),
			updatedAt: new Date(apiItem.pubdate),
		},
		coverUrl: apiItem.cover,
		duration: apiItem.duration,
		createdAt: new Date(apiItem.pubdate),
		updatedAt: new Date(apiItem.pubdate),
		bilibiliMetadata: {
			bvid: apiItem.bvid,
			cid: null,
			isMultiPage: false,
			videoIsValid: apiItem.attr === 0,
			pageCount: apiItem.page,
		},
	}
}

export default function FavoritePage() {
	const isListReady = useScreenTransitionReady()
	const { id } = useLocalSearchParams<{ id: string }>()
	const theme = useTheme()
	const { colors } = theme
	const router = useRouter()
	const [refreshing, setRefreshing] = useState(false)
	const linkedPlaylistId = useCheckLinkedToPlaylist(Number(id), 'favorite')
	const { data: personalInfo } = usePersonalInformation()
	const { mutate: batchDeleteFavorite } = useBatchDeleteFavoriteListContents()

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
	const openModal = useModalStore((state) => state.open)

	const { listRef, handleDoubleTap } = useDoubleTapScrollToTop()

	const {
		data: favoriteData,
		isPending: isFavoriteDataPending,
		isError: isFavoriteDataError,
		fetchNextPage,
		refetch,
		hasNextPage,
		isFetchingNextPage,
	} = useInfiniteFavoriteList(Number(id))
	const tracks = useMemo(() => {
		return (
			favoriteData?.pages
				.flatMap((page) => page.medias ?? [])
				.map(mapApiItemToTrack) ?? []
		)
	}, [favoriteData])

	const isOwnFavorite =
		!!personalInfo?.mid &&
		personalInfo.mid === favoriteData?.pages[0]?.info?.upper?.mid

	useEffect(() => {
		const entries =
			favoriteData?.pages
				.flatMap((page) => page.medias ?? [])
				.map((item) => ({ bvid: item.bvid, count: item.page })) ?? []
		if (entries.length > 0) {
			recordMultiPageCountsBatch(entries)
		}
	}, [favoriteData])

	const coverRef = useImage(
		resolveBilibiliImageUrl(favoriteData?.pages[0]?.info?.cover) ?? '',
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

	const { playTrack } = useRemotePlaylist()

	const trackMenuItems = usePlaylistMenu(playTrack)

	const handleSync = useCallback(() => {
		if (favoriteData?.pages.flatMap((page) => page.medias).length === 0) {
			toast.info('收藏夹为空，无需同步')
			return
		}

		const { expandMultiPageOnSync } = useAppStore.getState().settings
		if (expandMultiPageOnSync === null) {
			openModal('SyncOptions', {
				favoriteId: Number(id),
				shouldRedirectToLocalPlaylist: true,
			})
			return
		}
		openModal(
			'PlaylistSyncProgress',
			{
				remoteId: Number(id),
				type: 'favorite',
				shouldRedirectToLocalPlaylist: true,
				expandMultiPage: expandMultiPageOnSync,
			},
			{ dismissible: false },
		)
	}, [favoriteData?.pages, id, openModal])

	useEffect(() => {
		if (typeof id !== 'string') {
			router.replace('/+not-found')
		}
	}, [id, router])

	if (typeof id !== 'string') {
		return null
	}

	if (isFavoriteDataPending || !isListReady) {
		return <PlaylistPageSkeleton animate={isListReady} />
	}

	if (isFavoriteDataError) {
		return (
			<PlaylistError
				text='加载收藏夹内容失败'
				onRetry={refetch}
			/>
		)
	}

	if (!favoriteData.pages[0].info) {
		return (
			<PlaylistError
				text='收藏夹信息无效或不存在'
				onRetry={refetch}
			/>
		)
	}

	return (
		<View style={[styles.container, { backgroundColor }]}>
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
							: favoriteData.pages[0].info.title
					}
					onPress={handleDoubleTap}
				/>
				{selectMode ? (
					<MultiSelectToolbar
						actions={{
							selectAll: {
								active:
									tracks.length > 0 && tracks.every((t) => selected.has(t.id)),
								accessibilityLabel:
									tracks.length > 0 && tracks.every((t) => selected.has(t.id))
										? '取消全选'
										: '全选',
								onPress: () => {
									const isAllSelected =
										tracks.length > 0 && tracks.every((t) => selected.has(t.id))
									setSelected(
										isAllSelected
											? new Set()
											: new Set(tracks.map((t) => t.id)),
									)
								},
							},
							invertSelect: {
								onPress: () =>
									setSelected(
										new Set(
											tracks
												.filter((t) => !selected.has(t.id))
												.map((t) => t.id),
										),
									),
							},
							addToLocal: {
								onPress: () => {
									const payloads = []
									for (const selectedId of selected) {
										const track = tracks.find((t) => t.id === selectedId)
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
								},
							},
							addToBilibiliFav: {
								onPress: () => {
									const bvids = Array.from(
										new Set(
											tracks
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
								},
							},
							download: {
								onPress: () => {
									const selectedTracks = tracks.filter((t) =>
										selected.has(t.id),
									)
									if (selectedTracks.length === 0) {
										toast.info('请先选择歌曲')
										return
									}
									void batchDownloadTracks(selectedTracks, {
										syncRemoteToLocal: true,
										scope: 'UI.Playlist.Favorite',
									}).then((count) => {
										if (count > 0) exitSelectMode()
									})
								},
							},
							...(isOwnFavorite
								? {
										delete: {
											onPress: () => {
												const bvids = Array.from(
													new Set(
														tracks
															.filter((t) => selected.has(t.id))
															.map((t) => t.bilibiliMetadata.bvid)
															.filter(Boolean),
													),
												)
												if (bvids.length === 0) return
												alert(
													'移出收藏夹',
													`确定从收藏夹移除选中的 ${bvids.length} 首歌曲？`,
													[
														{ text: '取消' },
														{
															text: '确定',
															onPress: () => {
																batchDeleteFavorite({
																	favoriteId: Number(id),
																	bvids,
																})
																exitSelectMode()
															},
														},
													],
													{ cancelable: true },
												)
											},
										},
									}
								: {}),
						}}
					/>
				) : null}
			</Appbar.Header>

			<View style={styles.listContainer}>
				<TrackList
					listRef={listRef}
					tracks={tracks}
					playTrack={playTrack}
					trackMenuItems={trackMenuItems}
					selection={selection}
					enablePlayEntirePlaylist
					onDeleteTrack={
						isOwnFavorite
							? (track) =>
									batchDeleteFavorite({
										favoriteId: Number(id),
										bvids: [track.bilibiliMetadata.bvid],
									})
							: undefined
					}
					ListHeaderComponent={
						<PlaylistHeader
							cover={coverRef ?? undefined}
							title={favoriteData.pages[0].info.title}
							subtitles={`${favoriteData.pages[0].info.upper.name}\u2009•\u2009${favoriteData.pages[0].info.media_count}\u2009首歌曲`}
							description={favoriteData.pages[0].info.intro}
							onClickMainButton={handleSync}
							mainButtonIcon={'sync'}
							linkedPlaylistId={linkedPlaylistId}
							id={id}
							primaryButtonColor={primaryButtonColor}
							primaryButtonTextColor={primaryButtonTextColor}
							secondaryButtonContainerColor={secondaryButtonContainerColor}
							secondaryButtonIconColor={secondaryButtonIconColor}
						/>
					}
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
					onEndReached={hasNextPage ? () => fetchNextPage() : undefined}
					isFetchingNextPage={isFetchingNextPage}
				/>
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
	},
})
