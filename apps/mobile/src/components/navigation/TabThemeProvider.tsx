import type { ReactNode } from 'react'
import { useMemo } from 'react'
import { useColorScheme } from 'react-native'
import { ThemeProvider, useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'
import { useExtractedBackgroundThemeColor } from '@/lib/theme/tabBackgroundColor'

import type { HomeTabKey } from './TabCustomBackground'

interface TabThemeProviderProps {
	tab: HomeTabKey
	children: ReactNode
}

/**
 * 当用户开启「背景图主色适配」且当前主页面（「搜索」「音乐库」「我的」）存在自定义背景图时，
 * 仅对该主页面子树覆写 Paper 主题色为当前背景图提取的主色调；
 * 其他区域（设置、播放器、歌单详情、底栏、弹窗等）仍保持跟随用户自定义的主题色。
 */
export default function TabThemeProvider({
	tab,
	children,
}: TabThemeProviderProps) {
	const parentTheme = useTheme()
	const colorScheme = useColorScheme()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const adaptiveBackground = useAppStore(
		(state) => state.settings.adaptiveBackground ?? false,
	)
	const enableTabBackgroundThemeColor = useAppStore(
		(state) => state.settings.enableTabBackgroundThemeColor ?? false,
	)
	const savedBg = useAppStore((state) => {
		if (tab === 'search') return state.settings.customBackgroundSearch
		if (tab === 'library') return state.settings.customBackgroundLibrary
		return state.settings.customBackgroundMy
	})

	const shouldExtract =
		enableTabBackgroundThemeColor && !pureWhiteBackground && Boolean(savedBg)
	const extractedPrimary = useExtractedBackgroundThemeColor(
		savedBg,
		shouldExtract,
	)

	const scopedTheme = useMemo(() => {
		if (!shouldExtract || !extractedPrimary) {
			return parentTheme
		}
		return {
			...parentTheme,
			colors: buildMaterial3PaperColors(
				colorScheme,
				extractedPrimary,
				adaptiveBackground,
			),
		}
	}, [
		shouldExtract,
		extractedPrimary,
		parentTheme,
		colorScheme,
		adaptiveBackground,
	])

	if (scopedTheme === parentTheme) {
		return <>{children}</>
	}

	return <ThemeProvider theme={scopedTheme}>{children}</ThemeProvider>
}
