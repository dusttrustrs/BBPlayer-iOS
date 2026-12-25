import type { BottomTabBarProps } from '@bottom-tabs/react-navigation'
import Icon from '@react-native-vector-icons/material-design-icons'
import Color from 'color'
import { Image } from 'expo-image'
import { CommonActions } from 'expo-router/react-navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
	Pressable,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import { Text, useTheme } from 'react-native-paper'
import Animated, {
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSequence,
	withSpring,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { LiquidGlassChristmasLights } from '@/components/christmas/ChristmasDecorations'
import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'
import {
	getTabSavedBackground,
	resolveHomeTabFromRouteName,
	useExtractedBackgroundThemeColor,
} from '@/lib/theme/tabBackgroundColor'
import * as Haptics from '@/utils/haptics'

import type { HomeTabKey } from './TabCustomBackground'

const PILL_HEIGHT = 60
const PILL_INNER_PADDING = 5

const TAB_FALLBACK_META: Record<
	string,
	{
		label: string
		activeIcon: 'magnify' | 'bookshelf' | 'account'
		inactiveIcon: 'magnify' | 'bookshelf' | 'account-outline'
		skinSlot: 'home' | 'library' | 'settings'
		tabKey: HomeTabKey
	}
> = {
	index: {
		label: '搜索',
		activeIcon: 'magnify',
		inactiveIcon: 'magnify',
		skinSlot: 'home',
		tabKey: 'search',
	},
	'library/[tab]': {
		label: '音乐库',
		activeIcon: 'bookshelf',
		inactiveIcon: 'bookshelf',
		skinSlot: 'library',
		tabKey: 'library',
	},
	my: {
		label: '我的',
		activeIcon: 'account',
		inactiveIcon: 'account-outline',
		skinSlot: 'settings',
		tabKey: 'my',
	},
}

/**
 * 悬浮胶囊底栏（参考 BiliMusic BmDock 与 PiliPlus 悬浮底栏设计）：
 * - 独立悬浮圆角胶囊，居中适配手机与 iPad / 横屏宽度
 * - 内置弹性滑块指示器（Reanimated Spring）随当前选中页平滑滑移
 * - 兼容深浅色、动态主题色、主页背景动态取色以及独立装扮图标开关
 */
export function FloatingTabBar({
	state,
	descriptors,
	navigation,
}: BottomTabBarProps) {
	const parentColors = useTheme().colors
	const colorScheme = useColorScheme()
	const isDark = colorScheme === 'dark'
	const insets = useSafeAreaInsets()
	const { width: windowWidth } = useWindowDimensions()

	const enableTabBackgroundThemeColor = useAppStore(
		(s) => s.settings.enableTabBackgroundThemeColor ?? false,
	)

	const activeRouteName = state.routes[state.index]?.name ?? 'index'
	const activeTabKey: HomeTabKey =
		TAB_FALLBACK_META[activeRouteName]?.tabKey ??
		resolveHomeTabFromRouteName(activeRouteName)

	useEffect(() => {
		if (nowPlayingBarStore$.activeHomeTab.peek() !== activeTabKey) {
			nowPlayingBarStore$.activeHomeTab.set(activeTabKey)
		}
	}, [activeTabKey])

	const activeTabSavedBg = useAppStore((s) =>
		getTabSavedBackground(s.settings, activeTabKey),
	)
	const shouldExtract =
		enableTabBackgroundThemeColor && Boolean(activeTabSavedBg)
	const extractedPrimary = useExtractedBackgroundThemeColor(
		activeTabSavedBg,
		shouldExtract,
	)

	const colors = useMemo(() => {
		if (!shouldExtract || !extractedPrimary) {
			return parentColors
		}
		// 始终启用背景色混合，确保胶囊表面与激活高亮同时跟随当前主页背景取色
		return buildMaterial3PaperColors(colorScheme, extractedPrimary, true)
	}, [shouldExtract, extractedPrimary, parentColors, colorScheme])

	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((s) => s.activeSkinIndex)
	const enabledTabBarIcons = useSkinStore((s) => s.enabledTabBarIcons)
	const tabBarIconSilhouette = useSkinStore((s) => s.tabBarIconSilhouette)
	const safeSkinIndex = activeSkinIndex >= 0 ? activeSkinIndex : 0
	const skinIcons = activeSkin?.skins[safeSkinIndex]?.tabBar.icons

	const visibleRoutes = state.routes.filter(
		(route) => descriptors[route.key]?.options.tabBarItemHidden !== true,
	)
	const tabCount = Math.max(visibleRoutes.length, 1)
	const activeVisibleIndex = Math.max(
		0,
		visibleRoutes.findIndex(
			(route) => route.key === state.routes[state.index]?.key,
		),
	)
	const [scrubHoveredIndex, setScrubHoveredIndex] = useState<number | null>(
		null,
	)

	const availWidth = Math.max(260, windowWidth - insets.left - insets.right)
	const pillWidth =
		availWidth >= 500
			? Math.min(availWidth - 64, 348)
			: Math.min(Math.max(availWidth - 44, 256), 336)
	const innerWidth = pillWidth - PILL_INNER_PADDING * 2
	const slotWidth = innerWidth / tabCount

	const indicatorX = useSharedValue(activeVisibleIndex * slotWidth)
	const lensLift = useSharedValue(0)
	const dragStartX = useSharedValue(0)
	const isScrubbingSv = useSharedValue(false)
	const lastSlotSv = useSharedValue(activeVisibleIndex)
	const slotWidthSv = useSharedValue(slotWidth)
	const tabCountSv = useSharedValue(tabCount)

	useEffect(() => {
		slotWidthSv.set(slotWidth)
		tabCountSv.set(tabCount)
	}, [slotWidth, tabCount, slotWidthSv, tabCountSv])

	useEffect(() => {
		if (!isScrubbingSv.value) {
			indicatorX.set(
				withSpring(activeVisibleIndex * slotWidth, {
					damping: 20,
					stiffness: 260,
					mass: 0.85,
				}),
			)
		}
	}, [activeVisibleIndex, slotWidth, indicatorX, isScrubbingSv])

	const navigateToVisibleIndex = useCallback(
		(targetVisibleIdx: number) => {
			const route = visibleRoutes[targetVisibleIdx]
			if (!route) return
			const options = descriptors[route.key]?.options
			const alreadyFocused = state.routes[state.index]?.key === route.key
			const event = navigation.emit({
				type: 'tabPress',
				target: route.key,
				canPreventDefault: true,
			})
			if (
				!alreadyFocused &&
				!event.defaultPrevented &&
				!options?.preventsDefault
			) {
				navigation.dispatch({
					...CommonActions.navigate(route.name, route.params),
					target: state.key,
				})
			}
		},
		[
			visibleRoutes,
			descriptors,
			state.routes,
			state.index,
			state.key,
			navigation,
		],
	)

	const handleScrubHoverChange = useCallback((slotIndex: number) => {
		setScrubHoveredIndex(slotIndex)
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
	}, [])

	const handleScrubCommit = useCallback(
		(slotIndex: number) => {
			setScrubHoveredIndex(null)
			indicatorX.set(
				withSpring(slotIndex * slotWidth, {
					damping: 20,
					stiffness: 280,
					mass: 0.8,
				}),
			)
			if (slotIndex !== activeVisibleIndex) {
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				navigateToVisibleIndex(slotIndex)
			}
		},
		[activeVisibleIndex, indicatorX, navigateToVisibleIndex, slotWidth],
	)

	const handleScrubCancel = useCallback(() => {
		setScrubHoveredIndex(null)
		indicatorX.set(
			withSpring(activeVisibleIndex * slotWidth, {
				damping: 20,
				stiffness: 280,
				mass: 0.8,
			}),
		)
	}, [activeVisibleIndex, indicatorX, slotWidth])

	const scrubPanConfig = useMemo(
		() => ({
			enabled: tabCount > 1,
			activeOffsetX: [-6, 6] as [number, number],
			failOffsetY: [-24, 24] as [number, number],
			onActivate: (event: { x: number }) => {
				'worklet'
				const count = Math.max(1, tabCountSv.value)
				const sw = Math.max(1, slotWidthSv.value)
				const maxX = Math.max(0, (count - 1) * sw)
				const startX = Math.max(0, Math.min(maxX, event.x - sw * 0.5))
				const touchedSlot = Math.max(
					0,
					Math.min(count - 1, Math.round(startX / sw)),
				)
				dragStartX.set(startX)
				indicatorX.set(
					withSpring(startX, {
						damping: 22,
						stiffness: 360,
						mass: 0.7,
					}),
				)
				isScrubbingSv.set(true)
				lastSlotSv.set(touchedSlot)
				lensLift.set(
					withSpring(1, {
						damping: 18,
						stiffness: 340,
						mass: 0.7,
					}),
				)
				scheduleOnRN(handleScrubHoverChange, touchedSlot)
			},
			onUpdate: (event: { translationX: number }) => {
				'worklet'
				if (!isScrubbingSv.value) return
				const count = Math.max(1, tabCountSv.value)
				const sw = Math.max(1, slotWidthSv.value)
				const maxX = Math.max(0, (count - 1) * sw)
				const rawX = dragStartX.value + event.translationX
				const dampedX =
					rawX < 0
						? rawX * 0.18
						: rawX > maxX
							? maxX + (rawX - maxX) * 0.18
							: rawX
				indicatorX.set(dampedX)

				const clampedX = Math.max(0, Math.min(maxX, rawX))
				const slot = Math.max(0, Math.min(count - 1, Math.round(clampedX / sw)))
				if (slot !== lastSlotSv.value) {
					lastSlotSv.set(slot)
					scheduleOnRN(handleScrubHoverChange, slot)
				}
			},
			onFinalize: (event: { canceled?: boolean }) => {
				'worklet'
				if (!isScrubbingSv.value) return
				isScrubbingSv.set(false)
				lensLift.set(
					withSpring(0, {
						damping: 20,
						stiffness: 280,
						mass: 0.8,
					}),
				)
				if (event.canceled) {
					scheduleOnRN(handleScrubCancel)
					return
				}
				scheduleOnRN(handleScrubCommit, lastSlotSv.value)
			},
		}),
		[
			tabCount,
			tabCountSv,
			slotWidthSv,
			dragStartX,
			indicatorX,
			isScrubbingSv,
			lastSlotSv,
			lensLift,
			handleScrubHoverChange,
			handleScrubCommit,
			handleScrubCancel,
		],
	)

	const scrubPan = usePanGesture(scrubPanConfig)

	const indicatorStyle = useAnimatedStyle(() => {
		const lift = lensLift.value
		return {
			transform: [
				{ translateX: indicatorX.value },
				{ scaleX: interpolate(lift, [0, 1], [1, 1.05]) },
				{ scaleY: interpolate(lift, [0, 1], [1, 1.08]) },
			],
		}
	})

	const capsuleBackground = Color(
		isDark ? colors.elevation.level3 : colors.elevation.level2,
	)
		.alpha(isDark ? 0.94 : 0.95)
		.rgb()
		.string()
	const capsuleBorderColor = isDark
		? 'rgba(255, 255, 255, 0.14)'
		: Color(colors.outlineVariant).alpha(0.65).rgb().string()

	const lensBackground = Color(colors.primary)
		.alpha(isDark ? 0.22 : 0.14)
		.rgb()
		.string()
	const lensBorderColor = Color(colors.primary)
		.alpha(isDark ? 0.28 : 0.18)
		.rgb()
		.string()

	const bottomOffset = Math.max(insets.bottom, 10) + 6
	const effectiveActiveIndex = scrubHoveredIndex ?? activeVisibleIndex

	return (
		<View
			pointerEvents='box-none'
			style={[
				styles.outerWrapper,
				{
					paddingBottom: bottomOffset,
					paddingLeft: insets.left,
					paddingRight: insets.right,
				},
			]}
		>
			<View style={[styles.capsuleWrapper, { width: pillWidth }]}>
				<View
					style={[
						styles.capsule,
						{
							width: pillWidth,
							backgroundColor: capsuleBackground,
							borderColor: capsuleBorderColor,
							shadowOpacity: isDark ? 0.36 : 0.14,
						},
					]}
					accessibilityRole='tablist'
					testID='floating-tab-bar'
				>
					<GestureDetector gesture={scrubPan}>
						<View style={styles.pillInnerRow}>
							{/* 弹性滑块激活指示胶囊（支持点击弹簧切换与手指无级滑动调节） */}
							<Animated.View
								pointerEvents='none'
								style={[
									styles.activeLens,
									{
										width: slotWidth,
										backgroundColor: lensBackground,
										borderColor: lensBorderColor,
									},
									indicatorStyle,
								]}
							/>

							{visibleRoutes.map((route, visibleIdx) => {
								const options = descriptors[route.key]?.options
								const meta = TAB_FALLBACK_META[route.name]
								const label =
									options?.tabBarLabel ??
									options?.title ??
									meta?.label ??
									route.name
								const focused = visibleIdx === effectiveActiveIndex

								const isSlotSkinEnabled = meta
									? (enabledTabBarIcons?.[meta.tabKey] ?? true)
									: false
								const skinIconUri =
									isSlotSkinEnabled && meta
										? focused
											? skinIcons?.[meta.skinSlot].selected
											: skinIcons?.[meta.skinSlot].default
										: undefined

								const tintColor = focused
									? colors.primary
									: colors.onSurfaceVariant

								const onPress = () => {
									void Haptics.performHaptics(
										Haptics.AndroidHaptics.Context_Click,
									)
									lensLift.set(
										withSequence(
											withSpring(0.7, {
												damping: 18,
												stiffness: 360,
												mass: 0.7,
											}),
											withSpring(0, {
												damping: 20,
												stiffness: 280,
												mass: 0.8,
											}),
										),
									)
									navigateToVisibleIndex(visibleIdx)
								}

								const onLongPress = () => {
									navigation.emit({
										type: 'tabLongPress',
										target: route.key,
									})
								}

								return (
									<Pressable
										key={route.key}
										onPress={onPress}
										onLongPress={onLongPress}
										accessibilityRole='tab'
										accessibilityState={{
											selected: state.routes[state.index]?.key === route.key,
										}}
										accessibilityLabel={label}
										testID={
											options?.tabBarButtonTestID ??
											`floating-tab-${route.name}`
										}
										style={({ pressed }) => [
											styles.tabItem,
											{ opacity: pressed ? 0.72 : 1 },
										]}
									>
										{skinIconUri ? (
											<Image
												source={{ uri: skinIconUri }}
												style={styles.skinIcon}
												contentFit='contain'
												tintColor={tabBarIconSilhouette ? tintColor : undefined}
											/>
										) : (
											<Icon
												name={
													focused
														? (meta?.activeIcon ?? 'circle')
														: (meta?.inactiveIcon ?? 'circle-outline')
												}
												size={22}
												color={tintColor}
											/>
										)}
										<Text
											numberOfLines={1}
											style={[
												styles.tabLabel,
												{
													color: tintColor,
													fontWeight: focused ? '700' : '500',
												},
											]}
										>
											{label}
										</Text>
									</Pressable>
								)
							})}
						</View>
					</GestureDetector>
				</View>
				<LiquidGlassChristmasLights
					width={pillWidth}
					height={PILL_HEIGHT}
					isDark={isDark}
				/>
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	outerWrapper: {
		width: '100%',
		alignItems: 'center',
		paddingTop: 4,
	},
	capsuleWrapper: {
		position: 'relative',
		height: PILL_HEIGHT,
	},
	capsule: {
		height: PILL_HEIGHT,
		borderRadius: 999,
		borderWidth: 1,
		padding: PILL_INNER_PADDING,
		flexDirection: 'row',
		alignItems: 'center',
		position: 'relative',
		shadowColor: '#000',
		shadowOffset: {
			width: 0,
			height: 8,
		},
		shadowRadius: 20,
		elevation: 10,
	},
	pillInnerRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		position: 'relative',
		height: '100%',
	},
	activeLens: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		left: 0,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
	},
	tabItem: {
		flex: 1,
		height: '100%',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 2,
		zIndex: 1,
	},
	skinIcon: {
		width: 24,
		height: 24,
	},
	tabLabel: {
		fontSize: 11,
		lineHeight: 13,
	},
})
