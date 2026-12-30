import { batch } from '@legendapp/state'
import { useObserveEffect, useValue } from '@legendapp/state/react'
import { useObserve } from 'expo-observe'
import { router, useIsFocused, useSegments } from 'expo-router'
import * as ScreenOrientation from 'expo-screen-orientation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { useAnimatedReaction } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import {
	settlePlayer,
	usePlayerExpansion,
} from '@/features/player/PlayerExpansion'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import { useLyricsOffsetKeyboardStore } from '@/hooks/stores/useLyricsOffsetKeyboardStore'
import { usePlayerChaptersSheetStore } from '@/hooks/stores/usePlayerChaptersSheetStore'
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import { enterPlayerOrientationScope } from '@/lib/player/orientation'

// 透明路由只管理导航历史、旋转作用域和返回事件，播放器视图由根布局持有。
export default function PlayerRoute() {
	const {
		progress,
		closing,
		transitionMode,
		origin$,
		active$,
		sessionVersion$,
		handleBackRef,
	} = usePlayerExpansion()

	const isFocused = useIsFocused()
	const [isPreventingBack, setIsPreventingBack] = useState(true)
	// 透明弹窗仍以当前播放器为底图。进入评论区、UP 主主页等普通路由时才收回全局浮层。
	const segments = useSegments()
	const { markInteractive } = useObserve()

	const presented = useValue(
		() =>
			isFocused ||
			((segments[0] === 'modal' || segments[0] === 'comments') &&
				active$.get()),
	)

	const [entry] = useState(() => origin$.peek())
	const suspended = useRef(false)

	useEffect(() => {
		if (!presented) return
		markInteractive()
	}, [presented, markInteractive])

	// 进入播放页允许自由旋转；退出或跳转其他页面时按设置恢复锁定。
	useEffect(() => {
		if (!presented) return
		void ScreenOrientation.getOrientationLockAsync().catch(() => void 0)
		return enterPlayerOrientationScope()
	}, [presented])

	useLayoutEffect(() => {
		if (!presented) return
		active$.set(true)

		// 通知直达、键盘跳转或从其他页面返回时没有手势驱动展开。
		if (suspended.current) {
			origin$.set(entry)
			progress.set(1)
		} else if (!entry) {
			transitionMode.set(0)
			progress.set(0)
			settlePlayer(progress, closing, true, 0, 0)
		}

		return () => {
			suspended.current = true
			batch(() => {
				active$.set(false)
				origin$.set(null)
			})
			progress.set(0)
			closing.set(false)
		}
	}, [presented, entry, progress, closing, transitionMode, origin$, active$])

	useEffect(() => {
		return () => {
			const offsetCtrl = useLyricsOffsetKeyboardStore.getState()
			if (offsetCtrl.isOpen && offsetCtrl.confirmAndClose) {
				offsetCtrl.confirmAndClose()
			}
			if (usePlayerCommentsStore.getState().isOpen) {
				usePlayerCommentsStore.getState().setOpen(false)
			}
			usePlayerVideoStore.getState().reset()
			sessionVersion$.set((v) => v + 1)
		}
	}, [sessionVersion$])

	useAnimatedReaction(
		() => isFocused && closing.value && progress.value === 0,
		(closed, previous) => {
			if (closed && !previous) scheduleOnRN(setIsPreventingBack, false)
		},
	)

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
		if (isFocused && !isPreventingBack) {
			if (router.canGoBack()) router.back()
			else router.replace('/')
		}
	}, [isPreventingBack, isFocused])

	usePreventRemove(
		isFocused && isPreventingBack && Platform.OS === 'android',
		() => {
			if (handleBackRef.current) handleBackRef.current()
			else setIsPreventingBack(false)
		},
	)

	return null
}
