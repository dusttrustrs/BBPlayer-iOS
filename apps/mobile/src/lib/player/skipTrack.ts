import {
	Orpheus,
	RepeatMode,
	type Track as OrpheusTrack,
} from '@bbplayer/orpheus'

import useAppStore from '@/hooks/stores/useAppStore'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

const BOUNDARY_TOAST_ID = 'sequential-boundary-toast'

export function isCurrentTrackInActiveIntraGroupShuffle(
	queue: OrpheusTrack[],
	currentIndex: number,
): boolean {
	if (!(useAppStore.getState().settings.enableIntraGroupShuffle ?? false)) {
		return false
	}
	const currentGroupId = queue[currentIndex]?.groupId
	if (!currentGroupId) {
		return false
	}
	let count = 0
	for (const track of queue) {
		if (track.groupId === currentGroupId) {
			count += 1
			if (count >= 2) {
				return true
			}
		}
	}
	return false
}

export async function checkSequentialBoundaryAndToast(
	dir: 'prev' | 'next',
): Promise<boolean> {
	const [repeatMode, shuffleMode, queue, currentIndex] = await Promise.all([
		Orpheus.getRepeatMode(),
		Orpheus.getShuffleMode(),
		Orpheus.getQueue(),
		Orpheus.getCurrentIndex(),
	])

	if (queue.length === 0) {
		return false
	}
	if (isCurrentTrackInActiveIntraGroupShuffle(queue, currentIndex)) {
		return false
	}
	if (repeatMode === RepeatMode.OFF && !shuffleMode) {
		if (dir === 'next' && currentIndex >= queue.length - 1) {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			toast.info('已经到底啦，当前列表已播放完毕', {
				id: BOUNDARY_TOAST_ID,
				description: '切换到「列表循环」模式才能继续播放下一首歌曲',
			})
			return true
		}
		if (dir === 'prev' && currentIndex <= 0) {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			toast.info('已经到顶啦，当前已是列表第一首', {
				id: BOUNDARY_TOAST_ID,
				description: '当前为顺序播放，切换到「列表循环」模式才能继续循环切歌',
			})
			return true
		}
	}
	return false
}

export async function skipTrackWithBoundaryCheck(
	dir: 'prev' | 'next',
): Promise<boolean> {
	const blocked = await checkSequentialBoundaryAndToast(dir)
	if (blocked) {
		return false
	}
	if (dir === 'prev') {
		await Orpheus.skipToPrevious()
	} else {
		await Orpheus.skipToNext()
	}
	return true
}
