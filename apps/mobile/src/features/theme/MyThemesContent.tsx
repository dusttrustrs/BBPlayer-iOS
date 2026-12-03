import { BootSplashVideoView } from '@bbplayer/native'
import { SegmentedControl } from '@expo/ui/community/segmented-control'
import { Slider } from '@expo/ui/community/slider'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { WavySlider } from 'expo-wavy-slider'
import { useEffect, useRef, useState } from 'react'
import {
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from 'react-native'
import { Dialog, Icon, Portal, Text, useTheme } from 'react-native-paper'
import { useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import AnimatedModalOverlay from '@/components/common/AnimatedModalOverlay'
import Button from '@/components/common/Button'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { alert } from '@/components/modals/AlertModal'
import type { HomeTabKey } from '@/components/navigation/TabCustomBackground'
import useSkinStore, {
	DEFAULT_HOME_TAB_TOGGLES,
	type HomeTabToggleMap,
	type SkinHeaderSourceMode,
} from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { resolveCustomHeaderUri } from '@/lib/theme/customHeader'
import { loadSkinAssets, resolveSkinRootUri } from '@/lib/theme/runtime'
import { uninstallSkin } from '@/lib/theme/SkinManager'
import type {
	AppSkin,
	InstalledSkinMeta,
	SkinAssetDeclaration,
	SkinAssetFeatures,
	SkinBootSplashAsset,
} from '@/lib/theme/types'
import { assetFeaturesFromManifest } from '@/lib/theme/types'
import { storage } from '@/utils/mmkv'

import CustomHeaderModal from './CustomHeaderModal'

const SKIN_FEATURE_LABELS: Array<[keyof SkinAssetFeatures, string]> = [
	['cards', '海报'],
	['skins', '头图/底栏'],
	['playIcons', '滑块'],
	['thumbups', '点赞动画'],
	['loadings', '刷新动画'],
	['avatarFrames', '头像框'],
]

const HOME_TAB_META: Array<{
	key: HomeTabKey
	label: string
	skinSlot: 'home' | 'library' | 'settings'
	fallbackIcon: string
}> = [
	{ key: 'search', label: '搜索', skinSlot: 'home', fallbackIcon: 'magnify' },
	{
		key: 'library',
		label: '音乐库',
		skinSlot: 'library',
		fallbackIcon: 'bookshelf',
	},
	{ key: 'my', label: '我的', skinSlot: 'settings', fallbackIcon: 'account' },
]

const EMPTY_INSTALLED_SKINS: InstalledSkinMeta[] = []

const deleteSkin = (skin: InstalledSkinMeta) => {
	alert(
		'删除装扮',
		`确定删除「${skin.name}」吗？`,
		[
			{ text: '取消' },
			{
				text: '删除',
				onPress: () => {
					void uninstallSkin(skin.id)
				},
			},
		],
		{ cancelable: true },
	)
}

function localAssetUri(rootUri: string, path: string | null | undefined) {
	if (!path) return null
	if (/^(file|https?):\/\//.test(path)) return path
	return `${rootUri.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

export default function MyThemesContent({
	disabled = false,
}: {
	disabled?: boolean
}) {
	const router = useRouter()
	const colors = useTheme().colors
	const activeSkin = useActiveSkin()
	const activeSkinId = useSkinStore((state) => state.activeSkinId)
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const activePlayIconIndex = useSkinStore((state) => state.activePlayIconIndex)
	const activeThumbUpIndex = useSkinStore((state) => state.activeThumbUpIndex)
	const activeLoadingIndex = useSkinStore((state) => state.activeLoadingIndex)
	const activeAvatarFrameIndex = useSkinStore(
		(state) => state.activeAvatarFrameIndex,
	)
	const headerEnabledTabs = useSkinStore(
		(state) => state.headerEnabledTabs ?? DEFAULT_HOME_TAB_TOGGLES,
	)
	const headerSourceMode = useSkinStore(
		(state) => state.headerSourceMode ?? 'skin',
	)
	const customHeaderSeparateTabs = useSkinStore(
		(state) => state.customHeaderSeparateTabs ?? false,
	)
	const customHeaderUnified = useSkinStore((state) => state.customHeaderUnified)
	const customHeaderSearch = useSkinStore((state) => state.customHeaderSearch)
	const customHeaderLibrary = useSkinStore((state) => state.customHeaderLibrary)
	const customHeaderMy = useSkinStore((state) => state.customHeaderMy)
	const enabledTabBarIcons = useSkinStore(
		(state) => state.enabledTabBarIcons ?? DEFAULT_HOME_TAB_TOGGLES,
	)
	const tabBarIconSilhouette = useSkinStore(
		(state) => state.tabBarIconSilhouette ?? false,
	)
	const installedSkins = useSkinStore(
		(state) => state.installedSkins ?? EMPTY_INSTALLED_SKINS,
	)
	const playFullSkinBootSplashAnimation = useSkinStore(
		(state) => state.playFullSkinBootSplashAnimation,
	)
	const selectedSkinBootSplashAssetId = useSkinStore(
		(state) => state.selectedSkinBootSplashAssetId,
	)
	const selectedSkinBootSplashMode = useSkinStore(
		(state) => state.selectedSkinBootSplashMode,
	)
	const skinSliderThumbSize = useSkinStore(
		(state) => state.skinSliderThumbSize ?? 20,
	)
	const skinSliderThumbOffsetX = useSkinStore(
		(state) => state.skinSliderThumbOffsetX ?? 0,
	)
	const skinSliderThumbOffsetY = useSkinStore(
		(state) => state.skinSliderThumbOffsetY ?? 0,
	)
	const setSkinSettings = useSkinStore((state) => state.setSkinSettings)
	const [previewAsset, setPreviewAsset] = useState<SkinBootSplashAsset | null>(
		null,
	)
	const [customHeaderModalVisible, setCustomHeaderModalVisible] =
		useState(false)

	const selectedBootSplashAsset =
		activeSkin?.bootSplash.items?.find(
			(item) => item.id === selectedSkinBootSplashAssetId,
		) ?? activeSkin?.bootSplash.items?.[0]
	const selectedMode =
		selectedBootSplashAsset?.video && selectedSkinBootSplashMode === 'video'
			? '动图'
			: '静态海报'

	const selectBootSplashAsset = (
		item: SkinBootSplashAsset,
		mode: 'poster' | 'video',
	) => {
		setSkinSettings({
			selectedSkinBootSplashAssetId: item.id,
			selectedSkinBootSplashMode: item.video ? mode : 'poster',
		})
		setPreviewAsset(null)

		const resolvedAsset = activeSkin?.bootSplash.items?.find(
			(i) => i.id === item.id,
		)
		const cardPath = resolvedAsset?.card ?? null
		const videoPath =
			item.video && mode === 'video' ? (resolvedAsset?.video ?? null) : null
		storage.set(
			'boot_splash_preload',
			JSON.stringify({
				skinId: activeSkinId,
				video: videoPath,
				card: cardPath,
			}),
		)
	}

	const activeInstalledSkin = installedSkins.find(
		(skin) => skin.id === activeSkinId,
	)

	if (disabled) {
		return (
			<View style={styles.emptyContainer}>
				<Icon
					source='palette-outline'
					size={40}
					color={colors.onSurfaceVariant}
				/>
				<Text
					variant='bodyMedium'
					style={{ color: colors.onSurfaceVariant, textAlign: 'center' }}
				>
					纯白背景（墨水屏）模式下暂不支持管理主题装扮
				</Text>
			</View>
		)
	}

	if (installedSkins.length === 0) {
		return (
			<View style={styles.emptyContainer}>
				<Icon
					source='palette-outline'
					size={42}
					color={colors.onSurfaceVariant}
				/>
				<Text
					variant='titleMedium'
					style={{ color: colors.onSurface }}
				>
					暂无已安装主题
				</Text>
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant, textAlign: 'center' }}
				>
					前往主题商店搜索并安装装扮后，即可在此管理应用主题、滑块、点赞动画、刷新动画、头像框与启动动画素材
				</Text>
				<Button
					mode='contained'
					onPress={() => router.navigate('/settings/appearance/theme-search')}
				>
					去添加主题
				</Button>
			</View>
		)
	}

	return (
		<>
			<View style={styles.firstSection}>
				<Text variant='titleMedium'>已安装主题</Text>
				<View style={styles.skinList}>
					{installedSkins.map((skin) => {
						const coverUri = localAssetUri(
							resolveSkinRootUri(skin.id, skin.rootUri),
							skin.coverPath,
						)
						const selected = skin.id === activeSkinId
						return (
							<Pressable
								key={skin.id}
								style={[
									styles.skinRow,
									{
										borderColor: selected
											? colors.primary
											: colors.outlineVariant,
									},
								]}
								onPress={() => {
									storage.remove('boot_splash_preload')
									setSkinSettings({
										activeAvatarFrameIndex: 0,
										activeLoadingIndex: 0,
										activePlayIconIndex: 0,
										activeSkinId: skin.id,
										activeSkinIndex: 0,
										activeThumbUpIndex: 0,
									})
								}}
							>
								{coverUri ? (
									<Image
										source={{ uri: coverUri }}
										style={styles.skinCover}
										contentFit='cover'
									/>
								) : (
									<View
										style={[
											styles.skinCover,
											{ backgroundColor: colors.surfaceVariant },
										]}
									/>
								)}
								<View style={styles.skinText}>
									<Text numberOfLines={1}>{skin.name}</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
									>
										{selected ? '正在使用' : '点击切换'}
									</Text>
								</View>
								{selected ? (
									<Icon
										source='check-circle'
										size={20}
										color={colors.primary}
									/>
								) : null}
								<Pressable
									style={styles.iconAction}
									onPress={(event) => {
										event.stopPropagation()
										deleteSkin(skin)
									}}
									hitSlop={8}
								>
									<Icon
										source='trash-can-outline'
										size={20}
										color={colors.error}
									/>
								</Pressable>
							</Pressable>
						)
					})}
				</View>
			</View>

			{activeSkinId && activeSkin ? (
				<View style={styles.section}>
					{activeInstalledSkin ? (
						<InstalledAssetSections
							activeAvatarFrameIndex={activeAvatarFrameIndex}
							activeLoadingIndex={activeLoadingIndex}
							activePlayIconIndex={activePlayIconIndex}
							activeSkinIndex={activeSkinIndex}
							activeThumbUpIndex={activeThumbUpIndex}
							headerEnabledTabs={headerEnabledTabs}
							headerSourceMode={headerSourceMode}
							customHeaderSeparateTabs={customHeaderSeparateTabs}
							customHeaderPreviewUri={
								customHeaderSeparateTabs
									? resolveCustomHeaderUri(
											customHeaderSearch ??
												customHeaderLibrary ??
												customHeaderMy,
										)
									: resolveCustomHeaderUri(customHeaderUnified)
							}
							hasAnyCustomHeader={Boolean(
								customHeaderSeparateTabs
									? customHeaderSearch || customHeaderLibrary || customHeaderMy
									: customHeaderUnified,
							)}
							enabledTabBarIcons={enabledTabBarIcons}
							tabBarIconSilhouette={tabBarIconSilhouette}
							onToggleHeaderTab={(tabKey) => {
								const nextVal = !(headerEnabledTabs[tabKey] ?? true)
								setSkinSettings({
									headerEnabledTabs: {
										...headerEnabledTabs,
										[tabKey]: nextVal,
									},
								})
							}}
							onSelectDefaultHeader={(index) => {
								setSkinSettings({
									activeSkinIndex: index,
									headerSourceMode: 'skin',
								})
							}}
							onOpenCustomHeaderModal={() => setCustomHeaderModalVisible(true)}
							onToggleTabBarIcon={(tabKey) => {
								const nextVal = !(enabledTabBarIcons[tabKey] ?? true)
								setSkinSettings({
									enabledTabBarIcons: {
										...enabledTabBarIcons,
										[tabKey]: nextVal,
									},
								})
							}}
							onToggleTabBarIconSilhouette={(value) => {
								setSkinSettings({ tabBarIconSilhouette: value })
							}}
							onSelectAvatarFrame={(index) =>
								setSkinSettings({
									activeAvatarFrameIndex:
										activeAvatarFrameIndex === index ? -1 : index,
								})
							}
							onSelectLoading={(index) =>
								setSkinSettings({
									activeLoadingIndex: activeLoadingIndex === index ? -1 : index,
								})
							}
							onSelectPlayIcon={(index) =>
								setSkinSettings({
									activePlayIconIndex:
										activePlayIconIndex === index ? -1 : index,
								})
							}
							onSelectThumbUp={(index) =>
								setSkinSettings({
									activeThumbUpIndex: activeThumbUpIndex === index ? -1 : index,
								})
							}
							skin={activeInstalledSkin}
							activeSkin={activeSkin}
						/>
					) : null}
					<View style={styles.sectionHeader}>
						<View style={styles.settingTextContainer}>
							<Text>启动动画素材</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								{selectedBootSplashAsset
									? `${selectedBootSplashAsset.name} · ${selectedMode}`
									: '默认素材'}
							</Text>
						</View>
					</View>
					<View style={styles.assetGrid}>
						{activeSkin.bootSplash.items
							? activeSkin.bootSplash.items?.map((item) => {
									const selected = item.id === selectedBootSplashAsset?.id
									return (
										<Pressable
											key={item.id}
											style={[
												styles.assetCard,
												{
													borderColor: selected
														? colors.primary
														: colors.outlineVariant,
												},
											]}
											onPress={() => setPreviewAsset(item)}
										>
											{item.card ? (
												<Image
													source={item.card}
													style={styles.assetPoster}
													contentFit='cover'
													cachePolicy='memory-disk'
												/>
											) : null}
											{item.video ? (
												<View
													style={[
														styles.videoBadge,
														{ backgroundColor: colors.inverseSurface },
													]}
												>
													<Icon
														source='play'
														size={14}
														color={colors.inverseOnSurface}
													/>
												</View>
											) : null}
											{selected ? (
												<View
													style={[
														styles.selectedBadge,
														{ backgroundColor: colors.primary },
													]}
												>
													<Icon
														source='check'
														size={16}
														color={colors.onPrimary}
													/>
												</View>
											) : null}
										</Pressable>
									)
								})
							: null}
					</View>
				</View>
			) : null}

			{activeSkinId ? (
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>完整播放主题启动动画</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							软件启动时会等待开屏动画播放完成后再进入主页（多数开屏动画时间较长，不建议开）
						</Text>
					</View>
					<UniversalSwitch
						value={playFullSkinBootSplashAnimation}
						onValueChange={(value) => {
							setSkinSettings({
								playFullSkinBootSplashAnimation: value,
							})
							if (selectedBootSplashAsset) {
								const cardPath = selectedBootSplashAsset.card ?? null
								const videoPath =
									selectedBootSplashAsset.video &&
									selectedSkinBootSplashMode === 'video'
										? selectedBootSplashAsset.video
										: null
								storage.set(
									'boot_splash_preload',
									JSON.stringify({
										skinId: activeSkinId,
										video: videoPath,
										card: cardPath,
									}),
								)
							}
						}}
					/>
				</View>
			) : null}

			{activeSkin ? (
				<View style={styles.section}>
					<View
						style={[
							styles.sliderPanel,
							{ backgroundColor: colors.elevation.level1 },
						]}
					>
						<View style={styles.sectionHeader}>
							<View style={styles.settingTextContainer}>
								<Text variant='titleMedium'>播放器滑块</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									尺寸 {skinSliderThumbSize} · X {skinSliderThumbOffsetX} · Y{' '}
									{skinSliderThumbOffsetY}
								</Text>
							</View>
						</View>
						<SliderPreview
							thumbUri={activeSkin.sliderThumbs[activePlayIconIndex]?.normal}
							thumbDragLeftUri={
								activeSkin.sliderThumbs[activePlayIconIndex]?.dragLeft
							}
							thumbDragRightUri={
								activeSkin.sliderThumbs[activePlayIconIndex]?.dragRight
							}
							thumbSize={skinSliderThumbSize}
							offsetX={skinSliderThumbOffsetX}
							offsetY={skinSliderThumbOffsetY}
						/>
						<SliderControl
							label='尺寸'
							value={skinSliderThumbSize}
							minimumValue={12}
							maximumValue={36}
							onValueChange={(value) =>
								setSkinSettings({
									skinSliderThumbSize: Math.round(value),
								})
							}
						/>
						<SliderControl
							label='水平'
							value={skinSliderThumbOffsetX}
							minimumValue={-24}
							maximumValue={24}
							onValueChange={(value) =>
								setSkinSettings({
									skinSliderThumbOffsetX: Math.round(value),
								})
							}
						/>
						<SliderControl
							label='垂直'
							value={skinSliderThumbOffsetY}
							minimumValue={-24}
							maximumValue={24}
							onValueChange={(value) =>
								setSkinSettings({
									skinSliderThumbOffsetY: Math.round(value),
								})
							}
						/>
					</View>
				</View>
			) : null}

			<Portal>
				<BootSplashAssetPreview
					asset={previewAsset}
					onDismiss={() => setPreviewAsset(null)}
					onSelect={selectBootSplashAsset}
				/>
			</Portal>

			<CustomHeaderModal
				visible={customHeaderModalVisible}
				onDismiss={() => setCustomHeaderModalVisible(false)}
			/>
		</>
	)
}

function SliderPreview({
	offsetX,
	offsetY,
	thumbDragLeftUri,
	thumbDragRightUri,
	thumbSize,
	thumbUri,
}: {
	offsetX: number
	offsetY: number
	thumbDragLeftUri?: string | null
	thumbDragRightUri?: string | null
	thumbSize: number
	thumbUri?: string | null
}) {
	const colors = useTheme().colors
	const progress = useSharedValue(0.45)
	const waveHeight = useSharedValue(0)
	const waveVelocity = useSharedValue(0)
	const thickness = useSharedValue(3)

	return (
		<View style={styles.sliderPreview}>
			<WavySlider
				style={styles.previewSlider}
				progress={progress}
				colors={{
					activeTrackColor: colors.primary,
					bufferedTrackColor: colors.primary,
					inactiveTrackColor: colors.surfaceVariant,
					thumbColor: colors.primary,
				}}
				waveLength={30}
				waveVelocity={waveVelocity}
				waveDirection='head'
				waveHeight={waveHeight}
				waveThickness={thickness}
				trackThickness={thickness}
				thumbImageUri={thumbUri ?? undefined}
				thumbImageDragLeftUri={thumbDragLeftUri ?? undefined}
				thumbImageDragRightUri={thumbDragRightUri ?? undefined}
				thumbImageSize={thumbUri ? thumbSize : undefined}
				thumbImageOffsetX={thumbUri ? offsetX : undefined}
				thumbImageOffsetY={thumbUri ? offsetY : undefined}
				incremental={false}
				onValueChange={(value) => {
					'worklet'
					progress.set(value)
				}}
			/>
		</View>
	)
}

function AssetFeaturePanel({ features }: { features: SkinAssetFeatures }) {
	const colors = useTheme().colors

	return (
		<View style={styles.featurePanel}>
			<Text variant='titleMedium'>资产覆盖</Text>
			<View style={styles.featureGrid}>
				{SKIN_FEATURE_LABELS.map(([key, label]) => {
					const available = features[key]
					return (
						<View
							key={key}
							style={[
								styles.featurePill,
								{
									backgroundColor: available
										? colors.primaryContainer
										: colors.surfaceVariant,
								},
							]}
						>
							<Icon
								source={available ? 'check' : 'close'}
								size={14}
								color={
									available
										? colors.onPrimaryContainer
										: colors.onSurfaceVariant
								}
							/>
							<Text
								variant='bodySmall'
								style={{
									color: available
										? colors.onPrimaryContainer
										: colors.onSurfaceVariant,
								}}
							>
								{label}
							</Text>
						</View>
					)
				})}
			</View>
		</View>
	)
}

function InstalledAssetSections({
	activeAvatarFrameIndex,
	activeLoadingIndex,
	activePlayIconIndex,
	activeSkinIndex,
	activeThumbUpIndex,
	headerEnabledTabs,
	headerSourceMode,
	customHeaderSeparateTabs,
	customHeaderPreviewUri,
	hasAnyCustomHeader,
	enabledTabBarIcons,
	tabBarIconSilhouette,
	onToggleHeaderTab,
	onSelectDefaultHeader,
	onOpenCustomHeaderModal,
	onToggleTabBarIcon,
	onToggleTabBarIconSilhouette,
	onSelectAvatarFrame,
	onSelectLoading,
	onSelectPlayIcon,
	onSelectThumbUp,
	skin,
	activeSkin,
}: {
	activeAvatarFrameIndex: number
	activeSkin: AppSkin | null
	activeLoadingIndex: number
	activePlayIconIndex: number
	activeSkinIndex: number
	activeThumbUpIndex: number
	headerEnabledTabs: HomeTabToggleMap
	headerSourceMode: SkinHeaderSourceMode
	customHeaderSeparateTabs: boolean
	customHeaderPreviewUri: string | null
	hasAnyCustomHeader: boolean
	enabledTabBarIcons: HomeTabToggleMap
	tabBarIconSilhouette: boolean
	onToggleHeaderTab: (tabKey: HomeTabKey) => void
	onSelectDefaultHeader: (index: number) => void
	onOpenCustomHeaderModal: () => void
	onToggleTabBarIcon: (tabKey: HomeTabKey) => void
	onToggleTabBarIconSilhouette: (value: boolean) => void
	onSelectAvatarFrame: (index: number) => void
	onSelectLoading: (index: number) => void
	onSelectPlayIcon: (index: number) => void
	onSelectThumbUp: (index: number) => void
	skin: InstalledSkinMeta
}) {
	const colors = useTheme().colors
	const [assets, setAssets] = useState<SkinAssetDeclaration | null>(null)
	const { id, rootUri } = skin
	const skinRef = useRef(skin)

	useEffect(() => {
		skinRef.current = skin
	}, [skin])

	useEffect(() => {
		let cancelled = false
		void loadSkinAssets(skinRef.current).match(
			(a) => {
				if (!cancelled) setAssets(a)
			},
			() => {
				if (!cancelled) setAssets(null)
			},
		)
		return () => {
			cancelled = true
		}
	}, [id, rootUri])

	if (!assets || !activeSkin) return null

	const features = assetFeaturesFromManifest(assets)
	const safeSkinIndex = activeSkinIndex >= 0 ? activeSkinIndex : 0
	const currentSkinVariant = activeSkin.skins[safeSkinIndex]
	const skinIcons = currentSkinVariant?.tabBar.icons
	const hasAnyTabIcon = Boolean(
		skinIcons?.home.default ||
		skinIcons?.home.selected ||
		skinIcons?.library.default ||
		skinIcons?.library.selected ||
		skinIcons?.settings.default ||
		skinIcons?.settings.selected,
	)

	return (
		<View style={styles.installedAssets}>
			<AssetFeaturePanel features={features} />

			{/* 头图：标题右侧「搜索」「音乐库」「我的」独立显示开关 + 装扮默认头图 + 自定义头图按钮 */}
			<View style={styles.assetStrip}>
				<View style={styles.assetStripHeader}>
					<Text variant='titleSmall'>头图</Text>
					<View style={styles.headerTabChipRow}>
						{HOME_TAB_META.map(({ key, label }) => {
							const enabled = headerEnabledTabs[key] ?? true
							return (
								<Pressable
									key={key}
									accessibilityRole='switch'
									accessibilityState={{ checked: enabled }}
									accessibilityLabel={`${label}显示头图`}
									onPress={() => onToggleHeaderTab(key)}
									style={[
										styles.headerTabChip,
										{
											backgroundColor: enabled
												? colors.primaryContainer
												: colors.surfaceVariant,
											borderColor: enabled
												? colors.primary
												: colors.outlineVariant,
										},
									]}
								>
									<Icon
										source={enabled ? 'check' : 'close'}
										size={12}
										color={
											enabled
												? colors.onPrimaryContainer
												: colors.onSurfaceVariant
										}
									/>
									<Text
										variant='labelSmall'
										style={{
											color: enabled
												? colors.onPrimaryContainer
												: colors.onSurfaceVariant,
										}}
									>
										{label}
									</Text>
								</Pressable>
							)
						})}
					</View>
				</View>

				<View
					style={[
						styles.headerSectionCard,
						{
							backgroundColor: colors.elevation.level1,
							borderColor: colors.outlineVariant,
						},
					]}
				>
					{/* 栏目 1：装扮默认头图 */}
					{(assets.skins ?? []).length > 0 ? (
						<View style={styles.headerSubSection}>
							<Text
								variant='labelMedium'
								style={{ color: colors.onSurfaceVariant }}
							>
								装扮默认头图
							</Text>
							<ScrollView
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerStyle={styles.assetStripContent}
							>
								{(assets.skins ?? []).map((_item, index) => {
									const selected =
										headerSourceMode === 'skin' && index === activeSkinIndex
									const uri = activeSkin.skins[index]?.background.head ?? null
									return (
										<Pressable
											key={`header-skin-${_item.id}`}
											style={styles.assetTile}
											onPress={() => onSelectDefaultHeader(index)}
										>
											<View
												style={[
													styles.assetTileImage,
													{
														backgroundColor: colors.surfaceVariant,
														borderColor: selected
															? colors.primary
															: colors.outlineVariant,
													},
												]}
											>
												{uri ? (
													<Image
														source={{ uri }}
														style={StyleSheet.absoluteFill}
														contentFit='cover'
														cachePolicy='memory-disk'
													/>
												) : null}
												{selected ? (
													<View
														style={[
															styles.assetTileSelectedBadge,
															{ backgroundColor: colors.primary },
														]}
													>
														<Icon
															source='check'
															size={14}
															color={colors.onPrimary}
														/>
													</View>
												) : null}
											</View>
											<Text
												variant='bodySmall'
												numberOfLines={1}
												style={selected ? { color: colors.primary } : undefined}
											>
												{_item.name ?? `头图 ${index + 1}`}
											</Text>
										</Pressable>
									)
								})}
							</ScrollView>
						</View>
					) : null}

					{/* 栏目 2：自定义头图按钮 */}
					<View style={styles.headerSubSection}>
						<Text
							variant='labelMedium'
							style={{ color: colors.onSurfaceVariant }}
						>
							自定义头图
						</Text>
						<Pressable
							onPress={onOpenCustomHeaderModal}
							style={[
								styles.customHeaderRow,
								{
									backgroundColor: colors.elevation.level2,
									borderColor:
										headerSourceMode === 'custom' && hasAnyCustomHeader
											? colors.primary
											: colors.outlineVariant,
								},
							]}
						>
							<View
								style={[
									styles.customHeaderThumb,
									{ backgroundColor: colors.surfaceVariant },
								]}
							>
								{customHeaderPreviewUri ? (
									<Image
										source={{ uri: customHeaderPreviewUri }}
										style={StyleSheet.absoluteFill}
										contentFit='cover'
									/>
								) : (
									<Icon
										source='image-plus'
										size={22}
										color={colors.onSurfaceVariant}
									/>
								)}
							</View>
							<View style={styles.customHeaderMeta}>
								<Text
									variant='bodyMedium'
									style={{ fontWeight: '600' }}
								>
									自定义头图
								</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
									numberOfLines={1}
								>
									{headerSourceMode === 'custom' && hasAnyCustomHeader
										? customHeaderSeparateTabs
											? '已启用 · 独立主页头图'
											: '已启用 · 全局统一头图'
										: '上传并自定义主页顶部头图'}
								</Text>
							</View>
							<Button
								mode={
									headerSourceMode === 'custom' && hasAnyCustomHeader
										? 'contained-tonal'
										: 'outlined'
								}
								compact
								onPress={onOpenCustomHeaderModal}
							>
								{hasAnyCustomHeader ? '修改' : '自定义头图'}
							</Button>
						</Pressable>
					</View>
				</View>
			</View>

			{/* 底栏装扮：展示底栏三个装扮图标预览，单击独立开启/关闭 */}
			{hasAnyTabIcon ? (
				<View style={styles.assetStrip}>
					<View style={styles.assetStripHeader}>
						<Text variant='titleSmall'>底栏装扮</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							单击图标独立开启/关闭
						</Text>
					</View>
					<View style={styles.tabDecorationRow}>
						{HOME_TAB_META.map(({ key, label, skinSlot, fallbackIcon }) => {
							const enabled = enabledTabBarIcons[key] ?? true
							const previewUri =
								skinIcons?.[skinSlot].selected ??
								skinIcons?.[skinSlot].default ??
								null
							return (
								<Pressable
									key={key}
									accessibilityRole='switch'
									accessibilityState={{ checked: enabled }}
									accessibilityLabel={`${label}底栏装扮图标`}
									onPress={() => onToggleTabBarIcon(key)}
									style={({ pressed }) => [
										styles.tabDecorationCard,
										{
											backgroundColor: colors.elevation.level1,
											borderColor: enabled
												? colors.primary
												: colors.outlineVariant,
											opacity: pressed ? 0.78 : 1,
										},
									]}
								>
									<View
										style={[
											styles.tabDecorationIconBox,
											{
												backgroundColor: colors.elevation.level2,
												opacity: enabled ? 1 : 0.36,
											},
										]}
									>
										{previewUri ? (
											<Image
												source={{ uri: previewUri }}
												style={styles.tabDecorationIconImage}
												contentFit='contain'
												cachePolicy='memory-disk'
												tintColor={
													tabBarIconSilhouette
														? enabled
															? colors.primary
															: colors.onSurfaceVariant
														: undefined
												}
											/>
										) : (
											<Icon
												source={fallbackIcon}
												size={28}
												color={colors.onSurfaceVariant}
											/>
										)}
									</View>
									<Text
										variant='bodySmall'
										style={{
											fontWeight: '600',
											color: enabled
												? colors.onSurface
												: colors.onSurfaceVariant,
										}}
									>
										{label}
									</Text>
									<Text
										variant='labelSmall'
										style={{
											color: enabled ? colors.primary : colors.onSurfaceVariant,
										}}
									>
										{enabled ? '已开启' : '已关闭'}
									</Text>
									<View
										style={[
											styles.tabDecorationBadge,
											{
												backgroundColor: enabled
													? colors.primary
													: colors.surfaceVariant,
											},
										]}
									>
										<Icon
											source={enabled ? 'check' : 'close'}
											size={12}
											color={
												enabled ? colors.onPrimary : colors.onSurfaceVariant
											}
										/>
									</View>
								</Pressable>
							)
						})}
					</View>
					<View
						style={[
							styles.tabSilhouetteRow,
							{
								backgroundColor: colors.elevation.level1,
								borderColor: colors.outlineVariant,
							},
						]}
					>
						<View style={styles.settingTextContainer}>
							<Text variant='bodyMedium'>底栏图标剪影模式</Text>
							<Text
								variant='bodySmall'
								style={{ color: colors.onSurfaceVariant }}
							>
								开启后底栏装扮图标仅显示单色剪影并跟随主题色着色；关闭则保持新版原彩图标
							</Text>
						</View>
						<UniversalSwitch
							value={tabBarIconSilhouette}
							onValueChange={onToggleTabBarIconSilhouette}
						/>
					</View>
				</View>
			) : null}

			<AssetStrip
				title='滑块'
				items={(assets?.play_icons ?? []).map((_item, index) => ({
					id: `play-icon-${_item.id}-${index}`,
					name: _item.name ?? `滑块 ${index + 1}`,
					onPress: () => onSelectPlayIcon(index),
					selected: index === activePlayIconIndex,
					uri: activeSkin.sliderThumbs[index]?.normal ?? null,
				}))}
				compact
			/>
			<AssetStrip
				title='点赞动画'
				items={(assets?.thumbups ?? []).map((_item, index) => ({
					id: `thumbup-${_item.id}-${index}`,
					name: _item.name ?? `点赞动画 ${index + 1}`,
					onPress: () => onSelectThumbUp(index),
					selected: index === activeThumbUpIndex,
					uri: activeSkin.thumbUps[index]?.preview ?? null,
				}))}
				compact
			/>
			<AssetStrip
				title='刷新动画'
				items={(assets?.loadings ?? []).map((_item, index) => ({
					id: `loading-${_item.id}-${index}`,
					name: _item.name ?? `刷新动画 ${index + 1}`,
					onPress: () => onSelectLoading(index),
					selected: index === activeLoadingIndex,
					uri:
						activeSkin.loadings[index]?.frame ??
						activeSkin.loadings[index]?.preview ??
						activeSkin.loadings[index]?.animation ??
						null,
				}))}
				compact
			/>
			<AssetStrip
				title='头像框'
				items={(assets?.avatar_frames ?? []).map((_item, index) => ({
					id: `avatar-${_item.id}-${index}`,
					name: _item.name ?? `头像框 ${index + 1}`,
					onPress: () => onSelectAvatarFrame(index),
					selected: index === activeAvatarFrameIndex,
					uri: activeSkin.avatarFrames[index] ?? null,
				}))}
				compact
			/>
		</View>
	)
}

function AssetStrip({
	compact,
	items,
	title,
}: {
	compact?: boolean
	items: Array<{
		id: string
		name: string
		onPress?: () => void
		selected?: boolean
		uri: string | null
	}>
	title: string
}) {
	const colors = useTheme().colors
	if (items.length === 0) return null

	return (
		<View style={styles.assetStrip}>
			<View style={styles.assetStripHeader}>
				<Text variant='titleSmall'>{title}</Text>
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant }}
				>
					点击切换开启/关闭
				</Text>
			</View>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.assetStripContent}
			>
				{items.map((item) => (
					<Pressable
						key={item.id}
						accessibilityRole='switch'
						accessibilityState={{ checked: Boolean(item.selected) }}
						accessibilityLabel={item.name}
						style={({ pressed }) => [
							compact ? styles.assetTileCompact : styles.assetTile,
							{ opacity: pressed ? 0.75 : 1 },
						]}
						onPress={item.onPress}
					>
						<View
							style={[
								styles.assetTileImage,
								compact && styles.assetTileImageCompact,
								{
									backgroundColor: colors.surfaceVariant,
									borderColor: item.selected
										? colors.primary
										: colors.outlineVariant,
									opacity: item.selected ? 1 : 0.6,
								},
							]}
						>
							{item.uri ? (
								<Image
									source={{ uri: item.uri }}
									style={StyleSheet.absoluteFill}
									contentFit='cover'
									cachePolicy='memory-disk'
								/>
							) : null}
							{item.selected ? (
								<View
									style={[
										styles.assetTileSelectedBadge,
										{ backgroundColor: colors.primary },
									]}
								>
									<Icon
										source='check'
										size={14}
										color={colors.onPrimary}
									/>
								</View>
							) : null}
						</View>
						<Text
							variant='bodySmall'
							numberOfLines={1}
							style={
								item.selected
									? { color: colors.primary }
									: { color: colors.onSurfaceVariant }
							}
						>
							{item.name}
						</Text>
					</Pressable>
				))}
			</ScrollView>
		</View>
	)
}

function SliderControl({
	label,
	maximumValue,
	minimumValue,
	onValueChange,
	value,
}: {
	label: string
	maximumValue: number
	minimumValue: number
	onValueChange: (value: number) => void
	value: number
}) {
	const colors = useTheme().colors

	return (
		<View style={styles.sliderControlRow}>
			<View style={styles.sliderControlLabel}>
				<Text variant='bodyMedium'>{label}</Text>
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant }}
				>
					{value}
				</Text>
			</View>
			<Slider
				style={styles.controlSlider}
				minimumValue={minimumValue}
				maximumValue={maximumValue}
				step={1}
				value={value}
				onValueChange={onValueChange}
			/>
		</View>
	)
}

function BootSplashAssetPreview({
	asset,
	onDismiss,
	onSelect,
}: {
	asset: SkinBootSplashAsset | null
	onDismiss: () => void
	onSelect: (asset: SkinBootSplashAsset, mode: 'poster' | 'video') => void
}) {
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const { width: windowWidth, height: windowHeight } = useWindowDimensions()
	const isLandscape = windowWidth > windowHeight || windowHeight < 520

	const [selectedMode, setSelectedMode] = useState<{
		assetId: string
		mode: 'poster' | 'video'
	} | null>(null)
	const mode =
		asset && selectedMode?.assetId === asset.id
			? selectedMode.mode
			: asset?.video
				? 'video'
				: 'poster'

	const availModalHeight = Math.max(
		220,
		windowHeight - insets.top - insets.bottom - (isLandscape ? 24 : 56),
	)
	const aspectRatio = 522 / 696

	// 给顶部标题区与底部固定操作栏预留确定高度，中间预览区域放入可滚动 ScrollView，
	// 无论 iPhone 横屏还是小屏设备，确认按钮均始终清晰可见且可点击
	const chromeAllowance = isLandscape ? 132 : asset?.video ? 196 : 152
	const scrollMaxHeight = Math.max(110, availModalHeight - chromeAllowance)

	const maxPreviewWidth = isLandscape
		? Math.max(140, Math.min(windowWidth - 140, 260))
		: Math.max(160, windowWidth - 104)
	const previewHeight = isLandscape
		? Math.max(180, Math.min(280, maxPreviewWidth / aspectRatio))
		: Math.max(
				180,
				Math.min(scrollMaxHeight - 12, maxPreviewWidth / aspectRatio),
			)
	const previewWidth = Math.round(previewHeight * aspectRatio)

	const renderPreviewMedia = (width: number, height: number) => (
		<View
			style={[
				styles.previewFrame,
				{
					width,
					height,
					backgroundColor: colors.elevation.level2,
				},
			]}
		>
			{mode === 'poster' || !asset?.video ? (
				asset?.card ? (
					<Image
						source={asset.card}
						style={styles.previewMedia}
						contentFit='contain'
						cachePolicy='memory-disk'
					/>
				) : null
			) : (
				<BootSplashVideoView
					sourceUri={asset.video}
					style={styles.previewVideo}
					contentFit='contain'
					autoPlay
					loop
					muted
				/>
			)}
		</View>
	)

	return (
		<AnimatedModalOverlay
			visible={asset !== null}
			onDismiss={onDismiss}
		>
			{asset ? (
				<View style={styles.previewModalRoot}>
					{isLandscape ? (
						<View style={styles.landscapeHeaderRow}>
							<Text
								variant='titleMedium'
								numberOfLines={1}
								style={styles.landscapeTitleText}
							>
								{asset.name}
							</Text>
							{asset.video ? (
								<View style={styles.landscapeHeaderSegmented}>
									<SegmentedControl
										selectedIndex={mode === 'poster' ? 0 : 1}
										onChange={(event) => {
											const selectedIndex =
												event.nativeEvent.selectedSegmentIndex
											setSelectedMode({
												assetId: asset.id,
												mode: selectedIndex === 0 ? 'poster' : 'video',
											})
										}}
										values={['静态海报', '动图']}
									/>
								</View>
							) : null}
						</View>
					) : (
						<>
							<Dialog.Title>{asset.name}</Dialog.Title>
							{asset.video ? (
								<View style={styles.portraitSegmentedWrap}>
									<SegmentedControl
										selectedIndex={mode === 'poster' ? 0 : 1}
										onChange={(event) => {
											const selectedIndex =
												event.nativeEvent.selectedSegmentIndex
											setSelectedMode({
												assetId: asset.id,
												mode: selectedIndex === 0 ? 'poster' : 'video',
											})
										}}
										values={['静态海报', '动图']}
									/>
								</View>
							) : null}
						</>
					)}

					<ScrollView
						style={[styles.previewScrollView, { maxHeight: scrollMaxHeight }]}
						contentContainerStyle={styles.previewScrollContent}
						showsVerticalScrollIndicator
						bounces={false}
					>
						{renderPreviewMedia(previewWidth, previewHeight)}
					</ScrollView>

					<View
						style={[
							styles.previewFooterActions,
							isLandscape && styles.previewFooterActionsCompact,
						]}
					>
						<Button
							mode='outlined'
							onPress={onDismiss}
						>
							取消
						</Button>
						<Button
							mode='contained'
							onPress={() => onSelect(asset, mode)}
						>
							使用该{mode === 'poster' ? '海报' : '视频'}
						</Button>
					</View>
				</View>
			) : null}
		</AnimatedModalOverlay>
	)
}

const styles = StyleSheet.create({
	emptyContainer: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingVertical: 64,
		gap: 14,
	},
	firstSection: {
		marginTop: 12,
	},
	settingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 16,
	},
	settingTextContainer: {
		flex: 1,
		marginRight: 16,
	},
	section: {
		marginTop: 22,
	},
	skinList: {
		gap: 10,
		marginTop: 12,
	},
	skinRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		borderWidth: 1,
		borderRadius: 8,
		padding: 10,
	},
	skinCover: {
		width: 48,
		height: 48,
		borderRadius: 6,
	},
	skinText: {
		flex: 1,
	},
	iconAction: {
		width: 34,
		height: 34,
		alignItems: 'center',
		justifyContent: 'center',
	},
	featurePanel: {
		gap: 10,
		marginBottom: 18,
	},
	featureGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	featurePill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		borderRadius: 8,
		paddingHorizontal: 8,
		paddingVertical: 5,
	},
	installedAssets: {
		gap: 16,
		marginBottom: 18,
	},
	assetStrip: {
		gap: 8,
	},
	assetStripHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 8,
	},
	headerTabChipRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		flexWrap: 'wrap',
		justifyContent: 'flex-end',
	},
	headerTabChip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 3,
		paddingHorizontal: 8,
		paddingVertical: 4,
		borderRadius: 999,
		borderWidth: 1,
	},
	headerSectionCard: {
		borderRadius: 12,
		borderWidth: StyleSheet.hairlineWidth,
		padding: 12,
		gap: 14,
	},
	headerSubSection: {
		gap: 8,
	},
	customHeaderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		padding: 10,
		borderRadius: 10,
		borderWidth: 1.5,
	},
	customHeaderThumb: {
		width: 54,
		height: 40,
		borderRadius: 8,
		overflow: 'hidden',
		alignItems: 'center',
		justifyContent: 'center',
	},
	customHeaderMeta: {
		flex: 1,
		gap: 2,
	},
	tabDecorationRow: {
		flexDirection: 'row',
		gap: 10,
	},
	tabDecorationCard: {
		flex: 1,
		alignItems: 'center',
		gap: 6,
		paddingVertical: 12,
		paddingHorizontal: 8,
		borderRadius: 12,
		borderWidth: 1.5,
		position: 'relative',
	},
	tabDecorationIconBox: {
		width: 48,
		height: 48,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	tabDecorationIconImage: {
		width: 36,
		height: 36,
	},
	tabDecorationBadge: {
		position: 'absolute',
		top: 6,
		right: 6,
		width: 18,
		height: 18,
		borderRadius: 9,
		alignItems: 'center',
		justifyContent: 'center',
	},
	tabSilhouetteRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 12,
		paddingVertical: 10,
		borderRadius: 12,
		borderWidth: StyleSheet.hairlineWidth,
		marginTop: 2,
	},
	assetStripContent: {
		gap: 10,
		paddingRight: 8,
	},
	assetTile: {
		width: 92,
		gap: 6,
	},
	assetTileCompact: {
		width: 76,
		gap: 6,
	},
	assetTileImage: {
		width: '100%',
		aspectRatio: 522 / 696,
		borderWidth: 2,
		borderRadius: 8,
		overflow: 'hidden',
	},
	assetTileImageCompact: {
		aspectRatio: 1,
	},
	assetTileSelectedBadge: {
		position: 'absolute',
		right: 5,
		top: 5,
		width: 20,
		height: 20,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sectionHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginBottom: 12,
	},
	assetGrid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 12,
	},
	assetCard: {
		width: '31%',
		aspectRatio: 522 / 696,
		borderWidth: 2,
		borderRadius: 8,
		overflow: 'hidden',
	},
	assetPoster: {
		width: '100%',
		height: '100%',
	},
	videoBadge: {
		position: 'absolute',
		left: 6,
		top: 6,
		width: 24,
		height: 24,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	selectedBadge: {
		position: 'absolute',
		right: 6,
		top: 6,
		width: 24,
		height: 24,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	previewModalRoot: {
		flexDirection: 'column',
		flexShrink: 1,
	},
	landscapeHeaderRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
		paddingHorizontal: 20,
		paddingTop: 10,
		paddingBottom: 10,
	},
	landscapeTitleText: {
		flex: 1,
		fontWeight: '700',
	},
	landscapeHeaderSegmented: {
		width: 210,
	},
	portraitSegmentedWrap: {
		paddingHorizontal: 24,
		marginBottom: 12,
	},
	previewScrollView: {
		flexGrow: 0,
		flexShrink: 1,
	},
	previewScrollContent: {
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 20,
		paddingVertical: 6,
	},
	previewFooterActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 20,
		paddingTop: 12,
		paddingBottom: 18,
	},
	previewFooterActionsCompact: {
		paddingTop: 8,
		paddingBottom: 12,
	},
	previewFrame: {
		borderRadius: 10,
		overflow: 'hidden',
	},
	previewMedia: {
		...StyleSheet.absoluteFill,
	},
	previewVideo: {
		...StyleSheet.absoluteFill,
		top: 6,
		right: 6,
		bottom: 6,
		left: 6,
	},
	sliderPanel: {
		borderRadius: 8,
		padding: 14,
	},
	sliderControlRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		marginTop: 10,
	},
	sliderControlLabel: {
		width: 46,
	},
	controlSlider: {
		flex: 1,
	},
	sliderPreview: {
		height: 54,
		justifyContent: 'center',
	},
	previewSlider: {
		width: '100%',
		height: 32,
	},
})
