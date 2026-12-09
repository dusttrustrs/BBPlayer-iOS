import { memo } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, {
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MainPlaybackControls } from '@/features/player/components/controls/PlayerControlContent'
import { PlayerSlider } from '@/features/player/components/main/PlayerSlider'

export const LYRICS_CONTROLS_OVERLAY_HEIGHT = 200

export const LyricsControlOverlay = memo(function LyricsControlOverlay({
	immersiveMode = false,
	immersiveProgress,
}: {
	immersiveMode?: boolean
	immersiveProgress?: SharedValue<number>
}) {
	const insets = useSafeAreaInsets()
	const { width, height } = useWindowDimensions()
	const isLandscape = width > height

	const animatedOverlayStyle = useAnimatedStyle(() => {
		const progress = immersiveProgress ? immersiveProgress.value : 0
		return {
			opacity: interpolate(progress, [0, 1], [1, 0], Extrapolation.CLAMP),
			transform: [
				{
					translateY: interpolate(
						progress,
						[0, 1],
						[0, 44],
						Extrapolation.CLAMP,
					),
				},
			],
		}
	})

	// 横屏状态下彻底去除歌词界面下方的进度条与播放控制按钮
	if (isLandscape) {
		return null
	}

	const shortSide = Math.min(width, height)
	const isTabletPortrait = shortSide >= 600 && !isLandscape
	const isLargeTabletPortrait = shortSide >= 900 && !isLandscape
	const paddingBottom = Math.max(insets.bottom + 14, 24)
	const overlayHeight = 148 + paddingBottom

	return (
		<Animated.View
			style={[
				styles.overlayContainer,
				{
					height: overlayHeight,
				},
				animatedOverlayStyle,
			]}
			pointerEvents={immersiveMode ? 'none' : 'box-none'}
		>
			<View
				pointerEvents={immersiveMode ? 'none' : 'auto'}
				style={[
					styles.playerControls,
					{ paddingBottom },
					isTabletPortrait && {
						maxWidth: isLargeTabletPortrait
							? Math.min(width - 144, 680)
							: Math.min(width - 96, 620),
						alignSelf: 'center',
					},
				]}
			>
				<PlayerSlider fullWidth={isLargeTabletPortrait} />
				<View style={styles.playbackButtonsWrapper}>
					<MainPlaybackControls size='compact' />
				</View>
			</View>
		</Animated.View>
	)
})

const styles = StyleSheet.create({
	overlayContainer: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
		zIndex: 2,
		justifyContent: 'flex-end',
	},
	playerControls: {
		width: '100%',
		paddingTop: 4,
	},
	playbackButtonsWrapper: {
		marginTop: 0,
	},
})
