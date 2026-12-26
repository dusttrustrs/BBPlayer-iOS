import {
	Orpheus,
	PlaybackState,
	useIsPlaying,
	usePlaybackState,
} from '@bbplayer/orpheus'
import LottieView, { type AnimationObject } from 'lottie-react-native'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
	AppState,
	Pressable,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { Touchable } from 'react-native-gesture-handler'
import { Text, useTheme } from 'react-native-paper'
import Animated, {
	createAnimatedComponent,
	FadeIn,
	FadeOut,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated'
import Svg, {
	Circle,
	Defs,
	LinearGradient as SvgLinearGradient,
	Path,
	RadialGradient,
	Stop,
} from 'react-native-svg'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import { SPRING_SNAPPY } from '@/constants/motion'
import {
	PLAYER_CHRISTMAS_GOLD,
	usePlayerChristmasThemeEnabled,
} from '@/features/player/components/visuals/playerChristmasTheme'
import useCurrentTrackId from '@/hooks/player/useCurrentTrackId'
import useTrackDuration from '@/hooks/player/useTrackProgress'
import { seekWithinTrack } from '@/lib/player/seek'
import { analyticsService } from '@/lib/services/analyticsService'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import { tintLottieSource } from '@/utils/lottie'
import toast from '@/utils/toast'

const skipPrevSource =
	require('@/assets/lottie/skip-prev.json') as AnimationObject
const skipNextSource =
	require('@/assets/lottie/skip-next.json') as AnimationObject
const playPauseSource =
	require('@/assets/lottie/play-pause.json') as AnimationObject
const rewind15Source =
	require('@/assets/lottie/rewind-15.json') as AnimationObject
const forward15Source =
	require('@/assets/lottie/fast-forward-15.json') as AnimationObject

interface MainPlaybackControlsProps {
	size?: 'normal' | 'compact'
	onInteraction?: () => void
	podcast?: boolean
	skipSize?: number
	playSize?: number
	gap?: number
}

const HOLD_SPEED_RETENTION_OFFSET = {
	top: 48,
	bottom: 48,
	left: 48,
	right: 48,
}

const AnimatedPressable = createAnimatedComponent(Pressable)

/**
 * 主播放控制按钮：音乐切歌（长按上/下一首临时 0.5x/2x 倍速），播客前后跳转 15 秒。
 * 可在主播放器和歌词页面复用
 */
export function MainPlaybackControls({
	size = 'normal',
	onInteraction,
	podcast = false,
	skipSize,
	playSize,
	gap: gapOverride,
}: MainPlaybackControlsProps) {
	const { colors } = useTheme()
	const isPlayerChristmasTheme = usePlayerChristmasThemeEnabled()
	const playControlTintColor = isPlayerChristmasTheme
		? PLAYER_CHRISTMAS_GOLD.champagneBright
		: colors.primary
	const isPlaying = useIsPlaying()
	const state = usePlaybackState()

	// 对 isPlaying 状态添加防抖，避免 seek 时短暂闪烁图标
	const [debouncedIsPlaying, setDebouncedIsPlaying] = useState(isPlaying)
	const [debouncedBuffering, setDebouncedBuffering] = useState(false)
	const [activeHoldSpeed, setActiveHoldSpeed] = useState<0.5 | 2 | null>(null)
	const playingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const bufferingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const holdSpeedActiveRef = useRef<'prev' | 'next' | null>(null)
	const holdSessionIdRef = useRef(0)
	const savedSpeedRef = useRef(1)
	const suppressNextPressRef = useRef<'prev' | 'next' | null>(null)

	const prevLottieRef = useRef<LottieView>(null)
	const nextLottieRef = useRef<LottieView>(null)
	const playPauseLottieRef = useRef<LottieView>(null)
	const isFirstMount = useRef(true)

	const prevScale = useSharedValue(1)
	const playScale = useSharedValue(1)
	const nextScale = useSharedValue(1)
	const prevAnimatedStyle = useAnimatedStyle(() => ({
		transform: [{ scale: prevScale.value }],
	}))
	const playAnimatedStyle = useAnimatedStyle(() => ({
		transform: [{ scale: playScale.value }],
	}))
	const nextAnimatedStyle = useAnimatedStyle(() => ({
		transform: [{ scale: nextScale.value }],
	}))

	const currentTrackId = useCurrentTrackId()
	const isCurrentTrackGroupedRef = useRef(false)
	const pendingSkipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const pendingSkipDirRef = useRef<'prev' | 'next' | null>(null)

	const clearPendingSkip = () => {
		if (pendingSkipTimerRef.current !== null) {
			clearTimeout(pendingSkipTimerRef.current)
			pendingSkipTimerRef.current = null
		}
		pendingSkipDirRef.current = null
	}

	const performSingleSkip = (dir: 'prev' | 'next') => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (dir === 'prev') {
			prevLottieRef.current?.play(0, 60)
			void Orpheus.skipToPrevious()
			void analyticsService.logPlayerAction('skip_prev')
		} else {
			nextLottieRef.current?.play(0, 60)
			void Orpheus.skipToNext()
			void analyticsService.logPlayerAction('skip_next')
		}
	}

	const handleSkipPress = (dir: 'prev' | 'next') => {
		if (suppressNextPressRef.current === dir) {
			suppressNextPressRef.current = null
			return
		}
		onInteraction?.()

		if (!isCurrentTrackGroupedRef.current) {
			clearPendingSkip()
			performSingleSkip(dir)
			return
		}

		if (
			pendingSkipDirRef.current === dir &&
			pendingSkipTimerRef.current !== null
		) {
			clearPendingSkip()
			void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
			if (dir === 'prev') {
				prevLottieRef.current?.play(0, 60)
				void analyticsService.logPlayerAction('skip_prev')
			} else {
				nextLottieRef.current?.play(0, 60)
				void analyticsService.logPlayerAction('skip_next')
			}
			const skipGroupFn =
				dir === 'next' ? Orpheus.skipToNextGroup : Orpheus.skipToPreviousGroup
			if (skipGroupFn) {
				void skipGroupFn()
					.then((skipped) => {
						toast.info(
							skipped ? '已跳过当前分组' : '当前方向没有其他分组的歌曲',
							{ id: 'skip-group-toast' },
						)
					})
					.catch((e) => {
						toastAndLogError('跳过分组失败', e, 'UI.Player.Controls')
					})
			} else {
				performSingleSkip(dir)
			}
			return
		}

		clearPendingSkip()
		pendingSkipDirRef.current = dir
		pendingSkipTimerRef.current = setTimeout(() => {
			pendingSkipTimerRef.current = null
			pendingSkipDirRef.current = null
			performSingleSkip(dir)
		}, 250)
	}

	useEffect(() => {
		let cancelled = false
		const refreshGroupedState = () => {
			if (!currentTrackId) {
				isCurrentTrackGroupedRef.current = false
				return
			}
			void Orpheus.getQueue()
				.then((queue) => {
					if (cancelled) return
					const cur = queue.find((t) => t.id === currentTrackId)
					const gid = cur?.groupId
					isCurrentTrackGroupedRef.current =
						!!gid && queue.filter((t) => t.groupId === gid).length >= 2
				})
				.catch(() => {
					if (!cancelled) {
						isCurrentTrackGroupedRef.current = false
					}
				})
		}

		refreshGroupedState()
		const sub = Orpheus.addListener('onQueueChanged', refreshGroupedState)
		return () => {
			cancelled = true
			sub.remove()
		}
	}, [currentTrackId])

	const endHoldSpeed = () => {
		if (holdSpeedActiveRef.current === null) return
		holdSpeedActiveRef.current = null
		holdSessionIdRef.current += 1
		setActiveHoldSpeed(null)
		const restoreSpeed = savedSpeedRef.current
		savedSpeedRef.current = 1
		void Orpheus.setPlaybackSpeed(restoreSpeed).catch(() => void 0)
	}

	const startHoldSpeed = (dir: 'prev' | 'next') => {
		if (holdSpeedActiveRef.current !== null) return
		clearPendingSkip()
		holdSpeedActiveRef.current = dir
		suppressNextPressRef.current = dir
		const sessionId = ++holdSessionIdRef.current
		const targetSpeed: 0.5 | 2 = dir === 'next' ? 2 : 0.5
		onInteraction?.()
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		setActiveHoldSpeed(targetSpeed)

		void (async () => {
			let currentSpeed = 1
			try {
				const fetched = await Orpheus.getPlaybackSpeed()
				if (Number.isFinite(fetched) && fetched > 0) {
					currentSpeed = fetched
				}
			} catch {
				currentSpeed = 1
			}
			if (
				holdSessionIdRef.current !== sessionId ||
				holdSpeedActiveRef.current !== dir
			) {
				return
			}
			savedSpeedRef.current = currentSpeed
			await Orpheus.setPlaybackSpeed(targetSpeed).catch(() => void 0)
		})()
	}

	useEffect(() => {
		const sub = AppState.addEventListener('change', (nextState) => {
			if (nextState !== 'active') {
				clearPendingSkip()
				endHoldSpeed()
			}
		})
		return () => {
			sub.remove()
			clearPendingSkip()
			endHoldSpeed()
		}
	}, [])

	useEffect(() => {
		if (state === PlaybackState.BUFFERING) {
			if (bufferingTimeoutRef.current) {
				clearTimeout(bufferingTimeoutRef.current)
				bufferingTimeoutRef.current = null
			}
			bufferingTimeoutRef.current = setTimeout(() => {
				setDebouncedBuffering(true)
			}, 300)
		} else {
			if (bufferingTimeoutRef.current) {
				clearTimeout(bufferingTimeoutRef.current)
				bufferingTimeoutRef.current = null
			}
			setDebouncedBuffering(false)
		}
		return () => {
			if (bufferingTimeoutRef.current) {
				clearTimeout(bufferingTimeoutRef.current)
			}
		}
	}, [state])

	useEffect(() => {
		if (playingTimeoutRef.current) {
			clearTimeout(playingTimeoutRef.current)
			playingTimeoutRef.current = null
		}
		if (isPlaying) {
			// 播放状态立即更新
			setDebouncedIsPlaying(true)
		} else {
			// 暂停状态延迟更新，避免 seek 时短暂闪烁
			playingTimeoutRef.current = setTimeout(() => {
				setDebouncedIsPlaying(false)
			}, 200)
		}
		return () => {
			if (playingTimeoutRef.current) {
				clearTimeout(playingTimeoutRef.current)
			}
		}
	}, [isPlaying])

	useEffect(() => {
		if (isFirstMount.current) {
			isFirstMount.current = false
			if (debouncedIsPlaying) {
				playPauseLottieRef.current?.play(0, 0)
			} else {
				playPauseLottieRef.current?.play(8, 8)
			}
			return
		}

		if (debouncedIsPlaying) {
			playPauseLottieRef.current?.play(8, 0)
		} else {
			playPauseLottieRef.current?.play(0, 8)
		}
	}, [debouncedIsPlaying, debouncedBuffering])

	const { width, height } = useWindowDimensions()
	const shortSide = Math.min(width, height)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	const skipButtonSize =
		skipSize ??
		(size === 'compact' ? 40 : isLargeTablet ? 58 : isTablet ? 54 : 46)
	const playButtonSize =
		playSize ??
		(size === 'compact' ? 80 : isLargeTablet ? 114 : isTablet ? 108 : 96)
	const gap =
		gapOverride ??
		(size === 'compact' ? 24 : isLargeTablet ? 58 : isTablet ? 52 : 40)
	const podcastCustomSize =
		skipSize !== undefined ? Math.round(skipSize * 1.15) : undefined

	// 我知道这 tmd 是一种究极无敌肮脏的 hack，但没办法，colorFilters 不生效啊...
	const tintedSkipPrev = useMemo(
		() => tintLottieSource(skipPrevSource, colors.onSurfaceVariant),
		[colors.onSurfaceVariant],
	)
	const tintedPlayPause = useMemo(
		() => tintLottieSource(playPauseSource, playControlTintColor),
		[playControlTintColor],
	)
	const tintedSkipNext = useMemo(
		() => tintLottieSource(skipNextSource, colors.onSurfaceVariant),
		[colors.onSurfaceVariant],
	)

	return (
		<View style={[styles.mainControlsContainer, { gap }]}>
			{activeHoldSpeed !== null && (
				<Animated.View
					entering={FadeIn.duration(140)}
					exiting={FadeOut.duration(120)}
					pointerEvents='none'
					style={[
						styles.holdSpeedBadge,
						{
							backgroundColor: colors.secondaryContainer,
						},
					]}
				>
					<Text
						variant='labelSmall'
						style={[
							styles.holdSpeedBadgeText,
							{ color: colors.onSecondaryContainer },
						]}
					>
						{activeHoldSpeed === 2 ? '2.0x 倍速中' : '0.5x 慢放中'}
					</Text>
				</Animated.View>
			)}
			{podcast ? (
				<PodcastSeekButton
					seconds={-15}
					size={size}
					customSize={podcastCustomSize}
					onInteraction={onInteraction}
				/>
			) : (
				<AnimatedPressable
					style={[
						{
							width: skipButtonSize,
							height: skipButtonSize,
							justifyContent: 'center',
							alignItems: 'center',
							borderRadius: 99999,
						},
						prevAnimatedStyle,
					]}
					delayLongPress={260}
					pressRetentionOffset={HOLD_SPEED_RETENTION_OFFSET}
					onPressIn={() => {
						suppressNextPressRef.current = null
						prevScale.set(withSpring(0.86, SPRING_SNAPPY))
					}}
					onLongPress={() => startHoldSpeed('prev')}
					onPressOut={() => {
						prevScale.set(withSpring(1, SPRING_SNAPPY))
						endHoldSpeed()
					}}
					onPress={() => handleSkipPress('prev')}
					testID='player-prev'
				>
					<LottieView
						ref={prevLottieRef}
						source={tintedSkipPrev}
						style={{ width: '100%', height: '100%' }}
						autoPlay={false}
						speed={2}
						loop={false}
					/>
				</AnimatedPressable>
			)}
			<AnimatedPressable
				style={[
					{
						width: playButtonSize,
						height: playButtonSize,
						justifyContent: 'center',
						alignItems: 'center',
						borderRadius: 99999,
					},
					playAnimatedStyle,
				]}
				onPressIn={() => {
					playScale.set(withSpring(0.88, SPRING_SNAPPY))
				}}
				onPressOut={() => {
					playScale.set(withSpring(1, SPRING_SNAPPY))
				}}
				onPress={async () => {
					onInteraction?.()
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)

					const nextIsPlaying = !debouncedIsPlaying
					setDebouncedIsPlaying(nextIsPlaying)

					try {
						if (debouncedIsPlaying) {
							await Orpheus.pause()
							void analyticsService.logPlayerAction('pause')
						} else {
							await Orpheus.play()
							void analyticsService.logPlayerAction('play')
						}
					} catch (e) {
						toastAndLogError('播放操作失败', e, 'UI.Player.Controls')
					}
				}}
				testID='player-play-pause'
			>
				{isPlayerChristmasTheme && (
					<Svg
						width={playButtonSize}
						height={playButtonSize}
						viewBox='0 0 32 32'
						pointerEvents='none'
						style={StyleSheet.absoluteFill}
					>
						<Defs>
							<RadialGradient
								id='playGoldHalo'
								cx='50%'
								cy='50%'
								r='50%'
							>
								<Stop
									offset='60%'
									stopColor='#F5CE80'
									stopOpacity='0.28'
								/>
								<Stop
									offset='100%'
									stopColor='#F5CE80'
									stopOpacity='0'
								/>
							</RadialGradient>
							<SvgLinearGradient
								id='playGoldRing'
								x1='0%'
								y1='0%'
								x2='100%'
								y2='100%'
							>
								<Stop
									offset='0%'
									stopColor='#FFF7E4'
								/>
								<Stop
									offset='34%'
									stopColor='#ECC67A'
								/>
								<Stop
									offset='70%'
									stopColor='#C69145'
								/>
								<Stop
									offset='100%'
									stopColor='#F7DFAC'
								/>
							</SvgLinearGradient>
						</Defs>
						<Circle
							cx={16}
							cy={16}
							r={14.8}
							fill='url(#playGoldHalo)'
						/>
						<Circle
							cx={16}
							cy={16}
							r={9.7}
							fill='rgba(255, 245, 222, 0.08)'
						/>
						<Circle
							cx={16}
							cy={16}
							r={10.2}
							fill='none'
							stroke='url(#playGoldRing)'
							strokeWidth={1.6}
						/>
						<Path
							d='M 10.2 9.9 A 8.6 8.6 0 0 1 21.8 9.9'
							fill='none'
							stroke='rgba(255, 252, 244, 0.48)'
							strokeWidth={0.75}
							strokeLinecap='round'
						/>
					</Svg>
				)}
				{debouncedBuffering ? (
					<ActivityIndicator
						size={playButtonSize * 0.6}
						color={playControlTintColor}
					/>
				) : (
					<LottieView
						ref={playPauseLottieRef}
						source={tintedPlayPause}
						style={{ width: '100%', height: '100%' }}
						autoPlay={false}
						speed={2}
						loop={false}
					/>
				)}
			</AnimatedPressable>
			{podcast ? (
				<PodcastSeekButton
					seconds={15}
					size={size}
					customSize={podcastCustomSize}
					onInteraction={onInteraction}
				/>
			) : (
				<AnimatedPressable
					style={[
						{
							width: skipButtonSize,
							height: skipButtonSize,
							justifyContent: 'center',
							alignItems: 'center',
							borderRadius: 99999,
						},
						nextAnimatedStyle,
					]}
					delayLongPress={260}
					pressRetentionOffset={HOLD_SPEED_RETENTION_OFFSET}
					onPressIn={() => {
						suppressNextPressRef.current = null
						nextScale.set(withSpring(0.86, SPRING_SNAPPY))
					}}
					onLongPress={() => startHoldSpeed('next')}
					onPressOut={() => {
						nextScale.set(withSpring(1, SPRING_SNAPPY))
						endHoldSpeed()
					}}
					onPress={() => handleSkipPress('next')}
					testID='player-next'
				>
					<LottieView
						ref={nextLottieRef}
						source={tintedSkipNext}
						style={{ width: '100%', height: '100%' }}
						autoPlay={false}
						speed={2}
						loop={false}
					/>
				</AnimatedPressable>
			)}
		</View>
	)
}

function PodcastSeekButton({
	seconds,
	size,
	customSize,
	onInteraction,
}: {
	seconds: -15 | 15
	size: 'normal' | 'compact'
	customSize?: number
	onInteraction?: () => void
}) {
	const trackId = useCurrentTrackId()
	const duration = useTrackDuration()
	const { colors } = useTheme()
	const animation = useRef<LottieView>(null)
	const compact = size === 'compact'
	const buttonSize = customSize ?? (compact ? 56 : 64)
	const canSeek = !!trackId && Number.isFinite(duration) && duration > 0
	const iconColor = canSeek ? colors.onSurfaceVariant : colors.onSurfaceDisabled
	const source = useMemo(
		() =>
			tintLottieSource(
				seconds < 0 ? rewind15Source : forward15Source,
				iconColor,
			),
		[seconds, iconColor],
	)
	// The 32px animation canvas gives the rotating 24px icon room to move.
	const animationSize =
		customSize !== undefined
			? (customSize * 0.58 * 32) / 24
			: ((compact ? 32 : 36) * 32) / 24
	return (
		<Touchable
			androidRipple={{}}
			style={{
				width: buttonSize,
				height: buttonSize,
				alignItems: 'center',
				justifyContent: 'center',
				borderRadius: buttonSize / 2,
				overflow: 'hidden',
				opacity: canSeek ? 1 : 0.38,
			}}
			testID={seconds < 0 ? 'player-rewind-15' : 'player-forward-15'}
			accessibilityRole='button'
			accessibilityLabel={seconds < 0 ? '后退 15 秒' : '前进 15 秒'}
			accessibilityState={{ disabled: !canSeek }}
			disabled={!canSeek}
			onPress={() => {
				if (!canSeek) return
				animation.current?.reset()
				animation.current?.play(0, 30)
				onInteraction?.()
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				void seekWithinTrack(trackId, seconds, true).catch((error: unknown) => {
					toastAndLogError('跳转失败', error, 'Player.Controls')
				})
			}}
		>
			<LottieView
				ref={animation}
				source={source}
				style={{ width: animationSize, height: animationSize }}
				autoPlay={false}
				loop={false}
			/>
		</Touchable>
	)
}

export function SecondaryPlaybackControls({
	children,
	compact = false,
}: {
	children: React.ReactNode
	compact?: boolean
}) {
	const { width, height } = useWindowDimensions()
	const shortSide = Math.min(width, height)
	const isTablet = shortSide >= 600
	const isLargeTablet = shortSide >= 900
	return (
		<View
			style={[
				styles.secondaryControlsContainer,
				compact && { marginTop: 2 },
				!compact && isTablet && { gap: 48 },
				!compact && isLargeTablet && { gap: 54, marginTop: 18 },
			]}
		>
			{children}
		</View>
	)
}

const styles = StyleSheet.create({
	mainControlsContainer: {
		position: 'relative',
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'visible',
	},
	holdSpeedBadge: {
		position: 'absolute',
		top: -28,
		alignSelf: 'center',
		paddingHorizontal: 10,
		paddingVertical: 3,
		borderRadius: 999,
		zIndex: 10,
	},
	holdSpeedBadgeText: {
		fontWeight: '700',
	},
	secondaryControlsContainer: {
		marginTop: 12,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 32,
	},
})
