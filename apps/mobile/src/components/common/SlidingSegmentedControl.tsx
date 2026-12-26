import Color from 'color'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	type LayoutChangeEvent,
	Pressable,
	StyleSheet,
	View,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import * as Haptics from '@/utils/haptics'

export interface SegmentedOption<T extends string | number | boolean> {
	value: T
	label: string
	icon?: string
}

export interface SlidingSegmentedControlProps<
	T extends string | number | boolean,
> {
	options: ReadonlyArray<SegmentedOption<T>>
	value: T
	onChange: (value: T) => void
	dimmed?: boolean
	disabled?: boolean
	testID?: string
}

const TRACK_HEIGHT = 40
const TRACK_PADDING = 3
const THUMB_SPRING = { damping: 20, stiffness: 320, mass: 0.72 }
const BOUNCE_SPRING = { damping: 14, stiffness: 300 }
const DRAG_SCALE_SPRING = { damping: 18, stiffness: 300 }
const RELEASE_SCALE_SPRING = { damping: 16, stiffness: 280 }

export default function SlidingSegmentedControl<
	T extends string | number | boolean,
>({
	options,
	value,
	onChange,
	dimmed = false,
	disabled = false,
	testID,
}: SlidingSegmentedControlProps<T>) {
	const { colors, dark } = useTheme()
	const [trackWidth, setTrackWidth] = useState(0)

	const count = options.length
	const rawIndex = options.findIndex((option) => option.value === value)
	const selectedIndex = rawIndex >= 0 ? rawIndex : 0
	const segmentWidth =
		count > 0 ? Math.max(0, (trackWidth - TRACK_PADDING * 2) / count) : 0

	const hasLaidOutRef = useRef(false)

	const thumbX = useSharedValue(0)
	const thumbScale = useSharedValue(1)
	const dimmedOpacity = useSharedValue(dimmed ? 0.52 : 1)
	const segmentWidthSv = useSharedValue(0)
	const selectedIndexSv = useSharedValue(selectedIndex)
	const lastSnappedIdxSv = useSharedValue(selectedIndex)
	const dragOffsetSv = useSharedValue(0)
	const isDragging = useSharedValue(false)

	useEffect(() => {
		dimmedOpacity.set(withTiming(dimmed ? 0.52 : 1, { duration: 180 }))
	}, [dimmed, dimmedOpacity])

	useEffect(() => {
		if (segmentWidth <= 0) return
		segmentWidthSv.set(segmentWidth)
		selectedIndexSv.set(selectedIndex)
		const targetX = selectedIndex * segmentWidth
		if (!hasLaidOutRef.current) {
			hasLaidOutRef.current = true
			thumbX.set(targetX)
			return
		}
		if (!isDragging.get()) {
			thumbX.set(withSpring(targetX, THUMB_SPRING))
		}
	}, [
		isDragging,
		segmentWidth,
		segmentWidthSv,
		selectedIndex,
		selectedIndexSv,
		thumbX,
	])

	const handleSelectByIndex = useCallback(
		(index: number) => {
			if (disabled) return
			const opt = options[index]
			if (!opt) return
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			onChange(opt.value)
		},
		[disabled, onChange, options],
	)

	const handlePressOption = useCallback(
		(index: number) => {
			if (disabled) return
			const opt = options[index]
			if (!opt) return
			if (index === selectedIndex) {
				thumbScale.set(0.96)
				thumbScale.set(withSpring(1, BOUNCE_SPRING))
				return
			}
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			thumbScale.set(0.95)
			thumbScale.set(withSpring(1, BOUNCE_SPRING))
			if (segmentWidth > 0) {
				thumbX.set(withSpring(index * segmentWidth, THUMB_SPRING))
			}
			selectedIndexSv.set(index)
			lastSnappedIdxSv.set(index)
			onChange(opt.value)
		},
		[
			disabled,
			lastSnappedIdxSv,
			onChange,
			options,
			segmentWidth,
			selectedIndex,
			selectedIndexSv,
			thumbScale,
			thumbX,
		],
	)

	const panGesture = useMemo(() => {
		return Gesture.Pan()
			.enabled(!disabled && count > 1)
			.activeOffsetX([-8, 8])
			.failOffsetY([-10, 10])
			.onStart((event) => {
				'worklet'
				const segW = segmentWidthSv.value
				if (segW <= 0) return
				isDragging.set(true)
				thumbScale.set(withSpring(0.95, DRAG_SCALE_SPRING))
				const localX = event.x - TRACK_PADDING
				if (localX >= thumbX.value && localX <= thumbX.value + segW) {
					dragOffsetSv.set(localX - thumbX.value)
				} else {
					dragOffsetSv.set(segW * 0.5)
				}
				lastSnappedIdxSv.set(selectedIndexSv.value)
			})
			.onUpdate((event) => {
				'worklet'
				const segW = segmentWidthSv.value
				if (segW <= 0 || count <= 1) return
				const maxX = (count - 1) * segW
				const rawX = event.x - TRACK_PADDING - dragOffsetSv.value
				const clampedX = Math.max(0, Math.min(maxX, rawX))
				thumbX.set(clampedX)
				const nextIdx = Math.max(
					0,
					Math.min(count - 1, Math.round(clampedX / segW)),
				)
				if (nextIdx !== lastSnappedIdxSv.value) {
					lastSnappedIdxSv.set(nextIdx)
					scheduleOnRN(handleSelectByIndex, nextIdx)
				}
			})
			.onFinalize(() => {
				'worklet'
				isDragging.set(false)
				thumbScale.set(withSpring(1, RELEASE_SCALE_SPRING))
				const segW = segmentWidthSv.value
				if (segW > 0) {
					thumbX.set(withSpring(lastSnappedIdxSv.value * segW, THUMB_SPRING))
				}
			})
	}, [
		count,
		disabled,
		dragOffsetSv,
		handleSelectByIndex,
		isDragging,
		lastSnappedIdxSv,
		segmentWidthSv,
		selectedIndexSv,
		thumbScale,
		thumbX,
	])

	const outerAnimatedStyle = useAnimatedStyle(() => ({
		opacity: dimmedOpacity.value,
	}))

	const thumbAnimatedStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: thumbX.value }, { scale: thumbScale.value }],
	}))

	const handleLayout = useCallback((event: LayoutChangeEvent) => {
		setTrackWidth(event.nativeEvent.layout.width)
	}, [])

	const trackBg = Color(colors.surfaceVariant)
		.alpha(dark ? 0.52 : 0.68)
		.rgb()
		.string()
	const trackBorder = Color(colors.outlineVariant)
		.alpha(dark ? 0.45 : 0.55)
		.rgb()
		.string()
	const thumbBorder = Color(colors.primary)
		.alpha(dark ? 0.45 : 0.35)
		.rgb()
		.string()
	const dividerColor = Color(colors.outlineVariant).alpha(0.45).rgb().string()

	return (
		<GestureDetector gesture={panGesture}>
			<Animated.View
				testID={testID}
				accessibilityRole='radiogroup'
				onLayout={handleLayout}
				style={[
					styles.track,
					{
						backgroundColor: trackBg,
						borderColor: trackBorder,
					},
					outerAnimatedStyle,
				]}
			>
				{segmentWidth > 0 && (
					<Animated.View
						pointerEvents='none'
						style={[
							styles.thumb,
							{
								width: segmentWidth,
								backgroundColor: colors.primaryContainer,
								borderColor: thumbBorder,
								shadowOpacity: dark ? 0.28 : 0.1,
							},
							thumbAnimatedStyle,
						]}
					/>
				)}

				{segmentWidth > 0 && count >= 3 && (
					<View
						pointerEvents='none'
						style={StyleSheet.absoluteFill}
					>
						{options.slice(0, -1).map((opt, idx) => {
							const hideDivider =
								selectedIndex === idx || selectedIndex === idx + 1
							return (
								<View
									key={`divider-${String(opt.value)}`}
									style={[
										styles.divider,
										{
											left: TRACK_PADDING + (idx + 1) * segmentWidth,
											backgroundColor: dividerColor,
											opacity: hideDivider ? 0 : 1,
										},
									]}
								/>
							)
						})}
					</View>
				)}

				<View style={styles.optionsRow}>
					{options.map((option, index) => {
						const selected = index === selectedIndex
						const fgColor = selected
							? colors.onPrimaryContainer
							: colors.onSurfaceVariant
						return (
							<Pressable
								key={String(option.value)}
								accessibilityRole='radio'
								accessibilityState={{ selected, disabled }}
								disabled={disabled}
								onPress={() => handlePressOption(index)}
								style={styles.segment}
							>
								{option.icon ? (
									<Icon
										source={option.icon}
										size={15}
										color={fgColor}
									/>
								) : null}
								<Text
									variant='labelMedium'
									numberOfLines={1}
									style={{
										color: fgColor,
										fontWeight: selected ? '600' : '500',
									}}
								>
									{option.label}
								</Text>
							</Pressable>
						)
					})}
				</View>
			</Animated.View>
		</GestureDetector>
	)
}

const styles = StyleSheet.create({
	track: {
		height: TRACK_HEIGHT,
		borderRadius: 13,
		padding: TRACK_PADDING,
		borderWidth: StyleSheet.hairlineWidth,
		justifyContent: 'center',
		position: 'relative',
	},
	thumb: {
		position: 'absolute',
		top: TRACK_PADDING,
		bottom: TRACK_PADDING,
		left: TRACK_PADDING,
		borderRadius: 10,
		borderWidth: 1,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowRadius: 3,
		elevation: 1,
	},
	divider: {
		position: 'absolute',
		top: (TRACK_HEIGHT - 14) / 2,
		width: StyleSheet.hairlineWidth,
		height: 14,
	},
	optionsRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
	},
	segment: {
		flex: 1,
		height: '100%',
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 5,
		paddingHorizontal: 6,
	},
})
