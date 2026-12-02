import Icon from '@react-native-vector-icons/material-design-icons'
import Color from 'color'
import { useMemo, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useColorScheme,
	View,
} from 'react-native'
import { Text, useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'
import { buildMaterial3PaperColors } from '@/lib/theme/material3Colors'

import ThemeColorPickerModal from './ThemeColorPickerModal'

export interface ThemePreset {
	key: string
	label: string
	color?: string
}

export const THEME_COLOR_PRESETS: ThemePreset[] = [
	{ key: 'default', label: '默认', color: undefined },
	{ key: 'red', label: '红', color: '#E53935' },
	{ key: 'orange', label: '橙', color: '#FB8C00' },
	{ key: 'yellow', label: '黄', color: '#FBC02D' },
	{ key: 'green', label: '绿', color: '#43A047' },
	{ key: 'blue', label: '蓝', color: '#1E88E5' },
	{ key: 'indigo', label: '靛', color: '#3949AB' },
	{ key: 'violet', label: '紫', color: '#8E24AA' },
]

export default function ThemeColorSection() {
	const colors = useTheme().colors
	const colorScheme = useColorScheme()
	const themeColor = useAppStore((state) => state.settings.themeColor)
	const setSettings = useAppStore((state) => state.setSettings)
	const [pickerVisible, setPickerVisible] = useState(false)

	// 始终基于无自定义色的默认 MD3 主题计算默认淡紫色，避免选中其他颜色后「默认」圆圈被同步染色
	const defaultPrimaryColor = useMemo(
		() => buildMaterial3PaperColors(colorScheme, undefined, false).primary,
		[colorScheme],
	)

	const isPresetMatch = (presetColor?: string) => {
		if (!themeColor && !presetColor) return true
		if (!themeColor || !presetColor) return false
		return themeColor.toLowerCase() === presetColor.toLowerCase()
	}

	const isCustomActive =
		Boolean(themeColor) &&
		!THEME_COLOR_PRESETS.some(
			(p) => p.color && p.color.toLowerCase() === themeColor?.toLowerCase(),
		)

	const handleSelectPreset = (color?: string) => {
		setSettings({ themeColor: color })
	}

	const handleCustomColorSelected = (colorHex: string) => {
		setSettings({ themeColor: colorHex })
	}

	return (
		<View style={styles.container}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.scrollContainer}
			>
				{THEME_COLOR_PRESETS.map((preset) => {
					const active = isPresetMatch(preset.color) && !isCustomActive
					const displayColor = preset.color ?? defaultPrimaryColor
					const isDark = (() => {
						try {
							return Color(displayColor).isDark()
						} catch {
							return true
						}
					})()

					return (
						<Pressable
							key={preset.key}
							style={styles.item}
							onPress={() => handleSelectPreset(preset.color)}
							accessibilityRole='button'
							accessibilityLabel={`选择${preset.label}主题色`}
						>
							<View
								style={[
									styles.colorCircle,
									{
										backgroundColor: displayColor,
										borderColor: active ? colors.onSurface : 'transparent',
									},
									active && styles.activeCircle,
								]}
							>
								{active && (
									<Icon
										name='check'
										size={22}
										color={isDark ? '#FFFFFF' : '#000000'}
									/>
								)}
							</View>
							<Text
								variant='bodySmall'
								style={[
									styles.label,
									active
										? [styles.activeLabel, { color: colors.primary }]
										: { color: colors.onSurfaceVariant },
								]}
							>
								{preset.label}
							</Text>
						</Pressable>
					)
				})}

				<Pressable
					style={styles.item}
					onPress={() => setPickerVisible(true)}
					accessibilityRole='button'
					accessibilityLabel='自定义主题色'
				>
					<View
						style={[
							styles.colorCircle,
							{
								backgroundColor: isCustomActive
									? themeColor
									: colors.surfaceVariant,
								borderColor: isCustomActive ? colors.onSurface : 'transparent',
							},
							isCustomActive && styles.activeCircle,
						]}
					>
						{isCustomActive ? (
							<Icon
								name='check'
								size={22}
								color={
									themeColor && Color(themeColor).isDark()
										? '#FFFFFF'
										: '#000000'
								}
							/>
						) : (
							<Icon
								name='palette-outline'
								size={22}
								color={colors.onSurfaceVariant}
							/>
						)}
					</View>
					<Text
						variant='bodySmall'
						style={[
							styles.label,
							isCustomActive
								? [styles.activeLabel, { color: colors.primary }]
								: { color: colors.onSurfaceVariant },
						]}
					>
						自定义
					</Text>
				</Pressable>
			</ScrollView>

			<ThemeColorPickerModal
				visible={pickerVisible}
				currentColor={isCustomActive ? themeColor : undefined}
				onDismiss={() => setPickerVisible(false)}
				onSelect={handleCustomColorSelected}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		marginTop: 8,
		marginBottom: 8,
	},
	scrollContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingVertical: 8,
		paddingRight: 16,
		gap: 16,
	},
	item: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	colorCircle: {
		width: 44,
		height: 44,
		borderRadius: 22,
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 2,
	},
	activeCircle: {
		borderWidth: 2.5,
		transform: [{ scale: 1.08 }],
		elevation: 3,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.25,
		shadowRadius: 3.84,
	},
	label: {
		marginTop: 6,
		textAlign: 'center',
		fontWeight: '500',
	},
	activeLabel: {
		fontWeight: 'bold',
	},
})
