import { Orpheus, useIsPlaying } from '@bbplayer/orpheus'
import { parseAndMergeLyrics } from '@bbplayer/splash'
import { memo, useEffect, useMemo, useState } from 'react'
import {
	Pressable,
	type StyleProp,
	StyleSheet,
	useColorScheme,
	View,
	type ViewStyle,
} from 'react-native'
import { Icon, Text, useTheme } from 'react-native-paper'

import {
	useCurrentChapterIndex,
	usePlayerChapters,
} from '@/features/player/hooks/usePlayerChapters'
import { usePlayerSubtitles } from '@/features/player/hooks/usePlayerSubtitles'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useSmartFetchLyrics } from '@/hooks/queries/lyrics'

function findActiveIndexByTimeMs(
	startTimesMs: number[],
	timeMs: number,
): number {
	if (startTimesMs.length === 0) return -1
	if (timeMs < startTimesMs[0]) return -1
	let lo = 0
	let hi = startTimesMs.length - 1
	let ans = 0
	while (lo <= hi) {
		const mid = (lo + hi) >> 1
		if (startTimesMs[mid] <= timeMs) {
			ans = mid
			lo = mid + 1
		} else {
			hi = mid - 1
		}
	}
	return ans
}

/**
 * 原生竖屏视频模式下填充视频与标题下方的轻量化实时歌词/字幕/章节预览卡片，
 * 点击即可跳转至完整歌词或播客字幕页。
 */
export const PlayerVideoLyricsPreview = memo(function PlayerVideoLyricsPreview({
	isPodcast,
	onPress,
	style,
}: {
	isPodcast: boolean
	onPress: () => void
	style?: StyleProp<ViewStyle>
}) {
	const { colors } = useTheme()
	const isDark = useColorScheme() === 'dark'
	const isPlaying = useIsPlaying()
	const currentTrack = useCurrentTrack()
	const { data: lyrics } = useSmartFetchLyrics(
		!isPodcast && Boolean(currentTrack),
		currentTrack ?? undefined,
	)
	const subtitles = usePlayerSubtitles(isPodcast)
	const { chapters } = usePlayerChapters()
	const currentChapterIdx = useCurrentChapterIndex(chapters, isPodcast)
	const [positionSec, setPositionSec] = useState(0)

	useEffect(() => {
		let cancelled = false
		const sync = () => {
			void Orpheus.getPosition()
				.then((raw) => {
					if (!cancelled && Number.isFinite(raw) && raw >= 0) {
						setPositionSec(raw)
					}
				})
				.catch(() => void 0)
		}
		sync()
		if (!isPlaying) {
			return () => {
				cancelled = true
			}
		}
		const timer = setInterval(sync, 280)
		return () => {
			cancelled = true
			clearInterval(timer)
		}
	}, [isPlaying, currentTrack?.uniqueKey])

	const lyricOffsetSec = lyrics?.misc?.userOffset ?? 0

	const lyricLines = useMemo(() => {
		if (!lyrics?.lrc) return []
		try {
			return parseAndMergeLyrics({
				lrc: lyrics.lrc,
				tlyric: lyrics.tlyric,
				romalrc: lyrics.romalrc,
			})
		} catch {
			return []
		}
	}, [lyrics])
	const lyricStartTimes = useMemo(
		() => lyricLines.map((line) => line.startTime),
		[lyricLines],
	)

	const subtitleLines = subtitles.lines
	const subtitleStartTimes = useMemo(
		() => subtitleLines.map((line) => line.startTime),
		[subtitleLines],
	)

	const content = useMemo(() => {
		if (isPodcast) {
			if (subtitleLines.length > 0) {
				const idx = findActiveIndexByTimeMs(
					subtitleStartTimes,
					positionSec * 1000,
				)
				const safeIdx = idx >= 0 ? idx : 0
				const cur = subtitleLines[safeIdx]
				const next = subtitleLines[safeIdx + 1]
				return {
					badge: chapters[currentChapterIdx]?.title
						? `章节 · ${chapters[currentChapterIdx].title}`
						: '实时字幕',
					primary: cur?.content?.trim() || '点击查看完整字幕',
					secondary: next?.content?.trim() || '',
				}
			}
			if (chapters.length > 0) {
				const chapter = chapters[currentChapterIdx >= 0 ? currentChapterIdx : 0]
				return {
					badge: `章节 ${Math.max(1, currentChapterIdx + 1)} / ${chapters.length}`,
					primary: chapter?.title ?? '点击查看章节列表',
					secondary: '点击查看全部字幕与章节',
				}
			}
			return {
				badge: '字幕与章节',
				primary: '点击查看完整字幕与章节',
				secondary: '',
			}
		}

		if (lyricLines.length > 0) {
			const idx = findActiveIndexByTimeMs(
				lyricStartTimes,
				(positionSec - lyricOffsetSec) * 1000,
			)
			const safeIdx = idx >= 0 ? idx : 0
			const cur = lyricLines[safeIdx]
			const next = lyricLines[safeIdx + 1]
			const primary = cur?.content?.trim() || '♪'
			const translation =
				cur?.translation?.trim() ||
				cur?.translations?.[0]?.trim() ||
				cur?.romaji?.trim() ||
				''
			const secondary = translation || next?.content?.trim() || ''
			return {
				badge: '歌词',
				primary,
				secondary,
			}
		}

		return {
			badge: '歌词',
			primary: '点击查看完整歌词',
			secondary: '',
		}
	}, [
		isPodcast,
		subtitleLines,
		subtitleStartTimes,
		positionSec,
		chapters,
		currentChapterIdx,
		lyricLines,
		lyricStartTimes,
		lyricOffsetSec,
	])

	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }) => [
				styles.card,
				{
					backgroundColor: isDark
						? 'rgba(255, 255, 255, 0.07)'
						: 'rgba(0, 0, 0, 0.05)',
					borderColor: isDark
						? 'rgba(255, 255, 255, 0.1)'
						: 'rgba(0, 0, 0, 0.08)',
					opacity: pressed ? 0.72 : 1,
				},
				style,
			]}
			accessibilityRole='button'
			accessibilityLabel={isPodcast ? '查看全部字幕' : '查看全部歌词'}
		>
			<View style={styles.headerRow}>
				<Text
					variant='labelSmall'
					numberOfLines={1}
					style={[styles.badge, { color: colors.onSurfaceVariant }]}
				>
					{content.badge}
				</Text>
				<View style={styles.hintRow}>
					<Text
						variant='labelSmall'
						style={{ color: colors.onSurfaceVariant }}
					>
						{isPodcast ? '全部' : '展开'}
					</Text>
					<Icon
						source='chevron-right'
						size={14}
						color={colors.onSurfaceVariant}
					/>
				</View>
			</View>
			<Text
				variant='bodyMedium'
				numberOfLines={1}
				style={[styles.primaryLine, { color: colors.onSurface }]}
			>
				{content.primary}
			</Text>
			{content.secondary ? (
				<Text
					variant='bodySmall'
					numberOfLines={1}
					style={{ color: colors.onSurfaceVariant }}
				>
					{content.secondary}
				</Text>
			) : null}
		</Pressable>
	)
})

const styles = StyleSheet.create({
	card: {
		marginHorizontal: 20,
		marginTop: 4,
		paddingHorizontal: 14,
		paddingVertical: 11,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		gap: 4,
	},
	headerRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
		marginBottom: 2,
	},
	badge: {
		flex: 1,
		opacity: 0.8,
	},
	hintRow: {
		flexDirection: 'row',
		alignItems: 'center',
		opacity: 0.75,
	},
	primaryLine: {
		fontWeight: '600',
	},
})
