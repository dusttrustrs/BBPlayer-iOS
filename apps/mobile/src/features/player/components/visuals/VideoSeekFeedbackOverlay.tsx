import { LinearGradient } from 'expo-linear-gradient'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, Text } from 'react-native-paper'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import { seekWithinTrack } from '@/lib/player/seek'
import * as Haptics from '@/utils/haptics'

export const VIDEO_DOUBLE_TAP_SEEK_SECONDS = 15
const SEEK_COMMIT_DEBOUNCE_MS = 420

export type VideoSeekDirection = 'backward' | 'forward'

export interface VideoSeekFeedbackState {
	direction: VideoSeekDirection
	totalSeconds: number
	tapCount: number
}

export function useVideoSeekFeedback(trackId: string | undefined) {
	const [feedback, setFeedback] = useState<VideoSeekFeedbackState | null>(null)
	const pendingRef = useRef<{
		direction: VideoSeekDirection
		totalSeconds: number
	} | null>(null)
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const trackIdRef = useRef(trackId)

	useEffect(() => {
		trackIdRef.current = trackId
		if (timerRef.current) {
			clearTimeout(timerRef.current)
			timerRef.current = null
		}
		pendingRef.current = null
		setFeedback(null)
	}, [trackId])

	const commitPending = useCallback(() => {
		if (timerRef.current) {
			clearTimeout(timerRef.current)
			timerRef.current = null
		}
		const pending = pendingRef.current
		pendingRef.current = null
		setFeedback(null)
		const activeTrackId = trackIdRef.current
		if (!pending || !activeTrackId) return
		const signedDelta =
			pending.direction === 'backward'
				? -pending.totalSeconds
				: pending.totalSeconds
		void seekWithinTrack(activeTrackId, signedDelta, true).catch(() => void 0)
	}, [])

	const triggerSeek = useCallback(
		(direction: VideoSeekDirection) => {
			if (!trackIdRef.current) return
			const existing = pendingRef.current
			if (existing && existing.direction !== direction) {
				commitPending()
			}
			const current = pendingRef.current
			const totalSeconds =
				(current && current.direction === direction
					? current.totalSeconds
					: 0) + VIDEO_DOUBLE_TAP_SEEK_SECONDS
			pendingRef.current = { direction, totalSeconds }
			void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			setFeedback((prev) => ({
				direction,
				totalSeconds,
				tapCount: prev && prev.direction === direction ? prev.tapCount + 1 : 1,
			}))
			if (timerRef.current) {
				clearTimeout(timerRef.current)
			}
			timerRef.current = setTimeout(commitPending, SEEK_COMMIT_DEBOUNCE_MS)
		},
		[commitPending],
	)

	useEffect(() => {
		return () => {
			if (timerRef.current) {
				clearTimeout(timerRef.current)
				timerRef.current = null
			}
			pendingRef.current = null
		}
	}, [])

	return {
		feedback,
		triggerSeek,
	}
}

export const VideoSeekFeedbackOverlay = memo(function VideoSeekFeedbackOverlay({
	feedback,
	onTapIncrement,
	accentColor = '#FFFFFF',
	compact = false,
	centerFlashIcon = null,
}: {
	feedback: VideoSeekFeedbackState | null
	onTapIncrement: (direction: VideoSeekDirection) => void
	accentColor?: string
	compact?: boolean
	centerFlashIcon?: 'play' | 'pause' | null
}) {
	if (!feedback && !centerFlashIcon) return null

	const isBackward = feedback?.direction === 'backward'
	const iconSize = compact ? 22 : 28
	const flashSize = compact ? 48 : 64

	return (
		<View
			pointerEvents='box-none'
			style={styles.root}
		>
			{feedback && (
				<Animated.View
					key={feedback.direction}
					entering={FadeIn.duration(110)}
					exiting={FadeOut.duration(180)}
					style={[
						styles.sideContainer,
						isBackward ? styles.leftSide : styles.rightSide,
					]}
				>
					<LinearGradient
						colors={
							isBackward
								? ['rgba(0, 0, 0, 0.58)', 'rgba(0, 0, 0, 0)']
								: ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.58)']
						}
						start={{ x: 0, y: 0.5 }}
						end={{ x: 1, y: 0.5 }}
						style={StyleSheet.absoluteFill}
					/>
					<Pressable
						onPress={() => onTapIncrement(feedback.direction)}
						style={styles.sidePressable}
						accessibilityRole='button'
						accessibilityLabel={
							isBackward
								? `继续快退 ${VIDEO_DOUBLE_TAP_SEEK_SECONDS} 秒`
								: `继续快进 ${VIDEO_DOUBLE_TAP_SEEK_SECONDS} 秒`
						}
					>
						<Icon
							source={isBackward ? 'rewind' : 'fast-forward'}
							size={iconSize}
							color={accentColor}
						/>
						<Text
							style={[
								styles.label,
								compact && styles.labelCompact,
								{ color: accentColor },
							]}
						>
							{isBackward
								? `快退 ${feedback.totalSeconds} 秒`
								: `快进 ${feedback.totalSeconds} 秒`}
						</Text>
					</Pressable>
				</Animated.View>
			)}

			{centerFlashIcon && (
				<Animated.View
					key={centerFlashIcon}
					entering={FadeIn.duration(90)}
					exiting={FadeOut.duration(180)}
					pointerEvents='none'
					style={styles.centerWrap}
				>
					<View
						style={[
							styles.centerBadge,
							{
								width: flashSize,
								height: flashSize,
								borderRadius: flashSize / 2,
							},
						]}
					>
						<Icon
							source={centerFlashIcon === 'play' ? 'play' : 'pause'}
							size={Math.round(flashSize * 0.52)}
							color={accentColor}
						/>
					</View>
				</Animated.View>
			)}
		</View>
	)
})

const styles = StyleSheet.create({
	root: {
		...StyleSheet.absoluteFill,
		zIndex: 6,
	},
	sideContainer: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		width: '32%',
		overflow: 'hidden',
	},
	leftSide: {
		left: 0,
	},
	rightSide: {
		right: 0,
	},
	sidePressable: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
	},
	label: {
		fontSize: 13,
		fontWeight: '600',
		textShadowColor: 'rgba(0, 0, 0, 0.72)',
		textShadowOffset: { width: 0, height: 1 },
		textShadowRadius: 3,
		includeFontPadding: false,
	},
	labelCompact: {
		fontSize: 11,
	},
	centerWrap: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
	},
	centerBadge: {
		backgroundColor: 'rgba(12, 12, 16, 0.62)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.2)',
		alignItems: 'center',
		justifyContent: 'center',
	},
})
