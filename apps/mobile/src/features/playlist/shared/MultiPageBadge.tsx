import Color from 'color'
import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { Touchable } from 'react-native-gesture-handler'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated'

import { SPRING_SNAPPY } from '@/constants/motion'

interface MultiPageBadgeProps {
	count?: number
	expanded?: boolean
	showChevron?: boolean
	onPress?: () => void
}

export const MultiPageBadge = memo(function MultiPageBadge({
	count,
	expanded = false,
	showChevron = true,
	onPress,
}: MultiPageBadgeProps) {
	const { colors } = useTheme()
	const rotation = useSharedValue(expanded ? 180 : 0)

	useEffect(() => {
		rotation.set(withSpring(expanded ? 180 : 0, SPRING_SNAPPY))
	}, [expanded, rotation])

	const chevronStyle = useAnimatedStyle(() => ({
		transform: [{ rotate: `${rotation.value}deg` }],
	}))

	const badgeStyle = [
		styles.badge,
		{
			backgroundColor: expanded
				? colors.primaryContainer
				: Color(colors.primary).alpha(0.14).rgb().string(),
			borderColor: Color(colors.primary)
				.alpha(expanded ? 0.5 : 0.28)
				.rgb()
				.string(),
		},
	]

	const content = (
		<>
			<Text
				style={[
					styles.label,
					{
						color: expanded ? colors.onPrimaryContainer : colors.primary,
					},
				]}
			>
				{count && count > 1 ? `分P · ${count}` : '分P'}
			</Text>
			{showChevron && (
				<Animated.View style={chevronStyle}>
					<Icon
						source='chevron-down'
						size={12}
						color={expanded ? colors.onPrimaryContainer : colors.primary}
					/>
				</Animated.View>
			)}
		</>
	)

	if (onPress) {
		return (
			<Touchable
				onPress={onPress}
				hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
				accessibilityRole='button'
				accessibilityLabel={expanded ? '收起分P' : '展开分P'}
				androidRipple={{}}
				style={badgeStyle}
			>
				{content}
			</Touchable>
		)
	}

	return <View style={badgeStyle}>{content}</View>
})

const styles = StyleSheet.create({
	badge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 2,
		paddingHorizontal: 6,
		paddingVertical: 1,
		borderRadius: 999,
		borderWidth: StyleSheet.hairlineWidth,
		marginLeft: 6,
	},
	label: {
		fontSize: 10,
		fontWeight: '700',
		lineHeight: 14,
	},
})
