import { useEffect, useMemo, useState } from 'react'

import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore, {
	EMPTY_SKIN_MIX_OVERRIDES,
	type SkinMixOverrides,
} from '@/hooks/stores/useSkinStore'
import { invalidateSkinCache, loadActiveSkin } from '@/lib/theme/runtime'
import type { AppSkin, InstalledSkinMeta } from '@/lib/theme/types'

function collectReferencedSkinIds(
	activeSkinId: string | null,
	overrides: SkinMixOverrides,
): string[] {
	const set = new Set<string>()
	if (activeSkinId) set.add(activeSkinId)
	const slots = [
		overrides.header,
		overrides.tabBarHome,
		overrides.tabBarLibrary,
		overrides.tabBarSettings,
		overrides.playIcon,
		overrides.thumbUp,
		overrides.loading,
		overrides.avatarFrame,
	]
	for (const slot of slots) {
		if (slot?.skinId) set.add(slot.skinId)
	}
	if (overrides.bootSplash?.skinId) {
		set.add(overrides.bootSplash.skinId)
	}
	return Array.from(set)
}

function hasAnyMixOverride(overrides: SkinMixOverrides): boolean {
	return Boolean(
		overrides.header ||
		overrides.tabBarHome ||
		overrides.tabBarLibrary ||
		overrides.tabBarSettings ||
		overrides.playIcon ||
		overrides.thumbUp ||
		overrides.loading ||
		overrides.avatarFrame ||
		overrides.bootSplash,
	)
}

const EMPTY_SKIN_VARIANT: AppSkin['skins'][number] = {
	background: { head: null },
	tabBar: {
		background: null,
		icons: {
			home: { default: null, selected: null },
			library: { default: null, selected: null },
			settings: { default: null, selected: null },
		},
	},
	colors: {
		color: null,
		colorMode: null,
		colorSecondPage: null,
		tailColor: null,
		tailColorSelected: null,
	},
}

function synthesizeMixedSkin(
	baseSkin: AppSkin,
	skinMap: Record<string, AppSkin>,
	overrides: SkinMixOverrides,
	indices: {
		activeSkinIndex: number
		activePlayIconIndex: number
		activeThumbUpIndex: number
		activeLoadingIndex: number
		activeAvatarFrameIndex: number
	},
): AppSkin {
	if (!hasAnyMixOverride(overrides)) return baseSkin

	const safeSkinIdx = Math.max(0, indices.activeSkinIndex)
	const nextSkins = [...baseSkin.skins]
	while (nextSkins.length <= safeSkinIdx) {
		nextSkins.push({
			background: { ...EMPTY_SKIN_VARIANT.background },
			tabBar: {
				background: EMPTY_SKIN_VARIANT.tabBar.background,
				icons: {
					home: { ...EMPTY_SKIN_VARIANT.tabBar.icons.home },
					library: { ...EMPTY_SKIN_VARIANT.tabBar.icons.library },
					settings: { ...EMPTY_SKIN_VARIANT.tabBar.icons.settings },
				},
			},
			colors: { ...EMPTY_SKIN_VARIANT.colors },
		})
	}

	const currentVariant = nextSkins[safeSkinIdx]
	const mergedVariant = {
		background: { ...currentVariant.background },
		tabBar: {
			background: currentVariant.tabBar.background,
			icons: {
				home: { ...currentVariant.tabBar.icons.home },
				library: { ...currentVariant.tabBar.icons.library },
				settings: { ...currentVariant.tabBar.icons.settings },
			},
		},
		colors: { ...currentVariant.colors },
	}

	if (overrides.header) {
		const src = skinMap[overrides.header.skinId]?.skins[overrides.header.index]
		if (src) {
			mergedVariant.background = { ...src.background }
			mergedVariant.colors = { ...src.colors }
		}
	}
	if (overrides.tabBarHome) {
		const src =
			skinMap[overrides.tabBarHome.skinId]?.skins[overrides.tabBarHome.index]
				?.tabBar.icons.home
		if (src) mergedVariant.tabBar.icons.home = { ...src }
	}
	if (overrides.tabBarLibrary) {
		const src =
			skinMap[overrides.tabBarLibrary.skinId]?.skins[
				overrides.tabBarLibrary.index
			]?.tabBar.icons.library
		if (src) mergedVariant.tabBar.icons.library = { ...src }
	}
	if (overrides.tabBarSettings) {
		const src =
			skinMap[overrides.tabBarSettings.skinId]?.skins[
				overrides.tabBarSettings.index
			]?.tabBar.icons.settings
		if (src) mergedVariant.tabBar.icons.settings = { ...src }
	}
	nextSkins[safeSkinIdx] = mergedVariant

	const nextSliderThumbs = [...baseSkin.sliderThumbs]
	if (overrides.playIcon && indices.activePlayIconIndex >= 0) {
		const src =
			skinMap[overrides.playIcon.skinId]?.sliderThumbs[overrides.playIcon.index]
		if (src) {
			while (nextSliderThumbs.length <= indices.activePlayIconIndex) {
				nextSliderThumbs.push({ dragLeft: null, dragRight: null, normal: null })
			}
			nextSliderThumbs[indices.activePlayIconIndex] = src
		}
	}

	const nextThumbUps = [...baseSkin.thumbUps]
	if (overrides.thumbUp && indices.activeThumbUpIndex >= 0) {
		const src =
			skinMap[overrides.thumbUp.skinId]?.thumbUps[overrides.thumbUp.index]
		if (src) {
			while (nextThumbUps.length <= indices.activeThumbUpIndex) {
				nextThumbUps.push({ animation: null, durationMs: null, preview: null })
			}
			nextThumbUps[indices.activeThumbUpIndex] = src
		}
	}

	const nextLoadings = [...baseSkin.loadings]
	if (overrides.loading && indices.activeLoadingIndex >= 0) {
		const src =
			skinMap[overrides.loading.skinId]?.loadings[overrides.loading.index]
		if (src) {
			while (nextLoadings.length <= indices.activeLoadingIndex) {
				nextLoadings.push({ animation: null, frame: null, preview: null })
			}
			nextLoadings[indices.activeLoadingIndex] = src
		}
	}

	const nextAvatarFrames = [...baseSkin.avatarFrames]
	if (overrides.avatarFrame && indices.activeAvatarFrameIndex >= 0) {
		const src =
			skinMap[overrides.avatarFrame.skinId]?.avatarFrames[
				overrides.avatarFrame.index
			]
		if (src) {
			while (nextAvatarFrames.length <= indices.activeAvatarFrameIndex) {
				nextAvatarFrames.push('')
			}
			nextAvatarFrames[indices.activeAvatarFrameIndex] = src
		}
	}

	let nextBootSplash = baseSkin.bootSplash
	if (overrides.bootSplash) {
		const srcItem = skinMap[
			overrides.bootSplash.skinId
		]?.bootSplash.items?.find(
			(item) => item.id === overrides.bootSplash?.assetId,
		)
		if (srcItem) {
			const existingItems = baseSkin.bootSplash.items ?? []
			nextBootSplash = {
				items: [
					srcItem,
					...existingItems.filter((item) => item.id !== srcItem.id),
				],
			}
		}
	}

	return {
		...baseSkin,
		skins: nextSkins,
		sliderThumbs: nextSliderThumbs,
		thumbUps: nextThumbUps,
		loadings: nextLoadings,
		avatarFrames: nextAvatarFrames,
		bootSplash: nextBootSplash,
	}
}

export function useAllInstalledSkins(enabled = true): Record<string, AppSkin> {
	const installedSkins = useSkinStore((state) => state.installedSkins)
	const [skinMap, setSkinMap] = useState<Record<string, AppSkin>>({})

	useEffect(() => {
		if (!enabled || installedSkins.length === 0) {
			return
		}
		let cancelled = false
		void (async () => {
			const entries = await Promise.all(
				installedSkins.map(async (meta: InstalledSkinMeta) => {
					const res = await loadActiveSkin(meta)
					return [meta.id, res.isOk() ? res.value : null] as const
				}),
			)
			if (cancelled) return
			const next: Record<string, AppSkin> = {}
			for (const [id, skin] of entries) {
				if (skin) next[id] = skin
			}
			setSkinMap(next)
		})()
		return () => {
			cancelled = true
		}
	}, [enabled, installedSkins])

	return skinMap
}

export default function useActiveSkin(): AppSkin | null {
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const activeSkinId = useSkinStore((state) => state.activeSkinId)
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const activePlayIconIndex = useSkinStore((state) => state.activePlayIconIndex)
	const activeThumbUpIndex = useSkinStore((state) => state.activeThumbUpIndex)
	const activeLoadingIndex = useSkinStore((state) => state.activeLoadingIndex)
	const activeAvatarFrameIndex = useSkinStore(
		(state) => state.activeAvatarFrameIndex,
	)
	const installedSkins = useSkinStore((state) => state.installedSkins)
	const skinMixOverrides = useSkinStore(
		(state) => state.skinMixOverrides ?? EMPTY_SKIN_MIX_OVERRIDES,
	)

	const referencedIdsKey = collectReferencedSkinIds(
		activeSkinId,
		skinMixOverrides,
	).join('|')

	const [loadedSkins, setLoadedSkins] = useState<Record<string, AppSkin>>({})

	useEffect(() => {
		const ids = referencedIdsKey ? referencedIdsKey.split('|') : []
		if (ids.length === 0) {
			setLoadedSkins({})
			return
		}

		let cancelled = false
		const metas = ids
			.map((id) => installedSkins.find((s) => s.id === id))
			.filter((m): m is InstalledSkinMeta => Boolean(m))

		if (metas.length === 0) {
			setLoadedSkins({})
			return
		}

		void (async () => {
			const entries = await Promise.all(
				metas.map(async (meta) => {
					const res = await loadActiveSkin(meta)
					return [meta.id, res.isOk() ? res.value : null] as const
				}),
			)
			if (cancelled) return
			const next: Record<string, AppSkin> = {}
			for (const [id, skin] of entries) {
				if (skin) next[id] = skin
			}
			setLoadedSkins(next)
		})()

		return () => {
			cancelled = true
		}
	}, [referencedIdsKey, installedSkins])

	const composedSkin = useMemo(() => {
		if (!activeSkinId) return null
		const baseSkin = loadedSkins[activeSkinId]
		if (!baseSkin) return null
		return synthesizeMixedSkin(baseSkin, loadedSkins, skinMixOverrides, {
			activeSkinIndex,
			activePlayIconIndex,
			activeThumbUpIndex,
			activeLoadingIndex,
			activeAvatarFrameIndex,
		})
	}, [
		activeSkinId,
		loadedSkins,
		skinMixOverrides,
		activeSkinIndex,
		activePlayIconIndex,
		activeThumbUpIndex,
		activeLoadingIndex,
		activeAvatarFrameIndex,
	])

	return pureWhiteBackground ? null : composedSkin
}

export { invalidateSkinCache }
