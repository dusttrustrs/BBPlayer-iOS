import type { Track as OrpheusTrack } from '@bbplayer/orpheus'
import { Orpheus } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import type { LegendListRef } from '@legendapp/list/react-native'
import { LegendList } from '@legendapp/list/react-native'
import {
	TrueSheet,
	type TrueSheetProps,
} from '@lodev09/react-native-true-sheet'
import Color from 'color'
import type { RefObject } from 'react'
import {
	memo,
	useCallback,
	useDeferredValue,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import {
	Alert,
	Dimensions,
	Keyboard,
	Pressable,
	StyleSheet,
	View,
} from 'react-native'
import {
	GestureDetector,
	GestureHandlerRootView,
	Touchable,
	useCompetingGestures,
	usePanGesture,
} from 'react-native-gesture-handler'
import {
	Icon as PaperIcon,
	Portal,
	Text,
	TextInput,
	useTheme,
} from 'react-native-paper'
import Animated, {
	Easing,
	FadeInDown,
	FadeOutUp,
	cancelAnimation,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import {
	ReorderableFloatingCard,
	ReorderableListProvider,
	ReorderableRow,
	useBiliMusicReorder,
} from '@/components/common/ReorderableListAnimation'
import UniversalCheckbox from '@/components/common/UniversalCheckbox'
import {
	EASING_EMPHASIZED_ACCEL,
	EASING_EMPHASIZED_DECEL,
} from '@/constants/motion'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import useCurrentTrackIdHook from '@/hooks/player/useCurrentTrackId'
import { useIsCurrentTrack } from '@/hooks/player/useIsCurrentTrack'
import { useShuffleMode } from '@/hooks/queries/orpheus'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerQueueStore } from '@/hooks/stores/usePlayerQueueStore'
import { useDeferredSheetAction } from '@/hooks/ui/useDeferredSheetAction'
import {
	type BatchSelectPaintMode,
	useDragBatchSelect,
} from '@/hooks/ui/useDragBatchSelect'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { clearPlaybackQueue } from '@/lib/player/playbackSession'
import { analyticsService } from '@/lib/services/analyticsService'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

const CLEAR_QUEUE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete.xml'),
})

const REVERSE_QUEUE_ICON = Icon.select({
	ios: 'arrow.up.arrow.down',
	android: import('@expo/material-symbols/swap_vert.xml'),
})

const SAVE_QUEUE_ICON = Icon.select({
	ios: 'square.and.arrow.down',
	android: import('@expo/material-symbols/save.xml'),
})

const MULTI_SELECT_ICON = Icon.select({
	ios: 'checkmark.circle',
	android: import('@expo/material-symbols/checklist.xml'),
})

const ROW_HEIGHT = 64
const { width: SCREEN_WIDTH } = Dimensions.get('window')
const TRIGGER_THRESHOLD = 68

interface QueueGroupMeta {
	groupId: string
	groupTitle: string
	isMultiPageGroup: boolean
	memberIndex: number
	memberCount: number
	isFirstInRun: boolean
	isLastInRun: boolean
}

type GroupEditorState =
	| { mode: 'create'; indices: number[] }
	| { mode: 'rename'; groupId: string }
	| null

type OrpheusWithBatchRemove = typeof Orpheus & {
	removeTracks?: (indices: number[]) => Promise<void>
}

async function removeQueueIndicesBatch(indicesDesc: number[]) {
	if (indicesDesc.length === 0) return
	const extOrpheus = Orpheus as OrpheusWithBatchRemove
	if (typeof extOrpheus.removeTracks === 'function') {
		await extOrpheus.removeTracks(indicesDesc)
		return
	}
	for (const idx of indicesDesc) {
		await Orpheus.removeTrack(idx)
	}
}

const TrackItem = memo(
	({
		track,
		onSwitchTrack,
		onRemoveTrack,
		onDragStart,
		onDragUpdate,
		onDragEnd,
		canReorder,
		index,
		selectMode,
		isSelected,
		onToggleSelect,
		onTriggerSelect,
		groupMeta,
		enableQueueGrouping,
		onPressGroupBadge,
		batchRowIndex,
		onBatchSelectStart,
		onBatchSelectUpdate,
		onBatchSelectEnd,
	}: {
		track: OrpheusTrack
		onSwitchTrack: (index: number) => void
		onRemoveTrack: (index: number) => void
		onDragStart: (index: number, pointerY: number) => void
		onDragUpdate: (pointerY: number) => void
		onDragEnd: () => void
		canReorder: boolean
		index: number
		batchRowIndex: number
		selectMode: boolean
		isSelected: boolean
		onToggleSelect: (index: number) => void
		onTriggerSelect: (index: number) => void
		groupMeta?: QueueGroupMeta
		enableQueueGrouping: boolean
		onPressGroupBadge: (meta: QueueGroupMeta) => void
		onBatchSelectStart: (
			rowIndex: number,
			absoluteY: number,
			options?: { mode?: BatchSelectPaintMode },
		) => void
		onBatchSelectUpdate: (absoluteY: number) => void
		onBatchSelectEnd: () => void
	}) => {
		const colors = useTheme().colors
		const isCurrentTrack = useIsCurrentTrack(track.id)
		const isGroupActive = groupMeta
			? !groupMeta.isMultiPageGroup || enableQueueGrouping
			: false

		const translateX = useSharedValue(0)
		const hasTriggeredThreshold = useSharedValue(false)
		const isDeleting = useSharedValue(false)
		const isHandled = useSharedValue(false)
		const rowHeight = useSharedValue(ROW_HEIGHT)
		const rowOpacity = useSharedValue(1)
		const didActivateRowDrag = useSharedValue(false)
		const didActivateHandleDrag = useSharedValue(false)
		const didBatchDragRef = useRef(false)
		const lastBatchDragEndAtRef = useRef(0)
		const batchHandlersRef = useRef({
			rowIndex: batchRowIndex,
			onBatchSelectStart,
			onBatchSelectUpdate,
			onBatchSelectEnd,
		})

		useEffect(() => {
			batchHandlersRef.current = {
				rowIndex: batchRowIndex,
				onBatchSelectStart,
				onBatchSelectUpdate,
				onBatchSelectEnd,
			}
		}, [
			batchRowIndex,
			onBatchSelectStart,
			onBatchSelectUpdate,
			onBatchSelectEnd,
		])

		useEffect(() => {
			if (!selectMode) {
				didBatchDragRef.current = false
				lastBatchDragEndAtRef.current = 0
			}
		}, [selectMode])

		useEffect(() => {
			cancelAnimation(translateX)
			cancelAnimation(rowHeight)
			cancelAnimation(rowOpacity)
			translateX.set(0)
			hasTriggeredThreshold.set(false)
			isDeleting.set(false)
			isHandled.set(false)
			rowHeight.set(ROW_HEIGHT)
			rowOpacity.set(1)
		}, [
			track.id,
			index,
			hasTriggeredThreshold,
			isDeleting,
			isHandled,
			rowHeight,
			rowOpacity,
			translateX,
		])

		useEffect(() => {
			if (selectMode && translateX.value !== 0) {
				translateX.set(withTiming(0, { duration: 150 }))
			}
		}, [selectMode, translateX])

		const triggerHaptic = useCallback(() => {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		}, [])

		const handleRemove = useCallback(
			(idx: number) => {
				onRemoveTrack(idx)
			},
			[onRemoveTrack],
		)

		const handleTrigger = useCallback(
			(idx: number) => {
				onTriggerSelect(idx)
			},
			[onTriggerSelect],
		)

		const handleItemPress = useCallback(() => {
			if (
				didBatchDragRef.current ||
				Date.now() - lastBatchDragEndAtRef.current < 120
			) {
				return
			}
			if (selectMode) {
				onToggleSelect(index)
			} else {
				onSwitchTrack(index)
			}
		}, [index, onSwitchTrack, onToggleSelect, selectMode])

		const swipeConfig = useMemo(
			() => ({
				enabled: !selectMode,
				hitSlop: { left: -32 },
				activeOffsetX: [-10, 10] as [number, number],
				failOffsetY: [-20, 20] as [number, number],
				onActivate: () => {
					'worklet'
					if (isDeleting.value) return
					isHandled.set(false)
				},
				onUpdate: (event: { translationX: number }) => {
					'worklet'
					if (isDeleting.value) return
					const rawX = event.translationX
					if (rawX > 0) {
						translateX.set(rawX > 92 ? 92 + (rawX - 92) * 0.35 : rawX)
					} else {
						translateX.set(rawX < -108 ? -108 + (rawX + 108) * 0.35 : rawX)
					}

					if (
						event.translationX <= -TRIGGER_THRESHOLD &&
						!hasTriggeredThreshold.value
					) {
						hasTriggeredThreshold.set(true)
						scheduleOnRN(triggerHaptic)
					} else if (
						event.translationX >= TRIGGER_THRESHOLD &&
						!hasTriggeredThreshold.value
					) {
						hasTriggeredThreshold.set(true)
						scheduleOnRN(triggerHaptic)
					} else if (
						Math.abs(event.translationX) < TRIGGER_THRESHOLD &&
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
					if (isDeleting.value) return
					isHandled.set(true)
					hasTriggeredThreshold.set(false)

					if (event.canceled) {
						translateX.set(
							withTiming(0, {
								duration: 180,
								easing: Easing.out(Easing.cubic),
							}),
						)
						return
					}

					const isLeft =
						event.translationX <= -TRIGGER_THRESHOLD ||
						(event.translationX < -28 && event.velocityX < -400)
					const isRight =
						event.translationX >= TRIGGER_THRESHOLD ||
						(event.translationX > 28 && event.velocityX > 400)

					if (isLeft) {
						isDeleting.set(true)
						translateX.set(
							withTiming(
								-SCREEN_WIDTH - 40,
								{ duration: 165, easing: Easing.out(Easing.cubic) },
								(finished) => {
									'worklet'
									if (!finished) {
										if (isDeleting.value) {
											isDeleting.set(false)
											translateX.set(0)
										}
										return
									}
									rowOpacity.set(withTiming(0, { duration: 120 }))
									rowHeight.set(
										withTiming(
											0,
											{ duration: 145, easing: Easing.inOut(Easing.cubic) },
											() => {
												'worklet'
												if (isDeleting.value) {
													scheduleOnRN(handleRemove, index)
												}
											},
										),
									)
								},
							),
						)
					} else if (isRight) {
						translateX.set(
							withTiming(0, {
								duration: 170,
								easing: Easing.out(Easing.cubic),
							}),
						)
						scheduleOnRN(handleTrigger, index)
					} else {
						translateX.set(
							withTiming(0, {
								duration: 180,
								easing: Easing.out(Easing.cubic),
							}),
						)
					}
				},
				onFinalize: () => {
					'worklet'
					if (!isHandled.value && !isDeleting.value && translateX.value !== 0) {
						translateX.set(
							withTiming(0, {
								duration: 180,
								easing: Easing.out(Easing.cubic),
							}),
						)
					}
				},
			}),
			[
				handleRemove,
				handleTrigger,
				hasTriggeredThreshold,
				index,
				isDeleting,
				isHandled,
				rowHeight,
				rowOpacity,
				selectMode,
				translateX,
				triggerHaptic,
			],
		)

		const swipePan = usePanGesture(swipeConfig)

		const dragConfig = useMemo(
			() => ({
				enabled: !selectMode && canReorder,
				activateAfterLongPress: 250,
				onActivate: (event: { absoluteY: number }) => {
					'worklet'
					didActivateRowDrag.set(true)
					scheduleOnRN(onDragStart, index, event.absoluteY)
				},
				onUpdate: (event: { absoluteY: number }) => {
					'worklet'
					if (!didActivateRowDrag.value) return
					scheduleOnRN(onDragUpdate, event.absoluteY)
				},
				onFinalize: () => {
					'worklet'
					if (!didActivateRowDrag.value) return
					didActivateRowDrag.set(false)
					scheduleOnRN(onDragEnd)
				},
			}),
			[
				canReorder,
				didActivateRowDrag,
				index,
				onDragEnd,
				onDragStart,
				onDragUpdate,
				selectMode,
			],
		)

		const dragPan = usePanGesture(dragConfig)

		const handleDragConfig = useMemo(
			() => ({
				enabled: selectMode && canReorder,
				activateAfterLongPress: 150,
				onActivate: (event: { absoluteY: number }) => {
					'worklet'
					didActivateHandleDrag.set(true)
					scheduleOnRN(onDragStart, index, event.absoluteY)
				},
				onUpdate: (event: { absoluteY: number }) => {
					'worklet'
					if (!didActivateHandleDrag.value) return
					scheduleOnRN(onDragUpdate, event.absoluteY)
				},
				onFinalize: () => {
					'worklet'
					if (!didActivateHandleDrag.value) return
					didActivateHandleDrag.set(false)
					scheduleOnRN(onDragEnd)
				},
			}),
			[
				canReorder,
				didActivateHandleDrag,
				index,
				onDragEnd,
				onDragStart,
				onDragUpdate,
				selectMode,
			],
		)

		const handleDragPan = usePanGesture(handleDragConfig)

		const rowBatchConfig = useMemo(
			() => ({
				enabled: selectMode,
				activateAfterLongPress: 250,
				runOnJS: true,
				onActivate: (event: { absoluteY: number }) => {
					didBatchDragRef.current = true
					const handlers = batchHandlersRef.current
					handlers.onBatchSelectStart(handlers.rowIndex, event.absoluteY)
				},
				onUpdate: (event: { absoluteY: number }) => {
					if (didBatchDragRef.current) {
						batchHandlersRef.current.onBatchSelectUpdate(event.absoluteY)
					}
				},
				onFinalize: () => {
					if (!didBatchDragRef.current) return
					didBatchDragRef.current = false
					lastBatchDragEndAtRef.current = Date.now()
					batchHandlersRef.current.onBatchSelectEnd()
				},
			}),
			[selectMode],
		)
		const rowBatchPan = usePanGesture(rowBatchConfig)

		const composedGesture = useCompetingGestures(swipePan, dragPan, rowBatchPan)

		const rContainerStyle = useAnimatedStyle(() => ({
			height: rowHeight.value,
			opacity: rowOpacity.value,
			overflow: 'hidden',
			position: 'relative',
		}))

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
				? Math.min(1.12, Math.max(0.65, translateX.value / TRIGGER_THRESHOLD))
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
						Math.max(0.65, Math.abs(translateX.value) / TRIGGER_THRESHOLD),
					)
				: 0.65
			return {
				transform: [{ scale }],
			}
		})

		return (
			<ReorderableRow index={index}>
				<Animated.View style={rContainerStyle}>
					{/* Gmail 风格底层动作背景 */}
					<View
						pointerEvents='none'
						style={StyleSheet.absoluteFill}
					>
						{/* 右滑露出：绿色多选 */}
						<Animated.View
							style={[
								StyleSheet.absoluteFill,
								{
									backgroundColor: '#10b981',
									flexDirection: 'row',
									alignItems: 'center',
									paddingLeft: 24,
									justifyContent: 'flex-start',
								},
								rUnderlayGreenStyle,
							]}
						>
							<Animated.View
								style={[
									{ flexDirection: 'row', alignItems: 'center', gap: 8 },
									rIconLeftStyle,
								]}
							>
								<PaperIcon
									source='checkbox-marked-circle-outline'
									size={24}
									color='#ffffff'
								/>
								<Text
									style={{
										color: '#ffffff',
										fontWeight: 'bold',
										fontSize: 15,
									}}
								>
									多选
								</Text>
							</Animated.View>
						</Animated.View>

						{/* 左滑露出：红色删除 */}
						<Animated.View
							style={[
								StyleSheet.absoluteFill,
								{
									backgroundColor: '#ef4444',
									flexDirection: 'row',
									alignItems: 'center',
									paddingRight: 24,
									justifyContent: 'flex-end',
								},
								rUnderlayRedStyle,
							]}
						>
							<Animated.View
								style={[
									{ flexDirection: 'row', alignItems: 'center', gap: 8 },
									rIconRightStyle,
								]}
							>
								<PaperIcon
									source='trash-can-outline'
									size={24}
									color='#ffffff'
								/>
								<Text
									style={{
										color: '#ffffff',
										fontWeight: 'bold',
										fontSize: 15,
									}}
								>
									删除
								</Text>
							</Animated.View>
						</Animated.View>
					</View>

					{/* 前景曲目条目（使用 RNGH v3 NativeDetector + Touchable 以完整兼容 iOS TrueSheet 模态手势） */}
					<GestureDetector gesture={composedGesture}>
						<Animated.View
							collapsable={false}
							style={[
								{
									height: ROW_HEIGHT,
									zIndex: 3,
									backgroundColor: isSelected
										? Color(colors.elevation.level1)
												.mix(
													Color(
														colors.primaryContainer ?? colors.elevation.level3,
													),
													0.72,
												)
												.hex()
										: groupMeta
											? Color(colors.elevation.level1)
													.mix(
														Color(colors.primaryContainer),
														isGroupActive
															? isCurrentTrack
																? 0.34
																: 0.16
															: isCurrentTrack
																? 0.18
																: 0.08,
													)
													.hex()
											: isCurrentTrack
												? colors.elevation.level5
												: colors.elevation.level1,
								},
								rForegroundStyle,
							]}
						>
							{groupMeta && (
								<View
									pointerEvents='none'
									style={[
										styles.groupRail,
										{
											backgroundColor: Color(colors.primary)
												.alpha(isGroupActive ? 0.8 : 0.38)
												.rgb()
												.string(),
											borderTopLeftRadius: groupMeta.isFirstInRun ? 2 : 0,
											borderTopRightRadius: groupMeta.isFirstInRun ? 2 : 0,
											borderBottomLeftRadius: groupMeta.isLastInRun ? 2 : 0,
											borderBottomRightRadius: groupMeta.isLastInRun ? 2 : 0,
											top: groupMeta.isFirstInRun ? 6 : 0,
											bottom: groupMeta.isLastInRun ? 6 : 0,
										},
									]}
								/>
							)}
							<View
								style={{
									flex: 1,
									height: ROW_HEIGHT,
									flexDirection: 'row',
									alignItems: 'center',
									paddingLeft: groupMeta ? 18 : 14,
									paddingRight: selectMode && canReorder ? 6 : 14,
								}}
							>
								<Touchable
									style={{ flex: 1, height: ROW_HEIGHT }}
									androidRipple={{}}
									onPress={handleItemPress}
								>
									<View
										style={{
											flex: 1,
											height: ROW_HEIGHT,
											flexDirection: 'row',
											alignItems: 'center',
										}}
									>
										{selectMode && (
											<View
												style={{
													width: 32,
													height: ROW_HEIGHT,
													alignItems: 'center',
													justifyContent: 'center',
													marginRight: 8,
												}}
											>
												<UniversalCheckbox
													status={isSelected ? 'checked' : 'unchecked'}
												/>
											</View>
										)}
										<View
											style={{
												flex: 1,
												flexDirection: 'column',
												justifyContent: 'center',
												paddingRight:
													groupMeta && groupMeta.isFirstInRun && !selectMode
														? 8
														: 0,
											}}
										>
											<Text
												variant='bodyMedium'
												numberOfLines={1}
												style={{
													fontWeight: isCurrentTrack ? 'bold' : 'normal',
													color: isCurrentTrack
														? colors.primary
														: colors.onSurface,
												}}
											>
												{track.title}
											</Text>
											<View style={styles.artistRow}>
												<Text
													variant='bodySmall'
													numberOfLines={1}
													style={{
														color: colors.onSurfaceVariant,
														flexShrink: 1,
													}}
												>
													{track.artist ?? '未知作者'}
												</Text>
												{groupMeta && !groupMeta.isFirstInRun && (
													<View
														style={[
															styles.memberIndexPill,
															{
																backgroundColor: Color(colors.primary)
																	.alpha(isGroupActive ? 0.14 : 0.08)
																	.rgb()
																	.string(),
															},
														]}
													>
														<Text
															style={[
																styles.memberIndexPillText,
																{
																	color: isGroupActive
																		? colors.primary
																		: colors.onSurfaceVariant,
																},
															]}
														>
															{groupMeta.memberIndex}/{groupMeta.memberCount}
														</Text>
													</View>
												)}
											</View>
										</View>
									</View>
								</Touchable>
								{groupMeta && groupMeta.isFirstInRun && !selectMode && (
									<Pressable
										onPress={() => onPressGroupBadge(groupMeta)}
										hitSlop={6}
										style={({ pressed }) => [
											styles.groupBadgePill,
											{
												backgroundColor: isGroupActive
													? colors.secondaryContainer
													: colors.surfaceVariant,
												borderColor: Color(
													isGroupActive
														? colors.primary
														: colors.outlineVariant,
												)
													.alpha(isGroupActive ? 0.32 : 0.6)
													.rgb()
													.string(),
												opacity: pressed ? 0.72 : 1,
											},
										]}
									>
										<PaperIcon
											source={
												groupMeta.isMultiPageGroup
													? 'layers-outline'
													: 'link-variant'
											}
											size={12}
											color={
												isGroupActive
													? colors.onSecondaryContainer
													: colors.onSurfaceVariant
											}
										/>
										<Text
											numberOfLines={1}
											style={[
												styles.groupBadgeText,
												{
													color: isGroupActive
														? colors.onSecondaryContainer
														: colors.onSurfaceVariant,
												},
											]}
										>
											{groupMeta.isMultiPageGroup
												? `分P · ${groupMeta.memberCount}首`
												: `${groupMeta.groupTitle} · ${groupMeta.memberCount}首`}
										</Text>
									</Pressable>
								)}
								{selectMode && canReorder && (
									<GestureDetector gesture={handleDragPan}>
										<View style={styles.dragHandle}>
											<PaperIcon
												source='drag-vertical'
												size={20}
												color={colors.onSurfaceVariant}
											/>
										</View>
									</GestureDetector>
								)}
							</View>
						</Animated.View>
					</GestureDetector>
				</Animated.View>
			</ReorderableRow>
		)
	},
)

TrackItem.displayName = 'TrackItem'

interface PlayerQueueModalProps extends TrueSheetProps {
	sheetRef?: RefObject<TrueSheet | null>
}

function PlayerQueueModal({ sheetRef, ...props }: PlayerQueueModalProps) {
	const [clearing, setClearing] = useState(false)
	const { deferAction, runPendingAction } = useDeferredSheetAction()

	const dismissWithAction = useCallback(
		(action: () => void) => {
			deferAction(action)
			void usePlayerQueueSheetStore.getState().close()
		},
		[deferAction],
	)

	const clearQueueKeepPlaying = useAppStore(
		(state) => state.settings.clearQueueKeepPlaying ?? false,
	)
	const enableQueueGrouping = useAppStore(
		(state) => state.settings.enableQueueGrouping ?? true,
	)
	const enableIntraGroupShuffle = useAppStore(
		(state) => state.settings.enableIntraGroupShuffle ?? false,
	)
	const setSettings = useAppStore((state) => state.setSettings)

	const [selectMode, setSelectMode] = useState(false)
	const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
		() => new Set(),
	)
	const [groupEditor, setGroupEditor] = useState<GroupEditorState>(null)
	const [groupNameInput, setGroupNameInput] = useState('')
	const [searchMode, setSearchMode] = useState(false)
	const [searchQuery, setSearchQuery] = useState('')
	const deferredSearchQuery = useDeferredValue(searchQuery)

	const toggleSearchMode = useCallback(() => {
		setSearchMode((prev) => {
			if (prev) {
				setSearchQuery('')
				Keyboard.dismiss()
			}
			return !prev
		})
	}, [])

	const toggleSelectIndex = useCallback((idx: number) => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		setSelectedIndices((prev) => {
			const next = new Set(prev)
			if (next.has(idx)) {
				next.delete(idx)
			} else {
				next.add(idx)
			}
			return next
		})
	}, [])

	const triggerSelectIndex = useCallback((idx: number) => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		setSearchMode(false)
		setSearchQuery('')
		setSelectedIndices((prev) => {
			const next = new Set(prev)
			next.add(idx)
			return next
		})
		setSelectMode(true)
	}, [])

	const exitSelectMode = useCallback(() => {
		setSelectMode(false)
		setSelectedIndices(new Set())
		setGroupEditor(null)
		setGroupNameInput('')
	}, [])

	const currentTrackId = useCurrentTrackIdHook()
	const currentTrackIdRef = useRef(currentTrackId)
	useEffect(() => {
		currentTrackIdRef.current = currentTrackId
	}, [currentTrackId])

	const queue = usePlayerQueueStore((state) => state.tracks)
	const queueRef = useRef(queue)
	useEffect(() => {
		queueRef.current = queue
	}, [queue])

	const normalizedSearchQuery = deferredSearchQuery.trim().toLowerCase()
	const isFiltering = searchMode && normalizedSearchQuery.length > 0

	const displayItems = useMemo(() => {
		if (!isFiltering) {
			return queue.map((track, queueIndex) => ({ track, queueIndex }))
		}
		const matched: { track: OrpheusTrack; queueIndex: number }[] = []
		for (let i = 0; i < queue.length; i++) {
			const track = queue[i]
			const title = track.title?.toLowerCase() ?? ''
			const artist = track.artist?.toLowerCase() ?? ''
			const groupTitle = track.groupTitle?.toLowerCase() ?? ''
			if (
				title.includes(normalizedSearchQuery) ||
				artist.includes(normalizedSearchQuery) ||
				groupTitle.includes(normalizedSearchQuery)
			) {
				matched.push({ track, queueIndex: i })
			}
		}
		return matched
	}, [queue, isFiltering, normalizedSearchQuery])

	const { groupMetaMap, groupMetaVersion } = useMemo(() => {
		const counts = new Map<string, number>()
		for (const track of queue) {
			const gid = track.groupId
			if (gid) {
				counts.set(gid, (counts.get(gid) ?? 0) + 1)
			}
		}
		const seenPerGroup = new Map<string, number>()
		const map = new Map<number, QueueGroupMeta>()
		const versionParts: string[] = []

		for (let i = 0; i < queue.length; i++) {
			const track = queue[i]
			const gid = track.groupId
			if (!gid) continue
			const total = counts.get(gid) ?? 0
			if (total < 2) continue
			const memberIndex = (seenPerGroup.get(gid) ?? 0) + 1
			seenPerGroup.set(gid, memberIndex)
			const prevGid = i > 0 ? queue[i - 1]?.groupId : undefined
			const nextGid = i < queue.length - 1 ? queue[i + 1]?.groupId : undefined
			const isMultiPageGroup = gid.startsWith('bvid::')
			const groupTitle =
				track.groupTitle?.trim() ||
				(isMultiPageGroup ? '分P合集' : '自定义分组')
			map.set(i, {
				groupId: gid,
				groupTitle,
				isMultiPageGroup,
				memberIndex,
				memberCount: total,
				isFirstInRun: prevGid !== gid,
				isLastInRun: nextGid !== gid,
			})
			if (prevGid !== gid) {
				versionParts.push(`${i}:${gid}:${groupTitle}:${total}`)
			}
		}

		return {
			groupMetaMap: map,
			groupMetaVersion: versionParts.join('|'),
		}
	}, [queue])

	const hasSelectedGroupedTrack = useMemo(() => {
		for (const idx of selectedIndices) {
			if (queue[idx]?.groupId) return true
		}
		return false
	}, [selectedIndices, queue])

	const openCreateGroupEditor = useCallback(() => {
		if (selectedIndices.size < 2) {
			toast.info('请至少选择 2 首歌曲')
			return
		}
		const sorted = Array.from(selectedIndices).sort((a, b) => a - b)
		setGroupNameInput('')
		setGroupEditor({ mode: 'create', indices: sorted })
	}, [selectedIndices])

	const handleConfirmGroupEditor = useCallback(async () => {
		if (!groupEditor) return
		const trimmed = groupNameInput.trim()
		Keyboard.dismiss()
		setClearing(true)
		try {
			if (groupEditor.mode === 'create') {
				if (typeof Orpheus.groupQueueTracks !== 'function') {
					toast.error('当前版本暂不支持队列分组')
					return
				}
				const targetIndices = Array.from(selectedIndices).sort((a, b) => a - b)
				if (targetIndices.length < 2) {
					toast.info('请至少选择 2 首歌曲')
					return
				}
				const gid = await Orpheus.groupQueueTracks(targetIndices, trimmed)
				await usePlayerQueueStore.getState().sync()
				if (!gid) {
					toast.error('绑定分组失败，请重试')
					return
				}
				void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
				toast.success(
					trimmed
						? `已绑定分组「${trimmed}」`
						: `已将 ${targetIndices.length} 首歌曲绑定为分组`,
				)
				exitSelectMode()
			} else {
				if (typeof Orpheus.renameQueueGroup !== 'function') {
					toast.error('当前版本暂不支持重命名分组')
					return
				}
				if (!trimmed) {
					toast.info('请输入新的分组名称')
					return
				}
				await Orpheus.renameQueueGroup(groupEditor.groupId, trimmed)
				await usePlayerQueueStore.getState().sync()
				void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
				toast.success('已更新分组名称')
				setGroupEditor(null)
				setGroupNameInput('')
			}
		} catch (e) {
			toastAndLogError(
				groupEditor.mode === 'create' ? '绑定分组失败' : '重命名分组失败',
				e,
				'Player.Queue',
			)
		} finally {
			setClearing(false)
		}
	}, [groupEditor, groupNameInput, selectedIndices, exitSelectMode])

	const handleUngroupSelected = useCallback(async () => {
		if (selectedIndices.size === 0) return
		if (typeof Orpheus.ungroupQueueIndices !== 'function') {
			toast.error('当前版本暂不支持移出分组')
			return
		}
		setClearing(true)
		try {
			const sorted = Array.from(selectedIndices).sort((a, b) => a - b)
			await Orpheus.ungroupQueueIndices(sorted)
			await usePlayerQueueStore.getState().sync()
			void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
			toast.success('已移出分组')
			exitSelectMode()
		} catch (e) {
			toastAndLogError('移出分组失败', e, 'Player.Queue')
		} finally {
			setClearing(false)
		}
	}, [selectedIndices, exitSelectMode])

	const handleToggleIntraGroupShuffle = useCallback(() => {
		const next = !enableIntraGroupShuffle
		setSettings({ enableIntraGroupShuffle: next })
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		toast.info(next ? '已开启组内随机播放' : '已关闭组内随机播放', {
			id: 'intra-group-shuffle-toast',
		})
	}, [enableIntraGroupShuffle, setSettings])

	const handlePressGroupBadge = useCallback(
		(meta: QueueGroupMeta) => {
			const isActive = !meta.isMultiPageGroup || enableQueueGrouping
			useModalStore.getState().close('Alert')
			Alert.alert(
				meta.isMultiPageGroup ? '分P曲目' : `分组「${meta.groupTitle}」`,
				meta.isMultiPageGroup
					? isActive
						? `包含 ${meta.memberCount} 首分P曲目，随机播放时将捆绑在一起不被拆散。`
						: `包含 ${meta.memberCount} 首分P曲目。当前「分P曲目分组捆绑」开关已关闭，随机播放不会保持该分P顺序。`
					: `包含 ${meta.memberCount} 首曲目，随机播放时将始终捆绑在一起不被拆散。`,
				[
					{ text: '取消', style: 'cancel' },
					{
						text: '重命名分组',
						onPress: () => {
							setGroupNameInput(meta.groupTitle)
							setGroupEditor({ mode: 'rename', groupId: meta.groupId })
						},
					},
					{
						text: '解散该分组',
						style: 'destructive',
						onPress: () => {
							void (async () => {
								if (typeof Orpheus.ungroupQueueTracks !== 'function') return
								setClearing(true)
								try {
									await Orpheus.ungroupQueueTracks(meta.groupId)
									await usePlayerQueueStore.getState().sync()
									void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
									toast.success('已解散分组')
								} catch (e) {
									toastAndLogError('解散分组失败', e, 'Player.Queue')
								} finally {
									setClearing(false)
								}
							})()
						},
					},
					{
						text: '从队列移除整组曲目',
						style: 'destructive',
						onPress: () => {
							void (async () => {
								const indicesToRemove: number[] = []
								const latestQueue = queueRef.current
								for (let i = latestQueue.length - 1; i >= 0; i--) {
									if (latestQueue[i]?.groupId === meta.groupId) {
										indicesToRemove.push(i)
									}
								}
								if (indicesToRemove.length === 0) return
								setClearing(true)
								try {
									await removeQueueIndicesBatch(indicesToRemove)
									await usePlayerQueueStore.getState().sync()
									setSelectedIndices((prev) => {
										if (prev.size === 0) return prev
										const removedSet = new Set(indicesToRemove)
										const next = new Set<number>()
										for (const idx of prev) {
											if (removedSet.has(idx)) continue
											let shift = 0
											for (const r of indicesToRemove) {
												if (r < idx) shift += 1
											}
											next.add(idx - shift)
										}
										return next
									})
									void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
									toast.success(`已移除整组 ${indicesToRemove.length} 首曲目`)
								} catch (e) {
									toastAndLogError('移除整组曲目失败', e, 'Player.Queue')
								} finally {
									setClearing(false)
								}
							})()
						},
					},
				],
			)
		},
		[enableQueueGrouping],
	)

	const removeSelectedTracksHandler = useCallback(() => {
		if (selectedIndices.size === 0) return
		useModalStore.getState().close('Alert')
		Alert.alert(
			'移除所选歌曲',
			`确定从播放列表中移除选中的 ${selectedIndices.size} 首歌曲吗？`,
			[
				{ text: '取消', style: 'cancel' },
				{
					text: '移除',
					style: 'destructive',
					onPress: async () => {
						setClearing(true)
						try {
							const sorted = Array.from(selectedIndices).sort((a, b) => b - a)
							await removeQueueIndicesBatch(sorted)
							await usePlayerQueueStore.getState().sync()
							exitSelectMode()
						} catch (e) {
							toastAndLogError('移除选中歌曲失败', e, 'Player.Queue')
						} finally {
							setClearing(false)
						}
					},
				},
			],
		)
	}, [selectedIndices, exitSelectMode])

	const clearQueue = () => {
		useModalStore.getState().close('Alert')
		const title = '清空播放列表'
		const message = clearQueueKeepPlaying
			? '是否清空当前播放列表？'
			: '清空播放队列并停止播放？'

		Alert.alert(title, message, [
			{ text: '取消', style: 'cancel' },
			{
				text: '清空',
				style: 'destructive',
				onPress: async () => {
					setClearing(true)
					try {
						if (clearQueueKeepPlaying) {
							const currentId = currentTrackIdRef.current
							const currentTracks = queueRef.current
							const currentIdx = currentTracks.findIndex(
								(t) => t.id === currentId,
							)
							if (currentIdx !== -1) {
								const toRemove: number[] = []
								for (let i = currentTracks.length - 1; i >= 0; i--) {
									if (i !== currentIdx) {
										toRemove.push(i)
									}
								}
								await removeQueueIndicesBatch(toRemove)
								await usePlayerQueueStore.getState().sync()
							} else {
								await clearPlaybackQueue()
							}
						} else {
							await clearPlaybackQueue()
						}
						exitSelectMode()
					} catch (error: unknown) {
						toastAndLogError('清空播放队列失败', error, 'Player.Queue')
					} finally {
						setClearing(false)
					}
				},
			},
		])
	}

	const theme = useTheme()
	const [didInitialScroll, setDidInitialScroll] = useState(false)
	const flatListRef = useRef<LegendListRef>(null)
	const scrollableRef = useMemo(
		() => ({
			get current() {
				return flatListRef.current?.getNativeScrollRef() ?? null
			},
		}),
		[],
	)

	const handleCommitReorder = useCallback((from: number, to: number) => {
		usePlayerQueueStore.getState().moveTrackOptimistic(from, to)
		setSelectedIndices((prev) => {
			if (prev.size === 0) return prev
			const next = new Set<number>()
			for (const idx of prev) {
				if (idx === from) {
					next.add(to)
				} else if (from < to && idx > from && idx <= to) {
					next.add(idx - 1)
				} else if (from > to && idx >= to && idx < from) {
					next.add(idx + 1)
				} else {
					next.add(idx)
				}
			}
			return next
		})
		void Orpheus.moveTrack(from, to).catch((error: unknown) => {
			toastAndLogError('调整播放队列失败', error, 'Player.Queue')
			void usePlayerQueueStore.getState().sync()
		})
	}, [])

	const scrollToOffset = useCallback((offset: number) => {
		void flatListRef.current?.scrollToOffset({ offset, animated: false })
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
		rowHeight: ROW_HEIGHT,
		itemCount: queue.length,
		scrollStep: 8,
		scrollToOffset,
		onCommitReorder: handleCommitReorder,
	})

	const listContainerRef = useRef<View | null>(null)
	const batchItemIds = useMemo(
		() => displayItems.map((d) => d.queueIndex),
		[displayItems],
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
		enabled: selectMode,
		rowHeight: ROW_HEIGHT,
		itemIds: batchItemIds,
		selected: selectedIndices,
		onSetSelected: setSelectedIndices,
		scrollToOffset,
		containerRef: listContainerRef,
	})

	const { data: shuffleMode } = useShuffleMode()

	const currentIndex = useMemo(() => {
		if (!currentTrackId) return -1
		return queue.findIndex((t) => t.id === currentTrackId)
	}, [currentTrackId, queue])

	const switchTrackHandler = useCallback((index: number) => {
		if (index === -1) return
		const target = queueRef.current[index]
		if (!target) return
		if (target.id === currentTrackIdRef.current) return
		void Orpheus.skipTo(index).catch((error: unknown) => {
			toastAndLogError('切换歌曲失败', error, 'Player.Queue')
		})
	}, [])

	const removeTrackHandler = useCallback(async (index: number) => {
		try {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
			await Orpheus.removeTrack(index)
			await usePlayerQueueStore.getState().sync()
			setSelectedIndices((prev) => {
				if (prev.size === 0) return prev
				const next = new Set<number>()
				for (const idx of prev) {
					if (idx < index) next.add(idx)
					else if (idx > index) next.add(idx - 1)
				}
				return next
			})
		} catch (error: unknown) {
			toastAndLogError('移除歌曲失败', error, 'Player.Queue')
		}
	}, [])

	const reverseRemainingQueueHandler = useCallback(async () => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		await Orpheus.reverseRemainingQueue()
		void analyticsService.logPlayerQueueAction('reverse_remaining')
	}, [])

	const keyExtractor = useCallback(
		(item: { track: OrpheusTrack; queueIndex: number }) =>
			`${item.track.id}-${item.queueIndex}`,
		[],
	)

	const canReorder = queue.length >= 2 && !isFiltering

	const renderItem = useCallback(
		({
			item,
			index: displayIdx,
		}: {
			item: { track: OrpheusTrack; queueIndex: number }
			index: number
		}) => (
			<TrackItem
				track={item.track}
				onSwitchTrack={switchTrackHandler}
				onRemoveTrack={removeTrackHandler}
				index={item.queueIndex}
				onDragStart={startDrag}
				onDragUpdate={updateDrag}
				onDragEnd={endDrag}
				canReorder={canReorder}
				selectMode={selectMode}
				isSelected={selectedIndices.has(item.queueIndex)}
				onToggleSelect={toggleSelectIndex}
				onTriggerSelect={triggerSelectIndex}
				groupMeta={groupMetaMap.get(item.queueIndex)}
				enableQueueGrouping={enableQueueGrouping}
				onPressGroupBadge={handlePressGroupBadge}
				batchRowIndex={displayIdx}
				onBatchSelectStart={startBatchSelect}
				onBatchSelectUpdate={updateBatchSelect}
				onBatchSelectEnd={endBatchSelect}
			/>
		),
		[
			switchTrackHandler,
			removeTrackHandler,
			startDrag,
			updateDrag,
			endDrag,
			canReorder,
			selectMode,
			selectedIndices,
			toggleSelectIndex,
			triggerSelectIndex,
			groupMetaMap,
			enableQueueGrouping,
			handlePressGroupBadge,
			startBatchSelect,
			updateBatchSelect,
			endBatchSelect,
		],
	)

	const scrollToCurrent = useCallback(() => {
		if (currentIndex === -1 || !queue.length || didInitialScroll) return
		void flatListRef.current?.scrollToIndex({
			animated: false,
			index: currentIndex,
			viewPosition: 0.5,
		})
		setDidInitialScroll(true)
	}, [currentIndex, queue.length, didInitialScroll])

	const saveQueueToPlaylistHandler = useCallback(() => {
		if (queue.length === 0) return
		dismissWithAction(() =>
			useModalStore.getState().open('SaveQueueToPlaylist', {
				trackIds: queue.map((t) => t.id),
			}),
		)
	}, [queue, dismissWithAction])

	const menuActions = useMenuActions(
		selectMode
			? [
					{
						title:
							selectedIndices.size === queue.length && queue.length > 0
								? '取消全选'
								: '全选',
						onPress: () => {
							if (selectedIndices.size === queue.length) {
								setSelectedIndices(new Set())
							} else {
								setSelectedIndices(new Set(queue.map((_, i) => i)))
							}
						},
					},
					{
						title: '绑定为分组',
						attributes: { disabled: selectedIndices.size < 2 || clearing },
						onPress: openCreateGroupEditor,
					},
					{
						title: '移出所在分组',
						attributes: { disabled: !hasSelectedGroupedTrack || clearing },
						onPress: () => {
							void handleUngroupSelected()
						},
					},
					{
						title: '退出多选',
						onPress: exitSelectMode,
					},
				]
			: [
					{
						title: '多选管理',
						image: MULTI_SELECT_ICON,
						onPress: () => {
							setSearchMode(false)
							setSearchQuery('')
							setSelectMode(true)
						},
						attributes: { disabled: queue.length === 0 },
					},
					{
						title: '反序剩余歌曲',
						image: REVERSE_QUEUE_ICON,
						onPress: () => {
							void reverseRemainingQueueHandler()
						},
						attributes: {
							disabled:
								queue.length === 0 ||
								currentIndex === -1 ||
								shuffleMode !== false,
						},
					},
					{
						title: '保存为播放列表',
						image: SAVE_QUEUE_ICON,
						onPress: saveQueueToPlaylistHandler,
						attributes: { disabled: queue.length === 0 },
					},
					{
						title: '清空播放队列',
						image: CLEAR_QUEUE_ICON,
						onPress: clearQueue,
						attributes: { disabled: clearing || queue.length === 0 },
					},
				],
	)

	const selectedIndicesVersion = useMemo(() => {
		return `${selectMode}-${canReorder}-${enableQueueGrouping}-${groupMetaVersion}-${normalizedSearchQuery}-${selectedIndices.size}-${Array.from(
			selectedIndices,
		)
			.sort((a, b) => a - b)
			.join(',')}`
	}, [
		selectMode,
		canReorder,
		enableQueueGrouping,
		groupMetaVersion,
		normalizedSearchQuery,
		selectedIndices,
	])

	const draggedTrack = activeDrag ? queue[activeDrag.from] : undefined

	return (
		<TrueSheet
			name='playerQueueModal'
			ref={sheetRef}
			detents={[0.75, 1]}
			cornerRadius={24}
			backgroundColor={theme.colors.elevation.level1}
			style={{ flex: 1 }}
			scrollableRef={scrollableRef}
			onMount={scrollToCurrent}
			onDidPresent={() => {
				usePlayerQueueSheetStore.getState().setOpen(true)
			}}
			onDidDismiss={() => {
				cancelDrag()
				exitSelectMode()
				setSearchMode(false)
				setSearchQuery('')
				usePlayerQueueSheetStore.getState().setOpen(false)
				setDidInitialScroll(false)
				runPendingAction()
			}}
			{...props}
		>
			<GestureHandlerRootView style={{ flex: 1 }}>
				<Portal.Host>
					<View style={{ flex: 1 }}>
						<View
							style={{
								flexDirection: 'row',
								justifyContent: 'space-between',
								alignItems: 'center',
								paddingHorizontal: 16,
								paddingTop: 16,
								borderBottomWidth: 1,
								borderBottomColor: theme.colors.elevation.level2,
							}}
						>
							{selectMode ? (
								<View
									style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
								>
									<IconButton
										icon='close'
										size={22}
										onPress={exitSelectMode}
										testID='player-queue-exit-select'
									/>
									<Text variant='titleMedium'>
										已选择 {selectedIndices.size} 项
									</Text>
								</View>
							) : (
								<View
									style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
								>
									<Text variant='titleMedium'>播放队列 ({queue.length})</Text>
									<Pressable
										onPress={handleToggleIntraGroupShuffle}
										hitSlop={6}
										accessibilityRole='switch'
										accessibilityState={{ checked: enableIntraGroupShuffle }}
										accessibilityLabel='组内随机播放'
										testID='player-queue-intra-group-shuffle'
										style={({ pressed }) => [
											styles.intraGroupShuffleBtn,
											{
												backgroundColor: enableIntraGroupShuffle
													? theme.colors.secondaryContainer
													: theme.colors.surfaceVariant,
												borderColor: Color(
													enableIntraGroupShuffle
														? theme.colors.primary
														: theme.colors.outlineVariant,
												)
													.alpha(enableIntraGroupShuffle ? 0.36 : 0.6)
													.rgb()
													.string(),
												opacity: pressed ? 0.72 : 1,
											},
										]}
									>
										<PaperIcon
											source='shuffle-variant'
											size={12}
											color={
												enableIntraGroupShuffle
													? theme.colors.onSecondaryContainer
													: theme.colors.onSurfaceVariant
											}
										/>
										<Text
											style={[
												styles.intraGroupShuffleBtnText,
												{
													color: enableIntraGroupShuffle
														? theme.colors.onSecondaryContainer
														: theme.colors.onSurfaceVariant,
												},
											]}
										>
											组内随机播放
										</Text>
									</Pressable>
								</View>
							)}
							<View style={{ flexDirection: 'row', alignItems: 'center' }}>
								{selectMode ? (
									<MultiSelectToolbar
										actions={{
											selectAll: {
												active:
													queue.length > 0 &&
													selectedIndices.size === queue.length,
												disabled: queue.length === 0 || clearing,
												accessibilityLabel:
													queue.length > 0 &&
													selectedIndices.size === queue.length
														? '取消全选'
														: '全选',
												onPress: () => {
													if (selectedIndices.size === queue.length) {
														setSelectedIndices(new Set())
													} else {
														setSelectedIndices(new Set(queue.map((_, i) => i)))
													}
												},
											},
											invertSelect: {
												disabled: queue.length === 0 || clearing,
												onPress: () => {
													setSelectedIndices(
														new Set(
															queue
																.map((_, i) => i)
																.filter((i) => !selectedIndices.has(i)),
														),
													)
												},
											},
											group: {
												disabled: selectedIndices.size < 2 || clearing,
												onPress: openCreateGroupEditor,
												testID: 'player-queue-group-selected',
											},
											delete: {
												disabled: selectedIndices.size === 0 || clearing,
												onPress: removeSelectedTracksHandler,
												testID: 'player-queue-batch-delete',
											},
										}}
									/>
								) : (
									<IconButton
										icon={searchMode ? 'close' : 'magnify'}
										size={22}
										disabled={queue.length === 0}
										onPress={toggleSearchMode}
										accessibilityLabel={
											searchMode ? '关闭搜索' : '搜索播放队列'
										}
										testID='player-queue-search-toggle'
									/>
								)}
								<MenuView {...menuActions}>
									<IconButton
										icon='dots-vertical'
										disabled={clearing}
										loading={clearing}
										testID='player-queue-menu'
									/>
								</MenuView>
							</View>
						</View>
						{searchMode && !selectMode && (
							<Animated.View
								entering={FadeInDown.duration(180).easing(
									EASING_EMPHASIZED_DECEL,
								)}
								exiting={FadeOutUp.duration(120).easing(
									EASING_EMPHASIZED_ACCEL,
								)}
								style={[
									styles.editorBar,
									{
										backgroundColor: theme.colors.elevation.level2,
										borderBottomColor: theme.colors.outlineVariant,
									},
								]}
							>
								<TextInput
									mode='outlined'
									dense
									placeholder='搜索队列中的歌曲、歌手或分组'
									value={searchQuery}
									onChangeText={setSearchQuery}
									outlineStyle={{ borderRadius: 10 }}
									style={styles.editorInput}
									returnKeyType='search'
									clearButtonMode='while-editing'
									right={
										searchQuery.length > 0 ? (
											<TextInput.Icon
												icon='close-circle-outline'
												onPress={() => setSearchQuery('')}
											/>
										) : undefined
									}
								/>
								{isFiltering && (
									<Text
										variant='labelSmall'
										style={{
											color: theme.colors.onSurfaceVariant,
											paddingHorizontal: 4,
										}}
									>
										{displayItems.length}/{queue.length}
									</Text>
								)}
							</Animated.View>
						)}
						{groupEditor && (
							<Animated.View
								entering={FadeInDown.duration(200).easing(
									EASING_EMPHASIZED_DECEL,
								)}
								exiting={FadeOutUp.duration(140).easing(
									EASING_EMPHASIZED_ACCEL,
								)}
								style={[
									styles.editorBar,
									{
										backgroundColor: theme.colors.elevation.level2,
										borderBottomColor: theme.colors.outlineVariant,
									},
								]}
							>
								<TextInput
									mode='outlined'
									dense
									placeholder={
										groupEditor.mode === 'create'
											? '输入分组名称（可选）'
											: '输入新的分组名称'
									}
									value={groupNameInput}
									onChangeText={setGroupNameInput}
									outlineStyle={{ borderRadius: 10 }}
									style={styles.editorInput}
									returnKeyType='done'
									onSubmitEditing={() => void handleConfirmGroupEditor()}
								/>
								<Touchable
									androidRipple={{}}
									disabled={clearing}
									onPress={() => {
										Keyboard.dismiss()
										setGroupEditor(null)
										setGroupNameInput('')
									}}
									style={styles.editorActionBtn}
								>
									<Text
										variant='labelLarge'
										style={{
											color: clearing
												? theme.colors.onSurfaceDisabled
												: theme.colors.primary,
										}}
									>
										取消
									</Text>
								</Touchable>
								<Touchable
									androidRipple={{}}
									disabled={clearing}
									onPress={() => void handleConfirmGroupEditor()}
									style={[
										styles.editorConfirmBtn,
										{
											backgroundColor: clearing
												? theme.colors.surfaceDisabled
												: theme.colors.secondaryContainer,
										},
									]}
								>
									<Text
										variant='labelLarge'
										style={{
											color: clearing
												? theme.colors.onSurfaceDisabled
												: theme.colors.onSecondaryContainer,
											fontWeight: '600',
										}}
									>
										{groupEditor.mode === 'create' ? '绑定分组' : '保存'}
									</Text>
								</Touchable>
							</Animated.View>
						)}
						<View
							ref={listContainerRef}
							style={{ flex: 1, minHeight: 2, overflow: 'hidden' }}
							onLayout={(event) => {
								const h = event.nativeEvent.layout.height
								handleLayout(h)
								handleBatchLayout(h)
							}}
						>
							<ReorderableListProvider value={contextValue}>
								<LegendList
									ref={flatListRef}
									data={displayItems}
									extraData={selectedIndicesVersion}
									renderItem={renderItem}
									keyExtractor={keyExtractor}
									recycleItems
									showsVerticalScrollIndicator={false}
									nestedScrollEnabled
									scrollEnabled={!isDragging && !isBatchSelecting}
									keyboardShouldPersistTaps='handled'
									onScroll={(event) => {
										const y = event.nativeEvent.contentOffset.y
										handleScroll(y)
										handleBatchScroll(y)
									}}
									onContentSizeChange={(_width, height) => {
										handleContentSizeChange(height)
										handleBatchContentSizeChange(height)
									}}
									ListEmptyComponent={
										isFiltering ? (
											<View style={styles.emptySearchContainer}>
												<Text
													variant='bodyMedium'
													style={{ color: theme.colors.onSurfaceVariant }}
												>
													未找到匹配的歌曲
												</Text>
											</View>
										) : null
									}
								/>
							</ReorderableListProvider>
							{activeDrag && draggedTrack && (
								<ReorderableFloatingCard
									ghostY={ghostY}
									liftProgress={liftProgress}
									height={ROW_HEIGHT}
									liftScale={1.03}
									backgroundColor={theme.colors.elevation.level4}
									borderColor={Color(theme.colors.outlineVariant)
										.alpha(0.6)
										.rgb()
										.string()}
								>
									<View
										style={{
											flex: 1,
											flexDirection: 'row',
											alignItems: 'center',
											paddingLeft: 14,
											paddingRight: selectMode && canReorder ? 6 : 14,
										}}
									>
										{selectMode && (
											<View
												style={{
													width: 32,
													alignItems: 'center',
													justifyContent: 'center',
													marginRight: 8,
												}}
											>
												<UniversalCheckbox
													status={
														selectedIndices.has(activeDrag.from)
															? 'checked'
															: 'unchecked'
													}
												/>
											</View>
										)}
										<View
											style={{
												flex: 1,
												flexDirection: 'column',
												justifyContent: 'center',
											}}
										>
											<Text
												variant='bodyMedium'
												numberOfLines={1}
												style={{
													color: theme.colors.primary,
													fontWeight: 'bold',
												}}
											>
												{draggedTrack.title}
											</Text>
											<Text
												variant='bodySmall'
												numberOfLines={1}
												style={{
													color: theme.colors.onSurfaceVariant,
													marginTop: 2,
												}}
											>
												{draggedTrack.artist ?? '未知作者'}
											</Text>
										</View>
										{selectMode && canReorder && (
											<View style={styles.dragHandle}>
												<PaperIcon
													source='drag-vertical'
													size={20}
													color={theme.colors.onSurfaceVariant}
												/>
											</View>
										)}
									</View>
								</ReorderableFloatingCard>
							)}
						</View>
					</View>
				</Portal.Host>
			</GestureHandlerRootView>
		</TrueSheet>
	)
}

const styles = StyleSheet.create({
	dragHandle: {
		padding: 10,
		justifyContent: 'center',
		alignItems: 'center',
	},
	groupRail: {
		position: 'absolute',
		left: 4,
		width: 3,
	},
	artistRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		marginTop: 2,
	},
	memberIndexPill: {
		paddingHorizontal: 5,
		paddingVertical: 1,
		borderRadius: 999,
	},
	memberIndexPillText: {
		fontSize: 10,
		fontWeight: '600',
		lineHeight: 13,
	},
	groupBadgePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		maxWidth: 120,
	},
	groupBadgeText: {
		fontSize: 11,
		fontWeight: '600',
		flexShrink: 1,
	},
	intraGroupShuffleBtn: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
	},
	intraGroupShuffleBtnText: {
		fontSize: 11,
		fontWeight: '600',
	},
	editorBar: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	editorInput: {
		flex: 1,
		height: 40,
		fontSize: 14,
	},
	editorActionBtn: {
		paddingHorizontal: 10,
		paddingVertical: 8,
		borderRadius: 999,
		alignItems: 'center',
		justifyContent: 'center',
	},
	editorConfirmBtn: {
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 999,
		alignItems: 'center',
		justifyContent: 'center',
	},
	emptySearchContainer: {
		paddingVertical: 48,
		alignItems: 'center',
		justifyContent: 'center',
	},
})

export default PlayerQueueModal
