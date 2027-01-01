import { useObserve } from 'expo-observe'
import { useFocusEffect, useRouter } from 'expo-router'
import { useIncomingShare } from 'expo-sharing'
import {
	type ComponentRef,
	useCallback,
	useDeferredValue,
	useEffect,
	useRef,
	useState,
} from 'react'
import {
	BackHandler,
	Keyboard,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	StyleSheet,
	ToastAndroid,
	useColorScheme,
	View,
} from 'react-native'
import { Searchbar, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
	ChristmasTitleOrnament,
	SearchBarChristmasDecor,
} from '@/components/christmas/ChristmasDecorations'
import ActivityIndicator from '@/components/common/ActivityIndicator'
import { alert } from '@/components/modals/AlertModal'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import TabCustomBackground from '@/components/navigation/TabCustomBackground'
import TabThemeProvider from '@/components/navigation/TabThemeProvider'
import SearchHistory from '@/features/search/SearchHistory'
import SearchSuggestions from '@/features/search/SearchSuggestions'
import { useSearchHistory } from '@/features/search/useSearchHistory'
import { YearInReviewBanner } from '@/features/yearInReview/YearInReviewBanner'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useBottomTabBarHeight } from '@/hooks/router/useBottomTabBarHeight'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinForegroundColor from '@/hooks/theme/useSkinForegroundColor'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { markPerfInteractive } from '@/lib/performance'
import { useActiveFestivalTheme } from '@/lib/theme/festivalTheme'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import {
	matchSearchStrategies,
	navigateWithSearchStrategy,
} from '@/utils/search'

export default function SearchPage() {
	return (
		<TabThemeProvider tab='search'>
			<SearchPageContent />
		</TabThemeProvider>
	)
}

function SearchPageContent() {
	useNowPlayingBar()
	const { colors } = useTheme()
	const colorScheme = useColorScheme()
	const isDark = colorScheme === 'dark'
	const activeFestivalTheme = useActiveFestivalTheme()
	const insets = useSafeAreaInsets()
	const router = useRouter()
	const haveTrack = useCurrentTrack()
	const headerForegroundColor = useSkinForegroundColor('search')
	const [searchQuery, setSearchQuery] = useState('')
	const deferredSearchQuery = useDeferredValue(searchQuery)
	const {
		searchHistory,
		addSearchHistory,
		clearSearchHistory,
		removeSearchHistoryItem,
	} = useSearchHistory()
	const [isLoading, setIsLoading] = useState(false)
	const [searchFocused, setSearchFocused] = useState(false)
	const suggestionsVisible =
		searchFocused &&
		searchQuery.trim().length > 0 &&
		deferredSearchQuery.trim().length > 0
	const searchBarRef = useRef<ComponentRef<typeof Searchbar>>(null)
	const dismissPanel = useCallback(() => {
		setSearchFocused(false)
		searchBarRef.current?.blur()
		Keyboard.dismiss()
	}, [])
	useFocusEffect(
		useCallback(() => {
			const backSubscription = BackHandler.addEventListener(
				'hardwareBackPress',
				() => {
					if (!searchFocused) return false
					dismissPanel()
					return true
				},
			)
			// Android 在输入法打开时会先由系统处理返回键，此时仍需收起面板。
			const keyboardSubscription = Keyboard.addListener(
				'keyboardDidHide',
				dismissPanel,
			)
			return () => {
				backSubscription.remove()
				keyboardSubscription.remove()
			}
		}, [dismissPanel, searchFocused]),
	)
	useFocusEffect(useCallback(() => () => dismissPanel(), [dismissPanel]))
	const [contentHeight, setContentHeight] = useState(0)
	const bottomTabBarHeight = useBottomTabBarHeight()
	const enableFloatingTabBar = useAppStore(
		(state) => state.settings.enableFloatingTabBar ?? false,
	)
	const contentBottomPadding =
		(haveTrack ? 86 : 24) +
		(enableFloatingTabBar || Platform.OS === 'ios' ? bottomTabBarHeight : 0)
	const { resolvedSharedPayloads, isResolving, clearSharedPayloads } =
		useIncomingShare()
	const { markInteractive } = useObserve()
	useEffect(() => {
		markInteractive()
		void markPerfInteractive()
	}, [markInteractive])

	const handleEnter = useCallback(
		async (query: string) => {
			if (!query.trim()) return
			dismissPanel()
			setIsLoading(true)
			try {
				const result = await matchSearchStrategies(query)
				if (navigateWithSearchStrategy(result, router) === 1) {
					addSearchHistory(query)
				}
				setSearchQuery('')
			} catch (error) {
				toastAndLogError('搜索失败，请重试', error, 'UI.Search')
			} finally {
				setIsLoading(false)
			}
		},
		[addSearchHistory, dismissPanel, router],
	)

	const handleSuggestionPress = useCallback(
		(query: string) => {
			void handleEnter(query)
		},
		[handleEnter],
	)

	const handleHistoryPress = useCallback((query: string) => {
		setSearchQuery(query)
		setSearchFocused(true)
		requestAnimationFrame(() => {
			searchBarRef.current?.focus()
		})
	}, [])

	const handleClearHistory = useCallback(() => {
		alert(
			'清空搜索历史？',
			'确定要清空吗？',
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						clearSearchHistory()
					},
				},
			],
			{ cancelable: true },
		)
	}, [clearSearchHistory])

	const handleRemoveHistoryItem = useCallback(
		(id: string) => {
			if (!searchHistory?.some((h) => h.id === id)) return
			void Haptics.performHaptics(Haptics.AndroidHaptics.Gesture_End)
			removeSearchHistoryItem(id)
		},
		[searchHistory, removeSearchHistoryItem],
	)

	useEffect(() => {
		if (resolvedSharedPayloads.length === 0) return
		if (resolvedSharedPayloads.length > 1) {
			if (Platform.OS === 'android') {
				ToastAndroid.show('收到多个共享内容，已忽略', ToastAndroid.SHORT)
			} else {
				alert(
					'收到多个共享内容，已忽略',
					'当前版本仅支持处理单个共享内容，已忽略其他内容',
					[{ text: '确定' }],
				)
			}
		}
		const data = resolvedSharedPayloads[0]
		let query: string | undefined
		if (data.shareType === 'text') {
			query = data.value
		}
		if (!query) {
			clearSharedPayloads()
			return
		}

		clearSharedPayloads()
		void handleEnter(query)
	}, [resolvedSharedPayloads, clearSharedPayloads, handleEnter])

	return (
		<KeyboardAvoidingView
			style={[styles.container, { backgroundColor: colors.background }]}
			behavior={Platform.OS === 'ios' ? 'padding' : undefined}
		>
			<TabCustomBackground
				tab='search'
				headHeight={insets.top + 116}
			/>
			<SkinAppbarBackground
				tab='search'
				height={insets.top + 116}
			/>
			{searchFocused && (
				<Pressable
					style={StyleSheet.absoluteFill}
					onPress={dismissPanel}
					accessibilityLabel='收起搜索建议'
					testID='search-panel-backdrop'
				/>
			)}
			<View
				pointerEvents='box-none'
				style={{
					flex: 1,
					paddingLeft: insets.left,
					paddingRight: insets.right,
				}}
			>
				<View
					pointerEvents='none'
					style={[styles.header, { paddingTop: insets.top + 8 }]}
				>
					<View style={styles.titleRow}>
						<Text
							variant='headlineSmall'
							style={[styles.title, { color: headerForegroundColor }]}
						>
							搜索
						</Text>
						<ChristmasTitleOrnament
							kind='tree'
							size={22}
						/>
					</View>
				</View>
				<View
					pointerEvents='box-none'
					style={styles.searchbarContainer}
				>
					<Searchbar
						ref={searchBarRef}
						placeholder='关键词 / b23.tv / 视频链接 / av / BV'
						value={searchQuery}
						onChangeText={setSearchQuery}
						onSubmitEditing={() => void handleEnter(searchQuery)}
						onIconPress={() => void handleEnter(searchQuery)}
						onClearIconPress={() => setSearchQuery('')}
						onFocus={() => setSearchFocused(true)}
						onBlur={() => setSearchFocused(false)}
						loading={isLoading}
						editable={!isLoading}
						returnKeyType='search'
						elevation={0}
						mode='bar'
						style={[
							styles.searchbar,
							{ backgroundColor: colors.surfaceVariant },
							activeFestivalTheme === 'christmas' && {
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: isDark
									? 'rgba(216, 236, 255, 0.35)'
									: 'rgba(130, 178, 222, 0.55)',
							},
							activeFestivalTheme === 'newyear' && {
								borderWidth: StyleSheet.hairlineWidth,
								borderColor: isDark
									? 'rgba(248, 212, 130, 0.42)'
									: 'rgba(218, 68, 80, 0.42)',
							},
						]}
						testID='search-bar'
					/>
					<SearchBarChristmasDecor isDark={isDark} />
				</View>
				<View
					pointerEvents='box-none'
					style={[styles.content, { paddingBottom: contentBottomPadding }]}
					onLayout={({ nativeEvent }) =>
						setContentHeight(nativeEvent.layout.height)
					}
				>
					{isResolving ? (
						<ActivityIndicator style={styles.resolving} />
					) : (
						<>
							<YearInReviewBanner screen='home' />
							<SearchHistory
								searchHistory={searchHistory}
								onHistoryPress={handleHistoryPress}
								onClearHistory={handleClearHistory}
								onRemoveHistoryItem={handleRemoveHistoryItem}
								onDismiss={dismissPanel}
								panelVisible={suggestionsVisible}
							/>
							<View
								pointerEvents='box-none'
								style={styles.suggestions}
							>
								<SearchSuggestions
									query={deferredSearchQuery}
									visible={suggestionsVisible}
									availableHeight={contentHeight - contentBottomPadding}
									onSuggestionPress={handleSuggestionPress}
								/>
							</View>
						</>
					)}
				</View>
			</View>
		</KeyboardAvoidingView>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	header: { paddingHorizontal: 16, paddingBottom: 16, minHeight: 56 },
	titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	title: { fontWeight: 'bold' },
	searchbarContainer: {
		paddingHorizontal: 16,
		paddingBottom: 16,
		position: 'relative',
	},
	searchbar: { borderRadius: 9999 },
	content: { flex: 1, paddingHorizontal: 16 },
	suggestions: { position: 'absolute', top: 0, left: 16, right: 16, zIndex: 1 },
	resolving: { flex: 1 },
})
