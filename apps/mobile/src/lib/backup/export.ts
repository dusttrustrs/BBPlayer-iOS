import { Orpheus } from '@bbplayer/orpheus'
import { Directory, File, Paths } from 'expo-file-system'
import JSZip from 'jszip'

import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import { expoDb } from '@/lib/db/db'
import { readCustomBackgroundBytes } from '@/lib/theme/customBackground'
import { readCustomHeaderBytes } from '@/lib/theme/customHeader'
import log from '@/utils/log'
import { storage } from '@/utils/mmkv'
import { getStartupScreen } from '@/utils/startup-screen'

import { BACKUP_VERSION } from './types'
import type { BackupCustomHeader, BackupManifest } from './types'

const logger = log.extend('backup.export')

/**
 * 创建完整备份文件，返回备份文件的 URI。
 *
 * 备份是 ZIP 格式，包含：
 * - `database.db`   — VACUUM INTO 生成的 SQLite 快照
 * - `manifest.json` — 所有 MMKV 和 Orpheus 配置数据
 * - `media/`        — 正在使用中的自定义背景图片与自定义头图（不含装扮）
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

		const dbBytes = dbBackupFile.bytesSync()

		const appState = useAppStore.getState()
		let appStorageRaw = storage.getString('app-storage') ?? ''
		if (!appStorageRaw) {
			appStorageRaw = JSON.stringify({
				state: {
					bilibiliCookie: appState.bilibiliCookie,
					bilibiliUserInfo: appState.bilibiliUserInfo,
					bbplayerToken: appState.bbplayerToken,
					bbplayerAccount: appState.bbplayerAccount,
					settings: appState.settings,
				},
				version: 6,
			})
		}

		let orpheusData: BackupManifest['orpheus']
		try {
			orpheusData = Orpheus.exportData()
		} catch {
			orpheusData = { playerQueue: {}, loudness: {} }
		}

		const playerQueue: Record<string, boolean | string | number> = {
			...orpheusData.playerQueue,
		}
		try {
			playerQueue.config_spectrum_visualizer_enabled =
				Orpheus.isSpectrumVisualizerEnabled
		} catch {
			// ignore
		}
		playerQueue.config_spectrum_visualizer_style =
			appState.settings.spectrumVisualizerStyle === 'wave' ? 'wave' : 'native'
		try {
			playerQueue.config_restore_position_enabled =
				Orpheus.restorePlaybackPositionEnabled
		} catch {
			// ignore
		}
		try {
			playerQueue.config_loudness_normalization_enabled =
				Orpheus.loudnessNormalizationEnabled
		} catch {
			// ignore
		}
		try {
			playerQueue.config_autoplay_on_start_enabled =
				Orpheus.autoplayOnStartEnabled
		} catch {
			// ignore
		}
		try {
			if (
				typeof Orpheus.preferredBilibiliCdn === 'string' &&
				Orpheus.preferredBilibiliCdn
			) {
				playerQueue.config_bilibili_cdn = Orpheus.preferredBilibiliCdn
			}
		} catch {
			// ignore
		}
		try {
			if (
				typeof Orpheus.preferredAudioQuality === 'string' &&
				Orpheus.preferredAudioQuality
			) {
				playerQueue.config_preferred_audio_quality =
					Orpheus.preferredAudioQuality
			}
		} catch {
			// ignore
		}
		try {
			if (typeof Orpheus.getAppVolume === 'function') {
				const appVolume = Orpheus.getAppVolume()
				if (
					typeof appVolume === 'number' &&
					Number.isFinite(appVolume) &&
					appVolume >= 0 &&
					appVolume <= 1
				) {
					playerQueue.config_app_volume = appVolume
				}
			}
		} catch {
			// ignore
		}
		try {
			const eq = await Orpheus.getEqualizerSettings()
			if (eq && typeof eq === 'object') {
				playerQueue.config_equalizer_enabled = eq.enabled
				if (typeof eq.preampDb === 'number' && Number.isFinite(eq.preampDb)) {
					playerQueue.config_equalizer_preamp_db = eq.preampDb
				}
				playerQueue.config_equalizer_limiter_enabled = eq.limiterEnabled
				if (Array.isArray(eq.gainsDb)) {
					playerQueue.config_equalizer_gains_db_json = JSON.stringify(
						eq.gainsDb,
					)
				}
				playerQueue.config_equalizer_active_preset = eq.activePresetId ?? ''
			}
		} catch {
			// ignore
		}
		try {
			const customPresetsJson = await Orpheus.getCustomEqualizerPresetsJson()
			if (typeof customPresetsJson === 'string') {
				playerQueue.config_equalizer_custom_presets_json = customPresetsJson
			}
		} catch {
			// ignore
		}

		const zip = new JSZip()

		// 2. 导出正在使用中的自定义背景图片（不导出未使用缓存，不导出装扮）
		const settings = appState.settings
		const bgCandidates =
			settings.customBackgroundSeparateTabs === false
				? [
						settings.customBackgroundSearch ??
							settings.customBackgroundLibrary ??
							settings.customBackgroundMy,
					]
				: [
						settings.customBackgroundSearch,
						settings.customBackgroundLibrary,
						settings.customBackgroundMy,
					]
		const seenBg = new Set<string>()
		const backedUpBackgrounds: string[] = []
		for (const candidate of bgCandidates) {
			const media = readCustomBackgroundBytes(candidate)
			if (!media || seenBg.has(media.fileName)) continue
			seenBg.add(media.fileName)
			zip.file(`media/custom_backgrounds/${media.fileName}`, media.bytes, {
				compression: 'STORE',
			})
			backedUpBackgrounds.push(media.fileName)
		}

		// 3. 导出正在使用中的自定义头图（仅当启用了自定义头图时，不含装扮）
		const skinState = useSkinStore.getState()
		let customHeaderBackup: BackupCustomHeader | undefined
		if (skinState.headerSourceMode === 'custom') {
			const separate = skinState.customHeaderSeparateTabs
			const activeUnified = separate
				? null
				: (skinState.customHeaderUnified ?? null)
			const activeSearch = separate
				? (skinState.customHeaderSearch ?? null)
				: null
			const activeLibrary = separate
				? (skinState.customHeaderLibrary ?? null)
				: null
			const activeMy = separate ? (skinState.customHeaderMy ?? null) : null
			const headerCandidates = separate
				? [activeSearch, activeLibrary, activeMy]
				: [activeUnified]
			const seenHeaders = new Set<string>()
			const backedUpHeaderFiles: string[] = []
			for (const candidate of headerCandidates) {
				const media = readCustomHeaderBytes(candidate)
				if (!media || seenHeaders.has(media.fileName)) continue
				seenHeaders.add(media.fileName)
				zip.file(`media/custom_headers/${media.fileName}`, media.bytes, {
					compression: 'STORE',
				})
				backedUpHeaderFiles.push(media.fileName)
			}
			const hasAnyCustomHeader =
				backedUpHeaderFiles.length > 0 ||
				headerCandidates.some(
					(c) => typeof c === 'string' && /^https?:\/\//.test(c.trim()),
				)
			if (hasAnyCustomHeader) {
				customHeaderBackup = {
					headerSourceMode: 'custom',
					customHeaderSeparateTabs: separate,
					customHeaderUnified: activeUnified,
					customHeaderSearch: activeSearch,
					customHeaderLibrary: activeLibrary,
					customHeaderMy: activeMy,
					headerEnabledTabs: {
						search: skinState.headerEnabledTabs?.search ?? true,
						library: skinState.headerEnabledTabs?.library ?? true,
						my: skinState.headerEnabledTabs?.my ?? true,
					},
					files: backedUpHeaderFiles,
				}
			}
		}

		const manifest: BackupManifest = {
			version: BACKUP_VERSION,
			exportedAt: new Date().toISOString(),
			mmkv: {
				startup_screen: getStartupScreen(),
				'app-storage': appStorageRaw,
				'playback-context-store':
					storage.getString('playback-context-store') ?? '',
				'shared-playlist-members':
					storage.getString('shared-playlist-members') ?? '',
				bilibili_search_history:
					storage.getString('bilibili_search_history') ?? '',
			},
			orpheus: {
				playerQueue,
				loudness: orpheusData.loudness ?? {},
			},
			customMedia: {
				backgrounds: backedUpBackgrounds,
				...(customHeaderBackup ? { customHeader: customHeaderBackup } : {}),
			},
		}

		zip.file('database.db', dbBytes, { binary: true, compression: 'STORE' })
		zip.file('manifest.json', JSON.stringify(manifest, null, 2), {
			compression: 'STORE',
		})

		const zipData = await zip.generateAsync({
			type: 'uint8array',
			compression: 'STORE',
		})
		const zipFile = new File(cacheDir, 'bbplayer-backup.bbplayer')
		zipFile.write(zipData)

		logger.info('备份创建完成', {
			uri: zipFile.uri,
			backgrounds: backedUpBackgrounds.length,
			customHeaders: customHeaderBackup?.files.length ?? 0,
		})
		return zipFile.uri
	} finally {
		if (dbBackupFile.exists) {
			dbBackupFile.delete()
		}
	}
}
