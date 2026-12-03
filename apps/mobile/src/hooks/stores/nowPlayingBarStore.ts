import { observable } from '@legendapp/state'

import type { HomeTabKey } from '@/components/navigation/TabCustomBackground'

// 这些路由根节点（含其全部子路由）不展示播放条。
export const HIDDEN_SEGMENT_ROOTS = new Set([
	'player',
	'comments',
	'onboarding',
	'settings',
	'performance',
	'test',
	'year-in-review',
])

/** 同时用于导航事件中的路由名和 useSegments 返回的路径。 */
export function shouldHideNowPlayingBar(routeName: string): boolean {
	return (
		HIDDEN_SEGMENT_ROOTS.has(routeName.split('/')[0]) ||
		routeName === 'playlist/external-sync'
	)
}

export interface NowPlayingBarPageState {
	/**
	 * 当前停留的页面是否属于不展示播放条的路由（与 player 页面语义一致）。
	 * 进入这类页面时立即隐藏；离开时等返回动画结束后再恢复显示。
	 */
	hiddenScreenActive: boolean
	owner: symbol | null
	backgroundColor: string | undefined
	bottomTabBarHeight: number
	/** Modal 打开后仍用于维持其底层 Tab 页的播放条位置。 */
	retainedBottomTabBarHeight: number
	/** 当前选中的主页面键（「搜索」「音乐库」「我的」），供悬浮栏、底栏与播放队列实时取色。 */
	activeHomeTab: HomeTabKey
	/** 当前聚焦主页面（「搜索」「音乐库」「我的」）提取到的背景图主色调（开启「主页背景取色」时生效）。 */
	tabThemePrimaryColor: string | null
	/** Modal 打开时保留底层 Tab 页的背景取色主色调。 */
	retainedTabThemePrimaryColor: string | null
}

// 页面展示状态只在当前运行期间有效，不持久化。
export const nowPlayingBarStore$ = observable<NowPlayingBarPageState>({
	hiddenScreenActive: false,
	owner: null,
	backgroundColor: undefined,
	bottomTabBarHeight: 0,
	retainedBottomTabBarHeight: 0,
	activeHomeTab: 'search',
	tabThemePrimaryColor: null,
	retainedTabThemePrimaryColor: null,
})
