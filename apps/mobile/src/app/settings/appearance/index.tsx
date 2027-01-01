import { Slider } from '@expo/ui/community/slider'
import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Appbar, Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	FadeIn,
	FadeOut,
	LinearTransition,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import Button from '@/components/common/Button'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { alert } from '@/components/modals/AlertModal'
import CustomBackgroundModal from '@/features/theme/CustomBackgroundModal'
import ThemeColorSection from '@/features/theme/ThemeColorSection'
import ThemeSection from '@/features/theme/ThemeSection'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useAppStore from '@/hooks/stores/useAppStore'
import { cleanupUnusedCustomBackgroundFiles } from '@/lib/theme/customBackground'
import {
	cleanupUnusedCustomFontFiles,
	pickAndInstallCustomFont,
} from '@/lib/theme/customFont'
import {
	buildFestivalThemePatch,
	FESTIVAL_THEMES,
	getFestivalThemeMeta,
	useFestivalTheme,
} from '@/lib/theme/festivalTheme'
import type {
	ActiveFestivalThemeId,
	FestivalLightsMode,
	FestivalThemeId,
} from '@/types/core/appStore'
import * as Haptics from '@/utils/haptics'
import toast from '@/utils/toast'

const AMBIENT_SPEED_PRESETS = [
	{ key: 'low', label: '低', value: 0.7 },
	{ key: 'medium', label: '中', value: 1.0 },
	{ key: 'high', label: '高', value: 1.3 },
] as const

const IDLE_LIGHT_OPTIONS: ReadonlyArray<{
	key: FestivalLightsMode
	label: string
}> = [
	{ key: 'steady', label: '保持常亮' },
	{ key: 'rhythm', label: '固定节奏闪灭' },
]

const PLAYING_LIGHT_OPTIONS: ReadonlyArray<{
	key: FestivalLightsMode
	label: string
}> = [
	{ key: 'steady', label: '保持常亮' },
	{ key: 'rhythm', label: '固定节奏闪灭' },
]

function formatAmbientSpeedLabel(speed: number): string {
	const matched = AMBIENT_SPEED_PRESETS.find(
		(preset) => Math.abs(speed - preset.value) <= 0.015,
	)
	if (matched) {
		return `${matched.label} · ${matched.value.toFixed(2)}x`
	}
	return `自定义 · ${speed.toFixed(2)}x`
}

export default function AppearanceSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const [customBgModalVisible, setCustomBgModalVisible] = useState(false)
	const [importingFontTarget, setImportingFontTarget] = useState<
		'app' | 'lyrics' | null
	>(null)

	const setSettings = useAppStore((state) => state.setSettings)
	const enableIPadMode = useAppStore(
		(state) => state.settings.enableIPadMode ?? false,
	)
	const transparentBilibiliCard = useAppStore(
		(state) => state.settings.transparentBilibiliCard ?? false,
	)
	const transparentBBPlayerCard = useAppStore(
		(state) => state.settings.transparentBBPlayerCard ?? false,
	)
	const enableFloatingTabBar = useAppStore(
		(state) => state.settings.enableFloatingTabBar ?? false,
	)
	const festivalTheme = useFestivalTheme()
	const isFestivalActive = festivalTheme !== 'none'
	const activeFestivalMeta = getFestivalThemeMeta(festivalTheme)
	const enablePlayerFestivalTheme = useAppStore(
		(state) =>
			state.settings.enablePlayerFestivalTheme ??
			state.settings.enablePlayerChristmasTheme ??
			true,
	)
	const enableFestivalAmbientEffect = useAppStore(
		(state) =>
			state.settings.enableFestivalAmbientEffect ??
			state.settings.enableChristmasSnow ??
			true,
	)
	const festivalAmbientSpeed = useAppStore(
		(state) =>
			state.settings.festivalAmbientSpeed ??
			state.settings.christmasSnowSpeed ??
			1,
	)
	const festivalLightsIdleMode = useAppStore((state) => {
		const raw =
			state.settings.festivalLightsIdleMode ??
			state.settings.christmasLightsIdleMode
		return raw === 'rhythm' ? 'rhythm' : 'steady'
	})
	const festivalLightsPlayingMode = useAppStore((state) => {
		const raw =
			state.settings.festivalLightsPlayingMode ??
			state.settings.christmasLightsPlayingMode
		return raw === 'rhythm' ? 'rhythm' : 'steady'
	})
	const lastActiveFestivalRef = useRef<ActiveFestivalThemeId>(
		festivalTheme !== 'none' ? festivalTheme : 'newyear',
	)
	useEffect(() => {
		if (festivalTheme !== 'none') {
			lastActiveFestivalRef.current = festivalTheme
		}
	}, [festivalTheme])
	const [festivalExpanded, setFestivalExpanded] = useState(false)
	const [displayAmbientSpeed, setDisplayAmbientSpeed] =
		useState(festivalAmbientSpeed)
	const [sliderSeedSpeed, setSliderSeedSpeed] = useState(festivalAmbientSpeed)
	const pendingAmbientSpeedRef = useRef<number | null>(null)
	const ambientSpeedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	)
	const lastExternalSpeedRef = useRef(festivalAmbientSpeed)

	useEffect(() => {
		if (Math.abs(festivalAmbientSpeed - lastExternalSpeedRef.current) > 0.001) {
			lastExternalSpeedRef.current = festivalAmbientSpeed
			if (pendingAmbientSpeedRef.current === null) {
				setDisplayAmbientSpeed(festivalAmbientSpeed)
				setSliderSeedSpeed(festivalAmbientSpeed)
			}
		}
	}, [festivalAmbientSpeed])

	useEffect(() => {
		return () => {
			if (ambientSpeedTimerRef.current !== null) {
				clearTimeout(ambientSpeedTimerRef.current)
				ambientSpeedTimerRef.current = null
			}
		}
	}, [])

	const commitAmbientSpeed = (rounded: number) => {
		lastExternalSpeedRef.current = rounded
		setSettings({
			festivalAmbientSpeed: rounded,
			christmasSnowSpeed: rounded,
		})
	}

	const handleAmbientSpeedSlide = (value: number) => {
		const rounded = Math.round(Math.max(0.7, Math.min(1.3, value)) * 100) / 100
		setDisplayAmbientSpeed(rounded)
		pendingAmbientSpeedRef.current = rounded
		if (ambientSpeedTimerRef.current !== null) return
		ambientSpeedTimerRef.current = setTimeout(() => {
			ambientSpeedTimerRef.current = null
			const next = pendingAmbientSpeedRef.current
			pendingAmbientSpeedRef.current = null
			if (next !== null) {
				commitAmbientSpeed(next)
			}
		}, 80)
	}

	const handleAmbientSpeedPreset = (presetValue: number) => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (ambientSpeedTimerRef.current !== null) {
			clearTimeout(ambientSpeedTimerRef.current)
			ambientSpeedTimerRef.current = null
		}
		pendingAmbientSpeedRef.current = null
		setDisplayAmbientSpeed(presetValue)
		setSliderSeedSpeed(presetValue)
		commitAmbientSpeed(presetValue)
	}

	const handleSelectFestivalTheme = (nextTheme: FestivalThemeId) => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		if (nextTheme !== 'none') {
			lastActiveFestivalRef.current = nextTheme
		} else {
			setFestivalExpanded(false)
		}
		setSettings(buildFestivalThemePatch(nextTheme))
	}
	const adaptiveBackground = useAppStore(
		(state) => state.settings.adaptiveBackground ?? false,
	)
	const customBgSearch = useAppStore(
		(state) => state.settings.customBackgroundSearch,
	)
	const customBgLibrary = useAppStore(
		(state) => state.settings.customBackgroundLibrary,
	)
	const customBgMy = useAppStore((state) => state.settings.customBackgroundMy)
	const hasCustomBackground = Boolean(
		customBgSearch || customBgLibrary || customBgMy,
	)
	const customFontFileName = useAppStore(
		(state) => state.settings.customFontFileName,
	)
	const customFontFamily = useAppStore(
		(state) => state.settings.customFontFamily,
	)
	const customFontDisplayName = useAppStore(
		(state) => state.settings.customFontDisplayName,
	)
	const hasAppCustomFont = Boolean(customFontFileName || customFontFamily)

	const separateCustomFonts = useAppStore(
		(state) => state.settings.separateCustomFonts ?? false,
	)
	const lyricsCustomFontFileName = useAppStore(
		(state) => state.settings.lyricsCustomFontFileName,
	)
	const lyricsCustomFontFamily = useAppStore(
		(state) => state.settings.lyricsCustomFontFamily,
	)
	const lyricsCustomFontDisplayName = useAppStore(
		(state) => state.settings.lyricsCustomFontDisplayName,
	)
	const hasLyricsCustomFont = Boolean(
		lyricsCustomFontFileName || lyricsCustomFontFamily,
	)

	const handleResetCustomBackground = () => {
		alert(
			'恢复默认背景',
			'确定要清除当前已设置的自定义主页背景图片吗？',
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						setSettings({
							customBackgroundSearch: null,
							customBackgroundLibrary: null,
							customBackgroundMy: null,
						})
						cleanupUnusedCustomBackgroundFiles([])
						toast.success('已恢复默认背景')
					},
				},
			],
			{ cancelable: true },
		)
	}

	const handleImportCustomFont = async (target: 'app' | 'lyrics') => {
		if (importingFontTarget !== null) return
		setImportingFontTarget(target)
		try {
			const installed = await pickAndInstallCustomFont(target)
			if (!installed) return
			const currentSettings = useAppStore.getState().settings
			if (target === 'app') {
				cleanupUnusedCustomFontFiles([
					installed.fileName,
					currentSettings.lyricsCustomFontFileName,
				])
				setSettings({
					customFontFileName: installed.fileName,
					customFontFamily: installed.familyName,
					customFontDisplayName: installed.displayName,
				})
				toast.success(
					separateCustomFonts
						? `已应用界面字体「${installed.displayName}」`
						: `已应用全局字体「${installed.displayName}」`,
				)
			} else {
				cleanupUnusedCustomFontFiles([
					currentSettings.customFontFileName,
					installed.fileName,
				])
				setSettings({
					lyricsCustomFontFileName: installed.fileName,
					lyricsCustomFontFamily: installed.familyName,
					lyricsCustomFontDisplayName: installed.displayName,
				})
				toast.success(`已应用歌词字体「${installed.displayName}」`)
			}
		} catch (error) {
			const message =
				error instanceof Error ? error.message : '导入自定义字体失败'
			toast.error(message)
		} finally {
			setImportingFontTarget(null)
		}
	}

	const handleResetAppFont = () => {
		alert(
			separateCustomFonts ? '恢复默认界面字体' : '恢复默认字体',
			separateCustomFonts
				? '确定恢复 App 界面为系统默认字体吗？不影响歌词字体。'
				: '确定清除当前自定义字体并恢复系统默认字体吗？',
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						const currentLyricsFile =
							useAppStore.getState().settings.lyricsCustomFontFileName
						cleanupUnusedCustomFontFiles([currentLyricsFile])
						setSettings({
							customFontFileName: null,
							customFontFamily: null,
							customFontDisplayName: null,
						})
						toast.success(
							separateCustomFonts ? '已恢复默认界面字体' : '已恢复默认字体',
						)
					},
				},
			],
			{ cancelable: true },
		)
	}

	const handleResetLyricsFont = () => {
		alert(
			'恢复默认歌词字体',
			'确定要清除当前歌词自定义字体并恢复为系统默认字体吗？不会影响已设置的 App 界面字体。',
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						const currentAppFile =
							useAppStore.getState().settings.customFontFileName
						cleanupUnusedCustomFontFiles([currentAppFile])
						setSettings({
							lyricsCustomFontFileName: null,
							lyricsCustomFontFamily: null,
							lyricsCustomFontDisplayName: null,
						})
						toast.success('已恢复默认歌词字体')
					},
				},
			],
			{ cancelable: true },
		)
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='外观与主题' />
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
				<SettingsSectionTitle
					title='显示'
					first
				/>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>iPad 模式</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							全局启用横屏与大屏适配
						</Text>
					</View>
					<UniversalSwitch
						value={enableIPadMode}
						onValueChange={(value) => setSettings({ enableIPadMode: value })}
						testID='ipad-mode-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>B站账号卡片透明背景</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							移除卡片底色
						</Text>
					</View>
					<UniversalSwitch
						value={transparentBilibiliCard}
						onValueChange={(value) =>
							setSettings({ transparentBilibiliCard: value })
						}
						testID='transparent-bilibili-card-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>BBPlayer 账号卡片透明背景</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							移除卡片底色
						</Text>
					</View>
					<UniversalSwitch
						value={transparentBBPlayerCard}
						onValueChange={(value) =>
							setSettings({ transparentBBPlayerCard: value })
						}
						testID='transparent-bbplayer-card-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>MD3悬浮底栏</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							关闭时使用液态玻璃底栏
						</Text>
					</View>
					<UniversalSwitch
						value={enableFloatingTabBar}
						onValueChange={(value) =>
							setSettings({ enableFloatingTabBar: value })
						}
						testID='floating-tab-bar-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<Pressable
						disabled={!isFestivalActive}
						onPress={() => {
							void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
							setFestivalExpanded((prev) => !prev)
						}}
						accessibilityRole='button'
						accessibilityState={{
							disabled: !isFestivalActive,
							expanded: isFestivalActive && festivalExpanded,
						}}
						style={styles.settingTextContainer}
					>
						<View style={styles.titleWithExpand}>
							<Text>节日主题装扮</Text>
							{isFestivalActive && (
								<View
									style={[
										styles.expandPill,
										{
											backgroundColor: festivalExpanded
												? colors.primaryContainer
												: colors.surfaceVariant,
										},
									]}
								>
									<Text
										variant='labelSmall'
										style={{
											color: festivalExpanded
												? colors.onPrimaryContainer
												: colors.onSurfaceVariant,
											fontWeight: '600',
										}}
									>
										{festivalExpanded ? '收起' : '展开设置'}
									</Text>
									<Icon
										source={festivalExpanded ? 'chevron-up' : 'chevron-down'}
										size={14}
										color={
											festivalExpanded
												? colors.onPrimaryContainer
												: colors.onSurfaceVariant
										}
									/>
								</View>
							)}
						</View>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							{isFestivalActive
								? `当前：${activeFestivalMeta.name} · ${activeFestivalMeta.subtitle}`
								: activeFestivalMeta.subtitle}
						</Text>
					</Pressable>
					<UniversalSwitch
						value={isFestivalActive}
						onValueChange={(value) => {
							if (value) {
								handleSelectFestivalTheme(lastActiveFestivalRef.current)
							} else {
								handleSelectFestivalTheme('none')
							}
						}}
						testID='christmas-theme-switch'
					/>
				</View>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.festivalStripContent}
					style={styles.festivalStrip}
				>
					{FESTIVAL_THEMES.map((meta) => {
						const selected = festivalTheme === meta.id
						const isOff = meta.id === 'none'
						return (
							<Pressable
								key={meta.id}
								accessibilityRole='radio'
								accessibilityState={{ selected }}
								onPress={() => handleSelectFestivalTheme(meta.id)}
								style={[
									styles.festivalCard,
									{
										backgroundColor: selected
											? colors.primaryContainer
											: colors.elevation.level1,
										borderColor: selected
											? isOff
												? colors.primary
												: meta.accentColor
											: colors.outlineVariant,
									},
								]}
								testID={`festival-theme-option-${meta.id}`}
							>
								<View
									style={[
										styles.festivalIconBadge,
										{
											backgroundColor: `${meta.accentColor}20`,
										},
									]}
								>
									<Icon
										source={meta.icon}
										size={18}
										color={meta.accentColor}
									/>
									{!isOff && (
										<View
											style={[
												styles.festivalAccentDot,
												{
													backgroundColor: meta.secondaryAccent,
													borderColor: selected
														? colors.primaryContainer
														: colors.elevation.level1,
												},
											]}
										/>
									)}
								</View>
								<View style={styles.festivalCardText}>
									<Text
										variant='labelLarge'
										numberOfLines={1}
										style={{
											color: selected
												? colors.onPrimaryContainer
												: colors.onSurface,
											fontWeight: selected ? '700' : '500',
										}}
									>
										{meta.name}
									</Text>
									<Text
										variant='labelSmall'
										numberOfLines={1}
										style={{
											color: selected
												? colors.onPrimaryContainer
												: colors.onSurfaceVariant,
											opacity: selected ? 0.85 : 0.9,
										}}
									>
										{meta.shortTag}
									</Text>
								</View>
							</Pressable>
						)
					})}
				</ScrollView>
				{isFestivalActive &&
					festivalExpanded &&
					activeFestivalMeta.panelCopy && (
						<Animated.View
							entering={FadeIn.duration(180)}
							exiting={FadeOut.duration(140)}
							layout={LinearTransition.duration(200)}
							style={[
								styles.christmasPanel,
								{
									backgroundColor: colors.elevation.level1,
									borderColor: colors.outlineVariant,
								},
							]}
						>
							<View style={styles.panelSwitchRow}>
								<View style={styles.panelSwitchText}>
									<Text
										variant='labelLarge'
										style={{ color: colors.onSurface }}
									>
										{activeFestivalMeta.panelCopy.playerThemeTitle}
									</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										{activeFestivalMeta.panelCopy.playerThemeDesc}
									</Text>
								</View>
								<UniversalSwitch
									value={enablePlayerFestivalTheme}
									onValueChange={(value) => {
										void Haptics.performHaptics(
											Haptics.AndroidHaptics.Context_Click,
										)
										setSettings({
											enablePlayerFestivalTheme: value,
											enablePlayerChristmasTheme: value,
										})
									}}
									testID='player-christmas-theme-switch'
								/>
							</View>

							<View
								style={[
									styles.panelDivider,
									{ backgroundColor: colors.outlineVariant },
								]}
							/>

							<View style={styles.panelSwitchRow}>
								<View style={styles.panelSwitchText}>
									<Text
										variant='labelLarge'
										style={{ color: colors.onSurface }}
									>
										{activeFestivalMeta.panelCopy.ambientToggleTitle}
									</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										{activeFestivalMeta.panelCopy.ambientToggleDesc}
									</Text>
								</View>
								<UniversalSwitch
									value={enableFestivalAmbientEffect}
									onValueChange={(value) => {
										void Haptics.performHaptics(
											Haptics.AndroidHaptics.Context_Click,
										)
										setSettings({
											enableFestivalAmbientEffect: value,
											enableChristmasSnow: value,
										})
									}}
									testID='christmas-snow-switch'
								/>
							</View>

							<View
								pointerEvents={enableFestivalAmbientEffect ? 'auto' : 'none'}
								style={[
									styles.panelSection,
									!enableFestivalAmbientEffect && styles.panelSectionDisabled,
								]}
							>
								<View style={styles.panelHeaderRow}>
									<Text
										variant='labelLarge'
										style={{ color: colors.onSurface }}
									>
										{activeFestivalMeta.panelCopy.ambientSpeedTitle}
									</Text>
									<Text
										variant='labelSmall'
										style={{ color: colors.primary, fontWeight: '600' }}
									>
										{formatAmbientSpeedLabel(displayAmbientSpeed)}
									</Text>
								</View>
								<View style={styles.chipRow}>
									{AMBIENT_SPEED_PRESETS.map((preset) => {
										const selected =
											Math.abs(displayAmbientSpeed - preset.value) <= 0.015
										return (
											<Pressable
												key={preset.key}
												accessibilityRole='radio'
												accessibilityState={{ selected }}
												onPress={() => handleAmbientSpeedPreset(preset.value)}
												style={[
													styles.optionChip,
													{
														backgroundColor: selected
															? colors.primaryContainer
															: colors.surfaceVariant,
														borderColor: selected
															? colors.primary
															: colors.outlineVariant,
													},
												]}
											>
												<Text
													variant='labelMedium'
													style={{
														color: selected
															? colors.onPrimaryContainer
															: colors.onSurfaceVariant,
														fontWeight: selected ? '600' : '400',
													}}
												>
													{preset.label}
												</Text>
											</Pressable>
										)
									})}
								</View>
								<Slider
									minimumValue={0.7}
									maximumValue={1.3}
									step={0}
									value={sliderSeedSpeed}
									minimumTrackTintColor={colors.primary}
									onValueChange={handleAmbientSpeedSlide}
									style={styles.christmasSlider}
								/>
								<View style={styles.sliderScaleRow}>
									<Text
										variant='labelSmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										慢 0.7x
									</Text>
									<Text
										variant='labelSmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										中 1.0x
									</Text>
									<Text
										variant='labelSmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										快 1.3x
									</Text>
								</View>
							</View>

							<View
								style={[
									styles.panelDivider,
									{ backgroundColor: colors.outlineVariant },
								]}
							/>

							<View style={styles.panelSection}>
								<Text
									variant='labelLarge'
									style={{ color: colors.onSurface }}
								>
									未播放歌曲时灯带
								</Text>
								<View style={styles.chipRow}>
									{IDLE_LIGHT_OPTIONS.map((option) => {
										const selected = festivalLightsIdleMode === option.key
										return (
											<Pressable
												key={option.key}
												accessibilityRole='radio'
												accessibilityState={{ selected }}
												onPress={() => {
													void Haptics.performHaptics(
														Haptics.AndroidHaptics.Context_Click,
													)
													setSettings({
														festivalLightsIdleMode: option.key,
														christmasLightsIdleMode: option.key,
													})
												}}
												style={[
													styles.optionChip,
													{
														backgroundColor: selected
															? colors.primaryContainer
															: colors.surfaceVariant,
														borderColor: selected
															? colors.primary
															: colors.outlineVariant,
													},
												]}
											>
												<Text
													variant='labelMedium'
													style={{
														color: selected
															? colors.onPrimaryContainer
															: colors.onSurfaceVariant,
														fontWeight: selected ? '600' : '400',
													}}
												>
													{option.label}
												</Text>
											</Pressable>
										)
									})}
								</View>
							</View>

							<View style={styles.panelSection}>
								<Text
									variant='labelLarge'
									style={{ color: colors.onSurface }}
								>
									播放歌曲时灯带
								</Text>
								<View style={styles.chipRow}>
									{PLAYING_LIGHT_OPTIONS.map((option) => {
										const selected = festivalLightsPlayingMode === option.key
										return (
											<Pressable
												key={option.key}
												accessibilityRole='radio'
												accessibilityState={{ selected }}
												onPress={() => {
													void Haptics.performHaptics(
														Haptics.AndroidHaptics.Context_Click,
													)
													setSettings({
														festivalLightsPlayingMode: option.key,
														christmasLightsPlayingMode: option.key,
													})
												}}
												style={[
													styles.optionChip,
													{
														backgroundColor: selected
															? colors.primaryContainer
															: colors.surfaceVariant,
														borderColor: selected
															? colors.primary
															: colors.outlineVariant,
													},
												]}
											>
												<Text
													variant='labelMedium'
													numberOfLines={1}
													style={{
														color: selected
															? colors.onPrimaryContainer
															: colors.onSurfaceVariant,
														fontWeight: selected ? '600' : '400',
													}}
												>
													{option.label}
												</Text>
											</Pressable>
										)
									})}
								</View>
							</View>
						</Animated.View>
					)}

				<SettingsSectionTitle title='主题色' />
				<ThemeColorSection />
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>背景色自适应</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							背景随主题色自动调整
						</Text>
					</View>
					<UniversalSwitch
						value={adaptiveBackground}
						onValueChange={(value) =>
							setSettings({ adaptiveBackground: value })
						}
						testID='adaptive-background-switch'
					/>
				</View>

				<SettingsSectionTitle title='背景图片' />
				<View style={styles.buttonGroup}>
					<Button
						mode='outlined'
						onPress={() => setCustomBgModalVisible(true)}
						testID='custom-background-button'
					>
						自定义图片
					</Button>
					<Button
						mode='outlined'
						disabled={!hasCustomBackground}
						textColor={!hasCustomBackground ? undefined : colors.error}
						onPress={handleResetCustomBackground}
						testID='reset-background-button'
					>
						恢复默认背景
					</Button>
				</View>

				<SettingsSectionTitle title='主题装扮' />
				<ThemeSection />

				<SettingsSectionTitle title='个性字体' />
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>独立挂载字体</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							分别设置界面与歌词字体
						</Text>
					</View>
					<UniversalSwitch
						value={separateCustomFonts}
						onValueChange={(value) =>
							setSettings({ separateCustomFonts: value })
						}
						testID='separate-custom-fonts-switch'
					/>
				</View>
				{!separateCustomFonts ? (
					<>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant, marginTop: 12 }}
						>
							{hasAppCustomFont
								? `当前字体：${customFontDisplayName || customFontFamily}`
								: '系统默认字体，支持导入 .ttf、.ttc'}
						</Text>
						<View style={styles.buttonGroup}>
							<Button
								mode='outlined'
								loading={importingFontTarget === 'app'}
								disabled={importingFontTarget !== null}
								onPress={() => void handleImportCustomFont('app')}
								testID='custom-app-font-button'
							>
								自定义字体
							</Button>
							<Button
								mode='outlined'
								disabled={!hasAppCustomFont || importingFontTarget !== null}
								textColor={
									!hasAppCustomFont || importingFontTarget !== null
										? undefined
										: colors.error
								}
								onPress={handleResetAppFont}
								testID='reset-app-font-button'
							>
								恢复默认字体
							</Button>
						</View>
					</>
				) : (
					<>
						<Text style={styles.fontSubTitle}>App 界面字体</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant, marginTop: 6 }}
						>
							{hasAppCustomFont
								? `当前：${customFontDisplayName || customFontFamily}`
								: '系统默认字体，支持导入 .ttf、.ttc'}
						</Text>
						<View style={styles.buttonGroup}>
							<Button
								mode='outlined'
								loading={importingFontTarget === 'app'}
								disabled={importingFontTarget !== null}
								onPress={() => void handleImportCustomFont('app')}
								testID='custom-app-font-button'
							>
								自定义界面字体
							</Button>
							<Button
								mode='outlined'
								disabled={!hasAppCustomFont || importingFontTarget !== null}
								textColor={
									!hasAppCustomFont || importingFontTarget !== null
										? undefined
										: colors.error
								}
								onPress={handleResetAppFont}
								testID='reset-app-font-button'
							>
								恢复默认界面字体
							</Button>
						</View>

						<Text style={[styles.fontSubTitle, { marginTop: 20 }]}>
							歌词字体
						</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant, marginTop: 6 }}
						>
							{hasLyricsCustomFont
								? `当前：${lyricsCustomFontDisplayName || lyricsCustomFontFamily}`
								: '系统默认字体，支持导入 .ttf、.ttc'}
						</Text>
						<View style={styles.buttonGroup}>
							<Button
								mode='outlined'
								loading={importingFontTarget === 'lyrics'}
								disabled={importingFontTarget !== null}
								onPress={() => void handleImportCustomFont('lyrics')}
								testID='custom-lyrics-font-button'
							>
								自定义歌词字体
							</Button>
							<Button
								mode='outlined'
								disabled={!hasLyricsCustomFont || importingFontTarget !== null}
								textColor={
									!hasLyricsCustomFont || importingFontTarget !== null
										? undefined
										: colors.error
								}
								onPress={handleResetLyricsFont}
								testID='reset-lyrics-font-button'
							>
								恢复默认歌词字体
							</Button>
						</View>
					</>
				)}
			</ScrollView>

			<CustomBackgroundModal
				visible={customBgModalVisible}
				onDismiss={() => setCustomBgModalVisible(false)}
			/>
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
	settingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 16,
	},
	settingTextContainer: {
		flex: 1,
		marginRight: 16,
	},
	titleWithExpand: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		flexWrap: 'wrap',
	},
	expandPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 2,
		paddingHorizontal: 8,
		paddingVertical: 2,
		borderRadius: 999,
	},
	festivalStrip: {
		marginTop: 12,
		marginHorizontal: -4,
	},
	festivalStripContent: {
		paddingHorizontal: 4,
		gap: 10,
	},
	festivalCard: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		borderRadius: 14,
		borderWidth: 1.25,
		minWidth: 112,
	},
	festivalIconBadge: {
		width: 34,
		height: 34,
		borderRadius: 17,
		alignItems: 'center',
		justifyContent: 'center',
		position: 'relative',
	},
	festivalAccentDot: {
		position: 'absolute',
		right: -1,
		bottom: -1,
		width: 10,
		height: 10,
		borderRadius: 5,
		borderWidth: 1.5,
	},
	festivalCardText: {
		gap: 1,
	},
	christmasPanel: {
		marginTop: 12,
		padding: 14,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		gap: 14,
	},
	panelSection: {
		gap: 8,
	},
	panelSectionDisabled: {
		opacity: 0.45,
	},
	panelSwitchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	panelSwitchText: {
		flex: 1,
		gap: 2,
	},
	panelHeaderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	chipRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	optionChip: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 7,
		paddingHorizontal: 6,
		borderRadius: 999,
		borderWidth: 1,
	},
	christmasSlider: {
		width: '100%',
		height: 32,
	},
	sliderScaleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: -4,
	},
	panelDivider: {
		height: StyleSheet.hairlineWidth,
		width: '100%',
		opacity: 0.6,
	},
	buttonGroup: {
		marginTop: 12,
		gap: 12,
	},
	fontSubTitle: {
		marginTop: 12,
		fontWeight: '600',
	},
})
