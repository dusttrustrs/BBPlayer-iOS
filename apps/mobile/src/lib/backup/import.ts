import { Orpheus } from '@bbplayer/orpheus'
import { Directory, File, Paths } from 'expo-file-system'
import * as SQLite from 'expo-sqlite'
import JSZip from 'jszip'

import { restorePlaybackContextState } from '@/hooks/stores/playbackContextStore'
import useAppStore, { serializeCookieObject } from '@/hooks/stores/useAppStore'
import { queryClient } from '@/lib/config/queryClient'
import { expoDb } from '@/lib/db/db'
import { clearLegacyMigrationKeys } from '@/lib/db/migrations'
import log from '@/utils/log'
import { storage } from '@/utils/mmkv'
import { getStartupScreen, setStartupScreen } from '@/utils/startup-screen'

import { BACKUP_VERSION } from './types'
import type { BackupManifest } from './types'

const logger = log.extend('backup.import')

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

/**
 * 从备份文件恢复数据。
 *
 * 使用 SQLite 在线备份 API (`backupDatabaseSync`) 直接原子覆盖活跃的 `expoDb`，
 * 避免关闭全局单例连接导致 `AccessClosedResourceException` 级联报错。
 */
export async function restoreBackup(filePath: string): Promise<void> {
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
	try {
		const dbBytes = await dbEntry.async('uint8array')
		tempDbFile.write(dbBytes)

		// 必须使用文件名 + directory 参数，切勿直接将 file:// URI 当作 databaseName 传入
		tempDb = SQLite.openDatabaseSync(tempFileName, undefined, cacheDirPath)

		const tables = tempDb.getAllSync<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		)
		if (tables.length === 0) {
			throw new Error('备份文件中的数据库为空或已损坏')
		}

		if (tables.some((t) => t.name === 'playlist_sync_queue')) {
			tempDb.execSync('DELETE FROM playlist_sync_queue')
		}

		// 使用 SQLite 在线备份 API 原子写入活跃连接，不关闭全局 expoDb，防止后续查询与重试全部崩溃
		SQLite.backupDatabaseSync({
			sourceDatabase: tempDb,
			destDatabase: expoDb,
		})
		expoDb.execSync('PRAGMA foreign_keys = ON;')
		expoDb.execSync('PRAGMA journal_mode = WAL;')

		logger.info('数据库已通过在线备份 API 原子恢复')
	} catch (e) {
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

	try {
		if (manifest.orpheus) {
			Orpheus.importData(manifest.orpheus)
		}
		logger.info('Orpheus 配置已恢复')
	} catch (e) {
		logger.warning('恢复 Orpheus 队列配置失败（其余数据已恢复）', e)
	}

	// 清空前端查询缓存，确保所有页面立即从恢复后的数据库拉取最新数据
	queryClient.clear()
}
