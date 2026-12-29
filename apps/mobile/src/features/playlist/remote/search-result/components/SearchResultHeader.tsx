import {
	memo,
	type RefObject,
	useCallback,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from 'react'
import {
	BackHandler,
	type GestureResponderEvent,
	Keyboard,
	type LayoutChangeEvent,
	Platform,
	Pressable,
	StyleSheet,
	TextInput,
	View,
} from 'react-native'
import { Appbar, Icon, Text, useTheme } from 'react-native-paper'
import Animated, {
	cancelAnimation,
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { SearchBarChristmasDecor } from '@/components/christmas/ChristmasDecorations'
import ActivityIndicator from '@/components/common/ActivityIndicator'
import { MultiSelectToolbar } from '@/features/playlist/shared/MultiSelectToolbar'
import useAppStore from '@/hooks/stores/useAppStore'
import * as Haptics from '@/utils/haptics'

const COLLAPSED_PILL_WIDTH = 40
const EXPAND_EASING = Easing.bezier(0.16, 1, 0.3, 1)
const KNOCK_OUT_EASING = Easing.bezier(0.22, 0.04, 0.12, 1)
const COLLAPSE_EASING = Easing.bezier(0.32, 0, 0.2, 1)
const TITLE_RETURN_EASING = Easing.bezier(0.22, 1, 0.36, 1)

export interface SearchResultHeaderHandle {
	collapse: (immediate?: boolean) => void
}

export interface SearchInputOverlayState {
	isOpen: boolean
	query: string
	showSuggestions: boolean
}

interface SearchResultHeaderProps {
	headerRef?: RefObject<SearchResultHeaderHandle | null>
	query: string
	selectMode: boolean
	selectedCount: number
	onExitSelectMode: () => void
	onBack: () => void
	onDoubleTap: (e: GestureResponderEvent) => void | Promise<void>
	onSubmitSearch: (nextQuery: string) => void | Promise<void>
	onSearchStateChange?: (state: SearchInputOverlayState) => void
	onBatchAdd?: () => void
	onSelectAll?: () => void
	onInvertSelect?: () => void
	isAllSelected?: boolean
	onBatchDownload?: () => void
	onBatchAddToFav?: () => void
	placeholder?: string
	isSubmitting?: boolean
}

export const SearchResultHeader = memo(function SearchResultHeader({
	headerRef,
	query,
	selectMode,
	selectedCount,
	onExitSelectMode,
	onBack,
	onDoubleTap,
	onSubmitSearch,
	onSearchStateChange,
	onBatchAdd,
	onSelectAll,
	onInvertSelect,
	isAllSelected = false,
	onBatchDownload,
	onBatchAddToFav,
	placeholder = '关键词 / b23.tv / 视频链接 / av / BV',
	isSubmitting = false,
}: SearchResultHeaderProps) {
	const { colors, dark: isDark } = useTheme()
	const enableChristmasTheme = useAppStore(
		(s) => s.settings.enableChristmasTheme ?? true,
	)
	const insets = useSafeAreaInsets()
	const inputRef = useRef<TextInput>(null)
	const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const isOpenRef = useRef(false)
	const isCollapsingRef = useRef(false)

	const [isSearchOpen, setIsSearchOpen] = useState(false)
	const [inputQuery, setInputQuery] = useState(query)
	const [hasEdited, setHasEdited] = useState(false)
	const [stageWidth, setStageWidth] = useState(0)

	const stageWidthSV = useSharedValue(0)
	const expandProgress = useSharedValue(0)
	const titleKnockProgress = useSharedValue(0)

	const clearFocusTimer = useCallback(() => {
		if (focusTimerRef.current !== null) {
			clearTimeout(focusTimerRef.current)
			focusTimerRef.current = null
		}
	}, [])

	const finishCollapse = useCallback(() => {
		isCollapsingRef.current = false
		isOpenRef.current = false
		setIsSearchOpen(false)
		setHasEdited(false)
	}, [])

	const collapseSearch = useCallback(
		(immediate = false) => {
			if (!isOpenRef.current && !isCollapsingRef.current) return
			clearFocusTimer()
			inputRef.current?.blur()
			Keyboard.dismiss()
			onSearchStateChange?.({
				isOpen: false,
				query: '',
				showSuggestions: false,
			})
			cancelAnimation(expandProgress)
			cancelAnimation(titleKnockProgress)
			if (immediate) {
				expandProgress.set(0)
				titleKnockProgress.set(0)
				finishCollapse()
			} else {
				isCollapsingRef.current = true
				expandProgress.set(
					withTiming(
						0,
						{ duration: 280, easing: COLLAPSE_EASING },
						(finished) => {
							'worklet'
							if (finished) {
								scheduleOnRN(finishCollapse)
							}
						},
					),
				)
				titleKnockProgress.set(
					withDelay(
						140,
						withTiming(0, { duration: 240, easing: TITLE_RETURN_EASING }),
					),
				)
			}
		},
		[
			clearFocusTimer,
			expandProgress,
			finishCollapse,
			onSearchStateChange,
			titleKnockProgress,
		],
	)

	useImperativeHandle(
		headerRef,
		() => ({
			collapse: collapseSearch,
		}),
		[collapseSearch],
	)

	const openSearch = useCallback(() => {
		if (selectMode || (isOpenRef.current && !isCollapsingRef.current)) return
		void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
		isCollapsingRef.current = false
		isOpenRef.current = true
		setInputQuery(query)
		setHasEdited(false)
		setIsSearchOpen(true)
		onSearchStateChange?.({
			isOpen: true,
			query,
			showSuggestions: false,
		})
		cancelAnimation(expandProgress)
		cancelAnimation(titleKnockProgress)
		expandProgress.set(withTiming(1, { duration: 400, easing: EXPAND_EASING }))
		titleKnockProgress.set(
			withDelay(45, withTiming(1, { duration: 340, easing: KNOCK_OUT_EASING })),
		)
		clearFocusTimer()
		focusTimerRef.current = setTimeout(() => {
			if (isOpenRef.current && !isCollapsingRef.current) {
				inputRef.current?.focus()
			}
		}, 160)
	}, [
		clearFocusTimer,
		expandProgress,
		onSearchStateChange,
		query,
		selectMode,
		titleKnockProgress,
	])

	const handleChangeText = useCallback(
		(nextText: string) => {
			setInputQuery(nextText)
			setHasEdited(true)
			if (isOpenRef.current && !isCollapsingRef.current) {
				onSearchStateChange?.({
					isOpen: true,
					query: nextText,
					showSuggestions: nextText.trim().length > 0,
				})
			}
		},
		[onSearchStateChange],
	)

	useEffect(() => {
		setInputQuery(query)
		if (isOpenRef.current) {
			collapseSearch(false)
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps -- only react when route query changes
	}, [query])

	useEffect(() => {
		if (selectMode && isOpenRef.current) {
			collapseSearch(true)
		}
	}, [selectMode, collapseSearch])

	useEffect(() => {
		if (!isSearchOpen) return
		const sub = BackHandler.addEventListener('hardwareBackPress', () => {
			collapseSearch(false)
			return true
		})
		return () => sub.remove()
	}, [isSearchOpen, collapseSearch])

	useEffect(() => {
		return () => {
			clearFocusTimer()
		}
	}, [clearFocusTimer])

	const handleStageLayout = useCallback(
		(e: LayoutChangeEvent) => {
			const w = Math.floor(e.nativeEvent.layout.width)
			if (w > 0) {
				stageWidthSV.set(w)
				setStageWidth((prev) => (prev === w ? prev : w))
			}
		},
		[stageWidthSV],
	)

	const handleBackPress = useCallback(() => {
		if (selectMode) {
			onExitSelectMode()
			return
		}
		if (isOpenRef.current) {
			collapseSearch(false)
			return
		}
		onBack()
	}, [collapseSearch, onBack, onExitSelectMode, selectMode])

	const handleSubmit = useCallback(() => {
		const trimmed = inputQuery.trim()
		if (!trimmed) {
			collapseSearch(false)
			return
		}
		if (trimmed === query.trim()) {
			collapseSearch(false)
			return
		}
		collapseSearch(false)
		void onSubmitSearch(trimmed)
	}, [collapseSearch, inputQuery, onSubmitSearch, query])

	const handleClearOrClose = useCallback(() => {
		if (inputQuery.length > 0) {
			setInputQuery('')
			setHasEdited(true)
			onSearchStateChange?.({
				isOpen: true,
				query: '',
				showSuggestions: false,
			})
			inputRef.current?.focus()
		} else {
			collapseSearch(false)
		}
	}, [collapseSearch, inputQuery.length, onSearchStateChange])

	// 标题被向左展开的搜索框顶飞到左边并随后渐隐消失
	const titleAnimatedStyle = useAnimatedStyle(() => {
		const w = stageWidthSV.value > 0 ? stageWidthSV.value : 260
		const p = titleKnockProgress.value
		const translateX = interpolate(
			p,
			[0, 0.22, 1],
			[0, -w * 0.24, -w * 0.98],
			Extrapolation.CLAMP,
		)
		const scale = interpolate(
			p,
			[0, 0.14, 0.45, 1],
			[1, 0.95, 0.91, 0.86],
			Extrapolation.CLAMP,
		)
		const opacity = interpolate(
			p,
			[0, 0.28, 0.88, 1],
			[1, 0.96, 0.04, 0],
			Extrapolation.CLAMP,
		)
		return {
			opacity,
			transform: [{ translateX }, { scale }],
		}
	})

	// 右上角搜索按钮向左水平延展成搜索框
	const searchPillStyle = useAnimatedStyle(() => {
		const targetW =
			stageWidthSV.value > COLLAPSED_PILL_WIDTH
				? stageWidthSV.value
				: COLLAPSED_PILL_WIDTH
		const width = interpolate(
			expandProgress.value,
			[0, 1],
			[COLLAPSED_PILL_WIDTH, targetW],
			Extrapolation.CLAMP,
		)
		return {
			width,
		}
	})

	const searchBgStyle = useAnimatedStyle(() => {
		const opacity = interpolate(
			expandProgress.value,
			[0, 0.18, 1],
			[0, 1, 1],
			Extrapolation.CLAMP,
		)
		return {
			opacity,
		}
	})

	const inputAnimatedStyle = useAnimatedStyle(() => {
		const opacity = interpolate(
			expandProgress.value,
			[0, 0.55, 0.9, 1],
			[0, 0, 1, 1],
			Extrapolation.CLAMP,
		)
		return {
			opacity,
		}
	})

	const padLeft = insets.left + 4
	const padRight = insets.right + 4
	const fixedInputWidth = Math.max(0, stageWidth - COLLAPSED_PILL_WIDTH)

	return (
		<View
			style={[
				styles.root,
				{
					backgroundColor: colors.elevation.level2,
					paddingTop: insets.top,
				},
			]}
		>
			<View
				style={[
					styles.barRow,
					{
						backgroundColor: colors.elevation.level2,
						paddingLeft: padLeft,
						paddingRight: padRight,
					},
				]}
			>
				{/* 左侧返回按钮始终固定不动 */}
				<View style={styles.backButtonSlot}>
					<Appbar.BackAction onPress={handleBackPress} />
				</View>

				{selectMode ? (
					<View style={styles.selectModeRow}>
						<Pressable
							style={styles.selectModeTitle}
							onPress={onDoubleTap}
						>
							<Text
								variant='titleLarge'
								numberOfLines={1}
								style={{ color: colors.onSurface }}
							>
								{`已选择\u2009${selectedCount}\u2009首`}
							</Text>
						</Pressable>
						<View style={styles.selectModeActions}>
							<MultiSelectToolbar
								actions={{
									...(onSelectAll
										? {
												selectAll: {
													active: isAllSelected,
													accessibilityLabel: isAllSelected
														? '取消全选'
														: '全选',
													onPress: onSelectAll,
												},
											}
										: {}),
									...(onInvertSelect
										? {
												invertSelect: {
													onPress: onInvertSelect,
												},
											}
										: {}),
									...(onBatchAdd
										? {
												addToLocal: {
													onPress: onBatchAdd,
												},
											}
										: {}),
									...(onBatchAddToFav
										? {
												addToBilibiliFav: {
													onPress: onBatchAddToFav,
												},
											}
										: {}),
									...(onBatchDownload
										? {
												download: {
													onPress: onBatchDownload,
												},
											}
										: {}),
								}}
							/>
						</View>
					</View>
				) : (
					/* 中间标题与向右锚定、向左延展的搜索框共享裁剪舞台，保证飞出的标题不会遮挡返回按钮 */
					<View
						style={styles.stage}
						onLayout={handleStageLayout}
					>
						<Animated.View
							pointerEvents={isSearchOpen ? 'none' : 'box-none'}
							style={[styles.titleLayer, titleAnimatedStyle]}
						>
							<Pressable
								style={styles.titlePressable}
								onPress={onDoubleTap}
							>
								<Text
									variant='titleLarge'
									numberOfLines={1}
									style={[styles.titleText, { color: colors.onSurface }]}
								>
									{`搜索结果\u2009-\u2009${query}`}
								</Text>
							</Pressable>
						</Animated.View>

						<Animated.View
							style={[
								styles.searchPill,
								stageWidth > 0 ? searchPillStyle : styles.searchPillCollapsed,
							]}
						>
							<Animated.View
								pointerEvents='none'
								style={[
									StyleSheet.absoluteFill,
									styles.searchPillBg,
									{ backgroundColor: colors.surfaceVariant },
									searchBgStyle,
								]}
							/>
							<Pressable
								accessibilityRole='button'
								accessibilityLabel={isSearchOpen ? '执行搜索' : '展开搜索框'}
								style={styles.leadingIconBtn}
								onPress={isSearchOpen ? handleSubmit : openSearch}
								testID='search-result-header-search-btn'
							>
								{isSubmitting ? (
									<ActivityIndicator size={18} />
								) : (
									<Icon
										source='magnify'
										size={22}
										color={colors.onSurfaceVariant}
									/>
								)}
							</Pressable>
							<Animated.View
								pointerEvents={isSearchOpen ? 'auto' : 'none'}
								style={[
									styles.inputContainer,
									fixedInputWidth > 0 ? { width: fixedInputWidth } : null,
									inputAnimatedStyle,
								]}
							>
								<TextInput
									ref={inputRef}
									value={inputQuery}
									onChangeText={handleChangeText}
									onSubmitEditing={handleSubmit}
									onFocus={() => {
										if (
											isOpenRef.current &&
											!isCollapsingRef.current &&
											hasEdited &&
											inputQuery.trim().length > 0
										) {
											onSearchStateChange?.({
												isOpen: true,
												query: inputQuery,
												showSuggestions: true,
											})
										}
									}}
									placeholder={placeholder}
									placeholderTextColor={colors.onSurfaceVariant}
									returnKeyType='search'
									editable={!isSubmitting}
									autoCorrect={false}
									autoCapitalize='none'
									selectionColor={colors.primary}
									style={[styles.textInput, { color: colors.onSurface }]}
									testID='search-result-header-input'
								/>
								<Pressable
									accessibilityRole='button'
									accessibilityLabel={
										inputQuery.length > 0 ? '清空搜索词' : '收起搜索框'
									}
									hitSlop={8}
									style={styles.trailingIconBtn}
									onPress={handleClearOrClose}
								>
									<Icon
										source={inputQuery.length > 0 ? 'close-circle' : 'close'}
										size={18}
										color={colors.onSurfaceVariant}
									/>
								</Pressable>
							</Animated.View>
						</Animated.View>
						{enableChristmasTheme && isSearchOpen && (
							<Animated.View
								pointerEvents='none'
								style={[
									{
										position: 'absolute',
										right: 0,
										top: 6,
										bottom: 4,
										zIndex: 3,
									},
									stageWidth > 0 ? searchPillStyle : styles.searchPillCollapsed,
									searchBgStyle,
								]}
							>
								<SearchBarChristmasDecor
									isDark={isDark}
									compact
								/>
							</Animated.View>
						)}
					</View>
				)}
			</View>
		</View>
	)
})

const styles = StyleSheet.create({
	root: {
		elevation: 2,
		zIndex: 10,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 1 },
		shadowOpacity: 0.15,
		shadowRadius: 3,
	},
	barRow: {
		height: 64,
		flexDirection: 'row',
		alignItems: 'center',
	},
	backButtonSlot: {
		zIndex: 3,
		alignItems: 'center',
		justifyContent: 'center',
	},
	selectModeRow: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginLeft: 4,
	},
	selectModeTitle: {
		flex: 1,
		justifyContent: 'center',
	},
	selectModeActions: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	stage: {
		flex: 1,
		height: 48,
		marginRight: 4,
		overflow: 'hidden',
		position: 'relative',
		justifyContent: 'center',
	},
	titleLayer: {
		position: 'absolute',
		top: 0,
		bottom: 0,
		left: 0,
		right: COLLAPSED_PILL_WIDTH + 8,
		justifyContent: 'center',
		alignItems: 'center',
		zIndex: 1,
	},
	titlePressable: {
		width: '100%',
		height: '100%',
		justifyContent: 'center',
		alignItems: 'center',
	},
	titleText: {
		textAlign: 'center',
		fontSize: Platform.OS === 'ios' ? 20 : 21,
	},
	searchPill: {
		position: 'absolute',
		right: 0,
		top: 4,
		bottom: 4,
		borderRadius: 20,
		flexDirection: 'row',
		alignItems: 'center',
		overflow: 'hidden',
		zIndex: 2,
	},
	searchPillCollapsed: {
		width: COLLAPSED_PILL_WIDTH,
	},
	searchPillBg: {
		borderRadius: 20,
	},
	leadingIconBtn: {
		width: COLLAPSED_PILL_WIDTH,
		height: 40,
		alignItems: 'center',
		justifyContent: 'center',
		flexShrink: 0,
	},
	inputContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingRight: 4,
		flexShrink: 0,
	},
	textInput: {
		flex: 1,
		fontSize: 15,
		paddingVertical: 0,
		paddingHorizontal: 0,
		height: 36,
	},
	trailingIconBtn: {
		width: 32,
		height: 32,
		alignItems: 'center',
		justifyContent: 'center',
		flexShrink: 0,
	},
})
