import { useShallow } from 'zustand/react/shallow'

import useAppStore from '@/hooks/stores/useAppStore'
import type {
	ActiveFestivalThemeId,
	FestivalLightsMode,
	FestivalThemeId,
	Settings,
} from '@/types/core/appStore'

export interface FestivalThemePanelCopy {
	playerThemeTitle: string
	playerThemeDesc: string
	ambientToggleTitle: string
	ambientToggleDesc: string
	ambientSpeedTitle: string
}

export interface FestivalThemeMeta {
	id: FestivalThemeId
	name: string
	shortTag: string
	subtitle: string
	icon: string
	accentColor: string
	secondaryAccent: string
	panelCopy: FestivalThemePanelCopy | null
}

/**
 * 节日主题注册表：后续新增主题（如春节、樱花、中秋、万圣节）
 * 只需在此处追加元数据条目，并在对应装饰组件中补齐视觉分支即可。
 */
export const FESTIVAL_THEMES: readonly FestivalThemeMeta[] = [
	{
		id: 'none',
		name: '关闭',
		shortTag: '默认界面',
		subtitle: '关闭全部节日特效与界面装饰',
		icon: 'close-circle-outline',
		accentColor: '#8E8E93',
		secondaryAccent: '#AEAEB2',
		panelCopy: null,
	},
	{
		id: 'christmas',
		name: '圣诞节',
		shortTag: '冬夜落雪',
		subtitle: '全局落雪、彩灯与圣诞界面装饰',
		icon: 'pine-tree',
		accentColor: '#D93848',
		secondaryAccent: '#2E8B57',
		panelCopy: {
			playerThemeTitle: '播放器圣诞节主题',
			playerThemeDesc: '圣诞主题音浪、进度条与界面装饰',
			ambientToggleTitle: '全局落雪特效',
			ambientToggleDesc: '全局显示落雪与底栏积雪',
			ambientSpeedTitle: '落雪速度',
		},
	},
	{
		id: 'newyear',
		name: '元旦',
		shortTag: '水墨贺岁',
		subtitle: '落梅金箔、水墨山枝与红金宫灯装饰',
		icon: 'firework',
		accentColor: '#E23D4B',
		secondaryAccent: '#E8B84B',
		panelCopy: {
			playerThemeTitle: '播放器元旦主题',
			playerThemeDesc: '水墨红梅背景、垂挂鞭炮进度条与国风装饰',
			ambientToggleTitle: '全局落梅烟花特效',
			ambientToggleDesc: '全局飘落红梅金箔、底栏积瓣与国风菊花烟花',
			ambientSpeedTitle: '飘落速度',
		},
	},
] as const

const FESTIVAL_THEME_MAP: Record<FestivalThemeId, FestivalThemeMeta> = {
	none: FESTIVAL_THEMES[0],
	christmas: FESTIVAL_THEMES[1],
	newyear: FESTIVAL_THEMES[2],
}

export function isFestivalThemeId(value: unknown): value is FestivalThemeId {
	return value === 'none' || value === 'christmas' || value === 'newyear'
}

export function resolveFestivalTheme(settings: Settings): FestivalThemeId {
	if (isFestivalThemeId(settings.festivalTheme)) {
		return settings.festivalTheme
	}
	return settings.enableChristmasTheme === false ? 'none' : 'christmas'
}

export function getFestivalThemeMeta(id: FestivalThemeId): FestivalThemeMeta {
	return FESTIVAL_THEME_MAP[id] ?? FESTIVAL_THEME_MAP.none
}

export function buildFestivalThemePatch(
	theme: FestivalThemeId,
): Partial<Settings> {
	return {
		festivalTheme: theme,
		enableChristmasTheme: theme === 'christmas',
	}
}

export function useFestivalTheme(): FestivalThemeId {
	return useAppStore((state) => resolveFestivalTheme(state.settings))
}

export function useActiveFestivalTheme(): ActiveFestivalThemeId | null {
	return useAppStore((state) => {
		const theme = resolveFestivalTheme(state.settings)
		return theme === 'none' ? null : theme
	})
}

export function usePlayerFestivalTheme(): ActiveFestivalThemeId | null {
	return useAppStore((state) => {
		const theme = resolveFestivalTheme(state.settings)
		if (theme === 'none') return null
		const playerEnabled =
			state.settings.enablePlayerFestivalTheme ??
			state.settings.enablePlayerChristmasTheme ??
			true
		return playerEnabled ? theme : null
	})
}

export function useFestivalAmbientConfig(): {
	theme: ActiveFestivalThemeId | null
	enabled: boolean
	speed: number
} {
	return useAppStore(
		useShallow((state) => {
			const theme = resolveFestivalTheme(state.settings)
			const enabled =
				state.settings.enableFestivalAmbientEffect ??
				state.settings.enableChristmasSnow ??
				true
			const speed =
				state.settings.festivalAmbientSpeed ??
				state.settings.christmasSnowSpeed ??
				1
			return {
				theme: theme === 'none' ? null : theme,
				enabled,
				speed,
			}
		}),
	)
}

export function useFestivalLightsConfig(): {
	theme: ActiveFestivalThemeId | null
	idleMode: FestivalLightsMode
	playingMode: FestivalLightsMode
} {
	return useAppStore(
		useShallow((state) => {
			const theme = resolveFestivalTheme(state.settings)
			const rawIdle =
				state.settings.festivalLightsIdleMode ??
				state.settings.christmasLightsIdleMode
			const rawPlaying =
				state.settings.festivalLightsPlayingMode ??
				state.settings.christmasLightsPlayingMode
			return {
				theme: theme === 'none' ? null : theme,
				idleMode: rawIdle === 'rhythm' ? 'rhythm' : 'steady',
				playingMode: rawPlaying === 'rhythm' ? 'rhythm' : 'steady',
			}
		}),
	)
}
