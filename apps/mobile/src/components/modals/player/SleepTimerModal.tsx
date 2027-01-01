import { Orpheus } from '@bbplayer/orpheus'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Dialog, Text, TextInput, useTheme } from 'react-native-paper'

import Button from '@/components/common/Button'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { useSleepTimer } from '@/hooks/queries/orpheus'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import { storage } from '@/utils/mmkv'
import { formatDurationToHHMMSS } from '@/utils/time'
import toast from '@/utils/toast'

const PRESET_DURATIONS = [15, 30, 45, 60] // in minutes
const SLEEP_TIMER_FINISH_TRACK_PREF_KEY = 'sleep_timer_finish_track_pref'

const SleepTimerModal = () => {
	const { colors } = useTheme()
	const close = useModalStore((state) => state.close)
	const { data: timer, refetch } = useSleepTimer()
	const [finishTrack, setFinishTrack] = useState(
		() => storage.getBoolean(SLEEP_TIMER_FINISH_TRACK_PREF_KEY) ?? false,
	)
	const checked = timer ? timer.finishTrack : finishTrack
	const sleepTimerEndAt = timer?.waiting ? null : (timer?.endAt ?? null)
	const [remainingTime, setRemainingTime] = useState<number | null>(null)
	const [customInputVisible, setCustomInputVisible] = useState(false)
	const [customMinutes, setCustomMinutes] = useState('')

	useEffect(() => {
		if (!sleepTimerEndAt) {
			setRemainingTime(null)
			return
		}

		const update = () =>
			setRemainingTime(
				Math.max(0, Math.ceil((sleepTimerEndAt - Date.now()) / 1000)),
			)

		update()
		const interval = setInterval(update, 1000)

		return () => clearInterval(interval)
	}, [sleepTimerEndAt])

	const startTimer = async (durationMs: number, afterTrack: boolean) => {
		if (afterTrack && Orpheus.setSleepTimerAfterTrack) {
			await Orpheus.setSleepTimerAfterTrack(durationMs)
		} else {
			await Orpheus.setSleepTimer(durationMs)
		}

		await refetch()
	}

	const applyFinishTrack = async (nextChecked: boolean) => {
		if (timer?.waiting) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		storage.set(SLEEP_TIMER_FINISH_TRACK_PREF_KEY, nextChecked)
		setFinishTrack(nextChecked)

		if (!timer || timer.endAt === null) {
			return
		}

		try {
			await startTimer(Math.max(1000, timer.endAt - Date.now()), nextChecked)
			toast.info(
				nextChecked
					? '已开启「播完当前曲目后停止」'
					: '已关闭「播完当前曲目后停止」',
			)
		} catch (e) {
			toastAndLogError('更新定时器失败', e, 'Modal.SleepTimer')
		}
	}

	const handleSetTimer = async (minutes: number) => {
		try {
			await startTimer(minutes * 60 * 1000, checked)
			toast.success(
				checked
					? `定时 ${minutes} 分钟，播完当前曲目后停止`
					: `定时 ${minutes} 分钟后关闭`,
			)
			close('SleepTimer')
		} catch (e) {
			toastAndLogError('设置定时器失败', e, 'Modal.SleepTimer')
		}
	}

	const handleCancelTimer = async () => {
		try {
			await Orpheus.cancelSleepTimer()
			await refetch()
			toast.success('取消定时器成功')
			close('SleepTimer')
		} catch (e) {
			toastAndLogError('取消定时器失败', e, 'Modal.SleepTimer')
		}
	}

	const supportsFinishTrack = Boolean(Orpheus.setSleepTimerAfterTrack)

	return (
		<>
			<Dialog.Title>定时关闭</Dialog.Title>
			<Dialog.Content>
				{timer?.waiting ? (
					<Text style={styles.promptText}>当前曲目播完后将自动停止</Text>
				) : remainingTime ? (
					<View style={styles.remainingTimeContainer}>
						<Text variant='headlineMedium'>
							剩余 {formatDurationToHHMMSS(remainingTime)}
						</Text>
					</View>
				) : (
					<Text style={styles.promptText}>选择一个预设时间或自定义</Text>
				)}
				{supportsFinishTrack && (
					<Pressable
						testID='sleep-timer-finish-track'
						accessibilityRole='switch'
						accessibilityState={{ checked, disabled: Boolean(timer?.waiting) }}
						disabled={Boolean(timer?.waiting)}
						onPress={() => void applyFinishTrack(!checked)}
						style={({ pressed }) => [
							styles.finishTrackRow,
							{
								backgroundColor: colors.surfaceVariant,
								opacity: timer?.waiting ? 0.6 : pressed ? 0.84 : 1,
							},
						]}
					>
						<View style={styles.finishTrackTextCol}>
							<Text
								variant='bodyMedium'
								style={{ color: colors.onSurface }}
							>
								播完当前曲目后停止
							</Text>
							{timer?.waiting && (
								<Text
									variant='labelSmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									计时已到，等待当前曲目播完
								</Text>
							)}
						</View>
						<UniversalSwitch
							value={checked}
							disabled={Boolean(timer?.waiting)}
							onValueChange={(value) => void applyFinishTrack(value)}
						/>
					</Pressable>
				)}
				<View style={styles.presetContainer}>
					{PRESET_DURATIONS.map((minutes) => (
						// On iOS, Paper's Surface moves flexBasis to its inner column,
						// where the percentage would set the button's height instead.
						<View
							key={minutes}
							style={styles.presetButton}
						>
							<Button
								testID='sleep-timer-preset'
								mode='contained-tonal'
								onPress={() => handleSetTimer(minutes)}
							>
								{minutes}
								{'\u2009'}分钟
							</Button>
						</View>
					))}
				</View>
				{customInputVisible ? (
					<View style={styles.customInputContainer}>
						<TextInput
							label='分钟'
							value={customMinutes}
							onChangeText={setCustomMinutes}
							keyboardType='numeric'
							autoFocus
							mode='outlined'
							style={styles.customInput}
						/>
						<Button
							testID='sleep-timer-custom-confirm'
							mode='contained'
							onPress={async () => {
								const minutes = parseInt(customMinutes, 10)

								if (!isNaN(minutes) && minutes > 0) {
									await handleSetTimer(minutes)
								}
							}}
						>
							设置
						</Button>
					</View>
				) : (
					<Button
						mode='text'
						onPress={() => setCustomInputVisible(true)}
					>
						自定义
					</Button>
				)}
			</Dialog.Content>
			<Dialog.Actions>
				{timer && (
					<Button
						testID='sleep-timer-cancel'
						onPress={handleCancelTimer}
						textColor='red'
					>
						取消定时器
					</Button>
				)}
				<Button onPress={() => close('SleepTimer')}>关闭</Button>
			</Dialog.Actions>
		</>
	)
}

const styles = StyleSheet.create({
	remainingTimeContainer: {
		alignItems: 'center',
		marginBottom: 14,
	},
	promptText: {
		textAlign: 'center',
		marginBottom: 14,
	},
	finishTrackRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 12,
		marginBottom: 14,
		gap: 12,
	},
	finishTrackTextCol: {
		flex: 1,
		gap: 2,
	},
	presetContainer: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
		gap: 8,
		marginBottom: 8,
	},
	presetButton: {
		flexBasis: '45%',
		flexGrow: 1,
	},
	customInputContainer: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	customInput: {
		flex: 1,
		marginRight: 8,
	},
})

export default SleepTimerModal
