import { requireOptionalNativeModule } from 'expo-modules-core'
import { Platform } from 'react-native'

export interface ICloudBackupStatus {
	available: boolean
	mode: 'folder' | 'container' | 'unconfigured'
	directoryName: string | null
	hasUbiquityContainer: boolean
}

export interface ICloudBackupEntry {
	name: string
	size: number
	lastModifiedMs: number
	isDownloaded: boolean
}

export interface ICloudPickFolderResult {
	selected: boolean
	directoryName?: string | null
	mode?: 'folder' | 'container'
	available?: boolean
}

interface ICloudBackupNativeModuleShape {
	getICloudBackupStatus?: () => Promise<ICloudBackupStatus>
	pickICloudBackupFolder?: () => Promise<ICloudPickFolderResult>
	setICloudBackupFolderUri?: (uri: string) => Promise<ICloudPickFolderResult>
	clearICloudBackupFolder?: () => boolean
	listICloudBackups?: () => Promise<ICloudBackupEntry[]>
	uploadBackupToICloud?: (
		localFileUri: string,
		fileName: string,
	) => Promise<ICloudBackupEntry>
	downloadICloudBackupToCache?: (fileName: string) => Promise<string>
	deleteICloudBackup?: (fileName: string) => Promise<boolean>
}

function getNativeModule(): ICloudBackupNativeModuleShape | null {
	if (Platform.OS !== 'ios') return null
	const orpheusMod =
		requireOptionalNativeModule<ICloudBackupNativeModuleShape>('Orpheus')
	if (typeof orpheusMod?.pickICloudBackupFolder === 'function') {
		return orpheusMod
	}
	const lyricsMod =
		requireOptionalNativeModule<ICloudBackupNativeModuleShape>(
			'BBPlayerLyricsView',
		)
	if (typeof lyricsMod?.pickICloudBackupFolder === 'function') {
		return lyricsMod
	}
	return null
}

function getUnsupportedDiagnostics(): string {
	if (Platform.OS !== 'ios') return `platform=${Platform.OS}`
	const orpheusMod =
		requireOptionalNativeModule<ICloudBackupNativeModuleShape>('Orpheus')
	const lyricsMod =
		requireOptionalNativeModule<ICloudBackupNativeModuleShape>(
			'BBPlayerLyricsView',
		)
	return `Orpheus=${orpheusMod ? typeof orpheusMod.pickICloudBackupFolder : 'missing'}, BBPlayerLyricsView=${lyricsMod ? typeof lyricsMod.pickICloudBackupFolder : 'missing'}`
}

export async function getICloudBackupStatus(): Promise<ICloudBackupStatus> {
	const mod = getNativeModule()
	if (typeof mod?.getICloudBackupStatus !== 'function') {
		return {
			available: false,
			mode: 'unconfigured',
			directoryName: null,
			hasUbiquityContainer: false,
		}
	}
	return await mod.getICloudBackupStatus()
}

export async function pickICloudBackupFolder(): Promise<ICloudPickFolderResult> {
	const mod = getNativeModule()
	if (typeof mod?.pickICloudBackupFolder !== 'function') {
		throw new Error(
			`当前环境不支持 iCloud 目录选择（${getUnsupportedDiagnostics()}）`,
		)
	}
	return await mod.pickICloudBackupFolder()
}

export async function setICloudBackupFolderUri(
	uri: string,
): Promise<ICloudPickFolderResult> {
	const mod = getNativeModule()
	if (typeof mod?.setICloudBackupFolderUri !== 'function') {
		throw new Error(
			`当前环境不支持设置 iCloud 目录（${getUnsupportedDiagnostics()}）`,
		)
	}
	return await mod.setICloudBackupFolderUri(uri)
}

export function clearICloudBackupFolder(): boolean {
	const mod = getNativeModule()
	if (typeof mod?.clearICloudBackupFolder !== 'function') {
		return false
	}
	return mod.clearICloudBackupFolder()
}

export async function listICloudBackups(): Promise<ICloudBackupEntry[]> {
	const mod = getNativeModule()
	if (typeof mod?.listICloudBackups !== 'function') {
		return []
	}
	return await mod.listICloudBackups()
}

export async function uploadBackupToICloud(
	localFileUri: string,
	fileName: string,
): Promise<ICloudBackupEntry> {
	const mod = getNativeModule()
	if (typeof mod?.uploadBackupToICloud !== 'function') {
		throw new Error('当前环境不支持上传备份到 iCloud')
	}
	return await mod.uploadBackupToICloud(localFileUri, fileName)
}

export async function downloadICloudBackupToCache(
	fileName: string,
): Promise<string> {
	const mod = getNativeModule()
	if (typeof mod?.downloadICloudBackupToCache !== 'function') {
		throw new Error('当前环境不支持从 iCloud 下载备份')
	}
	return await mod.downloadICloudBackupToCache(fileName)
}

export async function deleteICloudBackup(fileName: string): Promise<boolean> {
	const mod = getNativeModule()
	if (typeof mod?.deleteICloudBackup !== 'function') {
		throw new Error('当前环境不支持删除 iCloud 备份')
	}
	return await mod.deleteICloudBackup(fileName)
}
