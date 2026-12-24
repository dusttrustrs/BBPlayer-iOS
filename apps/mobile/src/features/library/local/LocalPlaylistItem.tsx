import { useRouter } from 'expo-router'
import { memo, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import {
	GestureDetector,
	Touchable,
	usePanGesture,
} from 'react-native-gesture-handler'
import { Divider, Icon, Text, useTheme } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { ReorderableRow } from '@/components/common/ReorderableListAnimation'
import { likedPlaylistService } from '@/lib/services/likedPlaylistService'
import { LIST_ITEM_COVER_SIZE } from '@/theme/dimensions'
import type { Playlist } from '@/types/core/media'

export const PLAYLIST_ROW_HEIGHT = 80

export interface LocalPlaylistItemProps {
	item: Playlist & { isToView?: boolean; isLikedPlaylist?: boolean }
	index?: number
	canDrag?: boolean
	isDragging?: boolean
	onDragStart?: (index: number, translationY: number) => void
	onDragUpdate?: (translationY: number) => void
	onDragEnd?: () => void
}

const LocalPlaylistItem = memo(
	({
		item,
		index,
		canDrag = false,
		isDragging = false,
		onDragStart,
		onDragUpdate,
		onDragEnd,
	}: LocalPlaylistItemProps) => {
		const router = useRouter()
		const { colors } = useTheme()
		const isShared = !!item.shareId
		const isRemote = item.type !== 'local' && item.type !== 'dynamic'
		const didDragRef = useRef(false)

		const dragPan = usePanGesture({
			activateAfterLongPress: 250,
			enabled: canDrag,
			runOnJS: true,
			onActivate: (event) => {
				if (!canDrag || index === undefined) return
				didDragRef.current = true
				onDragStart?.(index, event.translationY)
			},
			onUpdate: (event) => {
				if (!didDragRef.current) return
				onDragUpdate?.(event.translationY)
			},
			onFinalize: () => {
				if (!didDragRef.current) return
				didDragRef.current = false
				onDragEnd?.()
			},
		})

		return (
			<ReorderableRow index={index ?? -1}>
				<GestureDetector gesture={dragPan}>
					<View
						collapsable={false}
						style={styles.rowWrapper}
					>
						<Touchable
							androidRipple={{}}
							style={styles.rectButton}
							onPress={() => {
								if (isDragging || didDragRef.current) return
								if (item.isLikedPlaylist && item.id <= 0) {
									void likedPlaylistService
										.ensureLikedPlaylist()
										.then((ensuredId) => {
											if (!ensuredId) return
											router.navigate({
												pathname: '/playlist/local/[id]',
												params: { id: String(ensuredId) },
											})
										})
									return
								}
								router.navigate({
									pathname: item.isToView
										? '/playlist/remote/toview'
										: '/playlist/local/[id]',
									params: { id: String(item.id) },
								})
							}}
							testID={`local-playlist-${item.id}`}
						>
							<View style={styles.itemContainer}>
								{item.isLikedPlaylist && !item.coverUrl ? (
									<View style={styles.likedCover}>
										<Icon
											source='heart'
											size={26}
											color='#ffffff'
										/>
									</View>
								) : item.isToView && !item.coverUrl ? (
									<View
										style={[
											styles.toViewCover,
											{ backgroundColor: colors.primary },
										]}
									>
										<Icon
											source='timer-outline'
											size={26}
											color={colors.onPrimary}
										/>
									</View>
								) : (
									<CoverWithPlaceHolder
										id={item.id}
										cover={item.coverUrl}
										title={item.title}
										size={LIST_ITEM_COVER_SIZE}
									/>
								)}
								<View style={styles.textContainer}>
									<Text
										variant='titleMedium'
										numberOfLines={1}
									>
										{item.title}
									</Text>
									<View style={styles.subtitleContainer}>
										<Text variant='bodySmall'>
											{item.isToView
												? '与\u2009B\u2009站「稍后再看」同步'
												: `${item.itemCount}\u2009首歌曲`}
										</Text>
										{item.isLikedPlaylist && (
											<Icon
												source='heart'
												color='#fb7299'
												size={13}
											/>
										)}
										{item.isPinned && (
											<Icon
												source='pin'
												color={colors.primary}
												size={13}
											/>
										)}
										{isShared && (
											<Icon
												source='account-group'
												color={colors.primary}
												size={13}
											/>
										)}
										{!isShared && isRemote && (
											<Icon
												source={'cloud'}
												color={colors.primary}
												size={13}
											/>
										)}
										{item.type === 'dynamic' && (
											<Icon
												source='merge'
												color={colors.primary}
												size={13}
											/>
										)}
									</View>
								</View>
								<Icon
									source='arrow-right'
									size={24}
								/>
							</View>
						</Touchable>
						<Divider />
					</View>
				</GestureDetector>
			</ReorderableRow>
		)
	},
)

const styles = StyleSheet.create({
	rowWrapper: {
		height: PLAYLIST_ROW_HEIGHT,
		justifyContent: 'space-between',
		overflow: 'hidden',
	},
	rectButton: {
		flex: 1,
		justifyContent: 'center',
		overflow: 'hidden',
	},
	itemContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		padding: 8,
	},
	likedCover: {
		width: LIST_ITEM_COVER_SIZE,
		height: LIST_ITEM_COVER_SIZE,
		borderRadius: 10,
		backgroundColor: '#fb7299',
		alignItems: 'center',
		justifyContent: 'center',
	},
	toViewCover: {
		width: LIST_ITEM_COVER_SIZE,
		height: LIST_ITEM_COVER_SIZE,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	textContainer: {
		marginLeft: 12,
		flex: 1,
	},
	subtitleContainer: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: 4,
	},
})

LocalPlaylistItem.displayName = 'LocalPlaylistItem'

export default LocalPlaylistItem
