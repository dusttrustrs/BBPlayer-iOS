import { BootSplashVideoView } from '@bbplayer/native'
import { File, Paths } from 'expo-file-system'
import { Image } from 'expo-image'
import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, useColorScheme, useWindowDimensions } from 'react-native'
import { useHideAnimation, type Manifest } from 'react-native-bootsplash'
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { storage } from '@/utils/mmkv'

const bootSplashManifest =
	require('../../assets/bootsplash/manifest.json') as Manifest
const bootSplashColors = require('../../boot-splash-colors.json') as {
	light: string
	dark: string
}

const logoSource = require('../../assets/bootsplash/logo.png') as number

const FULL_VIDEO_STALL_TIMEOUT_MS = 30_000
const ASYNC_SKIN_LOAD_TIMEOUT_MS = 1_200

interface BootSplashPreloadPayload {
	skinId?: string | null
	video?: string | null
	card?: string | null
}

function relocateSandboxUri(uri: string | null | undefined): string | null {
	if (!uri) return null
	if (/^https?:\/\//.test(uri)) return uri

	const docsMarker = '/Documents/'
	const markerIndex = uri.indexOf(docsMarker)
	if (markerIndex !== -1) {
		const rawRelative = uri.slice(markerIndex + docsMarker.length)
		let decodedRelative = rawRelative
		try {
			decodedRelative = decodeURIComponent(rawRelative)
		} catch {
			// keep raw relative path when not percent-encoded
		}
		try {
			const relocatedFile = new File(Paths.document, decodedRelative)
			if (relocatedFile.exists) {
				return relocatedFile.uri
			}
		} catch {
			// fall back to checking original URI
		}
	}

	try {
		if (new File(uri).exists) {
			return uri
		}
	} catch {
		// file missing or invalid URI
	}
	return null
}

function readBootSplashPreload(activeSkinId: string | null): {
	video: string | null
	card: string | null
} {
	const raw = storage.getString('boot_splash_preload')
	if (!raw) return { video: null, card: null }

	if (raw.startsWith('{')) {
		try {
			const parsed = JSON.parse(raw) as BootSplashPreloadPayload
			if (parsed.skinId && activeSkinId && parsed.skinId !== activeSkinId) {
				return { video: null, card: null }
			}
			return {
				video: relocateSandboxUri(parsed.video),
				card: relocateSandboxUri(parsed.card),
			}
		} catch {
			return { video: null, card: null }
		}
	}

	const pipeIdx = raw.indexOf('|')
	if (pipeIdx === -1) return { video: null, card: null }
	return {
		video: relocateSandboxUri(raw.slice(0, pipeIdx) || null),
		card: relocateSandboxUri(raw.slice(pipeIdx + 1) || null),
	}
}

interface AnimatedBootSplashProps {
	ready: boolean
}

const AnimatedBootSplash = memo(function AnimatedBootSplash({
	ready,
}: AnimatedBootSplashProps) {
	const { height, width } = useWindowDimensions()
	const isDarkMode = useColorScheme() === 'dark'
	const insets = useSafeAreaInsets()
	const activeSkin = useActiveSkin()
	const activeSkinId = useSkinStore((state) => state.activeSkinId)
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const selectedAssetId = useSkinStore(
		(state) => state.selectedSkinBootSplashAssetId,
	)
	const selectedMode = useSkinStore((state) => state.selectedSkinBootSplashMode)
	const playFullAnimation = useSkinStore(
		(state) => state.playFullSkinBootSplashAnimation,
	)
	const bootSplashAsset =
		activeSkin?.bootSplash.items?.find((item) => item.id === selectedAssetId) ??
		activeSkin?.bootSplash.items?.[0] ??
		null

	// 同步 MMKV 预加载并自动迁移 iOS 沙盒容器路径，避免更新/重装后绝对路径失效
	const preloaded = readBootSplashPreload(activeSkinId)

	// 优先保留预加载路径以保证播放中 URI 稳定不重启，缺失时无缝回退至 activeSkin 资产
	const bootSplashVideo = pureWhiteBackground
		? null
		: selectedMode === 'video'
			? (preloaded.video ?? bootSplashAsset?.video ?? null)
			: null
	const bootSplashAssetCard = pureWhiteBackground
		? null
		: (preloaded.card ?? bootSplashAsset?.card ?? null)

	const [visible, setVisible] = useState(true)
	const [introFinished, setIntroFinished] = useState(false)
	const [endedVideoUri, setEndedVideoUri] = useState<string | null>(null)
	const [skinLoadTimedOut, setSkinLoadTimedOut] = useState(false)
	const fadeStartedRef = useRef(false)
	const logoTranslateY = useSharedValue(0)
	const logoScale = useSharedValue(1)
	const mediaOpacity = useSharedValue(0)
	const containerOpacity = useSharedValue(1)

	// 将解析好的皮肤开屏资产持续回写到 MMKV，确保下次冷启动立即生效
	useEffect(() => {
		if (!activeSkinId || !bootSplashAsset) return
		const nextVideo =
			selectedMode === 'video' ? (bootSplashAsset.video ?? null) : null
		const nextCard = bootSplashAsset.card ?? null
		storage.set(
			'boot_splash_preload',
			JSON.stringify({
				skinId: activeSkinId,
				video: nextVideo,
				card: nextCard,
			}),
		)
	}, [
		activeSkinId,
		bootSplashAsset,
		bootSplashAsset?.card,
		bootSplashAsset?.video,
		selectedMode,
	])

	const waitingForAsyncSkinVideo = Boolean(
		!pureWhiteBackground &&
		activeSkinId &&
		selectedMode === 'video' &&
		playFullAnimation &&
		!bootSplashVideo &&
		!activeSkin &&
		!skinLoadTimedOut,
	)

	// 若冷启动时 MMKV 尚未缓存预加载路径，最多等待异步皮肤配置加载完成
	useEffect(() => {
		if (!waitingForAsyncSkinVideo) return
		const timer = setTimeout(
			() => setSkinLoadTimedOut(true),
			ASYNC_SKIN_LOAD_TIMEOUT_MS,
		)
		return () => clearTimeout(timer)
	}, [waitingForAsyncSkinVideo])

	const isCurrentVideoEnded = Boolean(
		bootSplashVideo && endedVideoUri === bootSplashVideo,
	)

	// 完整播放模式下的防卡死兜底（仅在极端解码异常超过 30 秒时强制放行，不提前截断正常开屏动画）
	useEffect(() => {
		if (!playFullAnimation || !bootSplashVideo || isCurrentVideoEnded) return
		const timer = setTimeout(
			() => setEndedVideoUri(bootSplashVideo),
			FULL_VIDEO_STALL_TIMEOUT_MS,
		)
		return () => clearTimeout(timer)
	}, [bootSplashVideo, isCurrentVideoEnded, playFullAnimation])

	const { container, logo } = useHideAnimation({
		manifest: bootSplashManifest,
		logo: logoSource,
		ready: true,
		animate: () => {
			logoTranslateY.set(
				withTiming(height / 2 - insets.bottom - 41, {
					duration: 620,
					easing: Easing.out(Easing.cubic),
				}),
			)
			logoScale.set(
				withTiming(
					0.48,
					{
						duration: 620,
						easing: Easing.out(Easing.cubic),
					},
					(finished) => {
						if (finished) scheduleOnRN(setIntroFinished, true)
					},
				),
			)
			mediaOpacity.set(
				withTiming(1, {
					duration: 420,
					easing: Easing.out(Easing.quad),
				}),
			)
		},
	})

	useEffect(() => {
		if (fadeStartedRef.current) return
		if (!ready || !introFinished) return
		if (waitingForAsyncSkinVideo) return
		if (playFullAnimation && bootSplashVideo && !isCurrentVideoEnded) return

		fadeStartedRef.current = true
		containerOpacity.set(
			withTiming(0, { duration: 280 }, (finished) => {
				if (finished) scheduleOnRN(setVisible, false)
			}),
		)
	}, [
		bootSplashVideo,
		containerOpacity,
		introFinished,
		isCurrentVideoEnded,
		playFullAnimation,
		ready,
		waitingForAsyncSkinVideo,
	])

	const logoStyle = useAnimatedStyle(() => ({
		transform: [
			{ translateY: logoTranslateY.value },
			{ scale: logoScale.value },
		],
	}))

	const mediaStyle = useAnimatedStyle(() => ({
		opacity: mediaOpacity.value,
	}))

	const containerStyle = useAnimatedStyle(() => ({
		opacity: containerOpacity.value,
	}))

	if (!visible) return null

	return (
		<Animated.View
			pointerEvents='none'
			{...container}
			style={[
				container.style,
				styles.container,
				isDarkMode && styles.containerDark,
				pureWhiteBackground && { backgroundColor: '#FFFFFF' },
				containerStyle,
			]}
		>
			<Animated.View style={[styles.mediaContainer, mediaStyle]}>
				{bootSplashAssetCard ? (
					<Image
						source={bootSplashAssetCard}
						style={styles.video}
						contentFit='cover'
						cachePolicy='memory-disk'
					/>
				) : null}
				{bootSplashVideo ? (
					<BootSplashVideoView
						sourceUri={bootSplashVideo}
						style={[
							styles.video,
							{
								width,
								height,
							},
						]}
						contentFit='cover'
						autoPlay
						loop={false}
						muted
						onPlaybackEnd={() => setEndedVideoUri(bootSplashVideo)}
						onPlaybackError={() => setEndedVideoUri(bootSplashVideo)}
					/>
				) : null}
			</Animated.View>
			<Animated.Image
				{...logo}
				style={[logo.style, styles.logo, logoStyle]}
			/>
		</Animated.View>
	)
})

const styles = StyleSheet.create({
	container: {
		...StyleSheet.absoluteFill,
		backgroundColor: bootSplashColors.light,
		zIndex: 9999,
		alignItems: 'center',
		justifyContent: 'center',
	},
	containerDark: {
		backgroundColor: bootSplashColors.dark,
	},
	mediaContainer: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
	},
	video: {
		...StyleSheet.absoluteFill,
	},
	card: {
		width: '72%',
		aspectRatio: 522 / 696,
	},
	logo: {
		position: 'absolute',
		width: 120,
		height: 120,
	},
})

export default AnimatedBootSplash
