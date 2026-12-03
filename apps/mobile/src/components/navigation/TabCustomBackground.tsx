import { Image } from 'expo-image'
import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTheme } from 'react-native-paper'

import useAppStore from '@/hooks/stores/useAppStore'
import { resolveCustomBackgroundUri } from '@/lib/theme/customBackground'
import { getTabSavedBackground } from '@/lib/theme/tabBackgroundColor'

export type HomeTabKey = 'search' | 'library' | 'my'

interface TabCustomBackgroundProps {
	tab: HomeTabKey
	headHeight: number
}

const TabCustomBackground = memo(function TabCustomBackground({
	tab,
}: TabCustomBackgroundProps) {
	const theme = useTheme()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const savedValue = useAppStore((state) =>
		getTabSavedBackground(state.settings, tab),
	)

	const resolvedUri = useMemo(
		() => resolveCustomBackgroundUri(savedValue),
		[savedValue],
	)

	if (pureWhiteBackground || !resolvedUri) {
		return null
	}

	const scrimColor = theme.dark
		? 'rgba(0, 0, 0, 0.38)'
		: 'rgba(255, 255, 255, 0.45)'

	return (
		<View
			pointerEvents='none'
			style={styles.container}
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
		...StyleSheet.absoluteFill,
		overflow: 'hidden',
	},
})

export default TabCustomBackground
