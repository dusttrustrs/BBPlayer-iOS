import { playlistKeys } from '@/hooks/queries/db/playlist'
import useAppStore from '@/hooks/stores/useAppStore'
import { queryClient } from '@/lib/config/queryClient'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import { playlistService } from '@/lib/services/playlistService'
import { trackService } from '@/lib/services/trackService'
import type { Track } from '@/types/core/media'
import log from '@/utils/log'

const logger = log.extend('Service.LikedPlaylist')

export const LIKED_PLAYLIST_TITLE = '我喜欢的'
export const LIKED_PLAYLIST_DESCRIPTION =
	'你在播放器中点赞过的歌曲会自动收录到这里'

class LikedPlaylistService {
	private ensurePromise: Promise<number | null> | null = null

	async findLikedPlaylistId(): Promise<number | null> {
		const storedId = useAppStore.getState().settings.likedPlaylistId
		if (typeof storedId === 'number' && storedId > 0) {
			const res = await playlistService.getPlaylistById(storedId)
			if (res.isOk() && res.value && res.value.type === 'local') {
				return res.value.id
			}
		}

		const allRes = await playlistService.getAllPlaylists()
		if (allRes.isOk()) {
			const matched = allRes.value.find(
				(p) => p.type === 'local' && p.title === LIKED_PLAYLIST_TITLE,
			)
			if (matched) {
				useAppStore.getState().setSettings({ likedPlaylistId: matched.id })
				return matched.id
			}
		}

		return null
	}

	async ensureLikedPlaylist(): Promise<number | null> {
		if (this.ensurePromise) {
			return this.ensurePromise
		}
		this.ensurePromise = (async () => {
			try {
				const existing = await this.findLikedPlaylistId()
				if (existing !== null) {
					return existing
				}
				const created = await playlistService.createPlaylist({
					title: LIKED_PLAYLIST_TITLE,
					description: LIKED_PLAYLIST_DESCRIPTION,
					type: 'local',
				})
				if (created.isErr()) {
					logger.error('创建「我喜欢的」歌单失败', created.error)
					return null
				}
				const newId = created.value.id
				useAppStore.getState().setSettings({ likedPlaylistId: newId })
				void queryClient.invalidateQueries({ queryKey: playlistKeys.all })
				return newId
			} finally {
				this.ensurePromise = null
			}
		})()
		return this.ensurePromise
	}

	async addLikedTrack(bvid: string, track?: Track): Promise<void> {
		try {
			let resolvedTrack: Track | null = track ?? null
			if (!resolvedTrack) {
				const byKey = await trackService.getTrackByUniqueKey(
					`bilibili::${bvid}`,
				)
				if (byKey.isOk() && byKey.value) {
					resolvedTrack = byKey.value
				}
			}
			if (!resolvedTrack) {
				logger.warning('未找到点赞曲目信息，跳过写入「我喜欢的」', { bvid })
				return
			}

			let trackId: number | null = null
			if (resolvedTrack.source === 'bilibili') {
				const syncRes = await syncFacade.addTrackToLocal(resolvedTrack)
				if (syncRes.isErr()) {
					logger.warning('保存点赞曲目到本地失败', syncRes.error)
					return
				}
				trackId = syncRes.value.id
			} else if (resolvedTrack.id > 0) {
				trackId = resolvedTrack.id
			}

			if (!trackId) {
				const dbTrack = await trackService.getTrackByUniqueKey(
					resolvedTrack.uniqueKey,
				)
				if (dbTrack.isOk() && dbTrack.value) {
					trackId = dbTrack.value.id
				}
			}

			if (!trackId) return

			const playlistId = await this.ensureLikedPlaylist()
			if (!playlistId) return

			const addRes = await playlistService.addManyTracksToLocalPlaylist(
				playlistId,
				[trackId],
			)
			if (addRes.isErr()) {
				logger.warning('添加点赞曲目到「我喜欢的」失败', addRes.error)
				return
			}
			void queryClient.invalidateQueries({ queryKey: playlistKeys.all })
		} catch (error) {
			logger.warning('同步点赞曲目到「我喜欢的」异常', error)
		}
	}

	async removeLikedTrack(bvid: string, track?: Track): Promise<void> {
		try {
			const playlistId = await this.findLikedPlaylistId()
			if (!playlistId) return

			const tracksRes = await playlistService.getPlaylistTracks(playlistId)
			if (tracksRes.isErr()) return

			const matchedIds = tracksRes.value
				.filter((t) => {
					if (track && t.uniqueKey === track.uniqueKey) return true
					return t.source === 'bilibili' && t.bilibiliMetadata.bvid === bvid
				})
				.map((t) => t.id)

			if (matchedIds.length === 0) return

			const removeRes =
				await playlistService.batchRemoveTracksFromLocalPlaylist(
					playlistId,
					matchedIds,
				)
			if (removeRes.isErr()) {
				logger.warning('从「我喜欢的」移除取消点赞曲目失败', removeRes.error)
				return
			}
			void queryClient.invalidateQueries({ queryKey: playlistKeys.all })
		} catch (error) {
			logger.warning('移除取消点赞曲目异常', error)
		}
	}
}

export const likedPlaylistService = new LikedPlaylistService()
