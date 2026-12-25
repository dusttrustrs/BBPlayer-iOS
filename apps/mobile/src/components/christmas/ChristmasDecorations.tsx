import { useValue } from '@legendapp/state/react'
import { useSegments } from 'expo-router'
import { memo, useEffect } from 'react'
import {
	Platform,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import Animated, {
	cancelAnimation,
	Easing,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withRepeat,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'

const FAIRY_LIGHTS = [
	{ id: 'b0', color: '#FFE082' },
	{ id: 'b1', color: '#F26D6D' },
	{ id: 'b2', color: '#E3F2FD' },
	{ id: 'b3', color: '#FFE082' },
	{ id: 'b4', color: '#66BB8A' },
	{ id: 'b5', color: '#F26D6D' },
	{ id: 'b6', color: '#FFE082' },
] as const

interface TabBarChristmasCapProps {
	width: number
	isDark: boolean
	variant?: 'glass' | 'md3'
}

/**
 * 悬浮底栏（液态玻璃 / MD3）顶缘圣诞雪霜装饰帽与迷你冬青红果
 */
export const TabBarChristmasCap = memo(function TabBarChristmasCap({
	width,
	isDark,
	variant = 'glass',
}: TabBarChristmasCapProps) {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	if (!enabled) return null

	const capWidth = Math.max(120, width - 36)
	const strokeColor = isDark
		? variant === 'glass'
			? 'rgba(255,255,255,0.45)'
			: 'rgba(255,255,255,0.28)'
		: '#8BBBE6'
	const endColor = isDark ? '#E8F4FF' : '#D4EBFF'

	return (
		<View
			pointerEvents='none'
			style={[styles.tabCapWrap, { width: capWidth }]}
		>
			<Svg
				width={capWidth}
				height={14}
				viewBox='0 0 280 16'
				preserveAspectRatio='none'
			>
				<Defs>
					<LinearGradient
						id={`tabSnow-${variant}`}
						x1='0'
						y1='0'
						x2='0'
						y2='1'
					>
						<Stop
							offset='0'
							stopColor='#FFFFFF'
							stopOpacity='0.96'
						/>
						<Stop
							offset='1'
							stopColor={endColor}
							stopOpacity='0.88'
						/>
					</LinearGradient>
				</Defs>
				<Path
					d='M2 12 C18 4, 40 9, 64 7 C88 2, 114 9, 140 5 C166 2, 192 9, 218 6 C242 3, 262 6, 278 12 C258 14, 232 11, 204 13 C172 15, 142 11, 108 13 C74 15, 42 11, 2 14 Z'
					fill={`url(#tabSnow-${variant})`}
					stroke={strokeColor}
					strokeWidth={0.65}
				/>
				<Circle
					cx='42'
					cy='8'
					r='1.1'
					fill='#FFFFFF'
					opacity={0.95}
				/>
				<Circle
					cx='142'
					cy='7'
					r='1.2'
					fill='#FFFFFF'
					opacity={0.9}
				/>
				<Circle
					cx='226'
					cy='8'
					r='1'
					fill='#FFE8A3'
					opacity={0.9}
				/>
			</Svg>
			<View style={styles.tabHolly}>
				<Svg
					width={20}
					height={14}
					viewBox='0 0 24 16'
				>
					<Path
						d='M12 10 C9 6, 4 5, 2 7 C4 9, 5 11, 3 13 C6 13, 9 12, 12 10 Z'
						fill='#2E8B57'
					/>
					<Path
						d='M12 10 C15 6, 20 5, 22 7 C20 9, 19 11, 21 13 C18 13, 15 12, 12 10 Z'
						fill='#237445'
					/>
					<Circle
						cx='10.2'
						cy='10.8'
						r='2.1'
						fill='#E03E3E'
					/>
					<Circle
						cx='13.8'
						cy='10.8'
						r='2.1'
						fill='#CE2C2C'
					/>
					<Circle
						cx='12'
						cy='8.4'
						r='2.1'
						fill='#EC4C4C'
					/>
					<Circle
						cx='11.3'
						cy='7.7'
						r='0.55'
						fill='#FFFFFF'
						opacity={0.85}
					/>
				</Svg>
			</View>
		</View>
	)
})

const TwinkleBulb = memo(function TwinkleBulb({
	color,
	index,
	active,
}: {
	color: string
	index: number
	active: boolean
}) {
	const pulse = useSharedValue((index % 3) * 0.33)

	useEffect(() => {
		if (!active) {
			cancelAnimation(pulse)
			pulse.set(0.85)
			return
		}
		pulse.set(
			withRepeat(
				withTiming(1, {
					duration: 1300 + (index % 3) * 420,
					easing: Easing.inOut(Easing.sin),
				}),
				-1,
				true,
			),
		)
		return () => cancelAnimation(pulse)
	}, [active, index, pulse])

	const bulbStyle = useAnimatedStyle(() => ({
		opacity: 0.48 + pulse.value * 0.52,
		transform: [{ scale: 0.86 + pulse.value * 0.24 }],
	}))

	return (
		<Animated.View
			style={[
				styles.fairyBulb,
				{
					backgroundColor: color,
					shadowColor: color,
				},
				bulbStyle,
			]}
		/>
	)
})

/**
 * iOS 26 原生液态玻璃底栏顶缘微光圣诞灯串与雪霜挂饰
 */
export const NativeTabBarChristmasOverlay = memo(
	function NativeTabBarChristmasOverlay() {
		const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
		const enableFloatingTabBar = useAppStore(
			(s) => s.settings.enableFloatingTabBar ?? false,
		)
		const segments = useSegments()
		const tabBarHeight = useValue(nowPlayingBarStore$.bottomTabBarHeight)
		const insets = useSafeAreaInsets()
		const { width: windowWidth } = useWindowDimensions()
		const colorScheme = useColorScheme()
		const isDark = colorScheme === 'dark'
		const reduceMotion = useReducedMotion()

		if (
			Platform.OS !== 'ios' ||
			!enabled ||
			enableFloatingTabBar ||
			segments[0] !== '(tabs)'
		) {
			return null
		}

		const garlandWidth = Math.min(Math.max(220, windowWidth - 96), 290)
		const bottomOffset = Math.max(tabBarHeight - 8, insets.bottom + 54)

		return (
			<View
				pointerEvents='none'
				style={[styles.nativeGarlandWrap, { bottom: bottomOffset }]}
			>
				<View style={{ width: garlandWidth, alignItems: 'center' }}>
					<TabBarChristmasCap
						width={garlandWidth}
						isDark={isDark}
						variant='glass'
					/>
					<View style={styles.fairyRow}>
						{FAIRY_LIGHTS.map((light, idx) => (
							<TwinkleBulb
								key={light.id}
								color={light.color}
								index={idx}
								active={!reduceMotion}
							/>
						))}
					</View>
				</View>
			</View>
		)
	},
)

interface SearchBarChristmasDecorProps {
	isDark: boolean
	compact?: boolean
}

/**
 * 搜索框顶缘圣诞积雪与冬青红果角标
 */
export const SearchBarChristmasDecor = memo(function SearchBarChristmasDecor({
	isDark,
	compact = false,
}: SearchBarChristmasDecorProps) {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	if (!enabled) return null

	const stroke = isDark ? 'rgba(255,255,255,0.4)' : '#8EBBE4'
	const endColor = isDark ? '#E7F3FF' : '#D5EAFF'

	return (
		<View
			pointerEvents='none'
			style={[
				styles.searchDecorWrap,
				compact ? styles.searchDecorCompact : styles.searchDecorFull,
			]}
		>
			<View style={styles.searchSnowLeft}>
				<Svg
					width={compact ? 42 : 68}
					height={compact ? 11 : 14}
					viewBox='0 0 68 14'
				>
					<Defs>
						<LinearGradient
							id='searchSnowGrad'
							x1='0'
							y1='0'
							x2='0'
							y2='1'
						>
							<Stop
								offset='0'
								stopColor='#FFFFFF'
								stopOpacity='0.96'
							/>
							<Stop
								offset='1'
								stopColor={endColor}
								stopOpacity='0.9'
							/>
						</LinearGradient>
					</Defs>
					<Path
						d='M2 10 C8 3, 20 2, 32 6 C42 2, 54 4, 65 9 C54 12, 40 9, 28 11 C18 12, 8 11, 2 10 Z'
						fill='url(#searchSnowGrad)'
						stroke={stroke}
						strokeWidth={0.75}
					/>
				</Svg>
			</View>
			<View
				style={[
					styles.searchHollyRight,
					compact ? { right: 8, top: -5 } : { right: 24, top: -6 },
				]}
			>
				<Svg
					width={compact ? 18 : 22}
					height={compact ? 13 : 16}
					viewBox='0 0 24 16'
				>
					<Path
						d='M12 10 C9 6, 4 5, 2 7 C4 9, 5 11, 3 13 C6 13, 9 12, 12 10 Z'
						fill='#2E8B57'
					/>
					<Path
						d='M12 10 C15 6, 20 5, 22 7 C20 9, 19 11, 21 13 C18 13, 15 12, 12 10 Z'
						fill='#227042'
					/>
					<Circle
						cx='10.2'
						cy='10.8'
						r='2.1'
						fill='#E03E3E'
					/>
					<Circle
						cx='13.8'
						cy='10.8'
						r='2.1'
						fill='#CC2A2A'
					/>
					<Circle
						cx='12'
						cy='8.3'
						r='2.1'
						fill='#EE4D4D'
					/>
					<Circle
						cx='11.2'
						cy='7.6'
						r='0.55'
						fill='#FFFFFF'
						opacity={0.85}
					/>
				</Svg>
			</View>
		</View>
	)
})

interface ChristmasTitleOrnamentProps {
	kind: 'tree' | 'holly' | 'snowflake'
	size?: number
}

/**
 * 首页顶部标题旁的小型圣诞元素图标（圣诞树 / 冬青 / 晶雪）
 */
export const ChristmasTitleOrnament = memo(function ChristmasTitleOrnament({
	kind,
	size = 21,
}: ChristmasTitleOrnamentProps) {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	const colorScheme = useColorScheme()
	const isDark = colorScheme === 'dark'
	if (!enabled) return null

	if (kind === 'tree') {
		return (
			<Svg
				width={size}
				height={size}
				viewBox='0 0 24 24'
			>
				<Path
					d='M12 2L13.1 4.4L15.6 4.7L13.7 6.4L14.2 8.8L12 7.5L9.8 8.8L10.3 6.4L8.4 4.7L10.9 4.4Z'
					fill='#FFD54F'
				/>
				<Path
					d='M12 5.5L7.5 11.2H16.5L12 5.5Z'
					fill='#2E8B57'
				/>
				<Path
					d='M12 9L6 15.2H18L12 9Z'
					fill='#277A4C'
				/>
				<Path
					d='M12 12.8L4.6 19.2H19.4L12 12.8Z'
					fill='#1F6840'
				/>
				<Path
					d='M10.4 19.2H13.6V22H10.4V19.2Z'
					fill='#7C5335'
				/>
				<Circle
					cx='10.5'
					cy='12.8'
					r='1.05'
					fill='#EF5350'
				/>
				<Circle
					cx='13.8'
					cy='15.6'
					r='1.05'
					fill='#FFD54F'
				/>
				<Circle
					cx='9.2'
					cy='17.6'
					r='1'
					fill='#FFFFFF'
				/>
				<Circle
					cx='15.4'
					cy='17.9'
					r='0.95'
					fill='#EF5350'
				/>
			</Svg>
		)
	}

	if (kind === 'holly') {
		return (
			<Svg
				width={size + 2}
				height={size}
				viewBox='0 0 24 20'
			>
				<Path
					d='M12 12 C8.5 7, 3.5 6, 1.5 8.5 C3.5 10.5, 4.5 13, 2.5 15.5 C6 15.5, 9.5 14, 12 12 Z'
					fill='#2E8B57'
				/>
				<Path
					d='M12 12 C15.5 7, 20.5 6, 22.5 8.5 C20.5 10.5, 19.5 13, 21.5 15.5 C18 15.5, 14.5 14, 12 12 Z'
					fill='#227042'
				/>
				<Circle
					cx='10'
					cy='12.5'
					r='2.3'
					fill='#E03E3E'
				/>
				<Circle
					cx='14'
					cy='12.5'
					r='2.3'
					fill='#C92B2B'
				/>
				<Circle
					cx='12'
					cy='9.8'
					r='2.3'
					fill='#EE4F4F'
				/>
				<Circle
					cx='11.2'
					cy='9'
					r='0.6'
					fill='#FFFFFF'
					opacity={0.85}
				/>
			</Svg>
		)
	}

	const flakeColor = isDark ? '#DCEEFF' : '#64A9E0'
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 24 24'
			fill='none'
		>
			<Path
				d='M12 2V22 M2 12H22 M4.93 4.93L19.07 19.07 M19.07 4.93L4.93 19.07 M12 5.4L9.9 3.3 M12 5.4L14.1 3.3 M12 18.6L9.9 20.7 M12 18.6L14.1 20.7 M5.4 12L3.3 9.9 M5.4 12L3.3 14.1 M18.6 12L20.7 9.9 M18.6 12L20.7 14.1'
				stroke={flakeColor}
				strokeWidth={1.8}
				strokeLinecap='round'
				strokeLinejoin='round'
			/>
			<Circle
				cx='12'
				cy='12'
				r='1.7'
				fill='#FFFFFF'
				stroke={flakeColor}
				strokeWidth={0.8}
			/>
		</Svg>
	)
})

/**
 * 「我的」页 Bilibili 头像左上角的迷你圣诞帽挂件
 */
export const SantaHatBadge = memo(function SantaHatBadge() {
	const enabled = useAppStore((s) => s.settings.enableChristmasTheme ?? true)
	if (!enabled) return null

	return (
		<View
			pointerEvents='none'
			style={styles.santaHatWrap}
		>
			<Svg
				width={28}
				height={24}
				viewBox='0 0 32 28'
			>
				<Path
					d='M6 20 C8 9, 17 4, 27 8 C23 9, 21 12, 23 19 Z'
					fill='#D9383A'
				/>
				<Path
					d='M10 17 C12 10, 17 7, 23 9'
					stroke='#F26D6D'
					strokeWidth={1.5}
					strokeLinecap='round'
					fill='none'
					opacity={0.7}
				/>
				<Circle
					cx='27.5'
					cy='10.5'
					r='3.6'
					fill='#FFFFFF'
				/>
				<Path
					d='M3.5 21 C3.5 18.6, 5.5 17.5, 8 17.8 L22 17.8 C24.5 17.5, 26.2 19, 25.8 21.4 C25.4 23.2, 23.8 24, 21.6 24 L7.6 24 C5.2 24, 3.5 22.8, 3.5 21 Z'
					fill='#FFFFFF'
				/>
			</Svg>
		</View>
	)
})

const styles = StyleSheet.create({
	tabCapWrap: {
		position: 'absolute',
		top: -7,
		alignSelf: 'center',
		height: 14,
		zIndex: 12,
	},
	tabHolly: {
		position: 'absolute',
		right: 10,
		top: -4,
	},
	nativeGarlandWrap: {
		position: 'absolute',
		left: 0,
		right: 0,
		alignItems: 'center',
		zIndex: 997,
	},
	fairyRow: {
		position: 'absolute',
		top: 0,
		left: 24,
		right: 24,
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	fairyBulb: {
		width: 4,
		height: 4,
		borderRadius: 2,
		shadowOffset: { width: 0, height: 0 },
		shadowOpacity: 0.9,
		shadowRadius: 3,
	},
	searchDecorWrap: {
		position: 'absolute',
		left: 0,
		right: 0,
		top: 0,
		zIndex: 10,
	},
	searchDecorFull: {
		height: 14,
	},
	searchDecorCompact: {
		height: 11,
	},
	searchSnowLeft: {
		position: 'absolute',
		left: 26,
		top: -6,
	},
	searchHollyRight: {
		position: 'absolute',
	},
	santaHatWrap: {
		position: 'absolute',
		top: -11,
		left: -9,
		transform: [{ rotate: '-18deg' }],
		zIndex: 5,
	},
})
