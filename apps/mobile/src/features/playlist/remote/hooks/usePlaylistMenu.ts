import { Orpheus } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import { usePathname, useRouter } from 'expo-router'
import { useCallback } from 'react'

import { orpheusQueryKeys } from '@/hooks/queries/orpheus'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { queryClient } from '@/lib/config/queryClient'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import type { BilibiliTrack } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

const PLAY_NEXT_ICON = Icon.select({
	ios: 'arrow.right.to.line.circle',
	android: import('@expo/material-symbols/skip_next.xml'),
})

const INFO_ICON = Icon.select({
	ios: 'doc.text',
	android: import('@expo/material-symbols/description.xml'),
})

const DOWNLOAD_ICON = Icon.select({
	ios: 'arrow.down.circle',
	android: import('@expo/material-symbols/download.xml'),
})

const ADD_TO_PLAYLIST_ICON = Icon.select({
	ios: 'plus.rectangle.on.rectangle',
	android: import('@expo/material-symbols/playlist_add.xml'),
})

const ADD_TO_BILIBILI_FAV_ICON = Icon.select({
	ios: 'star.circle',
	android: import('@expo/material-symbols/star.xml'),
})

const ARTIST_ICON = Icon.select({
	ios: 'person.crop.circle',
	android: import('@expo/material-symbols/person.xml'),
})

export function usePlaylistMenu(
	playTrack: (track: BilibiliTrack, playNext: boolean) => void,
) {
	const router = useRouter()
	const pathname = usePathname()
	const openModal = useModalStore((state) => state.open)

	const handleDownload = useCallback(async (item: BilibiliTrack) => {
		try {
			await syncFacade.addTrackToLocal(item)
			const url = getInternalPlayUri(item)
			if (!url) {
				toastAndLogError(
					'获取内部播放地址失败',
					'失败了！',
					'UI.Playlist.Remote',
				)
				return
			}
			await Orpheus.downloadTrack({
				id: item.uniqueKey,
				url: url,
				title: item.title,
				artist: item.artist?.name,
				artwork: item.coverUrl ?? undefined,
				duration: item.duration,
			})
			void queryClient.invalidateQueries({
				queryKey: orpheusQueryKeys.downloadTasks(),
			})
			void queryClient.invalidateQueries({
				queryKey: orpheusQueryKeys.batchDownloadStatus([item.uniqueKey]),
			})
			toast.success('已添加到下载队列')
		} catch (error) {
			toastAndLogError('下载音频失败', error, 'UI.Playlist.Remote')
		}
	}, [])

	return useCallback(
		(item: BilibiliTrack) => [
			{
				title: '下一首播放',
				leadingIcon: PLAY_NEXT_ICON,
				onPress: () => {
					playTrack(item, true)
					toast.success('添加到下一首播放成功')
				},
			},
			{
				title: '查看详细信息',
				leadingIcon: INFO_ICON,
				onPress: () => {
					if (pathname.includes('multipage')) {
						toast.info('你已经在这里了，没法更深入了！')
						return
					}
					router.navigate({
						pathname: '/playlist/remote/multipage/[bvid]',
						params: { bvid: item.bilibiliMetadata.bvid },
					})
				},
			},
			{
				title: '添加到本地歌单',
				leadingIcon: ADD_TO_PLAYLIST_ICON,
				onPress: () => {
					openModal('UpdateTrackLocalPlaylists', { track: item })
				},
			},
			{
				title: '添加到 B 站收藏夹',
				leadingIcon: ADD_TO_BILIBILI_FAV_ICON,
				onPress: () => {
					openModal('AddVideoToBilibiliFavorite', {
						bvid: item.bilibiliMetadata.bvid,
					})
				},
			},
			{
				title: '下载',
				leadingIcon: DOWNLOAD_ICON,
				onPress: () => handleDownload(item),
			},
			{
				title: '查看 up 主作品',
				leadingIcon: ARTIST_ICON,
				onPress: () => {
					if (!item.artist?.remoteId) {
						toast.error('未找到 up 主信息')
						return
					}
					router.navigate({
						pathname: '/playlist/remote/uploader/[mid]',
						params: { mid: item.artist?.remoteId },
					})
				},
			},
		],
		[router, openModal, playTrack, pathname, handleDownload],
	)
}
