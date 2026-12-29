import { DownloadState } from '@bbplayer/orpheus'
import type { Icon as ExpoIcon } from '@expo/ui'
import Color from 'color'
import { memo, useEffect, useMemo, useRef } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import {
	GestureDetector,
	Touchable,
	usePanGesture,
} from 'react-native-gesture-handler'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated, { FadeInDown } from 'react-native-reanimated'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { MenuView } from '@/components/common/FunctionalMenu'
import UniversalCheckbox from '@/components/common/UniversalCheckbox'
import { EASING_EMPHASIZED_DECEL } from '@/constants/motion'
import useIsCurrentTrack from '@/hooks/player/useIsCurrentTrack'
import type { BatchSelectPaintMode } from '@/hooks/ui/useDragBatchSelect'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import type { BilibiliTrack } from '@/types/core/media'
import * as Haptics from '@/utils/haptics'
import { formatDurationToHHMMSS } from '@/utils/time'

export interface MultiPageSubRowMenuItem {
	title: string
	leadingIcon?: ReturnType<typeof ExpoIcon.select>
	onPress: () => void
	danger?: boolean
}

interface MultiPageSubRowProps {
	partNumber: number
	track: BilibiliTrack
	isLastPart: boolean
	downloadState?: DownloadState
	onPress: () => void
	onMenuPress?: () => void
	menuItems?: MultiPageSubRowMenuItem[]
	isBlocked?: boolean
	selectMode?: boolean
	isSelected?: boolean
	dimmed?: boolean
	onToggleSelect?: () => void
	onLongPressEnterSelect?: () => void
	batchRowIndex?: number
	onBatchSelectStart?: (
		rowIndex: number,
		absoluteY: number,
		options?: { mode?: BatchSelectPaintMode },
	) => void
	onBatchSelectUpdate?: (absoluteY: number) => void
	onBatchSelectEnd?: () => void
}

export const MultiPageSubRow = memo(function MultiPageSubRow({
	partNumber,
	track,
	isLastPart,
	downloadState,
	onPress,
	onMenuPress,
	menuItems,
	isBlocked = false,
	selectMode = false,
	isSelected = false,
	dimmed = false,
	onToggleSelect,
	onLongPressEnterSelect,
	batchRowIndex,
	onBatchSelectStart,
	onBatchSelectUpdate,
	onBatchSelectEnd,
}: MultiPageSubRowProps) {
	const { colors } = useTheme()
	const isCurrentTrack = useIsCurrentTrack(track.uniqueKey)
	const menuActions = useMenuActions(
		(menuItems ?? []).map(({ leadingIcon, danger, ...item }) => ({
			...item,
			image: leadingIcon,
			...(danger ? { attributes: { destructive: true } } : {}),
		})),
	)

	const hasBatchSelect =
		batchRowIndex !== undefined && Boolean(onBatchSelectStart)
	const batchHandlersRef = useRef({
		rowIndex: batchRowIndex ?? -1,
		onBatchSelectStart,
		onBatchSelectUpdate,
		onBatchSelectEnd,
	})
	useEffect(() => {
		batchHandlersRef.current = {
			rowIndex: batchRowIndex ?? -1,
			onBatchSelectStart,
			onBatchSelectUpdate,
			onBatchSelectEnd,
		}
	}, [batchRowIndex, onBatchSelectStart, onBatchSelectUpdate, onBatchSelectEnd])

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
			enabled: selectMode && hasBatchSelect && !dimmed,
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
		[selectMode, hasBatchSelect, dimmed],
	)
	const rowBatchPan = usePanGesture(rowBatchPanConfig)

	return (
		<GestureDetector gesture={rowBatchPan}>
			<Animated.View
				pointerEvents={dimmed ? 'none' : 'auto'}
				entering={FadeInDown.duration(200).easing(EASING_EMPHASIZED_DECEL)}
				style={[
					styles.wrapper,
					{
						backgroundColor: isSelected
							? Color(colors.primaryContainer).alpha(0.55).rgb().string()
							: isCurrentTrack && !isBlocked
								? Color(colors.primaryContainer).alpha(0.32).rgb().string()
								: Color(colors.surfaceVariant).alpha(0.3).rgb().string(),
						opacity: dimmed ? 0.45 : 1,
					},
				]}
			>
				<View
					pointerEvents='none'
					style={[
						styles.connectorRail,
						{
							backgroundColor: Color(colors.primary).alpha(0.45).rgb().string(),
							bottom: isLastPart ? 10 : 0,
							borderBottomLeftRadius: isLastPart ? 2 : 0,
							borderBottomRightRadius: isLastPart ? 2 : 0,
						},
					]}
				/>
				<View
					style={[styles.row, isBlocked && !selectMode && styles.blockedRow]}
				>
					<Pressable
						onPress={() => {
							if (
								didBatchDragRef.current ||
								Date.now() - lastBatchDragEndAtRef.current < 120
							) {
								return
							}
							if (selectMode) {
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
								onToggleSelect?.()
								return
							}
							onPress()
						}}
						onLongPress={
							!selectMode && onLongPressEnterSelect
								? () => {
										void Haptics.performHaptics(
											Haptics.AndroidHaptics.Long_Press,
										)
										onLongPressEnterSelect()
									}
								: undefined
						}
						delayLongPress={450}
						style={({ pressed }) => [
							styles.pressable,
							{ opacity: pressed ? 0.72 : 1 },
						]}
					>
						{selectMode && (
							<View
								pointerEvents='none'
								style={styles.checkboxWrap}
							>
								<UniversalCheckbox
									status={isSelected ? 'checked' : 'unchecked'}
								/>
							</View>
						)}
						<View
							style={[
								styles.partPill,
								{
									backgroundColor:
										isCurrentTrack && !isBlocked
											? colors.primary
											: Color(
													isBlocked ? colors.onSurfaceVariant : colors.primary,
												)
													.alpha(0.14)
													.rgb()
													.string(),
								},
							]}
						>
							<Text
								style={[
									styles.partPillText,
									{
										color: isBlocked
											? colors.onSurfaceVariant
											: isCurrentTrack
												? colors.onPrimary
												: colors.primary,
									},
								]}
							>
								P{partNumber}
							</Text>
						</View>

						<View style={styles.content}>
							<Text
								variant='bodySmall'
								numberOfLines={1}
								style={{
									color: isBlocked
										? colors.onSurfaceVariant
										: isCurrentTrack
											? colors.primary
											: colors.onSurface,
									fontWeight: isCurrentTrack && !isBlocked ? '700' : '500',
								}}
							>
								{track.title}
							</Text>
							<View style={styles.metaRow}>
								<Text
									variant='labelSmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									{track.duration ? formatDurationToHHMMSS(track.duration) : ''}
								</Text>
								{isBlocked && (
									<View
										style={[
											styles.blockedPill,
											{ backgroundColor: colors.surfaceVariant },
										]}
									>
										<Text
											style={[
												styles.blockedPillText,
												{ color: colors.onSurfaceVariant },
											]}
										>
											已屏蔽
										</Text>
									</View>
								)}
								{downloadState === DownloadState.COMPLETED && (
									<Icon
										source='check-circle-outline'
										size={12}
										color={colors.primary}
									/>
								)}
								{downloadState === DownloadState.FAILED && (
									<Icon
										source='alert-circle-outline'
										size={12}
										color={colors.error}
									/>
								)}
							</View>
						</View>
					</Pressable>

					{!selectMode &&
						(onMenuPress ? (
							<Pressable
								onPress={onMenuPress}
								hitSlop={6}
								style={({ pressed }) => [
									styles.menuButton,
									{ opacity: pressed ? 0.6 : 1 },
								]}
							>
								<Icon
									source='dots-vertical'
									size={18}
									color={colors.primary}
								/>
							</Pressable>
						) : menuItems && menuItems.length > 0 ? (
							<MenuView {...menuActions}>
								<Touchable
									androidRipple={{}}
									style={styles.menuButton}
								>
									<Icon
										source='dots-vertical'
										size={18}
										color={colors.primary}
									/>
								</Touchable>
							</MenuView>
						) : null)}
				</View>
			</Animated.View>
		</GestureDetector>
	)
})

export const MultiPageLoadingRow = memo(function MultiPageLoadingRow() {
	const { colors } = useTheme()
	return (
		<Animated.View
			entering={FadeInDown.duration(180).easing(EASING_EMPHASIZED_DECEL)}
			style={[
				styles.wrapper,
				styles.loadingRow,
				{
					backgroundColor: Color(colors.surfaceVariant)
						.alpha(0.24)
						.rgb()
						.string(),
				},
			]}
		>
			<View
				pointerEvents='none'
				style={[
					styles.connectorRail,
					{
						backgroundColor: Color(colors.primary).alpha(0.45).rgb().string(),
						bottom: 10,
					},
				]}
			/>
			<ActivityIndicator size='small' />
			<Text
				variant='bodySmall'
				style={{ color: colors.onSurfaceVariant }}
			>
				正在加载分 P 列表...
			</Text>
		</Animated.View>
	)
})

const styles = StyleSheet.create({
	wrapper: {
		position: 'relative',
		paddingLeft: 48,
	},
	connectorRail: {
		position: 'absolute',
		left: 34,
		top: 0,
		width: 2,
	},
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingRight: 8,
	},
	blockedRow: {
		opacity: 0.42,
	},
	pressable: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 9,
		paddingRight: 4,
		gap: 10,
	},
	checkboxWrap: {
		marginRight: -2,
	},
	partPill: {
		minWidth: 32,
		height: 22,
		borderRadius: 6,
		paddingHorizontal: 6,
		alignItems: 'center',
		justifyContent: 'center',
	},
	partPillText: {
		fontSize: 11,
		fontWeight: '700',
	},
	content: {
		flex: 1,
		gap: 2,
	},
	metaRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	blockedPill: {
		paddingHorizontal: 5,
		paddingVertical: 1,
		borderRadius: 4,
	},
	blockedPillText: {
		fontSize: 10,
		lineHeight: 13,
	},
	menuButton: {
		borderRadius: 999,
		padding: 8,
	},
	loadingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingVertical: 12,
		paddingRight: 16,
	},
})
