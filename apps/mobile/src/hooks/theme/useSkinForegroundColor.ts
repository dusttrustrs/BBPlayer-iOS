import Color from 'color'
import { useTheme } from 'react-native-paper'

import type { HomeTabKey } from '@/components/navigation/TabCustomBackground'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'

import useActiveSkin from './useActiveSkin'
import { useTabHeaderImage } from './useTabHeaderImage'

const getSkinForegroundColor = (
	color: string | null | undefined,
	colorMode: string | null | undefined,
	fallback: string,
) => {
	if (color) {
		try {
			return Color(color).hex()
		} catch {
			// Fall through to the skin's semantic color mode.
		}
	}

	if (colorMode === 'dark') return '#FFFFFF'
	if (colorMode === 'light') return '#212121'
	return fallback
}

export default function useSkinForegroundColor(
	tab: HomeTabKey = 'search',
): string {
	const fallback = useTheme().colors.onSurface
	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const skinColors = activeSkin?.skins[activeSkinIndex]?.colors
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const { uri: headerUri, isCustom } = useTabHeaderImage(tab)
	if (pureWhiteBackground || !headerUri || isCustom) return fallback

	return getSkinForegroundColor(
		skinColors?.color,
		skinColors?.colorMode,
		fallback,
	)
}
