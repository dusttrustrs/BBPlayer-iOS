import {
	isNativeLiquidGlassSupported,
	NativeLiquidGlassView,
	type LiquidGlassStyle,
} from '@bbplayer/orpheus'
import type { ReactNode } from 'react'
import { StyleSheet, View, type ViewProps } from 'react-native'
import { useTheme } from 'react-native-paper'

export interface GlassViewProps extends ViewProps {
	glassEffectStyle?: unknown
	isInteractive?: boolean
	tintColor?: string
	colorScheme?: 'auto' | 'light' | 'dark'
	children?: ReactNode
}

export interface GlassContainerProps extends ViewProps {
	spacing?: number
	children?: ReactNode
}

function resolveGlassStyle(rawStyle: unknown): LiquidGlassStyle {
	if (rawStyle === 'clear') return 'clear'
	if (
		typeof rawStyle === 'object' &&
		rawStyle !== null &&
		'style' in rawStyle
	) {
		const inner = (rawStyle as { style?: unknown }).style
		if (inner === 'clear') return 'clear'
	}
	return 'regular'
}

export function GlassView({
	children,
	style,
	glassEffectStyle,
	isInteractive,
	tintColor,
	colorScheme,
	...rest
}: GlassViewProps) {
	const theme = useTheme()
	const flattened = StyleSheet.flatten(style)
	const cornerRadius =
		typeof flattened?.borderRadius === 'number' ? flattened.borderRadius : 16
	const isDark =
		colorScheme === 'dark' ? true : colorScheme === 'light' ? false : theme.dark

	return (
		<NativeLiquidGlassView
			cornerRadius={cornerRadius}
			isDark={isDark}
			glassStyle={resolveGlassStyle(glassEffectStyle)}
			tintColor={tintColor}
			isInteractive={Boolean(isInteractive)}
			refractionEnabled
			shadowEnabled={false}
			style={style}
			{...rest}
		>
			{children}
		</NativeLiquidGlassView>
	)
}

export function GlassContainer({
	children,
	style,
	spacing: _spacing,
	...rest
}: GlassContainerProps) {
	return (
		<View
			style={style}
			{...rest}
		>
			{children}
		</View>
	)
}

export function isLiquidGlassAvailable(): boolean {
	return isNativeLiquidGlassSupported
}

export function isGlassEffectAPIAvailable(): boolean {
	return isNativeLiquidGlassSupported
}

export default {
	GlassView,
	GlassContainer,
	isLiquidGlassAvailable,
	isGlassEffectAPIAvailable,
}
