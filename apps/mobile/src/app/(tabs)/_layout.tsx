import type {
	BottomTabBarProps,
	NativeBottomTabNavigationEventMap,
	NativeBottomTabNavigationOptions,
} from '@bottom-tabs/react-navigation'
import { createNativeBottomTabNavigator } from '@bottom-tabs/react-navigation'
import { useValue } from '@legendapp/state/react'
import Icon from '@react-native-vector-icons/material-design-icons'
import { withLayoutContext } from 'expo-router'
import type {
	ParamListBase,
	TabNavigationState,
} from 'expo-router/react-navigation'
import { useCallback, useMemo } from 'react'
import { useColorScheme } from 'react-native'
import { useTheme } from 'react-native-paper'

import { FloatingTabBar } from '@/components/navigation/FloatingTabBar'
import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'
import {
	getTabSavedBackground,
	useExtractedBackgroundThemeColor,
} from '@/lib/theme/tabBackgroundColor'

const BottomTabNavigator = createNativeBottomTabNavigator().Navigator

const Tabs = withLayoutContext<
	NativeBottomTabNavigationOptions,
	typeof BottomTabNavigator,
	TabNavigationState<ParamListBase>,
	NativeBottomTabNavigationEventMap
>(BottomTabNavigator)

interface nonNullableIcon {
	uri: string
	scale: number
}

const searchIcon = Icon.getImageSourceSync('magnify', 24) as nonNullableIcon
const libraryIcon = Icon.getImageSourceSync('bookshelf', 24) as nonNullableIcon
const profileIcon = Icon.getImageSourceSync('account', 24) as nonNullableIcon

export default function TabLayout() {
	const parentThemes = useTheme().colors
	const colorScheme = useColorScheme()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const enableTabBackgroundThemeColor = useAppStore(
		(state) => state.settings.enableTabBackgroundThemeColor ?? false,
	)
	const activeHomeTab = useValue(nowPlayingBarStore$.activeHomeTab)
	const tabThemePrimaryColor = useValue(
		nowPlayingBarStore$.tabThemePrimaryColor,
	)
	const retainedTabThemePrimaryColor = useValue(
		nowPlayingBarStore$.retainedTabThemePrimaryColor,
	)
	const activeOwner = useValue(nowPlayingBarStore$.owner)

	const activeTabSavedBg = useAppStore((state) =>
		getTabSavedBackground(state.settings, activeHomeTab),
	)
	const shouldExtract =
		enableTabBackgroundThemeColor &&
		!pureWhiteBackground &&
		Boolean(activeTabSavedBg)
	const directExtractedPrimary = useExtractedBackgroundThemeColor(
		activeTabSavedBg,
		shouldExtract,
	)

	const effectiveTabPrimary =
		enableTabBackgroundThemeColor && !pureWhiteBackground
			? (directExtractedPrimary ??
				(activeOwner !== null
					? tabThemePrimaryColor
					: retainedTabThemePrimaryColor))
			: null

	const themes = useMemo(() => {
		if (!effectiveTabPrimary) {
			return parentThemes
		}
		return buildMaterial3PaperColors(colorScheme, effectiveTabPrimary, true)
	}, [effectiveTabPrimary, parentThemes, colorScheme])

	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const enabledTabBarIcons = useSkinStore((state) => state.enabledTabBarIcons)
	const tabBarIconSilhouette = useSkinStore(
		(state) => state.tabBarIconSilhouette,
	)
	const enableFloatingTabBar = useAppStore(
		(state) => state.settings.enableFloatingTabBar ?? false,
	)
	const safeSkinIndex = activeSkinIndex >= 0 ? activeSkinIndex : 0
	const skinIcons = activeSkin?.skins[safeSkinIndex]?.tabBar.icons

	const useSearchSkinIcon = Boolean(
		(enabledTabBarIcons?.search ?? true) &&
		skinIcons?.home.default &&
		skinIcons?.home.selected,
	)
	const useLibrarySkinIcon = Boolean(
		(enabledTabBarIcons?.library ?? true) &&
		skinIcons?.library.default &&
		skinIcons?.library.selected,
	)
	const useMySkinIcon = Boolean(
		(enabledTabBarIcons?.my ?? true) &&
		skinIcons?.settings.default &&
		skinIcons?.settings.selected,
	)
	const useAnySkinIcon =
		useSearchSkinIcon || useLibrarySkinIcon || useMySkinIcon
	const useAllSkinIcons =
		useSearchSkinIcon && useLibrarySkinIcon && useMySkinIcon
	const skinIconRenderingMode = tabBarIconSilhouette ? 'automatic' : 'original'

	const renderFloatingTabBar = useCallback(
		(props: BottomTabBarProps) => <FloatingTabBar {...props} />,
		[],
	)

	return (
		<Tabs
			screenOptions={{
				sceneStyle: { backgroundColor: themes.background },
			}}
			disablePageAnimations
			disableTintColor={!tabBarIconSilhouette && useAllSkinIcons}
			iconSize={useAnySkinIcon ? 50 : undefined}
			tabBarActiveTintColor={themes.primary}
			activeIndicatorColor={
				!tabBarIconSilhouette && useAllSkinIcons
					? 'transparent'
					: themes.secondaryContainer
			}
			tabBarStyle={{ backgroundColor: themes.elevation.level1 }}
			floatingTabBar={enableFloatingTabBar}
			tabBar={enableFloatingTabBar ? renderFloatingTabBar : undefined}
			initialRouteName='index'
		>
			<Tabs.Screen
				name='index'
				options={{
					title: '搜索',
					tabBarIconRenderingMode: useSearchSkinIcon
						? skinIconRenderingMode
						: 'automatic',
					tabBarIcon: ({ focused }) => {
						if (!useSearchSkinIcon) return searchIcon
						// 旧皮肤仍使用 home 作为第一个标签的图标槽位。
						const icon = focused
							? skinIcons?.home.selected
							: skinIcons?.home.default
						return icon ? { uri: icon, scale: 1 } : searchIcon
					},
					tabBarLabel: '搜索',
					lazy: true,
				}}
			/>
			<Tabs.Screen
				name='library/[tab]'
				options={{
					title: '音乐库',
					tabBarIconRenderingMode: useLibrarySkinIcon
						? skinIconRenderingMode
						: 'automatic',
					tabBarIcon: ({ focused }) => {
						if (!useLibrarySkinIcon) return libraryIcon
						const icon = focused
							? skinIcons?.library.selected
							: skinIcons?.library.default
						return icon ? { uri: icon, scale: 1 } : libraryIcon
					},
					tabBarLabel: '音乐库',
					lazy: true,
				}}
			/>
			<Tabs.Screen
				name='my'
				options={{
					title: '我的',
					tabBarIconRenderingMode: useMySkinIcon
						? skinIconRenderingMode
						: 'automatic',
					tabBarIcon: ({ focused }) => {
						if (!useMySkinIcon) return profileIcon
						// 旧皮肤仍使用 settings 作为第三个标签的图标槽位。
						const icon = focused
							? skinIcons?.settings.selected
							: skinIcons?.settings.default
						return icon ? { uri: icon, scale: 1 } : profileIcon
					},
					tabBarLabel: '我的',
					lazy: true,
				}}
			/>
		</Tabs>
	)
}
