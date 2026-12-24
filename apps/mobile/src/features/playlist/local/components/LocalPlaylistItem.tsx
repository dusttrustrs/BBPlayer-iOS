import { DownloadState } from '@bbplayer/orpheus'
import { Icon as ExpoIcon } from '@expo/ui'
import { memo, useCallback, useEffect, useRef } from 'react'
import {
	Easing as RNEasing,
	StyleSheet,
	useColorScheme,
	View,
} from 'react-native'
import {
	usePanGesture,
	GestureDetector,
	Touchable,
} from 'react-native-gesture-handler'
import { Icon, Surface, useTheme } from 'react-native-paper'
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import TextTicker from 'react-native-text-ticker'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { MenuView } from '@/components/common/FunctionalMenu'
import { ReorderableRow } from '@/components/common/ReorderableListAnimation'
import UniversalCheckbox from '@/components/common/UniversalCheckbox'
import { VariantPlainText } from '@/components/common/VariantPlainText'
import { MultiPageBadge } from '@/features/playlist/shared/MultiPageBadge'
import useIsCurrentTrack from '@/hooks/player/useIsCurrentTrack'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import {
	LIST_ITEM_COVER_SIZE,
	LIST_ITEM_BORDER_RADIUS,
} from '@/theme/dimensions'
import type { Playlist, Track } from '@/types/core/media'
import * as Haptics from '@/utils/haptics'
import { resolveTrackCover } from '@/utils/imageUrl'
import { formatDurationToHHMMSS } from '@/utils/time'

export interface TrackMenuItem {
	title: string
	leadingIcon: ReturnType<typeof ExpoIcon.select>
	onPress: () => void
	danger?: boolean
	isHighFreq?: boolean
}

interface TrackListItemProps {
	index: number
	onTrackPress: () => void
	menuItems?: TrackMenuItem[]
	onMenuPress?: () => void
	/**
	 * 拖拽把手上的 RNGH 合成手势回调。
	 *
	 * `onDragStart(absoluteY)` — 长按阈値到达时触发
	 * `onDragUpdate(absoluteY)` — 手指移动时持续触发
	 * `onDragEnd()` — 手指抬起或手势取消时触发
	 */
	onDragStart?: (absoluteY: number) => void
	onDragUpdate?: (absoluteY: number) => void
	onDragEnd?: () => void
	showCoverImage?: boolean
	data: Track
	disabled?: boolean
	playlist: Playlist
	toggleSelected: (id: number) => void
	isSelected: boolean
	selectMode: boolean
	isSearching?: boolean
	enterSelectMode: (id: number) => void
	isReadOnly?: boolean
	downloadState?: DownloadState
	isDraggingOverlay?: boolean
	isMultiPage?: boolean
	multiPageCount?: number
	isMultiPageExpanded?: boolean
	onDoubleTapExpand?: () => void
	highlightedOverride?: boolean
}

const DOUBLE_TAP_WINDOW_MS = 240

/**
 * 可复用的播放列表项目组件。
 */
export const TrackListItem = memo(function TrackListItem({
	index,
	onTrackPress,
	menuItems,
	onMenuPress,
	onDragStart,
	onDragUpdate,
	onDragEnd,
	showCoverImage = true,
	data,
	disabled = false,
	playlist,
	toggleSelected,
	isSelected,
	selectMode,
	isSearching = false,
	enterSelectMode,
	isReadOnly,
	downloadState,
	isDraggingOverlay = false,
	isMultiPage = false,
	multiPageCount,
	isMultiPageExpanded = false,
	onDoubleTapExpand,
	highlightedOverride = false,
}: TrackListItemProps) {
	const theme = useTheme()
	const dark = useColorScheme() === 'dark'
	const isCurrentTrack = useIsCurrentTrack(data.uniqueKey)

	const highlighted =
		((isCurrentTrack || highlightedOverride) && !selectMode) || isSelected

	const menuActions = useMenuActions(
		(menuItems ?? []).map(({ leadingIcon, danger, ...item }) => ({
			...item,
			image: leadingIcon,
			...(danger ? { attributes: { destructive: true } } : {}),
		})),
	)

	const haloScaleX = useSharedValue(0.1)
	const haloScaleY = useSharedValue(0.4)
	const haloOpacity = useSharedValue(0)

	const triggerHalo = useCallback(() => {
		haloScaleX.set(0.1)
		haloScaleY.set(0.4)
		haloOpacity.set(0.26)
		haloScaleX.set(
			withTiming(1.3, { duration: 360, easing: Easing.out(Easing.cubic) }),
		)
		haloScaleY.set(
			withTiming(1.0, { duration: 360, easing: Easing.out(Easing.cubic) }),
		)
		haloOpacity.set(
			withTiming(0, { duration: 400, easing: Easing.out(Easing.quad) }),
		)
	}, [haloOpacity, haloScaleX, haloScaleY])

	const haloStyle = useAnimatedStyle(() => ({
		transform: [{ scaleX: haloScaleX.value }, { scaleY: haloScaleY.value }],
		opacity: haloOpacity.value,
	}))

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

	const didDragRef = useRef(false)
	const dragPan = usePanGesture({
		activateAfterLongPress: 200,
		runOnJS: true,
		onActivate: (e) => {
			didDragRef.current = true
			onDragStart?.(e.absoluteY)
		},
		onUpdate: (e) => {
			if (didDragRef.current) onDragUpdate?.(e.absoluteY)
		},
		onFinalize: () => {
			if (!didDragRef.current) return
			didDragRef.current = false
			onDragEnd?.()
		},
	})

	const renderDownloadStatus = useCallback(() => {
		if (!downloadState) return null
		let iconConfig
		switch (downloadState) {
			case DownloadState.COMPLETED:
				iconConfig = {
					source: 'check-circle-outline',
					color: theme.colors.primary,
				}
				break
			case DownloadState.FAILED:
				iconConfig = {
					source: 'alert-circle-outline',
					color: theme.colors.error,
				}
				break
			default:
				iconConfig = {
					source: 'help-circle-outline',
					color: theme.colors.onSurfaceVariant,
				}
		}

		return (
			<View style={styles.downloadStatusContainer}>
				<Icon
					source={iconConfig.source}
					size={12}
					color={iconConfig.color}
				/>
			</View>
		)
	}, [
		downloadState,
		theme.colors.error,
		theme.colors.onSurfaceVariant,
		theme.colors.primary,
	])

	return (
		<ReorderableRow index={index}>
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
				testID={`track-item-${index}`}
				onPress={() => {
					triggerHalo()
					if (selectMode) {
						if (!isReadOnly) toggleSelected(data.id)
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
				onLongPress={() => {
					if (selectMode || isReadOnly) return
					enterSelectMode(data.id)
				}}
			>
				<Surface
					style={styles.surface}
					elevation={0}
				>
					<Animated.View
						pointerEvents='none'
						style={[
							StyleSheet.absoluteFill,
							{
								backgroundColor: theme.colors.primary,
								borderRadius: LIST_ITEM_BORDER_RADIUS,
							},
							haloStyle,
						]}
					/>
					<View style={styles.itemContainer}>
						{/* Index Number & Checkbox Container */}
						<View style={styles.indexContainer}>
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
									style={{ color: theme.colors.onSurfaceVariant }}
								>
									{String(index + 1)}
								</VariantPlainText>
							</View>
						</View>

						{/* Cover Image */}
						{showCoverImage ? (
							<CoverWithPlaceHolder
								id={data.id}
								cover={
									downloadState === DownloadState.COMPLETED
										? resolveTrackCover(data.uniqueKey, data.coverUrl)
										: data.coverUrl
								}
								title={data.title}
								size={LIST_ITEM_COVER_SIZE}
							/>
						) : null}

						{/* Title and Details */}
						<View style={styles.titleContainer}>
							<VariantPlainText
								variant='bodySmall'
								numberOfLines={selectMode ? 1 : 0}
								style={
									isDraggingOverlay
										? { color: theme.colors.primary, fontWeight: '600' }
										: undefined
								}
							>
								{data.title}
							</VariantPlainText>
							<View style={styles.detailsContainer}>
								{data.artist && (
									<>
										<VariantPlainText
											variant='bodySmall'
											numberOfLines={1}
										>
											{data.artist.name ?? '未知'}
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
								{renderDownloadStatus()}
							</View>
							{/* 显示主视频标题（如果是分 p 且未聚合显示） — selectMode 下隐藏以固定高度 */}
							{!selectMode &&
								!isMultiPage &&
								data.source === 'bilibili' &&
								data.bilibiliMetadata.mainTrackTitle &&
								data.bilibiliMetadata.mainTrackTitle !== data.title &&
								playlist.type !== 'multi_page' && (
									<TextTicker
										style={{ ...theme.fonts.bodySmall }}
										loop
										animationType='scroll'
										duration={130 * data.bilibiliMetadata.mainTrackTitle.length}
										easing={RNEasing.linear}
									>
										{data.bilibiliMetadata.mainTrackTitle}
									</TextTicker>
								)}
						</View>

						{/* Context Menu / Drag Handle */}
						{!disabled && (
							<View>
								{selectMode ? (
									onDragStart && playlist.type === 'local' && !isSearching ? (
										<GestureDetector gesture={dragPan}>
											<View style={styles.menuButton}>
												<Icon
													source='drag-vertical'
													size={20}
													color={theme.colors.onSurfaceVariant}
												/>
											</View>
										</GestureDetector>
									) : null
								) : menuItems && menuItems.length > 0 ? (
									<MenuView {...menuActions}>
										<Touchable
											androidRipple={{}}
											style={styles.menuButton}
										>
											<Icon
												source='dots-vertical'
												size={20}
												color={theme.colors.primary}
											/>
										</Touchable>
									</MenuView>
								) : (
									<Touchable
										androidRipple={{}}
										style={styles.menuButton}
										disabled={!onMenuPress}
										onPress={() => onMenuPress?.()}
									>
										<Icon
											source='dots-vertical'
											size={20}
											color={theme.colors.primary}
										/>
									</Touchable>
								)}
							</View>
						)}
					</View>
				</Surface>
			</Touchable>
		</ReorderableRow>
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
	downloadStatusContainer: {
		paddingLeft: 4,
	},
})
