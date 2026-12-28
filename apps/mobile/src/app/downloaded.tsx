import { Orpheus, type DownloadTask } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import { LegendList, type LegendListRef } from '@legendapp/list/react-native'
import type { TrueSheet as TrueSheetType } from '@lodev09/react-native-true-sheet'
import Color from 'color'
import { Directory, File, Paths } from 'expo-file-system'
import { useRouter } from 'expo-router'
import * as Sharing from 'expo-sharing'
import JSZip from 'jszip'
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
	useCompetingGestures,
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
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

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
import {
	type BatchSelectPaintMode,
	useDragBatchSelect,
} from '@/hooks/ui/useDragBatchSelect'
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
const SWIPE_TRIGGER_THRESHOLD = 68
const LEFT_EDGE_BACK_EXCLUSION = 40

function pad2(n: number): string {
	return String(n).padStart(2, '0')
}

function sanitizeExportFileName(raw: string, fallbackId: string): string {
	let withoutControl = ''
	for (let i = 0; i < raw.length; i++) {
		const code = raw.charCodeAt(i)
		withoutControl += code < 32 ? '_' : raw[i]
	}
	const cleaned = withoutControl
		.replace(/[\\/:*?"<>|]/g, '_')
		.replace(/\s+/g, ' ')
		.replace(/^[.\s]+|[.\s]+$/g, '')
		.slice(0, 120)
	return cleaned.length > 0 ? cleaned : fallbackId
}

interface DownloadedItemExtraData {
	selectMode: boolean
	canDragReorder: boolean
	orderKey: string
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
	onBatchSelectStart: (
		index: number,
		absoluteY: number,
		options?: { mode?: BatchSelectPaintMode },
	) => void
	onBatchSelectUpdate: (absoluteY: number) => void
	onBatchSelectEnd: () => void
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
			onBatchSelectStart={extraData?.onBatchSelectStart}
			onBatchSelectUpdate={extraData?.onBatchSelectUpdate}
			onBatchSelectEnd={extraData?.onBatchSelectEnd}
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
	onBatchSelectStart,
	onBatchSelectUpdate,
	onBatchSelectEnd,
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
	onBatchSelectStart?: (
		index: number,
		absoluteY: number,
		options?: { mode?: BatchSelectPaintMode },
	) => void
	onBatchSelectUpdate?: (absoluteY: number) => void
	onBatchSelectEnd?: () => void
}) {
	const theme = useTheme()
	const track = item.track
	const didDragRef = useRef(false)
	const didBatchDragRef = useRef(false)
	const lastBatchDragEndAtRef = useRef(0)

	const translateX = useSharedValue(0)
	const hasTriggeredThreshold = useSharedValue(false)

	useEffect(() => {
		cancelAnimation(translateX)
		translateX.set(0)
		hasTriggeredThreshold.set(false)
	}, [item.id, index, translateX, hasTriggeredThreshold])

	useEffect(() => {
		if (selectMode && translateX.value !== 0) {
			translateX.set(withTiming(0, { duration: 150 }))
		}
	}, [selectMode, translateX])

	const triggerSwipeHaptic = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
	}, [])

	const handleSwipeSelect = useCallback(() => {
		enterSelectMode(item.id)
	}, [enterSelectMode, item.id])

	const handleSwipeDelete = useCallback(() => {
		onDelete(item.id)
	}, [onDelete, item.id])

	const swipeConfig = useMemo(
		() => ({
			enabled: !selectMode,
			hitSlop: { left: -LEFT_EDGE_BACK_EXCLUSION },
			activeOffsetX: [-10, 10] as [number, number],
			failOffsetY: [-20, 20] as [number, number],
			onActivate: () => {
				'worklet'
				hasTriggeredThreshold.set(false)
			},
			onUpdate: (event: { translationX: number }) => {
				'worklet'
				const rawX = event.translationX
				if (rawX > 0) {
					translateX.set(rawX > 92 ? 92 + (rawX - 92) * 0.35 : rawX)
				} else {
					translateX.set(rawX < -108 ? -108 + (rawX + 108) * 0.35 : rawX)
				}

				if (
					Math.abs(rawX) >= SWIPE_TRIGGER_THRESHOLD &&
					!hasTriggeredThreshold.value
				) {
					hasTriggeredThreshold.set(true)
					scheduleOnRN(triggerSwipeHaptic)
				} else if (
					Math.abs(rawX) < SWIPE_TRIGGER_THRESHOLD &&
					hasTriggeredThreshold.value
				) {
					hasTriggeredThreshold.set(false)
				}
			},
			onDeactivate: (event: {
				translationX: number
				velocityX: number
				canceled: boolean
			}) => {
				'worklet'
				hasTriggeredThreshold.set(false)
				translateX.set(
					withTiming(0, {
						duration: 210,
						easing: Easing.out(Easing.cubic),
					}),
				)

				if (event.canceled) return

				const isRight =
					event.translationX >= SWIPE_TRIGGER_THRESHOLD ||
					(event.translationX > 28 && event.velocityX > 400)
				const isLeft =
					event.translationX <= -SWIPE_TRIGGER_THRESHOLD ||
					(event.translationX < -28 && event.velocityX < -400)

				if (isRight) {
					scheduleOnRN(handleSwipeSelect)
				} else if (isLeft) {
					scheduleOnRN(handleSwipeDelete)
				}
			},
		}),
		[
			selectMode,
			hasTriggeredThreshold,
			translateX,
			triggerSwipeHaptic,
			handleSwipeSelect,
			handleSwipeDelete,
		],
	)

	const swipePan = usePanGesture(swipeConfig)

	const rowDragPanConfig = useMemo(
		() => ({
			enabled: canDragReorder && !selectMode,
			activateAfterLongPress: 250,
			runOnJS: true,
			onActivate: (e: { absoluteY: number }) => {
				if (!canDragReorder || selectMode) return
				didDragRef.current = true
				onDragStart?.(index, e.absoluteY)
			},
			onUpdate: (e: { absoluteY: number }) => {
				if (!didDragRef.current) return
				onDragUpdate?.(e.absoluteY)
			},
			onFinalize: () => {
				if (!didDragRef.current) return
				didDragRef.current = false
				onDragEnd?.()
			},
		}),
		[canDragReorder, selectMode, index, onDragStart, onDragUpdate, onDragEnd],
	)

	const rowDragPan = usePanGesture(rowDragPanConfig)

	const checkboxBatchPanConfig = useMemo(
		() => ({
			enabled: selectMode && Boolean(onBatchSelectStart),
			activeOffsetY: [-8, 8] as [number, number],
			failOffsetX: [-24, 24] as [number, number],
			runOnJS: true,
			onActivate: (e: { absoluteY: number }) => {
				didBatchDragRef.current = true
				onBatchSelectStart?.(index, e.absoluteY)
			},
			onUpdate: (e: { absoluteY: number }) => {
				if (didBatchDragRef.current) onBatchSelectUpdate?.(e.absoluteY)
			},
			onFinalize: () => {
				if (!didBatchDragRef.current) return
				didBatchDragRef.current = false
				lastBatchDragEndAtRef.current = Date.now()
				onBatchSelectEnd?.()
			},
		}),
		[
			selectMode,
			index,
			onBatchSelectStart,
			onBatchSelectUpdate,
			onBatchSelectEnd,
		],
	)
	const checkboxBatchPan = usePanGesture(checkboxBatchPanConfig)

	const rowBatchPanConfig = useMemo(
		() => ({
			enabled: selectMode && isSelected && Boolean(onBatchSelectStart),
			activateAfterLongPress: 220,
			runOnJS: true,
			onActivate: (e: { absoluteY: number }) => {
				didBatchDragRef.current = true
				onBatchSelectStart?.(index, e.absoluteY, { mode: 'select' })
			},
			onUpdate: (e: { absoluteY: number }) => {
				if (didBatchDragRef.current) onBatchSelectUpdate?.(e.absoluteY)
			},
			onFinalize: () => {
				if (!didBatchDragRef.current) return
				didBatchDragRef.current = false
				lastBatchDragEndAtRef.current = Date.now()
				onBatchSelectEnd?.()
			},
		}),
		[
			selectMode,
			isSelected,
			index,
			onBatchSelectStart,
			onBatchSelectUpdate,
			onBatchSelectEnd,
		],
	)
	const rowBatchPan = usePanGesture(rowBatchPanConfig)

	const dragPanConfig = useMemo(
		() => ({
			enabled: canDragReorder,
			activateAfterLongPress: 120,
			runOnJS: true,
			onActivate: (e: { absoluteY: number }) => {
				if (!canDragReorder) return
				didDragRef.current = true
				onDragStart?.(index, e.absoluteY)
			},
			onUpdate: (e: { absoluteY: number }) => {
				if (!didDragRef.current) return
				onDragUpdate?.(e.absoluteY)
			},
			onFinalize: () => {
				if (!didDragRef.current) return
				didDragRef.current = false
				onDragEnd?.()
			},
		}),
		[canDragReorder, index, onDragStart, onDragUpdate, onDragEnd],
	)

	const dragPan = usePanGesture(dragPanConfig)
	const rowGesture = useCompetingGestures(swipePan, rowDragPan, rowBatchPan)

	const rForegroundStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: translateX.value }],
	}))

	const rUnderlayGreenStyle = useAnimatedStyle(() => {
		const isRight = translateX.value > 0
		return {
			opacity: isRight ? Math.min(1, translateX.value / 18) : 0,
			zIndex: isRight ? 2 : 0,
		}
	})

	const rUnderlayRedStyle = useAnimatedStyle(() => {
		const isLeft = translateX.value < 0
		return {
			opacity: isLeft ? Math.min(1, Math.abs(translateX.value) / 18) : 0,
			zIndex: isLeft ? 2 : 0,
		}
	})

	const rIconLeftStyle = useAnimatedStyle(() => {
		const isRight = translateX.value > 0
		const scale = isRight
			? Math.min(
					1.12,
					Math.max(0.65, translateX.value / SWIPE_TRIGGER_THRESHOLD),
				)
			: 0.65
		return {
			transform: [{ scale }],
		}
	})

	const rIconRightStyle = useAnimatedStyle(() => {
		const isLeft = translateX.value < 0
		const scale = isLeft
			? Math.min(
					1.12,
					Math.max(0.65, Math.abs(translateX.value) / SWIPE_TRIGGER_THRESHOLD),
				)
			: 0.65
		return {
			transform: [{ scale }],
		}
	})

	const opaqueBaseBg = Color(theme.colors.background).alpha(1).hex()
	const opaqueRowBg = isSelected
		? Color(opaqueBaseBg)
				.mix(Color(theme.dark ? '#ffffff' : '#000000'), 0.12)
				.hex()
		: opaqueBaseBg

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
			<View style={styles.swipeContainer}>
				<View
					pointerEvents='none'
					style={StyleSheet.absoluteFill}
				>
					<Animated.View
						style={[
							StyleSheet.absoluteFill,
							styles.underlayGreen,
							rUnderlayGreenStyle,
						]}
					>
						<Animated.View style={[styles.underlayLabel, rIconLeftStyle]}>
							<PaperIcon
								source='checkbox-marked-circle-outline'
								size={24}
								color='#ffffff'
							/>
							<Text style={styles.underlayText}>多选</Text>
						</Animated.View>
					</Animated.View>
					<Animated.View
						style={[
							StyleSheet.absoluteFill,
							styles.underlayRed,
							rUnderlayRedStyle,
						]}
					>
						<Animated.View style={[styles.underlayLabel, rIconRightStyle]}>
							<PaperIcon
								source='trash-can-outline'
								size={24}
								color='#ffffff'
							/>
							<Text style={styles.underlayText}>删除</Text>
						</Animated.View>
					</Animated.View>
				</View>

				<GestureDetector gesture={rowGesture}>
					<Animated.View
						collapsable={false}
						style={[
							styles.rectButton,
							{ backgroundColor: opaqueRowBg },
							rForegroundStyle,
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
										if (
											didDragRef.current ||
											didBatchDragRef.current ||
											Date.now() - lastBatchDragEndAtRef.current < 160
										) {
											return
										}
										if (selectMode) {
											toggleSelected(item.id)
											return
										}
										onItemPress(item)
									}}
								>
									<GestureDetector gesture={checkboxBatchPan}>
										<View
											style={[
												styles.indexContainer,
												selectMode && styles.indexContainerSelectMode,
											]}
										>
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
									</GestureDetector>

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
					</Animated.View>
				</GestureDetector>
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
	const [isExporting, setIsExporting] = useState(false)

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

	const canDragReorder = !searchQuery.trim() && filteredTasks.length >= 2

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

	const listContainerRef = useRef<View | null>(null)
	const batchItemIds = useMemo(
		() => filteredTasks.map((t) => t.id),
		[filteredTasks],
	)
	const {
		isBatchSelecting,
		startBatchSelect,
		updateBatchSelect,
		endBatchSelect,
		handleBatchScroll,
		handleBatchLayout,
		handleBatchContentSizeChange,
	} = useDragBatchSelect<string>({
		enabled: selectMode,
		rowHeight: DOWNLOADED_ROW_HEIGHT,
		itemIds: batchItemIds,
		selected,
		onSetSelected: setSelected,
		scrollToOffset,
		containerRef: listContainerRef,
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

	const exportTracksOnIOS = useCallback(
		async (ids: string[]) => {
			if (isExporting) return
			if (ids.length === 0) {
				toast.info('没有可导出的歌曲')
				return
			}

			setIsExporting(true)
			try {
				if (!(await Sharing.isAvailableAsync())) {
					toast.error('当前环境不支持系统分享')
					return
				}

				const downloadsDir = new Directory(Paths.document, 'downloads')
				const exportDir = new Directory(Paths.cache, 'song-export')
				if (exportDir.exists) {
					exportDir.delete()
				}
				exportDir.create({ intermediates: true })

				const validEntries: {
					id: string
					baseName: string
					sourceFile: File
				}[] = []
				let missingCount = 0

				for (const id of ids) {
					const sourceFile = new File(downloadsDir, `${id}.mp4`)
					if (!sourceFile.exists) {
						missingCount += 1
						continue
					}
					const task = completedTasks.find((t) => t.id === id)
					const title = task?.track?.title ?? id
					const artist = task?.track?.artist ?? ''
					const rawName = artist ? `${artist} - ${title}` : title
					validEntries.push({
						id,
						baseName: sanitizeExportFileName(rawName, id),
						sourceFile,
					})
				}

				if (validEntries.length === 0) {
					toast.error('未找到可导出的本地音频文件')
					return
				}

				if (validEntries.length === 1) {
					const entry = validEntries[0]
					const targetFile = new File(exportDir, `${entry.baseName}.m4a`)
					await entry.sourceFile.copy(targetFile)
					await Sharing.shareAsync(targetFile.uri, {
						mimeType: 'audio/mp4',
						UTI: 'public.mpeg-4-audio',
						dialogTitle: `${entry.baseName}.m4a`,
					})
					if (selectMode) exitSelectMode()
					return
				}

				toast.info(`正在打包 ${validEntries.length} 首歌曲，请稍候...`)
				const zip = new JSZip()
				const usedNames = new Set<string>()

				for (const entry of validEntries) {
					let fileName = `${entry.baseName}.m4a`
					let suffix = 2
					while (usedNames.has(fileName.toLowerCase())) {
						fileName = `${entry.baseName} (${suffix}).m4a`
						suffix += 1
					}
					usedNames.add(fileName.toLowerCase())

					const bytes = await entry.sourceFile.bytes()
					zip.file(fileName, bytes, {
						binary: true,
						compression: 'STORE',
					})
				}

				const zipData = await zip.generateAsync({
					type: 'uint8array',
					compression: 'STORE',
				})
				const now = new Date()
				const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
				const zipFile = new File(
					exportDir,
					`BBPlayer_${validEntries.length}首歌曲_${stamp}.zip`,
				)
				zipFile.write(zipData)

				if (missingCount > 0) {
					toast.info(
						`已打包 ${validEntries.length} 首（${missingCount} 首本地文件缺失已跳过）`,
					)
				}

				await Sharing.shareAsync(zipFile.uri, {
					mimeType: 'application/zip',
					UTI: 'public.zip-archive',
					dialogTitle: zipFile.name,
				})
				if (selectMode) exitSelectMode()
			} catch (error) {
				toastAndLogError('导出音频失败', error, 'Downloaded.Export')
			} finally {
				setIsExporting(false)
			}
		},
		[completedTasks, exitSelectMode, isExporting, selectMode],
	)

	const handleExportSingleTrack = useCallback(
		async (id: string) => {
			if (Platform.OS === 'ios') {
				await exportTracksOnIOS([id])
				return
			}
			if (Platform.OS !== 'android') {
				Alert.alert('提示', '音频导出功能目前仅支持 Android / iOS 系统')
				return
			}

			const directoryUri = await resolveExportDestination()
			if (directoryUri) {
				setExportConfig({ ids: [id], destinationUri: directoryUri })
				void exportSheetRef.current?.present()
			}
		},
		[exportTracksOnIOS, resolveExportDestination],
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

	const handleExportTracks = async () => {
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

		if (Platform.OS === 'ios') {
			await exportTracksOnIOS(idsToExport)
			return
		}

		if (Platform.OS !== 'android') {
			Alert.alert('提示', '音频导出功能目前仅支持 Android / iOS 系统')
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

	const orderKey = useMemo(
		() => `${orderedTasks.map((t) => t.id).join(',')}|${searchQuery}`,
		[orderedTasks, searchQuery],
	)

	const extraData = useMemo<DownloadedItemExtraData>(
		() => ({
			selectMode,
			canDragReorder,
			orderKey,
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
			onSingleExport: handleExportSingleTrack,
			onDelete: handleDelete,
			onPlayNext: handlePlayNext,
			onDragStart: startDrag,
			onDragUpdate: updateDrag,
			onDragEnd: endDrag,
			onBatchSelectStart: startBatchSelect,
			onBatchSelectUpdate: updateBatchSelect,
			onBatchSelectEnd: endBatchSelect,
		}),
		[
			selectMode,
			canDragReorder,
			orderKey,
			selected,
			toggle,
			enterSelectMode,
			handlePlayItem,
			handleExportSingleTrack,
			handleDelete,
			handlePlayNext,
			startDrag,
			updateDrag,
			endDrag,
			startBatchSelect,
			updateBatchSelect,
			endBatchSelect,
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
	const isAllSelected =
		filteredTasks.length > 0 && filteredTasks.every((t) => selected.has(t.id))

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
							icon='checkbox-multiple-marked-outline'
							accessibilityLabel={isAllSelected ? '取消全选' : '全选'}
							iconColor={isAllSelected ? colors.primary : undefined}
							onPress={() => {
								setSelected(
									isAllSelected
										? new Set()
										: new Set(filteredTasks.map((t) => t.id)),
								)
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
							}}
						/>
						<Appbar.Action
							icon='contrast-box'
							accessibilityLabel='反选'
							onPress={invertSelection}
						/>
						<Appbar.Action
							icon='trash-can-outline'
							onPress={handleBatchDelete}
							disabled={selected.size === 0}
						/>
						<Appbar.Action
							icon='export-variant'
							onPress={handleExportTracks}
							disabled={selected.size === 0 || isExporting}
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
							onPress={handleExportTracks}
							disabled={completedTasks.length === 0 || isExporting}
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
				ref={listContainerRef}
				style={styles.listContainer}
				onLayout={(event) => {
					const h = event.nativeEvent.layout.height
					handleLayout(h)
					handleBatchLayout(h)
				}}
			>
				<ReorderableListProvider value={contextValue}>
					<LegendList
						ref={listRef}
						data={filteredTasks}
						renderItem={renderDownloadedItem}
						extraData={extraData}
						keyExtractor={(item) => item.id}
						estimatedItemSize={DOWNLOADED_ROW_HEIGHT}
						recycleItems
						scrollEnabled={!isDragging && !isBatchSelecting}
						onScroll={(event) => {
							const y = event.nativeEvent.contentOffset.y
							handleScroll(y)
							handleBatchScroll(y)
						}}
						onContentSizeChange={(_width, height) => {
							handleContentSizeChange(height)
							handleBatchContentSizeChange(height)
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
								{selectMode ? (
									<UniversalCheckbox
										status={
											selected.has(draggedTask.id) ? 'checked' : 'unchecked'
										}
									/>
								) : (
									<Text
										variant='bodyMedium'
										style={{ color: colors.onSurfaceVariant }}
									>
										{activeDrag.from + 1}
									</Text>
								)}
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
									style={{ color: colors.primary, fontWeight: '600' }}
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
	swipeContainer: {
		flex: 1,
		overflow: 'hidden',
		position: 'relative',
	},
	underlayGreen: {
		backgroundColor: '#10b981',
		flexDirection: 'row',
		alignItems: 'center',
		paddingLeft: 24,
		justifyContent: 'flex-start',
	},
	underlayRed: {
		backgroundColor: '#ef4444',
		flexDirection: 'row',
		alignItems: 'center',
		paddingRight: 24,
		justifyContent: 'flex-end',
	},
	underlayLabel: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	underlayText: {
		color: '#ffffff',
		fontWeight: 'bold',
		fontSize: 15,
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
	indexContainerSelectMode: {
		alignSelf: 'stretch',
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
