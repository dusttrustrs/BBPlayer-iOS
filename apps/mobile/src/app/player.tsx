import { useValue } from '@legendapp/state/react'
import { useObserve } from 'expo-observe'
import {
	router,
	useIsFocused,
	useLocalSearchParams,
	useNavigation,
} from 'expo-router'
import * as ScreenOrientation from 'expo-screen-orientation'
import { useEffect, useLayoutEffect, useRef } from 'react'

import { ExpandedPlayer } from '@/features/player/ExpandedPlayer'
import { usePlayerExpansion } from '@/features/player/PlayerExpansion'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import { useLyricsOffsetKeyboardStore } from '@/hooks/stores/useLyricsOffsetKeyboardStore'
import { usePlayerChaptersSheetStore } from '@/hooks/stores/usePlayerChaptersSheetStore'
import { usePlayerCommentsStore } from '@/hooks/stores/usePlayerCommentsStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import { enterPlayerOrientationScope } from '@/lib/player/orientation'

export default function PlayerRoute() {
	const { transition } = useLocalSearchParams<{ transition?: string }>()
	const openedViaMorph = transition === 'morph'
	const navigation = useNavigation()
	const isFocused = useIsFocused()
	const { markInteractive } = useObserve()
	const bypassPreventRemoveRef = useRef(false)

	const {
		active$,
		playerMounted$,
		morphPhase$,
		dismissDragProgress,
		popPlayerForMorphRef,
	} = usePlayerExpansion()
	const morphPhase = useValue(morphPhase$)

	useEffect(() => {
		if (!isFocused) return
		markInteractive()
	}, [isFocused, markInteractive])

	// 进入播放页允许自由旋转；退出或跳转其他页面时按设置恢复锁定。
	useEffect(() => {
		if (!isFocused) return
		void ScreenOrientation.getOrientationLockAsync().catch(() => void 0)
		return enterPlayerOrientationScope()
	}, [isFocused])

	useLayoutEffect(() => {
		active$.set(true)
		dismissDragProgress.set(1)
		const raf = requestAnimationFrame(() => {
			playerMounted$.set(true)
		})

		return () => {
			cancelAnimationFrame(raf)
			active$.set(false)
			playerMounted$.set(false)
			dismissDragProgress.set(1)
		}
	}, [active$, playerMounted$, dismissDragProgress])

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
		}
	}, [])

	// 通过上滑 morph 进入后，待开场过渡结束恢复原生 slide_from_bottom 退场。
	useEffect(() => {
		if (!openedViaMorph || morphPhase !== 'idle') return
		navigation.setOptions({ animation: 'slide_from_bottom' })
	}, [openedViaMorph, morphPhase, navigation])

	useEffect(() => {
		const popForMorph = () => {
			bypassPreventRemoveRef.current = true
			navigation.setOptions({ animation: 'none' })
			requestAnimationFrame(() => {
				if (router.canGoBack()) {
					router.back()
				}
			})
		}
		popPlayerForMorphRef.current = popForMorph
		return () => {
			if (popPlayerForMorphRef.current === popForMorph) {
				popPlayerForMorphRef.current = null
			}
		}
	}, [navigation, popPlayerForMorphRef])

	useEffect(() => {
		if (
			playbackContextStore$.ready.get() &&
			!playbackContextStore$.context.sessionId.get()
		) {
			void usePlayerChaptersSheetStore.getState().close()
			void usePlayerQueueSheetStore.getState().close()
		}
	}, [])

	return (
		<ExpandedPlayer
			isFocused={isFocused}
			openedViaMorph={openedViaMorph}
			bypassPreventRemoveRef={bypassPreventRemoveRef}
		/>
	)
}
