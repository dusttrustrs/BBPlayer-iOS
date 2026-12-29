import {
	Orpheus,
	useEqualizerEnabled,
	useSpectrumVisualizerEnabled,
} from '@bbplayer/orpheus'
import Color from 'color'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import {
	PermissionsAndroid,
	Platform,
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
import SlidingSegmentedControl, {
	type SegmentedOption,
} from '@/components/common/SlidingSegmentedControl'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { alert } from '@/components/modals/AlertModal'
import { formatAudioQualityLabel } from '@/constants/audioQuality'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import usePreferredAudioQuality from '@/hooks/player/usePreferredAudioQuality'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerVideoStore } from '@/hooks/stores/usePlayerVideoStore'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { toastAndLogError } from '@/utils/error-handling'

const SPECTRUM_STYLE_OPTIONS: ReadonlyArray<
	SegmentedOption<'native' | 'wave'>
> = [
	{ value: 'native', label: '原生', icon: 'equalizer' },
	{ value: 'wave', label: '波浪', icon: 'sine-wave' },
]

const COVER_ROTATE_DIRECTION_OPTIONS: ReadonlyArray<
	SegmentedOption<'cw' | 'ccw'>
> = [
	{ value: 'cw', label: '顺时针', icon: 'rotate-right' },
	{ value: 'ccw', label: '逆时针', icon: 'rotate-left' },
]

const PLAYER_LAYOUT_OPTIONS: ReadonlyArray<SegmentedOption<boolean>> = [
	{ value: false, label: '原生', icon: 'card-outline' },
	{ value: true, label: '分栏', icon: 'view-split-vertical' },
]

const IMMERSIVE_MODE_OPTIONS: ReadonlyArray<
	SegmentedOption<'manual' | 'auto' | 'always'>
> = [
	{ value: 'manual', label: '按需', icon: 'gesture-tap' },
	{ value: 'auto', label: '自动', icon: 'timer-outline' },
	{ value: 'always', label: '常开', icon: 'fullscreen' },
]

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
	const enableSyncedVideo = useAppStore(
		(state) => state.settings.enableSyncedVideo ?? false,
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
								当前：{audioQualityLabel}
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
								{equalizerEnabled ? '已开启' : '已关闭'}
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
						<Text variant='bodySmall'>默认音频/播客模式</Text>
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
						<Text variant='bodySmall'>关闭后点歌留在当前页</Text>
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
						<Text variant='bodySmall'>独占输出并支持灵动岛</Text>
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
						<Text variant='bodySmall'>混音播放，不占控制中心</Text>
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
				<View
					style={[
						styles.segmentedCard,
						{
							backgroundColor: colors.elevation.level1,
							borderColor: Color(colors.outlineVariant)
								.alpha(0.45)
								.rgb()
								.string(),
						},
					]}
				>
					<View style={styles.segmentedItem}>
						<View style={styles.segmentedTopRow}>
							<View style={styles.segmentedTextContainer}>
								<Text variant='titleSmall'>显示音频频谱</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									封面外圈实时音频频谱
								</Text>
							</View>
							<UniversalSwitch
								value={enableSpectrumVisualizer}
								onValueChange={handleSpectrumToggle}
							/>
						</View>
						<SlidingSegmentedControl
							options={SPECTRUM_STYLE_OPTIONS}
							value={spectrumVisualizerStyle}
							dimmed={!enableSpectrumVisualizer}
							onChange={(value) =>
								setSettings({ spectrumVisualizerStyle: value })
							}
							testID='spectrum-style-segmented'
						/>
					</View>

					<View
						style={[
							styles.cardDivider,
							{
								backgroundColor: Color(colors.outlineVariant)
									.alpha(0.45)
									.rgb()
									.string(),
							},
						]}
					/>

					<View style={styles.segmentedItem}>
						<View style={styles.segmentedTopRow}>
							<View style={styles.segmentedTextContainer}>
								<Text variant='titleSmall'>旋转歌曲封面</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									{rotatePlayerCoverDirection === 'ccw'
										? '播放时逆时针旋转封面'
										: '播放时顺时针旋转封面'}
								</Text>
							</View>
							<UniversalSwitch
								value={rotatePlayerCover}
								onValueChange={(value) => {
									setSettings({ rotatePlayerCover: value })
								}}
							/>
						</View>
						<SlidingSegmentedControl
							options={COVER_ROTATE_DIRECTION_OPTIONS}
							value={rotatePlayerCoverDirection}
							dimmed={!rotatePlayerCover}
							onChange={(value) =>
								setSettings({ rotatePlayerCoverDirection: value })
							}
							testID='cover-rotate-direction-segmented'
						/>
					</View>

					<View
						style={[
							styles.cardDivider,
							{
								backgroundColor: Color(colors.outlineVariant)
									.alpha(0.45)
									.rgb()
									.string(),
							},
						]}
					/>

					<View style={styles.segmentedItem}>
						<View style={styles.segmentedTopRow}>
							<View style={styles.segmentedTextContainer}>
								<Text variant='titleSmall'>播放器布局控制</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									长按封面切换原生与分栏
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
						<SlidingSegmentedControl
							options={PLAYER_LAYOUT_OPTIONS}
							value={enableSplitPlayerLayout}
							onChange={(value) =>
								setSettings({ enableSplitPlayerLayout: value })
							}
							testID='player-layout-segmented'
						/>
					</View>

					<View
						style={[
							styles.cardDivider,
							{
								backgroundColor: Color(colors.outlineVariant)
									.alpha(0.45)
									.rgb()
									.string(),
							},
						]}
					/>

					<View style={styles.segmentedItem}>
						<View style={styles.segmentedTopRow}>
							<View style={styles.segmentedTextContainer}>
								<Text variant='titleSmall'>沉浸式播放</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									{immersivePlaybackMode === 'auto'
										? '进歌词页 3 秒后自动沉浸'
										: immersivePlaybackMode === 'always'
											? '进歌词页默认沉浸模式'
											: '在歌词页手动切换沉浸'}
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
						<SlidingSegmentedControl
							options={IMMERSIVE_MODE_OPTIONS}
							value={immersivePlaybackMode}
							dimmed={!enableImmersivePlayback}
							onChange={(value) =>
								setSettings({ immersivePlaybackMode: value })
							}
							testID='immersive-mode-segmented'
						/>
					</View>

					<View
						style={[
							styles.cardDivider,
							{
								backgroundColor: Color(colors.outlineVariant)
									.alpha(0.45)
									.rgb()
									.string(),
							},
						]}
					/>

					<View style={styles.segmentedItem}>
						<View style={styles.segmentedTopRow}>
							<View style={styles.segmentedTextContainer}>
								<Text variant='titleSmall'>MV模式</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									开启后双击封面可同步播放 B 站视频与弹幕
								</Text>
							</View>
							<UniversalSwitch
								value={enableSyncedVideo}
								onValueChange={(value) => {
									setSettings({ enableSyncedVideo: value })
									if (!value) {
										usePlayerVideoStore.getState().closeVideo()
									}
								}}
								testID='synced-video-switch'
							/>
						</View>
					</View>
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
						<Text variant='bodySmall'>关闭后使用平直进度条</Text>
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
						<Text variant='bodySmall'>清空队列不中断当前歌曲</Text>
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
							随机播放时捆绑同视频分 P（自定义分组始终生效）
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
							点歌时将所属歌单全部加入队列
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
						<Text variant='bodySmall'>播放页底部上滑打开评论</Text>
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
						<Text variant='bodySmall'>播放页上下滑切歌</Text>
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
	segmentedCard: {
		marginTop: 14,
		padding: 14,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		gap: 14,
	},
	segmentedItem: {
		gap: 10,
	},
	segmentedTopRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	segmentedTextContainer: {
		flex: 1,
		gap: 3,
	},
	cardDivider: {
		height: StyleSheet.hairlineWidth,
		width: '100%',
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
