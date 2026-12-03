import { cropNativeImage } from '@bbplayer/orpheus'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import {
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import {
	Gesture,
	GestureDetector,
	GestureHandlerRootView,
} from 'react-native-gesture-handler'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import Button from '@/components/common/Button'
import toast from '@/utils/toast'

export type CropPresetMode = 'background' | 'header'

interface ImageCropModalProps {
	visible: boolean
	imageUri: string | null
	mode: CropPresetMode
	title?: string
	onCancel: () => void
	onConfirm: (croppedUri: string) => void
}

interface AspectPreset {
	key: string
	label: string
	ratio: number
}

const MIN_SCALE = 1
const MAX_SCALE = 4

export default function ImageCropModal({
	visible,
	imageUri,
	mode,
	title,
	onCancel,
	onConfirm,
}: ImageCropModalProps) {
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const { width: winWidth, height: winHeight } = useWindowDimensions()

	const screenRatio = Math.max(0.35, Math.min(2.5, winWidth / winHeight))
	const headerRatio = Math.max(
		1.4,
		Math.min(4.2, winWidth / Math.max(insets.top + 116, 120)),
	)

	const presets: AspectPreset[] =
		mode === 'header'
			? [
					{ key: 'header', label: '头图比例', ratio: headerRatio },
					{ key: '3:1', label: '3:1', ratio: 3 },
					{ key: '2:1', label: '2:1', ratio: 2 },
					{ key: '16:9', label: '16:9', ratio: 16 / 9 },
					{ key: '1:1', label: '1:1', ratio: 1 },
				]
			: [
					{ key: 'screen', label: '屏幕比例', ratio: screenRatio },
					{ key: '9:16', label: '9:16', ratio: 9 / 16 },
					{ key: '3:4', label: '3:4', ratio: 3 / 4 },
					{ key: '1:1', label: '1:1', ratio: 1 },
					{ key: '16:9', label: '16:9', ratio: 16 / 9 },
				]

	const defaultPresetKey = mode === 'header' ? 'header' : 'screen'
	const [selectedPresetKey, setSelectedPresetKey] = useState(defaultPresetKey)
	const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
	const [imageSize, setImageSize] = useState({ width: 1000, height: 1000 })
	const [cropping, setCropping] = useState(false)

	const scale = useSharedValue(1)
	const savedScale = useSharedValue(1)
	const tx = useSharedValue(0)
	const ty = useSharedValue(0)
	const savedTx = useSharedValue(0)
	const savedTy = useSharedValue(0)

	useEffect(() => {
		if (!visible) return
		setSelectedPresetKey(mode === 'header' ? 'header' : 'screen')
		setCropping(false)
		scale.set(1)
		savedScale.set(1)
		tx.set(0)
		ty.set(0)
		savedTx.set(0)
		savedTy.set(0)
	}, [visible, imageUri, mode, scale, savedScale, tx, ty, savedTx, savedTy])

	const activePreset =
		presets.find((p) => p.key === selectedPresetKey) ?? presets[0]
	const aspectRatio = activePreset.ratio

	// Compute crop box dimensions inside stage
	const availW = Math.max(100, stageSize.width - 36)
	const availH = Math.max(100, stageSize.height - 36)
	let cropW = availW
	let cropH = cropW / aspectRatio
	if (cropH > availH) {
		cropH = availH
		cropW = cropH * aspectRatio
	}

	// Base image size that covers the crop box at scale = 1
	const imgRatio = imageSize.height > 0 ? imageSize.width / imageSize.height : 1
	let baseW = cropW
	let baseH = cropH
	if (imgRatio > cropW / cropH) {
		baseH = cropH
		baseW = cropH * imgRatio
	} else {
		baseW = cropW
		baseH = cropW / imgRatio
	}

	// Keep shared values updated for worklet clamping
	const cropWVal = useSharedValue(cropW)
	const cropHVal = useSharedValue(cropH)
	const baseWVal = useSharedValue(baseW)
	const baseHVal = useSharedValue(baseH)

	useEffect(() => {
		cropWVal.set(cropW)
		cropHVal.set(cropH)
		baseWVal.set(baseW)
		baseHVal.set(baseH)
		const s = scale.value
		const maxX = Math.max(0, (baseW * s - cropW) / 2)
		const maxY = Math.max(0, (baseH * s - cropH) / 2)
		const clampedX = Math.min(Math.max(tx.value, -maxX), maxX)
		const clampedY = Math.min(Math.max(ty.value, -maxY), maxY)
		tx.set(clampedX)
		ty.set(clampedY)
		savedTx.set(clampedX)
		savedTy.set(clampedY)
	}, [
		cropW,
		cropH,
		baseW,
		baseH,
		cropWVal,
		cropHVal,
		baseWVal,
		baseHVal,
		scale,
		tx,
		ty,
		savedTx,
		savedTy,
	])

	const panGesture = Gesture.Pan()
		.onStart(() => {
			'worklet'
			savedTx.set(tx.value)
			savedTy.set(ty.value)
		})
		.onUpdate((e) => {
			'worklet'
			const s = scale.value
			const maxX = Math.max(0, (baseWVal.value * s - cropWVal.value) / 2)
			const maxY = Math.max(0, (baseHVal.value * s - cropHVal.value) / 2)
			const nextX = savedTx.value + e.translationX
			const nextY = savedTy.value + e.translationY
			tx.set(Math.min(Math.max(nextX, -maxX), maxX))
			ty.set(Math.min(Math.max(nextY, -maxY), maxY))
		})
		.onEnd(() => {
			'worklet'
			savedTx.set(tx.value)
			savedTy.set(ty.value)
		})

	const pinchGesture = Gesture.Pinch()
		.onStart(() => {
			'worklet'
			savedScale.set(scale.value)
			savedTx.set(tx.value)
			savedTy.set(ty.value)
		})
		.onUpdate((e) => {
			'worklet'
			const nextScale = Math.min(
				Math.max(savedScale.value * e.scale, MIN_SCALE),
				MAX_SCALE,
			)
			scale.set(nextScale)
			const maxX = Math.max(
				0,
				(baseWVal.value * nextScale - cropWVal.value) / 2,
			)
			const maxY = Math.max(
				0,
				(baseHVal.value * nextScale - cropHVal.value) / 2,
			)
			tx.set(Math.min(Math.max(tx.value, -maxX), maxX))
			ty.set(Math.min(Math.max(ty.value, -maxY), maxY))
		})
		.onEnd(() => {
			'worklet'
			savedScale.set(scale.value)
			savedTx.set(tx.value)
			savedTy.set(ty.value)
		})

	const composedGesture = Gesture.Simultaneous(panGesture, pinchGesture)

	const imageAnimatedStyle = useAnimatedStyle(() => ({
		transform: [
			{ translateX: tx.value },
			{ translateY: ty.value },
			{ scale: scale.value },
		],
	}))

	const handleReset = () => {
		scale.set(withTiming(1, { duration: 180 }))
		tx.set(withTiming(0, { duration: 180 }))
		ty.set(withTiming(0, { duration: 180 }))
		savedScale.set(1)
		savedTx.set(0)
		savedTy.set(0)
	}

	const handleStepZoom = (delta: number) => {
		const nextScale = Math.min(
			Math.max(scale.value + delta, MIN_SCALE),
			MAX_SCALE,
		)
		const maxX = Math.max(0, (baseW * nextScale - cropW) / 2)
		const maxY = Math.max(0, (baseH * nextScale - cropH) / 2)
		const nextX = Math.min(Math.max(tx.value, -maxX), maxX)
		const nextY = Math.min(Math.max(ty.value, -maxY), maxY)
		scale.set(withTiming(nextScale, { duration: 140 }))
		tx.set(withTiming(nextX, { duration: 140 }))
		ty.set(withTiming(nextY, { duration: 140 }))
		savedScale.set(nextScale)
		savedTx.set(nextX)
		savedTy.set(nextY)
	}

	const handleConfirmCrop = async () => {
		if (!imageUri || cropping) return
		setCropping(true)
		try {
			const s = scale.value
			const dispW = baseW * s
			const dispH = baseH * s
			const leftPx = (dispW - cropW) / 2 - tx.value
			const topPx = (dispH - cropH) / 2 - ty.value
			const normX = Math.min(Math.max(leftPx / dispW, 0), 0.999)
			const normY = Math.min(Math.max(topPx / dispH, 0), 0.999)
			const normW = Math.min(Math.max(cropW / dispW, 0.01), 1 - normX)
			const normH = Math.min(Math.max(cropH / dispH, 0.01), 1 - normY)

			const result = await cropNativeImage(imageUri, normX, normY, normW, normH)
			if (!result) {
				toast.error('图片裁剪失败，已回退使用原图')
				onConfirm(imageUri)
				return
			}
			onConfirm(result)
		} catch {
			toast.error('图片裁剪失败，请重试')
		} finally {
			setCropping(false)
		}
	}

	const maskTopH = Math.max(0, (stageSize.height - cropH) / 2)
	const maskSideW = Math.max(0, (stageSize.width - cropW) / 2)

	return (
		<Modal
			visible={visible && Boolean(imageUri)}
			transparent
			animationType='fade'
			statusBarTranslucent
			onRequestClose={onCancel}
			supportedOrientations={[
				'portrait',
				'landscape',
				'landscape-left',
				'landscape-right',
			]}
		>
			<GestureHandlerRootView style={styles.root}>
				<View
					style={[
						styles.header,
						{
							paddingTop: Math.max(insets.top + 8, 16),
							paddingHorizontal: Math.max(insets.left, insets.right, 16),
						},
					]}
				>
					<Text
						variant='titleMedium'
						style={styles.headerTitle}
					>
						{title ?? (mode === 'header' ? '裁剪头图' : '裁剪背景图片')}
					</Text>
					<Text
						variant='bodySmall'
						style={styles.headerHint}
					>
						双指缩放 / 拖动调整区域
					</Text>
				</View>

				<View
					style={styles.stage}
					onLayout={(e) => {
						const { width, height } = e.nativeEvent.layout
						if (width > 0 && height > 0) {
							setStageSize({ width, height })
						}
					}}
				>
					{stageSize.width > 0 && imageUri ? (
						<GestureDetector gesture={composedGesture}>
							<View style={styles.stageGestureArea}>
								<Animated.View
									style={[
										{
											width: baseW,
											height: baseH,
										},
										imageAnimatedStyle,
									]}
								>
									<Image
										source={{ uri: imageUri }}
										style={StyleSheet.absoluteFill}
										contentFit='cover'
										onLoad={(e) => {
											const w = e.source?.width
											const h = e.source?.height
											if (w && h && w > 0 && h > 0) {
												setImageSize({ width: w, height: h })
											}
										}}
									/>
								</Animated.View>

								{/* Dark semi-transparent surround masks */}
								<View
									pointerEvents='none'
									style={StyleSheet.absoluteFill}
								>
									<View style={[styles.maskBar, { height: maskTopH }]} />
									<View style={[styles.maskMiddleRow, { height: cropH }]}>
										<View style={[styles.maskBar, { width: maskSideW }]} />
										<View
											style={[
												styles.cropFrame,
												{
													width: cropW,
													height: cropH,
													borderColor: '#FFFFFF',
												},
											]}
										>
											{/* Rule-of-thirds grid */}
											<View style={[styles.gridLineH, { top: '33.33%' }]} />
											<View style={[styles.gridLineH, { top: '66.66%' }]} />
											<View style={[styles.gridLineV, { left: '33.33%' }]} />
											<View style={[styles.gridLineV, { left: '66.66%' }]} />
										</View>
										<View style={[styles.maskBar, { width: maskSideW }]} />
									</View>
									<View style={[styles.maskBar, { flex: 1 }]} />
								</View>
							</View>
						</GestureDetector>
					) : null}
				</View>

				<View
					style={[
						styles.footer,
						{
							paddingBottom: Math.max(insets.bottom + 12, 20),
							paddingHorizontal: Math.max(insets.left, insets.right, 16),
						},
					]}
				>
					<View style={styles.toolbarRow}>
						<ScrollView
							horizontal
							showsHorizontalScrollIndicator={false}
							contentContainerStyle={styles.presetRow}
						>
							{presets.map((preset) => {
								const active = preset.key === activePreset.key
								return (
									<Pressable
										key={preset.key}
										onPress={() => setSelectedPresetKey(preset.key)}
										style={[
											styles.presetChip,
											{
												backgroundColor: active
													? colors.primary
													: 'rgba(255,255,255,0.12)',
											},
										]}
									>
										<Text
											variant='labelMedium'
											style={{
												color: active ? colors.onPrimary : '#FFFFFF',
											}}
										>
											{preset.label}
										</Text>
									</Pressable>
								)
							})}
						</ScrollView>

						<View style={styles.zoomButtons}>
							<Pressable
								onPress={() => handleStepZoom(-0.3)}
								style={styles.iconBtn}
								hitSlop={6}
							>
								<Icon
									source='magnify-minus-outline'
									size={18}
									color='#FFFFFF'
								/>
							</Pressable>
							<Pressable
								onPress={handleReset}
								style={styles.iconBtn}
								hitSlop={6}
							>
								<Icon
									source='restore'
									size={18}
									color='#FFFFFF'
								/>
							</Pressable>
							<Pressable
								onPress={() => handleStepZoom(0.3)}
								style={styles.iconBtn}
								hitSlop={6}
							>
								<Icon
									source='magnify-plus-outline'
									size={18}
									color='#FFFFFF'
								/>
							</Pressable>
						</View>
					</View>

					<View style={styles.actionRow}>
						<Button
							mode='outlined'
							textColor='#FFFFFF'
							style={styles.outlineBtn}
							disabled={cropping}
							onPress={onCancel}
						>
							取消
						</Button>
						<Button
							mode='text'
							textColor='rgba(255,255,255,0.85)'
							disabled={cropping}
							onPress={() => {
								if (imageUri) onConfirm(imageUri)
							}}
						>
							使用原图
						</Button>
						<Button
							mode='contained'
							loading={cropping}
							disabled={cropping}
							onPress={() => void handleConfirmCrop()}
						>
							确认裁剪
						</Button>
					</View>
				</View>
			</GestureHandlerRootView>
		</Modal>
	)
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
		backgroundColor: '#0C0D10',
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingBottom: 10,
	},
	headerTitle: {
		color: '#FFFFFF',
		fontWeight: '700',
	},
	headerHint: {
		color: 'rgba(255,255,255,0.68)',
	},
	stage: {
		flex: 1,
		overflow: 'hidden',
	},
	stageGestureArea: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	maskBar: {
		backgroundColor: 'rgba(0,0,0,0.62)',
	},
	maskMiddleRow: {
		flexDirection: 'row',
		width: '100%',
	},
	cropFrame: {
		borderWidth: 1.5,
		position: 'relative',
	},
	gridLineH: {
		position: 'absolute',
		left: 0,
		right: 0,
		height: StyleSheet.hairlineWidth,
		backgroundColor: 'rgba(255,255,255,0.38)',
	},
	gridLineV: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		width: StyleSheet.hairlineWidth,
		backgroundColor: 'rgba(255,255,255,0.38)',
	},
	footer: {
		paddingTop: 12,
		gap: 12,
		backgroundColor: 'rgba(12,13,16,0.96)',
	},
	toolbarRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 10,
	},
	presetRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingRight: 4,
	},
	presetChip: {
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 999,
	},
	zoomButtons: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	iconBtn: {
		width: 32,
		height: 32,
		borderRadius: 16,
		backgroundColor: 'rgba(255,255,255,0.12)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	actionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'flex-end',
		gap: 10,
	},
	outlineBtn: {
		borderColor: 'rgba(255,255,255,0.32)',
	},
})
