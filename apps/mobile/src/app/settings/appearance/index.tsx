import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Appbar, Text, useTheme } from 'react-native-paper'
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
	pickAndInstallCustomFont,
	removeCustomFontFiles,
} from '@/lib/theme/customFont'
import toast from '@/utils/toast'

export default function AppearanceSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const [customBgModalVisible, setCustomBgModalVisible] = useState(false)
	const [isImportingFont, setIsImportingFont] = useState(false)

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
	const adaptiveBackground = useAppStore(
		(state) => state.settings.adaptiveBackground ?? false,
	)
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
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
	const hasCustomFont = Boolean(customFontFileName || customFontFamily)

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

	const handleImportCustomFont = async () => {
		if (isImportingFont) return
		setIsImportingFont(true)
		try {
			const installed = await pickAndInstallCustomFont()
			if (!installed) return
			removeCustomFontFiles(installed.fileName)
			setSettings({
				customFontFileName: installed.fileName,
				customFontFamily: installed.familyName,
				customFontDisplayName: installed.displayName,
			})
			toast.success(`已应用字体「${installed.displayName}」`)
		} catch (error) {
			const message =
				error instanceof Error ? error.message : '导入自定义字体失败'
			toast.error(message)
		} finally {
			setIsImportingFont(false)
		}
	}

	const handleResetCustomFont = () => {
		alert(
			'恢复默认字体',
			'确定要清除当前自定义字体并恢复为系统默认字体吗？',
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						removeCustomFontFiles(null)
						setSettings({
							customFontFileName: null,
							customFontFamily: null,
							customFontDisplayName: null,
						})
						toast.success('已恢复默认字体')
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
							针对 iPad 大屏与横屏显示优化，开启后全局任意界面均支持自由横屏切换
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
						<Text>纯白背景</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							仅用于墨水屏
						</Text>
					</View>
					<UniversalSwitch
						value={pureWhiteBackground}
						onValueChange={(value) =>
							setSettings({ pureWhiteBackground: value })
						}
						testID='pure-white-background-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>B站账号卡片透明背景</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							移除「我的」页 B站账号框的深色底色，仅保留头像与文字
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
							移除「我的」页 BBPlayer
							账号卡片的背景底色与边框，使其与页面背景自然融合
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
							将底部导航栏切换为 Material Design 3
							风格的悬浮胶囊样式，自带弹性滑块指示器；关闭时使用默认液态玻璃底栏，默认关闭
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

				<SettingsSectionTitle title='主题色' />
				<ThemeColorSection />
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text
							style={
								pureWhiteBackground
									? { color: colors.onSurfaceDisabled }
									: undefined
							}
						>
							背景色自适应
						</Text>
						<Text
							variant='bodySmall'
							style={{
								color: pureWhiteBackground
									? colors.onSurfaceDisabled
									: colors.onSurfaceVariant,
							}}
						>
							{pureWhiteBackground
								? '墨水屏模式下已禁用'
								: '全局背景色随主题色自适应加深浸润'}
						</Text>
					</View>
					<UniversalSwitch
						value={adaptiveBackground}
						disabled={pureWhiteBackground}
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
						disabled={pureWhiteBackground}
						onPress={() => setCustomBgModalVisible(true)}
						testID='custom-background-button'
					>
						自定义图片
					</Button>
					<Button
						mode='outlined'
						disabled={pureWhiteBackground || !hasCustomBackground}
						textColor={
							pureWhiteBackground || !hasCustomBackground
								? undefined
								: colors.error
						}
						onPress={handleResetCustomBackground}
						testID='reset-background-button'
					>
						恢复默认背景
					</Button>
				</View>

				<SettingsSectionTitle title='主题装扮' />
				<ThemeSection disabled={pureWhiteBackground} />

				<SettingsSectionTitle title='个性字体' />
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant, marginTop: 12 }}
				>
					{hasCustomFont
						? `当前字体：${customFontDisplayName || customFontFamily}`
						: '当前使用系统默认字体，支持导入 .ttf、.ttc 字体文件并全局应用'}
				</Text>
				<View style={styles.buttonGroup}>
					<Button
						mode='outlined'
						loading={isImportingFont}
						disabled={isImportingFont}
						onPress={() => void handleImportCustomFont()}
						testID='custom-font-button'
					>
						自定义字体
					</Button>
					<Button
						mode='outlined'
						disabled={!hasCustomFont || isImportingFont}
						textColor={
							!hasCustomFont || isImportingFont ? undefined : colors.error
						}
						onPress={handleResetCustomFont}
						testID='reset-font-button'
					>
						恢复默认字体
					</Button>
				</View>
			</ScrollView>

			<CustomBackgroundModal
				visible={!pureWhiteBackground && customBgModalVisible}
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
	buttonGroup: {
		marginTop: 16,
		gap: 12,
	},
})
