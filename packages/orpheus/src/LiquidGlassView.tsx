import { requireNativeModule, requireNativeView } from 'expo'
import { createElement, type ComponentType, type ReactNode } from 'react'
import { Platform, View, type ColorValue, type ViewProps } from 'react-native'

export type LiquidGlassStyle = 'regular' | 'clear' | 'lens' | 'menu'

export interface LiquidGlassAnchorMeasurement {
	x: number
	y: number
	width: number
	height: number
	boundsX: number
	boundsY: number
	boundsWidth: number
	boundsHeight: number
	windowWidth: number
	windowHeight: number
}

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

const NativeLiquidGlassModule: {
	measureViewInWindow?: (
		viewTag: number,
	) => Promise<LiquidGlassAnchorMeasurement | null>
} | null = (() => {
	if (Platform.OS !== 'ios') return null
	try {
		return requireNativeModule<{
			measureViewInWindow?: (
				viewTag: number,
			) => Promise<LiquidGlassAnchorMeasurement | null>
		}>('BBPlayerLiquidGlass')
	} catch {
		return null
	}
})()

export async function measureViewInWindow(
	viewTag: number,
): Promise<LiquidGlassAnchorMeasurement | null> {
	if (Platform.OS !== 'ios' || !NativeLiquidGlassModule?.measureViewInWindow) {
		return null
	}
	try {
		return await NativeLiquidGlassModule.measureViewInWindow(viewTag)
	} catch {
		return null
	}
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
