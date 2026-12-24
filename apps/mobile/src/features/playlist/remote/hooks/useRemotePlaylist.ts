import { useCallback } from 'react'

import { expandTracksMultiPages } from '@/features/playlist/shared/multiPageHelpers'
import useAppStore from '@/hooks/stores/useAppStore'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import type { BilibiliTrack } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { reportErrorToSentry } from '@/utils/log'
import { addToQueue } from '@/utils/player'
import toast from '@/utils/toast'

export function useRemotePlaylist() {
	const playTrack = useCallback(
		async (track: BilibiliTrack, playNext = false) => {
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
				playNow: !playNext,
				clearQueue: false,
				playNext: playNext,
				startFromKey: track.uniqueKey,
			})
		},
		[],
	)

	const playTrackFromPlaylist = useCallback(
		async (
			track: BilibiliTrack,
			allTracks: BilibiliTrack[],
			startPartKey?: string,
		) => {
			const playEntirePlaylist =
				useAppStore.getState().settings.playEntirePlaylistOnTrackTap ?? false
			if (!playEntirePlaylist || allTracks.length === 0) {
				await playTrack(track)
				return
			}

			const validTracks = allTracks.filter(
				(t) => t.bilibiliMetadata.videoIsValid,
			)
			if (validTracks.length === 0) {
				await playTrack(track)
				return
			}

			const expandToastId = 'expand-mp-remote'
			let shownLoadingToast = false
			try {
				const expanded = await expandTracksMultiPages(validTracks, {
					startFromKey: startPartKey ?? track.uniqueKey,
					isRemote: true,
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
				await syncFacade.addTrackToLocal(track)
				await addToQueue({
					tracks: expanded.tracks,
					playNow: true,
					clearQueue: true,
					startFromKey: expanded.startFromKey ?? track.uniqueKey,
					playNext: false,
				})
			} catch (error) {
				if (shownLoadingToast) toast.dismiss(expandToastId)
				toastAndLogError('播放歌单失败', error, 'UI.Playlist.Remote')
			}
		},
		[playTrack],
	)

	return { playTrack, playTrackFromPlaylist }
}
