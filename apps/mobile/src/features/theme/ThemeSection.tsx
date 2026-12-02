import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { Text, useTheme } from 'react-native-paper'

import Button from '@/components/common/Button'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import type { InstalledSkinMeta } from '@/lib/theme/types'

const EMPTY_INSTALLED_SKINS: InstalledSkinMeta[] = []

/**
 * 主题装扮入口板块：
 * - 当前主题开关（由原「动态主题」重命名）
 * - 添加主题按钮
 * - 我的主题按钮（进入二级页面管理已安装主题、资产覆盖与各类素材）
 */
export default function ThemeSection({
	disabled = false,
}: {
	disabled?: boolean
}) {
	const router = useRouter()
	const colors = useTheme().colors
	const activeSkin = useActiveSkin()
	const activeSkinId = useSkinStore((state) => state.activeSkinId)
	const installedSkins = useSkinStore(
		(state) => state.installedSkins ?? EMPTY_INSTALLED_SKINS,
	)
	const setSkinSettings = useSkinStore((state) => state.setSkinSettings)

	return (
		<>
			<View style={styles.settingRow}>
				<View style={styles.settingTextContainer}>
					<Text
						style={disabled ? { color: colors.onSurfaceDisabled } : undefined}
					>
						当前主题
					</Text>
					<Text
						variant='bodySmall'
						style={{ color: colors.onSurfaceVariant }}
					>
						{disabled
							? '纯白背景开启时不可用'
							: activeSkin
								? activeSkin.name
								: installedSkins.length > 0
									? '开启后使用已选择的皮肤资源包'
									: '下载皮肤资源包后可启用'}
					</Text>
				</View>
				<UniversalSwitch
					value={activeSkinId !== null}
					onValueChange={(value) =>
						setSkinSettings({
							activeAvatarFrameIndex: 0,
							activeLoadingIndex: 0,
							activePlayIconIndex: 0,
							activeSkinId: value ? (installedSkins[0]?.id ?? null) : null,
							activeSkinIndex: 0,
							activeThumbUpIndex: 0,
						})
					}
					disabled={disabled || installedSkins.length === 0}
				/>
			</View>

			<View style={styles.buttonGroup}>
				<Button
					mode='outlined'
					disabled={disabled}
					onPress={() => router.navigate('/settings/appearance/theme-search')}
				>
					添加主题
				</Button>
				<Button
					mode='outlined'
					disabled={disabled}
					onPress={() => router.navigate('/settings/appearance/my-themes')}
					testID='my-themes-button'
				>
					我的主题
				</Button>
			</View>
		</>
	)
}

const styles = StyleSheet.create({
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
	buttonGroup: {
		marginTop: 18,
		gap: 12,
	},
})
