import { useRouter } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Appbar, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import MyThemesContent from '@/features/theme/MyThemesContent'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import useAppStore from '@/hooks/stores/useAppStore'

export default function MyThemesPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const isReady = useScreenTransitionReady()
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='我的主题' />
			</Appbar.Header>
			<ScrollView
				style={styles.scrollView}
				contentContainerStyle={[
					styles.scrollContent,
					{
						paddingLeft: Math.max(insets.left, 0) + 25,
						paddingRight: Math.max(insets.right, 0) + 25,
						paddingBottom: insets.bottom + (haveTrack ? 70 + 20 : 20),
					},
				]}
			>
				{!isReady ? (
					<View style={styles.loading}>
						<ActivityIndicator size='small' />
					</View>
				) : (
					<MyThemesContent disabled={pureWhiteBackground} />
				)}
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	scrollView: {
		flex: 1,
	},
	scrollContent: {
		paddingHorizontal: 25,
	},
	loading: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 48,
	},
})
