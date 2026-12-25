import {
	Orpheus,
	type AudioQualityPreference,
	type BilibiliCdnPreference,
} from '@bbplayer/orpheus'
import { migrate } from 'drizzle-orm/expo-sqlite/migrator'
import { Directory, File, Paths } from 'expo-file-system'
import { Image } from 'expo-image'
import * as SQLite from 'expo-sqlite'
import JSZip from 'jszip'

import { restorePlaybackContextState } from '@/hooks/stores/playbackContextStore'
import useAppStore, { serializeCookieObject } from '@/hooks/stores/useAppStore'
import { useAppVolumeStore } from '@/hooks/stores/useAppVolumeStore'
import { usePlayerStore } from '@/hooks/stores/usePlayerStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import { queryClient } from '@/lib/config/queryClient'
import drizzleDb, { expoDb } from '@/lib/db/db'
import {
	clearLegacyMigrationKeys,
	clearObsoleteLegacyMigrationKeys,
	migrateIndependentAccountReset,
	migratePlayHistory,
	migratePlayHistoryToMs,
	migrateSortKeysV2,
	migrateSortKeysV3,
} from '@/lib/db/migrations'
import { sharedPlaylistFacade } from '@/lib/facades/sharedPlaylist'
import { applyAppOrientation } from '@/lib/player/orientation'
import {
	cleanupUnusedCustomBackgroundFiles,
	writeCustomBackgroundBytes,
} from '@/lib/theme/customBackground'
import {
	cleanupUnusedCustomHeaderFiles,
	writeCustomHeaderBytes,
} from '@/lib/theme/customHeader'
import { extractTabBackgroundPrimaryColor } from '@/lib/theme/tabBackgroundColor'
import log from '@/utils/log'
import { storage } from '@/utils/mmkv'
import { getStartupScreen, setStartupScreen } from '@/utils/startup-screen'

import migrations from '../../../drizzle/migrations'

import { BACKUP_VERSION } from './types'
import type { BackupManifest } from './types'

const logger = log.extend('backup.import')

const ALLOWED_BILIBILI_CDNS = new Set<BilibiliCdnPreference>([
	'auto',
	'ali',
	'tencent',
	'huawei',
	'akamai',
])
const ALLOWED_AUDIO_QUALITIES = new Set<AudioQualityPreference>([
	'low',
	'standard',
	'high',
	'hires',
	'dolby',
])

export interface RestoreBackupSummary {
	playlists: number
	localPlaylists: number
	tracks: number
	cloudRestoredPlaylists: number
}

function deleteTempSqliteFiles(dir: Directory, baseFileName: string) {
	for (const suffix of ['', '-wal', '-shm']) {
		try {
			const file = new File(dir, `${baseFileName}${suffix}`)
			if (file.exists) {
				file.delete()
			}
		} catch {
			// 忽略临时文件清理失败
		}
	}
}

function readDbStats(db: SQLite.SQLiteDatabase) {
	const tables = db.getAllSync<{ name: string }>(
		"SELECT name FROM sqlite_master WHERE type = 'table'",
	)
	const tableNames = new Set(tables.map((t) => t.name))
	const playlists = tableNames.has('playlists')
		? (db.getFirstSync<{ count: number }>(
				'SELECT COUNT(*) AS count FROM playlists',
			)?.count ?? 0)
		: 0
	const localPlaylists = tableNames.has('playlists')
		? (db.getFirstSync<{ count: number }>(
				"SELECT COUNT(*) AS count FROM playlists WHERE type = 'local'",
			)?.count ?? 0)
		: 0
	const tracks = tableNames.has('tracks')
		? (db.getFirstSync<{ count: number }>(
				'SELECT COUNT(*) AS count FROM tracks',
			)?.count ?? 0)
		: 0
	return {
		tableCount: tables.length,
		hasPlaylistSyncQueue: tableNames.has('playlist_sync_queue'),
		playlists,
		localPlaylists,
		tracks,
	}
}

function parseEqGainsJson(raw: unknown): number[] | undefined {
	if (typeof raw !== 'string' || !raw) return undefined
	try {
		const parsed: unknown = JSON.parse(raw)
		if (
			Array.isArray(parsed) &&
			parsed.length === 10 &&
			parsed.every((v) => typeof v === 'number' && Number.isFinite(v))
		) {
			return parsed as number[]
		}
	} catch {
		// ignore malformed gains json
	}
	return undefined
}

function isValidSearchHistoryJson(raw: string): boolean {
	try {
		const parsed: unknown = JSON.parse(raw)
		if (!Array.isArray(parsed)) return false
		return parsed.every((item) => {
			if (!item || typeof item !== 'object') return false
			const entry = item as Record<string, unknown>
			return (
				typeof entry.id === 'string' &&
				typeof entry.text === 'string' &&
				typeof entry.timestamp === 'number' &&
				Number.isFinite(entry.timestamp)
			)
		})
	} catch {
		return false
	}
}

async function restoreOrpheusSettings(
	orpheusData: BackupManifest['orpheus'] | undefined,
) {
	if (!orpheusData) return
	try {
		Orpheus.importData(orpheusData)
	} catch (e) {
		logger.warning('调用 Orpheus.importData 失败，将逐项恢复原生设置', e)
	}

	const pq = orpheusData.playerQueue
	if (!pq || typeof pq !== 'object') return

	if (typeof pq.config_spectrum_visualizer_enabled === 'boolean') {
		try {
			Orpheus.isSpectrumVisualizerEnabled =
				pq.config_spectrum_visualizer_enabled
		} catch (e) {
			logger.warning('恢复音频频谱开关失败', e)
		}
	}
	if (
		pq.config_spectrum_visualizer_style === 'wave' ||
		pq.config_spectrum_visualizer_style === 'native'
	) {
		if (
			useAppStore.getState().settings.spectrumVisualizerStyle !==
			pq.config_spectrum_visualizer_style
		) {
			useAppStore.getState().setSettings({
				spectrumVisualizerStyle: pq.config_spectrum_visualizer_style,
			})
		}
	}
	if (typeof pq.config_restore_position_enabled === 'boolean') {
		try {
			Orpheus.restorePlaybackPositionEnabled =
				pq.config_restore_position_enabled
		} catch (e) {
			logger.warning('恢复断点续播开关失败', e)
		}
	}
	if (typeof pq.config_loudness_normalization_enabled === 'boolean') {
		try {
			Orpheus.loudnessNormalizationEnabled =
				pq.config_loudness_normalization_enabled
		} catch (e) {
			logger.warning('恢复响度均衡开关失败', e)
		}
	}
	if (typeof pq.config_autoplay_on_start_enabled === 'boolean') {
		try {
			Orpheus.autoplayOnStartEnabled = pq.config_autoplay_on_start_enabled
		} catch (e) {
			logger.warning('恢复启动自动播放开关失败', e)
		}
	}
	if (
		typeof pq.config_bilibili_cdn === 'string' &&
		ALLOWED_BILIBILI_CDNS.has(pq.config_bilibili_cdn as BilibiliCdnPreference)
	) {
		try {
			Orpheus.preferredBilibiliCdn =
				pq.config_bilibili_cdn as BilibiliCdnPreference
		} catch (e) {
			logger.warning('恢复 CDN 偏好失败', e)
		}
	}
	if (
		typeof pq.config_preferred_audio_quality === 'string' &&
		ALLOWED_AUDIO_QUALITIES.has(
			pq.config_preferred_audio_quality as AudioQualityPreference,
		)
	) {
		try {
			Orpheus.preferredAudioQuality =
				pq.config_preferred_audio_quality as AudioQualityPreference
		} catch (e) {
			logger.warning('恢复默认音质偏好失败', e)
		}
	}
	if (
		typeof pq.config_app_volume === 'number' &&
		Number.isFinite(pq.config_app_volume) &&
		pq.config_app_volume >= 0 &&
		pq.config_app_volume <= 1 &&
		typeof Orpheus.setAppVolume === 'function'
	) {
		try {
			Orpheus.setAppVolume(pq.config_app_volume)
			useAppVolumeStore.getState().syncFromNative()
		} catch (e) {
			logger.warning('恢复应用独立音量失败', e)
		}
	}

	if (typeof pq.config_equalizer_custom_presets_json === 'string') {
		try {
			await Orpheus.setCustomEqualizerPresetsJson(
				pq.config_equalizer_custom_presets_json,
			)
		} catch (e) {
			logger.warning('恢复自定义均衡器预设失败', e)
		}
	}
	const gainsDb = parseEqGainsJson(pq.config_equalizer_gains_db_json)
	const preampDb =
		typeof pq.config_equalizer_preamp_db === 'number' &&
		Number.isFinite(pq.config_equalizer_preamp_db)
			? pq.config_equalizer_preamp_db
			: undefined
	const activePreset =
		typeof pq.config_equalizer_active_preset === 'string'
			? pq.config_equalizer_active_preset
			: ''

	if (activePreset && gainsDb) {
		try {
			await Orpheus.applyEqualizerPreset(activePreset, preampDb ?? 0, gainsDb)
		} catch (e) {
			logger.warning('恢复均衡器预设失败', e)
		}
	} else {
		if (preampDb !== undefined) {
			try {
				await Orpheus.setEqualizerPreamp(preampDb)
			} catch (e) {
				logger.warning('恢复均衡器前级增益失败', e)
			}
		}
		if (gainsDb) {
			for (let i = 0; i < gainsDb.length; i += 1) {
				try {
					await Orpheus.setEqualizerBandGain(i, gainsDb[i])
				} catch {
					// ignore individual band restore error
				}
			}
		}
	}
	if (typeof pq.config_equalizer_limiter_enabled === 'boolean') {
		try {
			await Orpheus.setEqualizerLimiterEnabled(
				pq.config_equalizer_limiter_enabled,
			)
		} catch (e) {
			logger.warning('恢复均衡器限幅器状态失败', e)
		}
	}
	if (typeof pq.config_equalizer_enabled === 'boolean') {
		try {
			await Orpheus.setEqualizerEnabled(pq.config_equalizer_enabled)
		} catch (e) {
			logger.warning('恢复均衡器开关失败', e)
		}
	}
}

function toTightUint8Array(bytes: Uint8Array): Uint8Array {
	if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
		return bytes
	}
	return bytes.slice()
}

/**
 * 从备份文件恢复数据。
 *
 * 使用 SQLite 在线备份 API (`backupDatabaseSync`) 直接原子覆盖活跃的 `expoDb`，
 * 并在恢复前后执行 WAL checkpoint 与 journal_mode 切换，确保所有表（含本地歌单）
 * 完整落盘且不关闭全局单例连接。
 */
export async function restoreBackup(
	filePath: string,
): Promise<RestoreBackupSummary> {
	const backupFile = new File(filePath)

	const zipBytes = backupFile.bytesSync()
	const zip = await JSZip.loadAsync(zipBytes)

	const manifestEntry = zip.file('manifest.json')
	if (!manifestEntry) {
		throw new Error('备份文件无效：缺少 manifest.json')
	}
	const manifestJson = await manifestEntry.async('string')
	const manifest: BackupManifest = JSON.parse(manifestJson)

	if (manifest.version !== BACKUP_VERSION) {
		throw new Error(
			`不支持的备份版本：${String(manifest.version)}。旧版本备份无法安全导入，请使用当前版本重新导出备份。`,
		)
	}

	const dbEntry = zip.file('database.db')
	if (!dbEntry) {
		throw new Error('备份文件无效：缺少 database.db')
	}

	try {
		await queryClient.cancelQueries()
	} catch {
		// ignore query cancellation error
	}

	const cacheDir = new Directory(Paths.cache)
	if (!cacheDir.exists) {
		cacheDir.create()
	}
	const tempFileName = `bbplayer-restore-${Date.now()}.db`
	const tempDbFile = new File(cacheDir, tempFileName)
	const cacheDirPath = decodeURIComponent(
		cacheDir.uri.replace(/^file:\/\//, ''),
	).replace(/\/+$/, '')

	let tempDb: SQLite.SQLiteDatabase | null = null
	let restoredStats = {
		playlists: 0,
		localPlaylists: 0,
		tracks: 0,
	}
	try {
		const rawDbBytes = await dbEntry.async('uint8array')
		// 复制为独立的零偏移 Uint8Array，避免某些解压视图存在非零 byteOffset
		const dbBytes = toTightUint8Array(rawDbBytes)
		tempDbFile.write(dbBytes)

		// 必须使用文件名 + directory 参数 + useNewConnection，避免路径解析错误或命中缓存连接
		tempDb = SQLite.openDatabaseSync(
			tempFileName,
			{ useNewConnection: true },
			cacheDirPath,
		)

		const sourceStats = readDbStats(tempDb)
		if (sourceStats.tableCount === 0) {
			throw new Error('备份文件中的数据库为空或已损坏')
		}

		if (sourceStats.hasPlaylistSyncQueue) {
			tempDb.execSync('DELETE FROM playlist_sync_queue')
		}

		// 先将活跃连接刷盘并临时退出 WAL 模式再执行在线备份，
		// 避免 WAL 模式下因 page_size 差异或未 checkpoint 的旧 WAL 帧导致恢复不完整
		try {
			expoDb.execSync('PRAGMA busy_timeout = 5000;')
			expoDb.execSync('PRAGMA wal_checkpoint(TRUNCATE);')
			expoDb.execSync('PRAGMA journal_mode = DELETE;')
		} catch (pragmaErr) {
			logger.warning(
				'恢复前切换 SQLite journal 模式失败，继续尝试在线备份',
				pragmaErr,
			)
		}

		SQLite.backupDatabaseSync({
			sourceDatabase: tempDb,
			destDatabase: expoDb,
		})

		try {
			expoDb.execSync('PRAGMA foreign_keys = ON;')
			expoDb.execSync('PRAGMA journal_mode = WAL;')
			expoDb.execSync('PRAGMA wal_checkpoint(TRUNCATE);')
		} catch (pragmaErr) {
			logger.warning('恢复后还原 SQLite PRAGMA 失败', pragmaErr)
		}

		const afterStats = readDbStats(expoDb)
		if (
			sourceStats.playlists > 0 &&
			afterStats.playlists !== sourceStats.playlists
		) {
			throw new Error(
				`数据库恢复校验失败：备份含 ${sourceStats.playlists} 个歌单，但恢复后仅写入 ${afterStats.playlists} 个`,
			)
		}

		restoredStats = {
			playlists: afterStats.playlists,
			localPlaylists: afterStats.localPlaylists,
			tracks: afterStats.tracks,
		}

		logger.info('数据库已通过在线备份 API 原子恢复', {
			sourcePlaylists: sourceStats.playlists,
			sourceLocalPlaylists: sourceStats.localPlaylists,
			restoredPlaylists: afterStats.playlists,
			restoredLocalPlaylists: afterStats.localPlaylists,
			restoredTracks: afterStats.tracks,
		})
	} catch (e) {
		try {
			expoDb.execSync('PRAGMA foreign_keys = ON;')
			expoDb.execSync('PRAGMA journal_mode = WAL;')
		} catch {
			// ignore recovery pragma failure
		}
		logger.error('数据库恢复失败', e)
		throw e
	} finally {
		if (tempDb) {
			try {
				tempDb.closeSync()
			} catch {
				// ignore close error on temp db
			}
		}
		deleteTempSqliteFiles(cacheDir, tempFileName)
	}

	// The restored database now owns migration state. Never let this device's
	// legacy MMKV flags seed state for a different database.
	clearLegacyMigrationKeys()

	// 立即对恢复后的数据库补跑缺失的 SQL 与数据迁移，确保旧版备份无需等待重启即可正常查询
	try {
		await migrate(drizzleDb, migrations)
		clearObsoleteLegacyMigrationKeys()
		migrateSortKeysV2()
		migrateSortKeysV3()
		migratePlayHistory()
		migrateIndependentAccountReset()
		migratePlayHistoryToMs()
	} catch (e) {
		logger.warning('恢复后执行数据库迁移失败（重启应用后重试）', e)
	}

	// 在 rehydrate useAppStore 之前先将自定义背景图片写入沙盒目录，确保渲染时路径立即可用
	if (manifest.customMedia?.backgrounds?.length) {
		for (const fileName of manifest.customMedia.backgrounds) {
			const mediaEntry = zip.file(`media/custom_backgrounds/${fileName}`)
			if (!mediaEntry) continue
			try {
				const rawBytes = await mediaEntry.async('uint8array')
				writeCustomBackgroundBytes(fileName, toTightUint8Array(rawBytes))
			} catch (e) {
				logger.warning('恢复自定义背景图片失败', { fileName, error: e })
			}
		}
	}

	if (manifest.mmkv['app-storage']) {
		storage.set('app-storage', manifest.mmkv['app-storage'])
	}
	if (
		manifest.mmkv.startup_screen === 'home' ||
		manifest.mmkv.startup_screen === 'library'
	) {
		setStartupScreen(manifest.mmkv.startup_screen)
	} else if (manifest.mmkv['app-storage']) {
		// 旧备份的偏好仍在 app-storage 中，不能沿用本机已有的独立 key。
		storage.remove('startup_screen')
		getStartupScreen()
	}
	if (manifest.mmkv['shared-playlist-members']) {
		storage.set(
			'shared-playlist-members',
			manifest.mmkv['shared-playlist-members'],
		)
	}
	if (
		Object.prototype.hasOwnProperty.call(
			manifest.mmkv,
			'bilibili_search_history',
		)
	) {
		const rawHistory = manifest.mmkv.bilibili_search_history
		if (typeof rawHistory === 'string') {
			if (rawHistory.trim() === '') {
				storage.remove('bilibili_search_history')
			} else if (isValidSearchHistoryJson(rawHistory)) {
				storage.set('bilibili_search_history', rawHistory)
			} else {
				logger.warning('忽略格式无效的搜索历史备份数据')
			}
		}
	}
	restorePlaybackContextState(manifest.mmkv['playback-context-store'])

	// 立即重新水合 Zustand 状态并同步恢复后的 B 站 Cookie 与设置副作用
	try {
		await useAppStore.persist.rehydrate()
		const appState = useAppStore.getState()
		const restoredCookie = appState.bilibiliCookie
		if (restoredCookie && Object.keys(restoredCookie).length > 0) {
			Orpheus.setBilibiliCookie(serializeCookieObject(restoredCookie))
		}
		const restoredSettings = appState.settings
		void Orpheus.setAllowSimultaneousPlayback(
			restoredSettings.allowSimultaneousPlayback,
		).catch(() => undefined)
		try {
			void Orpheus.setDownloadMaxParallelTasks(
				restoredSettings.downloadMaxParallelTasks,
			)
		} catch {
			// ignore
		}
		try {
			applyAppOrientation(restoredSettings.enableIPadMode ?? false)
		} catch {
			// ignore
		}
		log.setSeverity(restoredSettings.enableDebugLog ? 'debug' : 'info')
		if (manifest.customMedia) {
			cleanupUnusedCustomBackgroundFiles([
				restoredSettings.customBackgroundSearch,
				restoredSettings.customBackgroundLibrary,
				restoredSettings.customBackgroundMy,
			])
			if (restoredSettings.enableTabBackgroundThemeColor) {
				for (const file of [
					restoredSettings.customBackgroundSearch,
					restoredSettings.customBackgroundLibrary,
					restoredSettings.customBackgroundMy,
				]) {
					if (file) {
						void extractTabBackgroundPrimaryColor(file)
					}
				}
			}
		}
	} catch (e) {
		logger.warning('重新加载应用配置失败（重启应用后生效）', e)
	}

	// 恢复自定义头图（不影响本地已安装装扮）
	if (manifest.customMedia) {
		const customHeader = manifest.customMedia.customHeader
		if (customHeader) {
			for (const fileName of customHeader.files ?? []) {
				const headerEntry = zip.file(`media/custom_headers/${fileName}`)
				if (!headerEntry) continue
				try {
					const rawBytes = await headerEntry.async('uint8array')
					writeCustomHeaderBytes(fileName, toTightUint8Array(rawBytes))
				} catch (e) {
					logger.warning('恢复自定义头图失败', { fileName, error: e })
				}
			}
			useSkinStore.getState().setSkinSettings({
				headerSourceMode: 'custom',
				customHeaderSeparateTabs: customHeader.customHeaderSeparateTabs,
				customHeaderUnified: customHeader.customHeaderUnified ?? null,
				customHeaderSearch: customHeader.customHeaderSearch ?? null,
				customHeaderLibrary: customHeader.customHeaderLibrary ?? null,
				customHeaderMy: customHeader.customHeaderMy ?? null,
				headerEnabledTabs: {
					search: customHeader.headerEnabledTabs?.search ?? true,
					library: customHeader.headerEnabledTabs?.library ?? true,
					my: customHeader.headerEnabledTabs?.my ?? true,
				},
			})
			cleanupUnusedCustomHeaderFiles([
				customHeader.customHeaderUnified,
				customHeader.customHeaderSearch,
				customHeader.customHeaderLibrary,
				customHeader.customHeaderMy,
			])
		} else {
			const currentSkin = useSkinStore.getState()
			if (
				currentSkin.headerSourceMode === 'custom' ||
				currentSkin.customHeaderUnified ||
				currentSkin.customHeaderSearch ||
				currentSkin.customHeaderLibrary ||
				currentSkin.customHeaderMy
			) {
				currentSkin.setSkinSettings({
					headerSourceMode: 'skin',
					customHeaderSeparateTabs: false,
					customHeaderUnified: null,
					customHeaderSearch: null,
					customHeaderLibrary: null,
					customHeaderMy: null,
				})
				cleanupUnusedCustomHeaderFiles([])
			}
		}
		try {
			await Image.clearMemoryCache()
		} catch {
			// ignore image cache clear failure
		}
	}

	logger.info('MMKV 数据已恢复')

	// 清空恢复前残留的 Orpheus 播放队列，避免旧队列中的曲目在新数据库中不存在而反复触发 TrackNotFound 报错
	try {
		await Orpheus.clear()
		usePlayerStore.setState({
			orpheusTrack: null,
			internalTrack: null,
			currentIndex: -1,
		})
	} catch (e) {
		logger.warning('清理恢复前的播放队列失败', e)
	}

	await restoreOrpheusSettings(manifest.orpheus)
	logger.info('Orpheus 配置已恢复')

	// 若恢复后的账号已登录云端共享歌单，自动补全本地缺失的云端共享歌单
	let cloudRestoredPlaylists = 0
	if (useAppStore.getState().bbplayerToken) {
		try {
			const cloudResult = await sharedPlaylistFacade.restoreFromCloud()
			if (cloudResult.isOk()) {
				cloudRestoredPlaylists = cloudResult.value.restored
				if (cloudRestoredPlaylists > 0) {
					logger.info('已从云端补充恢复共享歌单', {
						restored: cloudRestoredPlaylists,
					})
				}
			} else {
				logger.warning('从云端补充恢复共享歌单失败（其余数据已恢复）', {
					error: cloudResult.error.message,
				})
			}
		} catch (e) {
			logger.warning('从云端补充恢复共享歌单异常（其余数据已恢复）', e)
		}
	}

	// 清空前端查询缓存，确保所有页面立即从恢复后的数据库拉取最新数据
	queryClient.clear()

	return {
		playlists: restoredStats.playlists + cloudRestoredPlaylists,
		localPlaylists: restoredStats.localPlaylists + cloudRestoredPlaylists,
		tracks: restoredStats.tracks,
		cloudRestoredPlaylists,
	}
}
