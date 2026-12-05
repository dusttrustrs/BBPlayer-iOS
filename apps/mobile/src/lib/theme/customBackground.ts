import { Orpheus } from '@bbplayer/orpheus'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system'
import { Platform } from 'react-native'

const CUSTOM_BG_DIR_NAME = 'custom_backgrounds'

function getCustomBgDirectory(): FileSystem.Directory {
	const dir = new FileSystem.Directory(
		FileSystem.Paths.document,
		CUSTOM_BG_DIR_NAME,
	)
	if (!dir.exists) {
		dir.create({ intermediates: true, idempotent: true })
	}
	return dir
}

/**
 * 唤起系统相册选取单张图片（iOS 使用原生 PHPickerViewController 相册，Android 回退至图片选择器）
 */
export async function pickImageFromAlbum(): Promise<string | null> {
	const orpheusAny = Orpheus as unknown as {
		pickPhotoFromLibrary?: () => Promise<string | null | undefined>
	}

	if (
		Platform.OS === 'ios' &&
		typeof orpheusAny.pickPhotoFromLibrary === 'function'
	) {
		const pickedUri = await orpheusAny.pickPhotoFromLibrary()
		return pickedUri && pickedUri.trim().length > 0 ? pickedUri : null
	}

	const result = await DocumentPicker.getDocumentAsync({
		type: 'image/*',
		copyToCacheDirectory: true,
		multiple: false,
	})
	if (result.canceled || result.assets.length === 0) {
		return null
	}
	return result.assets[0]?.uri ?? null
}

/**
 * 将选取的临时图片复制到 Documents/custom_backgrounds 持久化目录，返回相对文件名（避免 iOS 覆盖更新后沙盒 UUID 变更导致失效）
 */
export async function saveCustomBackgroundFile(
	sourceUri: string,
	slot: 'search' | 'library' | 'my' | 'unified',
): Promise<string> {
	const dir = getCustomBgDirectory()
	const sourceFile = new FileSystem.File(sourceUri)
	const rawExt = sourceUri.split('?')[0]?.split('.').pop()?.toLowerCase()
	const ext =
		rawExt && ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(rawExt)
			? rawExt
			: 'jpg'
	const fileName = `bg_${slot}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`
	const destFile = new FileSystem.File(dir, fileName)
	if (destFile.exists) {
		destFile.delete()
	}
	await Promise.resolve(sourceFile.copy(destFile))
	return fileName
}

/**
 * 将存储的文件名解析为当前沙盒下的真实可渲染 file:// URI
 */
export function resolveCustomBackgroundUri(
	savedValue?: string | null,
): string | null {
	if (!savedValue || !savedValue.trim()) return null
	const trimmed = savedValue.trim()
	if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
		return trimmed
	}
	const fileName = trimmed.split('/').pop()
	if (!fileName) return null
	try {
		const dir = new FileSystem.Directory(
			FileSystem.Paths.document,
			CUSTOM_BG_DIR_NAME,
		)
		const file = new FileSystem.File(dir, fileName)
		if (!file.exists) return null
		return file.uri
	} catch {
		return null
	}
}

/**
 * 清理不再被任何主页引用的历史背景图片缓存文件
 */
export function cleanupUnusedCustomBackgroundFiles(
	activeValues: Array<string | null | undefined>,
): void {
	try {
		const dir = new FileSystem.Directory(
			FileSystem.Paths.document,
			CUSTOM_BG_DIR_NAME,
		)
		if (!dir.exists) return
		const keepSet = new Set(
			activeValues
				.filter((v): v is string => Boolean(v && v.trim()))
				.map((v) => v.trim().split('/').pop() ?? ''),
		)
		const entries = dir.list()
		for (const entry of entries) {
			if (entry instanceof FileSystem.File && !keepSet.has(entry.name)) {
				try {
					entry.delete()
				} catch {
					// ignore single file cleanup failure
				}
			}
		}
	} catch {
		// ignore directory cleanup failure
	}
}

function sanitizeCustomBackgroundFileName(
	rawName?: string | null,
): string | null {
	if (!rawName) return null
	const trimmed = rawName.trim()
	if (
		!trimmed ||
		trimmed.startsWith('http://') ||
		trimmed.startsWith('https://')
	) {
		return null
	}
	const fileName = trimmed.split('/').pop() ?? ''
	if (
		!fileName ||
		fileName === '.' ||
		fileName === '..' ||
		fileName.includes('/') ||
		fileName.includes('\\') ||
		fileName.includes('\0')
	) {
		return null
	}
	return fileName
}

/**
 * 读取已保存的自定义背景图原始字节，供备份打包使用
 */
export function readCustomBackgroundBytes(
	savedValue?: string | null,
): { fileName: string; bytes: Uint8Array } | null {
	const fileName = sanitizeCustomBackgroundFileName(savedValue)
	if (!fileName) return null
	try {
		const dir = new FileSystem.Directory(
			FileSystem.Paths.document,
			CUSTOM_BG_DIR_NAME,
		)
		const file = new FileSystem.File(dir, fileName)
		if (!file.exists) return null
		return {
			fileName,
			bytes: Uint8Array.from(file.bytesSync()),
		}
	} catch {
		return null
	}
}

/**
 * 将备份中的自定义背景图写入 Documents/custom_backgrounds 目录
 */
export function writeCustomBackgroundBytes(
	rawFileName: string,
	bytes: Uint8Array,
): string | null {
	const trimmed = rawFileName.trim()
	if (
		!trimmed ||
		trimmed === '.' ||
		trimmed === '..' ||
		trimmed.includes('/') ||
		trimmed.includes('\\') ||
		trimmed.includes('\0') ||
		trimmed.startsWith('http://') ||
		trimmed.startsWith('https://')
	) {
		return null
	}
	try {
		const dir = getCustomBgDirectory()
		const destFile = new FileSystem.File(dir, trimmed)
		if (destFile.exists) {
			destFile.delete()
		}
		destFile.write(Uint8Array.from(bytes))
		return trimmed
	} catch {
		return null
	}
}
