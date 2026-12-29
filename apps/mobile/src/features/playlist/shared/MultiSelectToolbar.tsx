import Color from 'color'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	BackHandler,
	Pressable,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import { Icon as PaperIcon, Portal, Text, useTheme } from 'react-native-paper'
import Animated, {
	FadeIn,
	FadeOut,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	type SharedValue,
} from 'react-native-reanimated'

import useAppStore from '@/hooks/stores/useAppStore'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

import {
	DEFAULT_MULTI_SELECT_TOOLBAR_ACTIONS,
	insertToolbarAction,
	MULTI_SELECT_ACTION_CATALOG,
	MULTI_SELECT_ACTION_META_MAP,
	normalizeMultiSelectToolbarActions,
	removeToolbarAction,
	reorderToolbarAction,
	type MultiSelectActionId,
	type MultiSelectActionMeta,
} from './multiSelectToolbarConfig'

export interface MultiSelectActionHandler {
	onPress: () => void
	disabled?: boolean
	active?: boolean
	icon?: string
	iconColor?: string
	accessibilityLabel?: string
	testID?: string
}

interface MultiSelectToolbarProps {
	actions: Partial<Record<MultiSelectActionId, MultiSelectActionHandler>>
	compact?: boolean
}

interface Rect {
	x: number
	y: number
	width: number
	height: number
}

type ActiveDrag =
	| {
			source: 'toolbar'
			actionId: MultiSelectActionId
			originIndex: number
			hoverIndex: number
			overRemoveZone: boolean
	  }
	| {
			source: 'tray'
			actionId: MultiSelectActionId
			overAddZone: boolean
			hoverInsertIndex: number
	  }

const SPRING_CONFIG = {
	damping: 22,
	stiffness: 260,
	mass: 0.7,
}

const ToolbarActionButton = memo(function ToolbarActionButton({
	actionId,
	index,
	handler,
	isCustomizing,
	useInstantDrag,
	isDraggedFromToolbar,
	shiftX,
	btnWidth,
	btnHeight,
	iconSize,
	onStartDrag,
	onUpdateDrag,
	onEndDrag,
	onButtonPress,
}: {
	actionId: MultiSelectActionId
	index: number
	handler: MultiSelectActionHandler
	isCustomizing: boolean
	useInstantDrag: boolean
	isDraggedFromToolbar: boolean
	shiftX: number
	btnWidth: number
	btnHeight: number
	iconSize: number
	onStartDrag: (
		actionId: MultiSelectActionId,
		index: number,
		absX: number,
		absY: number,
	) => void
	onUpdateDrag: (absX: number, absY: number) => void
	onEndDrag: () => void
	onButtonPress: (handler: MultiSelectActionHandler) => void
}) {
	const { colors } = useTheme()
	const meta = MULTI_SELECT_ACTION_META_MAP[actionId]
	const resolvedIcon = handler.icon ?? meta.icon
	const resolvedLabel = handler.accessibilityLabel ?? meta.label
	const resolvedColor = handler.iconColor
		? handler.iconColor
		: handler.active
			? colors.primary
			: meta.destructive
				? colors.error
				: colors.onSurface

	const shiftSV = useSharedValue(shiftX)
	useEffect(() => {
		shiftSV.set(withSpring(shiftX, SPRING_CONFIG))
	}, [shiftX, shiftSV])

	const callbacksRef = useRef({
		actionId,
		index,
		onStartDrag,
		onUpdateDrag,
		onEndDrag,
		didDrag: false,
		lastDragEndAt: 0,
	})
	useEffect(() => {
		callbacksRef.current.actionId = actionId
		callbacksRef.current.index = index
		callbacksRef.current.onStartDrag = onStartDrag
		callbacksRef.current.onUpdateDrag = onUpdateDrag
		callbacksRef.current.onEndDrag = onEndDrag
	}, [actionId, index, onStartDrag, onUpdateDrag, onEndDrag])

	const panConfig = useMemo(
		() => ({
			enabled: true,
			...(useInstantDrag
				? { minDistance: 4 }
				: { activateAfterLongPress: 260 }),
			runOnJS: true,
			onActivate: (e: { absoluteX: number; absoluteY: number }) => {
				callbacksRef.current.didDrag = true
				void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
				callbacksRef.current.onStartDrag(
					callbacksRef.current.actionId,
					callbacksRef.current.index,
					e.absoluteX,
					e.absoluteY,
				)
			},
			onUpdate: (e: { absoluteX: number; absoluteY: number }) => {
				if (!callbacksRef.current.didDrag) return
				callbacksRef.current.onUpdateDrag(e.absoluteX, e.absoluteY)
			},
			onFinalize: () => {
				if (!callbacksRef.current.didDrag) return
				callbacksRef.current.didDrag = false
				callbacksRef.current.lastDragEndAt = Date.now()
				callbacksRef.current.onEndDrag()
			},
		}),
		[useInstantDrag],
	)
	const panGesture = usePanGesture(panConfig)

	const animStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: shiftSV.value }],
	}))

	return (
		<Animated.View style={animStyle}>
			<GestureDetector gesture={panGesture}>
				<Pressable
					onPress={() => {
						if (
							isCustomizing ||
							callbacksRef.current.didDrag ||
							Date.now() - callbacksRef.current.lastDragEndAt < 180
						) {
							return
						}
						if (handler.disabled) return
						onButtonPress(handler)
					}}
					hitSlop={2}
					accessibilityRole='button'
					accessibilityLabel={resolvedLabel}
					accessibilityState={{
						disabled: Boolean(handler.disabled),
						selected: Boolean(handler.active),
					}}
					testID={handler.testID}
					style={({ pressed }) => [
						styles.toolbarBtn,
						{
							width: btnWidth,
							height: btnHeight,
							opacity: isDraggedFromToolbar
								? 0.22
								: handler.disabled && !isCustomizing
									? 0.38
									: pressed && !isCustomizing
										? 0.65
										: 1,
							backgroundColor: isCustomizing
								? Color(colors.surfaceVariant).alpha(0.55).rgb().string()
								: 'transparent',
						},
					]}
				>
					<PaperIcon
						source={resolvedIcon}
						size={iconSize}
						color={resolvedColor}
					/>
				</Pressable>
			</GestureDetector>
		</Animated.View>
	)
})

const TrayActionTile = memo(function TrayActionTile({
	meta,
	isAvailable,
	isAlreadyAdded,
	tileWidth,
	onStartTrayDrag,
	onUpdateTrayDrag,
	onEndTrayDrag,
}: {
	meta: MultiSelectActionMeta
	isAvailable: boolean
	isAlreadyAdded: boolean
	tileWidth: number
	onStartTrayDrag: (
		actionId: MultiSelectActionId,
		absX: number,
		absY: number,
	) => void
	onUpdateTrayDrag: (absX: number, absY: number) => void
	onEndTrayDrag: () => void
}) {
	const { colors } = useTheme()
	const canDrag = isAvailable && !isAlreadyAdded

	const callbacksRef = useRef({
		actionId: meta.id,
		onStartTrayDrag,
		onUpdateTrayDrag,
		onEndTrayDrag,
		didDrag: false,
	})
	useEffect(() => {
		callbacksRef.current.actionId = meta.id
		callbacksRef.current.onStartTrayDrag = onStartTrayDrag
		callbacksRef.current.onUpdateTrayDrag = onUpdateTrayDrag
		callbacksRef.current.onEndTrayDrag = onEndTrayDrag
	}, [meta.id, onStartTrayDrag, onUpdateTrayDrag, onEndTrayDrag])

	const panConfig = useMemo(
		() => ({
			enabled: canDrag,
			minDistance: 4,
			runOnJS: true,
			onActivate: (e: { absoluteX: number; absoluteY: number }) => {
				callbacksRef.current.didDrag = true
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
				callbacksRef.current.onStartTrayDrag(
					callbacksRef.current.actionId,
					e.absoluteX,
					e.absoluteY,
				)
			},
			onUpdate: (e: { absoluteX: number; absoluteY: number }) => {
				if (!callbacksRef.current.didDrag) return
				callbacksRef.current.onUpdateTrayDrag(e.absoluteX, e.absoluteY)
			},
			onFinalize: () => {
				if (!callbacksRef.current.didDrag) return
				callbacksRef.current.didDrag = false
				callbacksRef.current.onEndTrayDrag()
			},
		}),
		[canDrag],
	)
	const panGesture = usePanGesture(panConfig)

	return (
		<GestureDetector gesture={panGesture}>
			<View
				style={[
					styles.trayTile,
					{
						width: tileWidth,
						opacity: canDrag ? 1 : 0.32,
					},
				]}
				accessibilityRole='button'
				accessibilityLabel={
					!isAvailable
						? `${meta.label}（当前界面不可用）`
						: isAlreadyAdded
							? `${meta.label}（已在工具栏中）`
							: `拖动添加${meta.label}`
				}
				accessibilityState={{ disabled: !canDrag }}
			>
				<View
					style={[
						styles.trayIconPill,
						{
							backgroundColor: canDrag
								? meta.destructive
									? Color(colors.errorContainer).alpha(0.75).rgb().string()
									: colors.secondaryContainer
								: colors.surfaceVariant,
						},
					]}
				>
					<PaperIcon
						source={meta.icon}
						size={22}
						color={
							canDrag
								? meta.destructive
									? colors.onErrorContainer
									: colors.onSecondaryContainer
								: colors.onSurfaceVariant
						}
					/>
				</View>
				<Text
					variant='labelSmall'
					numberOfLines={1}
					style={[
						styles.trayLabel,
						{
							color: canDrag ? colors.onSurface : colors.onSurfaceVariant,
						},
					]}
				>
					{meta.trayLabel}
				</Text>
			</View>
		</GestureDetector>
	)
})

const DragGhost = memo(function DragGhost({
	actionId,
	isRemoveState,
	ghostX,
	ghostY,
	ghostScale,
	ghostVisible,
	overlayOriginX,
	overlayOriginY,
}: {
	actionId: MultiSelectActionId
	isRemoveState: boolean
	ghostX: SharedValue<number>
	ghostY: SharedValue<number>
	ghostScale: SharedValue<number>
	ghostVisible: SharedValue<number>
	overlayOriginX: SharedValue<number>
	overlayOriginY: SharedValue<number>
}) {
	const { colors } = useTheme()
	const meta = MULTI_SELECT_ACTION_META_MAP[actionId]
	const style = useAnimatedStyle(() => ({
		opacity: ghostVisible.value,
		transform: [
			{ translateX: ghostX.value - overlayOriginX.value - 22 },
			{ translateY: ghostY.value - overlayOriginY.value - 22 },
			{ scale: ghostScale.value },
		],
	}))

	return (
		<Animated.View
			pointerEvents='none'
			style={[
				styles.dragGhost,
				{
					backgroundColor: isRemoveState
						? colors.errorContainer
						: colors.primaryContainer,
					borderColor: isRemoveState ? colors.error : colors.primary,
				},
				style,
			]}
		>
			<PaperIcon
				source={meta.icon}
				size={22}
				color={
					isRemoveState ? colors.onErrorContainer : colors.onPrimaryContainer
				}
			/>
		</Animated.View>
	)
})

export const MultiSelectToolbar = memo(function MultiSelectToolbar({
	actions,
	compact = false,
}: MultiSelectToolbarProps) {
	const { colors } = useTheme()
	const { width: windowWidth } = useWindowDimensions()
	const savedOrder = useAppStore(
		(state) => state.settings.multiSelectToolbarActions,
	)
	const setSettings = useAppStore((state) => state.setSettings)

	const globalIds = useMemo(
		() => normalizeMultiSelectToolbarActions(savedOrder),
		[savedOrder],
	)
	const visibleIds = useMemo(
		() => globalIds.filter((id) => Boolean(actions[id])),
		[globalIds, actions],
	)

	const btnWidth = compact ? 32 : 36
	const btnHeight = compact ? 34 : 38
	const btnGap = compact ? 1 : 2
	const iconSize = compact ? 19 : 21
	const step = btnWidth + btnGap

	const [isCustomizing, setIsCustomizing] = useState(false)
	const [isEditGestureReady, setIsEditGestureReady] = useState(false)
	const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null)
	const [toolbarRect, setToolbarRect] = useState<Rect>({
		x: 0,
		y: 0,
		width: 0,
		height: btnHeight,
	})
	const [overlayOrigin, setOverlayOrigin] = useState({ x: 0, y: 0 })

	const toolbarRef = useRef<View>(null)
	const overlayRef = useRef<View>(null)
	const toolbarRectRef = useRef<Rect>({
		x: 0,
		y: 0,
		width: 0,
		height: btnHeight,
	})
	const stateRef = useRef({
		globalIds,
		visibleIds,
		activeDrag,
		btnWidth,
		btnGap,
		step,
	})
	useEffect(() => {
		stateRef.current = {
			globalIds,
			visibleIds,
			activeDrag,
			btnWidth,
			btnGap,
			step,
		}
	}, [globalIds, visibleIds, activeDrag, btnWidth, btnGap, step])

	const ghostX = useSharedValue(0)
	const ghostY = useSharedValue(0)
	const ghostScale = useSharedValue(1)
	const ghostVisible = useSharedValue(0)
	const overlayOriginXSV = useSharedValue(0)
	const overlayOriginYSV = useSharedValue(0)

	const measureToolbar = useCallback(() => {
		toolbarRef.current?.measureInWindow((x, y, width, height) => {
			if (width <= 0 && height <= 0) return
			const next = { x, y, width, height }
			toolbarRectRef.current = next
			setToolbarRect(next)
		})
	}, [])

	const measureOverlay = useCallback(() => {
		overlayRef.current?.measureInWindow((x, y) => {
			overlayOriginXSV.set(x)
			overlayOriginYSV.set(y)
			setOverlayOrigin((prev) =>
				Math.abs(prev.x - x) < 0.5 && Math.abs(prev.y - y) < 0.5
					? prev
					: { x, y },
			)
		})
	}, [overlayOriginXSV, overlayOriginYSV])

	const closeTray = useCallback(() => {
		setIsCustomizing(false)
		setIsEditGestureReady(false)
		setActiveDrag(null)
		ghostVisible.set(0)
	}, [ghostVisible])

	useEffect(() => {
		if (!isCustomizing) return
		const sub = BackHandler.addEventListener('hardwareBackPress', () => {
			closeTray()
			return true
		})
		return () => sub.remove()
	}, [isCustomizing, closeTray])

	useEffect(() => {
		if (isCustomizing) {
			measureToolbar()
			measureOverlay()
		}
	}, [
		isCustomizing,
		visibleIds.length,
		windowWidth,
		measureToolbar,
		measureOverlay,
	])

	const handleToolbarStartDrag = useCallback(
		(
			actionId: MultiSelectActionId,
			originIndex: number,
			absX: number,
			absY: number,
		) => {
			setIsCustomizing(true)
			measureToolbar()
			measureOverlay()
			ghostX.set(absX)
			ghostY.set(absY)
			ghostScale.set(withSpring(1.12, SPRING_CONFIG))
			ghostVisible.set(1)
			setActiveDrag({
				source: 'toolbar',
				actionId,
				originIndex,
				hoverIndex: originIndex,
				overRemoveZone: false,
			})
		},
		[ghostScale, ghostVisible, ghostX, ghostY, measureOverlay, measureToolbar],
	)

	const handleToolbarUpdateDrag = useCallback(
		(absX: number, absY: number) => {
			ghostX.set(absX)
			ghostY.set(absY)
			const rect = toolbarRectRef.current
			const {
				visibleIds: curVisible,
				activeDrag: curDrag,
				btnWidth: bw,
				step: st,
			} = stateRef.current
			if (!curDrag || curDrag.source !== 'toolbar') return
			const overRemoveZone =
				rect.height > 0 && absY >= rect.y + rect.height + 24
			const rawHover =
				st > 0 ? Math.round((absX - rect.x - bw / 2) / st) : curDrag.originIndex
			const hoverIndex = Math.max(
				0,
				Math.min(Math.max(0, curVisible.length - 1), rawHover),
			)
			if (
				curDrag.overRemoveZone !== overRemoveZone ||
				curDrag.hoverIndex !== hoverIndex
			) {
				ghostScale.set(withSpring(overRemoveZone ? 0.92 : 1.12, SPRING_CONFIG))
				setActiveDrag({
					...curDrag,
					overRemoveZone,
					hoverIndex: overRemoveZone ? curDrag.originIndex : hoverIndex,
				})
			}
		},
		[ghostScale, ghostX, ghostY],
	)

	const handleToolbarEndDrag = useCallback(() => {
		const {
			globalIds: curGlobal,
			visibleIds: curVisible,
			activeDrag: curDrag,
		} = stateRef.current
		ghostVisible.set(0)
		ghostScale.set(1)
		setActiveDrag(null)
		setIsEditGestureReady(true)
		if (!curDrag || curDrag.source !== 'toolbar') return
		if (curDrag.overRemoveZone) {
			if (curVisible.length <= 1) {
				toast.info('当前界面至少保留一个可用按钮')
				return
			}
			const next = removeToolbarAction(curGlobal, curDrag.actionId)
			setSettings({ multiSelectToolbarActions: next })
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			return
		}
		if (curDrag.hoverIndex !== curDrag.originIndex) {
			const next = reorderToolbarAction(
				curGlobal,
				curVisible,
				curDrag.actionId,
				curDrag.hoverIndex,
			)
			setSettings({ multiSelectToolbarActions: next })
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		}
	}, [ghostScale, ghostVisible, setSettings])

	const handleTrayStartDrag = useCallback(
		(actionId: MultiSelectActionId, absX: number, absY: number) => {
			measureToolbar()
			measureOverlay()
			ghostX.set(absX)
			ghostY.set(absY)
			ghostScale.set(withSpring(1.12, SPRING_CONFIG))
			ghostVisible.set(1)
			setActiveDrag({
				source: 'tray',
				actionId,
				overAddZone: false,
				hoverInsertIndex: stateRef.current.visibleIds.length,
			})
		},
		[ghostScale, ghostVisible, ghostX, ghostY, measureOverlay, measureToolbar],
	)

	const handleTrayUpdateDrag = useCallback(
		(absX: number, absY: number) => {
			ghostX.set(absX)
			ghostY.set(absY)
			const rect = toolbarRectRef.current
			const {
				visibleIds: curVisible,
				activeDrag: curDrag,
				step: st,
			} = stateRef.current
			if (!curDrag || curDrag.source !== 'tray') return
			const overAddZone = rect.height > 0 && absY <= rect.y + rect.height + 28
			const rawInsert =
				st > 0 ? Math.round((absX - rect.x) / st) : curVisible.length
			const hoverInsertIndex = Math.max(
				0,
				Math.min(curVisible.length, rawInsert),
			)
			if (
				curDrag.overAddZone !== overAddZone ||
				curDrag.hoverInsertIndex !== hoverInsertIndex
			) {
				setActiveDrag({
					...curDrag,
					overAddZone,
					hoverInsertIndex,
				})
			}
		},
		[ghostX, ghostY],
	)

	const handleTrayEndDrag = useCallback(() => {
		const {
			globalIds: curGlobal,
			visibleIds: curVisible,
			activeDrag: curDrag,
		} = stateRef.current
		ghostVisible.set(0)
		ghostScale.set(1)
		setActiveDrag(null)
		if (!curDrag || curDrag.source !== 'tray' || !curDrag.overAddZone) return
		const next = insertToolbarAction(
			curGlobal,
			curVisible,
			curDrag.actionId,
			curDrag.hoverInsertIndex,
		)
		setSettings({ multiSelectToolbarActions: next })
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
	}, [ghostScale, ghostVisible, setSettings])

	const handleButtonPress = useCallback((handler: MultiSelectActionHandler) => {
		handler.onPress()
	}, [])

	const handleResetDefaults = useCallback(() => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		setSettings({
			multiSelectToolbarActions: [...DEFAULT_MULTI_SELECT_TOOLBAR_ACTIONS],
		})
	}, [setSettings])

	const getShiftX = (idx: number): number => {
		if (!activeDrag) return 0
		if (activeDrag.source === 'toolbar') {
			if (activeDrag.overRemoveZone) return 0
			const { originIndex, hoverIndex } = activeDrag
			if (idx === originIndex) return 0
			if (originIndex < hoverIndex && idx > originIndex && idx <= hoverIndex) {
				return -step
			}
			if (originIndex > hoverIndex && idx >= hoverIndex && idx < originIndex) {
				return step
			}
			return 0
		}
		if (activeDrag.overAddZone) {
			return idx >= activeDrag.hoverInsertIndex ? step * 0.5 : -step * 0.15
		}
		return 0
	}

	const toolbarBottomLocalY = Math.max(
		btnHeight,
		toolbarRect.y + toolbarRect.height - overlayOrigin.y,
	)
	const isWideScreen = windowWidth >= 520
	const trayWidth = isWideScreen ? 360 : Math.max(260, windowWidth - 28)
	const trayColumns = isWideScreen ? 5 : 3
	const trayInnerWidth = trayWidth - 28
	const tileWidth = Math.floor(
		(trayInnerWidth - (trayColumns - 1) * 8) / trayColumns,
	)

	const isRemovingFromToolbar =
		activeDrag?.source === 'toolbar' && activeDrag.overRemoveZone
	const isAddingFromTray =
		activeDrag?.source === 'tray' && activeDrag.overAddZone

	const trayTitle = isRemovingFromToolbar
		? '松手移出工具栏'
		: isAddingFromTray
			? '松手添加到工具栏'
			: '自定义多选工具栏'
	const trayTitleColor = isRemovingFromToolbar
		? colors.error
		: isAddingFromTray
			? colors.primary
			: colors.onSurface

	return (
		<>
			<View
				ref={toolbarRef}
				collapsable={false}
				onLayout={measureToolbar}
				style={[
					styles.toolbarRow,
					{ gap: btnGap },
					isCustomizing && [
						styles.toolbarRowCustomizing,
						{
							borderColor: colors.primary,
							backgroundColor: Color(colors.primaryContainer)
								.alpha(0.28)
								.rgb()
								.string(),
						},
					],
				]}
			>
				{visibleIds.length === 0 ? (
					<Pressable
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
							setIsCustomizing(true)
							setIsEditGestureReady(true)
							measureToolbar()
							measureOverlay()
						}}
						onLongPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
							setIsCustomizing(true)
							setIsEditGestureReady(true)
							measureToolbar()
							measureOverlay()
						}}
						accessibilityRole='button'
						accessibilityLabel='添加多选工具栏按钮'
						style={[styles.toolbarBtn, { width: btnWidth, height: btnHeight }]}
					>
						<PaperIcon
							source='plus-circle-outline'
							size={iconSize}
							color={colors.primary}
						/>
					</Pressable>
				) : (
					visibleIds.map((actionId, idx) => {
						const handler = actions[actionId]
						if (!handler) return null
						return (
							<ToolbarActionButton
								key={actionId}
								actionId={actionId}
								index={idx}
								handler={handler}
								isCustomizing={isCustomizing}
								useInstantDrag={isEditGestureReady}
								isDraggedFromToolbar={
									activeDrag?.source === 'toolbar' &&
									activeDrag.actionId === actionId
								}
								shiftX={getShiftX(idx)}
								btnWidth={btnWidth}
								btnHeight={btnHeight}
								iconSize={iconSize}
								onStartDrag={handleToolbarStartDrag}
								onUpdateDrag={handleToolbarUpdateDrag}
								onEndDrag={handleToolbarEndDrag}
								onButtonPress={handleButtonPress}
							/>
						)
					})
				)}
				{isAddingFromTray && (
					<View
						pointerEvents='none'
						style={[
							styles.insertIndicator,
							{
								left: activeDrag.hoverInsertIndex * step - 1,
								height: btnHeight - 10,
								backgroundColor: colors.primary,
							},
						]}
					/>
				)}
			</View>

			{isCustomizing && (
				<Portal>
					<View
						ref={overlayRef}
						collapsable={false}
						onLayout={measureOverlay}
						pointerEvents='box-none'
						style={StyleSheet.absoluteFill}
					>
						<Pressable
							accessibilityLabel='关闭自定义多选工具栏'
							onPress={closeTray}
							style={[
								styles.backdrop,
								{
									top: toolbarBottomLocalY,
								},
							]}
						/>

						<Animated.View
							entering={FadeIn.duration(160)}
							exiting={FadeOut.duration(120)}
							style={[
								styles.trayCard,
								{
									top: toolbarBottomLocalY + 6,
									width: trayWidth,
									right: isWideScreen ? 14 : undefined,
									alignSelf: isWideScreen ? undefined : 'center',
									backgroundColor: colors.elevation.level3,
									borderColor: isRemovingFromToolbar
										? colors.error
										: isAddingFromTray
											? colors.primary
											: colors.outlineVariant,
								},
							]}
						>
							<View style={styles.trayHeader}>
								<View style={styles.trayHeaderText}>
									<Text
										variant='titleSmall'
										style={{ color: trayTitleColor, fontWeight: '600' }}
									>
										{trayTitle}
									</Text>
									<Text
										variant='labelSmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										拖至上方添加或排序，拖入下方移出
									</Text>
								</View>
								<View style={styles.trayHeaderActions}>
									<Pressable
										onPress={handleResetDefaults}
										hitSlop={6}
										style={styles.trayHeaderBtn}
									>
										<Text
											variant='labelMedium'
											style={{ color: colors.onSurfaceVariant }}
										>
											恢复默认
										</Text>
									</Pressable>
									<Pressable
										onPress={closeTray}
										hitSlop={6}
										style={[
											styles.trayDoneBtn,
											{ backgroundColor: colors.secondaryContainer },
										]}
									>
										<Text
											variant='labelMedium'
											style={{
												color: colors.onSecondaryContainer,
												fontWeight: '600',
											}}
										>
											完成
										</Text>
									</Pressable>
								</View>
							</View>

							<View style={styles.trayGrid}>
								{MULTI_SELECT_ACTION_CATALOG.map((meta) => {
									const isAvailable = Boolean(actions[meta.id])
									const isAlreadyAdded =
										isAvailable && visibleIds.includes(meta.id)
									return (
										<TrayActionTile
											key={meta.id}
											meta={meta}
											isAvailable={isAvailable}
											isAlreadyAdded={isAlreadyAdded}
											tileWidth={tileWidth}
											onStartTrayDrag={handleTrayStartDrag}
											onUpdateTrayDrag={handleTrayUpdateDrag}
											onEndTrayDrag={handleTrayEndDrag}
										/>
									)
								})}
							</View>
						</Animated.View>

						{activeDrag && (
							<DragGhost
								actionId={activeDrag.actionId}
								isRemoveState={isRemovingFromToolbar}
								ghostX={ghostX}
								ghostY={ghostY}
								ghostScale={ghostScale}
								ghostVisible={ghostVisible}
								overlayOriginX={overlayOriginXSV}
								overlayOriginY={overlayOriginYSV}
							/>
						)}
					</View>
				</Portal>
			)}
		</>
	)
})

const styles = StyleSheet.create({
	toolbarRow: {
		flexDirection: 'row',
		alignItems: 'center',
		position: 'relative',
		borderRadius: 12,
		borderWidth: 1,
		borderColor: 'transparent',
		paddingHorizontal: 1,
	},
	toolbarRowCustomizing: {
		borderWidth: 1,
	},
	toolbarBtn: {
		alignItems: 'center',
		justifyContent: 'center',
		borderRadius: 10,
	},
	insertIndicator: {
		position: 'absolute',
		width: 2.5,
		borderRadius: 2,
		top: 5,
	},
	backdrop: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		backgroundColor: 'rgba(0, 0, 0, 0.24)',
	},
	trayCard: {
		position: 'absolute',
		borderRadius: 18,
		borderWidth: 1,
		paddingHorizontal: 14,
		paddingVertical: 12,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 8 },
		shadowOpacity: 0.22,
		shadowRadius: 16,
		elevation: 8,
	},
	trayHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 12,
		gap: 8,
	},
	trayHeaderText: {
		flex: 1,
		gap: 2,
	},
	trayHeaderActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	trayHeaderBtn: {
		paddingHorizontal: 6,
		paddingVertical: 4,
	},
	trayDoneBtn: {
		paddingHorizontal: 12,
		paddingVertical: 5,
		borderRadius: 999,
	},
	trayGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		rowGap: 12,
	},
	trayTile: {
		alignItems: 'center',
		gap: 5,
	},
	trayIconPill: {
		width: 42,
		height: 42,
		borderRadius: 13,
		alignItems: 'center',
		justifyContent: 'center',
	},
	trayLabel: {
		fontSize: 11,
		textAlign: 'center',
	},
	dragGhost: {
		position: 'absolute',
		top: 0,
		left: 0,
		width: 44,
		height: 44,
		borderRadius: 14,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.28,
		shadowRadius: 10,
		elevation: 12,
	},
})
