import { DownloadState } from '@bbplayer/orpheus'
import { memo } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { Text } from 'react-native-paper'
import Animated, {
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import IconButton from '@/components/common/IconButton'
import { usePlayerHeaderAnimation } from '@/features/player/hooks/usePlayerHeaderAnimation'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useBatchDownloadStatus } from '@/hooks/queries/orpheus'

export function getPlayerHeaderHeight(shortSide: number) {
	return shortSide >= 900 ? 56 : 52
}

export function getPlayerHeaderMoreButtonMetrics(
	width: number,
	height: number,
	rightInset: number,
) {
	const shortSide = Math.min(width, height)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const headerHeight = getPlayerHeaderHeight(shortSide)
	const baseInset = isLargeTablet ? 28 : isTablet ? 16 : 8
	const padRight = Math.max(rightInset, baseInset) + 4
	const iconSize = isLargeTablet ? 26 : 24
	const buttonSize = iconSize + 16
	return {
		shortSide,
		isTablet,
		isLargeTablet,
		headerHeight,
		baseInset,
		padRight,
		iconSize,
		buttonSize,
		centerFromScreenRight: padRight + buttonSize / 2,
	}
}

export const PlayerHeader = memo(function PlayerHeader({
	onMorePress,
	onBack,
	index,
	scrollX,
	showImmersiveToggle = false,
	isImmersiveActive = false,
	onToggleImmersive,
	immersiveProgress,
}: {
	onMorePress: () => void
	onBack: () => void
	index: number
	scrollX?: SharedValue<number>
	showImmersiveToggle?: boolean
	isImmersiveActive?: boolean
	onToggleImmersive?: () => void
	immersiveProgress?: SharedValue<number>
}) {
	const insets = useSafeAreaInsets()
	const { width, height } = useWindowDimensions()
	const currentTrack = useCurrentTrack()
	const { data: downloadStatus } = useBatchDownloadStatus(
		currentTrack?.uniqueKey ? [currentTrack.uniqueKey] : [],
	)

	const title = currentTrack?.title ?? '正在播放'
	const statusText =
		downloadStatus?.[currentTrack?.uniqueKey ?? ''] === DownloadState.COMPLETED
			? '正在播放 (已缓存)'
			: '正在播放'

	const { titleStyle, statusStyle } = usePlayerHeaderAnimation(index, scrollX)

	const hiddenChromeStyle = useAnimatedStyle(() => ({
		opacity: immersiveProgress
			? interpolate(
					immersiveProgress.value,
					[0, 1],
					[1, 0],
					Extrapolation.CLAMP,
				)
			: 1,
	}))

	const eyeButtonStyle = useAnimatedStyle(() => ({
		opacity: immersiveProgress
			? interpolate(
					immersiveProgress.value,
					[0, 1],
					[1, 0.1],
					Extrapolation.CLAMP,
				)
			: 1,
	}))

	const { headerHeight, baseInset, padRight, iconSize, buttonSize } =
		getPlayerHeaderMoreButtonMetrics(width, height, insets.right)
	const padLeft = Math.max(insets.left, baseInset) + 4
	const rightActionsWidth = showImmersiveToggle
		? buttonSize * 2 + 4
		: buttonSize
	const symmetricTitleInset =
		Math.max(padLeft + buttonSize, padRight + rightActionsWidth) + 8

	return (
		<View
			pointerEvents='box-none'
			style={[
				styles.container,
				{
					height: headerHeight,
					paddingLeft: padLeft,
					paddingRight: padRight,
				},
			]}
		>
			<Animated.View style={hiddenChromeStyle}>
				<IconButton
					icon={index === 0 ? 'chevron-down' : 'chevron-left'}
					size={iconSize}
					style={styles.headerIconButton}
					onPress={onBack}
				/>
			</Animated.View>
			<Animated.View
				pointerEvents='none'
				style={[
					styles.titleContainer,
					{
						left: symmetricTitleInset,
						right: symmetricTitleInset,
					},
					hiddenChromeStyle,
				]}
			>
				<Animated.View
					style={[styles.headerTextContainer, statusStyle]}
					pointerEvents='none'
				>
					<Text
						variant='titleMedium'
						numberOfLines={1}
						style={styles.text}
					>
						{statusText}
					</Text>
				</Animated.View>
				<Animated.View
					style={[styles.headerTextContainer, titleStyle]}
					pointerEvents='none'
				>
					<Text
						variant='titleMedium'
						numberOfLines={1}
						style={styles.text}
					>
						{title}
					</Text>
				</Animated.View>
			</Animated.View>
			<View
				style={styles.rightActions}
				pointerEvents='box-none'
			>
				{showImmersiveToggle && (
					<Animated.View style={eyeButtonStyle}>
						<IconButton
							icon={isImmersiveActive ? 'eye-off-outline' : 'eye-outline'}
							size={iconSize}
							style={styles.headerIconButton}
							onPress={onToggleImmersive}
							accessibilityLabel={
								isImmersiveActive ? '退出沉浸式播放' : '进入沉浸式播放'
							}
							testID='player-immersive-toggle'
						/>
					</Animated.View>
				)}
				<Animated.View style={hiddenChromeStyle}>
					<IconButton
						icon='dots-vertical'
						size={iconSize}
						style={styles.headerIconButton}
						onPress={onMorePress}
					/>
				</Animated.View>
			</View>
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		position: 'relative',
		zIndex: 10,
	},
	headerIconButton: {
		margin: 0,
	},
	rightActions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	titleContainer: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		justifyContent: 'center',
		alignItems: 'center',
	},
	headerTextContainer: {
		...StyleSheet.absoluteFill,
		justifyContent: 'center',
		alignItems: 'center',
	},
	text: {
		textAlign: 'center',
		includeFontPadding: false,
		lineHeight: 22,
	},
})
