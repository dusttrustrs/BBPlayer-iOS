import { subscribePlayerKeyboardShortcuts } from '@bbplayer/orpheus'
import { LegendList } from '@legendapp/list/react-native'
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Appbar, Divider, Text, useTheme } from 'react-native-paper'

import {
	CommentsHeaderGarland,
	CommentsTitleHolidayBadge,
} from '@/components/christmas/PlayerSurfaceChristmasDecor'
import ActivityIndicator from '@/components/common/ActivityIndicator'
import {
	HorizontalPushScreen,
	type HorizontalPushScreenHandle,
} from '@/components/navigation/HorizontalPushScreen'
import { CommentItem } from '@/features/comments/components/CommentItem'
import { useComments } from '@/hooks/queries/bilibili/comments'
import useAppStore from '@/hooks/stores/useAppStore'
import { useCommentImageViewerStore } from '@/hooks/stores/useCommentImageViewerStore'
import type { BilibiliCommentItem } from '@/types/apis/bilibili'
import type { ListRenderItemInfoWithExtraData } from '@/types/legendlist'
import * as Haptics from '@/utils/haptics'

const renderItem = ({
	item,
	extraData,
}: ListRenderItemInfoWithExtraData<
	BilibiliCommentItem,
	{ bvid: string; onReplyPress: (item: BilibiliCommentItem) => void }
>) => {
	if (!extraData) throw new Error('Extradata 不存在')
	const { bvid, onReplyPress } = extraData
	return (
		<CommentItem
			item={item}
			bvid={bvid}
			onReplyPress={onReplyPress}
		/>
	)
}

export default function CommentsPage() {
	const { bvid } = useLocalSearchParams<{ bvid: string }>()
	const theme = useTheme()
	const router = useRouter()
	const isFocused = useIsFocused()
	const pushScreenRef = useRef<HorizontalPushScreenHandle>(null)
	const commentImageViewerVisible = useCommentImageViewerStore(
		(state) => state.visible,
	)
	const enableChristmasTheme = useAppStore(
		(state) => state.settings.enableChristmasTheme ?? true,
	)

	const handleBack = useCallback(() => {
		if (pushScreenRef.current) pushScreenRef.current.dismiss()
		else router.back()
	}, [router])

	useEffect(() => {
		if (Platform.OS !== 'ios' || !isFocused) return
		return subscribePlayerKeyboardShortcuts((action) => {
			if (action !== 'toggleComments') return
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			handleBack()
		})
	}, [isFocused, handleBack])

	const {
		data,
		fetchNextPage,
		hasNextPage,
		isFetchingNextPage,
		isLoading,
		refetch,
		isRefetching,
	} = useComments(bvid)

	const comments = data?.pages.flatMap((page) => page.replies ?? []) ?? []

	const onReplyPress = useCallback(
		(item: BilibiliCommentItem) => {
			router.navigate({
				pathname: '/comments/reply',
				params: { bvid: bvid, rpid: item.rpid },
			})
		},
		[bvid, router],
	)

	const extraData = useMemo(
		() => ({ bvid, onReplyPress }),
		[bvid, onReplyPress],
	)

	const keyExtractor = useCallback(
		(item: BilibiliCommentItem) => item.rpid.toString(),
		[],
	)

	const ItemSeparatorComponent = useCallback(() => <Divider />, [])

	if (!bvid) {
		return (
			<HorizontalPushScreen
				ref={pushScreenRef}
				swipeEnabled={!commentImageViewerVisible}
			>
				<View style={styles.center}>
					<Text>参数错误</Text>
				</View>
			</HorizontalPushScreen>
		)
	}

	return (
		<HorizontalPushScreen
			ref={pushScreenRef}
			swipeEnabled={!commentImageViewerVisible}
		>
			<View
				style={[styles.container, { backgroundColor: theme.colors.background }]}
			>
				<Appbar.Header elevated>
					<Appbar.BackAction onPress={handleBack} />
					<Appbar.Content title={'评论区'} />
					{enableChristmasTheme && (
						<View style={{ marginRight: 16 }}>
							<CommentsTitleHolidayBadge />
						</View>
					)}
				</Appbar.Header>
				{enableChristmasTheme && <CommentsHeaderGarland />}
				{isLoading ? (
					<View style={styles.center}>
						<ActivityIndicator
							size='large'
							color={theme.colors.primary}
						/>
					</View>
				) : (
					<LegendList
						data={comments}
						extraData={extraData}
						keyExtractor={keyExtractor}
						renderItem={renderItem}
						recycleItems
						onEndReached={() => {
							if (hasNextPage) void fetchNextPage()
						}}
						onEndReachedThreshold={0.5}
						ListFooterComponent={() =>
							isFetchingNextPage ? (
								<ActivityIndicator
									style={styles.footer}
									color={theme.colors.primary}
								/>
							) : null
						}
						refreshing={isRefetching}
						onRefresh={refetch}
						contentContainerStyle={{ paddingBottom: 20 }}
						ItemSeparatorComponent={ItemSeparatorComponent}
					/>
				)}
			</View>
		</HorizontalPushScreen>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	center: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	footer: {
		padding: 16,
	},
})
