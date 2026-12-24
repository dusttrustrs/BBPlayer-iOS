import {
	Orpheus,
	useEqualizerEnabled,
	useSpectrumVisualizerEnabled,
} from '@bbplayer/orpheus'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import {
	PermissionsAndroid,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from 'react-native'
import {
	Appbar,
	Icon,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { alert } from '@/components/modals/AlertModal'
import { formatAudioQualityLabel } from '@/constants/audioQuality'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import usePreferredAudioQuality from '@/hooks/player/usePreferredAudioQuality'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { toastAndLogError } from '@/utils/error-handling'

export default function PlaybackSettingsPage() {
	const router = useRouter()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const openModal = useModalStore((state) => state.open)
	const audioQualityLabel = formatAudioQualityLabel(usePreferredAudioQuality())
	const equalizerEnabled = useEqualizerEnabled()
	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()

	const enableSystemMediaControl = useAppStore(
		(state) =>
			state.settings.enableSystemMediaControl ??
			!state.settings.allowSimultaneousPlayback,
	)
	const allowSimultaneousPlayback = useAppStore(
		(state) => state.settings.allowSimultaneousPlayback,
	)
	const defaultPlayerMode = useAppStore(
		(state) => state.settings.defaultPlayerMode,
	)
	const playerBackgroundStyle = useAppStore((state) =>
		state.settings.playerBackgroundStyle === 'fluid' ? 'fluid' : 'gradient',
	)
	const nowPlayingBarStyle = useAppStore(
		(state) => state.settings.nowPlayingBarStyle,
	)
	const enableSplitPlayerLayout = useAppStore(
		(state) => state.settings.enableSplitPlayerLayout ?? false,
	)
	const enableLongPressCoverSwitchLayout = useAppStore(
		(state) => state.settings.enableLongPressCoverSwitchLayout ?? true,
	)
	const enableImmersivePlayback = useAppStore(
		(state) => state.settings.enableImmersivePlayback ?? false,
	)
	const immersivePlaybackMode = useAppStore(
		(state) => state.settings.immersivePlaybackMode ?? 'manual',
	)
	const enableSwipeToOpenComments = useAppStore(
		(state) => state.settings.enableSwipeToOpenComments ?? true,
	)
	const enableSwipeToSwitchTrack = useAppStore(
		(state) => state.settings.enableSwipeToSwitchTrack ?? true,
	)
	const setSettings = useAppStore((state) => state.setSettings)
	const openPlayerOnTrackPress = useAppStore(
		(state) => state.settings.openPlayerOnTrackPress ?? true,
	)
	const clearQueueKeepPlaying = useAppStore(
		(state) => state.settings.clearQueueKeepPlaying ?? false,
	)
	const enableQueueGrouping = useAppStore(
		(state) => state.settings.enableQueueGrouping ?? true,
	)
	const playEntirePlaylistOnTrackTap = useAppStore(
		(state) => state.settings.playEntirePlaylistOnTrackTap ?? false,
	)
	const rotatePlayerCover = useAppStore(
		(state) => state.settings.rotatePlayerCover ?? false,
	)
	const rotatePlayerCoverDirection = useAppStore(
		(state) => state.settings.rotatePlayerCoverDirection ?? 'cw',
	)
	const spectrumVisualizerStyle = useAppStore((state) =>
		state.settings.spectrumVisualizerStyle === 'wave' ? 'wave' : 'native',
	)
	const enableWavyProgressBar = useAppStore(
		(state) => state.settings.enableWavyProgressBar ?? true,
	)

	const [enablePersistCurrentPosition, setEnablePersistCurrentPosition] =
		useState(Orpheus.restorePlaybackPositionEnabled)
	const [enableLoudnessNormalization, setEnableLoudnessNormalization] =
		useState(Orpheus.loudnessNormalizationEnabled)
	const [enableAutostartPlayOnStart, setEnableAutostartPlayOnStart] = useState(
		Orpheus.autoplayOnStartEnabled,
	)

	const setDefaultPlayerMode = (mode: 'music' | 'podcast') => {
		setSettings({ defaultPlayerMode: mode })
	}

	const menuActions = useMenuActions([
		{
			title: '音乐',
			state: defaultPlayerMode === 'music' ? 'on' : 'off',
			onPress: () => setDefaultPlayerMode('music'),
		},
		{
			title: '播客',
			state: defaultPlayerMode === 'podcast' ? 'on' : 'off',
			onPress: () => setDefaultPlayerMode('podcast'),
		},
	])

	const nowPlayingBarStyleMenu = useMenuActions([
		{
			title: '悬浮（默认）',
			state: nowPlayingBarStyle === 'float' ? 'on' : 'off',
			onPress: () => setSettings({ nowPlayingBarStyle: 'float' }),
		},
		{
			title: '沉浸',
			state: nowPlayingBarStyle === 'bottom' ? 'on' : 'off',
			onPress: () => setSettings({ nowPlayingBarStyle: 'bottom' }),
		},
	])

	const playerBackgroundStyleMenu = useMenuActions([
		{
			title: '流体效果（默认）',
			state: playerBackgroundStyle === 'fluid' ? 'on' : 'off',
			onPress: () => setSettings({ playerBackgroundStyle: 'fluid' }),
		},
		{
			title: '普通渐变',
			state: playerBackgroundStyle === 'gradient' ? 'on' : 'off',
			onPress: () => setSettings({ playerBackgroundStyle: 'gradient' }),
		},
	])

	const handleSpectrumToggle = () => {
		if (enableSpectrumVisualizer) {
			Orpheus.isSpectrumVisualizerEnabled = false
			return
		}

		if (Platform.OS === 'android') {
			void PermissionsAndroid.check(
				PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
			).then((hasPermission) => {
				if (hasPermission) {
					Orpheus.isSpectrumVisualizerEnabled = true
				} else {
					alert(
						'需要麦克风权限',
						'音频频谱功能需要访问麦克风以分析音频数据。这不会录制任何声音。',
						[
							{ text: '取消' },
							{
								text: '确认',
								onPress: () => {
									void PermissionsAndroid.request(
										PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
									).then((granted) => {
										if (granted === PermissionsAndroid.RESULTS.GRANTED) {
											Orpheus.isSpectrumVisualizerEnabled = true
										}
									})
								},
							},
						],
						{ cancelable: true },
					)
				}
			})
		} else {
			Orpheus.isSpectrumVisualizerEnabled = true
		}
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='播放设置' />
			</Appbar.Header>
			<ScrollView
				style={styles.scrollView}
				contentContainerStyle={[
					styles.scrollContent,
					{ paddingBottom: insets.bottom + (haveTrack ? 70 + 20 : 20) },
				]}
			>
				<SettingsSectionTitle
					title='音质与音效'
					first
				/>
				<TouchableRipple
					onPress={() => openModal('AudioQuality', undefined)}
					style={styles.touchableRow}
					testID='settings-audio-quality'
				>
					<View style={styles.settingRowInner}>
						<View style={{ flexShrink: 1, paddingRight: 12 }}>
							<Text>默认音质</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								当前：{audioQualityLabel}（不可用时自动降档）
							</Text>
						</View>
						<View
							pointerEvents='none'
							style={styles.chevronIconWrap}
						>
							<Icon
								source='chevron-right'
								size={20}
								color={colors.onSurfaceVariant}
							/>
						</View>
					</View>
				</TouchableRipple>
				<TouchableRipple
					onPress={() => router.push('/settings/equalizer')}
					style={styles.touchableRow}
					testID='settings-equalizer'
				>
					<View style={styles.settingRowInner}>
						<View style={{ flexShrink: 1, paddingRight: 12 }}>
							<Text>均衡器（10 段）</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								{equalizerEnabled
									? '已开启 · 8 套预设与自定义调音'
									: '已关闭 · 支持预设与自定义调音'}
							</Text>
						</View>
						<View
							pointerEvents='none'
							style={styles.chevronIconWrap}
						>
							<Icon
								source='chevron-right'
								size={20}
								color={colors.onSurfaceVariant}
							/>
						</View>
					</View>
				</TouchableRipple>
				<View style={styles.settingRow}>
					<Text>响度均衡</Text>
					<UniversalSwitch
						value={enableLoudnessNormalization}
						onValueChange={() => {
							try {
								Orpheus.loudnessNormalizationEnabled =
									!enableLoudnessNormalization
							} catch (e) {
								toastAndLogError('设置失败', e, 'Settings')
								return
							}
							setEnableLoudnessNormalization(!enableLoudnessNormalization)
						}}
					/>
				</View>

				<SettingsSectionTitle title='播放行为' />
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1 }}>
						<Text>默认播放器</Text>
						<Text variant='bodySmall'>仅影响后续播放，歌单可单独设置</Text>
					</View>
					<MenuView {...menuActions}>
						<IconButton
							icon='chevron-down'
							size={20}
						/>
					</MenuView>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>点击单曲时直接进入播放界面</Text>
						<Text variant='bodySmall'>关闭后点击单曲将留在当前列表</Text>
					</View>
					<UniversalSwitch
						value={openPlayerOnTrackPress}
						onValueChange={(value) => {
							setSettings({ openPlayerOnTrackPress: value })
						}}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>系统控制中心与灵动岛联动</Text>
						<Text variant='bodySmall'>独占音频输出并支持灵动岛（推荐）</Text>
					</View>
					<UniversalSwitch
						value={enableSystemMediaControl}
						onValueChange={(value) => {
							setSettings({
								enableSystemMediaControl: value,
								allowSimultaneousPlayback: !value,
							})
							void Orpheus.setAllowSimultaneousPlayback(!value)
						}}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>允许与其他软件同时播放</Text>
						<Text variant='bodySmall'>允许混音播放，不占用控制中心</Text>
					</View>
					<UniversalSwitch
						value={allowSimultaneousPlayback}
						onValueChange={(value) => {
							setSettings({
								allowSimultaneousPlayback: value,
								enableSystemMediaControl: !value,
							})
							void Orpheus.setAllowSimultaneousPlayback(value)
						}}
					/>
				</View>

				<SettingsSectionTitle title='播放器' />
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<View style={styles.settingTitleWithChips}>
							<Text>显示音频频谱</Text>
							<View style={styles.spectrumStyleChipGroup}>
								{(
									[
										{ key: 'native', label: '原生' },
										{ key: 'wave', label: '波浪' },
									] as const
								).map(({ key, label }) => {
									const selected = spectrumVisualizerStyle === key
									return (
										<Pressable
											key={key}
											accessibilityRole='radio'
											accessibilityState={{ selected }}
											onPress={() =>
												setSettings({ spectrumVisualizerStyle: key })
											}
											style={[
												styles.spectrumStyleChip,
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
							播放器封面周围显示实时音频频谱
						</Text>
					</View>
					<UniversalSwitch
						value={enableSpectrumVisualizer}
						onValueChange={handleSpectrumToggle}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<View style={styles.settingTitleWithChips}>
							<Text>旋转歌曲封面</Text>
							<View style={styles.spectrumStyleChipGroup}>
								{(
									[
										{ key: 'cw', label: '顺时针' },
										{ key: 'ccw', label: '逆时针' },
									] as const
								).map(({ key, label }) => {
									const selected = rotatePlayerCoverDirection === key
									return (
										<Pressable
											key={key}
											accessibilityRole='radio'
											accessibilityState={{ selected }}
											onPress={() =>
												setSettings({ rotatePlayerCoverDirection: key })
											}
											style={[
												styles.spectrumStyleChip,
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
							{rotatePlayerCoverDirection === 'ccw'
								? '开启后播放时逆时针匀速旋转圆形封面'
								: '开启后播放时顺时针匀速旋转圆形封面'}
						</Text>
					</View>
					<UniversalSwitch
						value={rotatePlayerCover}
						onValueChange={(value) => {
							setSettings({ rotatePlayerCover: value })
						}}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<View style={styles.settingTitleWithChips}>
							<Text>播放器布局控制</Text>
							<View style={styles.spectrumStyleChipGroup}>
								{(
									[
										{ key: false, label: '原生' },
										{ key: true, label: '分栏' },
									] as const
								).map(({ key, label }) => {
									const selected = enableSplitPlayerLayout === key
									return (
										<Pressable
											key={label}
											accessibilityRole='radio'
											accessibilityState={{ selected }}
											onPress={() =>
												setSettings({ enableSplitPlayerLayout: key })
											}
											style={[
												styles.spectrumStyleChip,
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
							开启后长按歌曲封面可切换原生与分栏布局
						</Text>
					</View>
					<UniversalSwitch
						value={enableLongPressCoverSwitchLayout}
						onValueChange={(value) =>
							setSettings({ enableLongPressCoverSwitchLayout: value })
						}
						testID='split-player-layout-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<View style={styles.settingTitleWithChips}>
							<Text>沉浸式播放</Text>
							<View style={styles.spectrumStyleChipGroup}>
								{(
									[
										{ key: 'manual', label: '按需' },
										{ key: 'auto', label: '自动' },
										{ key: 'always', label: '常开' },
									] as const
								).map(({ key, label }) => {
									const selected = immersivePlaybackMode === key
									return (
										<Pressable
											key={key}
											accessibilityRole='radio'
											accessibilityState={{ selected }}
											onPress={() =>
												setSettings({ immersivePlaybackMode: key })
											}
											style={[
												styles.spectrumStyleChip,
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
							{immersivePlaybackMode === 'auto'
								? '进入歌词界面 3 秒后自动进入沉浸模式，可随时手动开关'
								: immersivePlaybackMode === 'always'
									? '每次进入歌词界面默认开启沉浸模式，可随时手动退出'
									: '默认非沉浸模式，可在歌词与分栏页手动点击按钮开关'}
						</Text>
					</View>
					<UniversalSwitch
						value={enableImmersivePlayback}
						onValueChange={(value) =>
							setSettings({ enableImmersivePlayback: value })
						}
						testID='immersive-playback-switch'
					/>
				</View>
				{Platform.OS === 'android' && (
					<View style={styles.settingRow}>
						<Text>选择底部播放条样式</Text>
						<MenuView {...nowPlayingBarStyleMenu}>
							<IconButton
								icon='palette'
								size={20}
							/>
						</MenuView>
					</View>
				)}
				<View style={styles.settingRow}>
					<Text>选择播放器背景样式</Text>
					<MenuView {...playerBackgroundStyleMenu}>
						<IconButton
							icon='palette'
							size={20}
						/>
					</MenuView>
				</View>

				<SettingsSectionTitle title='进度条' />
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>Google 波浪进度条</Text>
						<Text variant='bodySmall'>开启为波浪样式，关闭为平直样式</Text>
					</View>
					<UniversalSwitch
						value={enableWavyProgressBar}
						onValueChange={(value) => {
							setSettings({ enableWavyProgressBar: value })
						}}
					/>
				</View>

				<SettingsSectionTitle title='播放队列' />
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>清空时保留当前播放</Text>
						<Text variant='bodySmall'>清空列表时不中断当前歌曲</Text>
					</View>
					<UniversalSwitch
						value={clearQueueKeepPlaying}
						onValueChange={(value) => {
							setSettings({ clearQueueKeepPlaying: value })
						}}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>分 P 曲目分组捆绑</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							开启后，随机播放时将同一视频的分 P
							曲目捆绑在一起连续播放；手动创建的自定义分组始终生效，不受此开关影响
						</Text>
					</View>
					<UniversalSwitch
						value={enableQueueGrouping}
						onValueChange={(value) => {
							setSettings({ enableQueueGrouping: value })
						}}
						testID='queue-grouping-switch'
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 10 }}>
						<Text>点击歌单曲目加入整个歌单</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							开启后，点击歌单中的任意歌曲会将所属歌单全部歌曲加入播放队列并从该曲开始播放
						</Text>
					</View>
					<UniversalSwitch
						value={playEntirePlaylistOnTrackTap}
						onValueChange={(value) => {
							setSettings({ playEntirePlaylistOnTrackTap: value })
						}}
						testID='play-entire-playlist-switch'
					/>
				</View>

				<SettingsSectionTitle title='手势控制' />
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 12 }}>
						<Text>底部上滑开启评论区</Text>
						<Text variant='bodySmall'>在播放页底部上滑呼出评论区</Text>
					</View>
					<UniversalSwitch
						value={enableSwipeToOpenComments}
						onValueChange={(value) => {
							setSettings({ enableSwipeToOpenComments: value })
						}}
					/>
				</View>
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 12 }}>
						<Text>上下滑动切换歌曲</Text>
						<Text variant='bodySmall'>在播放页上下滑动切换上/下一首</Text>
					</View>
					<UniversalSwitch
						value={enableSwipeToSwitchTrack}
						onValueChange={(value) => {
							setSettings({ enableSwipeToSwitchTrack: value })
						}}
					/>
				</View>

				<SettingsSectionTitle title='启动时行为' />
				<View style={styles.settingRow}>
					<Text>在应用启动时恢复上次播放进度</Text>
					<UniversalSwitch
						value={enablePersistCurrentPosition}
						onValueChange={() => {
							try {
								Orpheus.restorePlaybackPositionEnabled =
									!enablePersistCurrentPosition
							} catch (e) {
								toastAndLogError('设置失败', e, 'Settings')
								return
							}
							setEnablePersistCurrentPosition(!enablePersistCurrentPosition)
						}}
					/>
				</View>
				<View style={styles.settingRow}>
					<Text>软件启动时自动播放（易社死）</Text>
					<UniversalSwitch
						value={enableAutostartPlayOnStart}
						onValueChange={() => {
							try {
								Orpheus.autoplayOnStartEnabled = !enableAutostartPlayOnStart
							} catch (e) {
								toastAndLogError('设置失败', e, 'Settings')
								return
							}
							setEnableAutostartPlayOnStart(!enableAutostartPlayOnStart)
						}}
					/>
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
		marginRight: 16,
	},
	settingTitleWithChips: {
		flexDirection: 'row',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: 8,
		marginBottom: 2,
	},
	spectrumStyleChipGroup: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	spectrumStyleChip: {
		paddingHorizontal: 9,
		paddingVertical: 3,
		borderRadius: 999,
		borderWidth: 1,
	},
	touchableRow: {
		marginTop: 12,
		marginHorizontal: -10,
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 12,
	},
	settingRowInner: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	chevronIconWrap: {
		width: 36,
		height: 36,
		alignItems: 'center',
		justifyContent: 'center',
	},
})
