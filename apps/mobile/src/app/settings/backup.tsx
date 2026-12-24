import { exportBackupToDownloads } from '@bbplayer/native'
import {
	clearICloudBackupFolder,
	exportBackupToICloudFiles,
	importBackupFromICloudFiles,
	pickICloudBackupFolder,
	type ICloudBackupEntry,
	type ICloudBackupStatus,
} from '@bbplayer/orpheus'
import * as Expo from 'expo'
import * as DocumentPicker from 'expo-document-picker'
import { Directory, File, Paths } from 'expo-file-system'
import { useRouter } from 'expo-router'
import * as Sharing from 'expo-sharing'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import {
	Appbar,
	Divider,
	List,
	Text,
	TextInput,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import Button from '@/components/common/Button'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import { alert } from '@/components/modals/AlertModal'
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
	getWebDavPassword,
	getStoredWebDavConfig,
	saveWebDavConfig,
} from '@/lib/backup/webdav'
import type { WebDavEntry } from '@/lib/backup/webdav-client'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import log from '@/utils/log'
import toast from '@/utils/toast'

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
			const fileName = `bbplayer-backup-${Date.now()}.zip`
			if (Platform.OS === 'ios') {
				const cacheDir = new Directory(Paths.cache)
				// 清理历史导出的临时 zip 文件
				try {
					for (const entry of cacheDir.list()) {
						if (
							entry instanceof File &&
							entry.name.startsWith('bbplayer-backup-') &&
							entry.name.endsWith('.zip')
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
					mimeType: 'application/zip',
					UTI: 'public.zip-archive',
					dialogTitle: '导出 BBPlayer 配置文件',
				})
				toast.success('已生成备份文件，可通过“存储到文件”保存')
			} else {
				const downloadsUri = exportBackupToDownloads(
					uri,
					fileName,
					'application/zip',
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
		try {
			const result = await DocumentPicker.getDocumentAsync({
				copyToCacheDirectory: true,
			})
			const file = result.canceled ? undefined : result.assets?.[0]
			if (!file) return
			const summary = await restoreBackup(file.uri)
			showRestartPrompt(summary)
		} catch (error) {
			toastAndLogError('导入失败', error, 'UI.Settings.Backup')
		} finally {
			setIsImporting(false)
			isImportingRef.current = false
		}
	}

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
			>
				<SettingsSectionTitle
					title='本地备份'
					first
				/>
				<View style={styles.buttonRow}>
					<Button
						mode='outlined'
						icon='export-variant'
						loading={isExporting}
						disabled={isExporting}
						onPress={() => void handleLocalExport()}
					>
						导出数据
					</Button>
					<Button
						mode='outlined'
						icon='import'
						loading={isImporting}
						disabled={isImporting || !isBBPlayerLoggedIn}
						onPress={() => void handleLocalImport()}
					>
						导入数据
					</Button>
				</View>
				{!isBBPlayerLoggedIn && (
					<View style={styles.loginHintRow}>
						<Text
							variant='bodySmall'
							style={[styles.loginHintText, { color: colors.onSurfaceVariant }]}
						>
							导入前需先登录 BBPlayer 账号。
						</Text>
						<Button
							mode='text'
							compact
							onPress={() =>
								router.push('/settings/account?returnTo=/settings/backup')
							}
						>
							去登录
						</Button>
					</View>
				)}

				{Platform.OS === 'ios' && (
					<>
						<Divider style={styles.divider} />
						<SettingsSectionTitle title='iCloud 备份' />
						<View
							style={[
								styles.iCloudCard,
								{
									backgroundColor: colors.elevation.level1,
									borderColor: colors.outlineVariant,
								},
							]}
						>
							{iCloudStatus?.available ? (
								<>
									<View style={styles.iCloudInfo}>
										<Text
											variant='titleSmall'
											style={styles.iCloudTitle}
										>
											{iCloudStatus.directoryName ?? 'iCloud 备份目录'}
										</Text>
										<Text
											variant='bodySmall'
											style={{ color: colors.onSurfaceVariant }}
										>
											{iCloudStatus.mode === 'container'
												? '已自动连接到应用 iCloud 容器，可随时更换为自定义 iCloud 云盘目录'
												: '已关联自定义 iCloud 云盘目录，支持未签名 / 自签安装包跨设备同步'}
										</Text>
									</View>
									<View style={styles.iCloudButtonRow}>
										<Button
											mode='outlined'
											icon='folder-edit-outline'
											compact
											loading={isPickingICloudFolder}
											disabled={isPickingICloudFolder}
											onPress={() => void handlePickICloudFolder()}
										>
											更换目录
										</Button>
										{iCloudStatus.mode === 'folder' && (
											<Button
												mode='text'
												compact
												onPress={handleClearICloudFolder}
											>
												断开目录
											</Button>
										)}
									</View>
								</>
							) : (
								<>
									<View style={styles.iCloudInfo}>
										<Text
											variant='titleSmall'
											style={styles.iCloudTitle}
										>
											尚未选择 iCloud 备份目录
										</Text>
										<Text
											variant='bodySmall'
											style={{ color: colors.onSurfaceVariant }}
										>
											{isLoadingICloudStatus
												? '正在检测 iCloud 可用状态...'
												: '请选择「iCloud 云盘」中的一个文件夹（如 BBPlayer），选择一次后即可一键备份与跨设备恢复'}
										</Text>
									</View>
									{iCloudStatus?.folderPickerBlockedReason && (
										<View
											style={[
												styles.iCloudWarningBox,
												{ backgroundColor: colors.errorContainer },
											]}
										>
											<Text
												variant='labelMedium'
												style={[
													styles.iCloudWarningTitle,
													{ color: colors.onErrorContainer },
												]}
											>
												{iCloudStatus.folderPickerBlockedReason ===
												'bundle_id_mismatch'
													? '检测到自签包名与描述文件 App ID 不一致'
													: '检测到当前安装包缺少匹配的 App ID 权限'}
											</Text>
											<Text
												variant='bodySmall'
												style={[
													styles.iCloudWarningText,
													{ color: colors.onErrorContainer },
												]}
											>
												{iCloudStatus.folderPickerBlockedReason ===
												'bundle_id_mismatch'
													? `当前包名（${iCloudStatus.bundleId ?? '未知'}）与描述文件 App ID（${iCloudStatus.entitlementAppId ?? '未知'}）不一致，iOS 会拒绝目录授权（导致点击右上角“打开/选择”无响应）。如需绑定目录自动同步，请在重签时将 Bundle ID 改为 ${iCloudStatus.entitlementAppId ?? '描述文件 App ID'}；也可直接使用下方按钮免重签备份与恢复。`
													: '当前安装包未携带与包名匹配的 App ID 权限，iOS 可能会拦截目录绑定（导致点击右上角“打开/选择”无响应）。建议更新到最新版安装包，或直接使用下方按钮保存到 / 从 iCloud 云盘恢复。'}
											</Text>
										</View>
									)}
									<Button
										mode='contained-tonal'
										icon='folder-plus-outline'
										loading={isPickingICloudFolder}
										disabled={isPickingICloudFolder}
										onPress={() => void handlePickICloudFolder()}
									>
										选择 iCloud 文件夹
									</Button>
									<View style={styles.buttonRow}>
										<Button
											mode='outlined'
											icon='cloud-upload-outline'
											compact
											loading={isExportingICloudFile}
											disabled={isExportingICloudFile || isImportingICloudFile}
											onPress={() => void handleExportBackupToICloudFiles()}
											style={styles.directICloudButton}
										>
											保存到 iCloud 云盘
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
											style={styles.directICloudButton}
										>
											从 iCloud 云盘恢复
										</Button>
									</View>
									{!isBBPlayerLoggedIn && (
										<Text
											variant='bodySmall'
											style={[
												styles.iCloudWarningText,
												{ color: colors.onSurfaceVariant },
											]}
										>
											从 iCloud 云盘恢复前需先登录 BBPlayer 账号。
										</Text>
									)}
								</>
							)}
						</View>
						<Button
							mode='contained'
							icon='cloud-upload'
							loading={iCloudBackupMutation.isPending}
							disabled={
								!iCloudStatus?.available || iCloudBackupMutation.isPending
							}
							onPress={() => iCloudBackupMutation.mutate()}
							style={styles.primaryButton}
						>
							立即备份到 iCloud
						</Button>

						<View style={styles.listHeader}>
							<Text variant='titleMedium'>iCloud 备份列表</Text>
							<IconButton
								icon='refresh'
								size={20}
								loading={isRefreshingICloud}
								disabled={!iCloudStatus?.available || isRefreshingICloud}
								onPress={() => void handleRefreshICloudBackups()}
							/>
						</View>
						{!isBBPlayerLoggedIn && (iCloudEntries?.length ?? 0) > 0 && (
							<Text
								variant='bodySmall'
								style={[
									styles.cloudLoginHint,
									{ color: colors.onSurfaceVariant },
								]}
							>
								请先登录 BBPlayer 账号后再恢复 iCloud 备份。
							</Text>
						)}
						{!iCloudStatus?.available ? (
							<Text
								variant='bodyMedium'
								style={{ color: colors.onSurfaceVariant }}
							>
								选择 iCloud 文件夹后可查看备份列表
							</Text>
						) : (iCloudEntries?.length ?? 0) === 0 ? (
							<Text
								variant='bodyMedium'
								style={{ color: colors.onSurfaceVariant }}
							>
								暂无 iCloud 备份
							</Text>
						) : (
							iCloudEntries?.map((entry) => (
								<List.Item
									key={entry.name}
									title={formatICloudBackupDate(entry)}
									description={`${formatBytes(entry.size)} · ${entry.isDownloaded ? '已在本地' : '云端占位，恢复时自动下载'}`}
									left={(props) => (
										<List.Icon
											{...props}
											icon={
												entry.isDownloaded ? 'cloud-check' : 'cloud-outline'
											}
										/>
									)}
									right={() => (
										<View style={styles.iCloudItemActions}>
											<IconButton
												icon='cloud-download'
												size={20}
												loading={
													iCloudRestoreMutation.isPending &&
													iCloudRestoreMutation.variables === entry.name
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
											/>
											<IconButton
												icon='delete-outline'
												size={20}
												loading={
													deleteICloudBackupMutation.isPending &&
													deleteICloudBackupMutation.variables === entry.name
												}
												disabled={
													iCloudRestoreMutation.isPending ||
													deleteICloudBackupMutation.isPending
												}
												onPress={() =>
													confirmICloudDelete(entry, (fileName) =>
														deleteICloudBackupMutation.mutate(fileName),
													)
												}
											/>
										</View>
									)}
								/>
							))
						)}
					</>
				)}

				<Divider style={styles.divider} />
				<SettingsSectionTitle title='WebDAV' />
				<TextInput
					label='服务器地址'
					placeholder='https://example.com/dav'
					mode='outlined'
					value={baseUrl}
					autoCapitalize='none'
					autoCorrect={false}
					keyboardType='url'
					onChangeText={setBaseUrl}
					style={styles.input}
				/>
				<TextInput
					label='用户名'
					mode='outlined'
					value={username}
					autoCapitalize='none'
					autoCorrect={false}
					onChangeText={setUsername}
					style={styles.input}
				/>
				<TextInput
					label='密码'
					mode='outlined'
					value={password}
					secureTextEntry
					autoCapitalize='none'
					autoCorrect={false}
					onChangeText={(value) => {
						isPasswordEditedRef.current = true
						setPassword(value)
					}}
					style={styles.input}
				/>
				<TextInput
					label='远端目录'
					mode='outlined'
					value={directory}
					autoCapitalize='none'
					autoCorrect={false}
					onChangeText={setDirectory}
					style={styles.input}
				/>
				<View style={styles.buttonRow}>
					<Button
						mode='outlined'
						loading={testConnectionMutation.isPending}
						disabled={!baseUrl.trim() || testConnectionMutation.isPending}
						onPress={() =>
							testConnectionMutation.mutate({
								config: currentConfig(),
								password,
							})
						}
					>
						测试连接
					</Button>
					<Button
						mode='contained-tonal'
						disabled={!baseUrl.trim()}
						onPress={() => void handleSaveConfig()}
					>
						保存配置
					</Button>
				</View>
				<Button
					mode='contained'
					icon='cloud-upload'
					loading={cloudBackupMutation.isPending}
					disabled={!baseUrl.trim() || cloudBackupMutation.isPending}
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
					style={styles.primaryButton}
				>
					立即备份到云端
				</Button>

				<View style={styles.listHeader}>
					<Text variant='titleMedium'>云端备份</Text>
					<IconButton
						icon='refresh'
						size={20}
						loading={isRefreshing}
						disabled={!baseUrl.trim() || isRefreshing}
						onPress={() => void handleRefreshBackups()}
					/>
				</View>
				{!isBBPlayerLoggedIn && (entries?.length ?? 0) > 0 && (
					<Text
						variant='bodySmall'
						style={[styles.cloudLoginHint, { color: colors.onSurfaceVariant }]}
					>
						请先登录 BBPlayer 账号后再恢复云端备份。
					</Text>
				)}
				{(entries?.length ?? 0) === 0 ? (
					<Text
						variant='bodyMedium'
						style={{ color: colors.onSurfaceVariant }}
					>
						暂无云端备份
					</Text>
				) : (
					entries?.map((entry) => (
						<List.Item
							key={entry.path}
							title={formatBackupDate(entry)}
							description={`${formatBytes(entry.size)} · ${entry.name}`}
							left={(props) => (
								<List.Icon
									{...props}
									icon='cloud-check'
								/>
							)}
							right={() => (
								<IconButton
									icon='cloud-download'
									size={20}
									loading={
										cloudRestoreMutation.isPending &&
										cloudRestoreMutation.variables?.entry.path === entry.path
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
								/>
							)}
						/>
					))
				)}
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
	scrollContent: { paddingHorizontal: 20 },
	input: { marginTop: 10 },
	buttonRow: {
		flexDirection: 'row',
		gap: 12,
		marginTop: 12,
	},
	loginHintRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
		marginTop: 8,
	},
	loginHintText: {
		flex: 1,
		lineHeight: 18,
	},
	cloudLoginHint: {
		marginBottom: 6,
	},
	iCloudCard: {
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 14,
		gap: 10,
		marginTop: 8,
	},
	iCloudInfo: {
		gap: 4,
	},
	iCloudTitle: {
		fontWeight: '600',
	},
	iCloudButtonRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	iCloudWarningBox: {
		borderRadius: 10,
		padding: 10,
		gap: 4,
	},
	iCloudWarningTitle: {
		fontWeight: '600',
	},
	iCloudWarningText: {
		lineHeight: 18,
	},
	directICloudButton: {
		flex: 1,
	},
	iCloudItemActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	primaryButton: { marginTop: 16 },
	divider: { marginTop: 24 },
	listHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 24,
	},
})
