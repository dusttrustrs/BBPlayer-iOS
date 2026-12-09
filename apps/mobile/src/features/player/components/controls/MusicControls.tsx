import { RepeatMode } from '@bbplayer/orpheus'
import { useRouter } from 'expo-router'
import { useWindowDimensions, View } from 'react-native'
import { useTheme } from 'react-native-paper'

import IconButton from '@/components/common/IconButton'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import {
	setPlayerRepeatMode,
	setPlayerShuffleMode,
	usePlaybackOptions,
} from '@/hooks/player/usePlaybackOptions'
import useAppStore from '@/hooks/stores/useAppStore'
import { analyticsService } from '@/lib/services/analyticsService'
import type { ListPlayOrderMode } from '@/types/core/appStore'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

import {
	MainPlaybackControls,
	SecondaryPlaybackControls,
} from './PlayerControlContent'

const LIST_ORDER_CYCLE: Record<ListPlayOrderMode, ListPlayOrderMode> = {
	sequential: 'shuffle',
	shuffle: 'loop',
	loop: 'sequential',
}

const LIST_ORDER_LABEL: Record<ListPlayOrderMode, string> = {
	sequential: '顺序播放',
	shuffle: '随机播放',
	loop: '列表循环',
}

const LIST_ORDER_ICON: Record<ListPlayOrderMode, string> = {
	sequential: 'playlist-play',
	shuffle: 'shuffle-variant',
	loop: 'repeat',
}

export function MusicControls({
	onOpenQueue,
	compact = false,
}: {
	onOpenQueue: () => void
	compact?: boolean
}) {
	const { colors } = useTheme()
	const { width, height } = useWindowDimensions()
	const shortSide = Math.min(width, height)
	const secondaryIconSize = shortSide >= 900 ? 28 : shortSide >= 600 ? 26 : 24
	const { shuffle: shuffleMode, repeat: repeatMode } = usePlaybackOptions()
	const listPlayOrderMode = useAppStore(
		(state) => state.settings.listPlayOrderMode ?? 'sequential',
	)
	const setSettings = useAppStore((state) => state.setSettings)
	const currentTrack = useCurrentTrack()
	const router = useRouter()

	const isSingleRepeat = repeatMode === RepeatMode.TRACK
	const effectiveListOrder: ListPlayOrderMode = isSingleRepeat
		? listPlayOrderMode
		: shuffleMode
			? 'shuffle'
			: repeatMode === RepeatMode.QUEUE
				? 'loop'
				: 'sequential'

	const handleCycleListOrder = async () => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		const nextOrder = LIST_ORDER_CYCLE[effectiveListOrder]
		try {
			await setPlayerShuffleMode(nextOrder === 'shuffle')
			if (!isSingleRepeat) {
				await setPlayerRepeatMode(
					nextOrder === 'sequential' ? RepeatMode.OFF : RepeatMode.QUEUE,
				)
			}
			setSettings({ listPlayOrderMode: nextOrder })
			toast.show(LIST_ORDER_LABEL[nextOrder])
		} catch (error) {
			toastAndLogError('修改播放顺序失败', error, 'Player.Controls')
			return
		}
		if (nextOrder === 'shuffle') {
			void analyticsService.logPlayerAction('shuffle', { mode: true })
		} else {
			void analyticsService.logPlayerAction('repeat', {
				mode: nextOrder === 'loop' ? RepeatMode.QUEUE : RepeatMode.OFF,
			})
		}
	}

	const handleToggleSingleRepeat = async () => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		try {
			if (!isSingleRepeat) {
				setSettings({ listPlayOrderMode: effectiveListOrder })
				await setPlayerRepeatMode(RepeatMode.TRACK)
				toast.show('单曲循环')
				void analyticsService.logPlayerAction('repeat', {
					mode: RepeatMode.TRACK,
				})
			} else {
				const targetOrder = listPlayOrderMode
				await setPlayerShuffleMode(targetOrder === 'shuffle')
				const restoredRepeatMode =
					targetOrder === 'sequential' ? RepeatMode.OFF : RepeatMode.QUEUE
				await setPlayerRepeatMode(restoredRepeatMode)
				toast.show(`已关闭单曲循环（${LIST_ORDER_LABEL[targetOrder]}）`)
				void analyticsService.logPlayerAction('repeat', {
					mode: restoredRepeatMode,
				})
			}
		} catch (error) {
			toastAndLogError('修改单曲循环失败', error, 'Player.Controls')
		}
	}

	return (
		<View>
			<View style={{ marginTop: compact ? 6 : shortSide >= 900 ? 20 : 24 }}>
				<MainPlaybackControls size={compact ? 'compact' : 'normal'} />
			</View>
			<SecondaryPlaybackControls compact={compact}>
				<IconButton
					icon={LIST_ORDER_ICON[effectiveListOrder]}
					size={secondaryIconSize}
					iconColor={
						!isSingleRepeat && effectiveListOrder !== 'sequential'
							? colors.primary
							: colors.onSurfaceVariant
					}
					onPress={() => void handleCycleListOrder()}
					accessibilityLabel={LIST_ORDER_LABEL[effectiveListOrder]}
					testID='player-mode-order'
				/>
				<IconButton
					icon='repeat-once'
					size={secondaryIconSize}
					iconColor={isSingleRepeat ? colors.primary : colors.onSurfaceVariant}
					onPress={() => void handleToggleSingleRepeat()}
					accessibilityLabel='单曲循环'
					testID='player-mode-repeat-track'
				/>
				<IconButton
					icon='comment-text-outline'
					size={secondaryIconSize}
					disabled={currentTrack?.source !== 'bilibili'}
					onPress={() => {
						if (currentTrack?.source === 'bilibili') {
							router.navigate({
								pathname: '/comments/[bvid]',
								params: { bvid: currentTrack.bilibiliMetadata.bvid },
							})
						}
					}}
					testID='player-open-comments'
				/>
				<IconButton
					icon='format-list-bulleted'
					size={secondaryIconSize}
					iconColor={colors.onSurfaceVariant}
					onPress={() => {
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						onOpenQueue()
						void analyticsService.logPlayerQueueAction('open_queue')
					}}
					testID='player-open-queue'
				/>
			</SecondaryPlaybackControls>
		</View>
	)
}
