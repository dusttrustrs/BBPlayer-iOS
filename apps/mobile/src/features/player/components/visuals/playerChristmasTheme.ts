import useAppStore from '@/hooks/stores/useAppStore'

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

export function usePlayerChristmasThemeEnabled(): boolean {
	const enableChristmasTheme = useAppStore(
		(state) => state.settings.enableChristmasTheme ?? true,
	)
	const enablePlayerChristmasTheme = useAppStore(
		(state) => state.settings.enablePlayerChristmasTheme ?? true,
	)
	return enableChristmasTheme && enablePlayerChristmasTheme
}
