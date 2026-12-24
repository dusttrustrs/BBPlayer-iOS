import { DownloadState } from '@bbplayer/orpheus'
import { Icon as ExpoIcon, Host } from '@expo/ui'
import type {
	LegendListProps,
	LegendListRef,
} from '@legendapp/list/react-native'
import { LegendList } from '@legendapp/list/react-native'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import type { RefObject } from 'react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable'
import {
	Divider,
	Icon,
	List,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'
import type { MD3Theme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import {
	type LocalDisplayRow,
	buildLocalDisplayRows,
} from '@/features/playlist/shared/multiPageHelpers'
import {
	MultiPageLoadingRow,
	MultiPageSubRow,
} from '@/features/playlist/shared/MultiPageSubRow'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useBatchDownloadStatus } from '@/hooks/queries/orpheus'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import { useDeferredSheetAction } from '@/hooks/ui/useDeferredSheetAction'
import { LIST_ITEM_COVER_SIZE } from '@/theme/dimensions'
import type { BilibiliTrack, Playlist, Track } from '@/types/core/media'
import type {
	ListRenderItemInfoWithExtraData,
	SelectionState,
} from '@/types/legendlist'
import * as Haptics from '@/utils/haptics'
import { resolveTrackCover } from '@/utils/imageUrl'

import type { TrackMenuItem } from './LocalPlaylistItem'
import { TrackListItem } from './LocalPlaylistItem'

const EMPTY_IDS: string[] = []
const EMPTY_SET: Set<string> = new Set()
const EMPTY_COUNT_MAP: Record<string, number> = {}
const EMPTY_PARTS_MAP: Record<string, BilibiliTrack[]> = {}

const ListDivider = () => <Divider />

const getItemType = (row: LocalDisplayRow) => row.kind
const keyExtractor = (row: LocalDisplayRow) => row.key

interface LocalTrackListProps extends Omit<
	LegendListProps<LocalDisplayRow>,
	| 'data'
	| 'renderItem'
	| 'extraData'
	| 'keyExtractor'
	| 'getItemType'
	| 'onViewableItemsChanged'
> {
	/** 要显示的本地曲目数组 */
	tracks: Track[]
	/** 所属的播放列表信息 */
	playlist: Playlist
	/** 点击曲目时的处理函数 */
	handleTrackPress: (track: Track) => void
	/** 生成曲目菜单项的函数 */
	trackMenuItems: (
		track: Track,
		downloadState?: DownloadState,
	) => TrackMenuItem[]
	/** 多选状态管理 */
	selection: SelectionState
	/** 列表引用 */
	listRef?: RefObject<LegendListRef | null>
	/** 是否还有下一页数据（可选） */
	hasNextPage?: boolean
	/** 是否正在获取下一页数据（可选） */
	isFetchingNextPage?: boolean
	/** 数据是否已过期，如果为 true，列表项会显示半透明（可选） */
	isStale?: boolean
	/** 当前设备是否处于无网络离线状态 */
	isOffline?: boolean
	/** 在离线状态下，哪些歌曲的 uniqueKey 是被完整缓存可以播放的 */
	playableOfflineKeys?: Set<string>
	/** 是否处于搜索状态 */
	isSearching?: boolean
	/** 外部预取的下载状态映射（可选） */
	downloadStatus?: Record<string, DownloadState>
	/** 左滑删除回调（仅本地可编辑歌单有效） */
	onDeleteTrack?: (trackId: number) => void
	/** 当前展开的分 P bvid 集合 */
	expandedBvids?: Set<string>
	/** 异步拉取的分 P 列表映射 */
	fetchedPartsByBvid?: Record<string, BilibiliTrack[]>
	/** 正在拉取分 P 列表的 bvid 集合 */
	loadingBvids?: Set<string>
	/** 分 P 数量缓存映射 */
	multiPageCountMap?: Record<string, number>
	/** 双击切换分 P 展开/收起 */
	onToggleMultiPageExpand?: (
		bvid: string,
		parentTrack: Track,
		hasLocalParts: boolean,
	) => void
	/** 播放分 P 组合或指定分 P */
	onPlayMultiPageGroup?: (
		bvid: string,
		parentTrack: Track,
		existingParts?: Track[],
		startPartKey?: string,
	) => void
	/** 当前播放曲目 uniqueKey */
	currentTrackKey?: string
	/** 可见曲目 uniqueKey 变化回调 */
	onViewableTrackKeysChange?: (keys: string[]) => void
	/** 在 selectMode 下长按拖拽把手时触发 */
	onDragStart?: (trackIndex: number, trackId: number, absoluteY: number) => void
	/** 手指在拖拽过程中持续移动时触发 */
	onDragUpdate?: (absoluteY: number) => void
	/** 手指抬起或手势取消时触发 */
	onDragEnd?: () => void
	/** 高亮显示插入位置 */
	insertAfterIndex?: number | null
}

interface ExtraData {
	handleTrackPress: (track: Track) => void
	handleMenuPress: (track: Track, downloadState?: DownloadState) => void
	selection: SelectionState
	playlist: Playlist
	downloadStatus?: Record<string, DownloadState>
	isStale?: boolean
	isOffline?: boolean
	playableOfflineKeys?: Set<string>
	isSearching?: boolean
	onDeleteTrack?: (trackId: number) => void
	fetchedPartsByBvid: Record<string, BilibiliTrack[]>
	onToggleMultiPageExpand?: (
		bvid: string,
		parentTrack: Track,
		hasLocalParts: boolean,
	) => void
	onPlayMultiPageGroup?: (
		bvid: string,
		parentTrack: Track,
		existingParts?: Track[],
		startPartKey?: string,
	) => void
	currentTrackKey?: string
	onDragStart?: (trackIndex: number, trackId: number, absoluteY: number) => void
	onDragUpdate?: (absoluteY: number) => void
	onDragEnd?: () => void
	insertAfterIndex: number | null
	colors: MD3Theme['colors']
	isReadOnly: boolean
}

const SwipeDeleteAction = ({
	colors,
	onPress,
}: {
	colors: MD3Theme['colors']
	onPress: () => void
}) => (
	<Pressable
		onPress={() => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			onPress()
		}}
		style={({ pressed }) => [
			styles.swipeDeleteAction,
			{
				backgroundColor: colors.error,
				opacity: pressed ? 0.85 : 1,
			},
		]}
		accessibilityLabel='删除歌曲'
	>
		<Icon
			source='trash-can-outline'
			size={22}
			color={colors.onError}
		/>
	</Pressable>
)

const renderItem = ({
	item: row,
	extraData,
}: ListRenderItemInfoWithExtraData<LocalDisplayRow, ExtraData>) => {
	if (!extraData) throw new Error('Extradata 不存在')
	const {
		handleTrackPress,
		handleMenuPress,
		selection,
		playlist,
		downloadStatus,
		isStale,
		isOffline,
		playableOfflineKeys,
		isSearching,
		onDeleteTrack,
		fetchedPartsByBvid,
		onToggleMultiPageExpand,
		onPlayMultiPageGroup,
		currentTrackKey,
		onDragStart,
		onDragUpdate,
		onDragEnd,
		insertAfterIndex,
		colors,
		isReadOnly,
	} = extraData

	if (row.kind === 'multipage-loading') {
		return <MultiPageLoadingRow />
	}

	if (row.kind === 'multipage-part') {
		const partDownloadState = downloadStatus?.[row.track.uniqueKey]
		const isUnplayableOffline =
			isOffline &&
			playableOfflineKeys &&
			!playableOfflineKeys.has(row.track.uniqueKey)
		return (
			<View style={{ opacity: isStale || isUnplayableOffline ? 0.4 : 1 }}>
				<MultiPageSubRow
					partNumber={row.partNumber}
					track={row.track}
					isLastPart={row.isLastPart}
					downloadState={partDownloadState}
					onPress={() => {
						if (onPlayMultiPageGroup) {
							onPlayMultiPageGroup(
								row.parentBvid,
								row.parentTrack,
								row.allParts,
								row.track.uniqueKey,
							)
						} else {
							handleTrackPress(row.track)
						}
					}}
					onMenuPress={() => handleMenuPress(row.track, partDownloadState)}
				/>
			</View>
		)
	}

	if (row.kind === 'multipage-group') {
		const firstPart = row.parts[0]
		const downloadState = downloadStatus?.[firstPart.uniqueKey]
		const isUnplayableOffline =
			isOffline &&
			playableOfflineKeys &&
			!row.parts.some((p) => playableOfflineKeys.has(p.uniqueKey))
		const isHighlighted = Boolean(
			currentTrackKey && row.parts.some((p) => p.uniqueKey === currentTrackKey),
		)

		return (
			<>
				<View style={{ opacity: isStale || isUnplayableOffline ? 0.4 : 1 }}>
					<TrackListItem
						index={row.displayIndex}
						onTrackPress={() => {
							if (onPlayMultiPageGroup) {
								onPlayMultiPageGroup(row.bvid, row.parentTrack, row.parts)
							} else {
								handleTrackPress(firstPart)
							}
						}}
						onMenuPress={() => handleMenuPress(firstPart, downloadState)}
						onDragStart={
							isReadOnly || !onDragStart
								? undefined
								: (absoluteY) =>
										onDragStart(
											row.originalIndex,
											row.parentTrack.id,
											absoluteY,
										)
						}
						onDragUpdate={isReadOnly ? undefined : onDragUpdate}
						onDragEnd={isReadOnly ? undefined : onDragEnd}
						disabled={
							row.parentTrack.source === 'bilibili' &&
							!row.parentTrack.bilibiliMetadata.videoIsValid
						}
						data={row.parentTrack}
						playlist={playlist}
						toggleSelected={(id: number) => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
							selection.toggle(id)
						}}
						isSelected={selection.selected.has(row.parentTrack.id)}
						selectMode={selection.active}
						isSearching={isSearching}
						enterSelectMode={(id: number) => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
							selection.enter(id)
						}}
						downloadState={downloadState}
						isReadOnly={isReadOnly}
						isMultiPage
						multiPageCount={row.pageCount}
						isMultiPageExpanded={row.isExpanded}
						onDoubleTapExpand={
							onToggleMultiPageExpand
								? () => onToggleMultiPageExpand(row.bvid, row.parentTrack, true)
								: undefined
						}
						highlightedOverride={isHighlighted}
					/>
				</View>
				{insertAfterIndex === row.originalIndex && (
					<View
						pointerEvents='none'
						style={{
							height: 2,
							backgroundColor: colors.primary,
							marginHorizontal: 8,
						}}
					/>
				)}
			</>
		)
	}

	const item = row.track
	const downloadState = downloadStatus?.[item.uniqueKey]
	const isUnplayableOffline =
		isOffline && playableOfflineKeys && !playableOfflineKeys.has(item.uniqueKey)
	const bvid = item.source === 'bilibili' ? item.bilibiliMetadata.bvid : ''
	const isHighlighted = Boolean(
		row.isMultiPageParent &&
		currentTrackKey &&
		bvid &&
		currentTrackKey.startsWith(`bilibili::${bvid}::`),
	)

	const itemNode = (
		<View style={{ opacity: isStale || isUnplayableOffline ? 0.4 : 1 }}>
			<TrackListItem
				index={row.displayIndex}
				onTrackPress={() => {
					if (row.isMultiPageParent && bvid && onPlayMultiPageGroup) {
						onPlayMultiPageGroup(bvid, item, fetchedPartsByBvid[bvid])
					} else {
						handleTrackPress(item)
					}
				}}
				onMenuPress={() => {
					handleMenuPress(item, downloadState)
				}}
				onDragStart={
					isReadOnly || !onDragStart
						? undefined
						: (absoluteY) => onDragStart(row.originalIndex, item.id, absoluteY)
				}
				onDragUpdate={isReadOnly ? undefined : onDragUpdate}
				onDragEnd={isReadOnly ? undefined : onDragEnd}
				disabled={
					item.source === 'bilibili' && !item.bilibiliMetadata.videoIsValid
				}
				data={item}
				playlist={playlist}
				toggleSelected={(id: number) => {
					void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
					selection.toggle(id)
				}}
				isSelected={selection.selected.has(item.id)}
				selectMode={selection.active}
				isSearching={isSearching}
				enterSelectMode={(id: number) => {
					void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
					selection.enter(id)
				}}
				downloadState={downloadState}
				isReadOnly={isReadOnly}
				isMultiPage={row.isMultiPageParent}
				multiPageCount={row.pageCount}
				isMultiPageExpanded={row.isExpanded}
				onDoubleTapExpand={
					row.isMultiPageParent && bvid && onToggleMultiPageExpand
						? () => onToggleMultiPageExpand(bvid, item, false)
						: undefined
				}
				highlightedOverride={isHighlighted}
			/>
		</View>
	)

	const canSwipeDelete =
		!selection.active &&
		!isReadOnly &&
		playlist.type === 'local' &&
		typeof onDeleteTrack === 'function'

	return (
		<>
			{canSwipeDelete ? (
				<ReanimatedSwipeable
					friction={2}
					overshootRight={false}
					rightThreshold={48}
					renderRightActions={() => (
						<SwipeDeleteAction
							colors={colors}
							onPress={() => onDeleteTrack(item.id)}
						/>
					)}
				>
					{itemNode}
				</ReanimatedSwipeable>
			) : (
				itemNode
			)}
			{insertAfterIndex === row.originalIndex && (
				<View
					pointerEvents='none'
					style={{
						height: 2,
						backgroundColor: colors.primary,
						marginHorizontal: 8,
					}}
				/>
			)}
		</>
	)
}

const HighFreqButton = ({
	item,
	onDismiss,
}: {
	item: TrackMenuItem
	onDismiss: (action: () => void) => void
}) => {
	const theme = useTheme()

	return (
		<SquircleView
			style={{
				borderRadius: 16,
				overflow: 'hidden',
				backgroundColor: theme.colors.elevation.level2,
				flex: 1,
				marginHorizontal: 4,
			}}
			cornerSmoothing={0.6}
		>
			<TouchableRipple
				onPress={() => {
					onDismiss(item.onPress)
				}}
				style={{ flex: 1 }}
			>
				<View
					style={{
						alignItems: 'center',
						justifyContent: 'center',
						paddingVertical: 16,
						height: 80,
					}}
				>
					<Host matchContents>
						<ExpoIcon
							name={item.leadingIcon}
							size={28}
							color={theme.colors.onSurface}
						/>
					</Host>
					<Text
						variant='labelMedium'
						style={{ marginTop: 8 }}
						numberOfLines={1}
					>
						{item.title}
					</Text>
				</View>
			</TouchableRipple>
		</SquircleView>
	)
}

export function LocalTrackList({
	tracks,
	playlist,
	handleTrackPress,
	trackMenuItems,
	selection,
	ListHeaderComponent,
	onEndReached,
	isFetchingNextPage,
	hasNextPage,
	isStale,
	isOffline,
	playableOfflineKeys,
	isSearching,
	downloadStatus: downloadStatusProp,
	onDeleteTrack,
	expandedBvids,
	fetchedPartsByBvid,
	loadingBvids,
	multiPageCountMap,
	onToggleMultiPageExpand,
	onPlayMultiPageGroup,
	currentTrackKey,
	onViewableTrackKeysChange,
	listRef,
	onDragStart,
	onDragUpdate,
	onDragEnd,
	insertAfterIndex,
	...flashListProps
}: LocalTrackListProps) {
	const haveTrack = useCurrentTrack()
	const insets = useSafeAreaInsets()
	const theme = useTheme()
	const isReadOnly =
		playlist.shareRole === 'subscriber' || playlist.type === 'dynamic'
	const ids = useMemo(
		() => (downloadStatusProp ? EMPTY_IDS : tracks.map((t) => t.uniqueKey)),
		[downloadStatusProp, tracks],
	)
	const { data: fetchedDownloadStatus } = useBatchDownloadStatus(ids)
	const downloadStatus = downloadStatusProp ?? fetchedDownloadStatus
	const sheetRef = useRef<TrueSheet>(null)
	const menuScrollViewRef = useRef<ScrollView>(null)
	const [menuSheetMounted, setMenuSheetMounted] = useState(false)
	const { deferAction, runPendingAction } = useDeferredSheetAction()

	const resolvedPartsByBvid = fetchedPartsByBvid ?? EMPTY_PARTS_MAP
	const collapseEnabled =
		!selection.active && !isSearching && playlist.type !== 'multi_page'

	const displayRows = useMemo(
		() =>
			buildLocalDisplayRows(
				tracks,
				expandedBvids ?? EMPTY_SET,
				multiPageCountMap ?? EMPTY_COUNT_MAP,
				resolvedPartsByBvid,
				loadingBvids ?? EMPTY_SET,
				{ collapseEnabled },
			),
		[
			tracks,
			expandedBvids,
			multiPageCountMap,
			resolvedPartsByBvid,
			loadingBvids,
			collapseEnabled,
		],
	)

	const [menuState, setMenuState] = useState<{
		visible: boolean
		track: Track | null
		downloadState?: DownloadState
	}>({
		visible: false,
		track: null,
		downloadState: undefined,
	})
	const setMenuSheetRef = useCallback((sheet: TrueSheet | null) => {
		sheetRef.current = sheet
		if (sheet) {
			sheet.present().catch(() => {
				setMenuState((prev) => ({ ...prev, visible: false }))
			})
		}
	}, [])

	const handleMenuPress = useCallback(
		(track: Track, downloadState?: DownloadState) => {
			setMenuState({ visible: true, track, downloadState })
			if (sheetRef.current) {
				sheetRef.current?.present().catch(() => {
					setMenuState((prev) => ({ ...prev, visible: false }))
				})
				return
			}
			setMenuSheetMounted(true)
		},
		[],
	)

	const dismissMenu = useCallback(
		(action?: () => void) => {
			if (action) deferAction(action)
			sheetRef.current?.dismiss().catch(() => {
				// ignore error
			})
		},
		[deferAction],
	)

	const { highFreqItems, normalItems } = (() => {
		if (!menuState.track) return { highFreqItems: [], normalItems: [] }
		const allItems = trackMenuItems(menuState.track, menuState.downloadState)
		return {
			highFreqItems: allItems.filter((i) => i.isHighFreq),
			normalItems: allItems.filter((i) => !i.isHighFreq),
		}
	})()

	const handleViewableItemsChanged = useCallback(
		({ viewableItems }: { viewableItems: { item: LocalDisplayRow }[] }) => {
			if (!onViewableTrackKeysChange) return
			const keys: string[] = []
			for (const { item: row } of viewableItems) {
				if (row.kind === 'track' || row.kind === 'multipage-part') {
					keys.push(row.track.uniqueKey)
				} else if (row.kind === 'multipage-group') {
					for (const part of row.parts) {
						keys.push(part.uniqueKey)
					}
				}
			}
			onViewableTrackKeysChange(keys)
		},
		[onViewableTrackKeysChange],
	)

	const extraData = useMemo<ExtraData>(
		() => ({
			selection,
			handleTrackPress,
			handleMenuPress,
			playlist,
			downloadStatus,
			isStale,
			isOffline,
			playableOfflineKeys,
			isSearching,
			onDeleteTrack,
			fetchedPartsByBvid: resolvedPartsByBvid,
			onToggleMultiPageExpand,
			onPlayMultiPageGroup,
			currentTrackKey,
			onDragStart,
			onDragUpdate,
			onDragEnd,
			insertAfterIndex: insertAfterIndex ?? null,
			colors: theme.colors,
			isReadOnly,
		}),
		[
			selection,
			handleTrackPress,
			handleMenuPress,
			playlist,
			downloadStatus,
			isStale,
			isOffline,
			playableOfflineKeys,
			isSearching,
			onDeleteTrack,
			resolvedPartsByBvid,
			onToggleMultiPageExpand,
			onPlayMultiPageGroup,
			currentTrackKey,
			onDragStart,
			onDragUpdate,
			onDragEnd,
			insertAfterIndex,
			theme.colors,
			isReadOnly,
		],
	)

	usePreventRemove(
		menuState.visible,
		() => {
			setMenuState({ visible: false, track: null, downloadState: undefined })
			sheetRef.current?.dismiss().catch(() => {
				// ignore error
			})
		},
		{ disableIosSwipeBack: true },
	)

	return (
		<>
			<LegendList
				ref={listRef}
				data={displayRows}
				renderItem={renderItem}
				getItemType={getItemType}
				extraData={extraData}
				recycleItems
				ItemSeparatorComponent={ListDivider}
				ListHeaderComponent={ListHeaderComponent}
				keyExtractor={keyExtractor}
				onViewableItemsChanged={
					onViewableTrackKeysChange ? handleViewableItemsChanged : undefined
				}
				contentContainerStyle={{
					pointerEvents: menuState.visible ? 'none' : 'auto',
					paddingBottom: haveTrack ? 70 + insets.bottom : insets.bottom,
				}}
				showsVerticalScrollIndicator={false}
				ListFooterComponent={
					(isFetchingNextPage ? (
						<View style={styles.footerLoadingContainer}>
							<ActivityIndicator size='small' />
						</View>
					) : hasNextPage ? (
						<Text
							variant='titleMedium'
							style={styles.footerReachedEnd}
						>
							•
						</Text>
					) : null) ?? flashListProps.ListFooterComponent
				}
				onEndReached={onEndReached}
				onEndReachedThreshold={0.8}
				{...flashListProps}
			/>
			{menuSheetMounted && (
				<TrueSheet
					ref={setMenuSheetRef}
					detents={['auto']}
					cornerRadius={24}
					backgroundColor={theme.colors.elevation.level1}
					style={{ flex: 1 }}
					onDidDismiss={() => {
						setMenuState((prev) => ({ ...prev, visible: false }))
						runPendingAction()
					}}
					scrollableRef={menuScrollViewRef}
				>
					<ScrollView
						ref={menuScrollViewRef}
						style={{ marginTop: 32, flex: 1 }}
					>
						{menuState.track && (
							<>
								<View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
									<View
										style={{
											flexDirection: 'row',
											gap: 8,
											alignItems: 'center',
										}}
									>
										<CoverWithPlaceHolder
											id={menuState.track.id}
											cover={
												menuState.downloadState === DownloadState.COMPLETED
													? resolveTrackCover(
															menuState.track.uniqueKey,
															menuState.track.coverUrl,
														)
													: menuState.track.coverUrl
											}
											title={menuState.track.title}
											size={LIST_ITEM_COVER_SIZE}
										/>
										<View style={{ flex: 1, flexDirection: 'column' }}>
											<Text variant='titleMedium'>{menuState.track.title}</Text>
											<Text
												variant='bodySmall'
												style={{ opacity: 0.6 }}
												numberOfLines={1}
											>
												{menuState.track.artist?.name ?? '未知艺术家'}
											</Text>
										</View>
									</View>
									<Divider style={{ marginTop: 12 }} />
									{highFreqItems.length > 0 && (
										<View
											style={{
												flexDirection: 'row',
												paddingBottom: 12,
												paddingTop: 16,
												width: '100%',
											}}
										>
											{highFreqItems.map((item, index) => (
												<HighFreqButton
													// oxlint-disable-next-line react/no-array-index-key
													key={index}
													item={item}
													onDismiss={dismissMenu}
												/>
											))}
										</View>
									)}
								</View>

								{normalItems.map((menuItem, index) => (
									<List.Item
										// oxlint-disable-next-line react/no-array-index-key
										key={index}
										title={menuItem.title}
										titleStyle={
											menuItem.danger ? { color: theme.colors.error } : {}
										}
										left={(props) =>
											menuItem.leadingIcon ? (
												<View
													style={[
														props.style,
														{
															width: 40,
															height: 40,
															alignItems: 'center',
															justifyContent: 'center',
														},
													]}
													pointerEvents='none'
												>
													<Host matchContents>
														<ExpoIcon
															name={menuItem.leadingIcon}
															size={24}
															color={
																menuItem.danger
																	? theme.colors.error
																	: theme.colors.onSurface
															}
														/>
													</Host>
												</View>
											) : null
										}
										onPress={() => {
											dismissMenu(menuItem.onPress)
										}}
									/>
								))}
							</>
						)}
					</ScrollView>
				</TrueSheet>
			)}
		</>
	)
}

const styles = StyleSheet.create({
	footerLoadingContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		padding: 16,
	},
	footerReachedEnd: {
		textAlign: 'center',
		paddingTop: 10,
	},
	swipeDeleteAction: {
		width: 72,
		alignItems: 'center',
		justifyContent: 'center',
	},
})
