import { Orpheus, type DownloadTask } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import { LegendList, type LegendListRef } from '@legendapp/list/react-native'
import type { TrueSheet as TrueSheetType } from '@lodev09/react-native-true-sheet'
import Color from 'color'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	StyleSheet,
	ToastAndroid,
	View,
	Platform,
	Alert,
	PermissionsAndroid,
} from 'react-native'
import {
	GestureDetector,
	Touchable,
	usePanGesture,
} from 'react-native-gesture-handler'
import {
	Appbar,
	Divider,
	Icon as PaperIcon,
	Surface,
	Text,
	useTheme,
} from 'react-native-paper'
import { Searchbar as SearchBar } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import {
	ReorderableFloatingCard,
	ReorderableListProvider,
	ReorderableRow,
	useBiliMusicReorder,
} from '@/components/common/ReorderableListAnimation'
import UniversalCheckbox from '@/components/common/UniversalCheckbox'
import { alert } from '@/components/modals/AlertModal'
import ExportDownloadsProgressModal from '@/components/modals/settings/ExportDownloadsProgressModal'
import { useTrackSelection } from '@/features/playlist/local/hooks/useTrackSelection'
import { useRemoveDownloadsMutation } from '@/hooks/mutations/orpheus'
import {
	useCompletedDownloads,
	orpheusQueryKeys,
} from '@/hooks/queries/orpheus'
import useAppStore from '@/hooks/stores/useAppStore'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { queryClient } from '@/lib/config/queryClient'
import { enqueueTracks } from '@/lib/player/playbackSession'
import {
	LIST_ITEM_COVER_SIZE,
	LIST_ITEM_BORDER_RADIUS,
} from '@/theme/dimensions'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import { formatDurationToHHMMSS } from '@/utils/time'
import toast from '@/utils/toast'

const EXPORT_ICON = Icon.select({
	ios: 'square.and.arrow.up',
	android: import('@expo/material-symbols/ios_share.xml'),
})

const DELETE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete.xml'),
})

const PLAY_NEXT_ICON = Icon.select({
	ios: 'arrow.right.to.line.circle',
	android: import('@expo/material-symbols/skip_next.xml'),
})

const PUBLIC_MUSIC_EXPORT_URI = 'orpheus://public-music'
const DOWNLOADED_ROW_HEIGHT = 70

interface DownloadedItemExtraData {
	selectMode: boolean
	canDragReorder: boolean
	selected: Set<string>
	toggleSelected: (id: string) => void
	enterSelectMode: (id: string) => void
	onItemPress: (item: DownloadTask) => void
	onSingleExport: (id: string) => void
	onDelete: (id: string) => void
	onPlayNext: (item: DownloadTask) => void
	onDragStart: (index: number, absoluteY: number) => void
	onDragUpdate: (absoluteY: number) => void
	onDragEnd: () => void
}

function renderDownloadedItem({
	item,
	index,
	extraData,
}: {
	item: DownloadTask
	index: number
	extraData?: DownloadedItemExtraData
}) {
	return (
		<DownloadedItem
			item={item}
			index={index}
			selectMode={extraData?.selectMode ?? false}
			canDragReorder={extraData?.canDragReorder ?? false}
			isSelected={extraData?.selected.has(item.id) ?? false}
			toggleSelected={extraData?.toggleSelected ?? (() => {})}
			enterSelectMode={extraData?.enterSelectMode ?? (() => {})}
			onItemPress={extraData?.onItemPress ?? (() => {})}
			onSingleExport={extraData?.onSingleExport ?? (() => {})}
			onDelete={extraData?.onDelete ?? (() => {})}
			onPlayNext={extraData?.onPlayNext ?? (() => {})}
			onDragStart={extraData?.onDragStart}
			onDragUpdate={extraData?.onDragUpdate}
			onDragEnd={extraData?.onDragEnd}
		/>
	)
}

function DownloadedItem({
	item,
	index,
	selectMode,
	canDragReorder,
	isSelected,
	toggleSelected,
	enterSelectMode,
	onItemPress,
	onSingleExport,
	onDelete,
	onPlayNext,
	onDragStart,
	onDragUpdate,
	onDragEnd,
}: {
	item: DownloadTask
	index: number
	selectMode: boolean
	canDragReorder: boolean
	isSelected: boolean
	toggleSelected: (id: string) => void
	enterSelectMode: (id: string) => void
	onItemPress: (item: DownloadTask) => void
	onSingleExport: (id: string) => void
	onDelete: (id: string) => void
	onPlayNext: (item: DownloadTask) => void
	onDragStart?: (index: number, absoluteY: number) => void
	onDragUpdate?: (absoluteY: number) => void
	onDragEnd?: () => void
}) {
	const theme = useTheme()
	const track = item.track
	const didDragRef = useRef(false)

	const dragPan = usePanGesture({
		enabled: canDragReorder,
		activateAfterLongPress: 150,
		runOnJS: true,
		onActivate: (e) => {
			if (!canDragReorder) return
			didDragRef.current = true
			onDragStart?.(index, e.absoluteY)
		},
		onUpdate: (e) => {
			if (!didDragRef.current) return
			onDragUpdate?.(e.absoluteY)
		},
		onFinalize: () => {
			if (!didDragRef.current) return
			didDragRef.current = false
			onDragEnd?.()
		},
	})

	const menuActions = useMenuActions([
		{
			title: '导出',
			image: EXPORT_ICON,
			onPress: () => onSingleExport(item.id),
		},
		{
			title: '删除',
			image: DELETE_ICON,
			onPress: () => onDelete(item.id),
		},
		{
			title: '下一首播放',
			image: PLAY_NEXT_ICON,
			onPress: () => onPlayNext(item),
			attributes: { disabled: !item.track },
		},
	])

	return (
		<ReorderableRow
			index={index}
			style={styles.rowWrapper}
		>
			<View
				style={[
					styles.rectButton,
					{
						backgroundColor: isSelected
							? theme.dark
								? 'rgba(255, 255, 255, 0.12)'
								: 'rgba(0, 0, 0, 0.12)'
							: 'transparent',
					},
				]}
			>
				<Surface
					style={styles.surface}
					elevation={0}
				>
					<View style={styles.itemContainer}>
						<Touchable
							androidRipple={{}}
							style={styles.itemMainTouchable}
							onPress={() => {
								if (selectMode) {
									toggleSelected(item.id)
									return
								}
								onItemPress(item)
							}}
							onLongPress={() => {
								if (!selectMode) {
									enterSelectMode(item.id)
								}
							}}
						>
							<View style={styles.indexContainer}>
								{selectMode && (
									<View style={styles.checkboxContainer}>
										<UniversalCheckbox
											status={isSelected ? 'checked' : 'unchecked'}
										/>
									</View>
								)}
								<View style={{ opacity: selectMode ? 0 : 1 }}>
									<Text
										variant='bodyMedium'
										style={{ color: theme.colors.onSurfaceVariant }}
									>
										{index + 1}
									</Text>
								</View>
							</View>

							<CoverWithPlaceHolder
								id={item.id}
								cover={track?.artwork}
								title={track?.title ?? '未知曲目'}
								size={LIST_ITEM_COVER_SIZE}
							/>

							<View style={styles.titleContainer}>
								<Text
									variant='bodySmall'
									numberOfLines={1}
								>
									{track?.title ?? '未知曲目'}
								</Text>
								<View style={styles.detailsContainer}>
									{track?.artist && (
										<>
											<Text
												variant='bodySmall'
												numberOfLines={1}
											>
												{track.artist}
											</Text>
											<Text
												style={styles.dotSeparator}
												variant='bodySmall'
											>
												•
											</Text>
										</>
									)}
									<Text variant='bodySmall'>
										{track?.duration
											? formatDurationToHHMMSS(track.duration)
											: ''}
									</Text>
								</View>
							</View>
						</Touchable>

						{!selectMode ? (
							<MenuView {...menuActions}>
								<IconButton
									icon='dots-vertical'
									size={20}
									iconColor={theme.colors.onSurfaceVariant}
								/>
							</MenuView>
						) : canDragReorder ? (
							<GestureDetector gesture={dragPan}>
								<View style={styles.dragHandle}>
									<PaperIcon
										source='drag-vertical'
										size={20}
										color={theme.colors.onSurfaceVariant}
									/>
								</View>
							</GestureDetector>
						) : null}
					</View>
				</Surface>
			</View>
			<Divider />
		</ReorderableRow>
	)
}

export default function DownloadedPage() {
	const { colors } = useTheme()
	const router = useRouter()
	const insets = useSafeAreaInsets()

	const listRef = useRef<LegendListRef>(null)
	const exportSheetRef = useRef<TrueSheetType>(null)
	const [exportConfig, setExportConfig] = useState<{
		ids: string[]
		destinationUri: string
	} | null>(null)

	const { data: completedDownloads, isPending } = useCompletedDownloads()
	const completedTasks = useMemo(
		() => completedDownloads ?? [],
		[completedDownloads],
	)
	const downloadedOrder = useAppStore((state) => state.settings.downloadedOrder)
	const setSettings = useAppStore((state) => state.setSettings)

	const orderedTasks = useMemo(() => {
		if (!downloadedOrder || downloadedOrder.length === 0) {
			return completedTasks
		}
		const orderMap = new Map(
			downloadedOrder.map((taskId, idx) => [taskId, idx]),
		)
		const unknown: DownloadTask[] = []
		const known: DownloadTask[] = []
		for (const task of completedTasks) {
			if (orderMap.has(task.id)) {
				known.push(task)
			} else {
				unknown.push(task)
			}
		}
		known.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0))
		return [...unknown, ...known]
	}, [completedTasks, downloadedOrder])

	const orderedTasksRef = useRef(orderedTasks)
	useEffect(() => {
		orderedTasksRef.current = orderedTasks
	}, [orderedTasks])

	const [searchQuery, setSearchQuery] = useState('')
	const [isSearching, setIsSearching] = useState(false)

	const filteredTasks = (() => {
		if (!searchQuery.trim()) return orderedTasks
		const query = searchQuery.toLowerCase()
		return orderedTasks.filter((t) => {
			const track = t.track
			return (
				track?.title?.toLowerCase().includes(query) ||
				track?.artist?.toLowerCase().includes(query)
			)
		})
	})()

	const {
		selected,
		selectMode,
		toggle,
		enterSelectMode,
		exitSelectMode,
		setSelected,
	} = useTrackSelection<string>()

	const canDragReorder =
		selectMode && !searchQuery.trim() && filteredTasks.length >= 2

	const handleCommitReorder = useCallback(
		(from: number, to: number) => {
			const current = orderedTasksRef.current
			if (
				from < 0 ||
				from >= current.length ||
				to < 0 ||
				to >= current.length ||
				from === to
			) {
				return
			}
			const next = [...current]
			const [moved] = next.splice(from, 1)
			if (moved) {
				next.splice(to, 0, moved)
				setSettings({ downloadedOrder: next.map((t) => t.id) })
			}
		},
		[setSettings],
	)

	const scrollToOffset = useCallback((offset: number) => {
		void listRef.current?.scrollToOffset({ offset, animated: false })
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
		rowHeight: DOWNLOADED_ROW_HEIGHT,
		itemCount: filteredTasks.length,
		scrollToOffset,
		onCommitReorder: handleCommitReorder,
	})

	useEffect(() => {
		if (!canDragReorder) {
			cancelDrag()
		}
	}, [canDragReorder, cancelDrag])

	const removeDownloadsMutation = useRemoveDownloadsMutation()

	const handlePlayItem = useCallback((item: DownloadTask) => {
		if (!item.track) {
			toast.error('当前下载项缺少歌曲信息，无法播放')
			return
		}

		void enqueueTracks({
			tracks: [item.track],
			startFromKey: item.track.id,
		}).catch((error: unknown) =>
			toastAndLogError('播放失败', error, 'Downloaded.Page'),
		)
	}, [])

	const resolveExportDestination = useCallback(async () => {
		const hasDirectoryPicker = await Orpheus.isDirectoryPickerAvailable()
		if (!hasDirectoryPicker) {
			// For API < 29, we need WRITE_EXTERNAL_STORAGE permission for public music export
			if (Platform.OS === 'android' && Platform.Version < 29) {
				const permissionResult = await PermissionsAndroid.request(
					PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
					{
						title: '存储权限',
						message: '导出歌曲到公共音乐目录需要存储权限',
						buttonPositive: '确定',
						buttonNegative: '取消',
					},
				)
				if (permissionResult !== PermissionsAndroid.RESULTS.GRANTED) {
					toast.error('需要存储权限才能导出到公共音乐目录')
					return null
				}
			}
			toast.info('系统不支持目录选择，回退到 Music/BBPlayer')
			return PUBLIC_MUSIC_EXPORT_URI
		}

		ToastAndroid.showWithGravity(
			'请选择需要导出到的目录',
			ToastAndroid.SHORT,
			ToastAndroid.BOTTOM,
		)
		return await Orpheus.selectDirectory()
	}, [])

	const handleSingleExport = useCallback(
		async (id: string) => {
			if (Platform.OS !== 'android') {
				Alert.alert('提示', '音频导出功能目前仅支持 Android 系统')
				return
			}

			const directoryUri = await resolveExportDestination()
			if (directoryUri) {
				setExportConfig({ ids: [id], destinationUri: directoryUri })
				void exportSheetRef.current?.present()
			}
		},
		[resolveExportDestination],
	)

	const handleDelete = useCallback(
		(id: string) => {
			const task = completedTasks.find((t) => t.id === id)
			const title = task?.track?.title ?? id
			alert(
				'删除下载',
				`确定要删除「${title}」的下载记录及缓存文件吗？`,
				[
					{ text: '取消' },
					{
						text: '删除',
						onPress: async () => {
							try {
								await Orpheus.removeDownload(id)
								await queryClient.invalidateQueries({
									queryKey: orpheusQueryKeys.completedDownloads(),
								})
							} catch (e) {
								toastAndLogError('删除下载失败', e, 'Downloaded.Page')
							}
						},
					},
				],
				{ cancelable: true },
			)
		},
		[completedTasks],
	)

	const handlePlayNext = useCallback(async (task: DownloadTask) => {
		if (!task.track) return
		try {
			await enqueueTracks({ tracks: [task.track], playNext: true })
			toast.success('添加到下一首播放成功')
		} catch (error) {
			toastAndLogError('添加到下一首播放失败', error, 'Download')
		}
	}, [])

	const handleExport = async () => {
		const idsToExport =
			selected.size > 0 ? Array.from(selected) : completedTasks.map((t) => t.id)

		if (idsToExport.length === 0) {
			if (Platform.OS === 'android') {
				ToastAndroid.showWithGravity(
					'没有可导出的歌曲',
					ToastAndroid.SHORT,
					ToastAndroid.BOTTOM,
				)
			} else {
				Alert.alert('提示', '没有可导出的歌曲')
			}
			return
		}

		if (Platform.OS !== 'android') {
			Alert.alert('提示', '音频导出功能目前仅支持 Android 系统')
			return
		}

		const directoryUri = await resolveExportDestination()
		if (directoryUri) {
			setExportConfig({ ids: idsToExport, destinationUri: directoryUri })
			void exportSheetRef.current?.present()
			if (selectMode) {
				exitSelectMode()
			}
		}
	}

	const handleBatchDelete = useCallback(() => {
		const idsToDelete = Array.from(selected)
		if (idsToDelete.length === 0) return
		alert(
			'批量删除',
			`确定要删除选中的 ${idsToDelete.length} 首歌曲的下载记录及缓存文件吗？`,
			[
				{ text: '取消' },
				{
					text: '删除',
					onPress: () => {
						removeDownloadsMutation.mutate(idsToDelete, {
							onSuccess: () => exitSelectMode(),
							onError: (e) =>
								toastAndLogError('批量删除失败', e, 'Downloaded.Page'),
						})
					},
				},
			],
			{ cancelable: true },
		)
	}, [selected, exitSelectMode, removeDownloadsMutation])

	const invertSelection = useCallback(() => {
		const allIds = filteredTasks.map((t) => t.id)
		const inverted = new Set(allIds.filter((id) => !selected.has(id)))
		setSelected(inverted)
		void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
	}, [filteredTasks, selected, setSelected])

	const extraData = useMemo<DownloadedItemExtraData>(
		() => ({
			selectMode,
			canDragReorder,
			selected,
			toggleSelected: (id: string) => {
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
				toggle(id)
			},
			enterSelectMode: (id: string) => {
				void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
				enterSelectMode(id)
			},
			onItemPress: handlePlayItem,
			onSingleExport: handleSingleExport,
			onDelete: handleDelete,
			onPlayNext: handlePlayNext,
			onDragStart: startDrag,
			onDragUpdate: updateDrag,
			onDragEnd: endDrag,
		}),
		[
			selectMode,
			canDragReorder,
			selected,
			toggle,
			enterSelectMode,
			handlePlayItem,
			handleSingleExport,
			handleDelete,
			handlePlayNext,
			startDrag,
			updateDrag,
			endDrag,
		],
	)

	if (isPending) {
		return (
			<View style={[styles.container, { backgroundColor: colors.background }]}>
				<ActivityIndicator
					size='large'
					color={colors.primary}
					style={{ flex: 1 }}
				/>
			</View>
		)
	}

	const draggedTask = activeDrag ? filteredTasks[activeDrag.from] : undefined

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction
					onPress={() => (selectMode ? exitSelectMode() : router.back())}
				/>
				<Appbar.Content
					title={selectMode ? `已选择 ${selected.size} 项` : '下载管理'}
				/>
				{selectMode ? (
					<>
						<Appbar.Action
							icon='select-all'
							onPress={() =>
								setSelected(new Set(filteredTasks.map((t) => t.id)))
							}
						/>
						<Appbar.Action
							icon='select-compare'
							onPress={invertSelection}
						/>
						<Appbar.Action
							icon='trash-can-outline'
							onPress={handleBatchDelete}
							disabled={selected.size === 0}
						/>
						<Appbar.Action
							icon='export-variant'
							onPress={handleExport}
							disabled={selected.size === 0}
						/>
					</>
				) : (
					<>
						<Appbar.Action
							icon='magnify'
							onPress={() => setIsSearching(!isSearching)}
						/>
						<Appbar.Action
							icon='progress-download'
							onPress={() => router.navigate('/download')}
						/>
						<Appbar.Action
							icon='export-variant'
							onPress={handleExport}
							disabled={completedTasks.length === 0}
						/>
					</>
				)}
			</Appbar.Header>

			{isSearching && !selectMode && (
				<SearchBar
					placeholder='搜索已下载歌曲'
					onChangeText={setSearchQuery}
					value={searchQuery}
					style={styles.searchbar}
					onIconPress={() => setIsSearching(false)}
				/>
			)}

			<View
				style={styles.listContainer}
				onLayout={(event) => handleLayout(event.nativeEvent.layout.height)}
			>
				<ReorderableListProvider value={contextValue}>
					<LegendList
						ref={listRef}
						data={filteredTasks}
						renderItem={renderDownloadedItem}
						extraData={extraData}
						keyExtractor={(item) => item.id}
						recycleItems
						scrollEnabled={!isDragging}
						onScroll={(event) => {
							handleScroll(event.nativeEvent.contentOffset.y)
						}}
						onContentSizeChange={(_width, height) => {
							handleContentSizeChange(height)
						}}
						contentContainerStyle={{
							paddingBottom: insets.bottom + 70,
						}}
						ListEmptyComponent={
							<View style={styles.emptyContainer}>
								<Text variant='bodyLarge'>没有已下载的歌曲</Text>
							</View>
						}
					/>
				</ReorderableListProvider>
				{activeDrag && draggedTask && (
					<ReorderableFloatingCard
						ghostY={ghostY}
						liftProgress={liftProgress}
						height={DOWNLOADED_ROW_HEIGHT}
						liftScale={1.03}
						backgroundColor={colors.elevation.level4}
						borderColor={Color(colors.outlineVariant).alpha(0.6).rgb().string()}
					>
						<View style={styles.floatingCardRow}>
							<View style={styles.indexContainer}>
								<UniversalCheckbox
									status={
										selected.has(draggedTask.id) ? 'checked' : 'unchecked'
									}
								/>
							</View>
							<CoverWithPlaceHolder
								id={draggedTask.id}
								cover={draggedTask.track?.artwork}
								title={draggedTask.track?.title ?? '未知曲目'}
								size={LIST_ITEM_COVER_SIZE}
							/>
							<View style={styles.titleContainer}>
								<Text
									variant='bodySmall'
									numberOfLines={1}
								>
									{draggedTask.track?.title ?? '未知曲目'}
								</Text>
								<View style={styles.detailsContainer}>
									{draggedTask.track?.artist && (
										<>
											<Text
												variant='bodySmall'
												numberOfLines={1}
											>
												{draggedTask.track.artist}
											</Text>
											<Text
												style={styles.dotSeparator}
												variant='bodySmall'
											>
												•
											</Text>
										</>
									)}
									<Text variant='bodySmall'>
										{draggedTask.track?.duration
											? formatDurationToHHMMSS(draggedTask.track.duration)
											: ''}
									</Text>
								</View>
							</View>
							<View style={styles.dragHandle}>
								<PaperIcon
									source='drag-vertical'
									size={20}
									color={colors.onSurfaceVariant}
								/>
							</View>
						</View>
					</ReorderableFloatingCard>
				)}
			</View>

			<ExportDownloadsProgressModal
				sheetRef={exportSheetRef}
				ids={exportConfig?.ids ?? []}
				destinationUri={exportConfig?.destinationUri ?? ''}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	listContainer: { flex: 1, overflow: 'hidden' },
	rowWrapper: {
		height: DOWNLOADED_ROW_HEIGHT,
		justifyContent: 'space-between',
	},
	searchbar: {
		margin: 8,
		elevation: 0,
		backgroundColor: 'transparent',
		borderBottomWidth: 1,
		borderBottomColor: 'rgba(0,0,0,0.1)',
	},
	rectButton: {
		flex: 1,
		justifyContent: 'center',
		paddingVertical: 4,
	},
	surface: {
		overflow: 'hidden',
		borderRadius: LIST_ITEM_BORDER_RADIUS,
		backgroundColor: 'transparent',
	},
	itemContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 8,
		paddingVertical: 6,
	},
	itemMainTouchable: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
	},
	floatingCardRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 8,
	},
	dragHandle: {
		borderRadius: 99999,
		padding: 10,
	},
	indexContainer: {
		width: 35,
		marginRight: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
	checkboxContainer: { position: 'absolute' },
	titleContainer: { marginLeft: 12, flex: 1, marginRight: 4 },
	detailsContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 2,
	},
	dotSeparator: { marginHorizontal: 4 },
	emptyContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingTop: 100,
	},
})
