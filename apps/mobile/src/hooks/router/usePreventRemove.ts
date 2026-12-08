import { useNavigation } from 'expo-router'
import {
	PreventRemoveContext,
	useRoute,
	type EventArg,
	type NavigationAction,
} from 'expo-router/react-navigation'
import { useContext, useEffect, useId, useRef } from 'react'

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
) {
	const id = useId()
	const navigation = useNavigation()
	const route = useRoute()
	const preventRemoveContext = useContext(PreventRemoveContext)
	const setPreventRemove = preventRemoveContext?.setPreventRemove

	const callbackRef = useRef(callback)
	useEffect(() => {
		callbackRef.current = callback
	}, [callback])

	const shouldPreventRef = useRef(shouldPrevent)
	useEffect(() => {
		shouldPreventRef.current = shouldPrevent
	}, [shouldPrevent])

	useEffect(() => {
		if (!setPreventRemove || !route?.key) return
		setPreventRemove(id, route.key, shouldPrevent)
		return () => {
			setPreventRemove(id, route.key, false)
		}
	}, [id, route?.key, setPreventRemove, shouldPrevent])

	useEffect(() => {
		const unsubscribe = navigation.addListener('beforeRemove', (e) => {
			if (shouldPreventRef.current) {
				e.preventDefault()
				callbackRef.current?.(e)
			}
		})
		return unsubscribe
	}, [navigation])
}
