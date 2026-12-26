import {
	Orpheus,
	PlaybackState,
	type Track as OrpheusTrack,
} from '@bbplayer/orpheus'
import { create } from 'zustand'

import { ServiceError } from '@/lib/errors'
import { trackService } from '@/lib/services/trackService'
import type { Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import log from '@/utils/log'

const logger = log.extend('Store.Player')
let syncRevision = 0
let initialized = false
let clearingMissingTrackId: string | null = null

interface PlayerState {
	orpheusTrack: OrpheusTrack | null
	internalTrack: Track | null
	currentIndex: number
	playbackState: PlaybackState

	initialize: () => void
	sync: (expectedTrackId?: string) => Promise<void>
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
	orpheusTrack: null,
	internalTrack: null,
	currentIndex: -1,
	playbackState: PlaybackState.IDLE,

	initialize: () => {
		if (initialized) return
		initialized = true
		void get().sync()

		Orpheus.addListener('onTrackStarted', async (event) => {
			await get().sync(event?.trackId)
		})
		Orpheus.addListener('onQueueChanged', async () => {
			await get().sync()
		})
		Orpheus.addListener('onPlaybackStateChanged', ({ state }) => {
			set({ playbackState: state })
		})
	},

	sync: async (expectedTrackId?: string) => {
		const revision = ++syncRevision
		try {
			const [currentTrack, currentIndex] = await Promise.all([
				Orpheus.getCurrentTrack(),
				Orpheus.getCurrentIndex(),
			])

			if (revision !== syncRevision) return
			if (
				expectedTrackId &&
				currentTrack?.id !== expectedTrackId &&
				revision === syncRevision
			) {
				setTimeout(() => {
					if (revision === syncRevision) {
						void get().sync()
					}
				}, 60)
			}
			const currentInternalTrackId = get().internalTrack?.uniqueKey
			const newTrackId = currentTrack?.id

			set({ orpheusTrack: currentTrack, currentIndex })

			if (!currentTrack) {
				set({ internalTrack: null })
				return
			}

			if (newTrackId !== currentInternalTrackId) {
				const result = await trackService.getTrackByUniqueKey(currentTrack.id)

				if (revision !== syncRevision || get().orpheusTrack?.id !== newTrackId)
					return

				if (result.isErr()) {
					if (
						result.error instanceof ServiceError &&
						result.error.type === 'TrackNotFound'
					) {
						set({
							orpheusTrack: null,
							internalTrack: null,
							currentIndex: -1,
						})
						if (clearingMissingTrackId !== currentTrack.id) {
							clearingMissingTrackId = currentTrack.id
							logger.warning(
								'当前队列中的曲目在本地数据库中不存在，已自动清理失效播放队列',
								{ trackId: currentTrack.id },
							)
							void Orpheus.clear()
								.catch((e) => {
									logger.warning('清理失效播放队列失败', { error: e })
								})
								.finally(() => {
									if (clearingMissingTrackId === currentTrack.id) {
										clearingMissingTrackId = null
									}
								})
						}
						return
					}
					set({ internalTrack: null })
					toastAndLogError('读取当前曲目信息失败', result.error, 'Store.Player')
					return
				}
				set({ internalTrack: result.value })
			}
		} catch (e) {
			logger.warning('Failed to sync player state', { error: e })
		}
	},
}))

export default usePlayerStore
