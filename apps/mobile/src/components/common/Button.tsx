import color from 'color'
import { type ComponentRef, forwardRef } from 'react'
import type { StyleProp, TextStyle, ViewStyle } from 'react-native'
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, Text, useTheme } from 'react-native-paper'
import type { MD3Theme } from 'react-native-paper'
import type { IconSource } from 'react-native-paper/lib/typescript/components/Icon'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { SPRING_SNAPPY } from '@/constants/motion'

export type ButtonMode =
	| 'text'
	| 'outlined'
	| 'contained'
	| 'elevated'
	| 'contained-tonal'

export interface ButtonProps {
	/**
	 * Mode of the button. You can change the mode to adjust the styling to give it desired emphasis.
	 * - `text` - flat button without background or outline (low emphasis)
	 * - `outlined` - button with an outline (medium emphasis)
	 * - `contained` - button with a background color and elevation shadow (high emphasis)
	 * - `elevated` - button with a background color and elevation shadow, less prominent than contained (high emphasis)
	 * - `contained-tonal` - button with a secondary background color and no elevation shadow (high emphasis)
	 */
	mode?: ButtonMode
	/**
	 * Whether the button is disabled. A disabled button is greyed out and `onPress` is not called on touch.
	 */
	disabled?: boolean
	/**
	 * Whether to show a loading indicator.
	 */
	loading?: boolean
	/**
	 * Icon to display for the `Button`.
	 */
	icon?: IconSource
	/**
	 * Label text of the button.
	 */
	children: React.ReactNode
	/**
	 * Custom text color for flat button, or the icon size.
	 */
	textColor?: string
	/**
	 * Custom button color.
	 */
	buttonColor?: string
	/**
	 * Color of the ripple effect.
	 */
	rippleColor?: string
	/**
	 * Whether the button should be compact.
	 */
	compact?: boolean
	/**
	 * Style of button's inner content.
	 * Use this prop to apply custom height and width and to set the icon on the right with `flexDirection: 'row-reverse'`.
	 */
	contentStyle?: StyleProp<ViewStyle>
	style?: StyleProp<ViewStyle>
	/**
	 * Style for the button text.
	 */
	labelStyle?: StyleProp<TextStyle>
	/**
	 * Function to execute on press.
	 */
	onPress?: () => void
	/**
	 * TestID used for testing purposes
	 */
	testID?: string
}

const getButtonColors = ({
	theme,
	mode,
	customButtonColor,
	customTextColor,
	disabled,
}: {
	theme: MD3Theme
	mode: ButtonMode
	customButtonColor?: string
	customTextColor?: string
	disabled?: boolean
}) => {
	const isMode = (m: ButtonMode) => mode === m

	if (disabled) {
		if (isMode('outlined')) {
			return {
				backgroundColor: 'transparent',
				borderColor: theme.colors.surfaceDisabled,
				textColor: theme.colors.onSurfaceDisabled,
				borderWidth: 1,
			}
		}
		if (isMode('text')) {
			return {
				backgroundColor: 'transparent',
				borderColor: 'transparent',
				textColor: theme.colors.onSurfaceDisabled,
				borderWidth: 0,
			}
		}
		return {
			backgroundColor: theme.colors.surfaceDisabled,
			borderColor: 'transparent',
			textColor: theme.colors.onSurfaceDisabled,
			borderWidth: 0,
		}
	}

	let backgroundColor = customButtonColor
	let textColor = customTextColor
	let borderColor = 'transparent'
	let borderWidth = 0

	if (isMode('contained')) {
		backgroundColor = customButtonColor ?? theme.colors.primary
		textColor = customTextColor ?? theme.colors.onPrimary
	} else if (isMode('contained-tonal')) {
		backgroundColor = customButtonColor ?? theme.colors.secondaryContainer
		textColor = customTextColor ?? theme.colors.onSecondaryContainer
	} else if (isMode('elevated')) {
		backgroundColor = customButtonColor ?? theme.colors.surface
		textColor = customTextColor ?? theme.colors.primary
	} else if (isMode('outlined')) {
		backgroundColor = customButtonColor ?? 'transparent'
		textColor = customTextColor ?? theme.colors.primary
		borderColor = theme.colors.outline
		borderWidth = 1
	} else if (isMode('text')) {
		backgroundColor = customButtonColor ?? 'transparent'
		textColor = customTextColor ?? theme.colors.primary
	}

	return {
		backgroundColor,
		borderColor,
		textColor,
		borderWidth,
	}
}

const Button = forwardRef<ComponentRef<typeof Pressable>, ButtonProps>(
	(
		{
			mode = 'text',
			disabled,
			loading,
			icon,
			children,
			textColor: customTextColor,
			buttonColor: customButtonColor,
			rippleColor: customRippleColor,
			compact,
			contentStyle,
			style,
			labelStyle,
			onPress,
			testID = 'button',
			...rest
		},
		ref,
	) => {
		const theme = useTheme()
		const pressScale = useSharedValue(1)
		const pressOpacity = useSharedValue(1)

		const { backgroundColor, borderColor, textColor, borderWidth } =
			getButtonColors({
				theme,
				mode,
				customButtonColor,
				customTextColor,
				disabled,
			})

		const rippleColor =
			customRippleColor ?? color(textColor).alpha(0.12).rgb().string()

		const font = theme.fonts.labelLarge

		const isMode = (m: ButtonMode) => mode === m
		const hasElevation =
			(isMode('elevated') || isMode('contained')) && !disabled
		const borderRadius = theme.roundness * 5

		const animatedStyle = useAnimatedStyle(() => ({
			transform: [{ scale: pressScale.value }],
			opacity: pressOpacity.value,
		}))

		const isReverse =
			StyleSheet.flatten(contentStyle)?.flexDirection === 'row-reverse'
		const hasIcon = Boolean(icon || loading)

		const iconStyle = isReverse
			? [
					styles.iconReverse,
					styles[`md3IconReverse${compact ? 'Compact' : ''}`],
					isMode('text') &&
						styles[`md3IconReverseTextMode${compact ? 'Compact' : ''}`],
				]
			: [
					styles.icon,
					styles[`md3Icon${compact ? 'Compact' : ''}`],
					isMode('text') &&
						styles[`md3IconTextMode${compact ? 'Compact' : ''}`],
				]

		return (
			<Animated.View
				style={[
					styles.container,
					{
						borderRadius,
						backgroundColor,
						borderColor,
						borderWidth,
					},
					hasElevation &&
						(isMode('elevated') ? styles.elevation1 : styles.elevation2),
					style,
					animatedStyle,
				]}
			>
				<Pressable
					ref={ref}
					onPress={onPress}
					disabled={disabled}
					onPressIn={() => {
						pressScale.set(withSpring(0.96, SPRING_SNAPPY))
						pressOpacity.set(withSpring(0.84, SPRING_SNAPPY))
					}}
					onPressOut={() => {
						pressScale.set(withSpring(1, SPRING_SNAPPY))
						pressOpacity.set(withSpring(1, SPRING_SNAPPY))
					}}
					android_ripple={{ color: rippleColor }}
					style={[styles.button, compact && styles.compact, { borderRadius }]}
					testID={testID}
					{...rest}
				>
					<View style={[styles.content, contentStyle]}>
						{loading ? (
							<ActivityIndicator
								size={18}
								color={textColor}
								style={iconStyle}
							/>
						) : icon ? (
							<View style={iconStyle}>
								<Icon
									source={icon}
									size={18}
									color={textColor}
								/>
							</View>
						) : null}
						<Text
							role='button'
							variant='labelLarge'
							numberOfLines={1}
							style={[
								styles.label,
								{ color: textColor },
								font,
								isMode('text')
									? hasIcon
										? styles.md3LabelTextAddons
										: styles.md3LabelText
									: hasIcon && !compact
										? isReverse
											? styles.md3LabelWithIconReverse
											: styles.md3LabelWithIcon
										: styles.md3Label,
								compact && styles.compactLabel,
								labelStyle,
							]}
						>
							{children}
						</Text>
					</View>
				</Pressable>
			</Animated.View>
		)
	},
)

Button.displayName = 'Button'

const styles = StyleSheet.create({
	container: {
		minWidth: 64,
		borderStyle: 'solid',
	},
	elevation1: {
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.14,
		shadowRadius: 2,
		elevation: 1,
	},
	elevation2: {
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.18,
		shadowRadius: 3,
		elevation: 2,
	},
	button: {
		minWidth: 64,
		borderStyle: 'solid',
		overflow: 'hidden',
		justifyContent: 'center',
	},
	compact: {
		minWidth: 'auto',
	},
	content: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
	},
	icon: {
		marginLeft: 12,
		marginRight: -4,
	},
	iconReverse: {
		marginRight: 12,
		marginLeft: -4,
	},
	md3Icon: {
		marginLeft: 16,
		marginRight: -16,
	},
	md3IconCompact: {
		marginLeft: 8,
		marginRight: 0,
	},
	md3IconReverse: {
		marginLeft: -16,
		marginRight: 16,
	},
	md3IconReverseCompact: {
		marginLeft: 0,
		marginRight: 8,
	},
	md3IconTextMode: {
		marginLeft: 12,
		marginRight: -8,
	},
	md3IconTextModeCompact: {
		marginLeft: 6,
		marginRight: 0,
	},
	md3IconReverseTextMode: {
		marginLeft: -8,
		marginRight: 12,
	},
	md3IconReverseTextModeCompact: {
		marginLeft: 0,
		marginRight: 6,
	},
	label: {
		textAlign: 'center',
		letterSpacing: 0.1,
		lineHeight: 20,
		marginVertical: 9,
		marginHorizontal: 16,
	},
	compactLabel: {
		marginHorizontal: 8,
	},
	md3Label: {
		marginVertical: 10,
		marginHorizontal: 24,
	},
	md3LabelWithIcon: {
		marginVertical: 10,
		marginLeft: 24,
		marginRight: 16,
	},
	md3LabelWithIconReverse: {
		marginVertical: 10,
		marginLeft: 16,
		marginRight: 24,
	},
	md3LabelText: {
		marginHorizontal: 12,
	},
	md3LabelTextAddons: {
		marginHorizontal: 16,
	},
})

export default Button
