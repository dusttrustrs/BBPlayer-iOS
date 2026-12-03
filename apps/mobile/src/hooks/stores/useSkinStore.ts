import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import type { InstalledSkin, InstalledSkinMeta } from '@/lib/theme/types'
import { installedSkinToMeta } from '@/lib/theme/types'
import { zustandStorage } from '@/utils/mmkv'

export type SkinBootSplashMode = 'poster' | 'video'
export type SkinHeaderSourceMode = 'skin' | 'custom'
export type HomeTabToggleMap = {
	search: boolean
	library: boolean
	my: boolean
}

export interface SkinMixSlot {
	skinId: string
	index: number
}

export interface SkinMixBootSplash {
	skinId: string
	assetId: string
}

export interface SkinMixOverrides {
	header?: SkinMixSlot | null
	tabBarHome?: SkinMixSlot | null
	tabBarLibrary?: SkinMixSlot | null
	tabBarSettings?: SkinMixSlot | null
	playIcon?: SkinMixSlot | null
	thumbUp?: SkinMixSlot | null
	loading?: SkinMixSlot | null
	avatarFrame?: SkinMixSlot | null
	bootSplash?: SkinMixBootSplash | null
}

export const DEFAULT_HOME_TAB_TOGGLES: HomeTabToggleMap = {
	search: true,
	library: true,
	my: true,
}

export const EMPTY_SKIN_MIX_OVERRIDES: SkinMixOverrides = {}

function scrubMixOverridesForSkin(
	overrides: SkinMixOverrides,
	removedSkinId: string,
): SkinMixOverrides {
	return {
		header:
			overrides.header?.skinId === removedSkinId ? null : overrides.header,
		tabBarHome:
			overrides.tabBarHome?.skinId === removedSkinId
				? null
				: overrides.tabBarHome,
		tabBarLibrary:
			overrides.tabBarLibrary?.skinId === removedSkinId
				? null
				: overrides.tabBarLibrary,
		tabBarSettings:
			overrides.tabBarSettings?.skinId === removedSkinId
				? null
				: overrides.tabBarSettings,
		playIcon:
			overrides.playIcon?.skinId === removedSkinId ? null : overrides.playIcon,
		thumbUp:
			overrides.thumbUp?.skinId === removedSkinId ? null : overrides.thumbUp,
		loading:
			overrides.loading?.skinId === removedSkinId ? null : overrides.loading,
		avatarFrame:
			overrides.avatarFrame?.skinId === removedSkinId
				? null
				: overrides.avatarFrame,
		bootSplash:
			overrides.bootSplash?.skinId === removedSkinId
				? null
				: overrides.bootSplash,
	}
}

export interface SkinSettingsUpdate {
	activeAvatarFrameIndex?: number
	activeLoadingIndex?: number
	activePlayIconIndex?: number
	activeSkinId?: string | null
	activeSkinIndex?: number
	activeThumbUpIndex?: number
	customHeaderLibrary?: string | null
	customHeaderMy?: string | null
	customHeaderSearch?: string | null
	customHeaderSeparateTabs?: boolean
	customHeaderUnified?: string | null
	enabledTabBarIcons?: HomeTabToggleMap
	headerEnabledTabs?: HomeTabToggleMap
	headerSourceMode?: SkinHeaderSourceMode
	playFullSkinBootSplashAnimation?: boolean
	selectedSkinBootSplashAssetId?: string | null
	selectedSkinBootSplashMode?: SkinBootSplashMode
	skinMixMode?: boolean
	skinMixOverrides?: SkinMixOverrides
	skinSliderThumbOffsetX?: number
	skinSliderThumbOffsetY?: number
	skinSliderThumbSize?: number
	tabBarIconSilhouette?: boolean
}

interface SkinStoreState {
	activeAvatarFrameIndex: number
	activeLoadingIndex: number
	activePlayIconIndex: number
	activeSkinId: string | null
	activeSkinIndex: number
	activeThumbUpIndex: number
	addInstalledSkin: (skin: InstalledSkin) => void
	customHeaderLibrary: string | null
	customHeaderMy: string | null
	customHeaderSearch: string | null
	customHeaderSeparateTabs: boolean
	customHeaderUnified: string | null
	enabledTabBarIcons: HomeTabToggleMap
	headerEnabledTabs: HomeTabToggleMap
	headerSourceMode: SkinHeaderSourceMode
	installedSkins: InstalledSkinMeta[]
	playFullSkinBootSplashAnimation: boolean
	removeInstalledSkin: (id: string) => void
	selectedSkinBootSplashAssetId: string | null
	selectedSkinBootSplashMode: SkinBootSplashMode
	setSkinSettings: (updates: SkinSettingsUpdate) => void
	skinMixMode: boolean
	skinMixOverrides: SkinMixOverrides
	skinSliderThumbOffsetX: number
	skinSliderThumbOffsetY: number
	skinSliderThumbSize: number
	tabBarIconSilhouette: boolean
}

const DEFAULT_SLIDER_THUMB_SIZE = 20

const useSkinStore = create<SkinStoreState>()(
	persist(
		(set) => ({
			activeAvatarFrameIndex: 0,
			activeLoadingIndex: 0,
			activePlayIconIndex: 0,
			activeSkinId: null,
			activeSkinIndex: 0,
			activeThumbUpIndex: 0,
			customHeaderLibrary: null,
			customHeaderMy: null,
			customHeaderSearch: null,
			customHeaderSeparateTabs: false,
			customHeaderUnified: null,
			enabledTabBarIcons: { ...DEFAULT_HOME_TAB_TOGGLES },
			headerEnabledTabs: { ...DEFAULT_HOME_TAB_TOGGLES },
			headerSourceMode: 'skin',
			installedSkins: [],
			playFullSkinBootSplashAnimation: false,
			selectedSkinBootSplashAssetId: null,
			selectedSkinBootSplashMode: 'poster',
			skinMixMode: false,
			skinMixOverrides: {},
			skinSliderThumbOffsetX: 0,
			skinSliderThumbOffsetY: 0,
			skinSliderThumbSize: DEFAULT_SLIDER_THUMB_SIZE,
			tabBarIconSilhouette: false,

			addInstalledSkin: (skin) => {
				const meta = installedSkinToMeta(skin)
				set((state) => ({
					installedSkins: [
						meta,
						...state.installedSkins.filter(
							(installedSkin) => installedSkin.id !== skin.id,
						),
					],
				}))
			},

			removeInstalledSkin: (id) => {
				set((state) => ({
					activeSkinId: state.activeSkinId === id ? null : state.activeSkinId,
					installedSkins: state.installedSkins.filter((skin) => skin.id !== id),
					selectedSkinBootSplashAssetId:
						state.activeSkinId === id ||
						state.skinMixOverrides.bootSplash?.skinId === id
							? null
							: state.selectedSkinBootSplashAssetId,
					skinMixOverrides: scrubMixOverridesForSkin(
						state.skinMixOverrides ?? {},
						id,
					),
				}))
			},

			setSkinSettings: (updates) => {
				set((state) => ({
					...state,
					...updates,
				}))
			},
		}),
		{
			name: 'skin-storage',
			storage: createJSONStorage(() => zustandStorage),
			version: 3,

			migrate: (persistedState, version) => {
				if (version < 3) {
					// 这个版本主要是把 coverUri 字段迁移到 coverPath 字段，因为 coverUri 字段本身存的就是相对路径，重命名后避免混淆
					const state = persistedState as Record<string, unknown>
					if (Array.isArray(state.installedSkins)) {
						state.installedSkins = state.installedSkins.map(
							(skin: Record<string, unknown>) => {
								if ('coverUri' in skin && !('coverPath' in skin)) {
									const { coverUri, ...rest } = skin
									return { ...rest, coverPath: coverUri }
								}
								return skin
							},
						)
					}
				}
				return persistedState
			},

			partialize: (state) => ({
				activeAvatarFrameIndex: state.activeAvatarFrameIndex,
				activeLoadingIndex: state.activeLoadingIndex,
				activePlayIconIndex: state.activePlayIconIndex,
				activeSkinId: state.activeSkinId,
				activeSkinIndex: state.activeSkinIndex,
				activeThumbUpIndex: state.activeThumbUpIndex,
				customHeaderLibrary: state.customHeaderLibrary,
				customHeaderMy: state.customHeaderMy,
				customHeaderSearch: state.customHeaderSearch,
				customHeaderSeparateTabs: state.customHeaderSeparateTabs,
				customHeaderUnified: state.customHeaderUnified,
				enabledTabBarIcons: state.enabledTabBarIcons,
				headerEnabledTabs: state.headerEnabledTabs,
				headerSourceMode: state.headerSourceMode,
				installedSkins: state.installedSkins,
				playFullSkinBootSplashAnimation: state.playFullSkinBootSplashAnimation,
				selectedSkinBootSplashAssetId: state.selectedSkinBootSplashAssetId,
				selectedSkinBootSplashMode: state.selectedSkinBootSplashMode,
				skinMixMode: state.skinMixMode,
				skinMixOverrides: state.skinMixOverrides,
				skinSliderThumbOffsetX: state.skinSliderThumbOffsetX,
				skinSliderThumbOffsetY: state.skinSliderThumbOffsetY,
				skinSliderThumbSize: state.skinSliderThumbSize,
				tabBarIconSilhouette: state.tabBarIconSilhouette,
			}),

			merge: (persistedState, currentState) => {
				if (!persistedState) return currentState

				const persisted = persistedState as Partial<SkinStoreState>
				return {
					...currentState,
					...persisted,
					installedSkins: persisted.installedSkins ?? [],
					activeAvatarFrameIndex: persisted.activeAvatarFrameIndex ?? 0,
					activeLoadingIndex: persisted.activeLoadingIndex ?? 0,
					activePlayIconIndex: persisted.activePlayIconIndex ?? 0,
					activeSkinIndex: persisted.activeSkinIndex ?? 0,
					activeThumbUpIndex: persisted.activeThumbUpIndex ?? 0,
					customHeaderLibrary: persisted.customHeaderLibrary ?? null,
					customHeaderMy: persisted.customHeaderMy ?? null,
					customHeaderSearch: persisted.customHeaderSearch ?? null,
					customHeaderSeparateTabs: persisted.customHeaderSeparateTabs ?? false,
					customHeaderUnified: persisted.customHeaderUnified ?? null,
					enabledTabBarIcons: {
						...DEFAULT_HOME_TAB_TOGGLES,
						...persisted.enabledTabBarIcons,
					},
					headerEnabledTabs: {
						...DEFAULT_HOME_TAB_TOGGLES,
						...persisted.headerEnabledTabs,
					},
					headerSourceMode: persisted.headerSourceMode ?? 'skin',
					playFullSkinBootSplashAnimation:
						persisted.playFullSkinBootSplashAnimation ?? false,
					selectedSkinBootSplashMode:
						persisted.selectedSkinBootSplashMode ?? 'poster',
					skinMixMode: persisted.skinMixMode ?? false,
					skinMixOverrides: persisted.skinMixOverrides ?? {},
					skinSliderThumbOffsetX: persisted.skinSliderThumbOffsetX ?? 0,
					skinSliderThumbOffsetY: persisted.skinSliderThumbOffsetY ?? 0,
					skinSliderThumbSize:
						persisted.skinSliderThumbSize ?? DEFAULT_SLIDER_THUMB_SIZE,
					tabBarIconSilhouette: persisted.tabBarIconSilhouette ?? false,
				}
			},
		},
	),
)

export default useSkinStore
