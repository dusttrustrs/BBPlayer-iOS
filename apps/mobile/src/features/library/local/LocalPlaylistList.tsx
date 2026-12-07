import { Icon } from '@expo/ui'
import { LegendList, type LegendListRef } from '@legendapp/list/react-native'
import { observable } from '@legendapp/state'
import Color from 'color'
import {
	memo,
	useCallback,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { RefreshControl, StyleSheet, View } from 'react-native'
import {
	Icon as PaperIcon,
	Searchbar,
	Text,
	useTheme,
} from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import {
	ReorderableFloatingCard,
	ReorderableListProvider,
	useBiliMusicReorder,
} from '@/components/common/ReorderableListAnimation'
import { DataFetchingError } from '@/features/library/shared/DataFetchingError'
import { LocalPlaylistListSkeleton } from '@/features/library/skeletons/LibraryTabSkeleton'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import {
	usePlaylistLists,
	useSearchPlaylists,
} from '@/hooks/queries/db/playlist'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { LIST_ITEM_COVER_SIZE } from '@/theme/dimensions'
import type { Playlist } from '@/types/core/media'

import LocalPlaylistItem, { PLAYLIST_ROW_HEIGHT } from './LocalPlaylistItem'

export const libraryPlaylistDragging$ = observable(false)

const CREATE_PLAYLIST_ICON = Icon.select({
	ios: 'plus.rectangle.on.rectangle',
	android: import('@expo/material-symbols/playlist_add.xml'),
})

const IMPORT_PLAYLIST_ICON = Icon.select({
	ios: 'link',
	android: import('@expo/material-symbols/link.xml'),
})

const SUBSCRIBE_PLAYLIST_ICON = Icon.select({
	ios: 'person.2',
	android: import('@expo/material-symbols/group.xml'),
})

const MERGE_PLAYLIST_ICON = Icon.select({
	ios: 'arrow.merge',
	android: import('@expo/material-symbols/merge.xml'),
})

interface PlaylistListExtraData {
	canDragReorder: boolean
	isDragging: boolean
	orderPlaylists: Playlist[]
	onDragStart: (index: number, translationY: number) => void
	onDragUpdate: (translationY: number) => void
	onDragEnd: () => void
}

const renderPlaylistItem = ({
	item,
	index,
	extraData,
}: {
	item: Playlist & { isToView?: boolean }
	index: number
	extraData?: PlaylistListExtraData
}) => {
	const isDraggable = Boolean(extraData?.canDragReorder && !item.isToView)
	return (
		<LocalPlaylistItem
			item={item}
			index={index}
			canDrag={isDraggable}
			isDragging={extraData?.isDragging ?? false}
			onDragStart={extraData?.onDragStart}
			onDragUpdate={extraData?.onDragUpdate}
			onDragEnd={extraData?.onDragEnd}
		/>
	)
}

const LocalPlaylistListComponent = memo(() => {
	const theme = useTheme()
	const { colors } = theme
	const haveTrack = useCurrentTrack()
	const [refreshing, setRefreshing] = useState(false)
	const [searchQuery, setSearchQuery] = useState('')
	const deferredSearchQuery = useDeferredValue(searchQuery)
	const openModal = useModalStore((state) => state.open)
	const hasBilibiliCookie = useAppStore((state) => state.hasBilibiliCookie)
	const playlistOrder = useAppStore((state) => state.settings.playlistOrder)
	const setSettings = useAppStore((state) => state.setSettings)

	const {
		data: playlists,
		isPending: playlistsIsPending,
		isRefetching: playlistsIsRefetching,
		refetch,
		isError: playlistsIsError,
	} = usePlaylistLists()

	const { data: searchResults } = useSearchPlaylists(deferredSearchQuery, true)

	const orderedPlaylists = useMemo(() => {
		if (!playlists) return []
		if (!playlistOrder || playlistOrder.length === 0) {
			return playlists
		}
		const orderMap = new Map(playlistOrder.map((id, idx) => [id, idx]))
		const unknown: typeof playlists = []
		const known: typeof playlists = []
		for (const playlist of playlists) {
			if (orderMap.has(playlist.id)) {
				known.push(playlist)
			} else {
				unknown.push(playlist)
			}
		}
		known.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0))
		return [...unknown, ...known]
	}, [playlists, playlistOrder])

	const finalPlaylists = useMemo<(Playlist & { isToView?: boolean })[]>(() => {
		if (deferredSearchQuery.trim()) {
			return searchResults ?? []
		}

		if (orderedPlaylists.length === 0) return []

		if (!hasBilibiliCookie()) {
			return orderedPlaylists
		}
		return [
			{
				id: 1145141919810,
				title: '稍后再看',
				author: null,
				description: null,
				coverUrl: null,
				itemCount: 0,
				type: 'favorite',
				remoteSyncId: null,
				lastSyncedAt: null,
				createdAt: new Date(),
				updatedAt: new Date(),
				isToView: true,
			},
			...orderedPlaylists,
		] as (Playlist & { isToView?: boolean })[]
	}, [hasBilibiliCookie, orderedPlaylists, deferredSearchQuery, searchResults])

	const canDragReorder =
		!deferredSearchQuery.trim() && orderedPlaylists.length >= 2
	const minDraggableIndex = finalPlaylists[0]?.isToView ? 1 : 0

	const listRef = useRef<LegendListRef>(null)
	const finalPlaylistsRef = useRef(finalPlaylists)
	const orderedPlaylistsRef = useRef(orderedPlaylists)
	const minDraggableIndexRef = useRef(minDraggableIndex)
	const canDragReorderRef = useRef(canDragReorder)
	useEffect(() => {
		finalPlaylistsRef.current = finalPlaylists
	}, [finalPlaylists])
	useEffect(() => {
		orderedPlaylistsRef.current = orderedPlaylists
	}, [orderedPlaylists])
	useEffect(() => {
		minDraggableIndexRef.current = minDraggableIndex
	}, [minDraggableIndex])
	useEffect(() => {
		canDragReorderRef.current = canDragReorder
	}, [canDragReorder])

	const handleCommitReorder = useCallback(
		(from: number, to: number) => {
			const offset = minDraggableIndexRef.current
			const fromReal = from - offset
			const toReal = to - offset
			const current = orderedPlaylistsRef.current
			if (
				fromReal >= 0 &&
				fromReal < current.length &&
				toReal >= 0 &&
				toReal < current.length
			) {
				const next = [...current]
				const [moved] = next.splice(fromReal, 1)
				if (moved) {
					next.splice(toReal, 0, moved)
					setSettings({ playlistOrder: next.map((p) => p.id) })
				}
			}
		},
		[setSettings],
	)

	const scrollToOffset = useCallback((offset: number) => {
		void listRef.current?.scrollToOffset({ offset, animated: false })
	}, [])

	const handleDragStateChange = useCallback((dragging: boolean) => {
		libraryPlaylistDragging$.set(dragging)
	}, [])

	const {
		activeDrag,
		isDragging,
		contextValue,
		ghostY,
		liftProgress,
		startDrag,
		updateDrag,
		endDrag,
		cancelDrag,
		handleScroll,
		handleLayout,
		handleContentSizeChange,
	} = useBiliMusicReorder({
		rowHeight: PLAYLIST_ROW_HEIGHT,
		itemCount: finalPlaylists.length,
		minIndex: minDraggableIndex,
		scrollStep: 10,
		scrollToOffset,
		onCommitReorder: handleCommitReorder,
		onDragStateChange: handleDragStateChange,
	})

	useEffect(() => {
		if (!canDragReorder) {
			cancelDrag()
		}
	}, [canDragReorder, cancelDrag])

	useEffect(
		() => () => {
			libraryPlaylistDragging$.set(false)
		},
		[],
	)

	const keyExtractor = useCallback((item: Playlist) => item.id.toString(), [])

	const extraData = useMemo<PlaylistListExtraData>(
		() => ({
			canDragReorder,
			isDragging,
			orderPlaylists: finalPlaylists,
			onDragStart: startDrag,
			onDragUpdate: updateDrag,
			onDragEnd: endDrag,
		}),
		[
			canDragReorder,
			isDragging,
			finalPlaylists,
			startDrag,
			updateDrag,
			endDrag,
		],
	)

	const onRefresh = async () => {
		setRefreshing(true)
		await refetch()
		setRefreshing(false)
	}

	const menuActions = useMenuActions([
		{
			title: '新建播放列表',
			image: CREATE_PLAYLIST_ICON,
			onPress: () =>
				openModal('CreatePlaylist', { redirectToNewPlaylist: true }),
		},
		{
			title: '导入外部歌单',
			image: IMPORT_PLAYLIST_ICON,
			onPress: () => openModal('InputExternalPlaylistInfo', undefined),
		},
		{
			title: '订阅共享歌单',
			image: SUBSCRIBE_PLAYLIST_ICON,
			onPress: () => openModal('SubscribeToSharedPlaylist', undefined),
		},
		{
			title: '动态合并歌单',
			image: MERGE_PLAYLIST_ICON,
			onPress: () => openModal('MergePlaylists', undefined),
		},
	])

	if (playlistsIsPending) {
		return <LocalPlaylistListSkeleton />
	}

	if (playlistsIsError) {
		return (
			<DataFetchingError
				text='加载失败'
				onRetry={() => onRefresh()}
			/>
		)
	}

	const draggedItem = activeDrag ? finalPlaylists[activeDrag.from] : undefined

	return (
		<View style={styles.container}>
			<View style={styles.headerContainer}>
				<Text
					variant='titleMedium'
					style={styles.headerTitle}
				>
					播放列表
				</Text>
				<View style={styles.headerActionsContainer}>
					<Text variant='bodyMedium'>
						{playlists.length ?? 0}&thinsp;个播放列表
					</Text>
					<MenuView {...menuActions}>
						<IconButton
							icon='plus'
							size={20}
						/>
					</MenuView>
				</View>
			</View>
			<Searchbar
				placeholder='搜索播放列表'
				onChangeText={setSearchQuery}
				value={searchQuery}
				mode='bar'
				style={styles.searchbar}
				inputStyle={styles.searchInput}
			/>
			<View
				style={{
					flex: 1,
					overflow: 'visible',
					opacity: searchQuery !== deferredSearchQuery ? 0.5 : 1,
				}}
				onLayout={(event) => {
					handleLayout(event.nativeEvent.layout.height)
				}}
			>
				<ReorderableListProvider value={contextValue}>
					<LegendList
						ref={listRef}
						contentContainerStyle={{ paddingBottom: haveTrack ? 165 : 80 }}
						showsVerticalScrollIndicator={false}
						data={finalPlaylists ?? []}
						renderItem={renderPlaylistItem}
						extraData={extraData}
						recycleItems
						scrollEnabled={!isDragging}
						onScroll={(event) => {
							handleScroll(event.nativeEvent.contentOffset.y)
						}}
						onContentSizeChange={(_width, height) => {
							handleContentSizeChange(height)
						}}
						refreshControl={
							<RefreshControl
								enabled={!isDragging}
								refreshing={refreshing || playlistsIsRefetching}
								onRefresh={onRefresh}
								colors={[colors.primary]}
								progressViewOffset={50}
							/>
						}
						keyExtractor={keyExtractor}
						ListEmptyComponent={
							<Text style={styles.emptyList}>没有播放列表</Text>
						}
					/>
				</ReorderableListProvider>
				{activeDrag && draggedItem && (
					<ReorderableFloatingCard
						ghostY={ghostY}
						liftProgress={liftProgress}
						height={PLAYLIST_ROW_HEIGHT}
						liftScale={1.04}
						backgroundColor={theme.colors.elevation.level4}
						borderColor={Color(colors.outlineVariant).alpha(0.6).rgb().string()}
					>
						<View style={styles.floatingCardContent}>
							<CoverWithPlaceHolder
								id={draggedItem.id}
								cover={draggedItem.coverUrl}
								title={draggedItem.title}
								size={LIST_ITEM_COVER_SIZE}
							/>
							<View style={styles.ghostTextContainer}>
								<Text
									variant='titleMedium'
									numberOfLines={1}
									style={{ color: colors.primary, fontWeight: '600' }}
								>
									{draggedItem.title}
								</Text>
								<Text variant='bodySmall'>
									{draggedItem.itemCount}&thinsp;首歌曲
								</Text>
							</View>
							<PaperIcon
								source='drag-vertical'
								size={22}
								color={colors.onSurfaceVariant}
							/>
						</View>
					</ReorderableFloatingCard>
				)}
			</View>
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		flex: 1,
		marginHorizontal: 16,
	},
	headerContainer: {
		height: 48,
		marginBottom: 4,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	headerTitle: {
		fontWeight: 'bold',
	},
	headerActionsContainer: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	searchInput: {
		alignSelf: 'center',
	},
	searchbar: {
		borderRadius: 9999,
		textAlign: 'center',
		height: 45,
		marginBottom: 20,
		marginTop: 0,
	},
	floatingCardContent: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 8,
	},
	ghostTextContainer: {
		flex: 1,
		marginLeft: 12,
		marginRight: 8,
	},
	emptyList: {
		textAlign: 'center',
	},
})

LocalPlaylistListComponent.displayName = 'LocalPlaylistListComponent'

export default LocalPlaylistListComponent
