import type { ReactNode } from 'react'
import { createContext, useMemo } from 'react'
import { useColorScheme } from 'react-native'
import { ThemeProvider, useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'
import {
	getTabSavedBackground,
	useExtractedBackgroundThemeColor,
} from '@/lib/theme/tabBackgroundColor'

import type { HomeTabKey } from './TabCustomBackground'

/**
 * 向当前主页面子树（含 useNowPlayingBar）共享提取到的背景图主色调；
 * 未开启「主页背景取色」或当前页无背景图时为 null。
 */
export const TabExtractedPrimaryContext = createContext<string | null>(null)

/**
 * 向当前主页面子树共享所属主页 tab 键（「搜索」「音乐库」「我的」）。
 */
export const TabHomeKeyContext = createContext<HomeTabKey | null>(null)

interface TabThemeProviderProps {
	tab: HomeTabKey
	children: ReactNode
}

/**
 * 当用户开启「主页背景取色」且当前主页面（「搜索」「音乐库」「我的」）存在自定义背景图时，
 * 对该主页面子树（及聚焦时下方的悬浮播放条、播放队列与底栏）覆写 Paper 主题色为当前背景图提取的主色调；
 * 其他区域（设置、播放器、歌单详情等）仍保持跟随用户自定义的主题色。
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
	const savedBg = useAppStore((state) =>
		getTabSavedBackground(state.settings, tab),
	)

	const shouldExtract =
		enableTabBackgroundThemeColor && !pureWhiteBackground && Boolean(savedBg)
	const extractedPrimary = useExtractedBackgroundThemeColor(
		savedBg,
		shouldExtract,
	)
	const activePrimary = shouldExtract ? extractedPrimary : null

	const scopedTheme = useMemo(() => {
		if (!activePrimary) {
			return parentTheme
		}
		return {
			...parentTheme,
			colors: buildMaterial3PaperColors(
				colorScheme,
				activePrimary,
				adaptiveBackground,
			),
		}
	}, [activePrimary, parentTheme, colorScheme, adaptiveBackground])

	return (
		<TabHomeKeyContext.Provider value={tab}>
			<TabExtractedPrimaryContext.Provider value={activePrimary}>
				{scopedTheme === parentTheme ? (
					children
				) : (
					<ThemeProvider theme={scopedTheme}>{children}</ThemeProvider>
				)}
			</TabExtractedPrimaryContext.Provider>
		</TabHomeKeyContext.Provider>
	)
}
