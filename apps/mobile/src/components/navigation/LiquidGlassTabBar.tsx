import { NativeLiquidGlassView } from '@bbplayer/orpheus'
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

const PILL_HEIGHT = 62
const PILL_INNER_PADDING = 4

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
 * Telegram-iOS 风格 iOS 15+ 默认液态玻璃悬浮底栏（参考 TabBarComponent + LiquidLensView）：
 * - 外层采用基于 CABackdropLayer + 饱和度矩阵 + 折射网格与高光描边的液态玻璃胶囊
 * - 激活滑块内置 LiquidLens 透镜层，支持点击瞬移微抬以及跨标签页横向按压滑动连续切换
 */
export function LiquidGlassTabBar({
	state,
	descriptors,
	navigation,
}: BottomTabBarProps) {
	const parentColors = useTheme().colors
	const colorScheme = useColorScheme()
	const isDark = colorScheme === 'dark'
	const insets = useSafeAreaInsets()
	const { width: windowWidth } = useWindowDimensions()

	const pureWhiteBackground = useAppStore((s) => s.settings.pureWhiteBackground)
	const enableTabBackgroundThemeColor = useAppStore(
		(s) => s.settings.enableTabBackgroundThemeColor ?? false,
	)
	const customFontFamily = useAppStore((s) => s.settings.customFontFamily)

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
		enableTabBackgroundThemeColor &&
		!pureWhiteBackground &&
		Boolean(activeTabSavedBg)
	const extractedPrimary = useExtractedBackgroundThemeColor(
		activeTabSavedBg,
		shouldExtract,
	)

	const colors = useMemo(() => {
		if (!shouldExtract || !extractedPrimary) {
			return parentColors
		}
		return buildMaterial3PaperColors(colorScheme, extractedPrimary, true)
	}, [shouldExtract, extractedPrimary, parentColors, colorScheme])

	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((s) => s.activeSkinIndex)
	const enabledTabBarIcons = useSkinStore((s) => s.enabledTabBarIcons)
	const tabBarIconSilhouette = useSkinStore((s) => s.tabBarIconSilhouette)
	const safeSkinIndex = activeSkinIndex >= 0 ? activeSkinIndex : 0
	const skinIcons = activeSkin?.skins[safeSkinIndex]?.tabBar.icons

	const visibleRoutes = useMemo(
		() =>
			state.routes.filter(
				(route) => descriptors[route.key]?.options.tabBarItemHidden !== true,
			),
		[state.routes, descriptors],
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

	const lensX = useSharedValue(activeVisibleIndex * slotWidth)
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
			lensX.set(
				withSpring(activeVisibleIndex * slotWidth, {
					damping: 22,
					stiffness: 300,
					mass: 0.8,
				}),
			)
		}
	}, [activeVisibleIndex, slotWidth, lensX, isScrubbingSv])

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
			lensX.set(
				withSpring(slotIndex * slotWidth, {
					damping: 20,
					stiffness: 300,
					mass: 0.8,
				}),
			)
			if (slotIndex !== activeVisibleIndex) {
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				navigateToVisibleIndex(slotIndex)
			}
		},
		[activeVisibleIndex, lensX, navigateToVisibleIndex, slotWidth],
	)

	const handleScrubCancel = useCallback(() => {
		setScrubHoveredIndex(null)
		lensX.set(
			withSpring(activeVisibleIndex * slotWidth, {
				damping: 20,
				stiffness: 300,
				mass: 0.8,
			}),
		)
	}, [activeVisibleIndex, lensX, slotWidth])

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
				const localX = event.x - PILL_INNER_PADDING
				const touchedSlot = Math.max(
					0,
					Math.min(count - 1, Math.floor(localX / sw)),
				)
				const startX = Math.max(0, Math.min(maxX, touchedSlot * sw))
				dragStartX.set(startX)
				lensX.set(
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
				const rawNextX = dragStartX.value + event.translationX
				const rubberX =
					rawNextX < 0
						? rawNextX * 0.18
						: rawNextX > maxX
							? maxX + (rawNextX - maxX) * 0.18
							: rawNextX
				lensX.set(rubberX)

				const clampedX = Math.max(0, Math.min(maxX, rawNextX))
				const slot = Math.max(0, Math.min(count - 1, Math.round(clampedX / sw)))
				if (slot !== lastSlotSv.value) {
					lastSlotSv.set(slot)
					scheduleOnRN(handleScrubHoverChange, slot)
				}
			},
			onFinalize: (event: { state?: number; canceled?: boolean }) => {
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
			lensX,
			isScrubbingSv,
			lastSlotSv,
			lensLift,
			handleScrubHoverChange,
			handleScrubCommit,
			handleScrubCancel,
		],
	)

	const scrubPan = usePanGesture(scrubPanConfig)

	const lensAnimatedStyle = useAnimatedStyle(() => {
		const lift = lensLift.value
		return {
			transform: [
				{ translateX: lensX.value },
				{ scaleX: interpolate(lift, [0, 1], [1, 1.07]) },
				{ scaleY: interpolate(lift, [0, 1], [1, 1.12]) },
			],
		}
	}, [lensX, lensLift])

	const lensOverlayAnimatedStyle = useAnimatedStyle(() => ({
		opacity: interpolate(lensLift.value, [0, 1], [0.55, 1]),
	}))

	const capsuleTint = pureWhiteBackground
		? colors.background
		: shouldExtract
			? isDark
				? Color('#1a1a1e')
						.mix(Color(colors.elevation.level2), 0.06)
						.alpha(0.22)
						.rgb()
						.string()
				: Color('#ffffff')
						.mix(Color(colors.surface), 0.06)
						.alpha(0.24)
						.rgb()
						.string()
			: isDark
				? 'rgba(26, 26, 30, 0.22)'
				: 'rgba(255, 255, 255, 0.24)'

	const restingLensBg = pureWhiteBackground
		? Color(colors.primary).alpha(0.12).rgb().string()
		: isDark
			? 'rgba(255, 255, 255, 0.14)'
			: 'rgba(0, 0, 0, 0.065)'

	const restingLensBorder = pureWhiteBackground
		? Color(colors.primary).alpha(0.25).rgb().string()
		: isDark
			? 'rgba(255, 255, 255, 0.22)'
			: 'rgba(255, 255, 255, 0.72)'

	const bottomOffset = Math.max(insets.bottom, 10) + 6
	const effectiveActiveIndex = scrubHoveredIndex ?? activeVisibleIndex

	const pillInnerContent = (
		<GestureDetector gesture={scrubPan}>
			<View style={styles.pillInnerRow}>
				<Animated.View
					pointerEvents='none'
					style={[styles.lensWrapper, { width: slotWidth }, lensAnimatedStyle]}
				>
					{pureWhiteBackground ? (
						<View
							style={[
								styles.lensFallback,
								{
									backgroundColor: restingLensBg,
									borderColor: restingLensBorder,
								},
							]}
						/>
					) : (
						<Animated.View
							style={[styles.lensGlassFill, lensOverlayAnimatedStyle]}
						>
							<NativeLiquidGlassView
								glassStyle='lens'
								cornerRadius={-1}
								isDark={isDark}
								blurRadius={1.2}
								tintColor={restingLensBg}
								refractionEnabled
								shadowEnabled={false}
								isInteractive={false}
								style={styles.lensGlassFill}
							/>
						</Animated.View>
					)}
				</Animated.View>

				{visibleRoutes.map((route, visibleIdx) => {
					const options = descriptors[route.key]?.options
					const meta = TAB_FALLBACK_META[route.name]
					const label =
						options?.tabBarLabel ?? options?.title ?? meta?.label ?? route.name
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
						: isDark
							? 'rgba(255, 255, 255, 0.72)'
							: 'rgba(0, 0, 0, 0.62)'

					const onPress = () => {
						void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
						lensLift.set(
							withSequence(
								withSpring(0.85, { damping: 18, stiffness: 360, mass: 0.7 }),
								withSpring(0, { damping: 20, stiffness: 280, mass: 0.8 }),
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
								options?.tabBarButtonTestID ?? `liquid-glass-tab-${route.name}`
							}
							style={({ pressed }) => [
								styles.tabItem,
								{ opacity: pressed ? 0.78 : 1 },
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
									customFontFamily
										? { fontFamily: customFontFamily }
										: undefined,
								]}
							>
								{label}
							</Text>
						</Pressable>
					)
				})}
			</View>
		</GestureDetector>
	)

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
			{pureWhiteBackground ? (
				<View
					style={[
						styles.capsule,
						styles.pureWhiteCapsule,
						{
							width: pillWidth,
							backgroundColor: colors.background,
							borderColor: colors.outlineVariant,
						},
					]}
					accessibilityRole='tablist'
					testID='liquid-glass-tab-bar'
				>
					{pillInnerContent}
				</View>
			) : (
				<NativeLiquidGlassView
					glassStyle='clear'
					cornerRadius={-1}
					isDark={isDark}
					blurRadius={2.2}
					tintColor={capsuleTint}
					refractionEnabled
					shadowEnabled
					isInteractive={false}
					style={[styles.capsule, { width: pillWidth }]}
					accessibilityRole='tablist'
					testID='liquid-glass-tab-bar'
				>
					{pillInnerContent}
				</NativeLiquidGlassView>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	outerWrapper: {
		alignItems: 'center',
		justifyContent: 'flex-end',
	},
	capsule: {
		height: PILL_HEIGHT,
		borderRadius: PILL_HEIGHT / 2,
		padding: PILL_INNER_PADDING,
	},
	pureWhiteCapsule: {
		borderWidth: 1,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.08,
		shadowRadius: 16,
		elevation: 8,
	},
	pillInnerRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		position: 'relative',
	},
	lensWrapper: {
		position: 'absolute',
		left: 0,
		top: 0,
		bottom: 0,
		borderRadius: (PILL_HEIGHT - PILL_INNER_PADDING * 2) / 2,
		overflow: 'hidden',
	},
	lensGlassFill: {
		flex: 1,
		borderRadius: (PILL_HEIGHT - PILL_INNER_PADDING * 2) / 2,
	},
	lensFallback: {
		flex: 1,
		borderRadius: (PILL_HEIGHT - PILL_INNER_PADDING * 2) / 2,
		borderWidth: 1,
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
		lineHeight: 14,
		letterSpacing: 0.2,
	},
})
