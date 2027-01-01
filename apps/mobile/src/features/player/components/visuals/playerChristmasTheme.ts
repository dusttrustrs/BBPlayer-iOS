import { usePlayerFestivalTheme } from '@/lib/theme/festivalTheme'
import type { ActiveFestivalThemeId } from '@/types/core/appStore'

export const PLAYER_CHRISTMAS_GOLD = {
	champagneDeep: '#C89448',
	champagneGold: '#E8C57B',
	champagneBright: '#F6DFB0',
	warmWhite: '#FFF8EB',
	warmGlow: 'rgba(240, 198, 116, 0.52)',
	warmHaloSoft: 'rgba(232, 184, 96, 0.24)',
	trackInactiveDark: 'rgba(255, 246, 228, 0.24)',
	trackInactiveLight: 'rgba(166, 132, 78, 0.26)',
	commentsActiveBg: 'rgba(232, 197, 123, 0.22)',
	haloSweepColors: [
		'#DCB060',
		'#F5D693',
		'#FFFDF4',
		'#F0CA7D',
		'#DCB060',
	] as const,
	waveSweepColors: [
		'#E2B463',
		'#FAE1A6',
		'#FFFDF4',
		'#F3CE84',
		'#E2B463',
	] as const,
} as const

export const PLAYER_NEWYEAR_PALETTE = {
	crimsonDeep: '#B82534',
	crimson: '#E23D4B',
	goldDeep: '#D4962A',
	goldBright: '#F8D980',
	warmIvory: '#FFF7E6',
	trackInactiveDark: 'rgba(255, 234, 214, 0.24)',
	trackInactiveLight: 'rgba(184, 58, 66, 0.24)',
	haloSweepColors: [
		'#D83848',
		'#F2B854',
		'#FFF5DC',
		'#E86A54',
		'#D83848',
	] as const,
	waveSweepColors: [
		'#E24653',
		'#F7CE74',
		'#FFF8E8',
		'#F09458',
		'#E24653',
	] as const,
} as const

export interface PlayerFestivalPalette {
	accentColor: string
	trackInactiveDark: string
	trackInactiveLight: string
	haloSweepColors: readonly string[]
	waveSweepColors: readonly string[]
	flatGradientColors: readonly [string, string, string]
}

const CHRISTMAS_PALETTE_ENTRY: PlayerFestivalPalette = {
	accentColor: PLAYER_CHRISTMAS_GOLD.champagneBright,
	trackInactiveDark: PLAYER_CHRISTMAS_GOLD.trackInactiveDark,
	trackInactiveLight: PLAYER_CHRISTMAS_GOLD.trackInactiveLight,
	haloSweepColors: PLAYER_CHRISTMAS_GOLD.haloSweepColors,
	waveSweepColors: PLAYER_CHRISTMAS_GOLD.waveSweepColors,
	flatGradientColors: [
		PLAYER_CHRISTMAS_GOLD.champagneDeep,
		'#E9C479',
		'#FFF7E8',
	],
}

const NEWYEAR_PALETTE_ENTRY: PlayerFestivalPalette = {
	accentColor: PLAYER_NEWYEAR_PALETTE.goldBright,
	trackInactiveDark: PLAYER_NEWYEAR_PALETTE.trackInactiveDark,
	trackInactiveLight: PLAYER_NEWYEAR_PALETTE.trackInactiveLight,
	haloSweepColors: PLAYER_NEWYEAR_PALETTE.haloSweepColors,
	waveSweepColors: PLAYER_NEWYEAR_PALETTE.waveSweepColors,
	flatGradientColors: ['#C92A38', '#F2BA54', '#FFF5DD'],
}

export function getPlayerFestivalPalette(
	theme: ActiveFestivalThemeId | null,
): PlayerFestivalPalette | null {
	if (theme === 'christmas') return CHRISTMAS_PALETTE_ENTRY
	if (theme === 'newyear') return NEWYEAR_PALETTE_ENTRY
	return null
}

export function usePlayerChristmasThemeEnabled(): boolean {
	return usePlayerFestivalTheme() === 'christmas'
}

export { usePlayerFestivalTheme }
