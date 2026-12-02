import { Orpheus, useEqualizerEnabled } from '@bbplayer/orpheus'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Appbar, Text, TouchableRipple, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import UniversalSwitch from '@/components/common/UniversalSwitch'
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

	const allowSimultaneousPlayback = useAppStore(
		(state) => state.settings.allowSimultaneousPlayback,
	)
	const defaultPlayerMode = useAppStore(
		(state) => state.settings.defaultPlayerMode,
	)
	const enableSwipeToOpenComments = useAppStore(
		(state) => state.settings.enableSwipeToOpenComments ?? true,
	)
	const enableSwipeToSwitchTrack = useAppStore(
		(state) => state.settings.enableSwipeToSwitchTrack ?? true,
	)
	const setSettings = useAppStore((state) => state.setSettings)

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
								当前：{audioQualityLabel}（不可用时自动降档，下载同步生效）
							</Text>
						</View>
						<IconButton
							icon='chevron-right'
							size={20}
						/>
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
									? '已开启 · 支持 8 套内置预设与自定义调音'
									: '已关闭 · 内置 8 套预设，支持自定义 10 段调音'}
							</Text>
						</View>
						<IconButton
							icon='chevron-right'
							size={20}
						/>
					</View>
				</TouchableRipple>

				<SettingsSectionTitle title='播放行为' />
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1 }}>
						<Text>默认播放器</Text>
						<Text variant='bodySmall'>
							仅影响之后开始的播放，歌单可单独设置偏好。
						</Text>
					</View>
					<MenuView {...menuActions}>
						<IconButton
							icon='chevron-down'
							size={20}
						/>
					</MenuView>
				</View>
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
				<View style={styles.settingRow}>
					<Text>允许与其他软件同时播放</Text>
					<UniversalSwitch
						value={allowSimultaneousPlayback}
						onValueChange={(value) => {
							setSettings({ allowSimultaneousPlayback: value })
						}}
					/>
				</View>

				<SettingsSectionTitle title='手势控制' />
				<View style={styles.settingRow}>
					<View style={{ flexShrink: 1, paddingRight: 12 }}>
						<Text>底部上滑开启评论区</Text>
						<Text variant='bodySmall'>
							开启后从音乐播放器底部向上滑动可开启卡片样式评论区，支持向上拉伸为完整评论区（横屏仅占用右侧播放控制区域）。
						</Text>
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
						<Text variant='bodySmall'>
							开启后在歌曲播放界面上下滑动直接进入上一首/下一首歌曲（仿抖音滑动切歌动效）；关闭后禁用切歌滑动手势。
						</Text>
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
})
