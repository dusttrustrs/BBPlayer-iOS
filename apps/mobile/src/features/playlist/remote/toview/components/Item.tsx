import { Icon as ExpoIcon } from '@expo/ui'
import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import { StyleSheet, useColorScheme, View } from 'react-native'
import {
	GestureDetector,
	Touchable,
	usePanGesture,
} from 'react-native-gesture-handler'
import { Icon, Surface, useTheme } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { MenuView } from '@/components/common/FunctionalMenu'
import UniversalCheckbox from '@/components/common/UniversalCheckbox'
import { VariantPlainText } from '@/components/common/VariantPlainText'
import type { ExtraData } from '@/features/playlist/remote/components/RemoteTrackList'
import { MultiPageBadge } from '@/features/playlist/shared/MultiPageBadge'
import useIsCurrentTrack from '@/hooks/player/useIsCurrentTrack'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import {
	LIST_ITEM_BORDER_RADIUS,
	LIST_ITEM_COVER_SIZE,
} from '@/theme/dimensions'
import type { BilibiliTrack } from '@/types/core/media'
import type { ListRenderItemInfoWithExtraData } from '@/types/legendlist'
import * as Haptics from '@/utils/haptics'
import { formatDurationToHHMMSS } from '@/utils/time'

import ProgressRing from './ProgressRing'

const DOUBLE_TAP_WINDOW_MS = 240

export interface TrackMenuItem {
	title: string
	leadingIcon?: ReturnType<typeof ExpoIcon.select>
	onPress: () => void
}

export const TrackMenuItemDividerToken: TrackMenuItem = {
	title: 'divider',
	leadingIcon: undefined,
	onPress: () => void 0,
}

export interface TrackNecessaryData {
	cover?: string
	artistCover?: string
	title: string
	duration: number
	id: number
	artistName?: string
	uniqueKey: string
}

interface TrackListItemProps {
	index: number
	batchRowIndex?: number
	onTrackPress: () => void
	menuItems: TrackMenuItem[]
	showCoverImage?: boolean
	data: TrackNecessaryData & { progress: number }
	disabled?: boolean
	toggleSelected: (id: number) => void
	isSelected: boolean
	selectMode: boolean
	enterSelectMode: (id: number) => void
	isMultiPage?: boolean
	multiPageCount?: number
	isMultiPageExpanded?: boolean
	onDoubleTapExpand?: () => void
	highlightedOverride?: boolean
	onBatchSelectStart?: (
		rowIndex: number,
		absoluteY: number,
		options?: { mode?: 'select' | 'deselect' },
	) => void
	onBatchSelectUpdate?: (absoluteY: number) => void
	onBatchSelectEnd?: () => void
}

/**
 * 可复用的播放列表项目组件。
 */
export const ToViewTrackListItem = memo(function ToViewTrackListItem({
	index,
	batchRowIndex,
	onTrackPress,
	menuItems,
	showCoverImage = true,
	data,
	disabled = false,
	toggleSelected,
	isSelected,
	selectMode,
	enterSelectMode,
	isMultiPage = false,
	multiPageCount,
	isMultiPageExpanded = false,
	onDoubleTapExpand,
	highlightedOverride = false,
	onBatchSelectStart,
	onBatchSelectUpdate,
	onBatchSelectEnd,
}: TrackListItemProps) {
	const { colors } = useTheme()
	const dark = useColorScheme() === 'dark'
	const isCurrentTrack = useIsCurrentTrack(data.uniqueKey)

	const lastTapAtRef = useRef(0)
	const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	useEffect(() => {
		return () => {
			if (singleTapTimerRef.current) {
				clearTimeout(singleTapTimerRef.current)
				singleTapTimerRef.current = null
			}
		}
	}, [])

	const handleBadgePress = useCallback(() => {
		if (!onDoubleTapExpand) return
		if (singleTapTimerRef.current) {
			clearTimeout(singleTapTimerRef.current)
			singleTapTimerRef.current = null
		}
		lastTapAtRef.current = 0
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		onDoubleTapExpand()
	}, [onDoubleTapExpand])

	const effectiveBatchRowIndex = batchRowIndex ?? index
	const hasBatchSelect = Boolean(onBatchSelectStart)
	const batchHandlersRef = useRef({
		rowIndex: effectiveBatchRowIndex,
		onBatchSelectStart,
		onBatchSelectUpdate,
		onBatchSelectEnd,
	})

	useEffect(() => {
		batchHandlersRef.current = {
			rowIndex: effectiveBatchRowIndex,
			onBatchSelectStart,
			onBatchSelectUpdate,
			onBatchSelectEnd,
		}
	}, [
		effectiveBatchRowIndex,
		onBatchSelectStart,
		onBatchSelectUpdate,
		onBatchSelectEnd,
	])

	const didBatchDragRef = useRef(false)
	const lastBatchDragEndAtRef = useRef(0)

	useEffect(() => {
		if (!selectMode) {
			didBatchDragRef.current = false
			lastBatchDragEndAtRef.current = 0
		}
	}, [selectMode])

	const rowBatchPanConfig = useMemo(
		() => ({
			enabled: selectMode && hasBatchSelect && !disabled,
			activateAfterLongPress: 250,
			runOnJS: true,
			onActivate: (e: { absoluteY: number }) => {
				didBatchDragRef.current = true
				const handlers = batchHandlersRef.current
				handlers.onBatchSelectStart?.(handlers.rowIndex, e.absoluteY)
			},
			onUpdate: (e: { absoluteY: number }) => {
				if (didBatchDragRef.current) {
					batchHandlersRef.current.onBatchSelectUpdate?.(e.absoluteY)
				}
			},
			onFinalize: () => {
				if (!didBatchDragRef.current) return
				didBatchDragRef.current = false
				lastBatchDragEndAtRef.current = Date.now()
				batchHandlersRef.current.onBatchSelectEnd?.()
			},
		}),
		[selectMode, hasBatchSelect, disabled],
	)
	const rowBatchPan = usePanGesture(rowBatchPanConfig)

	const menuActions = useMenuActions(
		menuItems.map(({ leadingIcon, ...menuItem }) => ({
			...menuItem,
			image: leadingIcon,
		})),
	)

	const highlighted =
		((isCurrentTrack || highlightedOverride) && !selectMode) || isSelected

	return (
		<GestureDetector gesture={rowBatchPan}>
			<Touchable
				androidRipple={{}}
				style={[
					styles.rectButton,
					selectMode && styles.selectModeRow,
					{
						backgroundColor: highlighted
							? dark
								? 'rgba(255, 255, 255, 0.12)'
								: 'rgba(0, 0, 0, 0.12)'
							: 'transparent',
					},
				]}
				delayLongPress={500}
				disabled={disabled}
				onPress={() => {
					if (
						didBatchDragRef.current ||
						Date.now() - lastBatchDragEndAtRef.current < 120
					) {
						return
					}
					if (selectMode) {
						toggleSelected(data.id)
						return
					}
					if (isMultiPage && onDoubleTapExpand) {
						const now = Date.now()
						if (now - lastTapAtRef.current < DOUBLE_TAP_WINDOW_MS) {
							if (singleTapTimerRef.current) {
								clearTimeout(singleTapTimerRef.current)
								singleTapTimerRef.current = null
							}
							lastTapAtRef.current = 0
							void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
							onDoubleTapExpand()
							return
						}
						lastTapAtRef.current = now
						if (singleTapTimerRef.current) {
							clearTimeout(singleTapTimerRef.current)
						}
						singleTapTimerRef.current = setTimeout(() => {
							singleTapTimerRef.current = null
							lastTapAtRef.current = 0
							if (!isCurrentTrack) onTrackPress()
						}, DOUBLE_TAP_WINDOW_MS)
						return
					}
					if (isCurrentTrack) return
					onTrackPress()
				}}
				onLongPress={selectMode ? undefined : () => enterSelectMode(data.id)}
			>
				<Surface
					style={styles.surface}
					elevation={0}
				>
					<View style={styles.itemContainer}>
						{/* Index Number & Checkbox Container */}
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
								<VariantPlainText
									variant='bodyMedium'
									style={{ color: colors.onSurfaceVariant }}
								>
									{String(index + 1)}
								</VariantPlainText>
							</View>
						</View>

						{/* Cover Image */}
						{showCoverImage ? (
							<CoverWithPlaceHolder
								id={data.id}
								cover={data.cover}
								title={data.title}
								size={LIST_ITEM_COVER_SIZE}
							/>
						) : null}

						{/* Title and Details */}
						<View style={styles.titleContainer}>
							<VariantPlainText
								variant='bodySmall'
								numberOfLines={selectMode ? 1 : 0}
							>
								{data.title}
							</VariantPlainText>
							<View style={styles.detailsContainer}>
								{data.artistName && (
									<>
										<VariantPlainText
											variant='bodySmall'
											numberOfLines={1}
										>
											{data.artistName ?? '未知'}
										</VariantPlainText>
										<VariantPlainText
											style={styles.dotSeparator}
											variant='bodySmall'
										>
											•
										</VariantPlainText>
									</>
								)}
								<VariantPlainText variant='bodySmall'>
									{data.duration ? formatDurationToHHMMSS(data.duration) : ''}
								</VariantPlainText>
								{isMultiPage && (
									<MultiPageBadge
										count={multiPageCount}
										expanded={isMultiPageExpanded}
										showChevron={!selectMode && Boolean(onDoubleTapExpand)}
										onPress={
											!selectMode && onDoubleTapExpand
												? handleBadgePress
												: undefined
										}
									/>
								)}
							</View>
						</View>

						<ProgressRing
							progressInSeconds={data.progress}
							durationInSeconds={data.duration}
						/>

						{/* Context Menu */}
						{!disabled && !selectMode && (
							<MenuView {...menuActions}>
								<Touchable
									androidRipple={{}}
									style={styles.menuButton}
								>
									<Icon
										source='dots-vertical'
										size={20}
										color={colors.primary}
									/>
								</Touchable>
							</MenuView>
						)}
					</View>
				</Surface>
			</Touchable>
		</GestureDetector>
	)
})

const styles = StyleSheet.create({
	rectButton: {
		paddingVertical: 4,
	},
	selectModeRow: {
		height: 68,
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
	indexContainer: {
		width: 35,
		marginRight: 8,
		alignItems: 'center',
		justifyContent: 'center',
	},
	indexContainerSelectMode: {
		alignSelf: 'stretch',
	},
	checkboxContainer: {
		position: 'absolute',
	},
	titleContainer: {
		marginLeft: 12,
		flex: 1,
		marginRight: 4,
	},
	detailsContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: 2,
		flexWrap: 'wrap',
	},
	dotSeparator: {
		marginHorizontal: 4,
	},
	menuButton: {
		borderRadius: 99999,
		padding: 10,
	},
})

const renderToViewItem = ({
	item,
	index,
	extraData,
}: ListRenderItemInfoWithExtraData<
	BilibiliTrack & { progress: number },
	ExtraData
>) => {
	if (!extraData) throw new Error('Extradata 不存在')
	const {
		playTrack,
		trackMenuItems,
		selection,
		showItemCover,
		isMultiPageMap,
		expandedBvids,
		onToggleExpand,
		onPlayMultiPageFirst,
		currentTrackIdRef,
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
		<ToViewTrackListItem
			index={index}
			onTrackPress={() => {
				if (isMultiPage && onPlayMultiPageFirst) {
					onPlayMultiPageFirst(item)
					return
				}
				playTrack(item)
			}}
			menuItems={trackMenuItems(item)}
			showCoverImage={showItemCover ?? true}
			data={{
				cover: item.coverUrl ?? undefined,
				title: item.title,
				duration: item.duration,
				id: item.id,
				artistName: item.artist?.name,
				uniqueKey: item.uniqueKey,
				progress: item.progress,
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

export default renderToViewItem
