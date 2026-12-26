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
		'#C89448',
		'#E8C57B',
		'#FFF8EB',
		'#E8C57B',
		'#C89448',
	] as const,
	waveSweepColors: [
		'#D4A253',
		'#F5D89B',
		'#FFF9EE',
		'#EAC277',
		'#D4A253',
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
