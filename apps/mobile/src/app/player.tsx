import type { ExtractedPalette } from '@bbplayer/image-theme-colors'
import ImageThemeColors from '@bbplayer/image-theme-colors'
import {
	isNativeSyncedVideoSupported,
	Orpheus,
	useIsPlaying,
} from '@bbplayer/orpheus'
import { Computed, useObserveEffect } from '@legendapp/state/react'
import { Canvas, LinearGradient, Rect, vec } from '@shopify/react-native-skia'
import { Image, type ImageRef } from 'expo-image'
import { useObserve } from 'expo-observe'
import { router, useIsFocused, useNavigation } from 'expo-router'
import * as ScreenOrientation from 'expo-screen-orientation'
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import {
	AppState,
	Platform,
	StyleSheet,
	useColorScheme,
	useWindowDimensions,
	View,
} from 'react-native'
import PagerView from 'react-native-pager-view'
import { useTheme } from 'react-native-paper'
import Animated, {
	cancelAnimation,
	createAnimatedComponent,
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useDerivedValue,
	useEvent,
	useHandler,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import {
	PlayerBackgroundSnowLayer,
	PlayerForegroundSnowLayer,
} from '@/components/christmas/PlayerDepthSnowOverlay'
import { PlayerCommentsCard } from '@/features/player/components/comments/PlayerCommentsCard'
import Lyrics from '@/features/player/components/lyrics/PlayerLyrics'
import { PodcastSubtitles } from '@/features/player/components/lyrics/PodcastSubtitles'
import { LandscapePlayer } from '@/features/player/components/main/LandscapePlayer'
import { PlayerChaptersSheet } from '@/features/player/components/main/PlayerChaptersSheet'
import {
	type CoverRect,
	PlayerCoverMorphOverlay,
} from '@/features/player/components/main/PlayerCoverMorphOverlay'
import {
	getPlayerHeaderHeight,
	PlayerHeader,
} from '@/features/player/components/main/PlayerHeader'
import PlayerMainTab from '@/features/player/components/main/PlayerMainTab'
import { SplitLyricsPlayer } from '@/features/player/components/main/SplitLyricsPlayer'
import { PlayerFunctionalMenu } from '@/features/player/components/menu/PlayerFunctionalMenu'
import { FluidBackground } from '@/features/player/components/visuals/FluidBackground'
import PlayerChristmasBokeh from '@/features/player/components/visuals/PlayerChristmasBokeh'
import { PlayerFullscreenVideoModal } from '@/features/player/components/visuals/PlayerFullscreenVideoModal'
import { PlayerVideoProvider } from '@/features/player/components/visuals/PlayerVideoContext'
import { PlayerDismissProvider } from '@/features/player/hooks/PlayerDismissContext'
import {
	usePlayerKeyboardShortcuts,
	type TrackSwitchRequest,
} from '@/features/player/hooks/usePlayerKeyboardShortcuts'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import {
	playbackContextStore$,
	playerSliderDragging$,
} from '@/hooks/stores/playbackContextStore'
import { registerPlayerForceDismiss } from '@/hooks/stores/playerDismissRegistry'
import useAppStore from '@/hooks/stores/useAppStore'
import { useCommentImageViewerStore } from '@/hooks/stores/useCommentImageViewerStore'
import { useLyricsOffsetKeyboardStore } from '@/hooks/stores/useLyricsOffsetKeyboardStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerChaptersSheetStore } from '@/hooks/stores/usePlayerChaptersSheetStore'
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerStore } from '@/hooks/stores/usePlayerStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import { enterPlayerOrientationScope } from '@/lib/player/orientation'
import { SQUIRCLE_RADIUS_RATIO } from '@/theme/dimensions'
import * as Haptics from '@/utils/haptics'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'
import log, { reportErrorToSentry } from '@/utils/log'
import toast from '@/utils/toast'

const AnimatedPagerView = createAnimatedComponent(PagerView)

interface PageScrollEvent {
	offset: number
	position: number
}

function usePageScrollHandler(
	handlers: {
		onPageScroll: (e: PageScrollEvent, context: Record<string, unknown>) => void
	},
	dependencies?: unknown[],
) {
	const { context, doDependenciesDiffer } = useHandler(handlers, dependencies)
	const subscribeForEvents = ['onPageScroll']

	return useEvent(
		(event) => {
			'worklet'
			const { onPageScroll } = handlers
			if (onPageScroll && event.eventName.endsWith('onPageScroll')) {
				onPageScroll(event as unknown as PageScrollEvent, context)
			}
		},
		subscribeForEvents,
		doDependenciesDiffer,
	)
}

const logger = log.extend('App.Player')

const PALETTE_CACHE_LIMIT = 8
const paletteCache = new Map<string, ExtractedPalette>()

function readCachedPalette(key: string) {
	if (!key) return undefined

	const cached = paletteCache.get(key)

	if (!cached) return undefined

	// 重新插入，维持 LRU 顺序。
	paletteCache.delete(key)
	paletteCache.set(key, cached)

	return cached
}

function writeCachedPalette(key: string, palette: ExtractedPalette) {
	if (!key) return

	paletteCache.delete(key)
	paletteCache.set(key, palette)

	const oldest = paletteCache.keys().next()

	if (paletteCache.size > PALETTE_CACHE_LIMIT && !oldest.done) {
		paletteCache.delete(oldest.value)
	}
}

export default function PlayerPage() {
	const theme = useTheme()
	const colors = theme.colors
	const insets = useSafeAreaInsets()
	const pagerRef = useRef<PagerView>(null)
	const currentTrack = useCurrentTrack()
	const chaptersSheetMounted = usePlayerChaptersSheetStore(
		(state) => state.isMounted,
	)
	const { markInteractive } = useObserve()

	useEffect(() => {
		markInteractive()
	}, [markInteractive])

	// 进入播放页允许自由旋转；退出时若未开启 iPad 模式则锁回竖屏（expo-screen-orientation）
	useEffect(() => {
		void ScreenOrientation.getOrientationLockAsync().catch(() => void 0)
		return enterPlayerOrientationScope()
	}, [])
	const orpheusTrack = usePlayerStore((state) => state.orpheusTrack)
	const rawCurrentTrackCover =
		currentTrack?.coverUrl ??
		(orpheusTrack?.id === currentTrack?.uniqueKey
			? orpheusTrack?.artwork
			: null)
	const currentTrackCover = resolveBilibiliImageUrl(
		currentTrack
			? resolveTrackCover(currentTrack.uniqueKey, rawCurrentTrackCover)
			: null,
	)
	const [loadedCover, setLoadedCover] = useState<{
		url: string
		ref: ImageRef
	} | null>(null)
	const activeCoverRefHandle = useRef<ImageRef | null>(null)

	useEffect(() => {
		if (!currentTrackCover) {
			const prev = activeCoverRefHandle.current
			activeCoverRefHandle.current = null
			setLoadedCover(null)
			if (prev) {
				queueMicrotask(() => {
					prev.release()
				})
			}
			return
		}

		let cancelled = false
		void Image.loadAsync(currentTrackCover)
			.then((loaded) => {
				if (cancelled) {
					loaded.release()
					return
				}
				const prev = activeCoverRefHandle.current
				activeCoverRefHandle.current = loaded
				setLoadedCover({ url: currentTrackCover, ref: loaded })
				if (prev && prev !== loaded) {
					queueMicrotask(() => {
						prev.release()
					})
				}
			})
			.catch(() => {
				if (cancelled) return
				const prev = activeCoverRefHandle.current
				activeCoverRefHandle.current = null
				setLoadedCover(null)
				if (prev) {
					queueMicrotask(() => {
						prev.release()
					})
				}
			})

		return () => {
			cancelled = true
		}
	}, [currentTrackCover])

	useEffect(() => {
		return () => {
			const prev = activeCoverRefHandle.current
			activeCoverRefHandle.current = null
			prev?.release()
		}
	}, [])

	const coverRef =
		loadedCover && loadedCover.url === currentTrackCover
			? loadedCover.ref
			: null
	const loadedCoverUrl = loadedCover?.url ?? null
	const { width, height } = useWindowDimensions()
	const isLandscape = width > height
	const bvid =
		currentTrack?.source === 'bilibili'
			? currentTrack.bilibiliMetadata.bvid
			: undefined
	const colorScheme = useColorScheme()
	const enableSplitPlayerLayout = useAppStore(
		(state) => state.settings.enableSplitPlayerLayout ?? false,
	)
	const enableLongPressCoverSwitchLayout = useAppStore(
		(state) => state.settings.enableLongPressCoverSwitchLayout ?? true,
	)
	const enableImmersivePlayback = useAppStore(
		(state) => state.settings.enableImmersivePlayback ?? false,
	)
	const immersivePlaybackMode = useAppStore(
		(state) => state.settings.immersivePlaybackMode ?? 'manual',
	)
	const setSettings = useAppStore((state) => state.setSettings)
	// 旧版 md3 / streamer 等存量值也回落到普通渐变。
	const isFluidBackground = useAppStore(
		(state) => state.settings.playerBackgroundStyle === 'fluid',
	)
	const isFocused = useIsFocused()
	const navigation = useNavigation()
	const dismissProgress = useSharedValue(1)
	const isPlaying = useIsPlaying()
	const [palette, setPalette] = useState<ExtractedPalette | null>(null)

	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)
	const [isPreventingBack, setIsPreventingBack] = useState(true)
	const [menuVisible, setMenuVisible] = useState(false)
	const commentImageViewerVisible = useCommentImageViewerStore(
		(state) => state.visible,
	)
	const commentsOpen = usePlayerCommentsStore((state) => state.isOpen)
	const queueOpen = usePlayerQueueSheetStore((state) => state.isOpen)
	const chaptersOpen = usePlayerChaptersSheetStore((state) => state.isOpen)
	const lyricsOffsetOpen = useLyricsOffsetKeyboardStore((state) => state.isOpen)
	const enableSyncedVideo = useAppStore(
		(state) => state.settings.enableSyncedVideo ?? false,
	)
	const isVideoMode = usePlayerVideoStore((state) => state.isVideoMode)
	const isVideoFullscreen = usePlayerVideoStore((state) => state.isFullscreen)
	const isVideoZoomed = usePlayerVideoStore((state) => state.isVideoZoomed)

	useEffect(() => {
		if (
			isVideoMode &&
			(!enableSyncedVideo ||
				(currentTrack && currentTrack.source !== 'bilibili'))
		) {
			usePlayerVideoStore.getState().closeVideo()
		}
	}, [isVideoMode, enableSyncedVideo, currentTrack])

	useEffect(() => {
		return () => {
			usePlayerVideoStore.getState().reset()
		}
	}, [])

	const [index, setIndex] = useState(0)
	const initialImmersive =
		enableImmersivePlayback &&
		immersivePlaybackMode === 'always' &&
		enableSplitPlayerLayout
	const [isImmersiveActive, setIsImmersiveActive] = useState(initialImmersive)
	const immersiveProgress = useSharedValue(initialImmersive ? 1 : 0)
	const manualImmersiveOverrideRef = useRef(false)
	const hasPlayerOverlayOrLyrics =
		isVideoFullscreen ||
		commentImageViewerVisible ||
		menuVisible ||
		commentsOpen ||
		chaptersOpen ||
		queueOpen ||
		(!enableSplitPlayerLayout && index === 1)
	const shouldPreventBack =
		Platform.OS === 'ios'
			? isPreventingBack && hasPlayerOverlayOrLyrics
			: isPreventingBack
	const suppressDesktopLyrics =
		isFocused && isForeground && (enableSplitPlayerLayout || index === 1)

	useEffect(() => {
		if (Platform.OS !== 'android') return
		void Orpheus.setDesktopLyricsSuppressed(suppressDesktopLyrics).catch(
			(e) => {
				logger.error('更新桌面歌词临时隐藏状态失败', e)
			},
		)
	}, [suppressDesktopLyrics])

	useEffect(() => {
		return () => {
			if (Platform.OS !== 'android') return
			void Orpheus.setDesktopLyricsSuppressed(false).catch((e) => {
				logger.error('恢复桌面歌词显示失败', e)
			})
		}
	}, [])

	const forceDismissPendingRef = useRef(false)
	const swipeDismissPendingRef = useRef(false)
	const dismissPlayer = () => {
		if (!shouldPreventBack || !isPreventingBack) {
			if (router.canGoBack()) {
				router.back()
			}
			return
		}
		forceDismissPendingRef.current = true
		setIsPreventingBack(false)
	}

	const completeSwipeDismiss = useCallback(() => {
		usePlayerVideoStore.getState().reset()
		const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
		if (offsetCtrl.isOpen && offsetCtrl.confirmAndClose) {
			offsetCtrl.confirmAndClose()
		}
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
		if (usePlayerChaptersSheetStore.getState().isOpen) {
			void usePlayerChaptersSheetStore.getState().close()
		}
		if (usePlayerQueueSheetStore.getState().isOpen) {
			void usePlayerQueueSheetStore.getState().close()
		}
		setMenuVisible(false)
		navigation.setOptions({ animation: 'none' })
		if (!shouldPreventBack || !isPreventingBack) {
			if (router.canGoBack()) {
				router.back()
			}
			return
		}
		swipeDismissPendingRef.current = true
		setIsPreventingBack(false)
	}, [isPreventingBack, navigation, shouldPreventBack])

	useObserveEffect(() => {
		if (
			playbackContextStore$.ready.get() &&
			!playbackContextStore$.context.sessionId.get()
		) {
			void usePlayerChaptersSheetStore.getState().close()
			void usePlayerQueueSheetStore.getState().close()
			setIsPreventingBack(false)
		}
	})

	useObserveEffect(() => {
		if (playbackContextStore$.context.mode.get() !== 'podcast')
			void usePlayerChaptersSheetStore.getState().close()
	})

	useEffect(() => {
		const { ready, context } = playbackContextStore$.peek()
		if (!isPreventingBack && ready && context === null) {
			const raf = requestAnimationFrame(() => {
				if (router.canGoBack()) router.back()
				else router.replace('/')
			})
			return () => cancelAnimationFrame(raf)
		}
	}, [isPreventingBack])

	const handleDismiss = () => {
		if (usePlayerVideoStore.getState().isFullscreen) {
			usePlayerVideoStore.getState().setFullscreen(false)
			return
		}
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
			return
		}
		if (!enableSplitPlayerLayout && index === 1) {
			pagerRef.current?.setPage(0)
			return
		}
		dismissPlayer()
	}

	const forceDismissPlayer = useCallback(() => {
		usePlayerVideoStore.getState().reset()
		const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
		if (offsetCtrl.isOpen && offsetCtrl.confirmAndClose) {
			offsetCtrl.confirmAndClose()
		}
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
		if (usePlayerChaptersSheetStore.getState().isOpen) {
			void usePlayerChaptersSheetStore.getState().close()
		}
		if (usePlayerQueueSheetStore.getState().isOpen) {
			void usePlayerQueueSheetStore.getState().close()
		}
		setMenuVisible(false)
		if (!shouldPreventBack || !isPreventingBack) {
			if (router.canGoBack()) {
				router.back()
			}
			return
		}
		forceDismissPendingRef.current = true
		setIsPreventingBack(false)
	}, [isPreventingBack, shouldPreventBack])

	useEffect(() => {
		const subscription = AppState.addEventListener('change', (nextAppState) => {
			setIsForeground(nextAppState === 'active')
		})

		return () => {
			subscription.remove()
		}
	}, [])

	const scrollX = useSharedValue(0)
	const indexRef = useRef(index)
	useEffect(() => {
		indexRef.current = index
	}, [index])

	useEffect(() => {
		if (enableSplitPlayerLayout) {
			setIndex(0)
			scrollX.set(0)
		}
	}, [enableSplitPlayerLayout, scrollX])

	useEffect(() => {
		if (enableSplitPlayerLayout) return
		const targetPage = indexRef.current
		scrollX.set(targetPage)
		if (targetPage > 0) {
			const raf = requestAnimationFrame(() => {
				pagerRef.current?.setPageWithoutAnimation(targetPage)
			})
			return () => cancelAnimationFrame(raf)
		}
	}, [isLandscape, enableSplitPlayerLayout, scrollX])

	useObserveEffect(() => {
		if (playbackContextStore$.context.mode.get() === 'podcast') {
			pagerRef.current?.setPageWithoutAnimation(0)
			setIndex(0)
			scrollX.set(0)
		}
	})

	const [externalOpenOffsetSignal, setExternalOpenOffsetSignal] = useState(0)
	const trackSwitchSeqRef = useRef(0)
	const [externalTrackSwitchSignal, setExternalTrackSwitchSignal] =
		useState<TrackSwitchRequest | null>(null)
	const [externalThumbUpBurstSignal, setExternalThumbUpBurstSignal] =
		useState(0)
	const [transition, setTransition] = useState<{
		from: 'normal' | 'split'
		to: 'normal' | 'split'
		fromRect: CoverRect
		toRect: CoverRect | null
	} | null>(null)
	const modalsCount = useModalStore((state) => state.modals.length)

	const jumpTo = useCallback((key: string) => {
		const targetIndex = key === 'lyrics' ? 1 : 0
		setIndex(targetIndex)
		pagerRef.current?.setPage(targetIndex)
	}, [])

	const handleKeyboardTrackSwitch = useCallback(
		(direction: 'prev' | 'next') => {
			trackSwitchSeqRef.current += 1
			setExternalTrackSwitchSignal({
				direction,
				seq: trackSwitchSeqRef.current,
			})
		},
		[],
	)

	const handleKeyboardThumbUpBurst = useCallback(() => {
		setExternalThumbUpBurstSignal((count) => count + 1)
	}, [])

	const handleKeyboardToggleLyricsOffset = useCallback(() => {
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
		if (!enableSplitPlayerLayout && index !== 1) {
			jumpTo('lyrics')
		}
		setExternalOpenOffsetSignal((count) => count + 1)
	}, [enableSplitPlayerLayout, index, jumpTo])

	useEffect(() => {
		if (!loadedCoverUrl) return

		const cached = readCachedPalette(loadedCoverUrl)

		if (cached) {
			setPalette(cached)

			return
		}

		if (!coverRef || !isForeground) return

		let cancelled = false
		// 加载新封面时保留当前配色；新结果到达后由对应背景做过渡。
		ImageThemeColors.extractThemeColorAsync(coverRef)
			.then((result) => {
				if (cancelled) return

				setPalette(result ?? null)

				if (result) writeCachedPalette(loadedCoverUrl, result)
			})
			.catch((e) => {
				if (cancelled) return
				logger.error('提取封面图片主题色失败', e)
				reportErrorToSentry(e, '提取封面图片主题色失败', 'App.Player')
			})
		return () => {
			cancelled = true
		}
	}, [coverRef, loadedCoverUrl, isForeground])

	const gradientMainColor = useSharedValue(colors.background)
	const gradientColors = useDerivedValue(() => [
		gradientMainColor.value,
		colors.background,
	])
	useEffect(() => {
		if (isFluidBackground) return
		const topColor =
			colorScheme === 'light'
				? (palette?.lightMuted?.hex ?? palette?.muted?.hex ?? colors.background)
				: (palette?.darkMuted?.hex ?? palette?.muted?.hex ?? colors.background)
		gradientMainColor.set(
			withTiming(topColor, {
				duration: isForeground && isFocused ? 400 : 0,
				easing: Easing.out(Easing.quad),
			}),
		)
		return () => cancelAnimation(gradientMainColor)
	}, [
		palette,
		colorScheme,
		colors.background,
		isFluidBackground,
		isForeground,
		isFocused,
		gradientMainColor,
	])

	const scrimColors = useMemo(() => {
		if (colorScheme !== 'light') {
			return ['rgba(0, 0, 0, 0.4)', 'rgba(0, 0, 0, 0)']
		} else {
			return ['rgba(255, 255, 255, 0.4)', 'rgba(255, 255, 255, 0)']
		}
	}, [colorScheme])

	usePreventRemove(
		shouldPreventBack,
		() => {
			if (useCommentImageViewerStore.getState().visible) {
				useCommentImageViewerStore.getState().close()
				return
			}

			if (menuVisible) {
				setMenuVisible(false)
				return
			}

			if (usePlayerCommentsStore.getState().isOpen) {
				usePlayerCommentsStore.getState().close()
				return
			}

			if (usePlayerChaptersSheetStore.getState().isOpen) {
				void usePlayerChaptersSheetStore.getState().close()
				return
			}

			if (usePlayerQueueSheetStore.getState().isOpen) {
				void usePlayerQueueSheetStore.getState().close()
				return
			}
			if (!enableSplitPlayerLayout && index === 1) {
				pagerRef.current?.setPage(0)
				return
			}
			handleDismiss()
		},
		{ disableIosSwipeBack: true },
	)

	useEffect(() => {
		if (
			!isPreventingBack &&
			(forceDismissPendingRef.current || swipeDismissPendingRef.current)
		) {
			const isSwipe = swipeDismissPendingRef.current
			forceDismissPendingRef.current = false
			swipeDismissPendingRef.current = false
			if (isSwipe) {
				navigation.setOptions({ animation: 'none' })
			}
			const raf = requestAnimationFrame(() => {
				if (router.canGoBack()) {
					router.back()
				}
			})
			return () => cancelAnimationFrame(raf)
		}
	}, [isPreventingBack, navigation])

	useEffect(() => {
		registerPlayerForceDismiss(forceDismissPlayer)
		return () => registerPlayerForceDismiss(null)
	}, [forceDismissPlayer])

	const scrimEndVec = vec(0, height * 0.5)

	const pageScrollHandler = usePageScrollHandler({
		onPageScroll: (e) => {
			'worklet'
			scrollX.set(e.offset + e.position)
		},
	})

	const stageContainerRef = useRef<View | null>(null)
	const normalCoverRef = useRef<View | null>(null)
	const splitCoverRef = useRef<View | null>(null)
	const [suppressSplitEntrance, setSuppressSplitEntrance] = useState(false)
	const transitionProgress = useSharedValue(0)
	const transitionDirSV = useSharedValue(0)

	const measureCoverRelativeToStage = useCallback(
		async (
			targetRef: { current: View | null },
			mode: 'normal' | 'split',
		): Promise<CoverRect | null> => {
			const stageNode = stageContainerRef.current
			const targetNode = targetRef.current
			if (!stageNode || !targetNode) return null

			const measureBox = (node: View) =>
				new Promise<{
					x: number
					y: number
					width: number
					height: number
				} | null>((resolve) => {
					node.measureInWindow((x, y, w, h) => {
						if (w > 0 && h > 0) {
							resolve({ x, y, width: w, height: h })
						} else {
							resolve(null)
						}
					})
				})

			const [stageBox, coverBox] = await Promise.all([
				measureBox(stageNode),
				measureBox(targetNode),
			])
			if (!stageBox || !coverBox) return null

			const isPodcast = playbackContextStore$.context.mode.peek() === 'podcast'
			const borderRadius =
				isPodcast && mode === 'normal'
					? coverBox.width * SQUIRCLE_RADIUS_RATIO
					: coverBox.width / 2

			return {
				x: coverBox.x - stageBox.x,
				y: coverBox.y - stageBox.y,
				width: coverBox.width,
				height: coverBox.height,
				borderRadius,
			}
		},
		[],
	)

	const finishLayoutTransition = useCallback(
		(toMode: 'normal' | 'split') => {
			setExternalTrackSwitchSignal(null)
			setSettings({ enableSplitPlayerLayout: toMode === 'split' })
			setTransition(null)
			requestAnimationFrame(() => {
				setSuppressSplitEntrance(false)
			})
		},
		[setSettings],
	)

	useLayoutEffect(() => {
		if (transition === null) {
			transitionDirSV.set(0)
			transitionProgress.set(0)
		}
	}, [transition, transitionDirSV, transitionProgress])

	const triggerTogglePlayerLayout = useCallback(async () => {
		if (transition !== null || !currentTrack) {
			return
		}
		setExternalTrackSwitchSignal(null)
		setIsImmersiveActive(false)
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)

		const fromMode: 'normal' | 'split' = enableSplitPlayerLayout
			? 'split'
			: 'normal'
		const toMode: 'normal' | 'split' = enableSplitPlayerLayout
			? 'normal'
			: 'split'

		if (
			isVideoMode ||
			(fromMode === 'normal' && !isLandscape && indexRef.current !== 0)
		) {
			finishLayoutTransition(toMode)
			return
		}

		if (toMode === 'split') {
			setSuppressSplitEntrance(true)
		}

		const fromRect = await measureCoverRelativeToStage(
			fromMode === 'split' ? splitCoverRef : normalCoverRef,
			fromMode,
		)
		if (!fromRect) {
			finishLayoutTransition(toMode)
			return
		}

		transitionProgress.set(0)
		transitionDirSV.set(toMode === 'split' ? 1 : -1)
		setTransition({
			from: fromMode,
			to: toMode,
			fromRect,
			toRect: null,
		})
	}, [
		transition,
		currentTrack,
		enableSplitPlayerLayout,
		isVideoMode,
		isLandscape,
		measureCoverRelativeToStage,
		finishLayoutTransition,
		transitionProgress,
		transitionDirSV,
	])

	const handleLongPressCover = useCallback(async () => {
		if (!enableLongPressCoverSwitchLayout) {
			return
		}
		await triggerTogglePlayerLayout()
	}, [enableLongPressCoverSwitchLayout, triggerTogglePlayerLayout])

	const handleDoublePressCover = useCallback(() => {
		if (!currentTrack) return
		if (currentTrack.source !== 'bilibili') {
			void Haptics.performHaptics(Haptics.AndroidHaptics.Reject)
			toast.info('当前本地曲目无对应 B 站视频')
			return
		}
		if (!isNativeSyncedVideoSupported) {
			toast.info('当前平台暂不支持 MV 模式')
			return
		}
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		usePlayerVideoStore.getState().toggleVideo()
	}, [currentTrack])

	// Phase 2: 挂载目标布局并测量目标封面矩形（最多重试 6 帧以兜底冷挂载）
	useEffect(() => {
		if (!transition || transition.toRect) return
		let cancelled = false
		let rafId = 0

		const attemptMeasure = (attemptsLeft: number) => {
			rafId = requestAnimationFrame(() => {
				if (cancelled) return
				void measureCoverRelativeToStage(
					transition.to === 'split' ? splitCoverRef : normalCoverRef,
					transition.to,
				).then((toRect) => {
					if (cancelled) return
					if (!toRect) {
						if (attemptsLeft > 0) {
							attemptMeasure(attemptsLeft - 1)
						} else {
							finishLayoutTransition(transition.to)
						}
						return
					}
					setTransition((prev) =>
						prev && !prev.toRect ? { ...prev, toRect } : prev,
					)
				})
			})
		}

		rafId = requestAnimationFrame(() => {
			if (cancelled) return
			attemptMeasure(6)
		})

		return () => {
			cancelled = true
			cancelAnimationFrame(rafId)
		}
	}, [transition, measureCoverRelativeToStage, finishLayoutTransition])

	// Phase 3: 等待遮罩层在 t=0 提交完成并避开首帧布局尖峰后再启动飞跃插值
	useEffect(() => {
		if (!transition?.toRect) return
		const targetTo = transition.to
		const rafId = requestAnimationFrame(() => {
			transitionProgress.set(
				withTiming(
					1,
					{ duration: 380, easing: Easing.bezier(0.25, 0.9, 0.25, 1) },
					(finished) => {
						if (finished) {
							scheduleOnRN(finishLayoutTransition, targetTo)
						}
					},
				),
			)
		})

		return () => {
			cancelAnimationFrame(rafId)
		}
	}, [transition, transitionProgress, finishLayoutTransition])

	useEffect(() => {
		if (!transition) return
		const targetTo = transition.to
		const safetyTimer = setTimeout(() => {
			cancelAnimation(transitionProgress)
			finishLayoutTransition(targetTo)
		}, 1200)
		return () => clearTimeout(safetyTimer)
	}, [transition, transitionProgress, finishLayoutTransition])

	const normalLayerStyle = useAnimatedStyle(() => {
		const dir = transitionDirSV.value
		if (dir === 0) {
			return { opacity: 1 }
		}
		if (dir === 1) {
			return {
				opacity: interpolate(
					transitionProgress.value,
					[0, 0.42],
					[1, 0],
					Extrapolation.CLAMP,
				),
			}
		}
		return {
			opacity: interpolate(
				transitionProgress.value,
				[0.34, 1],
				[0, 1],
				Extrapolation.CLAMP,
			),
		}
	})

	const splitLayerStyle = useAnimatedStyle(() => {
		const dir = transitionDirSV.value
		if (dir === 0) {
			return { opacity: 1 }
		}
		if (dir === 1) {
			return {
				opacity: interpolate(
					transitionProgress.value,
					[0.34, 1],
					[0, 1],
					Extrapolation.CLAMP,
				),
			}
		}
		return {
			opacity: interpolate(
				transitionProgress.value,
				[0, 0.42],
				[1, 0],
				Extrapolation.CLAMP,
			),
		}
	})

	const effectiveSplitMode = transition
		? transition.to === 'split'
		: enableSplitPlayerLayout
	const canUseImmersive =
		enableImmersivePlayback &&
		(effectiveSplitMode || index === 1 || isVideoMode)
	const isInLyricsView = canUseImmersive && transition === null
	const isLyricsViewUnobstructed =
		isInLyricsView &&
		isFocused &&
		isForeground &&
		!commentsOpen &&
		!menuVisible &&
		!queueOpen &&
		!chaptersOpen &&
		!commentImageViewerVisible &&
		modalsCount === 0 &&
		!lyricsOffsetOpen

	useEffect(() => {
		if (!isInLyricsView) {
			manualImmersiveOverrideRef.current = false
			setIsImmersiveActive(false)
		}
	}, [isInLyricsView])

	useEffect(() => {
		if (!canUseImmersive || commentsOpen) {
			setIsImmersiveActive(false)
		}
	}, [canUseImmersive, commentsOpen])

	useEffect(() => {
		if (
			!effectiveSplitMode &&
			!isLandscape &&
			isVideoMode &&
			isImmersiveActive &&
			index !== 0
		) {
			jumpTo('main')
		}
	}, [
		effectiveSplitMode,
		isLandscape,
		isVideoMode,
		isImmersiveActive,
		index,
		jumpTo,
	])

	useEffect(() => {
		if (
			!isLyricsViewUnobstructed ||
			manualImmersiveOverrideRef.current ||
			immersivePlaybackMode === 'manual'
		) {
			return
		}
		if (immersivePlaybackMode === 'always') {
			setIsImmersiveActive(true)
			return
		}
		if (isImmersiveActive) return
		const timer = setTimeout(() => {
			setIsImmersiveActive(true)
		}, 3000)
		return () => clearTimeout(timer)
	}, [isLyricsViewUnobstructed, immersivePlaybackMode, isImmersiveActive])

	useEffect(() => {
		immersiveProgress.set(
			withTiming(isImmersiveActive ? 1 : 0, {
				duration: 300,
				easing: Easing.out(Easing.cubic),
			}),
		)
	}, [isImmersiveActive, immersiveProgress])

	const handleToggleImmersive = useCallback(() => {
		if (!canUseImmersive) return
		manualImmersiveOverrideRef.current = true
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (!isImmersiveActive && usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
		setIsImmersiveActive((prev) => !prev)
	}, [canUseImmersive, isImmersiveActive])

	const handleKeyboardTogglePlayerLayout = useCallback(() => {
		void triggerTogglePlayerLayout()
	}, [triggerTogglePlayerLayout])

	const handleKeyboardToggleImmersive = useCallback(() => {
		if (canUseImmersive) {
			handleToggleImmersive()
			return
		}
		if (!enableImmersivePlayback) {
			setSettings({ enableImmersivePlayback: true })
		}
		if (!effectiveSplitMode && indexRef.current !== 1) {
			jumpTo('lyrics')
		}
		manualImmersiveOverrideRef.current = true
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
		setIsImmersiveActive(true)
	}, [
		effectiveSplitMode,
		canUseImmersive,
		handleToggleImmersive,
		enableImmersivePlayback,
		setSettings,
		jumpTo,
	])

	usePlayerKeyboardShortcuts({
		enabled:
			isFocused &&
			isForeground &&
			!menuVisible &&
			modalsCount === 0 &&
			transition === null,
		onRequestTrackSwitch: handleKeyboardTrackSwitch,
		onThumbUpBurst: handleKeyboardThumbUpBurst,
		onToggleLyricsOffset: handleKeyboardToggleLyricsOffset,
		onTogglePlayerLayout: handleKeyboardTogglePlayerLayout,
		onToggleImmersive: handleKeyboardToggleImmersive,
	})

	const shortSide = Math.min(width, height)
	const headerTotalTop = insets.top + getPlayerHeaderHeight(shortSide)

	const showNormal = !enableSplitPlayerLayout || transition !== null
	const showSplit = enableSplitPlayerLayout || transition !== null
	const coverHidden = Boolean(transition?.toRect)
	const longPressCoverHandler = enableLongPressCoverSwitchLayout
		? () => {
				void handleLongPressCover()
			}
		: undefined

	const isVideoPaused =
		!isFocused || !isForeground || isVideoFullscreen || transition !== null

	const canSwipeDismissPlayer =
		isFocused &&
		!isVideoFullscreen &&
		!commentsOpen &&
		!menuVisible &&
		!queueOpen &&
		!chaptersOpen &&
		!commentImageViewerVisible &&
		modalsCount === 0 &&
		!lyricsOffsetOpen &&
		transition === null

	const dismissBackdropStyle = useAnimatedStyle(() => {
		const progress = Math.max(0, Math.min(1, dismissProgress.value))
		return {
			opacity: progress * 0.48,
		}
	})

	const dismissSheetStyle = useAnimatedStyle(() => {
		const progress = Math.max(0, Math.min(1, dismissProgress.value))
		return {
			borderRadius: (1 - progress) * 24,
			transform: [
				{ translateY: (1 - progress) * height },
				{ scale: 0.94 + 0.06 * progress },
			],
		}
	})

	return (
		<PlayerDismissProvider
			dismissProgress={dismissProgress}
			enabled={canSwipeDismissPlayer}
			onSwipeDismissComplete={completeSwipeDismiss}
		>
			<PlayerVideoProvider
				track={currentTrack}
				coverUri={currentTrackCover ?? null}
				coverRef={coverRef}
			>
				<View style={styles.fullScreen}>
					<Animated.View
						pointerEvents='none'
						style={[
							StyleSheet.absoluteFill,
							styles.dismissBackdrop,
							dismissBackdropStyle,
						]}
					/>
					<Animated.View
						style={[
							styles.fullScreen,
							styles.dismissSheet,
							{ backgroundColor: colors.background },
							dismissSheetStyle,
						]}
					>
						<View style={styles.fullScreen}>
							{isFluidBackground && (
								<FluidBackground
									palette={palette}
									fallbackColor={colors.background}
									colorScheme={colorScheme === 'light' ? 'light' : 'dark'}
									paused={!isFocused || !isPlaying || transition !== null}
								/>
							)}
							<Canvas
								style={StyleSheet.absoluteFill}
								pointerEvents='none'
							>
								{!isFluidBackground && (
									<Rect
										x={0}
										y={0}
										width={width}
										height={height}
									>
										<LinearGradient
											start={vec(0, 0)}
											end={vec(0, height)}
											colors={gradientColors}
										/>
									</Rect>
								)}
								<Rect
									x={0}
									y={0}
									width={width}
									height={height}
								>
									<LinearGradient
										start={vec(0, 0)}
										end={scrimEndVec}
										colors={scrimColors}
									/>
								</Rect>
							</Canvas>
							<PlayerChristmasBokeh
								width={width}
								height={height}
								active={isFocused && transition === null}
								isDark={colorScheme !== 'light'}
							/>
							<PlayerBackgroundSnowLayer
								active={isFocused && transition === null}
							/>

							<View style={styles.container}>
								<View
									collapsable={false}
									style={[
										styles.innerContainer,
										{ pointerEvents: menuVisible ? 'none' : 'auto' },
									]}
								>
									<View
										ref={stageContainerRef}
										collapsable={false}
										style={styles.stageContainer}
									>
										{showNormal && (
											<Animated.View
												style={[styles.layoutLayer, normalLayerStyle]}
												pointerEvents={transition ? 'none' : 'auto'}
											>
												{width > height ? (
													<View style={styles.tabView}>
														<LandscapePlayer
															pagerRef={pagerRef}
															index={index}
															setIndex={setIndex}
															jumpTo={jumpTo}
															imageRef={coverRef}
															onPageScroll={pageScrollHandler}
															externalOpenOffsetSignal={
																externalOpenOffsetSignal
															}
															externalTrackSwitchSignal={
																transition ? null : externalTrackSwitchSignal
															}
															externalThumbUpBurstSignal={
																externalThumbUpBurstSignal
															}
															onLongPressCover={longPressCoverHandler}
															onDoublePressCover={
																enableSyncedVideo
																	? handleDoublePressCover
																	: undefined
															}
															isVideoMode={isVideoMode}
															isVideoPaused={isVideoPaused}
															coverAnchorRef={normalCoverRef}
															coverHidden={coverHidden}
															immersiveMode={isImmersiveActive}
															immersiveProgress={immersiveProgress}
															headerTopInset={headerTotalTop}
															suppressEntranceAnimation={transition !== null}
															suspendVisuals={transition !== null}
														/>
													</View>
												) : (
													<Computed>
														<AnimatedPagerView
															key={
																playbackContextStore$.context.mode.get() ===
																'podcast'
																	? 'podcast'
																	: 'music'
															}
															scrollEnabled={
																!playerSliderDragging$.get() &&
																!(isVideoMode && isImmersiveActive) &&
																!(isVideoMode && isVideoZoomed)
															}
															ref={pagerRef}
															style={styles.tabView}
															initialPage={index}
															onPageScroll={pageScrollHandler}
															onPageSelected={(e) =>
																setIndex(e.nativeEvent.position)
															}
														>
															{[
																<View
																	key='main'
																	style={styles.tabView}
																>
																	<PlayerMainTab
																		jumpTo={jumpTo}
																		imageRef={coverRef}
																		onPresent={() => {}}
																		externalTrackSwitchSignal={
																			transition
																				? null
																				: externalTrackSwitchSignal
																		}
																		externalThumbUpBurstSignal={
																			externalThumbUpBurstSignal
																		}
																		onLongPressCover={longPressCoverHandler}
																		onDoublePressCover={
																			enableSyncedVideo
																				? handleDoublePressCover
																				: undefined
																		}
																		isVideoMode={isVideoMode}
																		isVideoPaused={isVideoPaused}
																		coverAnchorRef={normalCoverRef}
																		coverHidden={coverHidden}
																		suspendVisuals={transition !== null}
																		immersiveMode={isImmersiveActive}
																		immersiveProgress={immersiveProgress}
																		headerTopInset={headerTotalTop}
																	/>
																</View>,
																<View
																	key='lyrics'
																	style={styles.tabView}
																>
																	{playbackContextStore$.context.mode.get() ===
																	'podcast' ? (
																		<PodcastSubtitles
																			active={index === 1 && isFocused}
																			topInset={headerTotalTop}
																			immersiveMode={isImmersiveActive}
																			immersiveProgress={immersiveProgress}
																		/>
																	) : (
																		<Lyrics
																			currentIndex={index}
																			onPressBackground={() => jumpTo('main')}
																			externalOpenOffsetSignal={
																				externalOpenOffsetSignal
																			}
																			topInset={headerTotalTop}
																			immersiveMode={isImmersiveActive}
																			immersiveProgress={immersiveProgress}
																		/>
																	)}
																</View>,
															]}
														</AnimatedPagerView>
													</Computed>
												)}
											</Animated.View>
										)}
										{showSplit && (
											<Animated.View
												style={[styles.layoutLayer, splitLayerStyle]}
												pointerEvents={transition ? 'none' : 'auto'}
											>
												<SplitLyricsPlayer
													imageRef={coverRef}
													isFocused={isFocused}
													externalTrackSwitchSignal={
														transition ? null : externalTrackSwitchSignal
													}
													externalThumbUpBurstSignal={
														externalThumbUpBurstSignal
													}
													externalOpenOffsetSignal={externalOpenOffsetSignal}
													onLongPressCover={longPressCoverHandler}
													onDoublePressCover={
														enableSyncedVideo
															? handleDoublePressCover
															: undefined
													}
													isVideoMode={isVideoMode}
													isVideoPaused={isVideoPaused}
													coverAnchorRef={splitCoverRef}
													coverHidden={coverHidden}
													suppressEntranceAnimation={
														transition !== null || suppressSplitEntrance
													}
													headerTopInset={headerTotalTop}
													immersiveMode={isImmersiveActive}
													immersiveProgress={immersiveProgress}
													suspendVisuals={transition !== null}
												/>
											</Animated.View>
										)}
										{transition?.toRect && (
											<PlayerCoverMorphOverlay
												fromRect={transition.fromRect}
												toRect={transition.toRect}
												progress={transitionProgress}
												coverUri={currentTrackCover}
												coverRef={coverRef}
												fallbackTitle={currentTrack?.title ?? ''}
											/>
										)}
									</View>

									<View
										pointerEvents='box-none'
										style={[styles.headerOverlay, { top: insets.top }]}
									>
										<Computed>
											<PlayerHeader
												onMorePress={() => setMenuVisible(true)}
												onBack={handleDismiss}
												index={effectiveSplitMode ? 0 : index}
												scrollX={effectiveSplitMode ? undefined : scrollX}
												showImmersiveToggle={canUseImmersive}
												isImmersiveActive={isImmersiveActive}
												onToggleImmersive={handleToggleImmersive}
												immersiveProgress={immersiveProgress}
											/>
										</Computed>
									</View>
								</View>

								{chaptersSheetMounted && <PlayerChaptersSheet />}
								{!isLandscape && !effectiveSplitMode && (
									<PlayerCommentsCard
										bvid={bvid}
										isLandscape={false}
									/>
								)}
								<PlayerFunctionalMenu
									menuVisible={menuVisible}
									setMenuVisible={setMenuVisible}
								/>
							</View>
							<PlayerForegroundSnowLayer
								active={isFocused && transition === null}
							/>
							{isVideoMode && isVideoFullscreen && (
								<PlayerFullscreenVideoModal
									active={isFocused && isForeground && transition === null}
								/>
							)}
						</View>
					</Animated.View>
				</View>
			</PlayerVideoProvider>
		</PlayerDismissProvider>
	)
}

const styles = StyleSheet.create({
	fullScreen: {
		flex: 1,
	},
	dismissBackdrop: {
		backgroundColor: '#000',
	},
	dismissSheet: {
		overflow: 'hidden',
	},
	container: {
		flex: 1,
	},
	innerContainer: {
		flex: 1,
		position: 'relative',
	},
	headerOverlay: {
		position: 'absolute',
		left: 0,
		right: 0,
		zIndex: 30,
	},
	stageContainer: {
		flex: 1,
		position: 'relative',
	},
	layoutLayer: {
		position: 'absolute',
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
	},
	tabView: {
		flex: 1,
	},
})
