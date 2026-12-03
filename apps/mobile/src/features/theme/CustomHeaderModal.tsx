import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Dialog, Icon, Portal, Text, useTheme } from 'react-native-paper'

import AnimatedModalOverlay from '@/components/common/AnimatedModalOverlay'
import Button from '@/components/common/Button'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import useSkinStore from '@/hooks/stores/useSkinStore'
import {
	cleanupUnusedCustomHeaderFiles,
	pickImageFromAlbum,
	resolveCustomHeaderUri,
	saveCustomHeaderFile,
} from '@/lib/theme/customHeader'
import toast from '@/utils/toast'

import ImageCropModal from './ImageCropModal'

interface CustomHeaderModalProps {
	visible: boolean
	onDismiss: () => void
}

type TabSlot = 'search' | 'library' | 'my'

const TAB_SLOTS: Array<{ key: TabSlot; label: string }> = [
	{ key: 'search', label: '搜索' },
	{ key: 'library', label: '音乐库' },
	{ key: 'my', label: '我的' },
]

export default function CustomHeaderModal({
	visible,
	onDismiss,
}: CustomHeaderModalProps) {
	const { colors } = useTheme()
	const customHeaderSeparateTabs = useSkinStore(
		(state) => state.customHeaderSeparateTabs ?? false,
	)
	const customHeaderUnified = useSkinStore((state) => state.customHeaderUnified)
	const customHeaderSearch = useSkinStore((state) => state.customHeaderSearch)
	const customHeaderLibrary = useSkinStore((state) => state.customHeaderLibrary)
	const customHeaderMy = useSkinStore((state) => state.customHeaderMy)
	const setSkinSettings = useSkinStore((state) => state.setSkinSettings)

	const [separateTabs, setSeparateTabs] = useState<boolean>(
		customHeaderSeparateTabs,
	)
	const [pickedSlots, setPickedSlots] = useState<
		Record<TabSlot, string | null>
	>({
		search: null,
		library: null,
		my: null,
	})
	const [clearedSlots, setClearedSlots] = useState<Record<TabSlot, boolean>>({
		search: false,
		library: false,
		my: false,
	})
	const [pickedUnified, setPickedUnified] = useState<string | null>(null)
	const [clearedUnified, setClearedUnified] = useState(false)
	const [saving, setSaving] = useState(false)
	const [picking, setPicking] = useState(false)
	const [cropPending, setCropPending] = useState<{
		uri: string
		target: TabSlot | 'unified'
	} | null>(null)

	useEffect(() => {
		if (!visible) return
		setSeparateTabs(customHeaderSeparateTabs)
		setPickedSlots({ search: null, library: null, my: null })
		setClearedSlots({ search: false, library: false, my: false })
		setPickedUnified(null)
		setClearedUnified(false)
		setSaving(false)
		setPicking(false)
		setCropPending(null)
	}, [visible, customHeaderSeparateTabs])

	const existingSlotUris: Record<TabSlot, string | null> = {
		search: resolveCustomHeaderUri(customHeaderSearch),
		library: resolveCustomHeaderUri(customHeaderLibrary),
		my: resolveCustomHeaderUri(customHeaderMy),
	}
	const existingUnifiedUri = resolveCustomHeaderUri(customHeaderUnified)

	const handlePickSlot = async (slot: TabSlot) => {
		if (picking || saving) return
		setPicking(true)
		try {
			const uri = await pickImageFromAlbum()
			if (uri) {
				setCropPending({ uri, target: slot })
			}
		} catch {
			toast.error('从相册读取图片失败，请重试')
		} finally {
			setPicking(false)
		}
	}

	const handlePickUnified = async () => {
		if (picking || saving) return
		setPicking(true)
		try {
			const uri = await pickImageFromAlbum()
			if (uri) {
				setCropPending({ uri, target: 'unified' })
			}
		} catch {
			toast.error('从相册读取图片失败，请重试')
		} finally {
			setPicking(false)
		}
	}

	const handleCropConfirm = (croppedUri: string) => {
		if (!cropPending) return
		if (cropPending.target === 'unified') {
			setPickedUnified(croppedUri)
			setClearedUnified(false)
		} else {
			const slot = cropPending.target
			setPickedSlots((prev) => ({ ...prev, [slot]: croppedUri }))
			setClearedSlots((prev) => ({ ...prev, [slot]: false }))
		}
		setCropPending(null)
	}

	const handleConfirm = async () => {
		if (saving) return

		if (separateTabs) {
			const willHaveSearch = Boolean(
				pickedSlots.search || (!clearedSlots.search && customHeaderSearch),
			)
			const willHaveLibrary = Boolean(
				pickedSlots.library || (!clearedSlots.library && customHeaderLibrary),
			)
			const willHaveMy = Boolean(
				pickedSlots.my || (!clearedSlots.my && customHeaderMy),
			)

			if (!willHaveSearch && !willHaveLibrary && !willHaveMy) {
				setSkinSettings({
					customHeaderSeparateTabs: true,
					customHeaderSearch: null,
					customHeaderLibrary: null,
					customHeaderMy: null,
					headerSourceMode: 'skin',
				})
				cleanupUnusedCustomHeaderFiles([customHeaderUnified])
				toast.info('已清除自定义头图并恢复装扮默认头图')
				onDismiss()
				return
			}

			setSaving(true)
			try {
				const nextSearch = pickedSlots.search
					? await saveCustomHeaderFile(pickedSlots.search, 'search')
					: clearedSlots.search
						? null
						: customHeaderSearch
				const nextLibrary = pickedSlots.library
					? await saveCustomHeaderFile(pickedSlots.library, 'library')
					: clearedSlots.library
						? null
						: customHeaderLibrary
				const nextMy = pickedSlots.my
					? await saveCustomHeaderFile(pickedSlots.my, 'my')
					: clearedSlots.my
						? null
						: customHeaderMy

				setSkinSettings({
					customHeaderSeparateTabs: true,
					customHeaderSearch: nextSearch,
					customHeaderLibrary: nextLibrary,
					customHeaderMy: nextMy,
					headerSourceMode: 'custom',
				})
				cleanupUnusedCustomHeaderFiles([
					customHeaderUnified,
					nextSearch,
					nextLibrary,
					nextMy,
				])
				toast.success('独立主页自定义头图已生效')
				onDismiss()
			} catch {
				toast.error('保存头图失败，请重试')
			} finally {
				setSaving(false)
			}
		} else {
			const willHaveUnified = Boolean(
				pickedUnified || (!clearedUnified && customHeaderUnified),
			)

			if (!willHaveUnified) {
				if (clearedUnified && customHeaderUnified) {
					setSkinSettings({
						customHeaderSeparateTabs: false,
						customHeaderUnified: null,
						headerSourceMode: 'skin',
					})
					cleanupUnusedCustomHeaderFiles([
						customHeaderSearch,
						customHeaderLibrary,
						customHeaderMy,
					])
					toast.info('已清除自定义头图并恢复装扮默认头图')
					onDismiss()
					return
				}
				toast.error('请选择一张头图图片')
				return
			}

			setSaving(true)
			try {
				const nextUnified = pickedUnified
					? await saveCustomHeaderFile(pickedUnified, 'unified')
					: customHeaderUnified
				setSkinSettings({
					customHeaderSeparateTabs: false,
					customHeaderUnified: nextUnified,
					headerSourceMode: 'custom',
				})
				cleanupUnusedCustomHeaderFiles([
					nextUnified,
					customHeaderSearch,
					customHeaderLibrary,
					customHeaderMy,
				])
				toast.success('自定义头图已应用到全部主页')
				onDismiss()
			} catch {
				toast.error('保存头图失败，请重试')
			} finally {
				setSaving(false)
			}
		}
	}

	return (
		<>
			<Portal>
				<AnimatedModalOverlay
					visible={visible}
					onDismiss={() => {
						if (!saving) onDismiss()
					}}
				>
					<Dialog.Title>自定义头图</Dialog.Title>
					<Dialog.Content style={styles.contentWrapper}>
						<ScrollView
							showsVerticalScrollIndicator={false}
							bounces={false}
							contentContainerStyle={styles.content}
						>
							<View style={styles.switchRow}>
								<View style={styles.switchTextWrap}>
									<Text
										variant='titleSmall'
										style={styles.switchTitle}
									>
										独立主页头图
									</Text>
									<Text
										variant='bodySmall'
										style={[
											styles.switchDesc,
											{ color: colors.onSurfaceVariant },
										]}
									>
										开启后可为「搜索」、「音乐库」和「我的」上传不同的专属头图；关闭后全部主页统一使用同一张头图
									</Text>
								</View>
								<UniversalSwitch
									value={separateTabs}
									onValueChange={setSeparateTabs}
									testID='custom-header-separate-switch'
								/>
							</View>

							{separateTabs ? (
								<View style={styles.threeGrid}>
									{TAB_SLOTS.map(({ key, label }) => {
										const uri =
											pickedSlots[key] ??
											(clearedSlots[key] ? null : existingSlotUris[key])
										return (
											<View
												key={key}
												style={styles.slotColumn}
											>
												<Pressable
													accessibilityRole='button'
													accessibilityLabel={`选择${label}界面头图`}
													onPress={() => void handlePickSlot(key)}
													style={({ pressed }) => [
														styles.pickerBox,
														{
															backgroundColor: colors.elevation.level2,
															borderColor: uri
																? colors.primary
																: colors.outlineVariant,
															opacity: pressed ? 0.8 : 1,
														},
													]}
												>
													{uri ? (
														<>
															<Image
																source={{ uri }}
																style={StyleSheet.absoluteFill}
																contentFit='cover'
															/>
															<Pressable
																hitSlop={8}
																style={styles.clearBadge}
																onPress={(e) => {
																	e.stopPropagation()
																	setPickedSlots((prev) => ({
																		...prev,
																		[key]: null,
																	}))
																	setClearedSlots((prev) => ({
																		...prev,
																		[key]: true,
																	}))
																}}
															>
																<Icon
																	source='close'
																	size={14}
																	color='#FFFFFF'
																/>
															</Pressable>
														</>
													) : (
														<Icon
															source='plus'
															size={26}
															color={colors.onSurfaceVariant}
														/>
													)}
												</Pressable>
												<Text
													variant='bodyMedium'
													style={[
														styles.slotLabel,
														{ color: colors.onSurface },
													]}
												>
													{label}
												</Text>
											</View>
										)
									})}
								</View>
							) : (
								<View style={styles.singleContainer}>
									<Pressable
										accessibilityRole='button'
										accessibilityLabel='选择全局主页头图'
										onPress={() => void handlePickUnified()}
										style={({ pressed }) => [
											styles.singlePickerBox,
											{
												backgroundColor: colors.elevation.level2,
												borderColor:
													pickedUnified ||
													(!clearedUnified && existingUnifiedUri)
														? colors.primary
														: colors.outlineVariant,
												opacity: pressed ? 0.8 : 1,
											},
										]}
									>
										{pickedUnified ||
										(!clearedUnified && existingUnifiedUri) ? (
											<>
												<Image
													source={{
														uri:
															pickedUnified ??
															(clearedUnified
																? undefined
																: existingUnifiedUri) ??
															undefined,
													}}
													style={StyleSheet.absoluteFill}
													contentFit='cover'
												/>
												<Pressable
													hitSlop={8}
													style={styles.clearBadge}
													onPress={(e) => {
														e.stopPropagation()
														setPickedUnified(null)
														setClearedUnified(true)
													}}
												>
													<Icon
														source='close'
														size={14}
														color='#FFFFFF'
													/>
												</Pressable>
											</>
										) : (
											<View style={styles.emptyUploadHint}>
												<Icon
													source='image-plus'
													size={30}
													color={colors.onSurfaceVariant}
												/>
												<Text
													variant='bodySmall'
													style={{ color: colors.onSurfaceVariant }}
												>
													点击上传头图
												</Text>
											</View>
										)}
									</Pressable>
								</View>
							)}
						</ScrollView>
					</Dialog.Content>
					<Dialog.Actions style={styles.actions}>
						<Button
							mode='outlined'
							disabled={saving}
							onPress={onDismiss}
						>
							取消
						</Button>
						<Button
							mode='contained'
							loading={saving}
							disabled={saving}
							onPress={() => void handleConfirm()}
						>
							确认
						</Button>
					</Dialog.Actions>
				</AnimatedModalOverlay>
			</Portal>
			<ImageCropModal
				visible={cropPending !== null}
				imageUri={cropPending?.uri ?? null}
				mode='header'
				title='裁剪头图'
				onCancel={() => setCropPending(null)}
				onConfirm={handleCropConfirm}
			/>
		</>
	)
}

const styles = StyleSheet.create({
	contentWrapper: {
		flexShrink: 1,
	},
	content: {
		gap: 16,
		paddingTop: 4,
	},
	switchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	switchTextWrap: {
		flex: 1,
		gap: 4,
	},
	switchTitle: {
		fontWeight: '600',
	},
	switchDesc: {
		lineHeight: 18,
	},
	threeGrid: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		gap: 12,
		marginTop: 4,
	},
	slotColumn: {
		flex: 1,
		alignItems: 'center',
		gap: 8,
	},
	pickerBox: {
		width: '100%',
		aspectRatio: 1.05,
		borderRadius: 14,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	slotLabel: {
		fontWeight: '500',
		textAlign: 'center',
	},
	singleContainer: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 8,
	},
	singlePickerBox: {
		width: '100%',
		maxWidth: 280,
		height: 124,
		borderRadius: 16,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	emptyUploadHint: {
		alignItems: 'center',
		gap: 6,
	},
	clearBadge: {
		position: 'absolute',
		top: 6,
		right: 6,
		width: 22,
		height: 22,
		borderRadius: 11,
		backgroundColor: 'rgba(0,0,0,0.55)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	actions: {
		gap: 8,
	},
})
