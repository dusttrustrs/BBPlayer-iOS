import { Orpheus } from '@bbplayer/orpheus'
import { Directory, File, Paths } from 'expo-file-system'
import JSZip from 'jszip'

import { expoDb } from '@/lib/db/db'
import log from '@/utils/log'
import { storage } from '@/utils/mmkv'
import { getStartupScreen } from '@/utils/startup-screen'

import { BACKUP_VERSION } from './types'
import type { BackupManifest } from './types'

const logger = log.extend('backup.export')

/**
 * 创建完整备份文件，返回备份文件的 URI。
 *
 * 备份是 ZIP 格式，包含：
 * - `database.db`   — VACUUM INTO 生成的 SQLite 快照
 * - `manifest.json` — 所有 MMKV 和 Orpheus 配置数据
 */
export async function createBackup(): Promise<string> {
	const cacheDir = new Directory(Paths.cache)
	const dbBackupFile = new File(cacheDir, 'backup-db.db')

	try {
		if (dbBackupFile.exists) {
			dbBackupFile.delete()
		}
		// 1. SQLite 快照：先 checkpoint WAL 再执行 VACUUM INTO，保证包含所有最新本地歌单写入
		try {
			expoDb.execSync('PRAGMA wal_checkpoint(TRUNCATE);')
		} catch {
			// ignore checkpoint warning if another reader holds WAL
		}
		const decodedPath = decodeURIComponent(
			dbBackupFile.uri.replace(/^file:\/\//, ''),
		).replaceAll("'", "''")
		expoDb.execSync(`VACUUM INTO '${decodedPath}'`)
		const playlistCount =
			expoDb.getFirstSync<{ count: number }>(
				'SELECT COUNT(*) AS count FROM playlists',
			)?.count ?? 0
		const localPlaylistCount =
			expoDb.getFirstSync<{ count: number }>(
				"SELECT COUNT(*) AS count FROM playlists WHERE type = 'local'",
			)?.count ?? 0
		const trackCount =
			expoDb.getFirstSync<{ count: number }>(
				'SELECT COUNT(*) AS count FROM tracks',
			)?.count ?? 0
		logger.info('数据库快照已创建', {
			playlists: playlistCount,
			localPlaylists: localPlaylistCount,
			tracks: trackCount,
		})

		const dbBase64 = dbBackupFile.base64Sync()

		let orpheusData: BackupManifest['orpheus']
		try {
			orpheusData = Orpheus.exportData()
		} catch {
			orpheusData = { playerQueue: {}, loudness: {} }
		}

		const manifest: BackupManifest = {
			version: BACKUP_VERSION,
			exportedAt: new Date().toISOString(),
			mmkv: {
				startup_screen: getStartupScreen(),
				'app-storage': storage.getString('app-storage') ?? '',
				'playback-context-store':
					storage.getString('playback-context-store') ?? '',
				'shared-playlist-members':
					storage.getString('shared-playlist-members') ?? '',
			},
			orpheus: orpheusData,
		}

		const zip = new JSZip()
		zip.file('database.db', dbBase64, { base64: true })
		zip.file('manifest.json', JSON.stringify(manifest, null, 2))

		const zipData = await zip.generateAsync({ type: 'uint8array' })
		const zipFile = new File(cacheDir, 'bbplayer-backup.bbplayer')
		zipFile.write(zipData)

		logger.info('备份创建完成', { uri: zipFile.uri })
		return zipFile.uri
	} finally {
		if (dbBackupFile.exists) {
			dbBackupFile.delete()
		}
	}
}
