import { useRouter } from 'expo-router'
import { useCallback, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { Appbar, Text, useTheme } from 'react-native-paper'

import { PlaylistError } from '@/features/playlist/local/components/PlaylistError'
import { PlaylistHeader } from '@/features/playlist/remote/components/PlaylistHeader'
import { TrackList } from '@/features/playlist/remote/components/RemoteTrackList'
import { usePlaylistMenu } from '@/features/playlist/remote/hooks/usePlaylistMenu'
import { useTrackSelection } from '@/features/playlist/remote/hooks/useTrackSelection'
import { batchDownloadTracks } from '@/features/playlist/shared/batchDownloadTracks'
import { expandTracksMultiPages } from '@/features/playlist/shared/multiPageHelpers'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import { PlaylistPageSkeleton } from '@/features/playlist/skeletons/PlaylistSkeleton'
import { useMostPlayedTracks } from '@/hooks/queries/playHistory'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlaylistBackgroundColor } from '@/hooks/ui/usePlaylistBackgroundColor'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import { addToQueue } from '@/utils/player'
import toast from '@/utils/toast'

export default function RecentlyPlayedPage() {
	const isListReady = useScreenTransitionReady()
	const router = useRouter()
	const theme = useTheme()
	const { colors } = theme
	const openModal = useModalStore((state) => state.open)

	const {
		backgroundColor,
		primaryButtonColor,
		primaryButtonTextColor,
		secondaryButtonContainerColor,
		secondaryButtonIconColor,
	} = usePlaylistBackgroundColor(null, theme.dark, colors.background)

	const {
		selected,
		selectMode,
		toggle,
		enterSelectMode,
		exitSelectMode,
		setSelected,
	} = useTrackSelection()
	const selection = useMemo(
		() => ({
			active: selectMode,
			selected,
			toggle,
			enter: enterSelectMode,
			setSelected,
		}),
		[selectMode, selected, toggle, enterSelectMode, setSelected],
	)

	const { data: tracksData, isPending, isError } = useMostPlayedTracks(14, 10)

	const tracks = useMemo(() => {
		if (!tracksData) return []
		return tracksData.map((item) => item.track)
	}, [tracksData])

	const playTrack = useCallback(
		async (track: BilibiliTrack, playNext: boolean) => {
			await addToQueue({
				tracks: [track],
				playNow: false,
				clearQueue: false,
				playNext: playNext,
			})
		},
		[],
	)

	const handlePlay = useCallback(async (track: Track) => {
		await addToQueue({
			tracks: [track],
			playNow: true,
			clearQueue: false,
			startFromKey: track.uniqueKey,
			playNext: false,
		})
	}, [])

	const handlePlayAll = useCallback(async () => {
		if (!tracksData || tracksData.length === 0) {
			toast.error('没有可播放的歌曲')
			return
		}
		const playlistTracks = tracksData.map((item) => item.track)
		const toastId = 'expand-mp-recently'
		toast.loading('正在展开分 P 曲目…', { id: toastId, duration: Infinity })
		try {
			const { tracks: expandedTracks } = await expandTracksMultiPages(
				playlistTracks,
				{ isRemote: false },
			)
			toast.dismiss(toastId)
			await addToQueue({
				tracks: expandedTracks,
				playNow: true,
				clearQueue: true,
				playNext: false,
			})
		} catch (e) {
			toast.dismiss(toastId)
			toastAndLogError('播放全部失败', e, 'UI.Playlist.Recently')
		}
	}, [tracksData])

	const trackMenuItems = usePlaylistMenu(playTrack)

	const bilibiliTracks = useMemo(() => {
		return tracks as BilibiliTrack[]
	}, [tracks])

	if (isPending || !isListReady) {
		return <PlaylistPageSkeleton animate={isListReady} />
	}

	if (isError) {
		return <PlaylistError text='加载失败' />
	}

	const isEmpty = !tracksData || tracksData.length === 0

	return (
		<View style={[styles.container, { backgroundColor }]}>
			<Appbar.Header
				elevated
				style={{ backgroundColor: 'transparent' }}
			>
				<Appbar.BackAction
					onPress={() => {
						if (selectMode) {
							exitSelectMode()
						} else {
							router.back()
						}
					}}
				/>
				<Appbar.Content
					title={
						selectMode ? `已选择\u2009${selected.size}\u2009首` : '最近常听'
					}
				/>
				{selectMode ? (
					<MultiSelectToolbar
						actions={{
							selectAll: {
								active:
									tracks.length > 0 && tracks.every((t) => selected.has(t.id)),
								accessibilityLabel:
									tracks.length > 0 && tracks.every((t) => selected.has(t.id))
										? '取消全选'
										: '全选',
								onPress: () => {
									const isAllSelected =
										tracks.length > 0 && tracks.every((t) => selected.has(t.id))
									setSelected(
										isAllSelected
											? new Set()
											: new Set(tracks.map((t) => t.id)),
									)
								},
							},
							invertSelect: {
								onPress: () =>
									setSelected(
										new Set(
											tracks
												.filter((t) => !selected.has(t.id))
												.map((t) => t.id),
										),
									),
							},
							addToLocal: {
								onPress: () => {
									const payloads = []
									for (const selectedId of selected) {
										const track = tracks.find((t) => t.id === selectedId)
										if (track && track.artist) {
											payloads.push({
												track,
												artist: track.artist,
											})
										}
									}
									openModal('BatchAddTracksToLocalPlaylist', {
										payloads,
									})
								},
							},
							addToBilibiliFav: {
								onPress: () => {
									const bvids = Array.from(
										new Set(
											tracks
												.filter(
													(t): t is BilibiliTrack =>
														selected.has(t.id) && t.source === 'bilibili',
												)
												.map((t) => t.bilibiliMetadata.bvid)
												.filter(Boolean),
										),
									)
									if (bvids.length === 0) {
										toast.info('所选歌曲中没有 B 站曲目')
										return
									}
									openModal('AddVideoToBilibiliFavorite', { bvids })
								},
							},
							download: {
								onPress: () => {
									const selectedTracks = tracks.filter((t) =>
										selected.has(t.id),
									)
									if (selectedTracks.length === 0) {
										toast.info('请先选择歌曲')
										return
									}
									void batchDownloadTracks(selectedTracks, {
										syncRemoteToLocal: false,
										scope: 'UI.Playlist.Recently',
									}).then((count) => {
										if (count > 0) exitSelectMode()
									})
								},
							},
						}}
					/>
				) : null}
			</Appbar.Header>

			<View style={styles.listContainer}>
				{isEmpty ? (
					<View style={styles.emptyContainer}>
						<Text variant='bodyLarge'>暂无播放记录</Text>
					</View>
				) : (
					<TrackList
						tracks={bilibiliTracks}
						playTrack={handlePlay}
						trackMenuItems={trackMenuItems}
						selection={selection}
						enablePlayEntirePlaylist
						ListHeaderComponent={
							<PlaylistHeader
								title='最近常听'
								subtitles='最近14天最常播放的歌曲'
								description={undefined}
								mainButtonIcon='play'
								mainButtonText='播放全部'
								id='recently-played'
								onClickMainButton={handlePlayAll}
								primaryButtonColor={primaryButtonColor}
								primaryButtonTextColor={primaryButtonTextColor}
								secondaryButtonContainerColor={secondaryButtonContainerColor}
								secondaryButtonIconColor={secondaryButtonIconColor}
							/>
						}
					/>
				)}
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listContainer: {
		flex: 1,
	},
	emptyContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		padding: 16,
	},
})
