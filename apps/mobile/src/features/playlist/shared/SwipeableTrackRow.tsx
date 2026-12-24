import { memo, useCallback, useRef } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import ReanimatedSwipeable, {
	SwipeDirection,
	type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable'
import { Icon, Text } from 'react-native-paper'

import * as Haptics from '@/utils/haptics'

interface SwipeableTrackRowProps {
	children: React.ReactNode
	enabled: boolean
	canSelect?: boolean
	canDelete?: boolean
	onSwipeSelect?: () => void
	onSwipeDelete?: () => void
}

export const SwipeableTrackRow = memo(function SwipeableTrackRow({
	children,
	enabled,
	canSelect = false,
	canDelete = false,
	onSwipeSelect,
	onSwipeDelete,
}: SwipeableTrackRowProps) {
	const swipeableRef = useRef<SwipeableMethods>(null)
	const handlingRef = useRef(false)

	const handleSelect = useCallback(() => {
		if (handlingRef.current) return
		handlingRef.current = true
		swipeableRef.current?.close()
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		onSwipeSelect?.()
		setTimeout(() => {
			handlingRef.current = false
		}, 300)
	}, [onSwipeSelect])

	const handleDelete = useCallback(() => {
		if (handlingRef.current) return
		handlingRef.current = true
		swipeableRef.current?.close()
		void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
		onSwipeDelete?.()
		setTimeout(() => {
			handlingRef.current = false
		}, 300)
	}, [onSwipeDelete])

	const showLeft = enabled && canSelect && typeof onSwipeSelect === 'function'
	const showRight = enabled && canDelete && typeof onSwipeDelete === 'function'

	if (!showLeft && !showRight) {
		return children
	}

	return (
		<ReanimatedSwipeable
			ref={swipeableRef}
			friction={2}
			overshootLeft={false}
			overshootRight={false}
			leftThreshold={48}
			rightThreshold={48}
			onSwipeableOpen={(direction) => {
				if (direction === SwipeDirection.RIGHT && showLeft) {
					handleSelect()
				} else if (direction === SwipeDirection.LEFT && showRight) {
					handleDelete()
				}
			}}
			renderLeftActions={
				showLeft
					? () => (
							<Pressable
								onPress={handleSelect}
								style={({ pressed }) => [
									styles.actionBase,
									styles.selectAction,
									{ opacity: pressed ? 0.85 : 1 },
								]}
								accessibilityLabel='多选'
							>
								<View style={styles.actionContent}>
									<Icon
										source='checkbox-marked-circle-outline'
										size={22}
										color='#ffffff'
									/>
									<Text style={styles.actionText}>多选</Text>
								</View>
							</Pressable>
						)
					: undefined
			}
			renderRightActions={
				showRight
					? () => (
							<Pressable
								onPress={handleDelete}
								style={({ pressed }) => [
									styles.actionBase,
									styles.deleteAction,
									{ opacity: pressed ? 0.85 : 1 },
								]}
								accessibilityLabel='删除'
							>
								<View style={styles.actionContent}>
									<Icon
										source='trash-can-outline'
										size={22}
										color='#ffffff'
									/>
									<Text style={styles.actionText}>删除</Text>
								</View>
							</Pressable>
						)
					: undefined
			}
		>
			{children}
		</ReanimatedSwipeable>
	)
})

const styles = StyleSheet.create({
	actionBase: {
		width: 82,
		justifyContent: 'center',
		alignItems: 'center',
	},
	selectAction: {
		backgroundColor: '#10b981',
	},
	deleteAction: {
		backgroundColor: '#ef4444',
	},
	actionContent: {
		alignItems: 'center',
		justifyContent: 'center',
		gap: 2,
	},
	actionText: {
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '600',
	},
})
