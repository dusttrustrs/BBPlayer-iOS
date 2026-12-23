import {
	deleteICloudBackup,
	downloadICloudBackupToCache,
	uploadBackupToICloud,
} from '@bbplayer/orpheus'
import { useMutation } from '@tanstack/react-query'
import { File, Paths } from 'expo-file-system'

import {
	iCloudBackupQueryKeys,
	webDavBackupQueryKeys,
	type WebDavBackupConfig,
} from '@/hooks/queries/backup'
import { createBackup } from '@/lib/backup/export'
import { restoreBackup, type RestoreBackupSummary } from '@/lib/backup/import'
import {
	createMobileWebDavClient,
	joinWebDavPath,
	saveWebDavConfig,
} from '@/lib/backup/webdav'
import type { WebDavEntry } from '@/lib/backup/webdav-client'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

interface WebDavCredentials {
	config: WebDavBackupConfig
	password: string
}

export function useTestWebDavConnectionMutation() {
	return useMutation({
		mutationKey: ['webDavBackups', 'testConnection'],
		mutationFn: async ({ config, password }: WebDavCredentials) => {
			const client = await createMobileWebDavClient(config, password)
			await client.checkConnection('/')
			await client.ensureDirectory(config.directory)
			await client.checkConnection(config.directory)
		},
		onSuccess: () => toast.success('WebDAV 连接成功'),
		onError: (error) =>
			toastAndLogError('WebDAV 连接失败', error, 'UI.Settings.Backup'),
	})
}

export function useCloudBackupMutation() {
	return useMutation({
		mutationKey: ['webDavBackups', 'upload'],
		mutationFn: async ({ config, password }: WebDavCredentials) => {
			const client = await createMobileWebDavClient(config, password)
			await client.ensureDirectory(config.directory)
			const uri = await createBackup()
			const bytes = new File(uri).bytesSync()
			const timestamp = new Date()
				.toISOString()
				.replaceAll(':', '-')
				.replace('.', '-')
			await client.uploadFile(
				joinWebDavPath(config.directory, `backup-${timestamp}.bbplayer`),
				Uint8Array.from(bytes).buffer,
			)
			await saveWebDavConfig(config, password || undefined)
		},
		onSuccess: async () => {
			toast.success('云端备份完成')
			await queryClient.invalidateQueries({
				queryKey: webDavBackupQueryKeys.all,
			})
		},
		onError: (error) =>
			toastAndLogError('云端备份失败', error, 'UI.Settings.Backup'),
	})
}

export function useCloudRestoreMutation(
	onSuccess: (summary: RestoreBackupSummary) => void,
) {
	return useMutation({
		mutationKey: ['webDavBackups', 'restore'],
		mutationFn: async ({
			config,
			password,
			entry,
		}: WebDavCredentials & { entry: WebDavEntry }) => {
			const client = await createMobileWebDavClient(config, password)
			const data = await client.downloadFile(entry.path)
			const cacheFile = new File(
				Paths.cache,
				'bbplayer-webdav-restore.bbplayer',
			)
			cacheFile.write(new Uint8Array(data))
			return await restoreBackup(cacheFile.uri)
		},
		onSuccess,
		onError: (error) =>
			toastAndLogError('恢复云端备份失败', error, 'UI.Settings.Backup'),
	})
}

export function useICloudBackupMutation() {
	return useMutation({
		mutationKey: ['iCloudBackups', 'upload'],
		mutationFn: async () => {
			const uri = await createBackup()
			const timestamp = new Date()
				.toISOString()
				.replaceAll(':', '-')
				.replace('.', '-')
			return await uploadBackupToICloud(uri, `backup-${timestamp}.bbplayer`)
		},
		onSuccess: async () => {
			toast.success('iCloud 备份完成')
			await queryClient.invalidateQueries({
				queryKey: iCloudBackupQueryKeys.entries(),
			})
		},
		onError: (error) =>
			toastAndLogError('iCloud 备份失败', error, 'UI.Settings.Backup'),
	})
}

export function useICloudRestoreMutation(
	onSuccess: (summary: RestoreBackupSummary) => void,
) {
	return useMutation({
		mutationKey: ['iCloudBackups', 'restore'],
		mutationFn: async (fileName: string) => {
			const localUri = await downloadICloudBackupToCache(fileName)
			return await restoreBackup(localUri)
		},
		onSuccess,
		onError: (error) =>
			toastAndLogError('恢复 iCloud 备份失败', error, 'UI.Settings.Backup'),
	})
}

export function useDeleteICloudBackupMutation() {
	return useMutation({
		mutationKey: ['iCloudBackups', 'delete'],
		mutationFn: async (fileName: string) => deleteICloudBackup(fileName),
		onSuccess: async () => {
			toast.success('已删除 iCloud 备份')
			await queryClient.invalidateQueries({
				queryKey: iCloudBackupQueryKeys.entries(),
			})
		},
		onError: (error) =>
			toastAndLogError('删除 iCloud 备份失败', error, 'UI.Settings.Backup'),
	})
}
