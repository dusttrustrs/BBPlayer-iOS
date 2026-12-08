import { useMemo } from 'react'

import useAppStore from '@/hooks/stores/useAppStore'
import { ensureCustomFontRegisteredSync } from '@/lib/theme/customFont'

export function useLyricsCustomFontFamily(): string | null {
	const lyricsCustomFontFileName = useAppStore(
		(state) => state.settings.lyricsCustomFontFileName,
	)
	const lyricsCustomFontFamily = useAppStore(
		(state) => state.settings.lyricsCustomFontFamily,
	)

	return useMemo(() => {
		if (lyricsCustomFontFileName) {
			return ensureCustomFontRegisteredSync(
				lyricsCustomFontFileName,
				lyricsCustomFontFamily,
			)
		}
		return lyricsCustomFontFamily?.trim() || null
	}, [lyricsCustomFontFileName, lyricsCustomFontFamily])
}
