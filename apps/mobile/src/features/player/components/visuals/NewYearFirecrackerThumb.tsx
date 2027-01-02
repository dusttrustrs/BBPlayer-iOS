import { Image, type ImageSource } from 'expo-image'
import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

export const FIRECRACKER_THUMB_WIDTH = 42
export const FIRECRACKER_THUMB_HEIGHT = 54
export const FIRECRACKER_ANCHOR_Y = 5.5

// oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment
const FIRECRACKER_BURNING_GIF: ImageSource = require('../../../../../assets/images/newyear/firecracker-burning.gif')

const NewYearFirecrackerThumb = memo(function NewYearFirecrackerThumb() {
	return (
		<View
			pointerEvents='none'
			style={styles.wrap}
		>
			<Image
				source={FIRECRACKER_BURNING_GIF}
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
		width: FIRECRACKER_THUMB_WIDTH,
		height: FIRECRACKER_THUMB_HEIGHT,
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.25,
		shadowRadius: 2,
	},
	gif: {
		width: FIRECRACKER_THUMB_WIDTH,
		height: FIRECRACKER_THUMB_HEIGHT,
	},
})

export default NewYearFirecrackerThumb
