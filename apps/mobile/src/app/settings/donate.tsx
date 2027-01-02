import { useRouter } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Appbar, List, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useModalStore } from '@/hooks/stores/useModalStore'

export default function DonateSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const openModal = useModalStore((state) => state.open)
	const haveTrack = useCurrentTrack()

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='捐赠支持' />
			</Appbar.Header>
			<ScrollView
				style={styles.scrollView}
				contentContainerStyle={[
					styles.scrollContent,
					{ paddingBottom: insets.bottom + (haveTrack ? 70 + 20 : 20) },
				]}
			>
				<View style={styles.introContainer}>
					<Text
						variant='bodyMedium'
						style={styles.introText}
					>
						如果觉得 BBPlayer 好用，欢迎打赏支持原版作者 Roitium 或 iOS
						改版作者！您的支持是我们持续维护与更新的动力。
					</Text>
				</View>
				<List.Item
					title='原作者'
					description='支持原版作者 Roitium（微信支付 / 支付宝）'
					left={(props) => (
						<List.Icon
							{...props}
							icon='account-heart-outline'
						/>
					)}
					right={(props) => (
						<List.Icon
							{...props}
							icon='chevron-right'
						/>
					)}
					onPress={() =>
						openModal('DonationQR', { author: 'original', type: 'wechat' })
					}
				/>
				<List.Item
					title='改版作者'
					description='支持 iOS 改版作者（微信支付 / 支付宝）'
					left={(props) => (
						<List.Icon
							{...props}
							icon='heart-outline'
						/>
					)}
					right={(props) => (
						<List.Icon
							{...props}
							icon='chevron-right'
						/>
					)}
					onPress={() =>
						openModal('DonationQR', { author: 'ios', type: 'wechat' })
					}
				/>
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
		paddingHorizontal: 16,
	},
	introContainer: {
		paddingHorizontal: 16,
		paddingVertical: 20,
		alignItems: 'center',
	},
	introText: {
		textAlign: 'center',
		lineHeight: 24,
		opacity: 0.8,
	},
})
