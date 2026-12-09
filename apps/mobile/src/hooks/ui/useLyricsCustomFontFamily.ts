import { useMemo } from 'react'

import useAppStore from '@/hooks/stores/useAppStore'
import { ensureCustomFontRegisteredSync } from '@/lib/theme/customFont'

export function useLyricsCustomFontFamily(): string | null {
	const separateCustomFonts = useAppStore(
		(state) => state.settings.separateCustomFonts ?? false,
	)
	const customFontFileName = useAppStore(
		(state) => state.settings.customFontFileName,
	)
	const customFontFamily = useAppStore(
		(state) => state.settings.customFontFamily,
	)
	const lyricsCustomFontFileName = useAppStore(
		(state) => state.settings.lyricsCustomFontFileName,
	)
	const lyricsCustomFontFamily = useAppStore(
		(state) => state.settings.lyricsCustomFontFamily,
	)

	return useMemo(() => {
		const targetFileName = separateCustomFonts
			? lyricsCustomFontFileName
			: customFontFileName
		const targetFamily = separateCustomFonts
			? lyricsCustomFontFamily
			: customFontFamily

		if (targetFileName) {
			return ensureCustomFontRegisteredSync(targetFileName, targetFamily)
		}
		return targetFamily?.trim() || null
	}, [
		separateCustomFonts,
		customFontFileName,
		customFontFamily,
		lyricsCustomFontFileName,
		lyricsCustomFontFamily,
	])
}
