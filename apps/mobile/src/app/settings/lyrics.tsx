import { Orpheus } from '@bbplayer/orpheus'
import {
	Button as SwiftUIButton,
	Host as SwiftUIHost,
	Image as SwiftUIImage,
	Popover as SwiftUIPopover,
	RNHostView,
} from '@expo/ui/swift-ui'
import {
	buttonStyle,
	contentShape,
	frame,
	shapes,
} from '@expo/ui/swift-ui/modifiers'
import { useFocusEffect, useRouter } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
	AppState,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	useColorScheme,
	View,
} from 'react-native'
import { Appbar, Icon, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { alert } from '@/components/modals/AlertModal'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useAppStore } from '@/hooks/stores/useAppStore'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import lyricService from '@/lib/services/lyricService'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

const LYRIC_CONTROL_MODE_OPTIONS = [
	{ value: 'always', label: '保持显示' },
	{ value: 'auto-hide', label: '关闭后3s自动隐藏' },
	{ value: 'never', label: '永不显示' },
] as const

function applyStatusBarLyricsProvider(
	provider: 'superlyric' | 'lyricon' | 'meizu',
	syncStates: () => void,
) {
	try {
		Orpheus.statusBarLyricsProvider = provider
		syncStates()
	} catch (e) {
		toastAndLogError('设置失败', e, 'Settings')
	}
}

export default function LyricsSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const colorScheme = useColorScheme()
	const isDarkPopover = colorScheme === 'dark'
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const lyriconConnectionToast = useRef<string | number | null>(null)
	const finishLyriconConnectionToast = useCallback((connected = false) => {
		const id = lyriconConnectionToast.current
		if (id === null) return
		lyriconConnectionToast.current = null
		if (connected) {
			toast.success('已连接词幕', { id, duration: 2000 })
		} else {
			toast.dismiss(id)
		}
	}, [])

	const [isDesktopLyricsShown, setIsDesktopLyricsShown] = useState(
		Orpheus.isDesktopLyricsShown,
	)
	const [isDesktopLyricsLocked, setIsDesktopLyricsLocked] = useState(
		Orpheus.isDesktopLyricsLocked,
	)
	const [isStatusBarLyricsEnabled, setIsStatusBarLyricsEnabled] = useState(
		Orpheus.isStatusBarLyricsEnabled,
	)
	const [isCarLyricsEnabled, setIsCarLyricsEnabled] = useState(
		Orpheus.isCarLyricsEnabled,
	)
	const [isSuperLyricApiEnabled, setIsSuperLyricApiEnabled] = useState(
		Orpheus.isSuperLyricApiEnabled,
	)
	const [isLyriconApiEnabled, setIsLyriconApiEnabled] = useState(
		Orpheus.isLyriconApiEnabled,
	)
	const [statusBarLyricsProvider, setStatusBarLyricsProvider] = useState(
		Orpheus.statusBarLyricsProvider ?? 'lyricon',
	)

	const lyricSource = useAppStore((state) => state.settings.lyricSource)
	const enableVerbatimLyrics = useAppStore(
		(state) => state.settings.enableVerbatimLyrics,
	)
	const enableAppleStyleLyrics = useAppStore(
		(state) => state.settings.enableAppleStyleLyrics,
	)
	const lyricControlButtonMode = useAppStore(
		(state) => state.settings.lyricControlButtonMode ?? 'always',
	)
	const lyricsTextAlign = useAppStore(
		(state) => state.settings.lyricsTextAlign ?? 'left',
	)
	const lyricsLineSpacing = useAppStore(
		(state) => state.settings.lyricsLineSpacing ?? 'normal',
	)
	const [lyricControlMenuOpen, setLyricControlMenuOpen] = useState(false)
	const setSettings = useAppStore((state) => state.setSettings)

	const isStatusBarLyricsProviderActive =
		statusBarLyricsProvider === 'lyricon'
			? isLyriconApiEnabled
			: statusBarLyricsProvider === 'meizu'
				? true
				: isSuperLyricApiEnabled
	const isLyriconConnecting =
		statusBarLyricsProvider === 'lyricon' &&
		isStatusBarLyricsEnabled &&
		!isLyriconApiEnabled

	const inactiveStatusBarLyricsProviderText =
		statusBarLyricsProvider === 'lyricon'
			? isLyriconConnecting
				? '（正在连接词幕…）'
				: '（未连接词幕模块）'
			: statusBarLyricsProvider === 'meizu'
				? '（仅支持 Flyme / 魅族状态栏歌词）'
				: '（需安装 SuperLyric 模块）'

	// Lyricon tries to connect when enabled; a failed attempt turns the setting off.
	const isStatusBarLyricsSwitchDisabled =
		statusBarLyricsProvider !== 'lyricon' && !isStatusBarLyricsProviderActive

	const syncStates = useCallback(async () => {
		if (
			Orpheus.statusBarLyricsProvider !== 'lyricon' ||
			!Orpheus.isStatusBarLyricsEnabled ||
			Orpheus.isLyriconApiEnabled
		) {
			finishLyriconConnectionToast(
				Orpheus.statusBarLyricsProvider === 'lyricon' &&
					Orpheus.isStatusBarLyricsEnabled &&
					Orpheus.isLyriconApiEnabled,
			)
		}
		const hasPermission = await Orpheus.checkOverlayPermission()
		// UI 开关仅在「设置开启」且「有权限」时显示为 ON
		setIsDesktopLyricsShown(Orpheus.isDesktopLyricsShown && hasPermission)
		setIsDesktopLyricsLocked(Orpheus.isDesktopLyricsLocked)
		setIsStatusBarLyricsEnabled(Orpheus.isStatusBarLyricsEnabled)
		setIsCarLyricsEnabled(Orpheus.isCarLyricsEnabled)
		setIsSuperLyricApiEnabled(Orpheus.isSuperLyricApiEnabled)
		setIsLyriconApiEnabled(Orpheus.isLyriconApiEnabled)
		setStatusBarLyricsProvider(Orpheus.statusBarLyricsProvider ?? 'lyricon')
	}, [finishLyriconConnectionToast])

	const providerMenu = useMenuActions([
		{
			title: `SuperLyric${!isSuperLyricApiEnabled ? '（未激活）' : ''}`,
			state: statusBarLyricsProvider === 'superlyric' ? 'on' : 'off',
			onPress: () => applyStatusBarLyricsProvider('superlyric', syncStates),
		},
		{
			title: `词幕 (Lyricon)${statusBarLyricsProvider === 'lyricon' && !isLyriconApiEnabled ? '（未连接）' : ''}`,
			state: statusBarLyricsProvider === 'lyricon' ? 'on' : 'off',
			onPress: () => applyStatusBarLyricsProvider('lyricon', syncStates),
		},
		{
			title: '魅族状态栏歌词',
			state: statusBarLyricsProvider === 'meizu' ? 'on' : 'off',
			onPress: () => applyStatusBarLyricsProvider('meizu', syncStates),
		},
	])

	const lyricControlModeLabel =
		lyricControlButtonMode === 'auto-hide'
			? '关闭后3s自动隐藏'
			: lyricControlButtonMode === 'never'
				? '永不显示'
				: '保持显示'

	const lyricControlModeMenu = useMenuActions([
		{
			title: '保持显示',
			state: lyricControlButtonMode === 'always' ? 'on' : 'off',
			onPress: () => setSettings({ lyricControlButtonMode: 'always' }),
		},
		{
			title: '关闭后3s自动隐藏',
			state: lyricControlButtonMode === 'auto-hide' ? 'on' : 'off',
			onPress: () => setSettings({ lyricControlButtonMode: 'auto-hide' }),
		},
		{
			title: '永不显示',
			state: lyricControlButtonMode === 'never' ? 'on' : 'off',
			onPress: () => setSettings({ lyricControlButtonMode: 'never' }),
		},
	])

	const lyricSourceMenu = useMenuActions([
		{
			title: '网易云音乐',
			state: lyricSource === 'netease' ? 'on' : 'off',
			onPress: () => setSettings({ lyricSource: 'netease' }),
		},
		{
			title: 'QQ 音乐',
			state: lyricSource === 'qqmusic' ? 'on' : 'off',
			onPress: () => setSettings({ lyricSource: 'qqmusic' }),
		},
		{
			title: '酷狗音乐',
			state: lyricSource === 'kugou' ? 'on' : 'off',
			onPress: () => setSettings({ lyricSource: 'kugou' }),
		},
		{
			title: '自动 (选择最先返回的数据源)',
			state: lyricSource === 'auto' ? 'on' : 'off',
			onPress: () => {
				setSettings({ lyricSource: 'auto' })
				toast.info(
					'「自动」的意思是：选择最先返回的数据源，但不会考虑匹配度，所以不保证结果一定是最好的',
				)
			},
		},
	])

	const enableDesktopLyrics = async () => {
		try {
			const hasPermission = await Orpheus.checkOverlayPermission()
			if (hasPermission) {
				await Orpheus.showDesktopLyrics()
				void syncStates()
				// 立即推送当前正在播放的歌词，不等下一首
				const currentTrack = await Orpheus.getCurrentTrack()
				if (currentTrack) {
					void lyricService.pushLyricsToOverlays(currentTrack.id)
				}
				return
			}
			alert(
				'桌面歌词',
				'启用桌面歌词需要启用悬浮窗权限。跳转到设置后，请找到 BBPlayer，并允许显示悬浮窗',
				[
					{ text: '取消' },
					{
						text: '去设置',
						onPress: async () => {
							await Orpheus.requestOverlayPermission()
						},
					},
				],
				{ cancelable: true },
			)
		} catch (e) {
			toastAndLogError('设置桌面歌词失败', e, 'Settings')
		}
	}

	useEffect(() => {
		const listener = AppState.addEventListener('change', (state) => {
			if (state === 'active') {
				void syncStates()
			}
		})

		const statusListener = Orpheus.addListener(
			'onStatusBarLyricsStatusChanged',
			() => {
				void syncStates()
			},
		)

		return () => {
			listener.remove()
			statusListener.remove()
		}
	}, [syncStates])

	useFocusEffect(
		useCallback(() => {
			void syncStates()
			return () => finishLyriconConnectionToast()
		}, [syncStates, finishLyriconConnectionToast]),
	)

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='歌词设置' />
			</Appbar.Header>
			<ScrollView
				style={styles.scrollView}
				contentContainerStyle={[
					styles.scrollContent,
					{ paddingBottom: insets.bottom + (haveTrack ? 70 + 20 : 20) },
				]}
			>
				<SettingsSectionTitle
					title='歌词显示'
					first
				/>
				<View style={styles.settingRow}>
					<Text>显示逐字歌词</Text>
					<UniversalSwitch
						value={enableVerbatimLyrics}
						onValueChange={() =>
							setSettings({ enableVerbatimLyrics: !enableVerbatimLyrics })
						}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flex: 1, marginRight: 16 }}>
						<Text>Apple Music 风格歌词</Text>
						<Text
							style={{
								fontSize: 12,
								opacity: 0.55,
								marginTop: 4,
							}}
						>
							弹簧缩放、逐字高亮与间奏呼吸点效果
						</Text>
					</View>
					<UniversalSwitch
						value={enableAppleStyleLyrics}
						onValueChange={() =>
							setSettings({
								enableAppleStyleLyrics: !enableAppleStyleLyrics,
							})
						}
					/>
				</View>
				{Platform.OS === 'android' && (
					<>
						<SettingsSectionTitle title='系统歌词（仅 Android）' />
						<View style={styles.settingRow}>
							<Text>桌面歌词</Text>
							<UniversalSwitch
								value={isDesktopLyricsShown}
								onValueChange={async () => {
									try {
										// 如果当前视觉上是开着的，点击必定是想关掉
										if (isDesktopLyricsShown) {
											await Orpheus.hideDesktopLyrics()
											void syncStates()
										} else {
											// 如果当前视觉上是关着的（可能是没权限，也可能是设置就是关的）
											// 我们统一走 enable 流程（含权限检查）
											await enableDesktopLyrics()
										}
									} catch (e) {
										toastAndLogError('设置失败', e, 'Settings')
									}
								}}
							/>
						</View>
						<View style={styles.settingRow}>
							<Text>桌面歌词锁定</Text>
							<UniversalSwitch
								value={isDesktopLyricsLocked}
								onValueChange={async () => {
									try {
										Orpheus.isDesktopLyricsLocked = !isDesktopLyricsLocked
										await syncStates()
									} catch (e) {
										toastAndLogError('设置失败', e, 'Settings')
									}
								}}
							/>
						</View>
						<View style={styles.settingRow}>
							<View style={{ flex: 1, marginRight: 16 }}>
								<Text>车载歌词</Text>
								<Text
									style={{
										fontSize: 12,
										opacity: 0.55,
										marginTop: 4,
									}}
								>
									将当前歌词显示在媒体标题栏
								</Text>
							</View>
							<UniversalSwitch
								value={isCarLyricsEnabled}
								onValueChange={async () => {
									try {
										const next = !isCarLyricsEnabled
										Orpheus.isCarLyricsEnabled = next
										await syncStates()
										if (next) {
											const currentTrack = await Orpheus.getCurrentTrack()
											if (currentTrack) {
												void lyricService.pushLyricsToOverlays(currentTrack.id)
											}
										}
									} catch (e) {
										toastAndLogError('设置失败', e, 'Settings')
									}
								}}
							/>
						</View>
						<View style={styles.settingRow}>
							<Text>状态栏歌词框架</Text>
							<MenuView {...providerMenu}>
								<IconButton
									icon='playlist-music'
									size={20}
								/>
							</MenuView>
						</View>
						<View style={styles.settingRow}>
							<View style={{ flex: 1, marginRight: 16 }}>
								<Text
									style={
										isStatusBarLyricsSwitchDisabled
											? { opacity: 0.4 }
											: undefined
									}
								>
									状态栏歌词
									{!isStatusBarLyricsProviderActive
										? inactiveStatusBarLyricsProviderText
										: ''}
								</Text>
								{!isStatusBarLyricsProviderActive && !isLyriconConnecting && (
									<Text
										style={{
											fontSize: 12,
											opacity: 0.5,
											marginTop: 4,
											color: colors.primary,
											textDecorationLine: 'underline',
										}}
										onPress={() =>
											WebBrowser.openBrowserAsync(
												'https://bbplayer.roitium.com/guides/lyrics.html#status-bar-lyric',
											)
										}
									>
										{statusBarLyricsProvider === 'lyricon'
											? '开启时尝试连接，失败后自动关闭。点击查看配置文档'
											: '未检测到可用环境，请点击查看配置文档'}
									</Text>
								)}
							</View>
							<UniversalSwitch
								disabled={isStatusBarLyricsSwitchDisabled}
								value={isStatusBarLyricsEnabled}
								onValueChange={async () => {
									try {
										const next = !isStatusBarLyricsEnabled
										if (statusBarLyricsProvider === 'lyricon' && next) {
											lyriconConnectionToast.current = toast.loading(
												'正在连接词幕…',
												{
													id: lyriconConnectionToast.current ?? undefined,
													duration: Infinity,
												},
											)
										} else {
											finishLyriconConnectionToast()
										}
										setIsStatusBarLyricsEnabled(next)
										Orpheus.isStatusBarLyricsEnabled = next
										await syncStates()
										if (next) {
											// 立即推送当前歌词
											const currentTrack = await Orpheus.getCurrentTrack()
											if (currentTrack) {
												void lyricService.pushLyricsToOverlays(currentTrack.id)
											}
										}
									} catch (e) {
										finishLyriconConnectionToast()
										setIsStatusBarLyricsEnabled(
											Orpheus.isStatusBarLyricsEnabled,
										)
										toastAndLogError('设置失败', e, 'Settings')
									}
								}}
							/>
						</View>
					</>
				)}
				<SettingsSectionTitle title='歌词来源' />
				<View style={styles.settingRow}>
					<Text>自动匹配的歌词源（不影响手动搜索）</Text>
					<MenuView {...lyricSourceMenu}>
						<IconButton
							icon='playlist-music'
							size={20}
						/>
					</MenuView>
				</View>
				<SettingsSectionTitle title='歌词控制' />
				<View style={styles.settingRow}>
					<View style={{ flex: 1, marginRight: 16 }}>
						<Text>歌词控制按钮显示</Text>
						<Text
							style={{
								fontSize: 12,
								opacity: 0.55,
								marginTop: 4,
							}}
						>
							{`当前：${lyricControlModeLabel}。隐藏后仍可点击原位，长按可在常显/隐藏间切换`}
						</Text>
					</View>
					{Platform.OS === 'ios' ? (
						<SwiftUIHost
							matchContents
							ignoreSafeArea='all'
							colorScheme={isDarkPopover ? 'dark' : 'light'}
						>
							<SwiftUIPopover
								isPresented={lyricControlMenuOpen}
								onIsPresentedChange={setLyricControlMenuOpen}
								attachmentAnchor='bottom'
								arrowEdge='top'
							>
								<SwiftUIPopover.Trigger>
									<SwiftUIButton
										onPress={() => setLyricControlMenuOpen(true)}
										modifiers={[
											buttonStyle('plain'),
											frame({ width: 48, height: 48, alignment: 'center' }),
											contentShape(shapes.rectangle()),
										]}
									>
										<SwiftUIImage
											systemName='chevron.down'
											size={15}
											color={colors.onSurfaceVariant}
										/>
									</SwiftUIButton>
								</SwiftUIPopover.Trigger>
								<SwiftUIPopover.Content>
									<RNHostView matchContents>
										<View style={styles.lyricControlPopoverContent}>
											{LYRIC_CONTROL_MODE_OPTIONS.map((option) => {
												const selected = lyricControlButtonMode === option.value
												return (
													<Pressable
														key={option.value}
														onPress={() => {
															setSettings({
																lyricControlButtonMode: option.value,
															})
															setLyricControlMenuOpen(false)
														}}
														style={({ pressed }) => [
															styles.lyricControlPopoverItem,
															pressed && {
																backgroundColor: isDarkPopover
																	? 'rgba(255, 255, 255, 0.12)'
																	: 'rgba(0, 0, 0, 0.06)',
															},
														]}
													>
														<View style={styles.lyricControlPopoverCheckSlot}>
															{selected ? (
																<Icon
																	source='check'
																	size={18}
																	color={colors.onSurface}
																/>
															) : null}
														</View>
														<Text
															variant='bodyLarge'
															style={{ color: colors.onSurface }}
															numberOfLines={1}
														>
															{option.label}
														</Text>
													</Pressable>
												)
											})}
										</View>
									</RNHostView>
								</SwiftUIPopover.Content>
							</SwiftUIPopover>
						</SwiftUIHost>
					) : (
						<MenuView {...lyricControlModeMenu}>
							<IconButton
								icon='chevron-down'
								size={20}
							/>
						</MenuView>
					)}
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<View style={styles.settingTitleWithChips}>
							<Text>歌词排版</Text>
							<View style={styles.chipGroup}>
								{(
									[
										{ key: 'left', label: '左对齐' },
										{ key: 'center', label: '居中' },
										{ key: 'right', label: '右对齐' },
									] as const
								).map(({ key, label }) => {
									const selected = lyricsTextAlign === key
									return (
										<Pressable
											key={key}
											accessibilityRole='radio'
											accessibilityState={{ selected }}
											onPress={() => setSettings({ lyricsTextAlign: key })}
											style={[
												styles.chip,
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
												variant='labelSmall'
												style={{
													color: selected
														? colors.onPrimaryContainer
														: colors.onSurfaceVariant,
													fontWeight: selected ? '600' : '400',
												}}
											>
												{label}
											</Text>
										</Pressable>
									)
								})}
							</View>
						</View>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							控制歌词文本与间奏点的水平对齐方式
						</Text>
					</View>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<View style={styles.settingTitleWithChips}>
							<Text>歌词疏密</Text>
							<View style={styles.chipGroup}>
								{(
									[
										{ key: 'compact', label: '紧凑' },
										{ key: 'normal', label: '适中' },
										{ key: 'relaxed', label: '宽松' },
									] as const
								).map(({ key, label }) => {
									const selected = lyricsLineSpacing === key
									return (
										<Pressable
											key={key}
											accessibilityRole='radio'
											accessibilityState={{ selected }}
											onPress={() => setSettings({ lyricsLineSpacing: key })}
											style={[
												styles.chip,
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
												variant='labelSmall'
												style={{
													color: selected
														? colors.onPrimaryContainer
														: colors.onSurfaceVariant,
													fontWeight: selected ? '600' : '400',
												}}
											>
												{label}
											</Text>
										</Pressable>
									)
								})}
							</View>
						</View>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							控制歌词行距与译文间距的疏密程度
						</Text>
					</View>
				</View>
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
	settingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 16,
	},
	settingTextContainer: {
		flex: 1,
	},
	settingTitleWithChips: {
		flexDirection: 'row',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: 8,
		marginBottom: 4,
	},
	chipGroup: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	chip: {
		paddingHorizontal: 9,
		paddingVertical: 3,
		borderRadius: 999,
		borderWidth: 1,
	},
	lyricControlPopoverContent: {
		width: 224,
		paddingVertical: 8,
		paddingHorizontal: 8,
	},
	lyricControlPopoverItem: {
		flexDirection: 'row',
		alignItems: 'center',
		minHeight: 44,
		paddingHorizontal: 10,
		paddingVertical: 8,
		borderRadius: 12,
	},
	lyricControlPopoverCheckSlot: {
		width: 24,
		marginRight: 6,
		alignItems: 'center',
		justifyContent: 'center',
	},
})
