import { Image, type ImageSource } from 'expo-image'
import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

export const SANTA_THUMB_WIDTH = 48
export const SANTA_THUMB_HEIGHT = 28

// oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment
const SANTA_REINDEER_GIF: ImageSource = require('../../../../../assets/images/christmas/santa-reindeer.gif')

const ChristmasSantaSleighThumb = memo(function ChristmasSantaSleighThumb() {
	return (
		<View
			pointerEvents='none'
			style={styles.wrap}
		>
			<Image
				source={SANTA_REINDEER_GIF}
				style={styles.gif}
				contentFit='contain'
				autoplay
				transition={0}
			/>
		</View>
	)
})

const styles = StyleSheet.create({
	wrap: {
		width: SANTA_THUMB_WIDTH,
		height: SANTA_THUMB_HEIGHT,
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.24,
		shadowRadius: 2,
	},
	gif: {
		width: SANTA_THUMB_WIDTH,
		height: SANTA_THUMB_HEIGHT,
	},
})

export default ChristmasSantaSleighThumb
