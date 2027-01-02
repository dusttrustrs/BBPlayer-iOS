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
	const animationNoneSetAtRef = useRef(0)
	const popCallbackRef = useRef<(() => void) | null>(null)
	const popDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const popRaf1Ref = useRef<number | null>(null)
	const popRaf2Ref = useRef<number | null>(null)

	const {
		active$,
		playerMounted$,
		morphPhase$,
		dismissDragging$,
		isDismissDragging,
		popPlayerForMorphRef,
		preparePlayerMorphDismissRef,
		restorePlayerSlideAnimationRef,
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
		dismissDragging$.set(false)
		isDismissDragging.set(false)
		let raf2: number | null = null
		const raf1 = requestAnimationFrame(() => {
			raf2 = requestAnimationFrame(() => {
				raf2 = null
				playerMounted$.set(true)
			})
		})

		return () => {
			cancelAnimationFrame(raf1)
			if (raf2 !== null) {
				cancelAnimationFrame(raf2)
			}
			if (popDelayTimerRef.current !== null) {
				clearTimeout(popDelayTimerRef.current)
				popDelayTimerRef.current = null
			}
			if (popRaf1Ref.current !== null) {
				cancelAnimationFrame(popRaf1Ref.current)
				popRaf1Ref.current = null
			}
			if (popRaf2Ref.current !== null) {
				cancelAnimationFrame(popRaf2Ref.current)
				popRaf2Ref.current = null
			}
			active$.set(false)
			playerMounted$.set(false)
			dismissDragging$.set(false)
			isDismissDragging.set(false)
			const onPopped = popCallbackRef.current
			popCallbackRef.current = null
			onPopped?.()
		}
	}, [active$, playerMounted$, dismissDragging$, isDismissDragging])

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
		if (
			!openedViaMorph ||
			morphPhase !== 'idle' ||
			animationNoneSetAtRef.current > 0
		) {
			return
		}
		navigation.setOptions({ animation: 'slide_from_bottom' })
	}, [openedViaMorph, morphPhase, navigation])

	useEffect(() => {
		const clearPopSchedule = () => {
			if (popDelayTimerRef.current !== null) {
				clearTimeout(popDelayTimerRef.current)
				popDelayTimerRef.current = null
			}
			if (popRaf1Ref.current !== null) {
				cancelAnimationFrame(popRaf1Ref.current)
				popRaf1Ref.current = null
			}
			if (popRaf2Ref.current !== null) {
				cancelAnimationFrame(popRaf2Ref.current)
				popRaf2Ref.current = null
			}
		}
		const preparePlayerMorphDismiss = () => {
			bypassPreventRemoveRef.current = true
			if (animationNoneSetAtRef.current === 0) {
				navigation.setOptions({ animation: 'none' })
				animationNoneSetAtRef.current = Date.now()
			}
		}
		const restorePlayerSlideAnimation = () => {
			clearPopSchedule()
			popCallbackRef.current = null
			bypassPreventRemoveRef.current = false
			animationNoneSetAtRef.current = 0
			navigation.setOptions({ animation: 'slide_from_bottom' })
		}
		const popForMorph = (onPopped?: () => void) => {
			clearPopSchedule()
			popCallbackRef.current = onPopped ?? null
			bypassPreventRemoveRef.current = true
			if (animationNoneSetAtRef.current === 0) {
				navigation.setOptions({ animation: 'none' })
				animationNoneSetAtRef.current = Date.now()
			}
			const elapsed = Date.now() - animationNoneSetAtRef.current
			const performBack = () => {
				if (router.canGoBack()) {
					router.back()
				} else {
					const cb = popCallbackRef.current
					popCallbackRef.current = null
					cb?.()
				}
			}
			if (elapsed >= 120) {
				// 拖拽已持续 >=120ms，UIKit 的 stackAnimation='none' 已提交。
				performBack()
				return
			}
			// 极快轻甩（<120ms）：等待 Fabric -> UIKit 提交 animation='none' 后再退栈。
			const delayMs = 120 - elapsed
			popDelayTimerRef.current = setTimeout(() => {
				popDelayTimerRef.current = null
				popRaf1Ref.current = requestAnimationFrame(() => {
					popRaf1Ref.current = null
					popRaf2Ref.current = requestAnimationFrame(() => {
						popRaf2Ref.current = null
						performBack()
					})
				})
			}, delayMs)
		}
		preparePlayerMorphDismissRef.current = preparePlayerMorphDismiss
		restorePlayerSlideAnimationRef.current = restorePlayerSlideAnimation
		popPlayerForMorphRef.current = popForMorph
		return () => {
			clearPopSchedule()
			if (preparePlayerMorphDismissRef.current === preparePlayerMorphDismiss) {
				preparePlayerMorphDismissRef.current = null
			}
			if (
				restorePlayerSlideAnimationRef.current === restorePlayerSlideAnimation
			) {
				restorePlayerSlideAnimationRef.current = null
			}
			if (popPlayerForMorphRef.current === popForMorph) {
				popPlayerForMorphRef.current = null
			}
		}
	}, [
		navigation,
		popPlayerForMorphRef,
		preparePlayerMorphDismissRef,
		restorePlayerSlideAnimationRef,
	])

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
