import { useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, StyleSheet, View } from 'react-native'
import { Dialog, Text, useTheme } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import Button from '@/components/common/Button'
import UniversalCheckboxItem from '@/components/common/UniversalCheckboxItem'
import { useDealFavoriteForOneVideo } from '@/hooks/mutations/bilibili/favorite'
import {
	favoriteListQueryKeys,
	useGetFavoriteForOneVideo,
	useGetFavoritePlaylists,
} from '@/hooks/queries/bilibili/favorite'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import type { BilibiliPlaylist } from '@/types/apis/bilibili'
import toast from '@/utils/toast'

const FavoriteListItem = memo(function FavoriteListItem({
	name,
	id,
	checkedList,
	setCheckedList,
}: {
	name: string
	id: number
	checkedList: string[]
	setCheckedList: (checkedList: string[]) => void
}) {
	const handlePress = useCallback(() => {
		setCheckedList(
			checkedList.includes(id.toString())
				? checkedList.filter((item) => item !== id.toString())
				: [...checkedList, id.toString()],
		)
	}, [checkedList, id, setCheckedList])

	return (
		<UniversalCheckboxItem
			status={checkedList.includes(id.toString()) ? 'checked' : 'unchecked'}
			onPress={handlePress}
			label={name}
		/>
	)
})
FavoriteListItem.displayName = 'FavoriteListItem'

const AddToFavoriteListsModal = memo(function AddToFavoriteListsModal({
	bvid,
	bvids,
}: {
	bvid?: string
	bvids?: string[]
}) {
	const { colors } = useTheme()
	const queryClient = useQueryClient()
	const { data: personalInfo } = usePersonalInformation()
	const enable = useAppStore((state) => state.hasBilibiliCookie())
	const modalClose = useModalStore((state) => state.close)
	const close = useCallback(
		() => modalClose('AddVideoToBilibiliFavorite'),
		[modalClose],
	)

	const batchBvids = useMemo(() => {
		const raw = bvids && bvids.length > 0 ? bvids : []
		return Array.from(new Set(raw.filter(Boolean)))
	}, [bvids])
	const isBatchMode = batchBvids.length > 0
	const singleBvid = bvid ?? ''

	const singleQuery = useGetFavoriteForOneVideo(
		!isBatchMode ? singleBvid : '',
		personalInfo?.mid,
	)
	const batchQuery = useGetFavoritePlaylists(
		isBatchMode ? personalInfo?.mid : undefined,
	)

	const playlists = isBatchMode ? batchQuery.data : singleQuery.data
	const isPending = isBatchMode ? batchQuery.isPending : singleQuery.isPending
	const isError = isBatchMode ? batchQuery.isError : singleQuery.isError
	const refetch = isBatchMode ? batchQuery.refetch : singleQuery.refetch

	const { mutate: dealFavorite, isPending: isMutating } =
		useDealFavoriteForOneVideo()

	const [checkedList, setCheckedList] = useState<string[]>([])

	useEffect(() => {
		if (!isBatchMode && singleQuery.data) {
			const initialCheckedIds = singleQuery.data
				.filter((item) => item.fav_state === 1)
				.map((item) => item.id.toString())

			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- 暂时没想到更好的解决办法
			setCheckedList(initialCheckedIds)
		} else if (isBatchMode) {
			// oxlint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- 切换模式时清空选择
			setCheckedList([])
		}
	}, [isBatchMode, singleQuery.data])

	const runBatchFavorite = useCallback(
		async (targetBvids: string[], targetFavIds: string[]) => {
			const toastId = `batch-fav-${Date.now()}`
			toast.loading(`正在批量收藏 (0/${targetBvids.length})...`, {
				id: toastId,
				duration: Infinity,
			})
			let successCount = 0
			let failedCount = 0
			for (let i = 0; i < targetBvids.length; i++) {
				const currentBvid = targetBvids[i]
				const res = await bilibiliApi.dealFavoriteForOneVideo({
					bvid: currentBvid,
					addToFavoriteIds: targetFavIds,
					delInFavoriteIds: [],
				})
				if (res.isOk()) {
					successCount++
				} else {
					failedCount++
				}
				toast.loading(`正在批量收藏 (${i + 1}/${targetBvids.length})...`, {
					id: toastId,
					duration: Infinity,
				})
				if (i < targetBvids.length - 1) {
					await new Promise((resolve) => setTimeout(resolve, 120))
				}
			}
			await queryClient.refetchQueries({
				queryKey: ['bilibili', 'favoriteList', 'infiniteFavoriteList'],
				type: 'active',
			})
			if (failedCount === 0) {
				toast.success(`已成功收藏 ${successCount} 首曲目`, {
					id: toastId,
					duration: 2500,
				})
			} else {
				toast.info(`收藏完成：成功 ${successCount}，失败 ${failedCount}`, {
					id: toastId,
					duration: 3500,
				})
			}
		},
		[queryClient],
	)

	const handleConfirm = useCallback(() => {
		if (!playlists || isMutating) return

		if (isBatchMode) {
			if (checkedList.length === 0) {
				toast.info('请至少选择一个收藏夹')
				return
			}
			const targetBvids = [...batchBvids]
			const targetFavIds = [...checkedList]
			close()
			void runBatchFavorite(targetBvids, targetFavIds)
			return
		}

		const singleData = singleQuery.data
		if (!singleData) return

		const initialCheckedIds = new Set(
			singleData
				.filter((item) => item.fav_state === 1)
				.map((item) => item.id.toString()),
		)

		const currentCheckedIds = new Set(checkedList)

		const addToFavoriteIds = Array.from(currentCheckedIds).filter(
			(id) => !initialCheckedIds.has(id),
		)
		const delInFavoriteIds = Array.from(initialCheckedIds).filter(
			(id) => !currentCheckedIds.has(id),
		)

		if (addToFavoriteIds.length === 0 && delInFavoriteIds.length === 0) {
			close()
			return
		}

		try {
			dealFavorite({
				bvid: singleBvid,
				addToFavoriteIds,
				delInFavoriteIds,
			})
		} catch {
			// empty
		}

		close()
		queryClient.removeQueries({
			queryKey: favoriteListQueryKeys.favoriteForOneVideo(
				singleBvid,
				personalInfo?.mid,
			),
		})
	}, [
		playlists,
		singleQuery.data,
		isMutating,
		isBatchMode,
		batchBvids,
		checkedList,
		close,
		runBatchFavorite,
		dealFavorite,
		singleBvid,
		queryClient,
		personalInfo?.mid,
	])

	const renderFavoriteListItem = useCallback(
		({ item }: { item: BilibiliPlaylist }) => (
			<FavoriteListItem
				name={item.title}
				id={item.id}
				checkedList={checkedList}
				setCheckedList={setCheckedList}
			/>
		),
		[checkedList],
	)

	const keyExtractor = useCallback(
		(item: BilibiliPlaylist) => item.id.toString(),
		[],
	)

	const renderContent = () => {
		if (!enable) {
			return (
				<View style={styles.loginPromptContainer}>
					<Text
						variant='titleMedium'
						style={styles.loginPromptText}
					>
						登录{'\u2009bilibili\u2009'}账号后才能查看收藏夹
					</Text>
					<Button
						mode='contained'
						onPress={() => {
							router.navigate('/settings/bilibili-account/qrcode-login')
							close()
						}}
					>
						登录
					</Button>
				</View>
			)
		}
		if (isPending) {
			return (
				<Dialog.Content style={styles.loadingContainer}>
					<ActivityIndicator size={'large'} />
				</Dialog.Content>
			)
		}

		if (isError) {
			return (
				<>
					<Dialog.Content>
						<Text style={[styles.errorText, { color: colors.error }]}>
							加载收藏夹失败
						</Text>
					</Dialog.Content>
					<Dialog.Actions>
						<Button
							onPress={close}
							disabled={isMutating}
						>
							关闭
						</Button>
						<Button onPress={() => refetch()}>重试</Button>
					</Dialog.Actions>
				</>
			)
		}

		return (
			<>
				<Dialog.ScrollArea style={styles.listContainer}>
					<FlatList
						data={playlists || []}
						extraData={checkedList} // 必须添加
						renderItem={renderFavoriteListItem}
						keyExtractor={keyExtractor}
						ListEmptyComponent={
							<View style={styles.emptyListContainer}>
								<Text style={styles.emptyListText}>暂无收藏夹</Text>
							</View>
						}
					/>
				</Dialog.ScrollArea>
				<Dialog.Actions style={styles.actionsContainer}>
					<Button
						onPress={close}
						disabled={isMutating}
					>
						取消
					</Button>
					<Button
						onPress={handleConfirm}
						loading={isMutating}
						disabled={isMutating}
					>
						确定
					</Button>
				</Dialog.Actions>
			</>
		)
	}

	return (
		<>
			<Dialog.Title>
				{isBatchMode
					? `批量添加到收藏夹（共 ${batchBvids.length} 首）`
					: '添加到收藏夹'}
			</Dialog.Title>
			{renderContent()}
		</>
	)
})

const styles = StyleSheet.create({
	loginPromptContainer: {
		paddingTop: 16,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 16,
	},
	loginPromptText: {
		textAlign: 'center',
	},
	loadingContainer: {
		alignItems: 'center',
		paddingVertical: 20,
	},
	errorText: {
		textAlign: 'center',
		padding: 16,
	},
	listContainer: {
		height: 300,
	},
	emptyListContainer: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	emptyListText: {
		padding: 16,
	},
	actionsContainer: {
		marginTop: 16,
	},
})

AddToFavoriteListsModal.displayName = 'AddToFavoriteListsModal'

export default AddToFavoriteListsModal
