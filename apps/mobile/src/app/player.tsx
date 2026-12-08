import type { ExtractedPalette } from '@bbplayer/image-theme-colors'
import ImageThemeColors from '@bbplayer/image-theme-colors'
import { Orpheus, useIsPlaying } from '@bbplayer/orpheus'
import { Computed, useObserveEffect } from '@legendapp/state/react'
import { Canvas, LinearGradient, Rect, vec } from '@shopify/react-native-skia'
import { useImage } from 'expo-image'
import { useObserve } from 'expo-observe'
import { router, useIsFocused } from 'expo-router'
import * as ScreenOrientation from 'expo-screen-orientation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import {
	cancelAnimation,
	createAnimatedComponent,
	Easing,
	useDerivedValue,
	useEvent,
	useHandler,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { PlayerCommentsCard } from '@/features/player/components/comments/PlayerCommentsCard'
import Lyrics from '@/features/player/components/lyrics/PlayerLyrics'
import { PodcastSubtitles } from '@/features/player/components/lyrics/PodcastSubtitles'
import { LandscapePlayer } from '@/features/player/components/main/LandscapePlayer'
import { PlayerChaptersSheet } from '@/features/player/components/main/PlayerChaptersSheet'
import { PlayerHeader } from '@/features/player/components/main/PlayerHeader'
import PlayerMainTab from '@/features/player/components/main/PlayerMainTab'
import { SplitLyricsPlayer } from '@/features/player/components/main/SplitLyricsPlayer'
import { PlayerFunctionalMenu } from '@/features/player/components/menu/PlayerFunctionalMenu'
import { FluidBackground } from '@/features/player/components/visuals/FluidBackground'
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
import { enterPlayerOrientationScope } from '@/lib/player/orientation'
import { resolveBilibiliImageUrl, resolveTrackCover } from '@/utils/imageUrl'
import log, { reportErrorToSentry } from '@/utils/log'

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
	const currentTrackCover = resolveBilibiliImageUrl(
		currentTrack
			? resolveTrackCover(currentTrack.uniqueKey, currentTrack.coverUrl)
			: null,
	)
	const coverRef = useImage(currentTrackCover ?? '', {
		onError: () => void 0,
	})
	const { width, height } = useWindowDimensions()
	const isLandscape = width > height
	const bvid =
		currentTrack?.source === 'bilibili'
			? currentTrack.bilibiliMetadata.bvid
			: undefined
	const colorScheme = useColorScheme()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const enableSplitPlayerLayout = useAppStore(
		(state) => state.settings.enableSplitPlayerLayout ?? false,
	)
	// 旧版 md3 / streamer 等存量值也回落到普通渐变。
	const isFluidBackground = useAppStore(
		(state) =>
			!state.settings.pureWhiteBackground &&
			state.settings.playerBackgroundStyle === 'fluid',
	)
	const isFocused = useIsFocused()
	const isPlaying = useIsPlaying()
	const [palette, setPalette] = useState<ExtractedPalette | null>(null)
	// 当前 ImageRef 对应的封面 URL。expo-image 在新图解码完成前会继续返回上一张图，
	// 只有 ref 真正替换后才能认为新 URL 的封面已就绪。
	const [loadedCoverUrl, setLoadedCoverUrl] = useState<string | null>(null)

	useEffect(() => {
		setLoadedCoverUrl(coverRef ? (currentTrackCover ?? null) : null)
		// currentTrackCover 是有意省略的：它变化时 ImageRef 仍指向上一张封面，
		// 若此时记录成新 URL，就会把上一首的提色结果缓存到新封面上。
		// oxlint-disable-next-line react-hooks/exhaustive-deps
	}, [coverRef])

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

	const [index, setIndex] = useState(0)
	const hasPlayerOverlayOrLyrics =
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
	const [externalTrackSwitchSignal, setExternalTrackSwitchSignal] =
		useState<TrackSwitchRequest | null>(null)
	const [externalThumbUpBurstSignal, setExternalThumbUpBurstSignal] =
		useState(0)
	const modalsCount = useModalStore((state) => state.modals.length)

	const jumpTo = useCallback((key: string) => {
		const targetIndex = key === 'lyrics' ? 1 : 0
		setIndex(targetIndex)
		pagerRef.current?.setPage(targetIndex)
	}, [])

	const handleKeyboardTrackSwitch = useCallback(
		(direction: 'prev' | 'next') => {
			setExternalTrackSwitchSignal((prev) => ({
				direction,
				seq: (prev?.seq ?? 0) + 1,
			}))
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

	usePlayerKeyboardShortcuts({
		enabled: isFocused && isForeground && !menuVisible && modalsCount === 0,
		onRequestTrackSwitch: handleKeyboardTrackSwitch,
		onThumbUpBurst: handleKeyboardThumbUpBurst,
		onToggleLyricsOffset: handleKeyboardToggleLyricsOffset,
	})

	useEffect(() => {
		if (!loadedCoverUrl || pureWhiteBackground) return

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
	}, [coverRef, loadedCoverUrl, isForeground, pureWhiteBackground])

	const gradientMainColor = useSharedValue(colors.background)
	const gradientColors = useDerivedValue(() => [
		gradientMainColor.value,
		colors.background,
	])
	useEffect(() => {
		if (isFluidBackground || pureWhiteBackground) return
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
		pureWhiteBackground,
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

	return (
		<View style={[styles.fullScreen, { backgroundColor: colors.background }]}>
			<View style={styles.fullScreen}>
				{isFluidBackground && (
					<FluidBackground
						palette={palette}
						fallbackColor={colors.background}
						colorScheme={colorScheme === 'light' ? 'light' : 'dark'}
						paused={!isFocused || !isPlaying}
					/>
				)}
				{!pureWhiteBackground && (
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
				)}

				<View
					style={[
						styles.container,
						{
							paddingTop: insets.top,
						},
					]}
				>
					<View
						collapsable={false}
						style={[
							styles.innerContainer,
							{ pointerEvents: menuVisible ? 'none' : 'auto' },
						]}
					>
						<Computed>
							<PlayerHeader
								onMorePress={() => setMenuVisible(true)}
								onBack={handleDismiss}
								index={enableSplitPlayerLayout ? 0 : index}
								scrollX={enableSplitPlayerLayout ? undefined : scrollX}
							/>
						</Computed>
						{enableSplitPlayerLayout ? (
							<SplitLyricsPlayer
								imageRef={coverRef}
								isFocused={isFocused}
								externalTrackSwitchSignal={externalTrackSwitchSignal}
								externalThumbUpBurstSignal={externalThumbUpBurstSignal}
								externalOpenOffsetSignal={externalOpenOffsetSignal}
							/>
						) : width > height ? (
							<LandscapePlayer
								pagerRef={pagerRef}
								index={index}
								setIndex={setIndex}
								jumpTo={jumpTo}
								imageRef={coverRef}
								onPageScroll={pageScrollHandler}
								externalOpenOffsetSignal={externalOpenOffsetSignal}
								externalTrackSwitchSignal={externalTrackSwitchSignal}
								externalThumbUpBurstSignal={externalThumbUpBurstSignal}
							/>
						) : (
							<Computed>
								<AnimatedPagerView
									key={
										playbackContextStore$.context.mode.get() === 'podcast'
											? 'podcast'
											: 'music'
									}
									scrollEnabled={!playerSliderDragging$.get()}
									ref={pagerRef}
									style={styles.tabView}
									initialPage={index}
									onPageScroll={pageScrollHandler}
									onPageSelected={(e) => setIndex(e.nativeEvent.position)}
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
												externalTrackSwitchSignal={externalTrackSwitchSignal}
												externalThumbUpBurstSignal={externalThumbUpBurstSignal}
											/>
										</View>,
										<View
											key='lyrics'
											style={styles.tabView}
										>
											{playbackContextStore$.context.mode.get() ===
											'podcast' ? (
												<PodcastSubtitles active={index === 1 && isFocused} />
											) : (
												<Lyrics
													currentIndex={index}
													onPressBackground={() => jumpTo('main')}
													externalOpenOffsetSignal={externalOpenOffsetSignal}
												/>
											)}
										</View>,
									]}
								</AnimatedPagerView>
							</Computed>
						)}
					</View>

					{chaptersSheetMounted && <PlayerChaptersSheet />}
					{!isLandscape && !enableSplitPlayerLayout && (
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
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	fullScreen: {
		flex: 1,
	},
	container: {
		flex: 1,
	},
	innerContainer: {
		flex: 1,
	},
	tabView: {
		flex: 1,
	},
})
