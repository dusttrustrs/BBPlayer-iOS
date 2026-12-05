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
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from 'react-native-reanimated'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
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
import * as Haptics from '@/utils/haptics'

import LocalPlaylistItem, { PLAYLIST_ROW_HEIGHT } from './LocalPlaylistItem'

export const libraryPlaylistDragging$ = observable(false)

const EDGE_ZONE = 64
const SCROLL_STEP = 10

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
	draggingFromIndex: number | null
	onDragStart: (index: number, translationY: number, touchY: number) => void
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
			isDragging={extraData?.draggingFromIndex === index}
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

	const [drag, setDrag] = useState<{
		from: number
		to: number
		slot: number
	} | null>(null)
	const dragRef = useRef<{ from: number; to: number; slot: number } | null>(
		null,
	)
	const dragStartTranslationRef = useRef(0)
	const dragTranslationRef = useRef(0)
	const dragTouchOffsetRef = useRef(0)
	const dragOriginRef = useRef(0)
	const scrollOffsetRef = useRef(0)
	const contentHeightRef = useRef(0)
	const listHeightRef = useRef(0)
	const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null)
	const scrollDirectionRef = useRef<-1 | 0 | 1>(0)

	const ghostY = useSharedValue(0)
	const lineY = useSharedValue(0)
	const ghostStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: ghostY.value }],
	}))
	const lineStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: lineY.value }],
	}))

	const stopAutoScroll = useCallback(() => {
		if (autoScrollRef.current !== null) {
			clearInterval(autoScrollRef.current)
			autoScrollRef.current = null
		}
		scrollDirectionRef.current = 0
	}, [])

	useEffect(
		() => () => {
			stopAutoScroll()
			libraryPlaylistDragging$.set(false)
		},
		[stopAutoScroll],
	)

	const updateDropTarget = useCallback(
		(translationY: number) => {
			const active = dragRef.current
			if (!active) return
			const ghostTop =
				dragOriginRef.current + translationY - dragStartTranslationRef.current
			ghostY.set(ghostTop)
			const minSlot = minDraggableIndexRef.current
			const maxSlot = finalPlaylistsRef.current.length
			const rawSlot = Math.round(
				(ghostTop + dragTouchOffsetRef.current + scrollOffsetRef.current) /
					PLAYLIST_ROW_HEIGHT,
			)
			const slot = Math.max(minSlot, Math.min(maxSlot, rawSlot))
			lineY.set(slot * PLAYLIST_ROW_HEIGHT - scrollOffsetRef.current - 1.5)
			const to = Math.max(
				minSlot,
				Math.min(maxSlot - 1, slot > active.from ? slot - 1 : slot),
			)
			if (slot !== active.slot) {
				dragRef.current = { ...active, to, slot }
				setDrag(dragRef.current)
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			}
		},
		[ghostY, lineY],
	)

	const updateDrag = useCallback(
		(translationY: number) => {
			if (!dragRef.current) return
			dragTranslationRef.current = translationY
			updateDropTarget(translationY)
			const localY =
				dragOriginRef.current +
				translationY -
				dragStartTranslationRef.current +
				dragTouchOffsetRef.current
			const direction =
				localY < EDGE_ZONE
					? -1
					: localY > listHeightRef.current - EDGE_ZONE
						? 1
						: 0
			if (direction === scrollDirectionRef.current) return
			stopAutoScroll()
			if (direction !== 0) {
				scrollDirectionRef.current = direction
				autoScrollRef.current = setInterval(() => {
					const maxOffset = Math.max(
						0,
						contentHeightRef.current - listHeightRef.current,
					)
					const next = Math.max(
						0,
						Math.min(
							maxOffset,
							scrollOffsetRef.current + direction * SCROLL_STEP,
						),
					)
					if (next === scrollOffsetRef.current) return
					void listRef.current?.scrollToOffset({
						offset: next,
						animated: false,
					})
					scrollOffsetRef.current = next
					updateDropTarget(dragTranslationRef.current)
				}, 16)
			}
		},
		[stopAutoScroll, updateDropTarget],
	)

	const startDrag = useCallback(
		(index: number, translationY: number, touchY: number) => {
			if (
				!canDragReorderRef.current ||
				index < minDraggableIndexRef.current ||
				dragRef.current
			) {
				return
			}
			libraryPlaylistDragging$.set(true)
			const touchOffset = Math.max(0, Math.min(PLAYLIST_ROW_HEIGHT, touchY))
			const minSlot = minDraggableIndexRef.current
			const slot = Math.max(
				minSlot,
				Math.min(
					finalPlaylistsRef.current.length,
					index + (touchOffset >= PLAYLIST_ROW_HEIGHT / 2 ? 1 : 0),
				),
			)
			const next = { from: index, to: index, slot }
			dragRef.current = next
			setDrag(next)
			dragStartTranslationRef.current = translationY
			dragTranslationRef.current = translationY
			dragTouchOffsetRef.current = touchOffset
			dragOriginRef.current =
				index * PLAYLIST_ROW_HEIGHT - scrollOffsetRef.current
			ghostY.set(dragOriginRef.current)
			lineY.set(slot * PLAYLIST_ROW_HEIGHT - scrollOffsetRef.current - 1.5)
			void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
		},
		[ghostY, lineY],
	)

	const endDrag = useCallback(() => {
		stopAutoScroll()
		libraryPlaylistDragging$.set(false)
		const active = dragRef.current
		dragRef.current = null
		setDrag(null)
		if (active && active.from !== active.to) {
			const offset = minDraggableIndexRef.current
			const fromReal = active.from - offset
			const toReal = active.to - offset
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
					void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
				}
			}
		}
	}, [setSettings, stopAutoScroll])

	const keyExtractor = useCallback((item: Playlist) => item.id.toString(), [])

	const extraData = useMemo<PlaylistListExtraData>(
		() => ({
			canDragReorder,
			draggingFromIndex: drag?.from ?? null,
			onDragStart: startDrag,
			onDragUpdate: updateDrag,
			onDragEnd: endDrag,
		}),
		[canDragReorder, drag?.from, startDrag, updateDrag, endDrag],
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

	const draggedItem = drag ? finalPlaylists[drag.from] : undefined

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
					overflow: 'hidden',
					opacity: searchQuery !== deferredSearchQuery ? 0.5 : 1,
				}}
				onLayout={(event) => {
					listHeightRef.current = event.nativeEvent.layout.height
				}}
			>
				<LegendList
					ref={listRef}
					contentContainerStyle={{ paddingBottom: haveTrack ? 165 : 80 }}
					showsVerticalScrollIndicator={false}
					data={finalPlaylists ?? []}
					renderItem={renderPlaylistItem}
					extraData={extraData}
					recycleItems
					scrollEnabled={drag === null}
					onScroll={(event) => {
						scrollOffsetRef.current = event.nativeEvent.contentOffset.y
						if (dragRef.current) {
							updateDropTarget(dragTranslationRef.current)
						}
					}}
					onContentSizeChange={(_width, height) => {
						contentHeightRef.current = height
					}}
					refreshControl={
						<RefreshControl
							enabled={drag === null}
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
				{drag && (
					<Animated.View
						pointerEvents='none'
						style={[
							{
								position: 'absolute',
								left: 8,
								right: 8,
								top: 0,
								height: 3,
								borderRadius: 2,
								backgroundColor: colors.primary,
								zIndex: 2,
							},
							lineStyle,
						]}
					/>
				)}
				{drag && draggedItem && (
					<Animated.View
						pointerEvents='none'
						style={[
							styles.ghostCard,
							{
								backgroundColor: Color(theme.colors.elevation.level4)
									.alpha(0.92)
									.rgb()
									.string(),
							},
							ghostStyle,
						]}
					>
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
					</Animated.View>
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
	ghostCard: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		height: PLAYLIST_ROW_HEIGHT,
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 8,
		borderRadius: 12,
		elevation: 8,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 4 },
		shadowOpacity: 0.28,
		shadowRadius: 6,
		zIndex: 3,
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
