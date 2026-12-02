import MaskedView from '@react-native-masked-view/masked-view'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'

export const SKIN_APPBAR_FADE_HEIGHT = 56

interface SkinAppbarBackgroundProps {
	height: number
}

const SkinAppbarBackground = memo(function SkinAppbarBackground({
	height,
}: SkinAppbarBackgroundProps) {
	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)

	const head = activeSkin?.skins[activeSkinIndex]?.background.head
	if (!head || pureWhiteBackground) return null

	return (
		<View
			pointerEvents='none'
			style={[styles.container, { height }]}
		>
			<MaskedView
				style={StyleSheet.absoluteFill}
				maskElement={
					<View style={styles.maskContainer}>
						<View style={styles.maskSolid} />
						<LinearGradient
							colors={['#000000', 'transparent']}
							start={{ x: 0, y: 0 }}
							end={{ x: 0, y: 1 }}
							style={styles.fade}
						/>
					</View>
				}
			>
				<Image
					source={head}
					style={styles.image}
					contentFit='cover'
					cachePolicy='memory-disk'
				/>
			</MaskedView>
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		overflow: 'hidden',
	},
	maskContainer: {
		flex: 1,
	},
	maskSolid: {
		flex: 1,
		backgroundColor: '#000000',
	},
	image: {
		...StyleSheet.absoluteFill,
	},
	fade: {
		height: SKIN_APPBAR_FADE_HEIGHT,
	},
})

export default SkinAppbarBackground
