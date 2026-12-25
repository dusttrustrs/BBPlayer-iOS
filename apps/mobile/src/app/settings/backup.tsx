import { exportBackupToDownloads } from '@bbplayer/native'
import {
	clearICloudBackupFolder,
	exportBackupToICloudFiles,
	importBackupFromICloudFiles,
	pickICloudBackupFolder,
	type ICloudBackupEntry,
	type ICloudBackupStatus,
} from '@bbplayer/orpheus'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import Color from 'color'
import * as Expo from 'expo'
import * as DocumentPicker from 'expo-document-picker'
import { Directory, File, Paths } from 'expo-file-system'
import { useRouter } from 'expo-router'
import * as Sharing from 'expo-sharing'
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import {
	Appbar,
	Icon,
	Text,
	TextInput,
	useTheme,
	type MD3Theme,
} from 'react-native-paper'
import Animated, {
	FadeIn,
	FadeInDown,
	FadeOutUp,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import Button from '@/components/common/Button'
import IconButton from '@/components/common/IconButton'
import { alert } from '@/components/modals/AlertModal'
import {
	EASING_EMPHASIZED_ACCEL,
	EASING_EMPHASIZED_DECEL,
	SPRING_SNAPPY,
} from '@/constants/motion'
import {
	useCloudBackupMutation,
	useCloudRestoreMutation,
	useDeleteICloudBackupMutation,
	useICloudBackupMutation,
	useICloudRestoreMutation,
	useTestWebDavConnectionMutation,
} from '@/hooks/mutations/backup'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import {
	iCloudBackupQueryKeys,
	normalizeWebDavBackupConfig,
	useICloudBackups,
	useICloudBackupStatus,
	useWebDavBackups,
} from '@/hooks/queries/backup'
import useAppStore from '@/hooks/stores/useAppStore'
import { createBackup } from '@/lib/backup/export'
import { restoreBackup, type RestoreBackupSummary } from '@/lib/backup/import'
import {
	createMobileWebDavClient,
	getStoredWebDavConfig,
	getWebDavPassword,
	saveWebDavConfig,
} from '@/lib/backup/webdav'
import type { WebDavEntry } from '@/lib/backup/webdav-client'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import log from '@/utils/log'
import toast from '@/utils/toast'

type Tone = 'primary' | 'secondary' | 'tertiary' | 'error' | 'neutral'

function resolveToneColors(colors: MD3Theme['colors'], tone: Tone) {
	switch (tone) {
		case 'primary':
			return {
				bg: colors.primaryContainer,
				fg: colors.onPrimaryContainer,
				dot: colors.primary,
			}
		case 'secondary':
			return {
				bg: colors.secondaryContainer,
				fg: colors.onSecondaryContainer,
				dot: colors.secondary,
			}
		case 'tertiary':
			return {
				bg: colors.tertiaryContainer,
				fg: colors.onTertiaryContainer,
				dot: colors.tertiary,
			}
		case 'error':
			return {
				bg: colors.errorContainer,
				fg: colors.onErrorContainer,
				dot: colors.error,
			}
		default:
			return {
				bg: colors.surfaceVariant,
				fg: colors.onSurfaceVariant,
				dot: colors.outline,
			}
	}
}

function StatusPill({
	label,
	tone,
	colors,
}: {
	label: string
	tone: Tone
	colors: MD3Theme['colors']
}) {
	const palette = resolveToneColors(colors, tone)
	return (
		<View style={[styles.statusPill, { backgroundColor: palette.bg }]}>
			<View style={[styles.statusDot, { backgroundColor: palette.dot }]} />
			<Text
				variant='labelSmall'
				style={[styles.statusPillText, { color: palette.fg }]}
			>
				{label}
			</Text>
		</View>
	)
}

function BackupSectionCard({
	icon,
	tone,
	title,
	subtitle,
	statusLabel,
	statusTone,
	delay = 0,
	colors,
	children,
}: {
	icon: string
	tone: Tone
	title: string
	subtitle: string
	statusLabel: string
	statusTone: Tone
	delay?: number
	colors: MD3Theme['colors']
	children: ReactNode
}) {
	const badgePalette = resolveToneColors(colors, tone)
	return (
		<Animated.View
			entering={FadeInDown.delay(delay)
				.duration(280)
				.easing(EASING_EMPHASIZED_DECEL)}
			style={[
				styles.sectionCard,
				{
					backgroundColor: colors.elevation.level1,
					borderColor: Color(colors.outlineVariant).alpha(0.55).rgb().string(),
				},
			]}
		>
			<View style={styles.sectionHeader}>
				<View style={[styles.iconBadge, { backgroundColor: badgePalette.bg }]}>
					<Icon
						source={icon}
						size={20}
						color={badgePalette.fg}
					/>
				</View>
				<View style={styles.sectionHeaderText}>
					<Text
						variant='titleMedium'
						style={[styles.sectionTitle, { color: colors.onSurface }]}
					>
						{title}
					</Text>
					<Text
						variant='bodySmall'
						style={{ color: colors.onSurfaceVariant }}
					>
						{subtitle}
					</Text>
				</View>
				<StatusPill
					label={statusLabel}
					tone={statusTone}
					colors={colors}
				/>
			</View>
			<View style={styles.sectionBody}>{children}</View>
		</Animated.View>
	)
}

function SubPanel({
	colors,
	children,
}: {
	colors: MD3Theme['colors']
	children: ReactNode
}) {
	return (
		<View
			style={[
				styles.subPanel,
				{
					backgroundColor: colors.elevation.level2,
					borderColor: Color(colors.outlineVariant).alpha(0.35).rgb().string(),
				},
			]}
		>
			{children}
		</View>
	)
}

function BackupEntryRow({
	icon,
	title,
	description,
	colors,
	right,
	isLast,
}: {
	icon: string
	title: string
	description: string
	colors: MD3Theme['colors']
	right: ReactNode
	isLast: boolean
}) {
	return (
		<View
			style={[
				styles.entryRow,
				!isLast && {
					borderBottomWidth: StyleSheet.hairlineWidth,
					borderBottomColor: Color(colors.outlineVariant)
						.alpha(0.55)
						.rgb()
						.string(),
				},
			]}
		>
			<View
				style={[
					styles.entryIconWrap,
					{
						backgroundColor: Color(colors.primary).alpha(0.1).rgb().string(),
					},
				]}
			>
				<Icon
					source={icon}
					size={18}
					color={colors.primary}
				/>
			</View>
			<View style={styles.entryInfo}>
				<Text
					variant='bodyMedium'
					numberOfLines={1}
					style={[styles.entryTitle, { color: colors.onSurface }]}
				>
					{title}
				</Text>
				<Text
					variant='bodySmall'
					numberOfLines={1}
					style={{ color: colors.onSurfaceVariant }}
				>
					{description}
				</Text>
			</View>
			<View style={styles.entryActions}>{right}</View>
		</View>
	)
}

export default function BackupSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const isBBPlayerLoggedIn = useAppStore((state) =>
		Boolean(state.bbplayerToken),
	)
	const [initialConfig] = useState(getStoredWebDavConfig)
	const didInitialRefresh = useRef(false)

	const [baseUrl, setBaseUrl] = useState(initialConfig?.baseUrl ?? '')
	const [username, setUsername] = useState(initialConfig?.username ?? '')
	const [password, setPassword] = useState('')
	const [directory, setDirectory] = useState(
		initialConfig?.directory ?? '/BBPlayer',
	)
	const [isWebDavConfigExpanded, setIsWebDavConfigExpanded] = useState(
		!initialConfig?.baseUrl,
	)
	const webDavChevronRotation = useSharedValue(
		!initialConfig?.baseUrl ? 180 : 0,
	)
	const [isExporting, setIsExporting] = useState(false)
	const [isImporting, setIsImporting] = useState(false)
	const [isPickingICloudFolder, setIsPickingICloudFolder] = useState(false)
	const [isExportingICloudFile, setIsExportingICloudFile] = useState(false)
	const [isImportingICloudFile, setIsImportingICloudFile] = useState(false)
	const isExportingRef = useRef(false)
	const isImportingRef = useRef(false)
	const isExportingICloudFileRef = useRef(false)
	const isImportingICloudFileRef = useRef(false)
	const isPasswordEditedRef = useRef(false)

	useEffect(() => {
		webDavChevronRotation.set(
			withSpring(isWebDavConfigExpanded ? 180 : 0, SPRING_SNAPPY),
		)
	}, [isWebDavConfigExpanded, webDavChevronRotation])

	const webDavChevronStyle = useAnimatedStyle(() => ({
		transform: [{ rotate: `${webDavChevronRotation.value}deg` }],
	}))

	const currentConfig = useCallback(
		() => normalizeWebDavBackupConfig({ baseUrl, username, directory }),
		[baseUrl, directory, username],
	)

	const {
		data: iCloudStatus,
		isFetching: isLoadingICloudStatus,
		refetch: refetchICloudStatus,
	} = useICloudBackupStatus()
	const {
		data: iCloudEntries,
		isFetching: isRefreshingICloud,
		refetch: refetchICloudBackups,
	} = useICloudBackups(Boolean(iCloudStatus?.available))
	const iCloudBackupMutation = useICloudBackupMutation()
	const iCloudRestoreMutation = useICloudRestoreMutation(showRestartPrompt)
	const deleteICloudBackupMutation = useDeleteICloudBackupMutation()

	const {
		data: entries,
		isFetching: isRefreshing,
		refetch: refetchBackups,
	} = useWebDavBackups(currentConfig(), password)
	const testConnectionMutation = useTestWebDavConnectionMutation()
	const cloudBackupMutation = useCloudBackupMutation()
	const cloudRestoreMutation = useCloudRestoreMutation(showRestartPrompt)

	useEffect(() => {
		if (!initialConfig || didInitialRefresh.current) return
		didInitialRefresh.current = true
		void refetchBackups({ throwOnError: true }).catch((error) =>
			toastAndLogError('读取云端备份失败', error, 'UI.Settings.Backup'),
		)
	}, [initialConfig, refetchBackups])

	useEffect(() => {
		void getWebDavPassword().then((savedPassword) => {
			if (!isPasswordEditedRef.current) {
				const value = savedPassword ?? ''
				setPassword(value)
			}
		})
	}, [])

	const handlePickICloudFolder = async () => {
		if (isPickingICloudFolder) return
		setIsPickingICloudFolder(true)
		const backupLog = log.extend('UI.Settings.Backup')
		try {
			backupLog.info('开始选择 iCloud 目录', {
				bundleId: iCloudStatus?.bundleId ?? null,
				entitlementAppId: iCloudStatus?.entitlementAppId ?? null,
				folderPickerBlockedReason:
					iCloudStatus?.folderPickerBlockedReason ?? null,
			})
			const result = await pickICloudBackupFolder()
			backupLog.info('选择 iCloud 目录返回', result)
			if (!result.selected) {
				if (iCloudStatus?.folderPickerBlockedReason) {
					backupLog.warning(
						`当前签名状态受限（${iCloudStatus.folderPickerBlockedReason}），目录选择器未返回有效目录`,
					)
				}
				return
			}
			queryClient.setQueryData<ICloudBackupStatus>(
				iCloudBackupQueryKeys.status(),
				(prev) => ({
					available: true,
					mode: result.mode ?? 'folder',
					directoryName:
						result.directoryName ?? prev?.directoryName ?? 'iCloud 目录',
					hasUbiquityContainer: prev?.hasUbiquityContainer ?? false,
					bundleId: prev?.bundleId ?? null,
					entitlementAppId: prev?.entitlementAppId ?? null,
					folderPickerBlockedReason: prev?.folderPickerBlockedReason ?? null,
				}),
			)
			const statusRes = await refetchICloudStatus()
			if (statusRes.data && !statusRes.data.available) {
				toast.error('已选择目录，但未能保留目录访问权限，请重新选择')
				return
			}
			await queryClient.invalidateQueries({
				queryKey: iCloudBackupQueryKeys.entries(),
			})
			toast.success(
				result.directoryName
					? `已关联 iCloud 目录：${result.directoryName}`
					: '已关联 iCloud 备份目录',
			)
		} catch (error) {
			toastAndLogError('选择 iCloud 目录失败', error, 'UI.Settings.Backup')
		} finally {
			setIsPickingICloudFolder(false)
		}
	}

	const handleExportBackupToICloudFiles = async () => {
		if (isExportingICloudFileRef.current) return
		isExportingICloudFileRef.current = true
		setIsExportingICloudFile(true)
		try {
			const uri = await createBackup()
			const timestamp = new Date()
				.toISOString()
				.replaceAll(':', '-')
				.replace('.', '-')
			const fileName = `backup-${timestamp}.bbplayer`
			const result = await exportBackupToICloudFiles(uri, fileName)
			if (result.exported) {
				toast.success('备份已保存到 iCloud 云盘')
			}
		} catch (error) {
			toastAndLogError('保存到 iCloud 云盘失败', error, 'UI.Settings.Backup')
		} finally {
			setIsExportingICloudFile(false)
			isExportingICloudFileRef.current = false
		}
	}

	const handleImportBackupFromICloudFiles = async () => {
		if (!isBBPlayerLoggedIn || isImportingICloudFileRef.current) return
		isImportingICloudFileRef.current = true
		setIsImportingICloudFile(true)
		let tempUri: string | null = null
		try {
			const result = await importBackupFromICloudFiles()
			if (!result.imported || !result.localUri) return
			tempUri = result.localUri
			const summary = await restoreBackup(result.localUri)
			showRestartPrompt(summary)
		} catch (error) {
			toastAndLogError('从 iCloud 云盘恢复失败', error, 'UI.Settings.Backup')
		} finally {
			if (tempUri) {
				try {
					new File(tempUri).delete()
				} catch {
					// ignore temp file cleanup errors
				}
			}
			setIsImportingICloudFile(false)
			isImportingICloudFileRef.current = false
		}
	}

	const handleClearICloudFolder = () => {
		alert('断开 iCloud 目录', '断开后不会删除已有备份文件，确定继续吗？', [
			{ text: '取消' },
			{
				text: '断开',
				onPress: () => {
					clearICloudBackupFolder()
					queryClient.removeQueries({
						queryKey: iCloudBackupQueryKeys.entries(),
					})
					void refetchICloudStatus()
					toast.success('已断开 iCloud 备份目录')
				},
			},
		])
	}

	const handleRefreshICloudBackups = async () => {
		try {
			await refetchICloudBackups({ throwOnError: true })
			toast.success('iCloud 备份列表已刷新')
		} catch (error) {
			toastAndLogError('读取 iCloud 备份失败', error, 'UI.Settings.Backup')
		}
	}

	const handleSaveConfig = async () => {
		try {
			const config = currentConfig()
			await createMobileWebDavClient(config, password)
			await saveWebDavConfig(config, password || undefined)
			setIsWebDavConfigExpanded(false)
			toast.success('WebDAV 配置已保存')
		} catch (error) {
			toastAndLogError('保存 WebDAV 配置失败', error, 'UI.Settings.Backup')
		}
	}

	const handleRefreshBackups = async () => {
		try {
			await refetchBackups({ throwOnError: true })
			toast.success('云端备份列表已刷新')
		} catch (error) {
			toastAndLogError('读取云端备份失败', error, 'UI.Settings.Backup')
		}
	}

	const handleLocalExport = async () => {
		if (isExportingRef.current) return
		isExportingRef.current = true
		setIsExporting(true)
		try {
			const uri = await createBackup()
			const timestamp = new Date()
				.toISOString()
				.replaceAll(':', '-')
				.replace('.', '-')
			const fileName = `backup-${timestamp}.bbplayer`
			if (Platform.OS === 'ios') {
				const cacheDir = new Directory(Paths.cache)
				try {
					for (const entry of cacheDir.list()) {
						if (
							entry instanceof File &&
							(entry.name.startsWith('bbplayer-backup-') ||
								entry.name.startsWith('backup-')) &&
							(entry.name.endsWith('.zip') || entry.name.endsWith('.bbplayer'))
						) {
							entry.delete()
						}
					}
				} catch {
					// ignore cleanup errors
				}
				const sourceFile = new File(uri)
				const exportFile = new File(cacheDir, fileName)
				if (exportFile.exists) {
					exportFile.delete()
				}
				await sourceFile.copy(exportFile)

				const canShare = await Sharing.isAvailableAsync()
				if (!canShare) {
					throw new Error('当前设备不支持系统文件分享导出')
				}
				await Sharing.shareAsync(exportFile.uri, {
					mimeType: 'application/octet-stream',
					UTI: 'public.data',
					dialogTitle: '导出 BBPlayer 备份文件',
				})
				toast.success('已生成 .bbplayer 备份文件，可通过“存储到文件”保存')
			} else {
				const downloadsUri = exportBackupToDownloads(
					uri,
					fileName,
					'application/octet-stream',
				)
				if (!downloadsUri) throw new Error('无法写入文件')
				toast.success('已导出到下载目录/bbplayer-backup')
			}
		} catch (error) {
			toastAndLogError('导出失败', error, 'UI.Settings.Backup')
		} finally {
			setIsExporting(false)
			isExportingRef.current = false
		}
	}

	const handleLocalImport = async () => {
		if (!isBBPlayerLoggedIn || isImportingRef.current) return
		isImportingRef.current = true
		setIsImporting(true)
		let pickedCacheUri: string | null = null
		try {
			const result = await DocumentPicker.getDocumentAsync({
				copyToCacheDirectory: true,
			})
			const file = result.canceled ? undefined : result.assets?.[0]
			if (!file) return
			pickedCacheUri = file.uri
			const summary = await restoreBackup(file.uri)
			showRestartPrompt(summary)
		} catch (error) {
			toastAndLogError('导入失败', error, 'UI.Settings.Backup')
		} finally {
			if (pickedCacheUri) {
				try {
					new File(pickedCacheUri).delete()
				} catch {
					// ignore temp file cleanup errors
				}
			}
			setIsImporting(false)
			isImportingRef.current = false
		}
	}

	const [iCloudTab, setICloudTab] = useState<'manual' | 'auto'>('manual')

	const iCloudSwipeGesture = useMemo(
		() =>
			Gesture.Pan()
				.hitSlop({ left: -40 })
				.activeOffsetX([-24, 24])
				.failOffsetY([-16, 16])
				.onEnd((event) => {
					if (
						iCloudTab === 'manual' &&
						(event.translationX < -36 || event.velocityX < -300)
					) {
						scheduleOnRN(setICloudTab, 'auto')
					} else if (
						iCloudTab === 'auto' &&
						(event.translationX > 36 || event.velocityX > 300)
					) {
						scheduleOnRN(setICloudTab, 'manual')
					}
				}),
		[iCloudTab],
	)

	const iCloudStatusBadge: { label: string; tone: Tone } = isLoadingICloudStatus
		? { label: '检测中', tone: 'neutral' }
		: iCloudStatus?.available
			? { label: '已绑定', tone: 'primary' }
			: { label: '未绑定', tone: 'neutral' }

	const iCloudAutoStatusBadge: { label: string; tone: Tone } =
		isLoadingICloudStatus
			? { label: '检测中', tone: 'neutral' }
			: iCloudStatus?.folderPickerBlockedReason
				? { label: '签名受限', tone: 'error' }
				: iCloudStatus?.available
					? { label: '已关联目录', tone: 'primary' }
					: { label: '检测通过', tone: 'primary' }

	const webDavConfigured = Boolean(baseUrl.trim())
	const roundedInputOutline = { borderRadius: 12 }

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='数据与备份' />
			</Appbar.Header>
			<ScrollView
				style={styles.scrollView}
				contentContainerStyle={[
					styles.scrollContent,
					{ paddingBottom: insets.bottom + (haveTrack ? 110 : 40) },
				]}
				showsVerticalScrollIndicator={false}
			>
				{!isBBPlayerLoggedIn && (
					<Animated.View
						entering={FadeInDown.duration(220).easing(EASING_EMPHASIZED_DECEL)}
						style={[
							styles.loginBanner,
							{
								backgroundColor: colors.secondaryContainer,
								borderColor: Color(colors.outlineVariant)
									.alpha(0.3)
									.rgb()
									.string(),
							},
						]}
					>
						<Icon
							source='account-alert-outline'
							size={20}
							color={colors.onSecondaryContainer}
						/>
						<Text
							variant='bodySmall'
							style={[
								styles.loginBannerText,
								{ color: colors.onSecondaryContainer },
							]}
						>
							导入或恢复备份前需先登录 BBPlayer 账号
						</Text>
						<Button
							mode='text'
							compact
							textColor={colors.onSecondaryContainer}
							onPress={() =>
								router.push('/settings/account?returnTo=/settings/backup')
							}
						>
							去登录
						</Button>
					</Animated.View>
				)}

				{/* 1. 本地备份 */}
				<BackupSectionCard
					icon='folder-zip-outline'
					tone='primary'
					title='本地备份'
					subtitle='导出或导入 .bbplayer 格式完整备份文件'
					statusLabel='随时可用'
					statusTone='primary'
					delay={0}
					colors={colors}
				>
					<View style={styles.equalButtonRow}>
						<Button
							mode='contained-tonal'
							icon='export-variant'
							loading={isExporting}
							disabled={isExporting}
							onPress={() => void handleLocalExport()}
							style={styles.flexButton}
						>
							导出数据
						</Button>
						<Button
							mode='outlined'
							icon='import'
							loading={isImporting}
							disabled={isImporting || !isBBPlayerLoggedIn}
							onPress={() => void handleLocalImport()}
							style={styles.flexButton}
						>
							导入数据
						</Button>
					</View>
				</BackupSectionCard>

				{/* 2. iCloud 备份 (iOS) */}
				{Platform.OS === 'ios' && (
					<BackupSectionCard
						icon='cloud-sync-outline'
						tone='secondary'
						title='iCloud 备份'
						subtitle='支持免重签手动存取与目录关联自动备份'
						statusLabel={iCloudStatusBadge.label}
						statusTone={iCloudStatusBadge.tone}
						delay={60}
						colors={colors}
					>
						<View style={styles.iCloudSegmentedWrap}>
							<SegmentedControl
								selectedIndex={iCloudTab === 'manual' ? 0 : 1}
								onChange={(event) => {
									const idx = event.nativeEvent.selectedSegmentIndex
									setICloudTab(idx === 0 ? 'manual' : 'auto')
								}}
								values={['手动备份', '自动备份']}
							/>
						</View>

						<GestureDetector gesture={iCloudSwipeGesture}>
							<Animated.View
								key={iCloudTab}
								entering={FadeIn.duration(180)}
							>
								{iCloudTab === 'manual' ? (
									<SubPanel colors={colors}>
										<View style={styles.subPanelHeader}>
											<View style={styles.subPanelTitleRow}>
												<Icon
													source='file-export-outline'
													size={18}
													color={colors.primary}
												/>
												<Text
													variant='titleSmall'
													style={[
														styles.subPanelTitle,
														{ color: colors.onSurface },
													]}
												>
													手动备份
												</Text>
											</View>
											<StatusPill
												label='免重签可用'
												tone='primary'
												colors={colors}
											/>
										</View>
										<Text
											variant='bodySmall'
											style={[
												styles.subPanelDescription,
												{ color: colors.onSurfaceVariant },
											]}
										>
											通过系统文件选择器直接读写 iCloud 云盘，不受签名与 App ID
											限制
										</Text>
										<View style={styles.equalButtonRow}>
											<Button
												mode='contained-tonal'
												icon='cloud-upload-outline'
												compact
												loading={isExportingICloudFile}
												disabled={
													isExportingICloudFile || isImportingICloudFile
												}
												onPress={() => void handleExportBackupToICloudFiles()}
												style={styles.flexButton}
												labelStyle={styles.compactButtonLabel}
											>
												保存到 iCloud
											</Button>
											<Button
												mode='outlined'
												icon='cloud-download-outline'
												compact
												loading={isImportingICloudFile}
												disabled={
													isExportingICloudFile ||
													isImportingICloudFile ||
													!isBBPlayerLoggedIn
												}
												onPress={() => void handleImportBackupFromICloudFiles()}
												style={styles.flexButton}
												labelStyle={styles.compactButtonLabel}
											>
												从 iCloud 恢复
											</Button>
										</View>
									</SubPanel>
								) : (
									<SubPanel colors={colors}>
										<View style={styles.subPanelHeader}>
											<View style={styles.subPanelTitleRow}>
												<Icon
													source='folder-sync-outline'
													size={18}
													color={colors.secondary}
												/>
												<Text
													variant='titleSmall'
													style={[
														styles.subPanelTitle,
														{ color: colors.onSurface },
													]}
												>
													自动备份
												</Text>
											</View>
											<StatusPill
												label={iCloudAutoStatusBadge.label}
												tone={iCloudAutoStatusBadge.tone}
												colors={colors}
											/>
										</View>

										{/* 自签名包名与 App ID 检测结果 */}
										{isLoadingICloudStatus ? (
											<View
												style={[
													styles.diagnosticBox,
													{ backgroundColor: colors.surfaceVariant },
												]}
											>
												<Icon
													source='shield-search'
													size={18}
													color={colors.onSurfaceVariant}
												/>
												<View style={styles.diagnosticTextWrap}>
													<Text
														variant='labelMedium'
														style={[
															styles.diagnosticTitle,
															{ color: colors.onSurface },
														]}
													>
														正在检测自签名包名与 App ID
													</Text>
													<Text
														variant='bodySmall'
														style={{ color: colors.onSurfaceVariant }}
													>
														正在核对当前安装包的 Bundle ID 与描述文件权限…
													</Text>
												</View>
											</View>
										) : iCloudStatus?.folderPickerBlockedReason ? (
											<View
												style={[
													styles.diagnosticBox,
													{ backgroundColor: colors.errorContainer },
												]}
											>
												<Icon
													source='alert-circle-outline'
													size={18}
													color={colors.onErrorContainer}
												/>
												<View style={styles.diagnosticTextWrap}>
													<Text
														variant='labelMedium'
														style={[
															styles.diagnosticTitle,
															{ color: colors.onErrorContainer },
														]}
													>
														{iCloudStatus.folderPickerBlockedReason ===
														'bundle_id_mismatch'
															? '检测到自签包名与 App ID 不一致'
															: '检测到安装包缺少匹配的 App ID 权限'}
													</Text>
													<Text
														variant='bodySmall'
														style={[
															styles.diagnosticBody,
															{ color: colors.onErrorContainer },
														]}
													>
														{iCloudStatus.folderPickerBlockedReason ===
														'bundle_id_mismatch'
															? `当前包名：${iCloudStatus.bundleId ?? '未知'}\n描述文件 App ID：${iCloudStatus.entitlementAppId ?? '未知'}\niOS 会拒绝目录授权，重签时请将 Bundle ID 改为一致值，或改用「手动备份」。`
															: `当前包名：${iCloudStatus.bundleId ?? '未知'}\n未检测到匹配的 App ID 权限，目录选择器可能无法授权，建议使用「手动备份」。`}
													</Text>
												</View>
											</View>
										) : (
											<View
												style={[
													styles.diagnosticBox,
													{
														backgroundColor: Color(colors.primary)
															.alpha(0.1)
															.rgb()
															.string(),
													},
												]}
											>
												<Icon
													source='check-circle-outline'
													size={18}
													color={colors.primary}
												/>
												<View style={styles.diagnosticTextWrap}>
													<Text
														variant='labelMedium'
														style={[
															styles.diagnosticTitle,
															{ color: colors.primary },
														]}
													>
														自签名包名与 App ID 检测通过
													</Text>
													<Text
														variant='bodySmall'
														style={[
															styles.diagnosticBody,
															{ color: colors.onSurfaceVariant },
														]}
													>
														{iCloudStatus?.bundleId
															? `当前包名：${iCloudStatus.bundleId}，可正常绑定目录`
															: '当前环境支持绑定 iCloud 云盘目录进行自动备份'}
													</Text>
												</View>
											</View>
										)}

										{iCloudStatus?.available ? (
											<>
												<View
													style={[
														styles.boundFolderBox,
														{
															backgroundColor: Color(colors.primary)
																.alpha(0.06)
																.rgb()
																.string(),
														},
													]}
												>
													<Icon
														source='folder-check-outline'
														size={20}
														color={colors.primary}
													/>
													<View style={styles.boundFolderText}>
														<Text
															variant='bodyMedium'
															style={[
																styles.boundFolderTitle,
																{ color: colors.onSurface },
															]}
														>
															{iCloudStatus.directoryName ?? 'iCloud 备份目录'}
														</Text>
														<Text
															variant='bodySmall'
															style={{ color: colors.onSurfaceVariant }}
														>
															{iCloudStatus.mode === 'container'
																? '已连接应用 iCloud 容器，可更换为自定义目录'
																: '已关联自定义 iCloud 云盘目录'}
														</Text>
													</View>
												</View>
												<View style={styles.equalButtonRow}>
													<Button
														mode='outlined'
														icon='folder-edit-outline'
														compact
														loading={isPickingICloudFolder}
														disabled={isPickingICloudFolder}
														onPress={() => void handlePickICloudFolder()}
														style={styles.flexButton}
													>
														更换文件夹
													</Button>
													{iCloudStatus.mode === 'folder' && (
														<Button
															mode='text'
															compact
															textColor={colors.error}
															onPress={handleClearICloudFolder}
														>
															断开
														</Button>
													)}
												</View>
												<Button
													mode='contained'
													icon='cloud-upload'
													loading={iCloudBackupMutation.isPending}
													disabled={iCloudBackupMutation.isPending}
													onPress={() => iCloudBackupMutation.mutate()}
												>
													立即备份到 iCloud
												</Button>
											</>
										) : (
											<Button
												mode='contained-tonal'
												icon='folder-plus-outline'
												loading={isPickingICloudFolder}
												disabled={isPickingICloudFolder}
												onPress={() => void handlePickICloudFolder()}
											>
												选择文件夹
											</Button>
										)}

										<View
											style={[
												styles.innerDivider,
												{
													backgroundColor: Color(colors.outlineVariant)
														.alpha(0.45)
														.rgb()
														.string(),
												},
											]}
										/>

										<View style={styles.listHeader}>
											<Text
												variant='labelLarge'
												style={{ color: colors.onSurface }}
											>
												iCloud 备份记录
											</Text>
											<IconButton
												icon='refresh'
												size={18}
												loading={isRefreshingICloud}
												disabled={
													!iCloudStatus?.available || isRefreshingICloud
												}
												onPress={() => void handleRefreshICloudBackups()}
												style={styles.refreshIconButton}
											/>
										</View>
										{!iCloudStatus?.available ? (
											<Text
												variant='bodySmall'
												style={{ color: colors.onSurfaceVariant }}
											>
												绑定文件夹后即可查看历史备份记录
											</Text>
										) : (iCloudEntries?.length ?? 0) === 0 ? (
											<Text
												variant='bodySmall'
												style={{ color: colors.onSurfaceVariant }}
											>
												暂无 iCloud 备份记录
											</Text>
										) : (
											<View>
												{iCloudEntries?.map((entry, idx) => (
													<BackupEntryRow
														key={entry.name}
														icon={
															entry.isDownloaded
																? 'cloud-check'
																: 'cloud-outline'
														}
														title={formatICloudBackupDate(entry)}
														description={`${formatBytes(entry.size)} · ${entry.isDownloaded ? '已在本地' : '云端占位，恢复时下载'}`}
														colors={colors}
														isLast={idx === (iCloudEntries?.length ?? 0) - 1}
														right={
															<>
																<IconButton
																	icon='cloud-download'
																	size={18}
																	loading={
																		iCloudRestoreMutation.isPending &&
																		iCloudRestoreMutation.variables ===
																			entry.name
																	}
																	disabled={
																		iCloudRestoreMutation.isPending ||
																		deleteICloudBackupMutation.isPending ||
																		!isBBPlayerLoggedIn
																	}
																	onPress={() => {
																		if (!isBBPlayerLoggedIn) return
																		confirmICloudRestore(entry, (fileName) =>
																			iCloudRestoreMutation.mutate(fileName),
																		)
																	}}
																	style={styles.compactIconButton}
																/>
																<IconButton
																	icon='delete-outline'
																	size={18}
																	iconColor={colors.error}
																	loading={
																		deleteICloudBackupMutation.isPending &&
																		deleteICloudBackupMutation.variables ===
																			entry.name
																	}
																	disabled={
																		iCloudRestoreMutation.isPending ||
																		deleteICloudBackupMutation.isPending
																	}
																	onPress={() =>
																		confirmICloudDelete(entry, (fileName) =>
																			deleteICloudBackupMutation.mutate(
																				fileName,
																			),
																		)
																	}
																	style={styles.compactIconButton}
																/>
															</>
														}
													/>
												))}
											</View>
										)}
									</SubPanel>
								)}
							</Animated.View>
						</GestureDetector>
					</BackupSectionCard>
				)}

				{/* 3. WebDAV 备份 */}
				<BackupSectionCard
					icon='server-network'
					tone='tertiary'
					title='WebDAV 备份'
					subtitle='连接坚果云或自建 WebDAV 服务进行云端同步'
					statusLabel={webDavConfigured ? '已配置' : '未配置'}
					statusTone={webDavConfigured ? 'tertiary' : 'neutral'}
					delay={Platform.OS === 'ios' ? 120 : 60}
					colors={colors}
				>
					<SubPanel colors={colors}>
						<Pressable
							onPress={() => setIsWebDavConfigExpanded((prev) => !prev)}
							style={({ pressed }) => [
								styles.collapsibleHeader,
								pressed && styles.pressed,
							]}
							accessibilityRole='button'
							accessibilityLabel='展开或收起 WebDAV 服务器配置'
						>
							<View style={styles.subPanelTitleRow}>
								<Icon
									source='cog-outline'
									size={18}
									color={colors.tertiary}
								/>
								<Text
									variant='titleSmall'
									style={[styles.subPanelTitle, { color: colors.onSurface }]}
								>
									服务器配置
								</Text>
							</View>
							<View style={styles.collapsibleHeaderRight}>
								{!isWebDavConfigExpanded && baseUrl.trim() ? (
									<Text
										variant='bodySmall'
										numberOfLines={1}
										style={[
											styles.collapsedUrlHint,
											{ color: colors.onSurfaceVariant },
										]}
									>
										{baseUrl.trim()}
									</Text>
								) : null}
								<Animated.View style={webDavChevronStyle}>
									<Icon
										source='chevron-down'
										size={20}
										color={colors.onSurfaceVariant}
									/>
								</Animated.View>
							</View>
						</Pressable>

						{isWebDavConfigExpanded && (
							<Animated.View
								entering={FadeInDown.duration(220).easing(
									EASING_EMPHASIZED_DECEL,
								)}
								exiting={FadeOutUp.duration(160).easing(
									EASING_EMPHASIZED_ACCEL,
								)}
								style={styles.configFields}
							>
								<TextInput
									label='服务器地址'
									placeholder='https://example.com/dav'
									mode='outlined'
									outlineStyle={roundedInputOutline}
									value={baseUrl}
									autoCapitalize='none'
									autoCorrect={false}
									keyboardType='url'
									onChangeText={setBaseUrl}
								/>
								<TextInput
									label='用户名'
									mode='outlined'
									outlineStyle={roundedInputOutline}
									value={username}
									autoCapitalize='none'
									autoCorrect={false}
									onChangeText={setUsername}
								/>
								<TextInput
									label='密码'
									mode='outlined'
									outlineStyle={roundedInputOutline}
									value={password}
									secureTextEntry
									autoCapitalize='none'
									autoCorrect={false}
									onChangeText={(value) => {
										isPasswordEditedRef.current = true
										setPassword(value)
									}}
								/>
								<TextInput
									label='远端目录'
									mode='outlined'
									outlineStyle={roundedInputOutline}
									value={directory}
									autoCapitalize='none'
									autoCorrect={false}
									onChangeText={setDirectory}
								/>
								<View style={styles.equalButtonRow}>
									<Button
										mode='outlined'
										loading={testConnectionMutation.isPending}
										disabled={
											!webDavConfigured || testConnectionMutation.isPending
										}
										onPress={() =>
											testConnectionMutation.mutate({
												config: currentConfig(),
												password,
											})
										}
										style={styles.flexButton}
									>
										测试连接
									</Button>
									<Button
										mode='contained-tonal'
										disabled={!webDavConfigured}
										onPress={() => void handleSaveConfig()}
										style={styles.flexButton}
									>
										保存配置
									</Button>
								</View>
							</Animated.View>
						)}
					</SubPanel>

					<Button
						mode='contained'
						icon='cloud-upload'
						loading={cloudBackupMutation.isPending}
						disabled={!webDavConfigured || cloudBackupMutation.isPending}
						onPress={() =>
							cloudBackupMutation.mutate(
								{ config: currentConfig(), password },
								{
									onSuccess: () => {
										void refetchBackups({ throwOnError: true }).catch((error) =>
											toastAndLogError(
												'读取云端备份失败',
												error,
												'UI.Settings.Backup',
											),
										)
									},
								},
							)
						}
					>
						立即备份到云端
					</Button>

					<SubPanel colors={colors}>
						<View style={styles.listHeader}>
							<Text
								variant='labelLarge'
								style={{ color: colors.onSurface }}
							>
								云端备份记录
							</Text>
							<IconButton
								icon='refresh'
								size={18}
								loading={isRefreshing}
								disabled={!webDavConfigured || isRefreshing}
								onPress={() => void handleRefreshBackups()}
								style={styles.refreshIconButton}
							/>
						</View>
						{(entries?.length ?? 0) === 0 ? (
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								{webDavConfigured
									? '暂无云端备份记录'
									: '配置服务器后查看备份记录'}
							</Text>
						) : (
							<View>
								{entries?.map((entry, idx) => (
									<BackupEntryRow
										key={entry.path}
										icon='cloud-check'
										title={formatBackupDate(entry)}
										description={`${formatBytes(entry.size)} · ${entry.name}`}
										colors={colors}
										isLast={idx === (entries?.length ?? 0) - 1}
										right={
											<IconButton
												icon='cloud-download'
												size={18}
												loading={
													cloudRestoreMutation.isPending &&
													cloudRestoreMutation.variables?.entry.path ===
														entry.path
												}
												disabled={
													cloudRestoreMutation.isPending || !isBBPlayerLoggedIn
												}
												onPress={() => {
													if (!isBBPlayerLoggedIn) return
													confirmCloudRestore(entry, (selectedEntry) =>
														cloudRestoreMutation.mutate({
															config: currentConfig(),
															password,
															entry: selectedEntry,
														}),
													)
												}}
												style={styles.compactIconButton}
											/>
										}
									/>
								))}
							</View>
						)}
					</SubPanel>
				</BackupSectionCard>
			</ScrollView>
		</View>
	)
}

function confirmCloudRestore(
	entry: WebDavEntry,
	restore: (entry: WebDavEntry) => void,
) {
	alert('恢复云端备份', '恢复将覆盖当前的本地歌单和应用设置。确定继续吗？', [
		{ text: '取消' },
		{ text: '恢复', onPress: () => restore(entry) },
	])
}

function confirmICloudRestore(
	entry: ICloudBackupEntry,
	restore: (fileName: string) => void,
) {
	alert(
		'恢复 iCloud 备份',
		'恢复将覆盖当前的本地歌单和应用设置。确定继续吗？',
		[{ text: '取消' }, { text: '恢复', onPress: () => restore(entry.name) }],
	)
}

function confirmICloudDelete(
	entry: ICloudBackupEntry,
	remove: (fileName: string) => void,
) {
	alert('删除 iCloud 备份', `确定删除「${entry.name}」吗？此操作无法撤销。`, [
		{ text: '取消' },
		{ text: '删除', onPress: () => remove(entry.name) },
	])
}

function showRestartPrompt(summary?: RestoreBackupSummary) {
	const detail = summary
		? `数据已恢复（共 ${summary.playlists} 个歌单，其中本地歌单 ${summary.localPlaylists} 个，${summary.tracks} 首曲目），建议重启应用以确保全部设置生效。是否立即重启？`
		: '数据已恢复，建议重启应用以确保全部设置生效。是否立即重启？'
	alert('恢复完成', detail, [
		{ text: '稍后' },
		{
			text: '立即重启',
			onPress: () => {
				void Expo.reloadAppAsync().catch(() => {
					toast.info('数据已恢复，请手动关闭应用后重新打开')
				})
			},
		},
	])
}

function formatBackupDate(entry: WebDavEntry): string {
	return entry.lastModified?.toLocaleString() ?? '未知时间'
}

function formatICloudBackupDate(entry: ICloudBackupEntry): string {
	if (!entry.lastModifiedMs || !Number.isFinite(entry.lastModifiedMs)) {
		return entry.name
	}
	return new Date(entry.lastModifiedMs).toLocaleString()
}

function formatBytes(size: number): string {
	if (size < 1024) return `${size} B`
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
	return `${(size / 1024 / 1024).toFixed(1)} MB`
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	scrollView: { flex: 1 },
	scrollContent: {
		paddingHorizontal: 16,
		paddingTop: 8,
		gap: 14,
	},
	loginBanner: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		paddingLeft: 14,
		paddingRight: 6,
		paddingVertical: 6,
	},
	loginBannerText: {
		flex: 1,
		lineHeight: 18,
	},
	sectionCard: {
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 16,
		gap: 14,
	},
	sectionHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	iconBadge: {
		width: 38,
		height: 38,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sectionHeaderText: {
		flex: 1,
		gap: 2,
	},
	sectionTitle: {
		fontWeight: '700',
	},
	sectionBody: {
		gap: 12,
	},
	statusPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 5,
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 999,
	},
	statusDot: {
		width: 6,
		height: 6,
		borderRadius: 3,
	},
	statusPillText: {
		fontWeight: '600',
	},
	subPanel: {
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		gap: 10,
	},
	subPanelHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	subPanelTitleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	subPanelTitle: {
		fontWeight: '700',
	},
	subPanelDescription: {
		lineHeight: 18,
	},
	iCloudSegmentedWrap: {
		width: '100%',
	},
	equalButtonRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	flexButton: {
		flex: 1,
	},
	compactButtonLabel: {
		marginHorizontal: 8,
		fontSize: 13,
	},
	diagnosticBox: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 8,
		borderRadius: 12,
		paddingHorizontal: 10,
		paddingVertical: 9,
	},
	diagnosticTextWrap: {
		flex: 1,
		gap: 2,
	},
	diagnosticTitle: {
		fontWeight: '700',
	},
	diagnosticBody: {
		lineHeight: 18,
	},
	boundFolderBox: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		borderRadius: 12,
		paddingHorizontal: 12,
		paddingVertical: 10,
	},
	boundFolderText: {
		flex: 1,
		gap: 2,
	},
	boundFolderTitle: {
		fontWeight: '600',
	},
	innerDivider: {
		height: StyleSheet.hairlineWidth,
		marginVertical: 2,
	},
	listHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginVertical: -2,
	},
	refreshIconButton: {
		margin: 0,
	},
	compactIconButton: {
		margin: 2,
	},
	entryRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingVertical: 8,
	},
	entryIconWrap: {
		width: 34,
		height: 34,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	entryInfo: {
		flex: 1,
		gap: 2,
	},
	entryTitle: {
		fontWeight: '600',
	},
	entryActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	collapsibleHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	collapsibleHeaderRight: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'flex-end',
		gap: 4,
	},
	collapsedUrlHint: {
		maxWidth: 160,
	},
	configFields: {
		gap: 10,
		paddingTop: 4,
	},
	pressed: {
		opacity: 0.72,
	},
})
