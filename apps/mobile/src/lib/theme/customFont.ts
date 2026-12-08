import { registerCustomFont, unregisterCustomFont } from '@bbplayer/orpheus'
import * as DocumentPicker from 'expo-document-picker'
import * as FileSystem from 'expo-file-system'
import { loadAsync } from 'expo-font'
import { Platform } from 'react-native'

const CUSTOM_FONT_DIR_NAME = 'custom_fonts'
const SUPPORTED_FONT_EXTENSIONS = new Set(['ttf', 'ttc'])

const registeredFontUriToFamily = new Map<string, string>()

function getCustomFontDirectory(): FileSystem.Directory {
	const dir = new FileSystem.Directory(
		FileSystem.Paths.document,
		CUSTOM_FONT_DIR_NAME,
	)
	if (!dir.exists) {
		dir.create({ intermediates: true, idempotent: true })
	}
	return dir
}

function sanitizeFontFileName(rawName?: string | null): string | null {
	if (!rawName) return null
	const fileName = rawName.trim().split('/').pop() ?? ''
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

function extractExtension(nameOrUri?: string | null): string | null {
	if (!nameOrUri) return null
	const clean = nameOrUri.split('?')[0]?.split('#')[0] ?? ''
	const ext = clean.split('.').pop()?.toLowerCase().trim()
	return ext && ext.length > 0 ? ext : null
}

function stripExtension(fileName: string): string {
	return fileName.replace(/\.(ttf|ttc)$/i, '').trim()
}

export function resolveCustomFontUri(
	savedFileName?: string | null,
): string | null {
	const fileName = sanitizeFontFileName(savedFileName)
	if (!fileName) return null
	try {
		const dir = new FileSystem.Directory(
			FileSystem.Paths.document,
			CUSTOM_FONT_DIR_NAME,
		)
		const file = new FileSystem.File(dir, fileName)
		return file.exists ? file.uri : null
	} catch {
		return null
	}
}

/**
 * 在应用启动或设置恢复时同步确保自定义字体已向 CoreText 注册，返回可传入 fontFamily 的家族名称。
 */
export function ensureCustomFontRegisteredSync(
	savedFileName?: string | null,
	fallbackFamily?: string | null,
): string | null {
	const uri = resolveCustomFontUri(savedFileName)
	if (!uri) return null

	const cached = registeredFontUriToFamily.get(uri)
	if (cached) return cached

	if (Platform.OS === 'ios') {
		const result = registerCustomFont(uri)
		if (result?.familyName) {
			registeredFontUriToFamily.set(uri, result.familyName)
			return result.familyName
		}
		if (fallbackFamily && fallbackFamily.trim().length > 0) {
			return fallbackFamily.trim()
		}
		return null
	}

	if (fallbackFamily && fallbackFamily.trim().length > 0) {
		const alias = fallbackFamily.trim()
		void loadAsync({ [alias]: uri })
			.then(() => {
				registeredFontUriToFamily.set(uri, alias)
			})
			.catch(() => void 0)
		return alias
	}
	return null
}

export interface ImportedCustomFont {
	fileName: string
	familyName: string
	displayName: string
}

/**
 * 弹出文件选择器导入 .ttf 或 .ttc 字体文件，持久保存到 Documents/custom_fonts 并注册字体。
 */
export async function pickAndInstallCustomFont(
	scope: 'app' | 'lyrics' = 'app',
): Promise<ImportedCustomFont | null> {
	const picked = await DocumentPicker.getDocumentAsync({
		type: ['font/ttf', 'font/collection', '*/*'],
		copyToCacheDirectory: true,
		multiple: false,
	})
	if (picked.canceled || picked.assets.length === 0) {
		return null
	}

	const asset = picked.assets[0]
	const ext = extractExtension(asset?.name) ?? extractExtension(asset?.uri)
	if (!asset?.uri || !ext || !SUPPORTED_FONT_EXTENSIONS.has(ext)) {
		throw new Error('仅支持导入 .ttf 或 .ttc 格式的字体文件')
	}

	const dir = getCustomFontDirectory()
	const fileName = `font_${scope}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`
	const destFile = new FileSystem.File(dir, fileName)
	if (destFile.exists) {
		destFile.delete()
	}

	const sourceFile = new FileSystem.File(asset.uri)
	await Promise.resolve(sourceFile.copy(destFile))

	const fallbackDisplayName =
		(asset.name ? stripExtension(asset.name) : '') || fileName

	if (Platform.OS === 'ios') {
		const registered = registerCustomFont(destFile.uri)
		if (!registered?.familyName) {
			try {
				destFile.delete()
			} catch {
				// ignore cleanup failure
			}
			throw new Error(
				'字体解析失败，请确认文件未损坏且为有效的 .ttf / .ttc 字体',
			)
		}
		registeredFontUriToFamily.set(destFile.uri, registered.familyName)
		return {
			fileName,
			familyName: registered.familyName,
			displayName:
				fallbackDisplayName || registered.displayName || registered.familyName,
		}
	}

	const androidAlias = `bbplayer_${scope}_font_${Date.now()}`
	try {
		await loadAsync({ [androidAlias]: destFile.uri })
	} catch {
		try {
			destFile.delete()
		} catch {
			// ignore cleanup failure
		}
		throw new Error('当前系统无法加载该字体文件')
	}
	registeredFontUriToFamily.set(destFile.uri, androidAlias)
	return {
		fileName,
		familyName: androidAlias,
		displayName: fallbackDisplayName || androidAlias,
	}
}

export function cleanupUnusedCustomFontFiles(
	keepFileNames: (string | null | undefined)[],
): void {
	const keepSet = new Set<string>()
	for (const raw of keepFileNames) {
		const sanitized = sanitizeFontFileName(raw)
		if (sanitized) {
			keepSet.add(sanitized)
		}
	}

	let removedAny = false
	try {
		const dir = new FileSystem.Directory(
			FileSystem.Paths.document,
			CUSTOM_FONT_DIR_NAME,
		)
		if (!dir.exists) return
		for (const entry of dir.list()) {
			if (entry instanceof FileSystem.File && !keepSet.has(entry.name)) {
				removedAny = true
				if (Platform.OS === 'ios') {
					unregisterCustomFont(entry.uri)
				}
				registeredFontUriToFamily.delete(entry.uri)
				try {
					entry.delete()
				} catch {
					// ignore delete error
				}
			}
		}
	} catch {
		// ignore directory cleanup error
	}

	if (removedAny && Platform.OS === 'ios' && keepSet.size > 0) {
		for (const keptFileName of keepSet) {
			const uri = resolveCustomFontUri(keptFileName)
			if (!uri) continue
			registeredFontUriToFamily.delete(uri)
			const result = registerCustomFont(uri)
			if (result?.familyName) {
				registeredFontUriToFamily.set(uri, result.familyName)
			}
		}
	}
}
