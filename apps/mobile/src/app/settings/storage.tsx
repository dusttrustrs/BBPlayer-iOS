import { clearCacheAsync } from '@bbplayer/native'
import { Orpheus } from '@bbplayer/orpheus'
import { Image } from 'expo-image'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
	Alert,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from 'react-native'
import {
	Appbar,
	Button,
	Divider,
	List,
	Text,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle } from 'react-native-svg'

import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { alert } from '@/components/modals/AlertModal'
import StorageUsageChart, {
	type StorageSegment,
} from '@/features/storage/StorageUsageChart'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useStorageUsage } from '@/hooks/queries/native/storage'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { type MenuEntry, useMenuActions } from '@/hooks/ui/useMenuActions'
import {
	ensureAvatarPersisted,
	notifyImageCacheCleared,
} from '@/lib/storage/accountAvatarCache'
import {
	clearIOSAppCache,
	clearIOSDownloadedSongs,
	clearIOSLyricsCache,
	getIOSStorageBreakdown,
	type IOSStorageBreakdown,
} from '@/lib/storage/iosStorageStats'
import { toastAndLogError } from '@/utils/error-handling'
import { formatBytes } from '@/utils/format'
import toast from '@/utils/toast'

const DOWNLOAD_PARALLEL_OPTIONS = [
	{ value: 1, label: '1 个（稳妥）' },
	{ value: 2, label: '2 个' },
	{ value: 3, label: '3 个' },
	{ value: 6, label: '6 个（最快）' },
] as const

const RING_SIZE = 104
const RING_STROKE = 11
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

interface UsageItem extends StorageSegment {
	description: string
	icon: string
	key: string
	onPress?: () => void
}

const persistActiveAccountAvatars = async () => {
	const appState = useAppStore.getState()
	await Promise.allSettled([
		ensureAvatarPersisted('bbplayer', appState.bbplayerAccount?.face),
		ensureAvatarPersisted('bilibili', appState.bilibiliUserInfo?.face),
	])
}

const clearImageCache = async () => {
	try {
		await persistActiveAccountAvatars()
		await Image.clearDiskCache()
		await Image.clearMemoryCache()
		notifyImageCacheCleared()
		toast.success('已清空图片缓存')
	} catch (e) {
		toastAndLogError('清空图片缓存失败', e, 'UI.Settings.General')
	}
}

export default function StorageSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const isAndroid = Platform.OS === 'android'
	const isReady = useScreenTransitionReady()
	const [isClearing, setIsClearing] = useState(false)
	const [iosStats, setIosStats] = useState<IOSStorageBreakdown | null>(null)
	const [iosLoading, setIosLoading] = useState(!isAndroid)
	const [clearingAction, setClearingAction] = useState<
		'appCache' | 'lyrics' | 'songs' | null
	>(null)
	const openModal = useModalStore((state) => state.open)
	const setSettings = useAppStore((state) => state.setSettings)

	const downloadMaxParallelTasks = useAppStore(
		(state) => state.settings.downloadMaxParallelTasks,
	)
	const downloadAudioOnly = useAppStore(
		(state) => state.settings.downloadAudioOnly ?? true,
	)
	const [exportDirInfo, setExportDirInfo] = useState<{
		configured: boolean
		directoryName?: string | null
		folderPickerBlockedReason?: string | null
	} | null>(null)

	const refreshExportDirInfo = useCallback(async () => {
		if (isAndroid) return
		try {
			const info = await Orpheus.getExportDirectoryInfo?.()
			if (info) {
				setExportDirInfo(info)
			}
		} catch {
			setExportDirInfo(null)
		}
	}, [isAndroid])

	useFocusEffect(
		useCallback(() => {
			if (!isAndroid) {
				void refreshExportDirInfo()
			}
		}, [isAndroid, refreshExportDirInfo]),
	)

	const handlePickExportDirectory = useCallback(async () => {
		try {
			const result = await Orpheus.pickExportDirectory?.()
			if (result?.selected) {
				await refreshExportDirInfo()
				toast.success(
					`歌曲导出位置已设为「${result.directoryName ?? '已选目录'}」`,
				)
			}
		} catch (e) {
			toastAndLogError('选择导出位置失败', e, 'StorageSettings')
		}
	}, [refreshExportDirInfo])

	const handleClearExportDirectory = useCallback(async () => {
		try {
			await Orpheus.clearExportDirectory?.()
			await refreshExportDirInfo()
			toast.success('已清除记忆的导出位置')
		} catch (e) {
			toastAndLogError('清除导出位置失败', e, 'StorageSettings')
		}
	}, [refreshExportDirInfo])

	const exportDirMenuActions = useMenuActions([
		{
			title: '更改导出位置',
			onPress: () => {
				void handlePickExportDirectory()
			},
		},
		{
			title: '清除记忆目录',
			attributes: { destructive: true },
			onPress: () => {
				void handleClearExportDirectory()
			},
		},
	])

	const menuActions = useMenuActions(
		DOWNLOAD_PARALLEL_OPTIONS.map((option): MenuEntry => ({
			title: option.label,
			state: downloadMaxParallelTasks === option.value ? 'on' : 'off',
			onPress: () => {
				setSettings({ downloadMaxParallelTasks: option.value })
			},
		})),
	)

	const refreshIOSStorage = useCallback(async () => {
		if (isAndroid) return
		setIosLoading(true)
		try {
			const breakdown = await getIOSStorageBreakdown()
			setIosStats(breakdown)
		} catch (e) {
			toastAndLogError('读取存储占用失败', e, 'StorageSettings')
		} finally {
			setIosLoading(false)
		}
	}, [isAndroid])

	useEffect(() => {
		if (!isAndroid && isReady) {
			void refreshIOSStorage()
		}
	}, [isAndroid, isReady, refreshIOSStorage])

	// 等屏幕过渡动画结束后再开始统计，避免遍历磁盘拖慢转场。
	const {
		data: usage,
		error: usageError,
		isPending,
		isError,
		refetch,
	} = useStorageUsage(isAndroid && isReady)

	useEffect(() => {
		if (isError) {
			toastAndLogError('读取存储占用失败', usageError, 'StorageSettings')
		}
	}, [isError, usageError])

	const items = useMemo<UsageItem[]>(() => {
		if (!usage) return []
		return [
			{
				key: 'runtimeCache',
				label: '运行数据缓存',
				description: '图片、临时文件等',
				icon: 'cached',
				color: colors.primary,
				value: usage.runtimeCacheBytes,
			},
			{
				key: 'musicCache',
				label: '音乐缓存',
				description: `在线播放缓存（上限 ${formatBytes(usage.musicCacheMaxBytes)}）`,
				icon: 'music-note',
				color: colors.tertiary,
				value: usage.musicCacheBytes,
			},
			{
				key: 'download',
				label: '下载',
				description: '已下载的音乐与封面',
				icon: 'download',
				color: colors.secondary,
				value: usage.downloadBytes,
				onPress: () => router.navigate('/downloaded'),
			},
			{
				key: 'other',
				label: '其他应用数据',
				description: '歌单、设置、歌词等持久化数据',
				icon: 'database',
				color: colors.outline,
				value: usage.otherBytes,
				onPress: () => router.navigate('/settings/app-data'),
			},
			{
				key: 'package',
				label: '应用包大小',
				description: '安装包本身，无法清理',
				icon: 'package-variant-closed',
				color: colors.error,
				value: usage.packageBytes,
			},
		]
	}, [usage, colors, router])

	const total = useMemo(
		() => items.reduce((sum, item) => sum + item.value, 0),
		[items],
	)
	const clearable = usage ? usage.runtimeCacheBytes + usage.musicCacheBytes : 0

	const clearCache = async () => {
		if (isClearing) return
		setIsClearing(true)
		try {
			await persistActiveAccountAvatars()
			const imageCacheCleared = await Image.clearDiskCache()
			if (!imageCacheCleared) throw new Error('图片磁盘缓存清理失败')
			await clearCacheAsync()
			await Orpheus.clearPlaybackCache()
			notifyImageCacheCleared()
			await refetch()
			toast.success('缓存已清理')
		} catch (error) {
			toastAndLogError('清理缓存失败', error, 'StorageSettings')
		} finally {
			setIsClearing(false)
		}
	}

	const confirmClearCache = () => {
		Alert.alert(
			'清理缓存',
			'将删除临时文件、图片和在线播放缓存。已下载的音乐不会删除。',
			[
				{ text: '取消', style: 'cancel' },
				{
					text: '清理',
					style: 'destructive',
					onPress: () => void clearCache(),
				},
			],
		)
	}

	// iOS 存储清理 1：清理软件缓存（无需弹窗确认）
	const handleClearIOSAppCache = async () => {
		if (clearingAction) return
		setClearingAction('appCache')
		try {
			const { freedBytes, breakdown } = await clearIOSAppCache()
			setIosStats(breakdown)
			toast.success(
				freedBytes > 0
					? `软件缓存已清理（释放约 ${formatBytes(freedBytes)}）`
					: '当前暂无可清理的软件缓存',
			)
		} catch (e) {
			toastAndLogError('清理软件缓存失败', e, 'StorageSettings')
		} finally {
			setClearingAction(null)
		}
	}

	// iOS 存储清理 2：清空歌词缓存（1 次弹窗确认）
	const handleConfirmClearLyrics = () => {
		if (clearingAction) return
		alert(
			'清空歌词缓存',
			'确定要清空所有本地缓存的歌词文件吗？清空后播放歌曲时将重新在线获取歌词。',
			[
				{ text: '取消' },
				{
					text: '确认清空',
					onPress: () => {
						void (async () => {
							setClearingAction('lyrics')
							try {
								await clearIOSLyricsCache()
								await refreshIOSStorage()
								toast.success('歌词缓存已清空')
							} catch (e) {
								toastAndLogError('清空歌词缓存失败', e, 'StorageSettings')
							} finally {
								setClearingAction(null)
							}
						})()
					},
				},
			],
			{ cancelable: true },
		)
	}

	// iOS 存储清理 3：清空缓存歌曲（两次弹窗反复确认）
	const handleConfirmClearSongs = () => {
		if (clearingAction) return
		const sizeHint =
			iosStats && iosStats.downloadsBytes > 0
				? `（当前约占用 ${formatBytes(iosStats.downloadsBytes)}）`
				: ''
		alert(
			'清空缓存歌曲',
			`确定要清空所有已下载和缓存的离线歌曲${sizeHint}吗？此操作无法撤销。`,
			[
				{ text: '取消' },
				{
					text: '继续',
					onPress: () => {
						alert(
							'再次确认清空缓存歌曲',
							'清空后所有本地离线音频文件将被永久删除，后续播放需要重新下载。是否确认彻底清空？',
							[
								{ text: '取消' },
								{
									text: '彻底清空',
									onPress: () => {
										void (async () => {
											setClearingAction('songs')
											try {
												await clearIOSDownloadedSongs()
												await refreshIOSStorage()
												toast.success('缓存歌曲已全部清空')
											} catch (e) {
												toastAndLogError(
													'清空缓存歌曲失败',
													e,
													'StorageSettings',
												)
											} finally {
												setClearingAction(null)
											}
										})()
									},
								},
							],
							{ cancelable: true },
						)
					},
				},
			],
			{ cancelable: true },
		)
	}

	const iosRatio =
		iosStats && iosStats.totalDiskBytes > 0
			? Math.min(1, iosStats.appTotalBytes / iosStats.totalDiskBytes)
			: 0
	const iosPercentValue = iosRatio * 100
	const iosPercentText =
		iosStats === null
			? '--'
			: iosPercentValue > 0 && iosPercentValue < 0.01
				? '<0.01%'
				: `${iosPercentValue.toFixed(iosPercentValue >= 10 ? 1 : 2)}%`
	const visualRingRatio =
		iosStats && iosStats.appTotalBytes > 0 ? Math.max(iosRatio, 0.025) : 0
	const ringDashOffset = RING_CIRCUMFERENCE * (1 - visualRingRatio)

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='下载与存储' />
			</Appbar.Header>
			<ScrollView
				contentContainerStyle={[
					styles.content,
					{ paddingBottom: insets.bottom + (haveTrack ? 90 : 20) },
				]}
			>
				<SettingsSectionTitle
					title='下载'
					first
				/>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>仅下载音频文件</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							去除画面仅保存纯音频，大幅缩减文件占用体积
						</Text>
					</View>
					<UniversalSwitch
						value={downloadAudioOnly}
						onValueChange={(val) => {
							setSettings({ downloadAudioOnly: val })
						}}
					/>
				</View>
				{!isAndroid && (
					<Pressable
						style={({ pressed }) => [
							styles.settingRow,
							{ opacity: pressed ? 0.7 : 1 },
						]}
						onPress={() => void handlePickExportDirectory()}
					>
						<View style={styles.settingTextContainer}>
							<Text>歌曲导出位置</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								{exportDirInfo?.configured && exportDirInfo.directoryName
									? `当前保存至「${exportDirInfo.directoryName}」`
									: '首次导出时选择并记住保存目录'}
							</Text>
						</View>
						{exportDirInfo?.configured ? (
							<MenuView {...exportDirMenuActions}>
								<IconButton
									icon='folder-edit-outline'
									size={20}
								/>
							</MenuView>
						) : (
							<IconButton
								icon='folder-open-outline'
								size={20}
								onPress={() => void handlePickExportDirectory()}
							/>
						)}
					</Pressable>
				)}
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>同时下载数量</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							当前 {downloadMaxParallelTasks} 个
						</Text>
					</View>
					<MenuView {...menuActions}>
						<IconButton
							icon='download-multiple'
							size={20}
						/>
					</MenuView>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>下载缺失封面</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							为本地音乐补全封面图
						</Text>
					</View>
					<IconButton
						icon='image-sync'
						size={20}
						onPress={() => openModal('CoverDownloadProgress', undefined)}
					/>
				</View>

				{isAndroid ? (
					<>
						<SettingsSectionTitle title='存储管理' />
						{isPending ? (
							<View style={styles.chartPlaceholder}>
								<Text
									variant='bodyMedium'
									style={{ color: colors.onSurfaceVariant }}
								>
									计算中...
								</Text>
							</View>
						) : usage ? (
							<StorageUsageChart
								segments={items}
								totalLabel={formatBytes(total)}
							/>
						) : null}
						{usage && (
							<Text
								variant='bodySmall'
								style={[styles.caption, { color: colors.onSurfaceVariant }]}
							>
								可清理 {formatBytes(clearable)}
							</Text>
						)}
						{isError && (
							<Text style={[styles.error, { color: colors.error }]}>
								存储占用读取失败，请重新进入页面。
							</Text>
						)}
						<View style={styles.list}>
							{items.map((item, index) => (
								<View key={item.key}>
									{index > 0 && <Divider style={styles.divider} />}
									<List.Item
										title={item.label}
										description={item.description}
										left={(props) => (
											<List.Icon
												{...props}
												color={item.color}
												icon={item.icon}
											/>
										)}
										right={() => (
											<View style={styles.rowEnd}>
												<View style={styles.valueColumn}>
													<Text>{formatBytes(item.value)}</Text>
													<Text
														variant='bodySmall'
														style={{ color: colors.onSurfaceVariant }}
													>
														{total > 0
															? `${((item.value / total) * 100).toFixed(1)}%`
															: '0%'}
													</Text>
												</View>
												{item.onPress && (
													<List.Icon
														icon='chevron-right'
														color={colors.onSurfaceVariant}
													/>
												)}
											</View>
										)}
										onPress={item.onPress}
									/>
								</View>
							))}
						</View>
						<Button
							mode='contained-tonal'
							icon='delete-sweep'
							loading={isClearing}
							disabled={isClearing || isPending || !usage}
							onPress={confirmClearCache}
						>
							清理缓存
						</Button>
						<Button
							mode='text'
							icon='image-remove'
							onPress={() => void clearImageCache()}
						>
							仅清空图片缓存
						</Button>
					</>
				) : (
					<>
						<SettingsSectionTitle title='存储管理' />
						<View
							style={[
								styles.iosStorageCard,
								{
									backgroundColor: colors.elevation.level1,
									borderColor: colors.outlineVariant,
								},
							]}
						>
							<View style={styles.ringWrapper}>
								<Svg
									width={RING_SIZE}
									height={RING_SIZE}
								>
									<Circle
										cx={RING_SIZE / 2}
										cy={RING_SIZE / 2}
										r={RING_RADIUS}
										stroke={colors.surfaceVariant}
										strokeWidth={RING_STROKE}
										fill='none'
									/>
									<Circle
										cx={RING_SIZE / 2}
										cy={RING_SIZE / 2}
										r={RING_RADIUS}
										stroke={colors.primary}
										strokeWidth={RING_STROKE}
										strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
										strokeDashoffset={ringDashOffset}
										strokeLinecap='round'
										rotation={-90}
										origin={`${RING_SIZE / 2}, ${RING_SIZE / 2}`}
										fill='none'
									/>
								</Svg>
								<View
									style={styles.ringCenter}
									pointerEvents='none'
								>
									<Text
										variant='titleSmall'
										style={{ fontWeight: '700', color: colors.primary }}
									>
										{iosLoading && !iosStats ? '...' : iosPercentText}
									</Text>
									<Text
										variant='labelSmall'
										style={{ color: colors.onSurfaceVariant, fontSize: 10 }}
									>
										占总存储
									</Text>
								</View>
							</View>

							<View style={styles.iosStorageDesc}>
								<Text
									variant='titleMedium'
									style={{ fontWeight: '700' }}
								>
									{iosStats
										? `BBPlayer 已占用 ${formatBytes(iosStats.appTotalBytes)}`
										: '正在统计存储占用...'}
								</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant, lineHeight: 18 }}
								>
									{iosStats
										? `设备总容量 ${formatBytes(iosStats.totalDiskBytes)}，当前剩余可用 ${formatBytes(iosStats.availableDiskBytes)}`
										: '正在扫描缓存、歌词与离线音频目录'}
								</Text>
								{iosStats ? (
									<View style={styles.iosBreakdownGrid}>
										<Text
											variant='bodySmall'
											style={{ color: colors.onSurfaceVariant }}
										>
											软件缓存 {formatBytes(iosStats.cacheBytes)} · 歌词缓存{' '}
											{formatBytes(iosStats.lyricsBytes)}
										</Text>
										<Text
											variant='bodySmall'
											style={{ color: colors.onSurfaceVariant }}
										>
											缓存歌曲 {formatBytes(iosStats.downloadsBytes)} · 其他数据{' '}
											{formatBytes(iosStats.otherAppBytes)}
										</Text>
									</View>
								) : null}
							</View>
						</View>

						<View style={styles.iosActionList}>
							<View
								style={[
									styles.iosActionCard,
									{
										backgroundColor: colors.elevation.level1,
										borderColor: colors.outlineVariant,
									},
								]}
							>
								<View style={styles.iosActionInfo}>
									<Text
										variant='titleSmall'
										style={{ fontWeight: '600' }}
									>
										清理软件缓存
									</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										清理图片缓存与临时文件，不影响歌单与歌曲
									</Text>
								</View>
								<Button
									mode='contained-tonal'
									icon='broom'
									compact
									loading={clearingAction === 'appCache'}
									disabled={clearingAction !== null}
									onPress={() => void handleClearIOSAppCache()}
								>
									清理软件缓存
								</Button>
							</View>

							<View
								style={[
									styles.iosActionCard,
									{
										backgroundColor: colors.elevation.level1,
										borderColor: colors.outlineVariant,
									},
								]}
							>
								<View style={styles.iosActionInfo}>
									<Text
										variant='titleSmall'
										style={{ fontWeight: '600' }}
									>
										清空歌词缓存
									</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										删除本地缓存歌词，播放时重新获取
									</Text>
								</View>
								<Button
									mode='outlined'
									icon='text-box-remove-outline'
									compact
									loading={clearingAction === 'lyrics'}
									disabled={clearingAction !== null}
									onPress={handleConfirmClearLyrics}
								>
									清空歌词缓存
								</Button>
							</View>

							<View
								style={[
									styles.iosActionCard,
									{
										backgroundColor: colors.elevation.level1,
										borderColor: colors.outlineVariant,
									},
								]}
							>
								<View style={styles.iosActionInfo}>
									<Text
										variant='titleSmall'
										style={{ fontWeight: '600' }}
									>
										清空缓存歌曲
									</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										永久删除所有离线音频文件，需两次确认
									</Text>
								</View>
								<Button
									mode='outlined'
									icon='music-note-off'
									textColor={colors.error}
									compact
									loading={clearingAction === 'songs'}
									disabled={clearingAction !== null}
									onPress={handleConfirmClearSongs}
								>
									清空缓存歌曲
								</Button>
							</View>
						</View>
					</>
				)}
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	content: { paddingHorizontal: 20, paddingTop: 24, gap: 8 },
	chartPlaceholder: {
		alignItems: 'center',
		height: 208,
		justifyContent: 'center',
	},
	caption: { marginTop: 4, textAlign: 'center' },
	list: { marginVertical: 16 },
	divider: { marginVertical: 2 },
	rowEnd: { alignItems: 'center', flexDirection: 'row', gap: 4 },
	valueColumn: { alignItems: 'flex-end' },
	error: { marginTop: 8, textAlign: 'center' },
	settingRow: {
		alignItems: 'center',
		flexDirection: 'row',
		justifyContent: 'space-between',
		marginTop: 16,
	},
	settingTextContainer: {
		flex: 1,
		marginRight: 16,
	},
	iosStorageCard: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 16,
		padding: 16,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		marginTop: 8,
	},
	ringWrapper: {
		width: RING_SIZE,
		height: RING_SIZE,
		alignItems: 'center',
		justifyContent: 'center',
	},
	ringCenter: {
		position: 'absolute',
		alignItems: 'center',
		justifyContent: 'center',
	},
	iosStorageDesc: {
		flex: 1,
		gap: 4,
	},
	iosBreakdownGrid: {
		marginTop: 4,
		gap: 2,
	},
	iosActionList: {
		marginTop: 12,
		gap: 12,
	},
	iosActionCard: {
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 14,
		gap: 10,
	},
	iosActionInfo: {
		gap: 4,
	},
})
