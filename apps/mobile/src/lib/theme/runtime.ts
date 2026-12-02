import { Directory, File, Paths } from 'expo-file-system'
import { okAsync, ResultAsync } from 'neverthrow'

import { ServiceError } from '@/lib/errors'
import { createSkinNotFound } from '@/lib/errors/service'
import log from '@/utils/log'

import type { SkinAssetDeclaration } from './schema'
import type { AppSkin, InstalledSkin, InstalledSkinMeta } from './types'

const appSkinCache = new Map<string, AppSkin | null>()

export const resolveSkinRootUri = (
	skinId: string,
	fallbackRootUri: string,
): string => {
	try {
		const currentDir = new Directory(Paths.document, `skins/${skinId}/`)
		const currentSkinJson = new File(currentDir, 'skin.json')
		if (currentSkinJson.exists) return currentDir.uri
	} catch {
		// fall back to stored rootUri
	}
	return fallbackRootUri
}

const toAbsolute = (rootUri: string, path: string | null): string | null => {
	if (!path) return null
	if (/^(file|https?):\/\//.test(path)) return path
	return `${rootUri.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

const resolveAppSkinUris = (appSkin: AppSkin, rootUri: string): AppSkin => ({
	...appSkin,
	skins: appSkin.skins.map((s) => ({
		background: { head: toAbsolute(rootUri, s.background.head) },
		tabBar: {
			background: toAbsolute(rootUri, s.tabBar.background),
			icons: {
				home: {
					default: toAbsolute(rootUri, s.tabBar.icons.home.default),
					selected: toAbsolute(rootUri, s.tabBar.icons.home.selected),
				},
				library: {
					default: toAbsolute(rootUri, s.tabBar.icons.library.default),
					selected: toAbsolute(rootUri, s.tabBar.icons.library.selected),
				},
				settings: {
					default: toAbsolute(rootUri, s.tabBar.icons.settings.default),
					selected: toAbsolute(rootUri, s.tabBar.icons.settings.selected),
				},
			},
		},
		colors: s.colors,
	})),
	bootSplash: {
		items:
			appSkin.bootSplash.items?.map((item) => ({
				...item,
				card: toAbsolute(rootUri, item.card),
				video: toAbsolute(rootUri, item.video ?? null),
			})) ?? null,
	},
	loadings: appSkin.loadings.map((l) => ({
		animation: toAbsolute(rootUri, l.animation),
		frame: toAbsolute(rootUri, l.frame),
		preview: toAbsolute(rootUri, l.preview),
	})),
	sliderThumbs: appSkin.sliderThumbs.map((s) => ({
		dragLeft: toAbsolute(rootUri, s.dragLeft),
		dragRight: toAbsolute(rootUri, s.dragRight),
		normal: toAbsolute(rootUri, s.normal),
	})),
	thumbUps: appSkin.thumbUps.map((t) => ({
		animation: toAbsolute(rootUri, t.animation),
		durationMs: t.durationMs,
		preview: toAbsolute(rootUri, t.preview),
	})),
	avatarFrames: appSkin.avatarFrames
		.map((f) => toAbsolute(rootUri, f))
		.filter((f): f is string => f !== null),
})

const loadInstalledSkin = (
	meta: InstalledSkinMeta,
): ResultAsync<InstalledSkin | null, ServiceError> => {
	return ResultAsync.fromPromise(
		(async () => {
			const effectiveRootUri = resolveSkinRootUri(meta.id, meta.rootUri)
			const file = new File(effectiveRootUri, 'skin.json')
			if (!file.exists) return null
			return JSON.parse(await file.text()) as InstalledSkin
		})(),
		(e) => createSkinNotFound(meta.id, e),
	)
}

export const loadSkinAssets = (
	meta: InstalledSkinMeta,
): ResultAsync<SkinAssetDeclaration | null, ServiceError> => {
	return loadInstalledSkin(meta).map((skin) => skin?.manifest ?? null)
}

export const loadActiveSkin = (
	meta: InstalledSkinMeta,
): ResultAsync<AppSkin | null, ServiceError> => {
	const cached = appSkinCache.get(meta.id)
	if (cached !== undefined) {
		log.debug('[runtime] cache hit', { skinId: meta.id, appSkin: !!cached })
		return okAsync(cached)
	}

	return loadInstalledSkin(meta).andThen((skin) => {
		if (!skin) {
			appSkinCache.set(meta.id, null)
			return okAsync(null)
		}

		return ResultAsync.fromPromise(
			(async () => {
				const effectiveRootUri = resolveSkinRootUri(meta.id, meta.rootUri)
				const resolved = resolveAppSkinUris(skin.appSkin, effectiveRootUri)
				appSkinCache.set(meta.id, resolved)
				return resolved
			})(),
			(e) => createSkinNotFound(meta.id, e),
		)
	})
}

export const invalidateSkinCache = (skinId: string) => {
	appSkinCache.delete(skinId)
}
