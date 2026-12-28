import { DownloadState, Orpheus } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import { useRouter } from 'expo-router'
import { useCallback } from 'react'

import { alert } from '@/components/modals/AlertModal'
import type { TrackMenuItem } from '@/features/playlist/local/components/LocalPlaylistItem'
import {
	getBlockedTrackKeySet,
	isBilibiliSyncedPlaylist,
	setTracksBlockedInPlaylist,
} from '@/features/playlist/local/utils/blockedTracks'
import { orpheusQueryKeys } from '@/hooks/queries/orpheus'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { queryClient } from '@/lib/config/queryClient'
import type { Playlist, Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import { addToQueue, getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

const PLAY_NEXT_ICON = Icon.select({
	ios: 'arrow.right.to.line.circle',
	android: import('@expo/material-symbols/skip_next.xml'),
})

const BLOCK_ICON = Icon.select({
	ios: 'eye.slash',
	android: import('@expo/material-symbols/visibility_off.xml'),
})

const UNBLOCK_ICON = Icon.select({
	ios: 'eye',
	android: import('@expo/material-symbols/visibility.xml'),
})

const ADD_TO_PLAYLIST_ICON = Icon.select({
	ios: 'plus.rectangle.on.rectangle',
	android: import('@expo/material-symbols/playlist_add.xml'),
})

const ADD_TO_BILIBILI_FAV_ICON = Icon.select({
	ios: 'star.circle',
	android: import('@expo/material-symbols/star.xml'),
})

const INFO_ICON = Icon.select({
	ios: 'doc.text',
	android: import('@expo/material-symbols/description.xml'),
})

const DOWNLOAD_ICON = Icon.select({
	ios: 'arrow.down.circle',
	android: import('@expo/material-symbols/download.xml'),
})

const REMOVE_CACHE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete_sweep.xml'),
})

const EDIT_ICON = Icon.select({
	ios: 'pencil',
	android: import('@expo/material-symbols/edit.xml'),
})

const DELETE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete.xml'),
})

const SCOPE = 'UI.Playlist.Local.Menu'

interface LocalPlaylistMenuProps {
	deleteTrack: (trackId: number) => void
	openAddToPlaylistModal: (track: Track) => void
	openEditTrackModal: (track: Track) => void
	playlist: Playlist | null | undefined
	isReadOnly: boolean
	blockedTrackKeys?: Set<string>
}

export function useLocalPlaylistMenu({
	deleteTrack,
	openAddToPlaylistModal,
	openEditTrackModal,
	playlist,
	isReadOnly,
	blockedTrackKeys,
}: LocalPlaylistMenuProps) {
	const router = useRouter()
	const openModal = useModalStore((state) => state.open)
	const playlistId = playlist?.id

	const playNext = useCallback(
		async (track: Track) => {
			if (playlistId === undefined) return
			if (getBlockedTrackKeySet(playlistId).has(track.uniqueKey)) {
				toast.info('该曲目已屏蔽，取消屏蔽后才能播放')
				return
			}
			const added = await addToQueue({
				tracks: [track],
				playlistId,
				playNow: false,
				clearQueue: false,
				playNext: true,
			})
			if (added) toast.success('添加到下一首播放成功')
		},
		[playlistId],
	)

	const menuFunctions = (
		item: Track,
		downloadState?: DownloadState,
		blockTargetKeys?: string[],
	): TrackMenuItem[] => {
		if (!playlist) return []
		const isSynced = isBilibiliSyncedPlaylist(playlist)
		const keysToToggle =
			blockTargetKeys && blockTargetKeys.length > 0
				? blockTargetKeys
				: [item.uniqueKey]
		const activeBlockedSet =
			blockedTrackKeys ?? getBlockedTrackKeySet(playlist.id)
		const isBlocked =
			isSynced && keysToToggle.every((k) => activeBlockedSet.has(k))

		const menuItems: TrackMenuItem[] = []
		if (!isBlocked) {
			menuItems.push({
				title: '下一首播放',
				leadingIcon: PLAY_NEXT_ICON,
				onPress: () => playNext(item),
			})
		}
		if (isSynced) {
			menuItems.push({
				title: isBlocked ? '取消屏蔽' : '屏蔽曲目',
				leadingIcon: isBlocked ? UNBLOCK_ICON : BLOCK_ICON,
				onPress: () => {
					const changed = setTracksBlockedInPlaylist(
						playlist.id,
						keysToToggle,
						!isBlocked,
					)
					if (changed > 0) {
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						toast.success(
							isBlocked
								? keysToToggle.length > 1
									? `已取消屏蔽 ${keysToToggle.length} 个分 P`
									: '已取消屏蔽'
								: keysToToggle.length > 1
									? `已屏蔽 ${keysToToggle.length} 个分 P`
									: '已屏蔽曲目，将不会被加入播放队列',
						)
					}
				},
			})
		}
		if (item.source === 'bilibili') {
			menuItems.push({
				title: '查看详细信息',
				leadingIcon: INFO_ICON,
				onPress: () =>
					router.navigate({
						pathname: '/playlist/remote/multipage/[bvid]',
						params: { bvid: item.bilibiliMetadata.bvid },
					}),
			})
		}
		menuItems.push({
			title: '添加到本地歌单',
			leadingIcon: ADD_TO_PLAYLIST_ICON,
			onPress: () => openAddToPlaylistModal(item),
		})
		if (item.source === 'bilibili') {
			menuItems.push(
				{
					title: '添加到 B 站收藏夹',
					leadingIcon: ADD_TO_BILIBILI_FAV_ICON,
					onPress: () =>
						openModal('AddVideoToBilibiliFavorite', {
							bvid: item.bilibiliMetadata.bvid,
						}),
				},
				{
					title:
						downloadState === DownloadState.COMPLETED ? '删除缓存' : '缓存音频',
					leadingIcon:
						downloadState === DownloadState.COMPLETED
							? REMOVE_CACHE_ICON
							: DOWNLOAD_ICON,
					onPress: async () => {
						if (downloadState === DownloadState.COMPLETED) {
							await Orpheus.removeDownload(item.uniqueKey)
							toast.success('删除缓存成功')
							void queryClient.invalidateQueries({
								queryKey: orpheusQueryKeys.downloadTasks(),
							})
							void queryClient.invalidateQueries({
								queryKey: orpheusQueryKeys.batchDownloadStatus([
									item.uniqueKey,
								]),
							})
							return
						}

						try {
							const url = getInternalPlayUri(item)
							if (!url) {
								toastAndLogError('获取内部播放地址失败', '失败了！', SCOPE)
								return
							}
							let artistName: string | undefined
							if (item.artist) {
								artistName = item.artist.name
							}
							let artwork: string | undefined
							if (item.coverUrl) {
								artwork = item.coverUrl
							}

							await Orpheus.downloadTrack({
								id: item.uniqueKey,
								url: url,
								title: item.title,
								artist: artistName,
								artwork: artwork,
								duration: item.duration,
							})
							void queryClient.invalidateQueries({
								queryKey: orpheusQueryKeys.downloadTasks(),
							})
							void queryClient.invalidateQueries({
								queryKey: orpheusQueryKeys.batchDownloadStatus([
									item.uniqueKey,
								]),
							})

							toast.success('已添加到下载队列')
						} catch (error) {
							toastAndLogError('缓存音频失败', error, SCOPE)
						}
					},
				},
			)
		}
		menuItems.push({
			title: '编辑信息',
			leadingIcon: EDIT_ICON,
			onPress: () => openEditTrackModal(item),
		})
		if (playlist?.type === 'local' && !isReadOnly) {
			menuItems.push({
				title: '删除歌曲',
				leadingIcon: DELETE_ICON,
				onPress: () =>
					alert(
						'确定？',
						'确定从列表中移除该歌曲？',
						[
							{
								text: '取消',
							},
							{
								text: '确定',
								onPress: () => deleteTrack(item.id),
							},
						],
						{
							cancelable: true,
						},
					),
				danger: true,
			})
		}
		return menuItems
	}

	return menuFunctions
}
