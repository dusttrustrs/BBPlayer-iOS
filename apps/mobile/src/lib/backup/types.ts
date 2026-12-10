/**
 * v2 backups require database-owned JS migration records and cannot be
 * safely reconstructed from legacy MMKV flags.
 */
export const BACKUP_VERSION = 2

/** 自定义头图备份配置（仅当用户启用了自定义头图时导出，不含装扮）。 */
export interface BackupCustomHeader {
	headerSourceMode: 'custom'
	customHeaderSeparateTabs: boolean
	customHeaderUnified: string | null
	customHeaderSearch: string | null
	customHeaderLibrary: string | null
	customHeaderMy: string | null
	headerEnabledTabs: {
		search: boolean
		library: boolean
		my: boolean
	}
	files: string[]
}

/** 备份中的自定义背景图片与自定义头图媒体清单（不含装扮）。 */
export interface BackupCustomMedia {
	backgrounds: string[]
	customHeader?: BackupCustomHeader
}

/** 备份清单，嵌入 ZIP 文件的 manifest.json。 */
export interface BackupManifest {
	version: typeof BACKUP_VERSION
	exportedAt: string
	mmkv: {
		'app-storage': string
		startup_screen?: 'home' | 'library'
		'playback-context-store'?: string
		'shared-playlist-members': string
		bilibili_search_history?: string
	}
	orpheus: OrpheusBackupData
	customMedia?: BackupCustomMedia
}

/** Orpheus 原生端 exportData() 返回的数据结构。 */
export interface OrpheusBackupData {
	playerQueue: Record<string, boolean | string | number>
	loudness: Record<string, number>
}
