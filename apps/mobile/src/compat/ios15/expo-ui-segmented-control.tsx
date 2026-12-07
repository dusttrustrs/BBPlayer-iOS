import { NativeLiquidGlassView } from '@bbplayer/orpheus'
import Color from 'color'
import {
	Pressable,
	StyleSheet,
	View,
	type StyleProp,
	type ViewStyle,
} from 'react-native'
import { Text, useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'

export type NativeSegmentedControlIOSChangeEvent = {
	nativeEvent: {
		value: string
		selectedSegmentIndex: number
		target: number
	}
}

export type SegmentedControlProps = {
	values?: string[]
	selectedIndex?: number
	onChange?: (event: NativeSegmentedControlIOSChangeEvent) => void
	onValueChange?: (value: string) => void
	enabled?: boolean
	tintColor?: string
	backgroundColor?: string
	style?: StyleProp<ViewStyle>
	testID?: string
}

const EMPTY_VALUES: string[] = []

export function SegmentedControl({
	values = EMPTY_VALUES,
	selectedIndex = 0,
	onChange,
	onValueChange,
	enabled = true,
	tintColor,
	backgroundColor,
	style,
	testID,
}: SegmentedControlProps) {
	const theme = useTheme()
	const { colors } = theme
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)

	const trackTint = backgroundColor
		? backgroundColor
		: theme.dark
			? Color(colors.surfaceVariant).alpha(0.32).rgb().string()
			: Color(colors.surfaceVariant).alpha(0.45).rgb().string()

	const selectedPillBg = tintColor
		? tintColor
		: theme.dark
			? 'rgba(255, 255, 255, 0.18)'
			: 'rgba(255, 255, 255, 0.86)'

	const selectedPillBorder = theme.dark
		? 'rgba(255, 255, 255, 0.22)'
		: 'rgba(255, 255, 255, 0.95)'

	const segmentsContent = values.map((label, index) => {
		const isSelected = index === selectedIndex
		return (
			<Pressable
				key={label}
				accessibilityRole='tab'
				accessibilityState={{ selected: isSelected, disabled: !enabled }}
				disabled={!enabled}
				onPress={() => {
					if (!enabled) return
					onChange?.({
						nativeEvent: {
							value: label,
							selectedSegmentIndex: index,
							target: 0,
						},
					})
					onValueChange?.(label)
				}}
				style={[
					styles.segment,
					isSelected && [
						styles.selectedSegment,
						{
							backgroundColor: pureWhiteBackground
								? (tintColor ?? colors.elevation.level2)
								: selectedPillBg,
							borderColor: pureWhiteBackground
								? colors.outlineVariant
								: selectedPillBorder,
							borderWidth: StyleSheet.hairlineWidth,
						},
					],
				]}
			>
				<Text
					variant='labelLarge'
					numberOfLines={1}
					style={{
						color: isSelected ? colors.primary : colors.onSurfaceVariant,
						fontWeight: isSelected ? '600' : '400',
					}}
				>
					{label}
				</Text>
			</Pressable>
		)
	})

	if (pureWhiteBackground) {
		return (
			<View
				style={[
					styles.container,
					{
						backgroundColor: backgroundColor ?? colors.surfaceVariant,
						opacity: enabled ? 1 : 0.5,
					},
					style,
				]}
				testID={testID}
			>
				{segmentsContent}
			</View>
		)
	}

	return (
		<NativeLiquidGlassView
			cornerRadius={12}
			isDark={theme.dark}
			glassStyle='regular'
			blurRadius={6}
			tintColor={trackTint}
			refractionEnabled
			shadowEnabled={false}
			style={[styles.container, { opacity: enabled ? 1 : 0.5 }, style]}
			testID={testID}
		>
			{segmentsContent}
		</NativeLiquidGlassView>
	)
}

export default SegmentedControl

const styles = StyleSheet.create({
	container: {
		flexDirection: 'row',
		borderRadius: 12,
		padding: 3,
		minHeight: 36,
		alignItems: 'center',
	},
	segment: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 6,
		paddingHorizontal: 10,
		borderRadius: 9,
	},
	selectedSegment: {
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.14,
		shadowRadius: 3,
		elevation: 2,
	},
})
