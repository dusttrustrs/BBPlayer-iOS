import { DownloadState, Orpheus } from '@bbplayer/orpheus'
import { useCallback } from 'react'

import { type PlaylistSort, sortTracks } from '@/features/playlist/local/sort'
import {
	expandTracksMultiPages,
	playMultiPageFromFirstPart,
} from '@/features/playlist/shared/multiPageHelpers'
import useAppStore from '@/hooks/stores/useAppStore'
import { playlistService } from '@/lib/services/playlistService'
import type { Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { addToQueue, getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

const SCOPE = 'UI.Playlist.Local.Player'

export function useLocalPlaylistPlayer(
	playlistId: number,
	isOffline?: boolean,
	playableOfflineKeys?: Set<string>,
	sort?: PlaylistSort,
) {
	const playAll = useCallback(
		async (startFromId?: string) => {
			const tracksResult = await playlistService.getPlaylistTracks(playlistId)
			if (tracksResult.isErr()) {
				toastAndLogError('获取播放列表内容失败', tracksResult.error, SCOPE)
				return
			}
			let tracks = tracksResult.value.filter((item) =>
				item.source === 'bilibili' ? item.bilibiliMetadata.videoIsValid : true,
			)

			if (sort) tracks = sortTracks(tracks, sort)

			if (isOffline) {
				const originalLength = tracks.length
				const urisToCheck: { uniqueKey: string; uri: string }[] = []
				const keys = new Set<string>()

				for (const track of tracks) {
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
				const downloadStatus = await Orpheus.getDownloadStatusByIds(
					urisToCheck.map((u) => u.uniqueKey),
				)

				for (const item of urisToCheck) {
					if (
						validUris.has(item.uri) ||
						downloadStatus?.[item.uniqueKey] === DownloadState.COMPLETED
					) {
						keys.add(item.uniqueKey)
					}
				}

				tracks = tracks.filter((t) => keys.has(t.uniqueKey))

				if (tracks.length === 0) {
					toast.show('当前离线，没有可播放的已缓存歌曲')
					return
				}
				if (tracks.length < originalLength) {
					toast.show('当前离线，仅添加可播放的已缓存歌曲到播放队列')
				}
			}

			if (!tracks || tracks.length === 0) {
				return
			}

			const expandToastId = `expand-mp-local-${playlistId}`
			let shownLoadingToast = false
			try {
				const expanded = await expandTracksMultiPages(tracks, {
					startFromKey: startFromId,
					isOffline,
					playableOfflineKeys,
					isRemote: false,
					onProgress: (expanding) => {
						if (expanding) {
							shownLoadingToast = true
							toast.loading('正在展开分 P 曲目...', { id: expandToastId })
						} else if (shownLoadingToast) {
							toast.dismiss(expandToastId)
							shownLoadingToast = false
						}
					},
				})
				if (expanded.tracks.length === 0) {
					return
				}
				await addToQueue({
					playlistId,
					tracks: expanded.tracks,
					playNow: true,
					clearQueue: true,
					startFromKey: expanded.startFromKey,
					playNext: false,
				})
			} catch (error) {
				if (shownLoadingToast) toast.dismiss(expandToastId)
				toastAndLogError('播放全部失败', error, SCOPE)
			}
		},
		[playlistId, isOffline, playableOfflineKeys, sort],
	)

	const handleTrackPress = useCallback(
		(track: Track) => {
			if (track.source === 'bilibili' && !track.bilibiliMetadata.videoIsValid) {
				return
			}
			if (
				isOffline &&
				playableOfflineKeys &&
				!playableOfflineKeys.has(track.uniqueKey)
			) {
				toast.show('当前无网络，无法播放，请检查网络设置')
				return
			}
			const playEntirePlaylist =
				useAppStore.getState().settings.playEntirePlaylistOnTrackTap ?? false
			if (playEntirePlaylist) {
				void playAll(track.uniqueKey)
				return
			}
			void addToQueue({
				playlistId,
				tracks: [track],
				playNow: true,
				clearQueue: false,
				startFromKey: track.uniqueKey,
				playNext: false,
			})
		},
		[playlistId, isOffline, playableOfflineKeys, playAll],
	)

	const playMultiPageGroup = useCallback(
		(
			bvid: string,
			parentTrack: Track,
			existingParts?: Track[],
			startPartKey?: string,
		) => {
			if (
				parentTrack.source === 'bilibili' &&
				!parentTrack.bilibiliMetadata.videoIsValid
			) {
				return
			}
			const playEntirePlaylist =
				useAppStore.getState().settings.playEntirePlaylistOnTrackTap ?? false
			if (playEntirePlaylist) {
				void playAll(startPartKey ?? parentTrack.uniqueKey)
				return
			}
			let targetParts = existingParts
			if (isOffline && playableOfflineKeys) {
				if (existingParts && existingParts.length > 0) {
					if (startPartKey && !playableOfflineKeys.has(startPartKey)) {
						toast.show('当前无网络，无法播放，请检查网络设置')
						return
					}
					const playable = existingParts.filter((t) =>
						playableOfflineKeys.has(t.uniqueKey),
					)
					if (playable.length === 0) {
						toast.show('当前无网络，无法播放，请检查网络设置')
						return
					}
					targetParts = playable
				} else if (!playableOfflineKeys.has(parentTrack.uniqueKey)) {
					toast.show('当前无网络，无法播放，请检查网络设置')
					return
				}
			}
			void playMultiPageFromFirstPart({
				bvid,
				parentTrack,
				existingParts: targetParts,
				startPartKey,
				playlistId,
				isRemote: false,
			})
		},
		[playlistId, isOffline, playableOfflineKeys, playAll],
	)

	return { playAll, handleTrackPress, playMultiPageGroup }
}
