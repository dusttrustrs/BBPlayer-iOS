import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Dialog, Icon, Portal, Text, useTheme } from 'react-native-paper'

import AnimatedModalOverlay from '@/components/common/AnimatedModalOverlay'
import Button from '@/components/common/Button'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import useAppStore from '@/hooks/stores/useAppStore'
import {
	cleanupUnusedCustomBackgroundFiles,
	pickImageFromAlbum,
	resolveCustomBackgroundUri,
	saveCustomBackgroundFile,
} from '@/lib/theme/customBackground'
import { extractTabBackgroundPrimaryColor } from '@/lib/theme/tabBackgroundColor'
import toast from '@/utils/toast'

import ImageCropModal from './ImageCropModal'

interface CustomBackgroundModalProps {
	visible: boolean
	onDismiss: () => void
}

type TabSlot = 'search' | 'library' | 'my'

const TAB_SLOTS: Array<{ key: TabSlot; label: string }> = [
	{ key: 'search', label: '搜索' },
	{ key: 'library', label: '音乐库' },
	{ key: 'my', label: '我的' },
]

export default function CustomBackgroundModal({
	visible,
	onDismiss,
}: CustomBackgroundModalProps) {
	const { colors } = useTheme()
	const settings = useAppStore((state) => state.settings)
	const setSettings = useAppStore((state) => state.setSettings)

	const [separateTabs, setSeparateTabs] = useState<boolean>(
		settings.customBackgroundSeparateTabs ?? true,
	)
	const [tabBgThemeColor, setTabBgThemeColor] = useState<boolean>(
		settings.enableTabBackgroundThemeColor ?? false,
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
		setSeparateTabs(settings.customBackgroundSeparateTabs ?? true)
		setTabBgThemeColor(settings.enableTabBackgroundThemeColor ?? false)
		setPickedSlots({ search: null, library: null, my: null })
		setClearedSlots({ search: false, library: false, my: false })
		setPickedUnified(null)
		setClearedUnified(false)
		setSaving(false)
		setPicking(false)
		setCropPending(null)
	}, [
		visible,
		settings.customBackgroundSeparateTabs,
		settings.enableTabBackgroundThemeColor,
	])

	const existingSlotUris: Record<TabSlot, string | null> = {
		search: resolveCustomBackgroundUri(settings.customBackgroundSearch),
		library: resolveCustomBackgroundUri(settings.customBackgroundLibrary),
		my: resolveCustomBackgroundUri(settings.customBackgroundMy),
	}
	const existingUnifiedUri = resolveCustomBackgroundUri(
		settings.customBackgroundSearch ??
			settings.customBackgroundLibrary ??
			settings.customBackgroundMy,
	)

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

		const switchChanged =
			tabBgThemeColor !== (settings.enableTabBackgroundThemeColor ?? false) ||
			separateTabs !== (settings.customBackgroundSeparateTabs ?? true)

		if (separateTabs) {
			const willHaveSearch = Boolean(
				pickedSlots.search ||
				(!clearedSlots.search && settings.customBackgroundSearch),
			)
			const willHaveLibrary = Boolean(
				pickedSlots.library ||
				(!clearedSlots.library && settings.customBackgroundLibrary),
			)
			const willHaveMy = Boolean(
				pickedSlots.my || (!clearedSlots.my && settings.customBackgroundMy),
			)
			const hasAnyCleared =
				clearedSlots.search || clearedSlots.library || clearedSlots.my

			if (!willHaveSearch && !willHaveLibrary && !willHaveMy) {
				if (hasAnyCleared || switchChanged) {
					setSettings({
						customBackgroundSeparateTabs: true,
						customBackgroundSearch: null,
						customBackgroundLibrary: null,
						customBackgroundMy: null,
						enableTabBackgroundThemeColor: tabBgThemeColor,
					})
					cleanupUnusedCustomBackgroundFiles([])
					toast.info('已清除自定义背景图片')
					onDismiss()
					return
				}
				toast.error('请选择至少一张背景图片')
				return
			}

			setSaving(true)
			try {
				const nextSearch = pickedSlots.search
					? await saveCustomBackgroundFile(pickedSlots.search, 'search')
					: clearedSlots.search
						? null
						: (settings.customBackgroundSearch ?? null)
				const nextLibrary = pickedSlots.library
					? await saveCustomBackgroundFile(pickedSlots.library, 'library')
					: clearedSlots.library
						? null
						: (settings.customBackgroundLibrary ?? null)
				const nextMy = pickedSlots.my
					? await saveCustomBackgroundFile(pickedSlots.my, 'my')
					: clearedSlots.my
						? null
						: (settings.customBackgroundMy ?? null)

				setSettings({
					customBackgroundSeparateTabs: true,
					customBackgroundSearch: nextSearch,
					customBackgroundLibrary: nextLibrary,
					customBackgroundMy: nextMy,
					enableTabBackgroundThemeColor: tabBgThemeColor,
				})
				cleanupUnusedCustomBackgroundFiles([nextSearch, nextLibrary, nextMy])
				if (tabBgThemeColor) {
					for (const file of [nextSearch, nextLibrary, nextMy]) {
						if (file) void extractTabBackgroundPrimaryColor(file)
					}
				}
				toast.success('自定义背景图片已生效')
				onDismiss()
			} catch {
				toast.error('保存背景图片失败，请重试')
			} finally {
				setSaving(false)
			}
		} else {
			const existingUnifiedFile =
				settings.customBackgroundSearch ??
				settings.customBackgroundLibrary ??
				settings.customBackgroundMy ??
				null
			const willHaveUnified = Boolean(
				pickedUnified || (!clearedUnified && existingUnifiedFile),
			)

			if (!willHaveUnified) {
				if (clearedUnified || switchChanged) {
					setSettings({
						customBackgroundSeparateTabs: false,
						customBackgroundSearch: null,
						customBackgroundLibrary: null,
						customBackgroundMy: null,
						enableTabBackgroundThemeColor: tabBgThemeColor,
					})
					cleanupUnusedCustomBackgroundFiles([])
					toast.info('已清除自定义背景图片')
					onDismiss()
					return
				}
				toast.error('请选择至少一张背景图片')
				return
			}

			setSaving(true)
			try {
				const unifiedFileName = pickedUnified
					? await saveCustomBackgroundFile(pickedUnified, 'unified')
					: existingUnifiedFile
				setSettings({
					customBackgroundSeparateTabs: false,
					customBackgroundSearch: unifiedFileName,
					customBackgroundLibrary: unifiedFileName,
					customBackgroundMy: unifiedFileName,
					enableTabBackgroundThemeColor: tabBgThemeColor,
				})
				cleanupUnusedCustomBackgroundFiles([unifiedFileName])
				if (tabBgThemeColor && unifiedFileName) {
					void extractTabBackgroundPrimaryColor(unifiedFileName)
				}
				toast.success('自定义背景图片已应用到全部主页')
				onDismiss()
			} catch {
				toast.error('保存背景图片失败，请重试')
			} finally {
				setSaving(false)
			}
		}
	}

	const unifiedDisplayUri =
		pickedUnified ?? (clearedUnified ? null : existingUnifiedUri)

	return (
		<>
			<Portal>
				<AnimatedModalOverlay
					visible={visible}
					onDismiss={() => {
						if (!saving) onDismiss()
					}}
				>
					<Dialog.Title>选择背景图片</Dialog.Title>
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
										独立主页背景
									</Text>
									<Text
										variant='bodySmall'
										style={[
											styles.switchDesc,
											{ color: colors.onSurfaceVariant },
										]}
									>
										分别为「搜索」、「音乐库」和「我的」设置不同的专属背景图；关闭后统一使用同一张背景图
									</Text>
								</View>
								<UniversalSwitch
									value={separateTabs}
									onValueChange={setSeparateTabs}
									testID='custom-bg-separate-switch'
								/>
							</View>

							<View style={styles.switchRow}>
								<View style={styles.switchTextWrap}>
									<Text
										variant='titleSmall'
										style={styles.switchTitle}
									>
										主页背景取色
									</Text>
									<Text
										variant='bodySmall'
										style={[
											styles.switchDesc,
											{ color: colors.onSurfaceVariant },
										]}
									>
										开启后，「搜索」、「音乐库」、「我的」及底部导航栏、悬浮播放器将自动提取当前页背景图的主色调作为主题色，其他界面仍保持自定义主题色
									</Text>
								</View>
								<UniversalSwitch
									value={tabBgThemeColor}
									onValueChange={setTabBgThemeColor}
									testID='custom-bg-theme-color-switch'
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
													accessibilityLabel={`选择${label}界面背景图片`}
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
										accessibilityLabel='选择全局主页背景图片'
										onPress={() => void handlePickUnified()}
										style={({ pressed }) => [
											styles.singlePickerBox,
											{
												backgroundColor: colors.elevation.level2,
												borderColor: unifiedDisplayUri
													? colors.primary
													: colors.outlineVariant,
												opacity: pressed ? 0.8 : 1,
											},
										]}
									>
										{unifiedDisplayUri ? (
											<>
												<Image
													source={{ uri: unifiedDisplayUri }}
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
											<Icon
												source='plus'
												size={30}
												color={colors.onSurfaceVariant}
											/>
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
				mode='background'
				title='裁剪背景图片'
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
		width: 128,
		height: 128,
		borderRadius: 16,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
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
