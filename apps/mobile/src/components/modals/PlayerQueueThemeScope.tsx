import type { ReactNode } from 'react'
import { useMemo } from 'react'
import { useColorScheme } from 'react-native'
import { ThemeProvider, useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'

/**
 * 当用户开启「主页背景取色」并从下方悬浮播放器点击播放列表时，
 * 仅在该次弹出期间为 PlayerQueueModal 覆写与当前主页背景图一致的主题色；
 * 从全屏播放器、歌单详情或其他入口打开时保持正常全局主题色。
 */
export default function PlayerQueueThemeScope({
	children,
}: {
	children: ReactNode
}) {
	const parentTheme = useTheme()
	const colorScheme = useColorScheme()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const overridePrimaryColor = usePlayerQueueSheetStore(
		(state) => state.overridePrimaryColor,
	)

	const scopedTheme = useMemo(() => {
		if (pureWhiteBackground || !overridePrimaryColor) {
			return parentTheme
		}
		return {
			...parentTheme,
			colors: buildMaterial3PaperColors(
				colorScheme,
				overridePrimaryColor,
				true,
			),
		}
	}, [pureWhiteBackground, overridePrimaryColor, parentTheme, colorScheme])

	return <ThemeProvider theme={scopedTheme}>{children}</ThemeProvider>
}
