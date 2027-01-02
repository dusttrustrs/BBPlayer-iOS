import type { ExtractedPalette } from '@bbplayer/image-theme-colors'
import ImageThemeColors from '@bbplayer/image-theme-colors'
import {
	isNativeSyncedVideoSupported,
	Orpheus,
	useIsPlaying,
} from '@bbplayer/orpheus'
import { Computed, useObserveEffect, useValue } from '@legendapp/state/react'
import { Canvas, LinearGradient, Rect, vec } from '@shopify/react-native-skia'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import {
	memo,
	type ReactNode,
	type RefObject,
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
	clamp,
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
import {
	usePlayerKeyboardShortcuts,
	type TrackSwitchRequest,
} from '@/features/player/hooks/usePlayerKeyboardShortcuts'
import {
	PlayerDragArea,
	usePlayerExpansion,
} from '@/features/player/PlayerExpansion'
import {
	readCachedPalette,
	writeCachedPalette,
} from '@/features/player/playerPaletteCache'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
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
import { resolveCustomBackgroundUri } from '@/lib/theme/customBackground'
import { getTabSavedBackground } from '@/lib/theme/tabBackgroundColor'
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

// 只有这个容器订阅菜单可见性：菜单开关只重渲染容器自身，children 引用不变，播放器内容不会跟着重渲染。
const PlayerContentContainer = memo(function PlayerContentContainer({
	menuVisible,
	children,
}: {
	menuVisible: boolean
	children: ReactNode
}) {
	return (
		<View
			// pointerEvents 为 auto 时这个 View 只参与布局，会被 Fabric 拍平；切到 none 后又要建出原生 View，
			// 子树随之重新挂到新父 View 上，频谱的 Skia 画布和原生歌词视图会因此重建（闪一下、重新定位）。
			// 固定不拍平，打开/关闭菜单只改属性，不动层级
			collapsable={false}
			style={[
				styles.innerContainer,
				{ pointerEvents: menuVisible ? 'none' : 'auto' },
			]}
		>
			{children}
		</View>
	)
})

export const ExpandedPlayer = memo(function ExpandedPlayer({
	isFocused,
	openedViaMorph = false,
	bypassPreventRemoveRef,
}: {
	isFocused: boolean
	openedViaMorph?: boolean
	bypassPreventRemoveRef: RefObject<boolean>
}) {
	const theme = useTheme()
	const colors = theme.colors
	const insets = useSafeAreaInsets()
	const pagerRef = useRef<PagerView>(null)
	const currentTrack = useCurrentTrack()
	const orpheusTrack = usePlayerStore((state) => state.orpheusTrack)
	const chaptersSheetMounted = usePlayerChaptersSheetStore(
		(state) => state.isMounted,
	)
	const {
		contentRef,
		progress,
		isDismissDragging,
		barRectSv,
		currentTrackCover$,
		coverRef$,
		playerTopColor$,
		morphPhase$,
		dismissDragging$,
		scrollX,
	} = usePlayerExpansion()
	const isMorphOpening = useValue(() => morphPhase$.get() === 'opening')
	const isMorphBusy = useValue(
		() => morphPhase$.get() !== 'idle' || dismissDragging$.get(),
	)
	const sharedCurrentTrackCover = useValue(currentTrackCover$)
	const coverRef = useValue(coverRef$)
	const rawCurrentTrackCover =
		currentTrack?.coverUrl ??
		(orpheusTrack?.id === currentTrack?.uniqueKey
			? orpheusTrack?.artwork
			: null)
	const currentTrackCover =
		sharedCurrentTrackCover ??
		resolveBilibiliImageUrl(
			currentTrack
				? resolveTrackCover(currentTrack.uniqueKey, rawCurrentTrackCover)
				: null,
		) ??
		null
	const activeHomeTab = useValue(nowPlayingBarStore$.activeHomeTab)
	const activeTabSavedBg = useAppStore((s) =>
		getTabSavedBackground(s.settings, activeHomeTab),
	)
	const customBgUri = useMemo(
		() => resolveCustomBackgroundUri(activeTabSavedBg),
		[activeTabSavedBg],
	)

	const { width, height } = useWindowDimensions()
	const isLandscape = width > height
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
	const isPlaying = useIsPlaying()
	const [palette, setPalette] = useState<ExtractedPalette | null>(() =>
		currentTrackCover ? (readCachedPalette(currentTrackCover) ?? null) : null,
	)

	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)
	const [menuVisible, setMenuVisible] = useState(false)
	const commentImageViewerVisible = useCommentImageViewerStore(
		(state) => state.visible,
	)
	const commentsOpen = usePlayerCommentsStore((state) => state.isOpen)
	const bvid =
		currentTrack?.source === 'bilibili'
			? currentTrack.bilibiliMetadata.bvid
			: undefined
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
		if (!isFocused) {
			setMenuVisible(false)
		}
	}, [isFocused])

	const [isPreventingBack, setIsPreventingBack] = useState(true)
	const [index, setIndex] = useState(0)
	const indexRef = useRef(index)
	useEffect(() => {
		indexRef.current = index
	}, [index])
	const initialImmersive =
		enableImmersivePlayback &&
		immersivePlaybackMode === 'always' &&
		enableSplitPlayerLayout
	const [isImmersiveActive, setIsImmersiveActive] = useState(initialImmersive)
	const immersiveProgress = useSharedValue(initialImmersive ? 1 : 0)
	const manualImmersiveOverrideRef = useRef(false)
	const hasPlayerOverlayOrLyrics =
		commentImageViewerVisible ||
		menuVisible ||
		commentsOpen ||
		chaptersOpen ||
		queueOpen ||
		isVideoFullscreen ||
		(isVideoMode && isVideoZoomed) ||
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
	const dismissPlayer = useCallback(() => {
		if (!shouldPreventBack || !isPreventingBack) {
			if (router.canGoBack()) {
				router.back()
			}
			return
		}
		forceDismissPendingRef.current = true
		setIsPreventingBack(false)
	}, [isPreventingBack, shouldPreventBack])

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

	const handleDismiss = useCallback(() => {
		if (useCommentImageViewerStore.getState().visible) {
			useCommentImageViewerStore.getState().close()
			return
		}
		if (menuVisible) {
			setMenuVisible(false)
			return
		}
		if (usePlayerVideoStore.getState().isFullscreen) {
			usePlayerVideoStore.getState().setFullscreen(false)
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
		dismissPlayer()
	}, [menuVisible, enableSplitPlayerLayout, index, dismissPlayer])

	const forceDismissPlayer = useCallback(() => {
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
		if (usePlayerVideoStore.getState().isFullscreen) {
			usePlayerVideoStore.getState().setFullscreen(false)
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

	usePreventRemove(
		shouldPreventBack,
		() => {
			if (bypassPreventRemoveRef.current) return
			handleDismiss()
		},
		{ disableIosSwipeBack: true, bypassRef: bypassPreventRemoveRef },
	)

	useEffect(() => {
		if (!isPreventingBack && forceDismissPendingRef.current) {
			forceDismissPendingRef.current = false
			const raf = requestAnimationFrame(() => {
				if (router.canGoBack()) {
					router.back()
				}
			})
			return () => cancelAnimationFrame(raf)
		}
	}, [isPreventingBack])

	useEffect(() => {
		if (!isFocused) return
		registerPlayerForceDismiss(forceDismissPlayer)
		return () => {
			registerPlayerForceDismiss(null)
		}
	}, [isFocused, forceDismissPlayer])

	useEffect(() => {
		const subscription = AppState.addEventListener('change', (nextAppState) => {
			setIsForeground(nextAppState === 'active')
		})

		return () => {
			subscription.remove()
		}
	}, [])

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

	const currentTrackKey = currentTrack?.uniqueKey
	useEffect(() => {
		if (!currentTrackKey) return
		if (usePlayerCommentsStore.getState().isOpen) {
			usePlayerCommentsStore.getState().close()
		}
	}, [currentTrackKey])

	useEffect(() => {
		if (!currentTrackCover) return

		const cached = readCachedPalette(currentTrackCover)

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

				if (result) writeCachedPalette(currentTrackCover, result)
			})
			.catch((e) => {
				if (cancelled) return
				logger.error('提取封面图片主题色失败', e)
				reportErrorToSentry(e, '提取封面图片主题色失败', 'App.Player')
			})
		return () => {
			cancelled = true
		}
	}, [coverRef, currentTrackCover, isForeground])

	const initialTopColor =
		playerTopColor$.peek() ??
		(colorScheme === 'light'
			? (palette?.lightMuted?.hex ?? palette?.muted?.hex)
			: (palette?.darkMuted?.hex ?? palette?.muted?.hex)) ??
		colors.background
	const gradientMainColor = useSharedValue(initialTopColor)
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
		playerTopColor$.set(topColor)
		if (topColor === gradientMainColor.get()) return
		const duration =
			isForeground && isFocused && morphPhase$.peek() === 'idle' ? 400 : 0
		gradientMainColor.set(
			withTiming(topColor, {
				duration,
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
		playerTopColor$,
		morphPhase$,
	])

	const scrimColors = useMemo(() => {
		if (colorScheme !== 'light') {
			return ['rgba(0, 0, 0, 0.4)', 'rgba(0, 0, 0, 0)']
		} else {
			return ['rgba(255, 255, 255, 0.4)', 'rgba(255, 255, 255, 0)']
		}
	}, [colorScheme])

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
	const isAutoImmersiveSurface =
		enableImmersivePlayback &&
		(effectiveSplitMode || index === 1 || (isVideoMode && !isLandscape))
	const isLyricsViewUnobstructed =
		isAutoImmersiveSurface &&
		transition === null &&
		isFocused &&
		isForeground &&
		!menuVisible &&
		!queueOpen &&
		!chaptersOpen &&
		!commentsOpen &&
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
		if (!canUseImmersive) {
			setIsImmersiveActive(false)
		}
	}, [canUseImmersive])

	const prevIndexRef = useRef(index)
	useEffect(() => {
		const prev = prevIndexRef.current
		prevIndexRef.current = index
		if (!effectiveSplitMode && isLandscape) {
			if (prev === 1 && index === 0) {
				setIsImmersiveActive(false)
			} else if (prev === 0 && index === 1) {
				manualImmersiveOverrideRef.current = false
			}
		}
	}, [index, effectiveSplitMode, isLandscape])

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

	// 竖屏原生视频沉浸模式下关闭视频（× 或双击）：同步切到原生歌词页（index=1）并保留沉浸状态，避免退回封面播放页。
	const handleCloseVideo = useCallback(() => {
		const shouldSwitchToNativeLyrics =
			!effectiveSplitMode && !isLandscape && isImmersiveActive
		if (shouldSwitchToNativeLyrics) {
			indexRef.current = 1
			setIndex(1)
			scrollX.set(1)
			pagerRef.current?.setPageWithoutAnimation(1)
			requestAnimationFrame(() => {
				if (indexRef.current === 1) {
					pagerRef.current?.setPageWithoutAnimation(1)
				}
			})
		}
		usePlayerVideoStore.getState().closeVideo()
	}, [effectiveSplitMode, isLandscape, isImmersiveActive, scrollX])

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
		setIsImmersiveActive((prev) => !prev)
	}, [canUseImmersive])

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
	const deferDecorOverlays = openedViaMorph && isMorphOpening
	const suspendVisuals = !isFocused || transition !== null || isMorphBusy

	const canSwipeDismissPlayer =
		isFocused &&
		!isVideoFullscreen &&
		!menuVisible &&
		!queueOpen &&
		!chaptersOpen &&
		!commentsOpen &&
		!commentImageViewerVisible &&
		modalsCount === 0 &&
		!lyricsOffsetOpen &&
		transition === null

	const dismissSheetStyle = useAnimatedStyle(() => {
		if (!isDismissDragging.value) {
			return {
				top: 0,
				bottom: 0,
				left: 0,
				right: 0,
				borderTopLeftRadius: 0,
				borderTopRightRadius: 0,
				borderBottomLeftRadius: 0,
				borderBottomRightRadius: 0,
			}
		}
		const p = clamp(progress.value, 0, 1)
		const remaining = 1 - p
		const rect = barRectSv.value
		const barTop = Math.max(0, height - rect.bottom - rect.barHeight)
		return {
			top: barTop * remaining,
			bottom: rect.bottom * remaining,
			left: rect.left * remaining,
			right: rect.right * remaining,
			borderTopLeftRadius: 24 * remaining,
			borderTopRightRadius: 24 * remaining,
			borderBottomLeftRadius: (rect.floating ? 24 : 0) * remaining,
			borderBottomRightRadius: (rect.floating ? 24 : 0) * remaining,
		}
	})

	const dismissBodyStyle = useAnimatedStyle(() => {
		if (!isDismissDragging.value) {
			return {
				opacity: 1,
				transform: [{ translateX: 0 }, { translateY: 0 }],
			}
		}
		const p = clamp(progress.value, 0, 1)
		const remaining = 1 - p
		const rect = barRectSv.value
		const barTop = Math.max(0, height - rect.bottom - rect.barHeight)
		return {
			opacity: 1,
			transform: [
				{ translateX: -rect.left * remaining },
				{ translateY: -barTop * remaining },
			],
		}
	})

	const dismissChromeFadeStyle = useAnimatedStyle(() => {
		if (!isDismissDragging.value) {
			return { opacity: 1 }
		}
		const p = clamp(progress.value, 0, 1)
		return {
			opacity: clamp((p - 0.14) / 0.34, 0, 1),
		}
	})

	const dismissBarTintStyle = useAnimatedStyle(() => {
		if (!isDismissDragging.value) {
			return { opacity: 0, backgroundColor: barRectSv.value.color }
		}
		const p = clamp(progress.value, 0, 1)
		return {
			opacity: 1 - clamp(p / 0.24, 0, 1),
			backgroundColor: barRectSv.value.color,
		}
	})

	const dragBackdropStyle = useAnimatedStyle(() => ({
		opacity: isDismissDragging.value ? 1 : 0,
	}))

	const scrimBgColor = theme.dark
		? 'rgba(0, 0, 0, 0.38)'
		: 'rgba(255, 255, 255, 0.45)'

	return (
		<PlayerVideoProvider
			track={currentTrack}
			coverUri={currentTrackCover}
			coverRef={coverRef}
		>
			<View style={[styles.fullScreen, { backgroundColor: colors.background }]}>
				<Animated.View
					pointerEvents='none'
					style={[
						StyleSheet.absoluteFill,
						{ backgroundColor: colors.background },
						dragBackdropStyle,
					]}
				>
					{customBgUri && (
						<>
							<Image
								source={{ uri: customBgUri }}
								style={StyleSheet.absoluteFill}
								contentFit='cover'
								cachePolicy='memory-disk'
							/>
							<View
								style={[
									StyleSheet.absoluteFill,
									{ backgroundColor: scrimBgColor },
								]}
							/>
						</>
					)}
				</Animated.View>
				<Animated.View
					style={[
						styles.dismissClipSheet,
						{ backgroundColor: colors.background },
						dismissSheetStyle,
					]}
				>
					<Animated.View
						ref={contentRef}
						collapsable={false}
						style={[{ width, height }, dismissBodyStyle]}
					>
						{isFluidBackground && (
							<FluidBackground
								palette={palette}
								fallbackColor={colors.background}
								colorScheme={colorScheme === 'light' ? 'light' : 'dark'}
								paused={
									!isFocused || !isPlaying || transition !== null || isMorphBusy
								}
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
							active={isFocused && transition === null && !isMorphBusy}
							isDark={colorScheme !== 'light'}
						/>
						{!deferDecorOverlays && (
							<PlayerBackgroundSnowLayer
								active={isFocused && transition === null && !isMorphBusy}
							/>
						)}

						<Animated.View style={[styles.container, dismissChromeFadeStyle]}>
							<PlayerContentContainer menuVisible={menuVisible}>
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
														externalOpenOffsetSignal={externalOpenOffsetSignal}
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
														onCloseVideo={handleCloseVideo}
														coverAnchorRef={normalCoverRef}
														coverHidden={coverHidden}
														immersiveMode={isImmersiveActive}
														immersiveProgress={immersiveProgress}
														headerTopInset={headerTotalTop}
														suppressEntranceAnimation={true}
														suspendVisuals={suspendVisuals}
														canSwipeDismiss={canSwipeDismissPlayer}
														reportExpansionTarget={transition === null}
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
																	onCloseVideo={handleCloseVideo}
																	coverAnchorRef={normalCoverRef}
																	coverHidden={coverHidden}
																	suspendVisuals={suspendVisuals}
																	immersiveMode={isImmersiveActive}
																	immersiveProgress={immersiveProgress}
																	headerTopInset={headerTotalTop}
																	canSwipeDismiss={canSwipeDismissPlayer}
																	reportExpansionTarget={transition === null}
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
												isActive={isFocused}
												externalTrackSwitchSignal={
													transition ? null : externalTrackSwitchSignal
												}
												externalThumbUpBurstSignal={externalThumbUpBurstSignal}
												externalOpenOffsetSignal={externalOpenOffsetSignal}
												onLongPressCover={longPressCoverHandler}
												onDoublePressCover={
													enableSyncedVideo ? handleDoublePressCover : undefined
												}
												isVideoMode={isVideoMode}
												isVideoPaused={isVideoPaused}
												onCloseVideo={handleCloseVideo}
												coverAnchorRef={splitCoverRef}
												coverHidden={coverHidden}
												suppressEntranceAnimation={
													transition !== null ||
													suppressSplitEntrance ||
													openedViaMorph
												}
												headerTopInset={headerTotalTop}
												immersiveMode={isImmersiveActive}
												immersiveProgress={immersiveProgress}
												suspendVisuals={suspendVisuals}
												canSwipeDismiss={canSwipeDismissPlayer}
												reportExpansionTarget={transition === null}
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
									<PlayerDragArea
										enabled={canSwipeDismissPlayer && !isImmersiveActive}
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
									</PlayerDragArea>
								</View>
							</PlayerContentContainer>

							{chaptersSheetMounted && <PlayerChaptersSheet />}
							{!deferDecorOverlays && !isLandscape && !effectiveSplitMode && (
								<PlayerCommentsCard
									bvid={bvid}
									isLandscape={false}
								/>
							)}
							<PlayerFunctionalMenu
								menuVisible={menuVisible}
								setMenuVisible={setMenuVisible}
							/>
						</Animated.View>
						{!deferDecorOverlays && (
							<PlayerForegroundSnowLayer
								active={isFocused && transition === null && !isMorphBusy}
							/>
						)}
						{isVideoMode && isVideoFullscreen && (
							<PlayerFullscreenVideoModal
								active={isFocused && isForeground && transition === null}
								onCloseVideo={handleCloseVideo}
							/>
						)}
					</Animated.View>
					<Animated.View
						pointerEvents='none'
						style={[StyleSheet.absoluteFill, dismissBarTintStyle]}
					/>
				</Animated.View>
			</View>
		</PlayerVideoProvider>
	)
})

const styles = StyleSheet.create({
	fullScreen: {
		flex: 1,
	},
	dismissClipSheet: {
		position: 'absolute',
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

export default ExpandedPlayer
