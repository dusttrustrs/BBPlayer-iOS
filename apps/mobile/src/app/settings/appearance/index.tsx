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
	cleanupUnusedCustomFontFiles,
	pickAndInstallCustomFont,
} from '@/lib/theme/customFont'
import toast from '@/utils/toast'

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
							开启后全局支持横屏与大屏适配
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
							移除「我的」页 B站账号卡片底色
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
							移除「我的」页 BBPlayer 账号卡片底色与边框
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
							使用 MD3 悬浮胶囊底栏，关闭时为液态玻璃底栏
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
								: '背景色随主题色自适应调整'}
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
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>独立挂载字体</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							开启后分别挂载界面与歌词字体，关闭时全局共用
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
		marginTop: 12,
		gap: 12,
	},
	fontSubTitle: {
		marginTop: 12,
		fontWeight: '600',
	},
})
