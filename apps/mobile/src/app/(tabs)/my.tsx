import { subscribeMyTabKeyboardShortcuts } from '@bbplayer/orpheus'
import { useValue } from '@legendapp/state/react'
import type { TrueSheet } from '@lodev09/react-native-true-sheet'
import Color from 'color'
import dayjs from 'dayjs'
import { eq } from 'drizzle-orm'
import { useLiveQuery } from 'drizzle-orm/expo-sqlite'
import { Image } from 'expo-image'
import { useObserve } from 'expo-observe'
import { useIsFocused, useRouter, useSegments } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
	AppState,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from 'react-native'
import { Icon, List, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
	ChristmasTitleOrnament,
	SantaHatBadge,
} from '@/components/christmas/ChristmasDecorations'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import TabCustomBackground from '@/components/navigation/TabCustomBackground'
import TabThemeProvider from '@/components/navigation/TabThemeProvider'
import { SyncFailuresSheet } from '@/features/playlist/local/components/SyncFailuresSheet'
import ListeningRecordSection from '@/features/profile/ListeningRecordSection'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import { nowPlayingBarStore$ } from '@/hooks/stores/nowPlayingBarStore'
import useAppStore from '@/hooks/stores/useAppStore'
import { useCommentImageViewerStore } from '@/hooks/stores/useCommentImageViewerStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import useSkinForegroundColor from '@/hooks/theme/useSkinForegroundColor'
import { useTabHeaderImage } from '@/hooks/theme/useTabHeaderImage'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import db from '@/lib/db/db'
import * as schema from '@/lib/db/schema'
import { markPerfInteractive } from '@/lib/performance'
import { usePersistedAvatarUri } from '@/lib/storage/accountAvatarCache'
import { useYearInReviewAvailability } from '@/lib/yearInReview/availability'
import * as Haptics from '@/utils/haptics'

export default function MyPage() {
	return (
		<TabThemeProvider tab='my'>
			<MyPageContent />
		</TabThemeProvider>
	)
}

function MyPageContent() {
	useNowPlayingBar()
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const router = useRouter()
	const haveTrack = useCurrentTrack()
	const hideStarPrompt = useAppStore((state) => state.settings.hideStarPrompt)
	const setSettings = useAppStore((state) => state.setSettings)
	const transparentBilibiliCard = useAppStore(
		(state) => state.settings.transparentBilibiliCard ?? false,
	)
	const transparentBBPlayerCard = useAppStore(
		(state) => state.settings.transparentBBPlayerCard ?? false,
	)
	const hideBilibiliCard = useAppStore(
		(state) => state.settings.hideBilibiliCard ?? false,
	)
	const hasCustomBg = useAppStore((state) =>
		Boolean(
			state.settings.customBackgroundSeparateTabs
				? state.settings.customBackgroundMy
				: state.settings.customBackgroundSearch,
		),
	)
	const openModal = useModalStore((state) => state.open)
	const yearInReview = useYearInReviewAvailability()
	const syncFailuresSheetRef = useRef<TrueSheet>(null)
	const { data: syncFailures } = useLiveQuery(
		db
			.select({ id: schema.playlistSyncQueue.id })
			.from(schema.playlistSyncQueue)
			.where(eq(schema.playlistSyncQueue.status, 'failed'))
			.limit(1),
	)

	const headerForegroundColor = useSkinForegroundColor('my')
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())
	const cachedProfile = useAppStore((state) => state.bilibiliUserInfo)
	const account = useAppStore((state) => state.bbplayerAccount)
	const token = useAppStore((state) => state.bbplayerToken)
	const isBBPlayerLoggedIn = Boolean(token)
	const { data: personalInfo } = usePersonalInformation()
	const profile = hasCookie ? (personalInfo ?? cachedProfile) : undefined
	const bilibiliAvatar = usePersistedAvatarUri(
		'bilibili',
		hasCookie ? profile?.face : null,
	)
	const bbplayerAvatar = usePersistedAvatarUri(
		'bbplayer',
		isBBPlayerLoggedIn ? account?.face : null,
	)
	const activeSkin = useActiveSkin()
	const avatarFrameIndex = useSkinStore((state) => state.activeAvatarFrameIndex)
	const avatarFrame = activeSkin?.avatarFrames[avatarFrameIndex]
	const { uri: resolvedHeaderUri } = useTabHeaderImage('my')
	const isFocused = useIsFocused()
	const segments = useSegments()
	const activeHomeTab = useValue(nowPlayingBarStore$.activeHomeTab)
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

	const { markInteractive } = useObserve()
	useEffect(() => {
		markInteractive()
		void markPerfInteractive()
	}, [markInteractive])

	const myTabShortcutEnabled =
		Platform.OS === 'ios' &&
		isFocused &&
		segments[0] === '(tabs)' &&
		activeHomeTab === 'my' &&
		isForeground &&
		modalsCount === 0 &&
		!queueOpen &&
		!imageViewerVisible

	useEffect(() => {
		if (!myTabShortcutEnabled) return
		let lastTriggeredAt = 0
		return subscribeMyTabKeyboardShortcuts((action) => {
			if (action !== 'openSettings') return
			const now = Date.now()
			if (now - lastTriggeredAt < 250) return
			lastTriggeredAt = now
			void Haptics.performHaptics(Haptics.AndroidHaptics.Context_Click)
			router.navigate('/settings')
		})
	}, [myTabShortcutEnabled, router])

	const hasTranslucentBackdrop = Boolean(resolvedHeaderUri || hasCustomBg)

	const cardSurfaceStyle = {
		backgroundColor: hasTranslucentBackdrop
			? Color(colors.elevation.level2).alpha(0.86).rgb().string()
			: colors.elevation.level2,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: Color(colors.outlineVariant).alpha(0.3).rgb().string(),
	}

	const bilibiliCardSurfaceStyle =
		hideBilibiliCard || transparentBilibiliCard
			? {
					backgroundColor: 'transparent',
					borderWidth: 0,
					borderColor: 'transparent',
				}
			: cardSurfaceStyle

	const bilibiliContentOpacity = hideBilibiliCard ? 0 : 1
	const bbplayerCardSurfaceStyle = transparentBBPlayerCard
		? {
				backgroundColor: 'transparent',
				borderWidth: 0,
				borderColor: 'transparent',
			}
		: cardSurfaceStyle

	const chevron = () => (
		<Icon
			source='chevron-right'
			size={24}
			color={colors.onSurfaceVariant}
		/>
	)

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<TabCustomBackground
				tab='my'
				headHeight={insets.top + 116}
			/>
			<SkinAppbarBackground
				tab='my'
				height={insets.top + 116}
			/>
			<View
				style={[
					styles.header,
					{
						paddingTop: insets.top + 6,
						paddingLeft: insets.left + 16,
						paddingRight: insets.right + 16,
					},
				]}
			>
				<View style={styles.titleRow}>
					<Text
						variant='headlineSmall'
						style={[styles.bold, { color: headerForegroundColor }]}
					>
						我的
					</Text>
					<ChristmasTitleOrnament
						kind='snowflake'
						size={20}
					/>
				</View>
				<View style={styles.headerActions}>
					{!hideStarPrompt && (
						<IconButton
							icon='star-outline'
							accessibilityLabel='去 GitHub 点个 Star'
							iconColor={headerForegroundColor}
							onPress={() => openModal('StarPrompt', undefined)}
						/>
					)}
					<IconButton
						icon='cog-outline'
						accessibilityLabel='设置'
						iconColor={headerForegroundColor}
						onPress={() => router.navigate('/settings')}
					/>
				</View>
			</View>
			<View
				style={[
					styles.profileBarContainer,
					{
						paddingLeft: insets.left + 16,
						paddingRight: insets.right + 16,
					},
				]}
			>
				<Pressable
					accessibilityRole='button'
					accessibilityLabel={
						hasCookie ? '管理 Bilibili 账号' : '登录 Bilibili 账号'
					}
					style={({ pressed }) => [
						styles.accountCard,
						bilibiliCardSurfaceStyle,
						!hideBilibiliCard && pressed && styles.cardPressed,
					]}
					onPress={() => router.navigate('/settings/bilibili-account')}
				>
					<View style={styles.cardRow}>
						<View
							style={[
								styles.avatarWrapper,
								{ opacity: bilibiliContentOpacity },
							]}
						>
							<Image
								key={bilibiliAvatar.reloadKey}
								style={styles.avatar}
								source={
									bilibiliAvatar.uri
										? { uri: bilibiliAvatar.uri }
										: require('../../../assets/images/bilibili-default-avatar.jpg')
								}
								cachePolicy='memory-disk'
								onError={bilibiliAvatar.onError}
							/>
							{avatarFrame ? (
								<Image
									source={avatarFrame}
									style={styles.avatarFrame}
									contentFit='contain'
									cachePolicy='memory-disk'
								/>
							) : null}
							{!hideBilibiliCard && <SantaHatBadge variant='red' />}
						</View>
						<View
							style={[
								styles.cardTextColumn,
								{ opacity: bilibiliContentOpacity },
							]}
						>
							<Text
								variant='titleMedium'
								style={[styles.cardTitle, { color: colors.onSurface }]}
								numberOfLines={1}
							>
								{hasCookie
									? (profile?.name ?? 'Bilibili 用户')
									: '登录 Bilibili'}
							</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
								numberOfLines={1}
							>
								{hasCookie
									? 'Bilibili 账号'
									: '登录后使用收藏夹、关注与稍后再看'}
							</Text>
						</View>
						<View style={styles.cardTrailing}>
							<Pressable
								accessibilityRole='button'
								accessibilityLabel={
									hideBilibiliCard
										? '显示 Bilibili 账号信息'
										: '隐藏 Bilibili 账号信息'
								}
								hitSlop={12}
								style={({ pressed }) => [
									styles.eyeButton,
									{
										opacity: hideBilibiliCard ? 0.1 : pressed ? 0.6 : 1.0,
									},
								]}
								onPress={(e) => {
									e.stopPropagation()
									setSettings({ hideBilibiliCard: !hideBilibiliCard })
								}}
							>
								<Icon
									source={hideBilibiliCard ? 'eye-off-outline' : 'eye-outline'}
									size={20}
									color={colors.onSurfaceVariant}
								/>
							</Pressable>
							<View style={{ opacity: bilibiliContentOpacity }}>
								<Icon
									source='chevron-right'
									size={22}
									color={colors.onSurfaceVariant}
								/>
							</View>
						</View>
					</View>
				</Pressable>
			</View>
			<ScrollView
				contentContainerStyle={[
					styles.content,
					{
						paddingBottom: haveTrack ? 150 : 90,
						paddingLeft: insets.left + 16,
						paddingRight: insets.right + 16,
					},
				]}
				showsVerticalScrollIndicator={false}
			>
				<Pressable
					accessibilityRole='button'
					accessibilityLabel='BBPlayer 账号'
					style={({ pressed }) => [
						styles.accountCard,
						styles.secondaryAccountCard,
						bbplayerCardSurfaceStyle,
						pressed && styles.cardPressed,
					]}
					onPress={() => router.navigate('/settings/account')}
				>
					<View style={styles.cardRow}>
						<View style={styles.avatarWrapper}>
							{isBBPlayerLoggedIn && bbplayerAvatar.uri ? (
								<Image
									key={bbplayerAvatar.reloadKey}
									style={styles.avatar}
									source={{ uri: bbplayerAvatar.uri }}
									cachePolicy='memory-disk'
									onError={bbplayerAvatar.onError}
								/>
							) : (
								<View
									style={[
										styles.iconBadge,
										{
											backgroundColor: isBBPlayerLoggedIn
												? colors.primaryContainer
												: colors.secondaryContainer,
										},
									]}
								>
									<Icon
										source='cloud-sync'
										size={20}
										color={
											isBBPlayerLoggedIn
												? colors.onPrimaryContainer
												: colors.onSecondaryContainer
										}
									/>
								</View>
							)}
							{avatarFrame ? (
								<Image
									source={avatarFrame}
									style={styles.avatarFrame}
									contentFit='contain'
									cachePolicy='memory-disk'
								/>
							) : null}
							<SantaHatBadge variant='green' />
						</View>
						<View style={styles.cardTextColumn}>
							<Text
								variant='titleMedium'
								style={[styles.cardTitle, { color: colors.onSurface }]}
								numberOfLines={1}
							>
								{isBBPlayerLoggedIn
									? account?.name || 'BBPlayer 账号'
									: 'BBPlayer 账号'}
							</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
								numberOfLines={1}
							>
								{isBBPlayerLoggedIn
									? account?.username
										? `@${account.username} · 云端共享歌单`
										: '已连接云端共享歌单'
									: '开启歌单共享与跨设备云同步'}
							</Text>
						</View>
						<View style={styles.cardTrailing}>
							<View
								style={[
									styles.statusBadge,
									{
										backgroundColor: isBBPlayerLoggedIn
											? colors.primaryContainer
											: Color(colors.onSurfaceVariant)
													.alpha(0.12)
													.rgb()
													.string(),
									},
								]}
							>
								<Text
									variant='labelSmall'
									style={[
										styles.statusBadgeText,
										{
											color: isBBPlayerLoggedIn
												? colors.onPrimaryContainer
												: colors.onSurfaceVariant,
										},
									]}
								>
									{isBBPlayerLoggedIn ? '已登录' : '未登录'}
								</Text>
							</View>
							<Icon
								source='chevron-right'
								size={22}
								color={colors.onSurfaceVariant}
							/>
						</View>
					</View>
				</Pressable>
				<ListeningRecordSection />
				<SettingsSectionTitle
					title='我的内容'
					first
				/>
				<View>
					{syncFailures.length > 0 && (
						<List.Item
							title='歌单同步失败'
							left={(props) => (
								<List.Icon
									{...props}
									icon='alert-circle-outline'
									color={colors.error}
								/>
							)}
							right={chevron}
							onPress={() => void syncFailuresSheetRef.current?.present()}
						/>
					)}
					<List.Item
						title='最近常听'
						left={(props) => (
							<List.Icon
								{...props}
								icon='history'
							/>
						)}
						right={chevron}
						onPress={() => router.navigate('/playlist/recently')}
					/>
					<List.Item
						title='我的关注'
						left={(props) => (
							<List.Icon
								{...props}
								icon='account-heart-outline'
							/>
						)}
						right={chevron}
						onPress={() => router.navigate('/following')}
					/>
					<List.Item
						title='下载管理'
						left={(props) => (
							<List.Icon
								{...props}
								icon='download-box-outline'
							/>
						)}
						right={chevron}
						onPress={() => router.navigate('/downloaded')}
					/>
					<List.Item
						title='稍后再看'
						left={(props) => (
							<List.Icon
								{...props}
								icon='timer-outline'
							/>
						)}
						right={chevron}
						onPress={() =>
							router.navigate(
								hasCookie
									? '/playlist/remote/toview'
									: '/settings/bilibili-account',
							)
						}
					/>
					{yearInReview.open && (
						<List.Item
							testID='my-year-in-review'
							title={`${yearInReview.year} 年度听歌报告`}
							left={(props) => (
								<List.Icon
									{...props}
									icon='party-popper'
								/>
							)}
							right={chevron}
							onPress={() => router.navigate('/year-in-review')}
						/>
					)}
					<List.Item
						title='那年今日'
						left={(props) => (
							<List.Icon
								{...props}
								icon='calendar-month-outline'
							/>
						)}
						right={chevron}
						onPress={() =>
							router.navigate(
								`/history/${dayjs().subtract(1, 'month').format('YYYY-MM-DD')}`,
							)
						}
					/>
				</View>
			</ScrollView>
			<SyncFailuresSheet ref={syncFailuresSheetRef} />
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	header: {
		paddingHorizontal: 16,
		paddingBottom: 8,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	titleRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	headerActions: {
		flexDirection: 'row',
		alignItems: 'center',
		marginVertical: -10,
		marginRight: -6,
	},
	profileBarContainer: {
		paddingHorizontal: 16,
		paddingBottom: 6,
	},
	accountCard: {
		width: '100%',
		height: 56,
		paddingHorizontal: 14,
		borderRadius: 16,
		justifyContent: 'center',
	},
	secondaryAccountCard: {
		marginBottom: 8,
	},
	cardPressed: {
		opacity: 0.76,
	},
	cardRow: {
		width: '100%',
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
	},
	avatarWrapper: {
		width: 38,
		height: 38,
		alignItems: 'center',
		justifyContent: 'center',
		flexShrink: 0,
	},
	avatar: {
		width: 38,
		height: 38,
		borderRadius: 19,
	},
	avatarFrame: {
		position: 'absolute',
		width: 52,
		height: 52,
	},
	iconBadge: {
		width: 38,
		height: 38,
		borderRadius: 19,
		alignItems: 'center',
		justifyContent: 'center',
	},
	cardTextColumn: {
		flex: 1,
		minWidth: 0,
		justifyContent: 'center',
		gap: 2,
	},
	cardTitle: {
		fontWeight: 'bold',
	},
	eyeButton: {
		padding: 4,
		justifyContent: 'center',
		alignItems: 'center',
	},
	cardTrailing: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		flexShrink: 0,
	},
	statusBadge: {
		paddingHorizontal: 8,
		paddingVertical: 2,
		borderRadius: 999,
	},
	statusBadgeText: {
		fontWeight: '600',
	},
	content: {
		paddingHorizontal: 16,
		paddingTop: 6,
	},
	bold: {
		fontWeight: 'bold',
	},
})
