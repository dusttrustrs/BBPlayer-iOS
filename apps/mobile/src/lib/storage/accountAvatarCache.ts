import { Directory, File, Paths } from 'expo-file-system'
import { Image } from 'expo-image'
import { useCallback, useEffect, useState } from 'react'

import { resolveBilibiliImageUrl } from '@/utils/imageUrl'

export type AccountAvatarSlot = 'bbplayer' | 'bilibili'

const AVATARS_DIR_NAME = 'avatars'
const BILIBILI_AVATAR_HEADERS = {
	Referer: 'https://www.bilibili.com/',
	'User-Agent':
		'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
}

let avatarRevision = 0
let cacheClearRevision = 0
const listeners = new Set<() => void>()
const inFlightTasks = new Map<string, Promise<string | null>>()

function emitChange() {
	for (const listener of listeners) {
		listener()
	}
}

function hashUrl(value: string): string {
	let hash = 2166136261
	for (let i = 0; i < value.length; i += 1) {
		hash ^= value.charCodeAt(i)
		hash = Math.imul(hash, 16777619)
	}
	return (hash >>> 0).toString(16).padStart(8, '0')
}

function getAvatarsDir(): Directory {
	return new Directory(Paths.document, AVATARS_DIR_NAME)
}

function ensureAvatarsDir(): Directory {
	const dir = getAvatarsDir()
	if (!dir.exists) {
		dir.create({ intermediates: true, idempotent: true })
	}
	return dir
}

function getAvatarFile(slot: AccountAvatarSlot, normalizedUrl: string): File {
	const fileName = `${slot}_${hashUrl(normalizedUrl)}.img`
	return new File(getAvatarsDir(), fileName)
}

function isBilibiliHost(url: string): boolean {
	return /^https?:\/\/([^/]+\.)?(hdslb\.com|bilibili\.com)\b/i.test(url)
}

function removeOtherSlotFiles(slot: AccountAvatarSlot, keepFileName: string) {
	try {
		const dir = getAvatarsDir()
		if (!dir.exists) return
		const prefix = `${slot}_`
		for (const entry of dir.list()) {
			if (
				entry instanceof File &&
				entry.name.startsWith(prefix) &&
				entry.name !== keepFileName
			) {
				try {
					entry.delete()
				} catch {
					// ignore individual cleanup errors
				}
			}
		}
	} catch {
		// ignore directory scan errors
	}
}

/**
 * 规范化头像地址：保留本地 file://，其余走 resolveBilibiliImageUrl 统一升级 https 与 CDN 尺寸参数。
 */
export function normalizeAvatarUrl(
	rawUrl: string | null | undefined,
): string | null {
	const trimmed = rawUrl?.trim()
	if (!trimmed) return null
	if (trimmed.startsWith('file://')) return trimmed
	return resolveBilibiliImageUrl(trimmed, 300) ?? trimmed
}

/**
 * 同步读取已持久化到 Documents/avatars 下的头像本地 URI。
 */
export function getPersistedAvatarUriSync(
	slot: AccountAvatarSlot,
	rawUrl: string | null | undefined,
): string | null {
	const normalized = normalizeAvatarUrl(rawUrl)
	if (!normalized) return null
	try {
		const file = getAvatarFile(slot, normalized)
		if (file.exists && (file.size ?? 0) > 0) {
			return file.uri
		}
	} catch {
		// ignore stat errors
	}
	return null
}

function tryReadLocalFileBytes(uriOrPath: string): Uint8Array | null {
	try {
		const uri = uriOrPath.startsWith('file://')
			? uriOrPath
			: `file://${uriOrPath}`
		const file = new File(uri)
		if (!file.exists || (file.size ?? 0) <= 0) return null
		const bytes = file.bytesSync()
		return bytes.byteLength > 0 ? bytes : null
	} catch {
		return null
	}
}

async function persistAvatarInternal(
	slot: AccountAvatarSlot,
	rawUrl: string,
	normalizedUrl: string,
): Promise<string | null> {
	const trimmed = rawUrl.trim()
	if (!trimmed) return null

	const existing = getPersistedAvatarUriSync(slot, normalizedUrl)
	if (existing) return existing

	let bytes: Uint8Array | null = null

	// 1. 优先从本地文件或 expo-image 磁盘缓存直接拷贝（离线或外链过期时仍能保留头像）
	if (trimmed.startsWith('file://')) {
		bytes = tryReadLocalFileBytes(trimmed)
	} else {
		const candidates =
			trimmed === normalizedUrl ? [trimmed] : [normalizedUrl, trimmed]
		for (const candidate of candidates) {
			try {
				const cachedPath = await Image.getCachePathAsync(candidate)
				if (cachedPath) {
					bytes = tryReadLocalFileBytes(cachedPath)
					if (bytes) break
				}
			} catch {
				// ignore cache lookup failure
			}
		}
	}

	// 2. 缓存未命中则直接请求远端下载
	if (!bytes && /^https?:\/\//i.test(normalizedUrl)) {
		try {
			const response = await fetch(normalizedUrl, {
				headers: isBilibiliHost(normalizedUrl)
					? BILIBILI_AVATAR_HEADERS
					: undefined,
			})
			if (response.ok) {
				const buffer = await response.arrayBuffer()
				if (buffer.byteLength > 0) {
					bytes = new Uint8Array(buffer)
				}
			}
		} catch {
			// ignore network failure, caller will fall back to remote URI or placeholder
		}
	}

	if (!bytes || bytes.byteLength === 0) return null

	try {
		const dir = ensureAvatarsDir()
		const fileName = `${slot}_${hashUrl(normalizedUrl)}.img`
		const targetFile = new File(dir, fileName)
		targetFile.write(bytes)
		removeOtherSlotFiles(slot, fileName)
		avatarRevision += 1
		emitChange()
		return targetFile.uri
	} catch {
		return null
	}
}

/**
 * 将账号头像持久化保存到 Documents/avatars，避免清理缓存后头像丢失。
 */
export function ensureAvatarPersisted(
	slot: AccountAvatarSlot,
	rawUrl: string | null | undefined,
): Promise<string | null> {
	const trimmed = rawUrl?.trim()
	const normalized = normalizeAvatarUrl(trimmed)
	if (!trimmed || !normalized) return Promise.resolve(null)

	const existing = getPersistedAvatarUriSync(slot, normalized)
	if (existing) return Promise.resolve(existing)

	const taskKey = `${slot}|${normalized}`
	const running = inFlightTasks.get(taskKey)
	if (running) return running

	const task = persistAvatarInternal(slot, trimmed, normalized).finally(() => {
		inFlightTasks.delete(taskKey)
	})
	inFlightTasks.set(taskKey, task)
	return task
}

/**
 * 清理指定账号槽位的持久化头像文件（退出登录时调用）。
 */
export function clearPersistedAvatar(slot: AccountAvatarSlot): void {
	try {
		const dir = getAvatarsDir()
		if (!dir.exists) return
		const prefix = `${slot}_`
		let deleted = false
		for (const entry of dir.list()) {
			if (entry instanceof File && entry.name.startsWith(prefix)) {
				try {
					entry.delete()
					deleted = true
				} catch {
					// ignore individual deletion errors
				}
			}
		}
		if (deleted) {
			avatarRevision += 1
			emitChange()
		}
	} catch {
		// ignore cleanup errors
	}
}

/**
 * 清理图片缓存后调用，通知仍在渲染远程 URL 的头像组件强制重载。
 */
export function notifyImageCacheCleared(): void {
	cacheClearRevision += 1
	emitChange()
}

export function usePersistedAvatarUri(
	slot: AccountAvatarSlot,
	rawUrl: string | null | undefined,
): {
	uri: string | null
	reloadKey: string
	onError: () => void
} {
	const normalized = normalizeAvatarUrl(rawUrl)
	const [, setTick] = useState(0)
	const [failedForUrl, setFailedForUrl] = useState<string | null>(null)
	const [bypassLocalForUrl, setBypassLocalForUrl] = useState<string | null>(
		null,
	)

	useEffect(() => {
		const listener = () => setTick((t) => t + 1)
		listeners.add(listener)
		return () => {
			listeners.delete(listener)
		}
	}, [])

	useEffect(() => {
		if (!rawUrl?.trim() || !normalized) return
		void ensureAvatarPersisted(slot, rawUrl)
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- cacheClearRevision triggers re-persist after cache wipe
	}, [slot, rawUrl, normalized, cacheClearRevision])

	const localUri =
		normalized && bypassLocalForUrl !== normalized
			? getPersistedAvatarUriSync(slot, normalized)
			: null
	const activeUri =
		!normalized || failedForUrl === normalized ? null : (localUri ?? normalized)

	const onError = useCallback(() => {
		if (!normalized) return
		if (localUri) {
			try {
				const file = getAvatarFile(slot, normalized)
				if (file.exists) file.delete()
			} catch {
				// ignore delete errors
			}
			setBypassLocalForUrl(normalized)
			if (rawUrl?.trim()) {
				void ensureAvatarPersisted(slot, rawUrl)
			}
			return
		}
		setFailedForUrl(normalized)
	}, [localUri, normalized, rawUrl, slot])

	const reloadKey = `${slot}:${activeUri ?? 'empty'}:${avatarRevision}:${cacheClearRevision}`
	return { uri: activeUri, reloadKey, onError }
}
