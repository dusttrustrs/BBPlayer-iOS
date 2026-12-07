import { requireNativeView } from 'expo'
import { createElement, type ComponentType, type ReactNode } from 'react'
import { Platform, View, type ColorValue, type ViewProps } from 'react-native'

export type LiquidGlassStyle = 'regular' | 'clear' | 'lens' | 'menu'

export interface NativeLiquidGlassViewProps extends ViewProps {
	cornerRadius?: number
	isDark?: boolean
	glassStyle?: LiquidGlassStyle
	tintColor?: ColorValue
	blurRadius?: number
	isInteractive?: boolean
	refractionEnabled?: boolean
	shadowEnabled?: boolean
	borderOpacity?: number
	children?: ReactNode
}

const NativeGlassViewComponent: ComponentType<NativeLiquidGlassViewProps> | null =
	(() => {
		if (Platform.OS !== 'ios') return null
		try {
			return requireNativeView<NativeLiquidGlassViewProps>(
				'BBPlayerLiquidGlass',
				'OrpheusLiquidGlassView',
			)
		} catch {
			try {
				return requireNativeView<NativeLiquidGlassViewProps>(
					'BBPlayerLiquidGlass',
				)
			} catch {
				return null
			}
		}
	})()

export const isNativeLiquidGlassSupported =
	Platform.OS === 'ios' && NativeGlassViewComponent !== null

export function NativeLiquidGlassView({
	children,
	cornerRadius: _cornerRadius,
	isDark: _isDark,
	glassStyle: _glassStyle,
	tintColor: _tintColor,
	blurRadius: _blurRadius,
	isInteractive: _isInteractive,
	refractionEnabled: _refractionEnabled,
	shadowEnabled: _shadowEnabled,
	borderOpacity: _borderOpacity,
	...rest
}: NativeLiquidGlassViewProps) {
	if (!NativeGlassViewComponent) {
		return <View {...rest}>{children}</View>
	}

	return createElement(
		NativeGlassViewComponent,
		{
			...rest,
			cornerRadius: _cornerRadius,
			isDark: _isDark,
			glassStyle: _glassStyle,
			tintColor: _tintColor,
			blurRadius: _blurRadius,
			isInteractive: _isInteractive,
			refractionEnabled: _refractionEnabled,
			shadowEnabled: _shadowEnabled,
			borderOpacity: _borderOpacity,
		},
		children,
	)
}
