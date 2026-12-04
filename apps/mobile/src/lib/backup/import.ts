import { Orpheus } from '@bbplayer/orpheus'
import { migrate } from 'drizzle-orm/expo-sqlite/migrator'
import { Directory, File, Paths } from 'expo-file-system'
import * as SQLite from 'expo-sqlite'
import JSZip from 'jszip'

import { restorePlaybackContextState } from '@/hooks/stores/playbackContextStore'
import useAppStore, { serializeCookieObject } from '@/hooks/stores/useAppStore'
import { usePlayerStore } from '@/hooks/stores/usePlayerStore'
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
import log from '@/utils/log'
import { storage } from '@/utils/mmkv'
import { getStartupScreen, setStartupScreen } from '@/utils/startup-screen'

import migrations from '../../../drizzle/migrations'

import { BACKUP_VERSION } from './types'
import type { BackupManifest } from './types'

const logger = log.extend('backup.import')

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
		const dbBytes = Uint8Array.from(rawDbBytes)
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
		expoDb.execSync('PRAGMA wal_checkpoint(TRUNCATE);')
		expoDb.execSync('PRAGMA journal_mode = DELETE;')

		SQLite.backupDatabaseSync({
			sourceDatabase: tempDb,
			destDatabase: expoDb,
		})

		expoDb.execSync('PRAGMA foreign_keys = ON;')
		expoDb.execSync('PRAGMA journal_mode = WAL;')
		expoDb.execSync('PRAGMA wal_checkpoint(TRUNCATE);')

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
	restorePlaybackContextState(manifest.mmkv['playback-context-store'])

	// 立即重新水合 Zustand 状态并同步恢复后的 B 站 Cookie 到 Orpheus，避免内存旧状态覆盖刚写入的 MMKV
	try {
		await useAppStore.persist.rehydrate()
		const restoredCookie = useAppStore.getState().bilibiliCookie
		if (restoredCookie && Object.keys(restoredCookie).length > 0) {
			Orpheus.setBilibiliCookie(serializeCookieObject(restoredCookie))
		}
	} catch (e) {
		logger.warning('重新加载应用配置失败（重启应用后生效）', e)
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

	try {
		if (manifest.orpheus) {
			Orpheus.importData(manifest.orpheus)
		}
		logger.info('Orpheus 配置已恢复')
	} catch (e) {
		logger.warning('恢复 Orpheus 队列配置失败（其余数据已恢复）', e)
	}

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
