import { Orpheus } from '@bbplayer/orpheus'
import * as Application from 'expo-application'
import * as FileSystem from 'expo-file-system'
import { Image } from 'expo-image'

import { lyricsQueryKeys } from '@/hooks/queries/lyrics'
import useAppStore from '@/hooks/stores/useAppStore'
import { queryClient } from '@/lib/config/queryClient'
import {
	ensureAvatarPersisted,
	notifyImageCacheCleared,
} from '@/lib/storage/accountAvatarCache'

const SYSTEM_MANAGED_CACHE_DIRS = new Set([
	'com.apple.dyld',
	'com.apple.metal',
	'com.apple.opengl',
	'com.apple.nsurlsessiond',
	'Snapshots',
])
const SD_IMAGE_CACHE_DIR = 'com.hackemist.SDImageCache'
const URL_CACHE_PROTECTED_FILES = new Set([
	'Cache.db',
	'Cache.db-shm',
	'Cache.db-wal',
])

function getBundleCacheDirNames(): Set<string> {
	const names = new Set<string>(['com.roitium.bbplayer'])
	if (Application.applicationId) {
		names.add(Application.applicationId)
	}
	return names
}

export interface IOSStorageBreakdown {
	totalDiskBytes: number
	availableDiskBytes: number
	cacheBytes: number
	lyricsBytes: number
	downloadsBytes: number
	otherAppBytes: number
	appTotalBytes: number
}

export interface ClearIOSAppCacheResult {
	beforeBytes: number
	afterBytes: number
	freedBytes: number
	breakdown: IOSStorageBreakdown
}

/**
 * 递归统计目录占用字节数（支持 expo-file-system v57 Directory / File API）
 */
function measureDirectorySizeSync(
	dir: FileSystem.Directory,
	skipNames?: ReadonlySet<string>,
): number {
	try {
		if (!dir.exists) return 0
		let total = 0
		const entries = dir.list()
		for (const entry of entries) {
			if (skipNames?.has(entry.name)) {
				continue
			}
			if (entry instanceof FileSystem.File) {
				try {
					total += entry.size ?? 0
				} catch {
					// 忽略无权读取的单个文件
				}
			} else if (entry instanceof FileSystem.Directory) {
				total += measureDirectorySizeSync(entry)
			}
		}
		return total
	} catch {
		return 0
	}
}

function measureClearableCacheBytesSync(
	cacheDir: FileSystem.Directory,
): number {
	try {
		if (!cacheDir.exists) return 0
		const bundleDirs = getBundleCacheDirNames()
		let total = 0
		for (const entry of cacheDir.list()) {
			if (SYSTEM_MANAGED_CACHE_DIRS.has(entry.name)) {
				continue
			}
			if (entry instanceof FileSystem.File) {
				try {
					total += entry.size ?? 0
				} catch {
					// 忽略无权读取的单个文件
				}
			} else if (entry instanceof FileSystem.Directory) {
				if (bundleDirs.has(entry.name)) {
					total += measureDirectorySizeSync(entry, URL_CACHE_PROTECTED_FILES)
				} else {
					total += measureDirectorySizeSync(entry)
				}
			}
		}
		return total
	} catch {
		return 0
	}
}

function clearDirectoryContentsSync(
	dir: FileSystem.Directory,
	skipNames?: ReadonlySet<string>,
): void {
	try {
		if (!dir.exists) return
		const entries = dir.list()
		for (const entry of entries) {
			if (skipNames?.has(entry.name)) {
				continue
			}
			try {
				entry.delete()
			} catch {
				// 忽略系统占用或只读条目
			}
		}
	} catch {
		// 忽略目录不可访问异常
	}
}

function clearFilesKeepingDirsSync(dir: FileSystem.Directory): void {
	try {
		if (!dir.exists) return
		for (const entry of dir.list()) {
			if (entry instanceof FileSystem.File) {
				try {
					entry.delete()
				} catch {
					// 忽略正在占用的文件
				}
			} else if (entry instanceof FileSystem.Directory) {
				clearFilesKeepingDirsSync(entry)
			}
		}
	} catch {
		// 忽略目录不可访问异常
	}
}

/**
 * 异步统计 iOS 端 BBPlayer 各分类存储占用以及设备总存储容量
 */
export async function getIOSStorageBreakdown(): Promise<IOSStorageBreakdown> {
	// 让出一帧避免阻塞页面转场动画
	await new Promise<void>((resolve) => setTimeout(resolve, 0))

	const totalDiskBytes = Math.max(0, FileSystem.Paths.totalDiskSpace || 0)
	const availableDiskBytes = Math.max(
		0,
		FileSystem.Paths.availableDiskSpace || 0,
	)

	const cacheDir = new FileSystem.Directory(FileSystem.Paths.cache)
	const docsDir = new FileSystem.Directory(FileSystem.Paths.document)
	const lyricsDir = new FileSystem.Directory(
		FileSystem.Paths.document,
		'lyrics',
	)
	const downloadsDir = new FileSystem.Directory(
		FileSystem.Paths.document,
		'downloads',
	)

	const totalCacheDirBytes = measureDirectorySizeSync(cacheDir)
	const cacheBytes = measureClearableCacheBytesSync(cacheDir)
	const systemCacheBytes = Math.max(0, totalCacheDirBytes - cacheBytes)
	const lyricsBytes = measureDirectorySizeSync(lyricsDir)
	const downloadsBytes = measureDirectorySizeSync(downloadsDir)
	const docsTotalBytes = measureDirectorySizeSync(docsDir)
	const otherAppBytes =
		Math.max(0, docsTotalBytes - lyricsBytes - downloadsBytes) +
		systemCacheBytes
	const appTotalBytes =
		cacheBytes + lyricsBytes + downloadsBytes + otherAppBytes

	return {
		totalDiskBytes,
		availableDiskBytes,
		cacheBytes,
		lyricsBytes,
		downloadsBytes,
		otherAppBytes,
		appTotalBytes,
	}
}

/**
 * 清理软件缓存（图片磁盘/内存缓存 + 临时目录 + 播放器流缓存）
 */
export async function clearIOSAppCache(): Promise<ClearIOSAppCacheResult> {
	const cacheDir = new FileSystem.Directory(FileSystem.Paths.cache)
	const beforeBytes = measureClearableCacheBytesSync(cacheDir)

	const appState = useAppStore.getState()
	await Promise.allSettled([
		ensureAvatarPersisted('bbplayer', appState.bbplayerAccount?.face),
		ensureAvatarPersisted('bilibili', appState.bilibiliUserInfo?.face),
	])
	try {
		await Image.clearDiskCache()
	} catch {
		// 忽略单项缓存清理失败
	}
	try {
		await Image.clearMemoryCache()
	} catch {
		// 忽略内存缓存清理失败
	}
	try {
		await Orpheus.clearPlaybackCache()
	} catch {
		// iOS 端如未实现独立流缓存目录则忽略
	}

	const bundleDirs = getBundleCacheDirNames()
	try {
		if (cacheDir.exists) {
			for (const entry of cacheDir.list()) {
				if (SYSTEM_MANAGED_CACHE_DIRS.has(entry.name)) {
					continue
				}
				if (
					entry instanceof FileSystem.Directory &&
					entry.name === SD_IMAGE_CACHE_DIR
				) {
					clearFilesKeepingDirsSync(entry)
					continue
				}
				if (
					entry instanceof FileSystem.Directory &&
					bundleDirs.has(entry.name)
				) {
					clearDirectoryContentsSync(entry, URL_CACHE_PROTECTED_FILES)
					continue
				}
				try {
					entry.delete()
				} catch {
					// 忽略系统占用或只读条目
				}
			}
		}
	} catch {
		// 忽略目录不可访问异常
	}

	notifyImageCacheCleared()

	const breakdown = await getIOSStorageBreakdown()
	const freedBytes = Math.max(0, beforeBytes - breakdown.cacheBytes)
	return {
		beforeBytes,
		afterBytes: breakdown.cacheBytes,
		freedBytes,
		breakdown,
	}
}

/**
 * 清空歌词缓存（Documents/lyrics 及内存查询缓存）
 */
export async function clearIOSLyricsCache(): Promise<void> {
	const lyricsDir = new FileSystem.Directory(
		FileSystem.Paths.document,
		'lyrics',
	)
	clearDirectoryContentsSync(lyricsDir)
	await queryClient.invalidateQueries({ queryKey: lyricsQueryKeys.all })
}

/**
 * 清空全部已下载与缓存的离线歌曲
 */
export async function clearIOSDownloadedSongs(): Promise<void> {
	try {
		await Orpheus.removeAllDownloads()
	} catch {
		// 即使原生列表已空也确保磁盘目录被清空
	}
	const downloadsDir = new FileSystem.Directory(
		FileSystem.Paths.document,
		'downloads',
	)
	clearDirectoryContentsSync(downloadsDir)
}
