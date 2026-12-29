import type {
	LegendListProps,
	LegendListRef,
} from '@legendapp/list/react-native'
import { LegendList } from '@legendapp/list/react-native'
import type { RefObject } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Divider, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { alert } from '@/components/modals/AlertModal'
import { useRemotePlaylist } from '@/features/playlist/remote/hooks/useRemotePlaylist'
import {
	buildSubPartTracks,
	playMultiPageFromFirstPart,
} from '@/features/playlist/shared/multiPageHelpers'
import { MultiPageSelectionBar } from '@/features/playlist/shared/MultiPageSelectionBar'
import {
	MultiPageLoadingRow,
	MultiPageSubRow,
} from '@/features/playlist/shared/MultiPageSubRow'
import { SwipeableTrackRow } from '@/features/playlist/shared/SwipeableTrackRow'
import useCurrentTrackId from '@/hooks/player/useCurrentTrackId'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import useAppStore from '@/hooks/stores/useAppStore'
import {
	type BatchSelectPaintMode,
	useDragBatchSelect,
} from '@/hooks/ui/useDragBatchSelect'
import { useIsActuallyOffline } from '@/hooks/utils/useIsActuallyOffline'
import {
	getCachedOrFetchMultiPageList,
	probeMultiPageCounts,
	useMultiPageCountMap,
} from '@/lib/cache/multiPageCache'
import type { BilibiliTrack } from '@/types/core/media'
import type {
	ListRenderItemInfoWithExtraData,
	SelectionState,
} from '@/types/legendlist'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

import { TrackListItem, type TrackMenuItem } from './PlaylistItem'

const ListDivider = () => <Divider />
const REMOTE_BATCH_ROW_HEIGHT = 68 + StyleSheet.hairlineWidth
const PART_BATCH_ROW_HEIGHT = 52

interface PartSelectionState {
	bvid: string
	parts: BilibiliTrack[]
	selectedKeys: Set<string>
}

interface TrackListProps extends Omit<
	LegendListProps<BilibiliTrack>,
	'data' | 'renderItem' | 'extraData'
> {
	/**
	 * 要显示的曲目数据数组
	 */
	tracks: BilibiliTrack[]
	/**
	 * 点击曲目时的回调函数
	 */
	playTrack: (track: BilibiliTrack) => void
	/**
	 * 生成曲目菜单项的函数
	 */
	trackMenuItems: (track: BilibiliTrack) => TrackMenuItem[]
	/**
	 * 多选状态管理
	 */
	selection: SelectionState
	/**
	 * 是否显示封面图片，默认为 true
	 */
	showItemCover?: boolean
	/**
	 * 是否正在获取下一页数据
	 */
	isFetchingNextPage?: boolean
	/**
	 * 是否还有下一页数据
	 */
	hasNextPage?: boolean
	/**
	 * 自定义渲染列表项的函数（可选）
	 */
	renderCustomItem?: (
		info: ListRenderItemInfoWithExtraData<BilibiliTrack, ExtraData>,
	) => React.ReactElement | null
	/**
	 * 列表引用（可选）
	 */
	listRef?: RefObject<LegendListRef | null>
	/**
	 * 是否禁用列表内分 P 标记与双击展开（例如已在分 P 详情页时）。
	 */
	disableMultiPageExpand?: boolean
	/**
	 * 左滑删除回调（仅本人收藏夹 / 稍后再看等支持删除的云端列表传入）。
	 */
	onDeleteTrack?: (track: BilibiliTrack) => void
	/**
	 * 是否在开启「点击歌单曲目加入整个歌单」设置时将整个列表加入播放队列。
	 */
	enablePlayEntirePlaylist?: boolean
}

export interface ExtraData {
	playTrack: (track: BilibiliTrack) => void
	trackMenuItems: (track: BilibiliTrack) => TrackMenuItem[]
	selection: SelectionState
	showItemCover?: boolean
	currentTrackIdRef: RefObject<string | undefined>
	currentTrackId?: string
	isMultiPageMap?: Map<string, number>
	expandedBvids?: Set<string>
	onToggleExpand?: (track: BilibiliTrack) => void
	onPlayMultiPageFirst?: (track: BilibiliTrack) => void
	onPlayPart?: (
		parentTrack: BilibiliTrack,
		part: BilibiliTrack,
		allParts: BilibiliTrack[],
	) => void
	onBatchSelectStart: (
		rowIndex: number,
		absoluteY: number,
		options?: { mode?: BatchSelectPaintMode },
	) => void
	onBatchSelectUpdate: (absoluteY: number) => void
	onBatchSelectEnd: () => void
}

type RemoteDisplayRow =
	| {
			kind: 'track'
			key: string
			item: BilibiliTrack
			displayIndex: number
			isMultiPage: boolean
			pageCount?: number
			isExpanded: boolean
	  }
	| {
			kind: 'multipage-part'
			key: string
			parentTrack: BilibiliTrack
			part: BilibiliTrack
			allParts: BilibiliTrack[]
			partNumber: number
			isLastPart: boolean
	  }
	| {
			kind: 'multipage-loading'
			key: string
			parentBvid: string
	  }

const renderItemDefault = ({
	item,
	index,
	extraData,
}: ListRenderItemInfoWithExtraData<BilibiliTrack, ExtraData>) => {
	if (!extraData) throw new Error('Extradata 不存在')
	const {
		playTrack,
		trackMenuItems,
		selection,
		showItemCover,
		currentTrackIdRef,
		isMultiPageMap,
		expandedBvids,
		onToggleExpand,
		onPlayMultiPageFirst,
		onBatchSelectStart,
		onBatchSelectUpdate,
		onBatchSelectEnd,
	} = extraData
	const bvid = item.bilibiliMetadata.bvid
	const mpCount = isMultiPageMap?.get(bvid)
	const isMultiPage = (mpCount ?? 0) > 1
	const isExpanded = isMultiPage && Boolean(expandedBvids?.has(bvid))
	const highlightedOverride =
		isMultiPage &&
		Boolean(currentTrackIdRef.current?.startsWith(`bilibili::${bvid}::`))

	return (
		<TrackListItem
			index={index}
			onTrackPress={() => {
				if (isMultiPage && onPlayMultiPageFirst) {
					onPlayMultiPageFirst(item)
					return
				}
				if (item.uniqueKey === currentTrackIdRef.current) return
				playTrack(item)
			}}
			menuItems={trackMenuItems(item)}
			disabled={!item.bilibiliMetadata.videoIsValid}
			showCoverImage={showItemCover ?? true}
			data={{
				cover: item.coverUrl ?? undefined,
				title: item.title,
				duration: item.duration,
				id: item.id,
				artistName: item.artist?.name,
				uniqueKey: item.uniqueKey,
				titleHtml: item.titleHtml,
			}}
			toggleSelected={() => {
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
				selection.toggle(item.id)
			}}
			isSelected={selection.selected.has(item.id)}
			selectMode={selection.active}
			enterSelectMode={() => {
				void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
				selection.enter(item.id)
			}}
			isMultiPage={isMultiPage}
			multiPageCount={mpCount}
			isMultiPageExpanded={isExpanded}
			onDoubleTapExpand={
				isMultiPage && onToggleExpand ? () => onToggleExpand(item) : undefined
			}
			highlightedOverride={highlightedOverride}
			batchRowIndex={index}
			onBatchSelectStart={onBatchSelectStart}
			onBatchSelectUpdate={onBatchSelectUpdate}
			onBatchSelectEnd={onBatchSelectEnd}
		/>
	)
}

export function TrackList({
	tracks,
	playTrack,
	trackMenuItems,
	selection,
	showItemCover,
	isFetchingNextPage,
	hasNextPage,
	renderCustomItem,
	listRef,
	disableMultiPageExpand = false,
	onDeleteTrack,
	enablePlayEntirePlaylist = false,
	onScroll,
	onContentSizeChange,
	scrollEnabled,
	...flashListProps
}: TrackListProps) {
	const { colors } = useTheme()
	const currentTrackId = useCurrentTrackId()
	const currentTrackIdRef = useRef(currentTrackId)
	const containerRef = useRef<View | null>(null)
	const internalListRef = useRef<LegendListRef | null>(null)
	const activeListRef = listRef ?? internalListRef
	const isOffline = useIsActuallyOffline()
	const multiPageCountMap = useMultiPageCountMap()
	const { playTrackFromPlaylist } = useRemotePlaylist()

	const [expandedBvids, setExpandedBvids] = useState<Set<string>>(
		() => new Set(),
	)
	const [fetchedPartsByBvid, setFetchedPartsByBvid] = useState<
		Record<string, BilibiliTrack[]>
	>({})
	const [loadingBvids, setLoadingBvids] = useState<Set<string>>(() => new Set())

	useEffect(() => {
		currentTrackIdRef.current = currentTrackId
	}, [currentTrackId])
	const insets = useSafeAreaInsets()

	// 对未自带 pageCount 字段的远端列表，在后台节流探测分 P 数并持久化到 MMKV 缓存
	useEffect(() => {
		if (disableMultiPageExpand || isOffline || tracks.length === 0) return
		const toProbe: string[] = []
		for (const t of tracks) {
			if (!t.bilibiliMetadata.videoIsValid) continue
			if (t.bilibiliMetadata.isMultiPage) continue
			if (t.bilibiliMetadata.pageCount !== undefined) continue
			toProbe.push(t.bilibiliMetadata.bvid)
		}
		if (toProbe.length === 0) return
		const controller = new AbortController()
		const timer = setTimeout(() => {
			probeMultiPageCounts(toProbe, controller.signal)
		}, 180)
		return () => {
			clearTimeout(timer)
			controller.abort()
		}
	}, [disableMultiPageExpand, isOffline, tracks])

	const isMultiPageMap = useMemo(() => {
		const map = new Map<string, number>()
		if (disableMultiPageExpand) return map
		for (const t of tracks) {
			const bvid = t.bilibiliMetadata.bvid
			const count = t.bilibiliMetadata.pageCount ?? multiPageCountMap[bvid]
			if (count && count > 1) {
				map.set(bvid, count)
			}
		}
		return map
	}, [disableMultiPageExpand, tracks, multiPageCountMap])

	const onToggleExpand = useCallback(
		(track: BilibiliTrack) => {
			if (disableMultiPageExpand) return
			const bvid = track.bilibiliMetadata.bvid
			const currentlyExpanded = expandedBvids.has(bvid)
			if (currentlyExpanded) {
				setExpandedBvids((prev) => {
					const next = new Set(prev)
					next.delete(bvid)
					return next
				})
				return
			}
			setExpandedBvids((prev) => {
				const next = new Set(prev)
				next.add(bvid)
				return next
			})
			if (!fetchedPartsByBvid[bvid]) {
				setLoadingBvids((prev) => {
					const next = new Set(prev)
					next.add(bvid)
					return next
				})
				void getCachedOrFetchMultiPageList(bvid).then((pages) => {
					setLoadingBvids((prev) => {
						const next = new Set(prev)
						next.delete(bvid)
						return next
					})
					if (!pages || pages.length === 0) {
						toast.info('未能获取分 P 列表')
						setExpandedBvids((prev) => {
							const next = new Set(prev)
							next.delete(bvid)
							return next
						})
						return
					}
					setFetchedPartsByBvid((prev) => ({
						...prev,
						[bvid]: buildSubPartTracks(track, pages),
					}))
				})
			}
		},
		[disableMultiPageExpand, expandedBvids, fetchedPartsByBvid],
	)

	const effectivePlayTrack = useCallback(
		(track: BilibiliTrack) => {
			const playEntirePlaylist =
				enablePlayEntirePlaylist &&
				(useAppStore.getState().settings.playEntirePlaylistOnTrackTap ?? false)
			if (playEntirePlaylist) {
				void playTrackFromPlaylist(track, tracks)
				return
			}
			playTrack(track)
		},
		[enablePlayEntirePlaylist, playTrack, playTrackFromPlaylist, tracks],
	)

	const onPlayMultiPageFirst = useCallback(
		(track: BilibiliTrack) => {
			const playEntirePlaylist =
				enablePlayEntirePlaylist &&
				(useAppStore.getState().settings.playEntirePlaylistOnTrackTap ?? false)
			if (playEntirePlaylist) {
				void playTrackFromPlaylist(track, tracks)
				return
			}
			const bvid = track.bilibiliMetadata.bvid
			void playMultiPageFromFirstPart({
				bvid,
				parentTrack: track,
				existingParts: fetchedPartsByBvid[bvid],
				isRemote: true,
			})
		},
		[
			enablePlayEntirePlaylist,
			fetchedPartsByBvid,
			playTrackFromPlaylist,
			tracks,
		],
	)

	const onPlayPart = useCallback(
		(
			parentTrack: BilibiliTrack,
			part: BilibiliTrack,
			allParts: BilibiliTrack[],
		) => {
			const playEntirePlaylist =
				enablePlayEntirePlaylist &&
				(useAppStore.getState().settings.playEntirePlaylistOnTrackTap ?? false)
			if (playEntirePlaylist) {
				void playTrackFromPlaylist(part, tracks, part.uniqueKey)
				return
			}
			void playMultiPageFromFirstPart({
				bvid: parentTrack.bilibiliMetadata.bvid,
				parentTrack,
				existingParts: allParts,
				startPartKey: part.uniqueKey,
				isRemote: true,
			})
		},
		[enablePlayEntirePlaylist, playTrackFromPlaylist, tracks],
	)

	const displayRows = useMemo<RemoteDisplayRow[]>(() => {
		const rows: RemoteDisplayRow[] = []
		for (let i = 0; i < tracks.length; i++) {
			const item = tracks[i]
			const bvid = item.bilibiliMetadata.bvid
			const mpCount = isMultiPageMap.get(bvid)
			const isMultiPage = (mpCount ?? 0) > 1
			const isExpanded =
				!disableMultiPageExpand &&
				!selection.active &&
				isMultiPage &&
				expandedBvids.has(bvid)

			rows.push({
				kind: 'track',
				key: `track-${item.id}-${i}`,
				item,
				displayIndex: i,
				isMultiPage,
				pageCount: mpCount,
				isExpanded,
			})

			if (isExpanded) {
				const parts = fetchedPartsByBvid[bvid]
				if (loadingBvids.has(bvid) && !parts) {
					rows.push({
						kind: 'multipage-loading',
						key: `mp-loading-${bvid}`,
						parentBvid: bvid,
					})
				} else if (parts && parts.length > 0) {
					parts.forEach((part, partIdx) => {
						rows.push({
							kind: 'multipage-part',
							key: `mp-part-${bvid}-${part.uniqueKey}`,
							parentTrack: item,
							part,
							allParts: parts,
							partNumber: partIdx + 1,
							isLastPart: partIdx === parts.length - 1,
						})
					})
				}
			}
		}
		return rows
	}, [
		tracks,
		isMultiPageMap,
		disableMultiPageExpand,
		selection.active,
		expandedBvids,
		fetchedPartsByBvid,
		loadingBvids,
	])

	const [partSelection, setPartSelection] = useState<PartSelectionState | null>(
		null,
	)
	usePreventRemove(Boolean(partSelection), () => setPartSelection(null))

	useEffect(() => {
		if (!partSelection) return
		if (selection.active || !expandedBvids.has(partSelection.bvid)) {
			setPartSelection(null)
		}
	}, [partSelection, selection.active, expandedBvids])

	const enterPartSelection = useCallback(
		(bvid: string, parts: BilibiliTrack[], initialKey: string) => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
			setPartSelection({
				bvid,
				parts,
				selectedKeys: new Set([initialKey]),
			})
		},
		[],
	)

	const togglePartSelected = useCallback((uniqueKey: string) => {
		setPartSelection((prev) => {
			if (!prev) return null
			const next = new Set(prev.selectedKeys)
			if (next.has(uniqueKey)) {
				next.delete(uniqueKey)
			} else {
				next.add(uniqueKey)
			}
			return { ...prev, selectedKeys: next }
		})
	}, [])

	const toggleSelectAllParts = useCallback(() => {
		setPartSelection((prev) => {
			if (!prev) return null
			const allSelected =
				prev.parts.length > 0 &&
				prev.parts.every((part) => prev.selectedKeys.has(part.uniqueKey))
			return {
				...prev,
				selectedKeys: allSelected
					? new Set()
					: new Set(prev.parts.map((part) => part.uniqueKey)),
			}
		})
	}, [])

	const invertSelectParts = useCallback(() => {
		setPartSelection((prev) => {
			if (!prev) return null
			return {
				...prev,
				selectedKeys: new Set(
					prev.parts
						.filter((part) => !prev.selectedKeys.has(part.uniqueKey))
						.map((part) => part.uniqueKey),
				),
			}
		})
	}, [])

	const setPartSelectedKeys = useCallback((next: Set<string>) => {
		setPartSelection((prev) => (prev ? { ...prev, selectedKeys: next } : null))
	}, [])

	const batchItemIds = useMemo(
		() => displayRows.map((row) => (row.kind === 'track' ? row.item.id : null)),
		[displayRows],
	)

	const partBatchItemIds = useMemo(
		() =>
			displayRows.map((row) =>
				partSelection &&
				row.kind === 'multipage-part' &&
				row.parentTrack.bilibiliMetadata.bvid === partSelection.bvid
					? row.part.uniqueKey
					: null,
			),
		[displayRows, partSelection],
	)

	const scrollToOffset = useCallback(
		(offset: number) => {
			void activeListRef.current?.scrollToOffset({ offset, animated: false })
		},
		[activeListRef],
	)

	const {
		isBatchSelecting,
		startBatchSelect,
		updateBatchSelect,
		endBatchSelect,
		handleBatchScroll,
		handleBatchLayout,
		handleBatchContentSizeChange,
	} = useDragBatchSelect({
		enabled: selection.active && Boolean(selection.setSelected),
		rowHeight: REMOTE_BATCH_ROW_HEIGHT,
		itemIds: batchItemIds,
		selected: selection.selected,
		onSetSelected: selection.setSelected,
		scrollToOffset,
		containerRef,
	})

	const emptyPartSelected = useMemo(() => new Set<string>(), [])
	const {
		isBatchSelecting: isPartBatchSelecting,
		startBatchSelect: startPartBatchSelect,
		updateBatchSelect: updatePartBatchSelect,
		endBatchSelect: endPartBatchSelect,
		handleBatchScroll: handlePartBatchScroll,
		handleBatchLayout: handlePartBatchLayout,
		handleBatchContentSizeChange: handlePartBatchContentSizeChange,
	} = useDragBatchSelect<string>({
		enabled: Boolean(partSelection),
		rowHeight: PART_BATCH_ROW_HEIGHT,
		itemIds: partBatchItemIds,
		selected: partSelection?.selectedKeys ?? emptyPartSelected,
		onSetSelected: setPartSelectedKeys,
		scrollToOffset,
		containerRef,
	})

	const keyExtractor = useCallback((row: RemoteDisplayRow) => row.key, [])
	const getItemType = useCallback((row: RemoteDisplayRow) => row.kind, [])

	const extraData = useMemo<ExtraData>(
		() => ({
			selection,
			playTrack: effectivePlayTrack,
			showItemCover,
			currentTrackIdRef,
			currentTrackId,
			trackMenuItems,
			isMultiPageMap,
			expandedBvids,
			onToggleExpand,
			onPlayMultiPageFirst,
			onPlayPart,
			onBatchSelectStart: startBatchSelect,
			onBatchSelectUpdate: updateBatchSelect,
			onBatchSelectEnd: endBatchSelect,
		}),
		[
			selection,
			effectivePlayTrack,
			showItemCover,
			currentTrackId,
			trackMenuItems,
			isMultiPageMap,
			expandedBvids,
			onToggleExpand,
			onPlayMultiPageFirst,
			onPlayPart,
			startBatchSelect,
			updateBatchSelect,
			endBatchSelect,
		],
	)

	const renderTrackItem = renderCustomItem ?? renderItemDefault

	const renderDisplayRow = useCallback(
		({
			item: row,
			index: rowIndex,
		}: {
			item: RemoteDisplayRow
			index: number
		}) => {
			const isPartSelectActive = partSelection !== null
			if (row.kind === 'multipage-loading') {
				return (
					<View
						pointerEvents={isPartSelectActive ? 'none' : 'auto'}
						style={isPartSelectActive ? styles.dimmedRow : undefined}
					>
						<MultiPageLoadingRow />
					</View>
				)
			}
			if (row.kind === 'multipage-part') {
				const parentBvid = row.parentTrack.bilibiliMetadata.bvid
				const canSelectPart = !selection.active && !isPartSelectActive
				const isInPartScope =
					isPartSelectActive && partSelection.bvid === parentBvid
				const isDimmedPart = isPartSelectActive && !isInPartScope
				const isPartSelected =
					isInPartScope && partSelection.selectedKeys.has(row.part.uniqueKey)
				return (
					<SwipeableTrackRow
						resetKey={row.key}
						enabled={canSelectPart}
						canSelect={canSelectPart}
						canDelete={false}
						onSwipeSelect={() => {
							enterPartSelection(parentBvid, row.allParts, row.part.uniqueKey)
						}}
					>
						<MultiPageSubRow
							partNumber={row.partNumber}
							track={row.part}
							isLastPart={row.isLastPart}
							selectMode={isInPartScope}
							isSelected={isPartSelected}
							dimmed={isDimmedPart}
							onToggleSelect={() => togglePartSelected(row.part.uniqueKey)}
							onLongPressEnterSelect={
								canSelectPart
									? () =>
											enterPartSelection(
												parentBvid,
												row.allParts,
												row.part.uniqueKey,
											)
									: undefined
							}
							batchRowIndex={isInPartScope ? rowIndex : undefined}
							onBatchSelectStart={
								isInPartScope ? startPartBatchSelect : undefined
							}
							onBatchSelectUpdate={
								isInPartScope ? updatePartBatchSelect : undefined
							}
							onBatchSelectEnd={isInPartScope ? endPartBatchSelect : undefined}
							onPress={() =>
								onPlayPart(row.parentTrack, row.part, row.allParts)
							}
							menuItems={trackMenuItems(row.part)}
						/>
					</SwipeableTrackRow>
				)
			}
			const itemNode = renderTrackItem({
				item: row.item,
				index: row.displayIndex,
				data: tracks,
				type: 'track',
				extraData,
				target: 'Cell',
			} as unknown as ListRenderItemInfoWithExtraData<BilibiliTrack, ExtraData>)
			if (!itemNode) return null

			const canSwipeSelect = !selection.active && !isPartSelectActive
			const canSwipeDelete =
				!selection.active &&
				!isPartSelectActive &&
				typeof onDeleteTrack === 'function'

			return (
				<SwipeableTrackRow
					resetKey={row.key}
					enabled={canSwipeSelect || canSwipeDelete}
					canSelect={canSwipeSelect}
					canDelete={canSwipeDelete}
					onSwipeSelect={() => {
						selection.enter(row.item.id)
					}}
					onSwipeDelete={() => {
						alert(
							'移除歌曲',
							`确定从列表中移除「${row.item.title}」吗？`,
							[
								{ text: '取消' },
								{
									text: '确定',
									onPress: () => onDeleteTrack?.(row.item),
								},
							],
							{ cancelable: true },
						)
					}}
				>
					<View
						pointerEvents={isPartSelectActive ? 'none' : 'auto'}
						style={isPartSelectActive ? styles.dimmedRow : undefined}
					>
						{itemNode}
					</View>
				</SwipeableTrackRow>
			)
		},
		[
			endPartBatchSelect,
			enterPartSelection,
			extraData,
			onDeleteTrack,
			onPlayPart,
			partSelection,
			renderTrackItem,
			selection,
			startPartBatchSelect,
			togglePartSelected,
			trackMenuItems,
			tracks,
			updatePartBatchSelect,
		],
	)

	const listExtraData = useMemo(
		() => ({ ...extraData, partSelection }),
		[extraData, partSelection],
	)

	return (
		<View
			ref={containerRef}
			style={styles.listContainer}
			onLayout={(event) => {
				const h = event.nativeEvent.layout.height
				handleBatchLayout(h)
				handlePartBatchLayout(h)
			}}
		>
			{partSelection && (
				<MultiPageSelectionBar
					parts={partSelection.parts}
					selectedKeys={partSelection.selectedKeys}
					scope='RemoteTrackList.MultiPage'
					onToggleSelectAll={toggleSelectAllParts}
					onInvertSelect={invertSelectParts}
					onClose={() => setPartSelection(null)}
				/>
			)}
			<LegendList
				ref={activeListRef}
				data={displayRows}
				extraData={listExtraData}
				renderItem={renderDisplayRow}
				getItemType={getItemType}
				recycleItems
				ItemSeparatorComponent={ListDivider}
				keyExtractor={keyExtractor}
				showsVerticalScrollIndicator={false}
				contentContainerStyle={{
					paddingBottom: currentTrackId ? 70 + insets.bottom : insets.bottom,
				}}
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
				ListEmptyComponent={
					flashListProps.ListEmptyComponent ?? (
						<Text
							style={[styles.emptyList, { color: colors.onSurfaceVariant }]}
						>
							什么都没找到哦~
						</Text>
					)
				}
				scrollEnabled={
					!isBatchSelecting && !isPartBatchSelecting && (scrollEnabled ?? true)
				}
				onScroll={(event) => {
					const offsetY = event.nativeEvent.contentOffset.y
					handleBatchScroll(offsetY)
					handlePartBatchScroll(offsetY)
					onScroll?.(event)
				}}
				onContentSizeChange={(width, height) => {
					handleBatchContentSizeChange(height)
					handlePartBatchContentSizeChange(height)
					onContentSizeChange?.(width, height)
				}}
				{...(flashListProps as unknown as Partial<
					LegendListProps<RemoteDisplayRow>
				>)}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	listContainer: {
		flex: 1,
	},
	dimmedRow: {
		opacity: 0.45,
	},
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
	emptyList: {
		paddingVertical: 32,
		textAlign: 'center',
	},
})
