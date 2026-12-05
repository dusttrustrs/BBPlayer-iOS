import { exportBackupToDownloads } from '@bbplayer/native'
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
	useTestWebDavConnectionMutation,
} from '@/hooks/mutations/backup'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import {
	normalizeWebDavBackupConfig,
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
import { toastAndLogError } from '@/utils/error-handling'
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
	const isExportingRef = useRef(false)
	const isImportingRef = useRef(false)
	const isPasswordEditedRef = useRef(false)

	const currentConfig = useCallback(
		() => normalizeWebDavBackupConfig({ baseUrl, username, directory }),
		[baseUrl, directory, username],
	)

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
							导入备份数据前需先登录 BBPlayer
							账号，以确保本地数据库与云端共享歌单正常恢复。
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
	primaryButton: { marginTop: 16 },
	divider: { marginTop: 24 },
	listHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 24,
	},
})
