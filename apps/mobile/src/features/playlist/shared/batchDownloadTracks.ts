import { Orpheus } from '@bbplayer/orpheus'

import { orpheusQueryKeys } from '@/hooks/queries/orpheus'
import { queryClient } from '@/lib/config/queryClient'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import type { Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { resolveTrackCover } from '@/utils/imageUrl'
import { getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

interface BatchDownloadOptions {
	syncRemoteToLocal?: boolean
	scope?: string
}

export async function batchDownloadTracks(
	tracks: Track[],
	options: BatchDownloadOptions = {},
): Promise<number> {
	const { syncRemoteToLocal = false, scope = 'UI.Playlist.BatchDownload' } =
		options
	const validTracks = tracks.filter((t) =>
		t.source === 'bilibili' ? t.bilibiliMetadata.videoIsValid : true,
	)

	if (validTracks.length === 0) {
		toast.info('所选歌曲中没有可下载的曲目')
		return 0
	}

	try {
		if (syncRemoteToLocal) {
			const bilibiliTracks = validTracks.filter((t) => t.source === 'bilibili')
			for (const track of bilibiliTracks) {
				await syncFacade.addTrackToLocal(track)
			}
		}

		const payloads = validTracks
			.map((t) => {
				const url = getInternalPlayUri(t)
				if (!url) return null
				return {
					id: t.uniqueKey,
					title: t.title,
					url,
					artist: t.artist?.name,
					artwork: resolveTrackCover(t.uniqueKey, t.coverUrl) ?? undefined,
					duration: t.duration,
				}
			})
			.filter((item): item is NonNullable<typeof item> => item !== null)

		if (payloads.length === 0) {
			toast.info('所选歌曲暂无可下载的音频地址')
			return 0
		}

		await Orpheus.multiDownload(payloads)
		void queryClient.invalidateQueries({
			queryKey: orpheusQueryKeys.downloadTasks(),
		})
		void queryClient.invalidateQueries({
			queryKey: orpheusQueryKeys.batchDownloadStatus(payloads.map((p) => p.id)),
		})
		toast.success(`已将 ${payloads.length} 首歌曲添加到下载队列`)
		return payloads.length
	} catch (error) {
		toastAndLogError('批量下载失败', error, scope)
		return 0
	}
}
