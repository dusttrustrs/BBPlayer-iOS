import ColorJS from 'color'
import { Color } from 'expo-router'
import type { ColorSchemeName } from 'react-native'
import { MD3DarkTheme, MD3LightTheme } from 'react-native-paper'
import type { MD3Colors } from 'react-native-paper/lib/typescript/types'

/**
 * 使用固定纯白背景，同时融入用户主题色，保证纯白对比度与主题色彩协调一致。
 */
export function buildPureWhitePaperColors(
	customPrimaryColor?: string,
): MD3Colors {
	const base = buildMaterial3PaperColors('light', customPrimaryColor, false)
	return {
		...base,
		background: '#FFFFFF',
		surface: '#FFFFFF',
		surfaceVariant: '#FFFFFF',
		elevation: {
			level0: 'transparent',
			level1: '#FFFFFF',
			level2: '#FFFFFF',
			level3: '#FFFFFF',
			level4: '#FFFFFF',
			level5: '#FFFFFF',
		},
	}
}

/**
 * Build a React Native Paper MD3Colors object with custom primary color and adaptive background support.
 * When customPrimaryColor is undefined, adaptiveBackground seeds from the default lavender primary
 * instead of a hardcoded teal fallback.
 */
export function buildMaterial3PaperColors(
	colorScheme: ColorSchemeName,
	customPrimaryColor?: string,
	adaptiveBackground?: boolean,
): MD3Colors {
	const isDark = colorScheme === 'dark'
	const d = Color.android.dynamic
	const fallback = isDark ? MD3DarkTheme.colors : MD3LightTheme.colors

	let primary = (d.primary as string) ?? fallback.primary
	let primaryContainer =
		(d.primaryContainer as string) ?? fallback.primaryContainer
	let onPrimary = (d.onPrimary as string) ?? fallback.onPrimary
	let onPrimaryContainer =
		(d.onPrimaryContainer as string) ?? fallback.onPrimaryContainer
	let secondary = (d.secondary as string) ?? fallback.secondary
	let secondaryContainer =
		(d.secondaryContainer as string) ?? fallback.secondaryContainer
	let onSecondaryContainer =
		(d.onSecondaryContainer as string) ?? fallback.onSecondaryContainer
	let inversePrimary = (d.primaryInverse as string) ?? fallback.inversePrimary

	if (customPrimaryColor) {
		try {
			const c = ColorJS(customPrimaryColor)
			if (isDark) {
				const lum = c.luminosity()
				const tuned = lum < 0.15 ? c.lighten(0.35) : c
				primary = tuned.hex()
				onPrimary = tuned.isDark() ? '#ffffff' : '#000000'
				primaryContainer = c.mix(ColorJS('#000000'), 0.6).hex()
				onPrimaryContainer = c.lighten(0.5).hex()
				secondary = c.mix(ColorJS(fallback.secondary), 0.35).hex()
				secondaryContainer = c.mix(ColorJS('#1d1b20'), 0.75).hex()
				onSecondaryContainer = c.lighten(0.4).hex()
				inversePrimary = c.darken(0.2).hex()
			} else {
				primary = c.hex()
				onPrimary = c.isDark() ? '#ffffff' : '#000000'
				primaryContainer = c.mix(ColorJS('#ffffff'), 0.85).hex()
				onPrimaryContainer = c.darken(0.5).hex()
				secondary = c.mix(ColorJS(fallback.secondary), 0.35).hex()
				secondaryContainer = c.mix(ColorJS('#ffffff'), 0.88).hex()
				onSecondaryContainer = c.darken(0.4).hex()
				inversePrimary = c.lighten(0.3).hex()
			}
		} catch {
			// invalid hex — fall back to defaults
		}
	}

	let background = (d.background as string) ?? fallback.background
	let surface = (d.surface as string) ?? fallback.surface
	let surfaceVariant = (d.surfaceVariant as string) ?? fallback.surfaceVariant
	let elevation = fallback.elevation

	if (adaptiveBackground) {
		try {
			// 默认主题色时以默认淡紫色 primary 作为种子，避免回退成硬编码墨绿色
			const seed = ColorJS(customPrimaryColor || primary)
			if (isDark) {
				const darkBase = ColorJS('#0e1011')
				background = seed.mix(darkBase, 0.88).hex()
				surface = seed.mix(ColorJS('#121416'), 0.86).hex()
				surfaceVariant = seed.mix(ColorJS('#222527'), 0.78).hex()
				elevation = {
					level0: 'transparent',
					level1: seed.mix(ColorJS('#16181b'), 0.85).hex(),
					level2: seed.mix(ColorJS('#1a1d20'), 0.83).hex(),
					level3: seed.mix(ColorJS('#1e2125'), 0.81).hex(),
					level4: seed.mix(ColorJS('#212529'), 0.79).hex(),
					level5: seed.mix(ColorJS('#262a2f'), 0.76).hex(),
				}
			} else {
				background = seed.mix(ColorJS('#ffffff'), 0.95).hex()
				surface = seed.mix(ColorJS('#ffffff'), 0.93).hex()
				surfaceVariant = seed.mix(ColorJS('#ffffff'), 0.86).hex()
				elevation = {
					level0: 'transparent',
					level1: seed.mix(ColorJS('#ffffff'), 0.91).hex(),
					level2: seed.mix(ColorJS('#ffffff'), 0.89).hex(),
					level3: seed.mix(ColorJS('#ffffff'), 0.87).hex(),
					level4: seed.mix(ColorJS('#ffffff'), 0.85).hex(),
					level5: seed.mix(ColorJS('#ffffff'), 0.83).hex(),
				}
			}
		} catch {
			// ignore invalid seed
		}
	}

	return {
		primary,
		primaryContainer,
		secondary,
		secondaryContainer,
		tertiary: (d.tertiary as string) ?? fallback.tertiary,
		tertiaryContainer:
			(d.tertiaryContainer as string) ?? fallback.tertiaryContainer,
		surface,
		surfaceVariant,
		background,
		error: (d.error as string) ?? fallback.error,
		errorContainer: (d.errorContainer as string) ?? fallback.errorContainer,
		onPrimary,
		onPrimaryContainer,
		onSecondary: (d.onSecondary as string) ?? fallback.onSecondary,
		onSecondaryContainer,
		onTertiary: (d.onTertiary as string) ?? fallback.onTertiary,
		onTertiaryContainer:
			(d.onTertiaryContainer as string) ?? fallback.onTertiaryContainer,
		onSurface: (d.onSurface as string) ?? fallback.onSurface,
		onSurfaceVariant:
			(d.onSurfaceVariant as string) ?? fallback.onSurfaceVariant,
		onError: (d.onError as string) ?? fallback.onError,
		onErrorContainer:
			(d.onErrorContainer as string) ?? fallback.onErrorContainer,
		onBackground: (d.onBackground as string) ?? fallback.onBackground,
		outline: (d.outline as string) ?? fallback.outline,
		outlineVariant: (d.outlineVariant as string) ?? fallback.outlineVariant,
		inverseSurface: (d.surfaceInverse as string) ?? fallback.inverseSurface,
		inverseOnSurface:
			(d.onSurfaceInverse as string) ?? fallback.inverseOnSurface,
		inversePrimary,
		shadow: fallback.shadow,
		scrim: fallback.scrim,
		surfaceDisabled: fallback.surfaceDisabled,
		onSurfaceDisabled: fallback.onSurfaceDisabled,
		backdrop: fallback.backdrop,
		elevation,
	}
}
