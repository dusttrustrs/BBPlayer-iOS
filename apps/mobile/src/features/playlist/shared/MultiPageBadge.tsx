import Color from 'color'
import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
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
}

export const MultiPageBadge = memo(function MultiPageBadge({
	count,
	expanded = false,
	showChevron = true,
}: MultiPageBadgeProps) {
	const { colors } = useTheme()
	const rotation = useSharedValue(expanded ? 180 : 0)

	useEffect(() => {
		rotation.set(withSpring(expanded ? 180 : 0, SPRING_SNAPPY))
	}, [expanded, rotation])

	const chevronStyle = useAnimatedStyle(() => ({
		transform: [{ rotate: `${rotation.value}deg` }],
	}))

	return (
		<View
			style={[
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
			]}
		>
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
		</View>
	)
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
