import { memo, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { IconButton, Text, useTheme } from 'react-native-paper'
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated'

import { alert } from '@/components/modals/AlertModal'
import { EASING_EMPHASIZED_DECEL } from '@/constants/motion'
import { batchDownloadTracks } from '@/features/playlist/shared/batchDownloadTracks'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import { useModalStore } from '@/hooks/stores/useModalStore'
import type { BilibiliTrack } from '@/types/core/media'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

interface MultiPageSelectionBarProps {
	parts: BilibiliTrack[]
	selectedKeys: Set<string>
	scope: string
	blockedTrackKeys?: Set<string>
	onToggleSelectAll: () => void
	onInvertSelect?: () => void
	onClose: () => void
	onToggleBlockKeys?: (keys: string[]) => void
	onDeleteParts?: (parts: BilibiliTrack[]) => void
}

export const MultiPageSelectionBar = memo(function MultiPageSelectionBar({
	parts,
	selectedKeys,
	scope,
	blockedTrackKeys,
	onToggleSelectAll,
	onInvertSelect,
	onClose,
	onToggleBlockKeys,
	onDeleteParts,
}: MultiPageSelectionBarProps) {
	const { colors } = useTheme()
	const openModal = useModalStore((state) => state.open)
	const [busy, setBusy] = useState(false)

	const selectedParts = useMemo(
		() => parts.filter((part) => selectedKeys.has(part.uniqueKey)),
		[parts, selectedKeys],
	)
	const allSelected = parts.length > 0 && selectedParts.length === parts.length
	const allSelectedBlocked = useMemo(
		() =>
			Boolean(
				blockedTrackKeys &&
				selectedParts.length > 0 &&
				selectedParts.every((part) => blockedTrackKeys.has(part.uniqueKey)),
			),
		[blockedTrackKeys, selectedParts],
	)

	const handleDownload = async () => {
		if (selectedParts.length === 0) {
			toast.info('请先选择分 P')
			return
		}
		setBusy(true)
		try {
			const count = await batchDownloadTracks(selectedParts, { scope })
			if (count > 0) {
				onClose()
			}
		} finally {
			setBusy(false)
		}
	}

	const handleAddToLocalPlaylist = () => {
		if (selectedParts.length === 0) {
			toast.info('请先选择分 P')
			return
		}
		openModal('BatchAddTracksToLocalPlaylist', {
			payloads: selectedParts.map((track) => ({
				track: { ...track, artistId: track.artist?.id },
				artist: track.artist!,
			})),
		})
	}

	const handleAddToBilibiliFav = () => {
		if (selectedParts.length === 0) {
			toast.info('请先选择分 P')
			return
		}
		const bvids = Array.from(
			new Set(
				selectedParts.map((part) => part.bilibiliMetadata.bvid).filter(Boolean),
			),
		)
		if (bvids.length === 0) {
			toast.info('所选分 P 缺少视频信息')
			return
		}
		openModal('AddVideoToBilibiliFavorite', { bvids })
	}

	const handleDelete = () => {
		if (!onDeleteParts || selectedParts.length === 0) return
		alert(
			'移除分 P',
			`确定从播放列表移除选中的 ${selectedParts.length} 个分 P 吗？`,
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						onDeleteParts(selectedParts)
						onClose()
					},
				},
			],
			{ cancelable: true },
		)
	}

	return (
		<Animated.View
			entering={FadeInDown.duration(180).easing(EASING_EMPHASIZED_DECEL)}
			exiting={FadeOutUp.duration(140)}
			style={[
				styles.bar,
				{
					backgroundColor: colors.elevation.level2,
					borderBottomColor: colors.outlineVariant,
				},
			]}
		>
			<View style={styles.leftRow}>
				<IconButton
					icon='close'
					size={20}
					onPress={onClose}
					accessibilityLabel='退出分 P 多选'
					style={styles.iconBtn}
				/>
				<Text
					variant='labelLarge'
					numberOfLines={1}
					style={[styles.title, { color: colors.onSurface }]}
				>
					已选 {selectedParts.length}/{parts.length} 个分 P
				</Text>
			</View>

			<View style={styles.actionsRow}>
				<MultiSelectToolbar
					compact
					actions={{
						selectAll: {
							icon: allSelected
								? 'checkbox-multiple-blank-outline'
								: 'checkbox-multiple-marked-outline',
							active: allSelected,
							disabled: busy || parts.length === 0,
							accessibilityLabel: allSelected ? '取消全选分 P' : '全选分 P',
							onPress: () => {
								void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
								onToggleSelectAll()
							},
						},
						...(onInvertSelect
							? {
									invertSelect: {
										disabled: busy || parts.length === 0,
										onPress: () => {
											void Haptics.performHaptics(
												Haptics.AndroidHaptics.Clock_Tick,
											)
											onInvertSelect()
										},
									},
								}
							: {}),
						addToLocal: {
							disabled: busy || selectedParts.length === 0,
							accessibilityLabel: '添加到本地歌单',
							onPress: handleAddToLocalPlaylist,
						},
						addToBilibiliFav: {
							disabled: busy || selectedParts.length === 0,
							accessibilityLabel: '添加到 B 站收藏夹',
							onPress: handleAddToBilibiliFav,
						},
						download: {
							disabled: busy || selectedParts.length === 0,
							accessibilityLabel: '批量下载分 P',
							onPress: () => void handleDownload(),
						},
						...(onToggleBlockKeys
							? {
									hide: {
										icon: allSelectedBlocked
											? 'eye-outline'
											: 'eye-off-outline',
										active: allSelectedBlocked,
										disabled: busy || selectedParts.length === 0,
										accessibilityLabel: allSelectedBlocked
											? '取消屏蔽所选分 P'
											: '屏蔽所选分 P',
										onPress: () =>
											onToggleBlockKeys(
												selectedParts.map((part) => part.uniqueKey),
											),
									},
								}
							: {}),
						...(onDeleteParts
							? {
									delete: {
										disabled: busy || selectedParts.length === 0,
										accessibilityLabel: '移除所选分 P',
										onPress: handleDelete,
									},
								}
							: {}),
					}}
				/>
			</View>
		</Animated.View>
	)
})

const styles = StyleSheet.create({
	bar: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 4,
		paddingVertical: 4,
		borderBottomWidth: StyleSheet.hairlineWidth,
	},
	leftRow: {
		flexDirection: 'row',
		alignItems: 'center',
		flexShrink: 1,
		minWidth: 0,
	},
	title: {
		fontWeight: '600',
		flexShrink: 1,
	},
	actionsRow: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	iconBtn: {
		margin: 0,
	},
})
