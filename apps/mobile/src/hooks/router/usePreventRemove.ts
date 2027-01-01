import { useNavigation } from 'expo-router'
import {
	useRoute,
	type EventArg,
	type NavigationAction,
} from 'expo-router/react-navigation'
import { useEffect, useId, useRef, type RefObject } from 'react'
import { Platform } from 'react-native'

const activeSwipeDisableIdsByRoute = new Map<string, Set<string>>()
const gestureDisabledRoutes = new Set<string>()

export interface UsePreventRemoveOptions {
	/**
	 * 为 true 时，仅在 iOS 上触发期间关闭该页面的原生左滑返回手势（替代易致状态错乱的 preventNativeDismiss）。
	 * 默认 false：保留原生左滑返回，仅拦截按钮/命令式等可撤销的退出操作。
	 */
	disableIosSwipeBack?: boolean
	/**
	 * 当 ref.current 为 true 时，绕过 beforeRemove 拦截而不必触发 React 重渲染。
	 */
	bypassRef?: RefObject<boolean>
}

export default function usePreventRemove(
	shouldPrevent: boolean,
	callback: (
		e: EventArg<
			'beforeRemove',
			true,
			{
				action: NavigationAction
			}
		>,
	) => void,
	options?: UsePreventRemoveOptions,
) {
	const id = useId()
	const navigation = useNavigation()
	const route = useRoute()
	const disableIosSwipeBack = options?.disableIosSwipeBack ?? false
	const bypassRef = options?.bypassRef

	const callbackRef = useRef(callback)
	useEffect(() => {
		callbackRef.current = callback
	}, [callback])

	const shouldPreventRef = useRef(shouldPrevent)
	useEffect(() => {
		shouldPreventRef.current = shouldPrevent
	}, [shouldPrevent])

	const routeKeyRef = useRef(route?.key)
	useEffect(() => {
		routeKeyRef.current = route?.key
	}, [route?.key])

	useEffect(() => {
		if (Platform.OS !== 'ios') return
		const routeKey = route?.key
		if (!routeKey || route.name === 'modal') return

		if (shouldPrevent && disableIosSwipeBack) {
			let ids = activeSwipeDisableIdsByRoute.get(routeKey)
			if (!ids) {
				ids = new Set<string>()
				activeSwipeDisableIdsByRoute.set(routeKey, ids)
			}
			ids.add(id)
			if (!gestureDisabledRoutes.has(routeKey)) {
				gestureDisabledRoutes.add(routeKey)
				navigation.setOptions({ gestureEnabled: false })
			}
		}

		return () => {
			if (!(shouldPrevent && disableIosSwipeBack)) return
			const ids = activeSwipeDisableIdsByRoute.get(routeKey)
			if (!ids) return
			ids.delete(id)
			if (ids.size === 0) {
				activeSwipeDisableIdsByRoute.delete(routeKey)
				if (gestureDisabledRoutes.delete(routeKey)) {
					navigation.setOptions({ gestureEnabled: true })
				}
			}
		}
	}, [
		id,
		navigation,
		route?.key,
		route?.name,
		shouldPrevent,
		disableIosSwipeBack,
	])

	useEffect(() => {
		const unsubscribe = navigation.addListener('beforeRemove', (e) => {
			if (!shouldPreventRef.current || bypassRef?.current) return
			// iOS 原生侧滑返回已由 UIKit 完成退栈后会派发带当前 route.key 的 POP，此时不能再 preventDefault
			if (
				Platform.OS === 'ios' &&
				e.data.action.type === 'POP' &&
				'source' in e.data.action &&
				e.data.action.source === routeKeyRef.current
			) {
				return
			}
			e.preventDefault()
			callbackRef.current?.(e)
		})
		return unsubscribe
	}, [navigation, bypassRef])
}
