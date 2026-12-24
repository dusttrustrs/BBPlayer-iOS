import { useNavigation } from 'expo-router'
import type { NativeStackNavigationProp } from 'expo-router/build/react-navigation/native-stack'
import type { ParamListBase } from 'expo-router/react-navigation'
import { useLayoutEffect, useState } from 'react'
import { Platform } from 'react-native'

/** 首次进入完成后保持就绪，返回已有页面不会卸载列表、丢失滚动位置。 */
export function useScreenTransitionReady() {
	const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>()
	const [ready, setReady] = useState(
		() => Platform.OS === 'web' || navigation.getState().index === 0,
	)

	useLayoutEffect(() => {
		if (ready) return
		let settled = false
		const markReady = () => {
			if (settled) return
			settled = true
			clearTimeout(timeoutId)
			setReady(true)
		}
		const timeoutId = setTimeout(markReady, 220)
		const unsubscribe = navigation.addListener('transitionEnd', ({ data }) => {
			if (!data.closing && navigation.isFocused()) markReady()
		})
		return () => {
			settled = true
			clearTimeout(timeoutId)
			unsubscribe()
		}
	}, [navigation, ready])

	return ready
}
