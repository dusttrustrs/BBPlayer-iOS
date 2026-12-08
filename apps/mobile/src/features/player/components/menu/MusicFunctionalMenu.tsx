import { useEqualizerEnabled } from '@bbplayer/orpheus'
import { useRouter } from 'expo-router'
import { Divider, List } from 'react-native-paper'

import { formatAudioQualityLabel } from '@/constants/audioQuality'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import usePreferredAudioQuality from '@/hooks/player/usePreferredAudioQuality'
import { useModalStore } from '@/hooks/stores/useModalStore'

import {
	HighFreqButton,
	HighFreqRow,
	PlaybackStatusAction,
	PlayerDownloadButton,
	PlayerModeSwitch,
	SharedTrackActions,
	ShareSongAction,
	type PlayerMenuContentProps,
} from './PlayerMenuContent'

export function MusicFunctionalMenu({
	onAction: handleAction,
}: PlayerMenuContentProps) {
	const router = useRouter()
	const currentTrack = useCurrentTrack()
	const equalizerEnabled = useEqualizerEnabled()
	const openModal = useModalStore((state) => state.open)
	const audioQualityLabel = formatAudioQualityLabel(usePreferredAudioQuality())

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
			<HighFreqRow style={{ paddingBottom: 12 }}>
				<HighFreqButton
					icon='speedometer'
					label='倍速'
					onPress={() =>
						handleAction(() => openModal('PlaybackSpeed', undefined))
					}
				/>
				<HighFreqButton
					icon='timer-outline'
					label='定时关闭'
					onPress={() => handleAction(() => openModal('SleepTimer', undefined))}
				/>
				<PlayerDownloadButton onAction={handleAction} />
			</HighFreqRow>
			<List.Item
				testID='player-menu-audio-quality'
				title='默认音质'
				description={audioQualityLabel}
				left={(props) => (
					<List.Icon
						{...props}
						icon='music-note'
					/>
				)}
				onPress={() => handleAction(() => openModal('AudioQuality', undefined))}
			/>
			<List.Item
				testID='player-menu-equalizer'
				title='均衡器'
				description={equalizerEnabled ? '已开启' : '已关闭'}
				left={(props) => (
					<List.Icon
						{...props}
						icon='equalizer'
					/>
				)}
				onPress={() => handleAction(() => router.push('/settings/equalizer'))}
			/>
			<PlaybackStatusAction onAction={handleAction} />
			<PlayerModeSwitch onAction={handleAction} />
			<Divider />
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
