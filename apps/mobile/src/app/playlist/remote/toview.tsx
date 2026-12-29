import { Icon } from '@expo/ui'
import { useImage } from 'expo-image'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshControl, StyleSheet, View } from 'react-native'
import { Appbar, useTheme } from 'react-native-paper'

import { MenuView } from '@/components/common/FunctionalMenu'
import { alert } from '@/components/modals/AlertModal'
import { PlaylistError } from '@/features/playlist/remote/components/PlaylistError'
import { PlaylistHeader } from '@/features/playlist/remote/components/PlaylistHeader'
import { TrackList } from '@/features/playlist/remote/components/RemoteTrackList'
import { usePlaylistMenu } from '@/features/playlist/remote/hooks/usePlaylistMenu'
import { useRemotePlaylist } from '@/features/playlist/remote/hooks/useRemotePlaylist'
import { useTrackSelection } from '@/features/playlist/remote/hooks/useTrackSelection'
import renderToViewItem from '@/features/playlist/remote/toview/components/Item'
import { batchDownloadTracks } from '@/features/playlist/shared/batchDownloadTracks'
import { expandTracksMultiPages } from '@/features/playlist/shared/multiPageHelpers'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import { PlaylistPageSkeleton } from '@/features/playlist/skeletons/PlaylistSkeleton'
import {
	useClearToViewVideoList,
	useDeleteToViewVideo,
} from '@/hooks/mutations/bilibili/video'
import {
	useGetToViewVideoList,
	videoDataQueryKeys,
} from '@/hooks/queries/bilibili/video'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useDoubleTapScrollToTop } from '@/hooks/ui/useDoubleTapScrollToTop'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { usePlaylistBackgroundColor } from '@/hooks/ui/usePlaylistBackgroundColor'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { bv2av } from '@/lib/api/bilibili/utils'
import { recordMultiPageCountsBatch } from '@/lib/cache/multiPageCache'
import { queryClient } from '@/lib/config/queryClient'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import type { BilibiliToViewVideoList } from '@/types/apis/bilibili'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { reportErrorToSentry } from '@/utils/log'
import { addToQueue } from '@/utils/player'
import toast from '@/utils/toast'

const DELETE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete.xml'),
})

const mapApiItemToTrack = (
	apiItem: BilibiliToViewVideoList['list'][0],
): BilibiliTrack & { progress: number } => {
	return {
		id: bv2av(apiItem.bvid),
		uniqueKey: `bilibili::${apiItem.bvid}`,
		source: 'bilibili',
		title: apiItem.title,
		artist: {
			id: apiItem.owner.mid,
			name: apiItem.owner.name,
			remoteId: apiItem.owner.mid.toString(),
			source: 'bilibili',
			avatarUrl: apiItem.owner.face,
			createdAt: new Date(apiItem.pubdate),
			updatedAt: new Date(apiItem.pubdate),
		},
		coverUrl: apiItem.pic,
		duration: apiItem.duration,
		createdAt: new Date(apiItem.pubdate),
		updatedAt: new Date(apiItem.pubdate),
		bilibiliMetadata: {
			bvid: apiItem.bvid,
			cid: apiItem.cid,
			isMultiPage: false,
			videoIsValid: true,
			pageCount: apiItem.count,
		},
		progress: apiItem.progress,
	}
}

export default function ToViewPage() {
	const isListReady = useScreenTransitionReady()
	const router = useRouter()
	const [refreshing, setRefreshing] = useState(false)
	const theme = useTheme()
	const { colors } = theme

	const coverRef = useImage('', {
		onError: () => void 0,
	})
	const {
		backgroundColor,
		primaryButtonColor,
		primaryButtonTextColor,
		secondaryButtonContainerColor,
		secondaryButtonIconColor,
	} = usePlaylistBackgroundColor(coverRef, theme.dark, colors.background)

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
		data: rawToViewData,
		isPending: isToViewDataPending,
		isError: isToViewDataError,
		refetch,
	} = useGetToViewVideoList()
	const { mutate: deleteToViewVideo } = useDeleteToViewVideo()
	const { mutate: clearToViewVideoList } = useClearToViewVideoList()

	const tracksData = useMemo(() => {
		if (!rawToViewData) {
			return []
		}
		return rawToViewData.list.map((item) => mapApiItemToTrack(item))
	}, [rawToViewData])

	useEffect(() => {
		const entries =
			rawToViewData?.list.map((item) => ({
				bvid: item.bvid,
				count: item.count,
			})) ?? []
		if (entries.length > 0) {
			recordMultiPageCountsBatch(entries)
		}
	}, [rawToViewData])

	const { playTrack } = useRemotePlaylist()

	const trackMenuItems = usePlaylistMenu(playTrack)

	const handlePlay = useCallback(async (track: BilibiliTrack) => {
		const createIt = await syncFacade.addTrackToLocal(track)
		if (createIt.isErr()) {
			toastAndLogError(
				'将 track 录入本地失败',
				createIt.error,
				'UI.Playlist.Remote',
			)
			reportErrorToSentry(
				createIt.error,
				'将 track 录入本地失败',
				'UI.Playlist.Remote',
			)
			return
		}
		void addToQueue({
			tracks: [track],
			playNow: true,
			clearQueue: false,
			startFromKey: track.uniqueKey,
			playNext: false,
		})
	}, [])

	const handlePlayAll = useCallback(async () => {
		if (!tracksData || tracksData.length === 0) {
			toast.error('没有可播放的歌曲')
			return
		}

		const toastId = 'expand-mp-toview'
		toast.loading('正在展开分 P 曲目…', { id: toastId, duration: Infinity })
		try {
			const { tracks: expandedTracks } = await expandTracksMultiPages(
				tracksData,
				{ isRemote: true },
			)
			toast.dismiss(toastId)
			await addToQueue({
				tracks: expandedTracks,
				playNow: true,
				clearQueue: true,
				playNext: false,
			})
		} catch (e) {
			toast.dismiss(toastId)
			toastAndLogError('播放全部失败', e, 'UI.Playlist.Remote')
		}
	}, [tracksData])

	const handleBatchDeleteSelected = useCallback(() => {
		const avids = Array.from(selected)
		if (avids.length === 0) return
		alert(
			'移出稍后再看',
			`确定从稍后再看移除选中的 ${avids.length} 首歌曲？`,
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						exitSelectMode()
						void (async () => {
							const toastId = `toview-del-${Date.now()}`
							toast.loading(`正在删除 (0/${avids.length})...`, {
								id: toastId,
								duration: Infinity,
							})
							let okCount = 0
							let failCount = 0
							for (let i = 0; i < avids.length; i++) {
								const res = await bilibiliApi.deleteToViewVideo({
									avid: avids[i],
									deleteAllViewed: false,
								})
								if (res.isOk()) okCount++
								else failCount++
								toast.loading(`正在删除 (${i + 1}/${avids.length})...`, {
									id: toastId,
									duration: Infinity,
								})
							}
							await queryClient.invalidateQueries({
								queryKey: videoDataQueryKeys.getToViewVideoList(),
							})
							if (failCount === 0) {
								toast.success(`已移除 ${okCount} 首歌曲`, {
									id: toastId,
									duration: 2000,
								})
							} else {
								toast.info(`移除完成：成功 ${okCount}，失败 ${failCount}`, {
									id: toastId,
									duration: 3000,
								})
							}
						})()
					},
				},
			],
			{ cancelable: true },
		)
	}, [selected, exitSelectMode])

	const menuActions = useMenuActions([
		{
			title: '清除所有已播放歌曲',
			image: DELETE_ICON,
			onPress: () => {
				deleteToViewVideo({
					deleteAllViewed: true,
					avid: undefined,
				})
			},
		},
		{
			title: '清除所有歌曲',
			image: DELETE_ICON,
			attributes: { destructive: true },
			onPress: () => {
				alert(
					'清除所有稍后再看歌曲',
					'确定要清除所有稍后再看的歌曲吗？',
					[
						{
							text: '取消',
						},
						{
							text: '确定',
							onPress: () => {
								clearToViewVideoList()
							},
						},
					],
					{ cancelable: true },
				)
			},
		},
	])

	if (isToViewDataPending || !isListReady) {
		return <PlaylistPageSkeleton animate={isListReady} />
	}

	if (isToViewDataError) {
		return <PlaylistError text='加载失败' />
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
						selectMode ? `已选择\u2009${selected.size}\u2009首` : '稍后再看'
					}
					onPress={handleDoubleTap}
				/>
				{selectMode ? (
					<MultiSelectToolbar
						actions={{
							selectAll: {
								active:
									tracksData.length > 0 &&
									tracksData.every((t) => selected.has(t.id)),
								accessibilityLabel:
									tracksData.length > 0 &&
									tracksData.every((t) => selected.has(t.id))
										? '取消全选'
										: '全选',
								onPress: () => {
									const isAllSelected =
										tracksData.length > 0 &&
										tracksData.every((t) => selected.has(t.id))
									setSelected(
										isAllSelected
											? new Set()
											: new Set(tracksData.map((t) => t.id)),
									)
								},
							},
							invertSelect: {
								onPress: () =>
									setSelected(
										new Set(
											tracksData
												.filter((t) => !selected.has(t.id))
												.map((t) => t.id),
										),
									),
							},
							addToLocal: {
								onPress: () => {
									const trackMap = new Map(tracksData.map((t) => [t.id, t]))
									const payloads = []
									for (const trackId of selected) {
										const track = trackMap.get(trackId)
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
											tracksData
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
									const selectedTracks = tracksData.filter((t) =>
										selected.has(t.id),
									)
									if (selectedTracks.length === 0) {
										toast.info('请先选择歌曲')
										return
									}
									void batchDownloadTracks(selectedTracks, {
										syncRemoteToLocal: true,
										scope: 'UI.Playlist.ToView',
									}).then((count) => {
										if (count > 0) exitSelectMode()
									})
								},
							},
							delete: {
								disabled: selected.size === 0,
								onPress: handleBatchDeleteSelected,
							},
						}}
					/>
				) : (
					<MenuView {...menuActions}>
						<Appbar.Action icon='dots-vertical' />
					</MenuView>
				)}
			</Appbar.Header>

			<View style={styles.listContainer}>
				<TrackList
					listRef={listRef}
					tracks={tracksData}
					playTrack={handlePlay}
					trackMenuItems={trackMenuItems}
					selection={selection}
					enablePlayEntirePlaylist
					onDeleteTrack={(track) =>
						deleteToViewVideo({
							avid: track.id,
							deleteAllViewed: false,
						})
					}
					ListHeaderComponent={
						<PlaylistHeader
							cover={coverRef ?? undefined}
							coverIcon={{
								name: 'timer-outline',
								backgroundColor: colors.primary,
								color: colors.onPrimary,
							}}
							title={'稍后再看'}
							subtitles={`有\u2009${tracksData.length}\u2009首待播放的歌曲`}
							description={undefined}
							onClickMainButton={handlePlayAll}
							mainButtonIcon={'play'}
							linkedPlaylistId={undefined}
							mainButtonText='播放全部'
							id={'稍后再看'}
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
					// oxlint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-explicit-any -- renderToViewItem 需要一个特化属性 progress，就用 any hack 一下
					renderCustomItem={renderToViewItem as any}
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
