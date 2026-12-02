import Color from 'color'
import { LinearGradient } from 'expo-linear-gradient'
import { useEffect, useRef, useState } from 'react'
import {
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from 'react-native'
import {
	Button,
	Dialog,
	HelperText,
	Portal,
	Text,
	TextInput,
	useTheme,
} from 'react-native-paper'

interface ThemeColorPickerModalProps {
	visible: boolean
	currentColor?: string
	onDismiss: () => void
	onSelect: (hex: string) => void
}

const PALETTE_SWATCHES = [
	'#F44336', // 红
	'#E91E63', // 粉
	'#9C27B0', // 紫
	'#673AB7', // 深紫
	'#3F51B5', // 靛
	'#2196F3', // 蓝
	'#03A9F4', // 天蓝
	'#00BCD4', // 青
	'#009688', // 墨绿
	'#4CAF50', // 绿
	'#8BC34A', // 浅绿
	'#FFC107', // 琥珀
	'#FF9800', // 橙
	'#FF5722', // 深橙
	'#795548', // 棕
	'#607D8B', // 蓝灰
]

function SimpleColorSlider({
	value,
	min,
	max,
	activeColor,
	trackColor,
	onValueChange,
}: {
	value: number
	min: number
	max: number
	activeColor: string
	trackColor: string
	onValueChange: (val: number) => void
}) {
	const widthRef = useRef(0)
	const ratio = Math.min(1, Math.max(0, (value - min) / Math.max(1, max - min)))

	const updateFromX = (x: number) => {
		const w = widthRef.current
		if (w <= 0) return
		const r = Math.min(1, Math.max(0, x / w))
		onValueChange(Math.round(min + r * (max - min)))
	}

	return (
		<View
			style={styles.sliderTouchArea}
			onLayout={(e) => {
				widthRef.current = e.nativeEvent.layout.width
			}}
			onStartShouldSetResponder={() => true}
			onMoveShouldSetResponder={() => true}
			onResponderTerminationRequest={() => false}
			onResponderGrant={(e) => updateFromX(e.nativeEvent.locationX)}
			onResponderMove={(e) => updateFromX(e.nativeEvent.locationX)}
		>
			<View
				pointerEvents='none'
				style={[styles.sliderTrack, { backgroundColor: trackColor }]}
			>
				<View
					style={[
						styles.sliderFill,
						{
							width: `${ratio * 100}%`,
							backgroundColor: activeColor,
						},
					]}
				/>
			</View>
			<View
				pointerEvents='none'
				style={[
					styles.sliderThumb,
					{
						left: `${ratio * 100}%`,
						backgroundColor: activeColor,
					},
				]}
			/>
		</View>
	)
}

export default function ThemeColorPickerModal({
	visible,
	currentColor,
	onDismiss,
	onSelect,
}: ThemeColorPickerModalProps) {
	const colors = useTheme().colors
	const [hue, setHue] = useState(210)
	const [saturation, setSaturation] = useState(80)
	const [lightness, setLightness] = useState(50)
	const [hexInput, setHexInput] = useState('#2196F3')
	const [inputError, setInputError] = useState<string | null>(null)

	useEffect(() => {
		if (!visible) return
		try {
			const initialHex = currentColor ? currentColor : '#2196F3'
			const c = Color(initialHex)
			setHue(Math.round(c.hue()))
			setSaturation(Math.round(c.saturationl()))
			setLightness(Math.round(c.lightness()))
			setHexInput(c.hex().toUpperCase())
			setInputError(null)
		} catch {
			setHue(210)
			setSaturation(80)
			setLightness(50)
			setHexInput('#2196F3')
			setInputError(null)
		}
	}, [visible, currentColor])

	const currentHex = (() => {
		try {
			return Color.hsl(hue, saturation, lightness).hex().toUpperCase()
		} catch {
			return '#2196F3'
		}
	})()

	const isDarkColor = (() => {
		try {
			return Color(currentHex).isDark()
		} catch {
			return false
		}
	})()

	const handleSwatchPress = (colorHex: string) => {
		try {
			const c = Color(colorHex)
			setHue(Math.round(c.hue()))
			setSaturation(Math.round(c.saturationl()))
			setLightness(Math.round(c.lightness()))
			setHexInput(c.hex().toUpperCase())
			setInputError(null)
		} catch {
			// ignore
		}
	}

	const handleHexInputChange = (text: string) => {
		let formatted = text.trim()
		if (!formatted.startsWith('#')) {
			formatted = '#' + formatted
		}
		setHexInput(formatted)

		if (/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(formatted)) {
			try {
				const c = Color(formatted)
				setHue(Math.round(c.hue()))
				setSaturation(Math.round(c.saturationl()))
				setLightness(Math.round(c.lightness()))
				setInputError(null)
			} catch {
				setInputError('无效的十六进制颜色')
			}
		} else {
			setInputError('请输入合法的 HEX 颜色代码，例如 #2196F3')
		}
	}

	const handleConfirm = () => {
		onSelect(currentHex)
		onDismiss()
	}

	return (
		<Portal>
			<Dialog
				visible={visible}
				onDismiss={onDismiss}
				style={[styles.dialog, { backgroundColor: colors.surface }]}
			>
				<Dialog.Title style={styles.title}>自定义主题色</Dialog.Title>
				<Dialog.ScrollArea style={styles.scrollArea}>
					<KeyboardAvoidingView
						behavior={Platform.OS === 'ios' ? 'padding' : undefined}
					>
						<ScrollView
							contentContainerStyle={styles.scrollContent}
							showsVerticalScrollIndicator={false}
							keyboardShouldPersistTaps='handled'
						>
							<View
								style={[styles.previewCard, { backgroundColor: currentHex }]}
							>
								<Text
									variant='titleMedium'
									style={[
										styles.previewText,
										{ color: isDarkColor ? '#FFFFFF' : '#000000' },
									]}
								>
									{currentHex}
								</Text>
							</View>

							<TextInput
								mode='outlined'
								dense
								label='HEX 颜色代码'
								value={hexInput}
								onChangeText={handleHexInputChange}
								autoCapitalize='characters'
								placeholder='#RRGGBB'
								style={styles.textInput}
							/>
							{inputError ? (
								<HelperText
									type='error'
									visible={!!inputError}
								>
									{inputError}
								</HelperText>
							) : null}

							<Text
								variant='labelMedium'
								style={styles.sliderLabel}
							>
								推荐色板
							</Text>
							<View style={styles.swatchGrid}>
								{PALETTE_SWATCHES.map((swatch) => {
									const isSelected =
										currentHex.toLowerCase() === swatch.toLowerCase()
									return (
										<Pressable
											key={swatch}
											onPress={() => handleSwatchPress(swatch)}
											style={[
												styles.swatch,
												{ backgroundColor: swatch },
												isSelected && styles.swatchSelected,
											]}
											accessibilityRole='button'
											accessibilityLabel={`选择颜色 ${swatch}`}
										/>
									)
								})}
							</View>

							<View style={styles.sliderSection}>
								<View style={styles.sliderHeader}>
									<Text variant='labelMedium'>色相 (Hue)</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										{hue}°
									</Text>
								</View>
								<LinearGradient
									colors={[
										'#FF0000',
										'#FFFF00',
										'#00FF00',
										'#00FFFF',
										'#0000FF',
										'#FF00FF',
										'#FF0000',
									]}
									start={{ x: 0, y: 0.5 }}
									end={{ x: 1, y: 0.5 }}
									style={styles.gradientBar}
								/>
								<SimpleColorSlider
									min={0}
									max={360}
									value={hue}
									activeColor={currentHex}
									trackColor={colors.outlineVariant}
									onValueChange={(val) => {
										setHue(val)
										try {
											const updated = Color.hsl(val, saturation, lightness)
											setHexInput(updated.hex().toUpperCase())
											setInputError(null)
										} catch {
											// ignore
										}
									}}
								/>
							</View>

							<View style={styles.sliderSection}>
								<View style={styles.sliderHeader}>
									<Text variant='labelMedium'>亮度 (Lightness)</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										{lightness}%
									</Text>
								</View>
								<SimpleColorSlider
									min={20}
									max={85}
									value={lightness}
									activeColor={currentHex}
									trackColor={colors.outlineVariant}
									onValueChange={(val) => {
										setLightness(val)
										try {
											const updated = Color.hsl(hue, saturation, val)
											setHexInput(updated.hex().toUpperCase())
											setInputError(null)
										} catch {
											// ignore
										}
									}}
								/>
							</View>

							<View style={styles.sliderSection}>
								<View style={styles.sliderHeader}>
									<Text variant='labelMedium'>饱和度 (Saturation)</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										{saturation}%
									</Text>
								</View>
								<SimpleColorSlider
									min={20}
									max={100}
									value={saturation}
									activeColor={currentHex}
									trackColor={colors.outlineVariant}
									onValueChange={(val) => {
										setSaturation(val)
										try {
											const updated = Color.hsl(hue, val, lightness)
											setHexInput(updated.hex().toUpperCase())
											setInputError(null)
										} catch {
											// ignore
										}
									}}
								/>
							</View>
						</ScrollView>
					</KeyboardAvoidingView>
				</Dialog.ScrollArea>
				<Dialog.Actions>
					<Button onPress={onDismiss}>取消</Button>
					<Button
						mode='contained'
						onPress={handleConfirm}
					>
						确认
					</Button>
				</Dialog.Actions>
			</Dialog>
		</Portal>
	)
}

const styles = StyleSheet.create({
	dialog: {
		borderRadius: 16,
		maxHeight: '90%',
	},
	title: {
		textAlign: 'center',
		fontSize: 18,
		fontWeight: 'bold',
	},
	scrollArea: {
		paddingHorizontal: 16,
		paddingVertical: 8,
		maxHeight: 460,
	},
	scrollContent: {
		paddingBottom: 16,
	},
	previewCard: {
		height: 48,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 12,
		elevation: 2,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.15,
		shadowRadius: 4,
	},
	previewText: {
		fontWeight: 'bold',
		letterSpacing: 1.5,
	},
	textInput: {
		marginBottom: 4,
	},
	swatchGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		marginVertical: 10,
		justifyContent: 'space-between',
	},
	swatch: {
		width: 32,
		height: 32,
		borderRadius: 16,
		borderWidth: 1.5,
		borderColor: 'rgba(255,255,255,0.2)',
	},
	swatchSelected: {
		borderColor: '#FFFFFF',
		borderWidth: 3,
		transform: [{ scale: 1.15 }],
	},
	sliderSection: {
		marginTop: 10,
	},
	sliderHeader: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 4,
	},
	sliderLabel: {
		marginTop: 8,
	},
	gradientBar: {
		height: 8,
		borderRadius: 4,
		marginBottom: 6,
	},
	sliderTouchArea: {
		height: 32,
		justifyContent: 'center',
		position: 'relative',
	},
	sliderTrack: {
		height: 6,
		borderRadius: 3,
		overflow: 'hidden',
	},
	sliderFill: {
		height: '100%',
		borderRadius: 3,
	},
	sliderThumb: {
		position: 'absolute',
		width: 20,
		height: 20,
		borderRadius: 10,
		marginLeft: -10,
		borderWidth: 2,
		borderColor: '#FFFFFF',
		elevation: 2,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.25,
		shadowRadius: 2,
	},
})
