import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Divider, List, Text, useTheme } from 'react-native-paper'
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated'

import { formatAudioQualityLabel } from '@/constants/audioQuality'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { usePlaybackOptions } from '@/hooks/player/usePlaybackOptions'
import usePreferredAudioQuality from '@/hooks/player/usePreferredAudioQuality'
import { useModalStore } from '@/hooks/stores/useModalStore'

import {
	HighFreqButton,
	HighFreqRow,
	PlaybackStatusAction,
	PlayerDownloadButton,
	PlayerModeSwitch,
	QuickPlaylistBarRow,
	SharedTrackActions,
	ShareSongAction,
	type PlayerMenuContentProps,
} from './PlayerMenuContent'

export function MusicFunctionalMenu({
	onAction: handleAction,
}: PlayerMenuContentProps) {
	const router = useRouter()
	const { colors } = useTheme()
	const currentTrack = useCurrentTrack()
	const { sleepTimer, sleepEndTime } = usePlaybackOptions()
	const openModal = useModalStore((state) => state.open)
	const audioQualityLabel = formatAudioQualityLabel(usePreferredAudioQuality())
	const [playbackControlsExpanded, setPlaybackControlsExpanded] =
		useState(false)
	const sleepTimerActive = Boolean(sleepTimer?.waiting || sleepEndTime)
	const sleepTimerLabel = sleepTimer?.waiting
		? '播完本曲'
		: sleepEndTime
			? '已定时'
			: '定时关闭'

	const handleSearchLyrics = () =>
		handleAction(() => {
			if (!currentTrack) return
			openModal('ManualSearchLyrics', {
				uniqueKey: currentTrack.uniqueKey,
				initialQuery: currentTrack.title,
			})
		})

	return (
		<>
			<HighFreqRow style={{ paddingBottom: 8 }}>
				<HighFreqButton
					icon='speedometer'
					label='倍速'
					onPress={() =>
						handleAction(() => openModal('PlaybackSpeed', undefined))
					}
				/>
				<HighFreqButton
					icon={sleepTimerActive ? 'timer' : 'timer-outline'}
					label={sleepTimerLabel}
					onPress={() => handleAction(() => openModal('SleepTimer', undefined))}
				/>
				<PlayerDownloadButton onAction={handleAction} />
			</HighFreqRow>
			<QuickPlaylistBarRow onAction={handleAction} />
			<Divider />
			<PlayerModeSwitch onAction={handleAction} />
			<List.Item
				testID='player-menu-playback-controls'
				title='播放控制'
				left={(props) => (
					<List.Icon
						{...props}
						icon='tune-vertical'
					/>
				)}
				right={(props) => (
					<List.Icon
						{...props}
						icon={playbackControlsExpanded ? 'chevron-up' : 'chevron-down'}
					/>
				)}
				onPress={() => setPlaybackControlsExpanded((prev) => !prev)}
			/>
			{playbackControlsExpanded && (
				<Animated.View
					entering={FadeInDown.duration(160)}
					exiting={FadeOutUp.duration(120)}
					style={{ paddingLeft: 16 }}
				>
					<List.Item
						testID='player-menu-audio-quality'
						title='默认音质'
						left={(props) => (
							<List.Icon
								{...props}
								icon='music-note'
							/>
						)}
						right={() => (
							<Text
								variant='bodySmall'
								numberOfLines={1}
								style={{
									color: colors.onSurfaceVariant,
									alignSelf: 'center',
									marginRight: 8,
								}}
							>
								{audioQualityLabel}
							</Text>
						)}
						onPress={() =>
							handleAction(() => openModal('AudioQuality', { scope: 'track' }))
						}
					/>
					<List.Item
						testID='player-menu-equalizer'
						title='均衡器'
						left={(props) => (
							<List.Icon
								{...props}
								icon='equalizer'
							/>
						)}
						onPress={() =>
							handleAction(() => router.push('/settings/equalizer'))
						}
					/>
					<PlaybackStatusAction onAction={handleAction} />
				</Animated.View>
			)}
			<SharedTrackActions onAction={handleAction} />
			<List.Item
				title='搜索歌词'
				left={(props) => (
					<List.Icon
						{...props}
						icon='magnify'
					/>
				)}
				onPress={handleSearchLyrics}
			/>
			<List.Item
				title='分享歌词'
				left={(props) => (
					<List.Icon
						{...props}
						icon='share-variant'
					/>
				)}
				onPress={() =>
					handleAction(() => {
						if (!currentTrack) return
						openModal('LyricsSelection', undefined)
					})
				}
			/>
			<ShareSongAction onAction={handleAction} />
		</>
	)
}
