import {
	Orpheus,
	setModalDismissShortcutKey,
	subscribeGlobalKeyboardShortcuts,
} from '@bbplayer/orpheus'
import {
	addEventListener as addNetInfoEventListener,
	fetch as fetchNetInfo,
} from '@react-native-community/netinfo'
import * as Sentry from '@sentry/react-native'
import { focusManager, onlineManager } from '@tanstack/react-query'
import * as Application from 'expo-application'
import { Observe, ObserveRoot } from 'expo-observe'
import { router, Stack, useRouter, useSegments } from 'expo-router'
import * as Updates from 'expo-updates'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppStateStatus } from 'react-native'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import { hide as hideBootSplash } from 'react-native-bootsplash'
import { Text } from 'react-native-paper'
import { Toaster as SonnerToaster } from 'sonner-native'

import AnimatedBootSplash from '@/components/AnimatedBootSplash'
import { NativeTabBarChristmasOverlay } from '@/components/christmas/ChristmasDecorations'
import ChristmasSnowOverlay from '@/components/christmas/ChristmasSnowOverlay'
import { alert } from '@/components/modals/AlertModal'
import { CommentImageViewerModal } from '@/components/modals/CommentImageViewerModal'
import PlayerQueueModal from '@/components/modals/PlayerQueueModal'
import PlayerQueueThemeScope from '@/components/modals/PlayerQueueThemeScope'
import NowPlayingBar from '@/components/NowPlayingBar'
import AppProviders from '@/components/providers'
import { useFeatureTracking } from '@/hooks/analytics/useFeatureTracking'
import useCheckUpdate from '@/hooks/app/useCheckUpdate'
import { useFastMigrations } from '@/hooks/app/useFastMigrations'
import {
	nowPlayingBarStore$,
	shouldHideNowPlayingBar,
} from '@/hooks/stores/nowPlayingBarStore'
import { initPlaybackContextStore } from '@/hooks/stores/playbackContextStore'
import {
	triggerAnimatedBack,
	triggerPlayerBack,
	triggerPlayerForceDismiss,
	triggerPlayerOpen,
} from '@/hooks/stores/playerDismissRegistry'
import { serializeCookieObject } from '@/hooks/stores/useAppStore'
import useAppStoreObj from '@/hooks/stores/useAppStore'
import {
	APP_VOLUME_MUTE_THRESHOLD,
	KEYBOARD_APP_VOLUME_STEP,
	useAppVolumeStore,
} from '@/hooks/stores/useAppVolumeStore'
import { useCommentImageViewerStore } from '@/hooks/stores/useCommentImageViewerStore'
import { useLyricsOffsetKeyboardStore } from '@/hooks/stores/useLyricsOffsetKeyboardStore'
import {
	registerModalHostNavigation,
	useModalStore,
} from '@/hooks/stores/useModalStore'
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { initPlayerQueueStore } from '@/hooks/stores/usePlayerQueueStore'
import { usePlayerStore } from '@/hooks/stores/usePlayerStore'
import { initializeSentry } from '@/lib/config/sentry'
import drizzleDb from '@/lib/db/db'
import { applyAppOrientation } from '@/lib/player/orientation'
import { playerSideEffects } from '@/lib/player/PlayerSideEffects'
import { analyticsService } from '@/lib/services/analyticsService'
import { getLyricService } from '@/lib/services/getLyricService'
import { registerUpdatePrefetch } from '@/lib/services/updateService'
import {
	reportUpdateActivity,
	reportUpdateLaunch,
} from '@/lib/services/updateTelemetry'
import { playlistSyncWorker } from '@/lib/workers/PlaylistSyncWorker'
import { ProjectScope } from '@/types/core/scope'
import * as Haptics from '@/utils/haptics'
import log, { cleanOldLogFiles, reportErrorToSentry } from '@/utils/log'
import { storage } from '@/utils/mmkv'
import { isActuallyOffline } from '@/utils/network'
import toast from '@/utils/toast'

import migrations from '../../drizzle/migrations'

const logger = log.extend('UI.RootLayout')

const MODAL_DISMISS_SHORTCUT_KEYS: Partial<Record<string, string>> = {
	PlaybackSpeed: 't',
	AddVideoToBilibiliFavorite: 'i',
	UpdateTrackLocalPlaylists: 'o',
	SongShare: 'p',
}

Observe.configure({
	dispatchingEnabled: useAppStoreObj.getState().settings.enableDataCollection,
	integrations: { 'expo-router': true },
})

// 初始化 Sentry
initializeSentry()

function onAppStateChange(status: AppStateStatus) {
	if (Platform.OS !== 'web') {
		focusManager.setFocused(status === 'active')
	}
}

const checkOverlayPermissionOnStart = async () => {
	if (Orpheus.isDesktopLyricsShown) {
		const hasPermission = await Orpheus.checkOverlayPermission()
		if (!hasPermission) {
			// 延迟显示，确保 UI 已经加载
			setTimeout(() => {
				alert(
					'桌面歌词',
					'检测到桌面歌词已开启，但缺少悬浮窗权限，请授权以恢复显示。',
					[
						{ text: '取消' },
						{
							text: '去授权',
							onPress: () => Orpheus.requestOverlayPermission(),
						},
					],
				)
			}, 1000)
		}
	}
}

function runAppInit() {
	try {
		useAppStoreObj.getState()

		registerUpdatePrefetch()

		cleanOldLogFiles(7)
			.andTee((deleted) => {
				if (deleted > 0) {
					logger.info(`已清理 ${deleted} 个旧日志文件`)
				}
			})
			.orTee((e) => {
				logger.warning('清理旧日志失败', { error: e.message })
			})

		void getLyricService().migrateFromOldFormat()

		initPlaybackContextStore()
		usePlayerStore.getState().initialize()
		playerSideEffects.initialize()

		initPlayerQueueStore()

		void checkOverlayPermissionOnStart()

		try {
			const settings = useAppStoreObj.getState().settings
			void Orpheus.setDownloadMaxParallelTasks(
				settings.downloadMaxParallelTasks,
			)
			Orpheus.setDownloadAudioOnly?.(settings.downloadAudioOnly ?? true)
			Orpheus.setAllowSimultaneousPlayback(
				settings.allowSimultaneousPlayback,
			).catch((e) => {
				logger.warning('设置同时播放选项失败', { error: e })
			})
			Orpheus.setQueueGroupingEnabled?.(
				settings.enableQueueGrouping ?? true,
			)?.catch((e) => {
				logger.warning('初始化播放队列分组捆绑失败', { error: e })
			})
			Orpheus.setIntraGroupShuffleEnabled?.(
				settings.enableIntraGroupShuffle ?? false,
			)?.catch((e) => {
				logger.warning('初始化组内随机播放失败', { error: e })
			})
			const cookie = useAppStoreObj.getState().bilibiliCookie
			if (cookie) {
				logger.debug('初始化 orpheus bilibili cookie')
				Orpheus.setBilibiliCookie(serializeCookieObject(cookie))
			} else {
				logger.info('没有 bilibili cookie，跳过播放器初始化')
			}
		} catch (error) {
			logger.error('播放器初始化失败: ', error)
			reportErrorToSentry(error, '播放器初始化失败', ProjectScope.Player)
		}
	} catch (error) {
		logger.error('初始化失败:', error)
		reportErrorToSentry(error, '初始化失败', ProjectScope.UI)
	}
}

function Toaster() {
	const customFontFamily = useAppStoreObj(
		(state) => state.settings.customFontFamily,
	)
	const toastOptions = useMemo(
		() =>
			customFontFamily
				? {
						titleStyle: {
							fontFamily: customFontFamily,
						},
						descriptionStyle: {
							fontFamily: customFontFamily,
						},
					}
				: undefined,
		[customFontFamily],
	)
	return (
		<SonnerToaster
			closeButton
			toastOptions={toastOptions}
		/>
	)
}

function settleNowPlayingBar(routeName: string) {
	if (routeName !== 'modal') {
		nowPlayingBarStore$.hiddenScreenActive.set(
			shouldHideNowPlayingBar(routeName),
		)
	}
	// Modal 需要沿用其底层页面的位置与取色；其余非 Tab 页面不能
	// 继承此前 Tab 页留下的高度或背景取色。
	if (routeName !== '(tabs)' && routeName !== 'modal') {
		nowPlayingBarStore$.retainedBottomTabBarHeight.set(0)
		nowPlayingBarStore$.retainedTabThemePrimaryColor.set(null)
	}
}

function RootLayout() {
	const [isReady, setIsReady] = useState(false)
	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)
	const segments = useSegments()
	const segmentsRef = useRef(segments)
	const playerFocusedRef = useRef(false)
	useEffect(() => {
		segmentsRef.current = segments
	}, [segments])

	const modalRouter = useRouter()
	const topModal = useModalStore(
		(state) => state.modals[state.modals.length - 1],
	)
	const enableIPadMode = useAppStoreObj(
		(state) => state.settings.enableIPadMode ?? false,
	)
	const { success: migrationsSuccess, error: migrationsError } =
		useFastMigrations(drizzleDb, migrations)
	useCheckUpdate()
	useFeatureTracking()

	useEffect(() => {
		if (!isReady || !migrationsSuccess) return
		return registerModalHostNavigation(() => modalRouter.navigate('/modal'))
	}, [isReady, migrationsSuccess, modalRouter])

	useEffect(() => {
		applyAppOrientation(enableIPadMode)
	}, [enableIPadMode])

	useEffect(() => {
		const cleanup = onlineManager.setEventListener((setOnline) => {
			void fetchNetInfo().then((state) => {
				setOnline(!isActuallyOffline(state))
			})

			return addNetInfoEventListener((state) => {
				setOnline(!isActuallyOffline(state))
			})
		})
		return cleanup
	}, [])

	useEffect(() => {
		const logAppInfo = async () => {
			if (
				Application.nativeApplicationVersion &&
				Application.nativeBuildVersion
			) {
				await analyticsService.logAppInfo(
					Application.nativeApplicationVersion,
					Application.nativeBuildVersion,
				)
			}
		}
		void logAppInfo()
		reportUpdateActivity()

		const subscription = AppState.addEventListener('change', (status) => {
			onAppStateChange(status)
			setIsForeground(status === 'active')
		})
		return () => subscription.remove()
	}, [])

	useEffect(() => {
		runAppInit()
		// oxlint-disable-next-line react-you-might-not-need-an-effect/no-initialize-state, set-state-in-effect
		setIsReady(true)
	}, [])

	useEffect(() => {
		if (Platform.OS !== 'ios') return
		const canDismiss =
			isForeground &&
			topModal !== undefined &&
			topModal.options?.dismissible !== false
		const dismissKey = canDismiss
			? (MODAL_DISMISS_SHORTCUT_KEYS[topModal.key] ?? null)
			: null
		setModalDismissShortcutKey(dismissKey)
		return () => {
			setModalDismissShortcutKey(null)
		}
	}, [isForeground, topModal])

	useEffect(() => {
		if (Platform.OS !== 'ios') return
		let lastBackAt = 0
		let lastDismissModalAt = 0
		let lastTogglePlayerAt = 0
		let lastMuteAt = 0
		let lastVolumeStepAt = 0
		return subscribeGlobalKeyboardShortcuts((action) => {
			const now = Date.now()
			if (action === 'toggleMute') {
				if (now - lastMuteAt < 180) return
				lastMuteAt = now
				const next = useAppVolumeStore.getState().toggleMute()
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				toast.show(
					next <= APP_VOLUME_MUTE_THRESHOLD
						? '应用音量：已静音'
						: `应用音量：${Math.round(next * 100)}%`,
					{ id: 'app-volume-shortcut', duration: 1200 },
				)
				return
			}

			if (action === 'volumeDown' || action === 'volumeUp') {
				if (now - lastVolumeStepAt < 50) return
				lastVolumeStepAt = now
				const delta =
					action === 'volumeDown'
						? -KEYBOARD_APP_VOLUME_STEP
						: KEYBOARD_APP_VOLUME_STEP
				const next = useAppVolumeStore.getState().stepVolume(delta)
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				toast.show(
					next <= APP_VOLUME_MUTE_THRESHOLD
						? '应用音量：已静音 (0%)'
						: `应用音量：${Math.round(next * 100)}%`,
					{ id: 'app-volume-shortcut', duration: 1200 },
				)
				return
			}

			if (action === 'dismissModal') {
				if (now - lastDismissModalAt < 220) return
				lastDismissModalAt = now
				const modalStore = useModalStore.getState()
				const currentTop = modalStore.modals[modalStore.modals.length - 1]
				if (
					!currentTop ||
					!MODAL_DISMISS_SHORTCUT_KEYS[currentTop.key] ||
					currentTop.options?.dismissible === false
				) {
					return
				}
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				modalStore.closeTop()
				return
			}

			if (action === 'togglePlayer') {
				if (now - lastTogglePlayerAt < 250) return
				lastTogglePlayerAt = now
				const currentSegments = segmentsRef.current
				if (currentSegments[0] === 'player') {
					if (
						useModalStore.getState().modals.length > 0 ||
						useCommentImageViewerStore.getState().visible
					) {
						return
					}
					void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
					if (!triggerPlayerForceDismiss() && router.canGoBack()) {
						router.back()
					}
					return
				}

				const isBarVisible =
					currentSegments[0] !== 'modal' &&
					!nowPlayingBarStore$.hiddenScreenActive.peek() &&
					!shouldHideNowPlayingBar(currentSegments.join('/')) &&
					usePlayerStore.getState().internalTrack !== null &&
					useModalStore.getState().modals.length === 0 &&
					!usePlayerQueueSheetStore.getState().isOpen &&
					!useCommentImageViewerStore.getState().visible
				if (!isBarVisible) return
				void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
				if (!triggerPlayerOpen()) {
					router.navigate('/player')
				}
				return
			}

			if (action !== 'navigateBack') return
			if (now - lastBackAt < 220) return
			lastBackAt = now

			const imageViewer = useCommentImageViewerStore.getState()
			if (imageViewer.visible) {
				imageViewer.close()
				return
			}

			const modalStore = useModalStore.getState()
			if (modalStore.modals.length > 0) {
				modalStore.closeTop()
				return
			}

			const offsetStore = useLyricsOffsetKeyboardStore.getState()
			if (offsetStore.isOpen && offsetStore.confirmAndClose) {
				offsetStore.confirmAndClose()
				return
			}

			const queueStore = usePlayerQueueSheetStore.getState()
			if (queueStore.isOpen) {
				void queueStore.close()
				return
			}

			const commentsStore = usePlayerCommentsStore.getState()
			if (commentsStore.isOpen) {
				commentsStore.close()
				return
			}

			if (segmentsRef.current[0] === 'player' && triggerPlayerBack()) {
				return
			}

			if (triggerAnimatedBack()) {
				return
			}

			if (router.canGoBack()) {
				router.back()
			}
		})
	}, [])

	useEffect(() => {
		if (__DEV__ || !Updates.isEnabled) {
			return
		}

		const listener = AppState.addEventListener('focus', () => {
			Updates.checkForUpdateAsync()
				.then((result) => {
					if (result.isAvailable) {
						logger.debug('有新的热更新，开始下载', result)
						Updates.fetchUpdateAsync().catch((e) => {
							logger.error('热更新下载失败', e)
						})
					}
				})
				.catch((error: Error) => {
					logger.error('检查热更新失败', error)
				})
		})

		return () => listener.remove()
	}, [])

	useEffect(() => {
		if (isReady && migrationsSuccess) {
			reportUpdateLaunch()
			// 恢复上次被中断的同步任务（syncing → pending），并触发同步
			playlistSyncWorker.recoverStuckRows().catch((error) => {
				logger.error('恢复同步任务失败:', error)
			})

			const firstOpen = storage.getBoolean('first_open') ?? true
			if (firstOpen) {
				router.navigate('/onboarding')
			}
		}
	}, [isReady, migrationsSuccess])

	useEffect(() => {
		if (migrationsError) {
			void hideBootSplash({ fade: true })
			logger.error('数据库迁移失败：', migrationsError)
		}
	}, [migrationsError])

	if (migrationsError) {
		return (
			<View style={styles.errorContainer}>
				<Text>数据库迁移失败: {migrationsError?.message}</Text>
				<Text>建议截图报错信息，发到项目 issues 反馈</Text>
			</View>
		)
	}

	return (
		<View style={styles.appContainer}>
			<AppProviders>
				{migrationsSuccess && isReady ? (
					<Stack
						screenOptions={{ headerShown: false }}
						screenListeners={({ route, navigation }) => ({
							focus: () => {
								// 透明播放器收起后底页只恢复焦点，不一定再次触发 transitionEnd。
								if (playerFocusedRef.current) settleNowPlayingBar(route.name)
								playerFocusedRef.current = route.name === 'player'

								// 进入隐藏页面时立即隐藏播放条；离开时不在这里恢复，
								// 而是等到 transitionEnd，行为与 player 页面一致。
								if (
									route.name !== 'modal' &&
									shouldHideNowPlayingBar(route.name)
								) {
									nowPlayingBarStore$.hiddenScreenActive.set(true)
								}
							},
							transitionEnd: ({ data }) => {
								const state = navigation.getState()
								// 被 pop 的页面已不在导航状态中，其 closing 事件会被丢弃。
								// 等当前目标页面 onAppear，且忽略旧页面迟到的转场事件。
								if (
									!data.closing &&
									state.routes[state.index]?.key === route.key
								) {
									settleNowPlayingBar(route.name)
								}
							},
						})}
					>
						<Stack.Screen
							name='(tabs)'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='performance'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='player'
							options={{
								animation: 'none',
								presentation: 'containedTransparentModal',
								gestureEnabled: false,
								contentStyle: { backgroundColor: 'transparent' },
								headerShown: false,
							}}
						/>

						<Stack.Screen
							name='test'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='onboarding'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='playlist/remote/search-result/global/[query]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playlist/remote/collection/[id]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playlist/remote/series/[id]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playlist/remote/favorite/[id]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playlist/remote/multipage/[bvid]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playlist/remote/uploader/[mid]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playlist/remote/search-result/fav/[query]'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='playlist/local/[id]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='share/playlist'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='history/overall'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='history/[date]'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='download'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='following'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='playback-status'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='year-in-review'
							options={{ headerShown: false, animation: 'fade' }}
						/>

						<Stack.Screen
							name='+not-found'
							options={{ headerShown: false }}
						/>

						<Stack.Screen
							name='modal'
							options={{
								presentation: 'transparentModal',
								gestureEnabled: false,
								animation: 'fade',
								headerShown: false,
							}}
						/>
						<Stack.Screen
							name='playlist/remote/toview'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='comments/[bvid]'
							options={{
								headerShown: false,
								presentation: 'transparentModal',
								gestureEnabled: false,
								animation: 'none',
								contentStyle: { backgroundColor: 'transparent' },
							}}
						/>
						<Stack.Screen
							name='comments/reply'
							options={{
								headerShown: false,
								presentation: 'transparentModal',
								gestureEnabled: false,
								animation: 'none',
								contentStyle: { backgroundColor: 'transparent' },
							}}
						/>
						<Stack.Screen
							name='playlist/external-sync'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/index'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/appearance/index'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/appearance/theme-search'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/appearance/my-themes'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/playback'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/equalizer'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/lyrics'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/storage'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/app-data'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/general'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/backup'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/account'
							options={{ headerShown: false }}
						/>
						<Stack.Screen
							name='settings/donate'
							options={{ headerShown: false }}
						/>
					</Stack>
				) : null}
				<NativeTabBarChristmasOverlay />
				<NowPlayingBar />
				<ChristmasSnowOverlay />
				<Toaster />
				<PlayerQueueThemeScope>
					<PlayerQueueModal />
				</PlayerQueueThemeScope>
				<CommentImageViewerModal />
			</AppProviders>
			<AnimatedBootSplash ready={isReady && migrationsSuccess} />
		</View>
	)
}

export default Sentry.wrap(ObserveRoot.wrap(RootLayout))

const styles = StyleSheet.create({
	appContainer: {
		flex: 1,
	},
	errorContainer: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
})
