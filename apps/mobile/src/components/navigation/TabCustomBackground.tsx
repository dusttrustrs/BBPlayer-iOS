import { Image } from 'expo-image'
import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { resolveCustomBackgroundUri } from '@/lib/theme/customBackground'

import { SKIN_APPBAR_FADE_HEIGHT } from './SkinAppbarBackground'

export type HomeTabKey = 'search' | 'library' | 'my'

interface TabCustomBackgroundProps {
	tab: HomeTabKey
	headHeight: number
}

const TabCustomBackground = memo(function TabCustomBackground({
	tab,
	headHeight,
}: TabCustomBackgroundProps) {
	const theme = useTheme()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const savedValue = useAppStore((state) => {
		if (tab === 'search') return state.settings.customBackgroundSearch
		if (tab === 'library') return state.settings.customBackgroundLibrary
		return state.settings.customBackgroundMy
	})

	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const hasHeadSkin = Boolean(
		activeSkin?.skins[activeSkinIndex]?.background.head,
	)

	const resolvedUri = useMemo(
		() => resolveCustomBackgroundUri(savedValue),
		[savedValue],
	)

	if (pureWhiteBackground || !resolvedUri) {
		return null
	}

	const topOffset = hasHeadSkin
		? Math.max(0, headHeight - SKIN_APPBAR_FADE_HEIGHT)
		: 0

	const scrimColor = theme.dark
		? 'rgba(0, 0, 0, 0.38)'
		: 'rgba(255, 255, 255, 0.45)'

	return (
		<View
			pointerEvents='none'
			style={[styles.container, { top: topOffset }]}
		>
			<Image
				source={{ uri: resolvedUri }}
				style={StyleSheet.absoluteFill}
				contentFit='cover'
				cachePolicy='memory-disk'
			/>
			<View
				style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor }]}
			/>
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		position: 'absolute',
		left: 0,
		right: 0,
		bottom: 0,
		overflow: 'hidden',
	},
})

export default TabCustomBackground
