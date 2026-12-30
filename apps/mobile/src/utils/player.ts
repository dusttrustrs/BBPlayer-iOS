import { Orpheus, type Track as OrpheusTrack } from '@bbplayer/orpheus'
import { router } from 'expo-router'
import type { Result } from 'neverthrow'
import { err, ok } from 'neverthrow'

import { trackKeys } from '@/hooks/queries/db/track'
import { triggerPlayerOpen } from '@/hooks/stores/playerDismissRegistry'
import useAppStore from '@/hooks/stores/useAppStore'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { queryClient } from '@/lib/config/queryClient'
import type { PlayerError } from '@/lib/errors/player'
import { createPlayerError } from '@/lib/errors/player'
import type { BilibiliApiError } from '@/lib/errors/thirdparty/bilibili'
import { enqueueTracks, startPlayback } from '@/lib/player/playbackSession'
import { trackService } from '@/lib/services/trackService'
import type { Track } from '@/types/core/media'

import { toastAndLogError } from './error-handling'
import log, { flatErrorMessage } from './log'

const logger = log.extend('Utils.Player')

/**
 * 将内部 Track 类型转换为 Orpheus 的 Track 类型。
 * @param track - 内部 Track 对象。
 * @returns 一个 Result 对象，成功时包含 OrpheusTrack，失败时包含 Error。
 */
function convertToOrpheusTrack(
	track: Track,
): Result<OrpheusTrack, BilibiliApiError | PlayerError> {
	const url = getInternalPlayUri(track)

	// 如果没有有效的 URL，返回错误
	if (!url) {
		const errorMsg = '没有找到有效的音频流 URL'
		logger.warning(errorMsg, track)
		return err(
			createPlayerError('AudioUrlNotFound', `${errorMsg}: ${track.id}`),
		)
	}

	const isMultiPageBilibili =
		track.source === 'bilibili' && track.bilibiliMetadata.isMultiPage

	const orpheusTrack: OrpheusTrack = {
		id: track.uniqueKey,
		url,
		title: track.title,
		artist: track.artist?.name,
		artwork: track.coverUrl ?? undefined,
		duration: track.duration,
		...(isMultiPageBilibili
			? {
					groupId: `bvid::${track.bilibiliMetadata.bvid}`,
					groupTitle: track.bilibiliMetadata.mainTrackTitle ?? track.title,
				}
			: {}),
	}

	return ok(orpheusTrack)
}

/**
 * 上报播放记录
 * 由于这只是一个非常边缘的功能，我们不关心它是否出错，所以失败时只写 log，不打扰用户
 */
async function reportPlaybackHistory(
	uniqueKey: string,
	position: number,
): Promise<void> {
	if (!useAppStore.getState().settings.sendPlayHistory) return
	if (!useAppStore.getState().hasBilibiliCookie()) return
	const trackResult = await trackService.getTrackByUniqueKey(uniqueKey)
	if (trackResult.isErr()) {
		logger.debug('查询 track 失败，跳过播放历史上报', {
			uniqueKey,
			error: flatErrorMessage(trackResult.error),
		})
		return
	}
	const track = trackResult.value
	if (track.source !== 'bilibili') {
		return
	}
	let cid = track.bilibiliMetadata.cid
	if (!cid && !track.bilibiliMetadata.isMultiPage) {
		const videoPageResult = await bilibiliApi.getPageList({
			bvid: track.bilibiliMetadata.bvid,
		})
		if (videoPageResult.isErr()) {
			logger.debug('查询视频信息失败，跳过播放历史上报', {
				uniqueKey,
				bvid: track.bilibiliMetadata.bvid,
				error: flatErrorMessage(videoPageResult.error),
			})
			return
		}
		if (videoPageResult.value.length === 0) {
			logger.warning('视频无分 p 信息，无法上报播放记录', {
				bvid: track.bilibiliMetadata.bvid,
			})
			return
		}
		cid = videoPageResult.value[0].cid
	} else if (track.bilibiliMetadata.isMultiPage && !cid) {
		logger.warning('多 p 视频无法上报播放记录，不存在 cid', {
			bvid: track.bilibiliMetadata.bvid,
		})
		return
	}
	logger.debug('上报播放记录', {
		bvid: track.bilibiliMetadata.bvid,
		cid,
		position,
	})
	const result = await bilibiliApi.reportPlaybackHistory({
		bvid: track.bilibiliMetadata.bvid,
		cid: cid!,
		progress: position,
	})
	if (result.isErr()) {
		logger.warning('上报播放记录到 bilibili 失败', {
			params: {
				bvid: track.bilibiliMetadata.bvid,
				cid,
			},
			error: result.error,
		})
	}
	return
}

/**
 *
 * @param playNow 是否立即播放
 * @param clearQueue 是否清空队列
 * @param startFromKey 从指定的 key 开始播放（并立即开始播放，无视 playNow）
 * @param playNext 是否插入到下一首播放
 * @returns
 */
async function addToQueue({
	tracks,
	playNow,
	clearQueue,
	startFromKey,
	playNext,
	playlistId,
}: {
	tracks: Track[]
	playNow: boolean
	clearQueue: boolean
	startFromKey?: string
	playNext: boolean
	playlistId?: number
}): Promise<boolean> {
	try {
		const orpheusTracks: OrpheusTrack[] = []
		for (const track of tracks) {
			const result = convertToOrpheusTrack(track)
			if (result.isOk()) orpheusTracks.push(result.value)
		}

		const shouldOpenPlayerAfter = () => {
			if (playNow || startFromKey) {
				const shouldOpenPlayer =
					useAppStore.getState().settings.openPlayerOnTrackPress !== false
				if (shouldOpenPlayer) {
					requestAnimationFrame(() => {
						try {
							if (!triggerPlayerOpen()) {
								router.navigate('/player')
							}
						} catch {
							// ignore navigation timing errors
						}
					})
				}
			}
		}

		if (!clearQueue && !playNext) {
			const existingQueue = await Orpheus.getQueue()
			const existingIndexById = new Map<string, number>()
			existingQueue.forEach((t, idx) => {
				if (!existingIndexById.has(t.id)) existingIndexById.set(t.id, idx)
			})

			const seen = new Set<string>()
			const deduped: OrpheusTrack[] = []
			for (const t of orpheusTracks) {
				if (!seen.has(t.id)) {
					seen.add(t.id)
					deduped.push(t)
				}
			}

			const missingTracks = deduped.filter((t) => !existingIndexById.has(t.id))
			const targetId = startFromKey ?? deduped[0]?.id

			if (missingTracks.length === 0) {
				if (playNow && targetId) {
					const existingIdx = existingIndexById.get(targetId)
					if (existingIdx !== undefined) {
						const current = await Orpheus.getCurrentTrack()
						if (current?.id === targetId) {
							const playing = await Orpheus.getIsPlaying()
							if (!playing) await Orpheus.play()
						} else {
							await Orpheus.skipTo(existingIdx)
						}
					}
				}
				shouldOpenPlayerAfter()
				return true
			}

			if (playNow && targetId && existingIndexById.has(targetId)) {
				const existingIdx = existingIndexById.get(targetId)!
				await enqueueTracks({
					tracks: missingTracks,
					playNow: false,
					startFromKey: undefined,
					playNext: false,
					playlistId,
				})
				const current = await Orpheus.getCurrentTrack()
				if (current?.id === targetId) {
					const playing = await Orpheus.getIsPlaying()
					if (!playing) await Orpheus.play()
				} else {
					await Orpheus.skipTo(existingIdx)
				}
				shouldOpenPlayerAfter()
				return true
			}

			await enqueueTracks({
				tracks: missingTracks,
				playNow,
				startFromKey: playNow ? targetId : undefined,
				playNext: false,
				playlistId,
			})
			shouldOpenPlayerAfter()
			return true
		}

		const submit = clearQueue ? startPlayback : enqueueTracks
		await submit({
			tracks: orpheusTracks,
			playNow,
			startFromKey,
			playNext,
			playlistId,
		})
		shouldOpenPlayerAfter()
		return true
	} catch (error) {
		toastAndLogError('添加到播放队列失败', error, 'Utils.Player')
		return false
	}
}

function getInternalPlayUri(track: Track) {
	if (track.source === 'bilibili') {
		const { bvid, cid } = track.bilibiliMetadata
		return cid
			? `orpheus://bilibili?bvid=${bvid}&cid=${cid}&hires=0&dolby=0`
			: `orpheus://bilibili?bvid=${bvid}&hires=0&dolby=0`
	}
	if (track.source === 'local' && track.localMetadata) {
		return track.localMetadata.localPath
	}
	return undefined
}

async function finalizeAndRecordCurrentTrack(
	uniqueKey: string,
	realDuration: number,
	position: number,
) {
	try {
		const playedSeconds = Math.max(0, Math.floor(position))
		const duration = Math.max(1, Math.floor(realDuration))
		const effectivePlayed = Math.min(playedSeconds, duration)
		const threshold = Math.max(Math.floor(duration * 0.9), duration - 2)
		const completed = effectivePlayed >= threshold
		logger.info('完成播放', { uniqueKey })
		logger.debug('完成播放标记', {
			playedSeconds,
			duration,
			effectivePlayed,
			threshold,
			completed,
			uniqueKey,
		})

		const res = await trackService.addPlayRecordFromUniqueKey(uniqueKey, {
			startTime: Date.now() - playedSeconds * 1000,
			durationPlayed: effectivePlayed,
			completed,
		})

		if (res.isErr()) {
			logger.debug('增加播放记录失败', {
				uniqueKey,
				message: flatErrorMessage(res.error),
			})
			return
		}
		logger.debug('增加播放记录成功', {
			uniqueKey,
		})

		void queryClient.invalidateQueries({
			queryKey: trackKeys.history(),
		})

		await reportPlaybackHistory(uniqueKey, effectivePlayed).catch((error) =>
			logger.error('上报播放历史失败', error),
		)
	} catch (error) {
		logger.debug('增加播放记录异常', error)
	}
}

export {
	addToQueue,
	convertToOrpheusTrack,
	finalizeAndRecordCurrentTrack,
	getInternalPlayUri,
	reportPlaybackHistory,
}
