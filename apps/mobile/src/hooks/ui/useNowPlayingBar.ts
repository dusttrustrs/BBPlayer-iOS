import { useFocusEffect } from 'expo-router'
import { useCallback, useContext } from 'react'

import {
	TabExtractedPrimaryContext,
	TabHomeKeyContext,
} from '@/components/navigation/TabThemeProvider'
import { useBottomTabBarHeight } from '@/hooks/router/useBottomTabBarHeight'
import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'

/** 只有聚焦页面能提供播放条配置；异步取色与主页背景取色也随焦点更新。 */
export function useNowPlayingBar(backgroundColor?: string) {
	const bottomTabBarHeight = useBottomTabBarHeight()
	const tabThemePrimaryColor = useContext(TabExtractedPrimaryContext)
	const activeHomeTab = useContext(TabHomeKeyContext)

	useFocusEffect(
		useCallback(() => {
			const owner = Symbol('now-playing-bar-page')
			nowPlayingBarStore$.assign({
				owner,
				backgroundColor,
				bottomTabBarHeight,
				retainedBottomTabBarHeight: bottomTabBarHeight,
				...(activeHomeTab ? { activeHomeTab } : {}),
				tabThemePrimaryColor,
				retainedTabThemePrimaryColor: tabThemePrimaryColor,
			})
			return () => {
				// 避免旧页面延迟失焦时清掉新页面已经发布的配置。
				if (nowPlayingBarStore$.owner.peek() === owner) {
					nowPlayingBarStore$.assign({
						owner: null,
						backgroundColor: undefined,
						bottomTabBarHeight: 0,
						tabThemePrimaryColor: null,
					})
				}
			}
		}, [
			backgroundColor,
			bottomTabBarHeight,
			activeHomeTab,
			tabThemePrimaryColor,
		]),
	)
}
