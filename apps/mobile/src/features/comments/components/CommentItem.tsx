import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { memo, useEffect, useMemo, useState } from 'react'
import {
	Appearance,
	Image as RNImage,
	Pressable,
	StyleSheet,
	TouchableOpacity,
	View,
} from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Icon, Text, useTheme } from 'react-native-paper'

import { useLikeComment } from '@/hooks/mutations/bilibili/comments'
import { useCommentImageViewerStore } from '@/hooks/stores/useCommentImageViewerStore'
import type {
	BilibiliCommentEmote,
	BilibiliCommentItem,
} from '@/types/apis/bilibili'
import { toastAndLogError } from '@/utils/error-handling'
import { resolveBilibiliImageUrl } from '@/utils/imageUrl'
import { formatRelativeTime } from '@/utils/time'

interface CommentItemProps {
	item: BilibiliCommentItem
	onReplyPress?: (item: BilibiliCommentItem) => void
	bvid: string
}

type MessageSegment =
	| { type: 'text'; key: string; text: string }
	| { type: 'emote'; key: string; text: string; emote: BilibiliCommentEmote }

const escapeRegExp = (value: string) =>
	value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const parseMessageSegments = (
	message: string,
	emotes?: Record<string, BilibiliCommentEmote>,
): MessageSegment[] => {
	const emoteKeys = Object.keys(emotes ?? {}).sort(
		(a, b) => b.length - a.length,
	)
	if (emoteKeys.length === 0) {
		return [{ type: 'text', key: 'text-0', text: message }]
	}

	const pattern = new RegExp(`(${emoteKeys.map(escapeRegExp).join('|')})`, 'g')
	const segments: MessageSegment[] = []
	let cursor = 0
	let index = 0

	for (const match of message.matchAll(pattern)) {
		const rawText = match[0]
		const start = match.index ?? 0
		if (start > cursor) {
			segments.push({
				type: 'text',
				key: `text-${index++}`,
				text: message.slice(cursor, start),
			})
		}
		const emote = emotes?.[rawText]
		if (emote?.url) {
			segments.push({
				type: 'emote',
				key: `emote-${index++}-${emote.id}`,
				text: rawText,
				emote,
			})
		} else {
			segments.push({ type: 'text', key: `text-${index++}`, text: rawText })
		}
		cursor = start + rawText.length
	}

	if (cursor < message.length) {
		segments.push({
			type: 'text',
			key: `text-${index}`,
			text: message.slice(cursor),
		})
	}

	return segments.length > 0
		? segments
		: [{ type: 'text', key: 'text-0', text: message }]
}

const renderReplyMessage = (
	message: string,
	emotes: Record<string, BilibiliCommentEmote> | undefined,
	color: string,
) => {
	const segments = parseMessageSegments(message, emotes)
	return segments.map((segment) => {
		if (segment.type === 'text') {
			return (
				<Text
					key={segment.key}
					style={{ color, fontSize: 13, lineHeight: 18 }}
				>
					{segment.text}
				</Text>
			)
		}
		const size = segment.emote.meta?.size === 2 ? 32 : 16
		return (
			<RNImage
				key={segment.key}
				source={{ uri: segment.emote.url }}
				style={{ width: size, height: size }}
				resizeMode='contain'
			/>
		)
	})
}

const CommentMessage = memo(function CommentMessage({
	message,
	emotes,
	color,
}: {
	message: string
	emotes?: Record<string, BilibiliCommentEmote>
	color: string
}) {
	const segments = useMemo(
		() => parseMessageSegments(message, emotes),
		[emotes, message],
	)

	return (
		<View style={styles.messageContainer}>
			{segments.map((segment) => {
				if (segment.type === 'text') {
					return (
						<Text
							key={segment.key}
							style={[styles.message, { color }]}
							selectable
						>
							{segment.text}
						</Text>
					)
				}

				const size = segment.emote.meta?.size === 2 ? 48 : 24
				return (
					<Image
						key={segment.key}
						source={{ uri: segment.emote.url }}
						style={{ width: size, height: size }}
						contentFit='contain'
						cachePolicy='disk'
						recyclingKey={segment.emote.url}
						accessibilityLabel={segment.text}
					/>
				)
			})}
		</View>
	)
})

export function CommentItem({ item, onReplyPress, bvid }: CommentItemProps) {
	const theme = useTheme()
	const [liked, setLiked] = useState(item.action === 1)
	const [likeCount, setLikeCount] = useState(item.like || 0)
	const router = useRouter()
	const [darkMode, setDarkMode] = useState(
		Appearance.getColorScheme() === 'dark',
	)

	useEffect(() => {
		setLiked(item.action === 1)
		setLikeCount(item.like || 0)
	}, [item.rpid, item.action, item.like])

	useEffect(() => {
		const subscription = Appearance.addChangeListener(({ colorScheme }) => {
			setDarkMode(colorScheme === 'dark')
		})
		return () => subscription.remove()
	}, [])

	const { mutateAsync: likeComment } = useLikeComment()

	const handleLike = async () => {
		setLiked(!liked)
		setLikeCount(liked ? likeCount - 1 : likeCount + 1)
		const newAction = liked ? 0 : 1
		try {
			await likeComment({
				bvid,
				rpid: item.rpid,
				newAction: newAction,
			})
		} catch (e) {
			toastAndLogError('点赞失败', e, 'Comments.CommentItem')
			setLiked(liked)
			setLikeCount(likeCount)
			return
		}
	}

	const onClickUser = () => {
		router.navigate(`/playlist/remote/uploader/${item.mid}`)
	}

	return (
		<>
			<View style={styles.container}>
				<Pressable
					style={styles.avatarTouchArea}
					onPress={onClickUser}
				>
					<Image
						source={{ uri: item.member.avatar }}
						style={styles.avatar}
						contentFit='cover'
					/>
				</Pressable>
				<View style={styles.contentContainer}>
					<View style={styles.header}>
						<Text
							style={[styles.username, { color: theme.colors.secondary }]}
							numberOfLines={1}
							onPress={onClickUser}
						>
							{item.member.uname}
						</Text>
						<Text style={[styles.time, { color: theme.colors.outline }]}>
							{formatRelativeTime(item.ctime * 1000)}
						</Text>
					</View>

					<CommentMessage
						message={item.content.message}
						emotes={item.content.emote}
						color={theme.colors.onSurface}
					/>

					{item.content.pictures && item.content.pictures.length > 0 && (
						<View style={styles.imagesContainer}>
							{item.content.pictures.map((pic, index) => {
								const formattedUrl =
									resolveBilibiliImageUrl(pic.img_src, 600) ??
									(pic.img_src?.startsWith('//')
										? `https:${pic.img_src}`
										: pic.img_src?.replace(/^http:/, 'https:')) ??
									''
								return (
									<TouchableOpacity
										// oxlint-disable-next-line react/no-array-index-key
										key={index}
										activeOpacity={0.85}
										onPress={() => {
											const rawUrls = (item.content.pictures ?? []).map(
												(p) => p.img_src ?? '',
											)
											const validEntries = rawUrls
												.map((url, idx) => ({ url, idx }))
												.filter((entry) => entry.url.length > 0)
											const targetIndex = validEntries.findIndex(
												(entry) => entry.idx === index,
											)
											useCommentImageViewerStore.getState().open(
												validEntries.map((entry) => entry.url),
												targetIndex >= 0 ? targetIndex : 0,
											)
										}}
										style={[
											styles.commentImage,
											{ backgroundColor: darkMode ? '#262626' : '#f0f0f0' },
										]}
										testID='comment-image'
									>
										<Image
											source={{
												uri: formattedUrl,
												headers: { Referer: 'https://www.bilibili.com' },
											}}
											style={styles.commentImageInner}
											contentFit='cover'
											cachePolicy='disk'
										/>
									</TouchableOpacity>
								)
							})}
						</View>
					)}

					<View style={styles.actions}>
						<TouchableOpacity
							style={styles.actionButton}
							activeOpacity={0.6}
							hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
							onPress={handleLike}
						>
							<Icon
								source={liked ? 'thumb-up' : 'thumb-up-outline'}
								size={17}
								color={liked ? theme.colors.primary : theme.colors.outline}
							/>
							<Text
								style={[
									styles.actionText,
									{
										color: liked ? theme.colors.primary : theme.colors.outline,
									},
								]}
							>
								{likeCount > 0 ? likeCount : '点赞'}
							</Text>
						</TouchableOpacity>

						{item.rcount > 0 && (
							<TouchableOpacity
								style={styles.actionButton}
								activeOpacity={0.6}
								hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
								disabled={!onReplyPress}
								onPress={() => onReplyPress?.(item)}
							>
								<Icon
									source='comment-outline'
									size={17}
									color={theme.colors.outline}
								/>
								<Text
									style={[styles.actionText, { color: theme.colors.outline }]}
								>
									{item.rcount}
								</Text>
							</TouchableOpacity>
						)}
					</View>

					{item.replies && item.replies.length > 0 && (
						<TouchableOpacity onPress={() => onReplyPress?.(item)}>
							<SquircleView
								style={[
									styles.repliesPreview,
									{ backgroundColor: theme.colors.surfaceVariant },
								]}
								cornerSmoothing={0.6}
							>
								{item.replies.slice(0, 3).map((reply) => (
									<Text
										key={reply.rpid}
										style={[
											styles.replyPreviewText,
											{ color: theme.colors.onSurfaceVariant },
										]}
									>
										<Text
											style={{
												fontWeight: 'bold',
												color: theme.colors.onSurfaceVariant,
												fontSize: 13,
												lineHeight: 18,
											}}
										>
											{reply.member.uname}:{' '}
										</Text>
										{renderReplyMessage(
											reply.content.message,
											reply.content.emote,
											theme.colors.onSurfaceVariant,
										)}
									</Text>
								))}
								{item.rcount > 3 && (
									<Text
										style={[
											styles.viewMoreText,
											{ color: theme.colors.primary },
										]}
									>
										查看全部 {item.rcount} 条回复
									</Text>
								)}
							</SquircleView>
						</TouchableOpacity>
					)}
				</View>
			</View>
		</>
	)
}

const styles = StyleSheet.create({
	container: {
		flexDirection: 'row',
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	avatarTouchArea: {
		alignSelf: 'flex-start',
		width: 40,
		height: 40,
		borderRadius: 20,
		marginRight: 12,
		overflow: 'hidden',
	},
	avatar: {
		width: 40,
		height: 40,
		borderRadius: 20,
	},
	contentContainer: {
		flex: 1,
	},
	header: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		marginBottom: 4,
	},
	username: {
		fontSize: 14,
		fontWeight: 'bold',
		flex: 1,
		marginRight: 8,
	},
	time: {
		fontSize: 12,
	},
	messageContainer: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		columnGap: 2,
		marginBottom: 8,
	},
	message: {
		fontSize: 15,
		lineHeight: 22,
	},
	imagesContainer: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		marginBottom: 8,
	},
	commentImage: {
		width: 100,
		height: 100,
		borderRadius: 0,
		backgroundColor: '#f0f0f0',
		overflow: 'hidden',
	},
	commentImageInner: {
		width: 100,
		height: 100,
	},
	actions: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		marginLeft: -10,
		marginTop: 2,
	},
	actionButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 10,
		paddingVertical: 6,
		minHeight: 36,
		borderRadius: 18,
	},
	actionText: {
		fontSize: 13,
	},
	repliesPreview: {
		marginTop: 8,
		padding: 8,
		borderRadius: 12,
		overflow: 'hidden',
	},
	replyPreviewText: {
		fontSize: 13,
		lineHeight: 18,
		marginBottom: 4,
	},
	viewMoreText: {
		fontSize: 13,
		marginTop: 4,
		fontWeight: 'bold',
	},
})
