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
import * as Haptics from '@/utils/haptics'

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
	onClose,
	expanded = false,
	style,
}: {
	isPodcast: boolean
	onPress: () => void
	onClose?: () => void
	expanded?: boolean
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
	const [bodyHeight, setBodyHeight] = useState(0)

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
		const useExpandedStack = expanded && bodyHeight >= 105
		const showPrevLine = useExpandedStack && bodyHeight >= 130
		const getUpcomingLimit = (hasPrev: boolean, hasTranslation: boolean) => {
			const reserved = (hasPrev ? 26 : 0) + 42 + (hasTranslation ? 24 : 0) + 12
			return Math.max(1, Math.min(5, Math.floor((bodyHeight - reserved) / 26)))
		}

		if (isPodcast) {
			if (subtitleLines.length > 0) {
				const idx = findActiveIndexByTimeMs(
					subtitleStartTimes,
					positionSec * 1000,
				)
				const safeIdx = idx >= 0 ? idx : 0
				const cur = subtitleLines[safeIdx]
				const next = subtitleLines[safeIdx + 1]
				const prev =
					showPrevLine && safeIdx > 0
						? subtitleLines[safeIdx - 1]?.content?.trim() || ''
						: ''
				const upcoming: string[] = []
				if (useExpandedStack) {
					const maxUpcoming = getUpcomingLimit(Boolean(prev), false)
					for (let offset = 1; offset <= maxUpcoming; offset++) {
						const lineText = subtitleLines[safeIdx + offset]?.content?.trim()
						if (lineText) upcoming.push(lineText)
					}
				}
				return {
					badge: chapters[currentChapterIdx]?.title
						? `章节 · ${chapters[currentChapterIdx].title}`
						: '实时字幕',
					prev,
					primary: cur?.content?.trim() || '点击查看完整字幕',
					translation: '',
					secondary: next?.content?.trim() || '',
					upcoming,
					isFallback: false,
				}
			}
			if (chapters.length > 0) {
				const chapter = chapters[currentChapterIdx >= 0 ? currentChapterIdx : 0]
				return {
					badge: `章节 ${Math.max(1, currentChapterIdx + 1)} / ${chapters.length}`,
					prev: '',
					primary: chapter?.title ?? '点击查看章节列表',
					translation: '',
					secondary: '点击查看全部字幕与章节',
					upcoming: [] as string[],
					isFallback: true,
				}
			}
			return {
				badge: '字幕与章节',
				prev: '',
				primary: '点击查看完整字幕与章节',
				translation: '',
				secondary: '',
				upcoming: [] as string[],
				isFallback: true,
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
			const prev =
				showPrevLine && safeIdx > 0
					? lyricLines[safeIdx - 1]?.content?.trim() || ''
					: ''
			const upcoming: string[] = []
			if (useExpandedStack) {
				const maxUpcoming = getUpcomingLimit(
					Boolean(prev),
					Boolean(translation),
				)
				for (let offset = 1; offset <= maxUpcoming; offset++) {
					const lineText = lyricLines[safeIdx + offset]?.content?.trim()
					if (lineText) upcoming.push(lineText)
				}
			}
			return {
				badge: '歌词',
				prev,
				primary,
				translation,
				secondary,
				upcoming,
				isFallback: false,
			}
		}

		return {
			badge: '歌词',
			prev: '',
			primary: '点击查看完整歌词',
			translation: '',
			secondary: '',
			upcoming: [] as string[],
			isFallback: true,
		}
	}, [
		expanded,
		bodyHeight,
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

	const useExpandedStack = expanded && bodyHeight >= 105 && !content.isFallback
	const upcomingOpacities = [0.62, 0.48, 0.36, 0.28, 0.22]

	return (
		<Pressable
			onPress={onPress}
			style={({ pressed }) => [
				styles.card,
				expanded && styles.cardExpanded,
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
				<View style={styles.headerActions}>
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
					{onClose && (
						<>
							<View
								style={[
									styles.actionDivider,
									{ backgroundColor: colors.onSurfaceVariant },
								]}
							/>
							<Pressable
								testID='video-lyrics-preview-close'
								accessibilityRole='button'
								accessibilityLabel='关闭歌词卡片'
								hitSlop={{ top: 10, bottom: 10, left: 8, right: 10 }}
								onPress={(e) => {
									e.stopPropagation()
									void Haptics.performHaptics(
										Haptics.AndroidHaptics.Context_Click,
									)
									onClose()
								}}
								style={({ pressed }) => [
									styles.closeBtn,
									{ opacity: pressed ? 0.5 : 0.78 },
								]}
							>
								<Icon
									source='close'
									size={15}
									color={colors.onSurfaceVariant}
								/>
							</Pressable>
						</>
					)}
				</View>
			</View>
			<View
				style={[
					styles.body,
					expanded && styles.bodyExpanded,
					expanded && content.isFallback && styles.bodyCentered,
				]}
				onLayout={
					expanded
						? (e) => {
								const nextH = Math.round(e.nativeEvent.layout.height)
								if (nextH > 0) {
									setBodyHeight((prev) =>
										Math.abs(prev - nextH) <= 2 ? prev : nextH,
									)
								}
							}
						: undefined
				}
			>
				{useExpandedStack ? (
					<>
						{content.prev ? (
							<Text
								variant='bodySmall'
								numberOfLines={1}
								style={[styles.prevLine, { color: colors.onSurfaceVariant }]}
							>
								{content.prev}
							</Text>
						) : null}
						<Text
							variant='bodyMedium'
							numberOfLines={2}
							style={[styles.primaryLine, { color: colors.onSurface }]}
						>
							{content.primary}
						</Text>
						{content.translation ? (
							<Text
								variant='bodySmall'
								numberOfLines={1}
								style={[
									styles.translationLine,
									{ color: colors.onSurfaceVariant },
								]}
							>
								{content.translation}
							</Text>
						) : null}
						{content.upcoming.map((lineText, idx) => (
							<Text
								// oxlint-disable-next-line eslint/react/no-array-index-key -- preview slots represent fixed upcoming offsets
								key={`upcoming-${idx}`}
								variant='bodySmall'
								numberOfLines={1}
								style={{
									color: colors.onSurfaceVariant,
									opacity: upcomingOpacities[idx] ?? 0.22,
								}}
							>
								{lineText}
							</Text>
						))}
					</>
				) : (
					<>
						<Text
							variant='bodyMedium'
							numberOfLines={content.isFallback && expanded ? 2 : 1}
							style={[
								styles.primaryLine,
								expanded && content.isFallback && styles.fallbackCenteredText,
								{ color: colors.onSurface },
							]}
						>
							{content.primary}
						</Text>
						{content.secondary ? (
							<Text
								variant='bodySmall'
								numberOfLines={1}
								style={[
									expanded && content.isFallback && styles.fallbackCenteredText,
									{ color: colors.onSurfaceVariant },
								]}
							>
								{content.secondary}
							</Text>
						) : null}
					</>
				)}
			</View>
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
	cardExpanded: {
		flex: 1,
		paddingVertical: 12,
	},
	body: {
		gap: 4,
	},
	bodyExpanded: {
		flex: 1,
		minHeight: 0,
		justifyContent: 'center',
		overflow: 'hidden',
		gap: 6,
	},
	bodyCentered: {
		alignItems: 'center',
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
	headerActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	hintRow: {
		flexDirection: 'row',
		alignItems: 'center',
		opacity: 0.75,
	},
	actionDivider: {
		width: StyleSheet.hairlineWidth,
		height: 11,
		opacity: 0.3,
		marginHorizontal: 6,
	},
	closeBtn: {
		padding: 2,
		justifyContent: 'center',
		alignItems: 'center',
	},
	prevLine: {
		opacity: 0.45,
	},
	primaryLine: {
		fontWeight: '600',
	},
	translationLine: {
		opacity: 0.85,
	},
	fallbackCenteredText: {
		textAlign: 'center',
	},
})
