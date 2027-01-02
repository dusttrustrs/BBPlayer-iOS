import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { Asset } from 'expo-asset'
import { Image } from 'expo-image'
import * as MediaLibrary from 'expo-media-library'
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Dialog, Text } from 'react-native-paper'

import Button from '@/components/common/Button'
/* oxlint-disable @typescript-eslint/no-unsafe-argument */
import { useModalStore } from '@/hooks/stores/useModalStore'
import toast from '@/utils/toast'

// oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment
const ORIGINAL_WECHAT_QR = require('../../../../assets/images/wechat.png')
// oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment
const ORIGINAL_ALIPAY_QR = require('../../../../assets/images/alipay.jpg')
// oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment
const IOS_WECHAT_QR = require('../../../../assets/images/ios-author-wechat.jpg')
// oxlint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment
const IOS_ALIPAY_QR = require('../../../../assets/images/ios-author-alipay.jpg')

type DonationAuthor = 'original' | 'ios'
type DonationType = 'wechat' | 'alipay'

export default function DonationQRModal({
	author = 'original',
	type: initialType = 'wechat',
}: {
	author?: DonationAuthor
	type?: DonationType
}) {
	const close = useModalStore((state) => state.close)
	const [currentType, setCurrentType] = useState<DonationType>(initialType)
	const [permissionResponse, requestPermission] = MediaLibrary.usePermissions()

	const qrImage =
		author === 'ios'
			? currentType === 'wechat'
				? IOS_WECHAT_QR
				: IOS_ALIPAY_QR
			: currentType === 'wechat'
				? ORIGINAL_WECHAT_QR
				: ORIGINAL_ALIPAY_QR

	const handleLongPress = async () => {
		const needsPermission = !permissionResponse?.granted

		try {
			if (needsPermission) {
				const { granted } = await requestPermission()
				if (!granted) {
					toast.error('无法保存图片', {
						description: '请在设置中允许访问相册',
					})
					return
				}
			}

			const asset = Asset.fromModule(qrImage)
			if (!asset.downloaded) {
				await asset.downloadAsync()
			}

			let uri = asset.localUri
			if (!uri) {
				uri = asset.uri
			}

			if (!uri) {
				toast.error('保存失败', { description: '无法获取图片路径' })
				return
			}

			await MediaLibrary.Asset.create(uri)
			toast.success('已保存到相册')
		} catch (e) {
			toast.error('保存失败', { description: String(e) })
		}
	}

	const authorLabel = author === 'ios' ? '改版作者' : '原作者'
	const paymentLabel = currentType === 'wechat' ? '微信支付' : '支付宝'
	const title = `${authorLabel} · ${paymentLabel}`
	const isPortraitPoster = author === 'ios' || currentType === 'alipay'

	return (
		<>
			<Dialog.Title style={{ textAlign: 'center' }}>{title}</Dialog.Title>
			<Dialog.Content>
				<View style={styles.tabContainer}>
					<SegmentedControl
						selectedIndex={currentType === 'wechat' ? 0 : 1}
						onChange={(event) => {
							const selectedIndex = event.nativeEvent.selectedSegmentIndex
							setCurrentType(selectedIndex === 0 ? 'wechat' : 'alipay')
						}}
						values={['微信支付', '支付宝']}
					/>
				</View>
				<View style={styles.imageContainer}>
					<Pressable
						onLongPress={handleLongPress}
						delayLongPress={500}
					>
						<SquircleView
							style={[styles.image, isPortraitPoster && styles.imagePortrait]}
							cornerSmoothing={0.6}
						>
							<Image
								// oxlint-disable-next-line @typescript-eslint/no-unsafe-assignment
								source={qrImage}
								style={[
									styles.imageInner,
									isPortraitPoster && styles.imageInnerPortrait,
								]}
								contentFit='contain'
							/>
						</SquircleView>
						<Text
							variant='bodySmall'
							style={styles.hint}
						>
							长按保存收款码
						</Text>
					</Pressable>
				</View>
			</Dialog.Content>
			<Dialog.Actions>
				<Button onPress={() => close('DonationQR')}>关闭</Button>
			</Dialog.Actions>
		</>
	)
}

const styles = StyleSheet.create({
	tabContainer: {
		marginBottom: 20,
	},
	imageContainer: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	image: {
		width: 200,
		height: 200,
		backgroundColor: '#f0f0f0',
		marginBottom: 10,
		borderRadius: 44,
		overflow: 'hidden',
	},
	imagePortrait: {
		width: 232,
		height: 318,
		borderRadius: 20,
		backgroundColor: '#ffffff',
	},
	imageInner: {
		width: 200,
		height: 200,
	},
	imageInnerPortrait: {
		width: 232,
		height: 318,
	},
	hint: {
		textAlign: 'center',
		opacity: 0.6,
	},
})
