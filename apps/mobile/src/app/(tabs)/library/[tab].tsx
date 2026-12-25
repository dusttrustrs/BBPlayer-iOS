import { subscribeLibraryTabKeyboardShortcuts } from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import Icon from '@react-native-vector-icons/material-design-icons'
import { useObserve } from 'expo-observe'
import { useIsFocused, useLocalSearchParams, useSegments } from 'expo-router'
import { useCallback, useEffect, useState, useTransition } from 'react'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import { Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SceneMap, TabBar, TabView } from 'react-native-tab-view'

import { ChristmasTitleOrnament } from '@/components/christmas/ChristmasDecorations'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import TabCustomBackground from '@/components/navigation/TabCustomBackground'
import TabThemeProvider from '@/components/navigation/TabThemeProvider'
import CollectionListComponent from '@/features/library/collection/CollectionList'
import FavoriteFolderListComponent from '@/features/library/favorite/FavoriteFolderList'
import LocalPlaylistListComponent, {
	libraryPlaylistDragging$,
} from '@/features/library/local/LocalPlaylistList'
import RecommendListComponent from '@/features/library/recommend/RecommendList'
import { YearInReviewBanner } from '@/features/yearInReview/YearInReviewBanner'
import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
import { useCommentImageViewerStore } from '@/hooks/stores/useCommentImageViewerStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import useSkinForegroundColor from '@/hooks/theme/useSkinForegroundColor'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { markPerfInteractive } from '@/lib/performance'
import * as Haptics from '@/utils/haptics'

const renderScene = SceneMap({
	local: LocalPlaylistListComponent,
	favorite: FavoriteFolderListComponent,
	collection: CollectionListComponent,
	recommend: RecommendListComponent,
})

const routes = [
	{ key: 'local', title: '播放列表' },
	{ key: 'favorite', title: '收藏夹' },
	{ key: 'collection', title: '合集' },
	{ key: 'recommend', title: '推荐' },
]

export enum Tabs {
	Local = 0,
	Favorite = 1,
	Collection = 2,
	Recommend = 3,
}

export default function Library() {
	return (
		<TabThemeProvider tab='library'>
			<LibraryContent />
		</TabThemeProvider>
	)
}

function LibraryContent() {
	useNowPlayingBar()
	const [index, setIndex] = useState(Tabs.Local)
	const [_, startTransition] = useTransition()
	const insets = useSafeAreaInsets()
	const colors = useTheme().colors
	const headerForegroundColor = useSkinForegroundColor('library')
	const { tab } = useLocalSearchParams<{ tab: string }>()
	const { markInteractive } = useObserve()
	const isFocused = useIsFocused()
	const segments = useSegments()
	const activeHomeTab = useValue(nowPlayingBarStore$.activeHomeTab)
	const isDraggingPlaylist = useValue(libraryPlaylistDragging$)
	const [isForeground, setIsForeground] = useState(
		AppState.currentState === 'active',
	)
	const modalsCount = useModalStore((state) => state.modals.length)
	const queueOpen = usePlayerQueueSheetStore((state) => state.isOpen)
	const imageViewerVisible = useCommentImageViewerStore(
		(state) => state.visible,
	)

	useEffect(() => {
		const subscription = AppState.addEventListener('change', (status) => {
			setIsForeground(status === 'active')
		})
		return () => subscription.remove()
	}, [])

	useEffect(() => {
		markInteractive()
		void markPerfInteractive()
	}, [markInteractive])

	// 仅在路由参数变化时定位分页，返回音乐库时保留用户当前选择。
	useEffect(() => {
		if (tab === undefined) return
		const numTab = Number(tab)
		if (!Number.isInteger(numTab) || numTab < 0 || numTab >= routes.length)
			return
		startTransition(() => {
			setIndex(numTab)
		})
	}, [tab, startTransition])

	const libraryTabShortcutEnabled =
		Platform.OS === 'ios' &&
		isFocused &&
		segments[0] === '(tabs)' &&
		activeHomeTab === 'library' &&
		isForeground &&
		modalsCount === 0 &&
		!queueOpen &&
		!imageViewerVisible

	useEffect(() => {
		if (!libraryTabShortcutEnabled) return
		let lastTriggeredAt = 0
		return subscribeLibraryTabKeyboardShortcuts((action) => {
			const now = Date.now()
			if (now - lastTriggeredAt < 140) return
			lastTriggeredAt = now
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			startTransition(() => {
				setIndex((prev) =>
					action === 'prevLibraryTab'
						? (prev - 1 + routes.length) % routes.length
						: (prev + 1) % routes.length,
				)
			})
		})
	}, [libraryTabShortcutEnabled, startTransition])

	const renderTabBar = useCallback(
		(props: Parameters<typeof TabBar>[0]) => (
			<TabBar
				style={{
					backgroundColor: 'transparent',
					marginBottom: 8,
					marginTop: 8,
				}}
				indicatorStyle={{ backgroundColor: colors.onSecondaryContainer }}
				activeColor={colors.onSecondaryContainer}
				inactiveColor={colors.onSurface}
				{...props}
			/>
		),
		[colors.onSecondaryContainer, colors.onSurface],
	)

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<TabCustomBackground
				tab='library'
				headHeight={insets.top + 116}
			/>
			<SkinAppbarBackground
				tab='library'
				height={insets.top + 116}
			/>
			<View
				style={{
					paddingBottom: 0,
					flex: 1,
					paddingTop: insets.top + 8,
					paddingLeft: insets.left,
					paddingRight: insets.right,
				}}
			>
				<View style={[styles.header]}>
					<View style={styles.titleRow}>
						<Text
							variant='headlineSmall'
							style={[styles.title, { color: headerForegroundColor }]}
						>
							音乐库
						</Text>
						<ChristmasTitleOrnament
							kind='holly'
							size={21}
						/>
					</View>
				</View>
				<View style={{ marginHorizontal: 16 }}>
					<YearInReviewBanner screen='library' />
				</View>
				<TabView
					style={[styles.tabView, { backgroundColor: 'transparent' }]}
					swipeEnabled={!isDraggingPlaylist}
					lazy
					lazyPreloadDistance={1}
					navigationState={{ index, routes }}
					renderScene={renderScene}
					renderTabBar={renderTabBar}
					onIndexChange={(i) => {
						startTransition(() => {
							setIndex(i)
						})
					}}
					options={{
						favorite: {
							icon: ({ focused, color, size }) => (
								<Icon
									name={
										focused ? 'star-box-multiple' : 'star-box-multiple-outline'
									}
									size={size}
									color={color}
								/>
							),
						},
						collection: {
							icon: ({ focused, color, size }) => (
								<Icon
									name={focused ? 'folder' : 'folder-outline'}
									size={size}
									color={color}
								/>
							),
						},
						recommend: {
							icon: ({ focused, color, size }) => (
								<Icon
									name={focused ? 'compass' : 'compass-outline'}
									size={size}
									color={color}
								/>
							),
						},
						local: {
							icon: ({ focused, color, size }) => (
								<Icon
									name={focused ? 'list-box' : 'list-box-outline'}
									size={size}
									color={color}
								/>
							),
						},
					}}
				/>
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		marginHorizontal: 16,
		justifyContent: 'space-between',
	},
	titleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	title: {
		fontWeight: 'bold',
	},
	tabView: {
		flex: 1,
	},
})
