// oxlint-disable-next-line import/no-unassigned-import
import 'dayjs/locale/zh-cn'

import { WeeklyHeatMap } from '@bbplayer/heatmap'
import Color from 'color'
import dayjs from 'dayjs'
import { count, eq, sql } from 'drizzle-orm'
import { useLiveQuery } from 'drizzle-orm/expo-sqlite'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Touchable } from 'react-native-gesture-handler'
import { Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	FadeInDown,
	FadeOutUp,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
} from 'react-native-reanimated'

import Button from '@/components/common/Button'
import {
	EASING_EMPHASIZED_ACCEL,
	EASING_EMPHASIZED_DECEL,
	SPRING_SNAPPY,
} from '@/constants/motion'
import { usePlayHistoryHeatmap } from '@/hooks/queries/playHistory'
import useAppStore from '@/hooks/stores/useAppStore'
import db from '@/lib/db/db'
import { playHistory, tracks } from '@/lib/db/schema'

export default function ListeningRecordSection() {
	const theme = useTheme()
	const { colors } = theme
	const router = useRouter()
	const isHeatmapCollapsed = useAppStore(
		(state) => state.settings.collapseListeningHeatmap ?? false,
	)
	const setSettings = useAppStore((state) => state.setSettings)
	const chevronRotation = useSharedValue(isHeatmapCollapsed ? 0 : 180)
	useEffect(() => {
		chevronRotation.set(withSpring(isHeatmapCollapsed ? 0 : 180, SPRING_SNAPPY))
	}, [isHeatmapCollapsed, chevronRotation])
	const chevronAnimatedStyle = useAnimatedStyle(() => ({
		transform: [{ rotate: `${chevronRotation.value}deg` }],
	}))
	// 与「全部统计」一致：完整播放次数 × 曲目时长，不把部分播放算入摘要。
	const { data: summary, error: summaryError } = useLiveQuery(
		db
			.select({
				playCount: count(),
				duration: sql<number>`coalesce(sum(${tracks.duration}), 0)`.mapWith(
					Number,
				),
			})
			.from(playHistory)
			.innerJoin(tracks, eq(playHistory.trackId, tracks.id))
			.where(eq(playHistory.completed, true)),
	)
	const { data, isPending, isError, refetch } = usePlayHistoryHeatmap()
	useFocusEffect(
		useCallback(() => {
			void refetch()
		}, [refetch]),
	)
	const hours =
		summaryError || !summary[0]
			? '—'
			: (Math.max(0, summary[0].duration) / 3600).toLocaleString('zh-CN', {
					maximumFractionDigits: 1,
				})
	const plays =
		summaryError || !summary[0]
			? '—'
			: summary[0].playCount.toLocaleString('zh-CN')

	return (
		<View style={styles.section}>
			<View style={styles.header}>
				<Text
					variant='titleMedium'
					style={[styles.bold, { color: colors.primary }]}
				>
					听歌记录
				</Text>
				<Touchable
					accessibilityRole='button'
					onPress={() => router.navigate('/history/overall')}
					style={styles.statisticsLink}
				>
					<Text
						variant='bodyMedium'
						style={{ color: colors.onSurfaceVariant }}
					>
						全部统计
					</Text>
					<Icon
						source='chevron-right'
						size={20}
						color={colors.onSurfaceVariant}
					/>
				</Touchable>
			</View>
			<View style={styles.metrics}>
				{[
					{ icon: 'headphones', value: hours, unit: '小时', label: '累计听歌' },
					{ icon: 'play-outline', value: plays, unit: '次', label: '完整播放' },
				].map((metric) => (
					<View
						key={metric.label}
						style={styles.metric}
					>
						<Icon
							source={metric.icon}
							size={24}
							color={colors.primary}
						/>
						<View style={styles.metricText}>
							<View style={styles.metricValue}>
								<Text
									variant='titleLarge'
									style={[styles.bold, styles.metricNumber]}
									numberOfLines={1}
									adjustsFontSizeToFit
								>
									{metric.value}
								</Text>
								<Text variant='bodySmall'>{metric.unit}</Text>
							</View>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								{metric.label}
							</Text>
						</View>
					</View>
				))}
			</View>
			{summaryError && (
				<Text
					variant='bodySmall'
					style={{ color: colors.error }}
				>
					听歌摘要加载失败
				</Text>
			)}
			<View
				style={[
					styles.collapseRow,
					!isHeatmapCollapsed && styles.collapseRowExpanded,
				]}
			>
				<Pressable
					accessibilityRole='button'
					accessibilityLabel={
						isHeatmapCollapsed ? '展开听歌热力图' : '折叠听歌热力图'
					}
					hitSlop={{ top: 10, bottom: 10, left: 10, right: 20 }}
					onPress={() =>
						setSettings({ collapseListeningHeatmap: !isHeatmapCollapsed })
					}
					style={({ pressed }) => [
						styles.collapseButton,
						pressed && styles.collapseButtonPressed,
					]}
					testID='listening-heatmap-collapse-button'
				>
					<Text
						variant='titleSmall'
						style={[styles.heatmapTitle, { color: colors.primary }]}
					>
						热力图
					</Text>
					<Animated.View
						style={[styles.collapseIconAnchor, chevronAnimatedStyle]}
					>
						<Icon
							source='chevron-down'
							size={20}
							color={colors.onSurfaceVariant}
						/>
					</Animated.View>
					{isHeatmapCollapsed ? (
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							展开
						</Text>
					) : null}
				</Pressable>
			</View>
			{!isHeatmapCollapsed && (
				<Animated.View
					entering={FadeInDown.duration(220).easing(EASING_EMPHASIZED_DECEL)}
					exiting={FadeOutUp.duration(160).easing(EASING_EMPHASIZED_ACCEL)}
				>
					{isError ? (
						<Button onPress={() => void refetch()}>
							听歌记录加载失败，重试
						</Button>
					) : isPending ? (
						<View
							style={[
								styles.heatmapPlaceholder,
								{ backgroundColor: colors.surfaceVariant },
							]}
							accessibilityLabel='正在加载听歌记录'
						/>
					) : (
						<WeeklyHeatMap
							data={data ?? {}}
							cellSize={16}
							cellGap={4}
							cellRadius={4}
							initialScrollEnd
							locale='zh-cn'
							weekStartsOn={1}
							scheme={theme.dark ? 'dark' : 'light'}
							onCellPress={({ date }) =>
								router.navigate(`/history/${dayjs(date).format('YYYY-MM-DD')}`)
							}
							cellColor={{
								1: Color(colors.primary).alpha(0.2).rgb().string(),
								2: Color(colors.primary).alpha(0.4).rgb().string(),
								3: Color(colors.primary).alpha(0.6).rgb().string(),
								4: colors.primary,
							}}
							cellDefaultColor={colors.surfaceVariant}
							headerTextColor={colors.onSurfaceVariant}
							sidebarTextColor={colors.onSurfaceVariant}
						/>
					)}
					<Text
						variant='bodySmall'
						style={[styles.hint, { color: colors.onSurfaceVariant }]}
					>
						时长仅统计完整播放 · 点击日期查看历史
					</Text>
				</Animated.View>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	section: { paddingVertical: 16, gap: 16 },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
		flexWrap: 'wrap',
	},
	bold: { fontWeight: 'bold' },
	statisticsLink: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
	metrics: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
	metric: {
		flex: 1,
		minWidth: 130,
		paddingVertical: 8,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	metricText: { flex: 1, gap: 4 },
	metricValue: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
	metricNumber: { flexShrink: 1 },
	collapseRow: {
		flexDirection: 'row',
		alignItems: 'center',
		marginTop: -8,
	},
	collapseRowExpanded: {
		marginBottom: -12,
	},
	collapseButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		minHeight: 24,
	},
	heatmapTitle: {
		fontWeight: '600',
		lineHeight: 20,
	},
	collapseButtonPressed: {
		opacity: 0.6,
	},
	collapseIconAnchor: {
		width: 22,
		height: 22,
		alignItems: 'center',
		justifyContent: 'center',
	},
	heatmapPlaceholder: { height: 160, borderRadius: 8 },
	hint: { textAlign: 'center' },
})
