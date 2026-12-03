import { useMemo } from 'react'

import type { HomeTabKey } from '@/components/navigation/TabCustomBackground'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { resolveCustomHeaderUri } from '@/lib/theme/customHeader'

export interface ResolvedTabHeader {
	uri: string | null
	isCustom: boolean
	isEnabled: boolean
}

/**
 * 解析指定主页（「搜索」「音乐库」「我的」）当前应当展示的头图 URI。
 * 优先级：纯白模式禁用 > 主页头图独立开关 > 自定义头图（统一/分主页） > 装扮默认头图。
 */
export function useTabHeaderImage(tab: HomeTabKey): ResolvedTabHeader {
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const headerEnabled = useSkinStore(
		(state) => state.headerEnabledTabs?.[tab] ?? true,
	)
	const headerSourceMode = useSkinStore(
		(state) => state.headerSourceMode ?? 'skin',
	)
	const separateTabs = useSkinStore(
		(state) => state.customHeaderSeparateTabs ?? false,
	)
	const savedCustomHeader = useSkinStore((state) => {
		if (!separateTabs) return state.customHeaderUnified
		if (tab === 'search') return state.customHeaderSearch
		if (tab === 'library') return state.customHeaderLibrary
		return state.customHeaderMy
	})

	const safeSkinIndex = activeSkinIndex >= 0 ? activeSkinIndex : 0
	const skinHead =
		activeSkinIndex >= 0
			? (activeSkin?.skins[safeSkinIndex]?.background.head ?? null)
			: null

	return useMemo(() => {
		if (pureWhiteBackground || !headerEnabled) {
			return { uri: null, isCustom: false, isEnabled: false }
		}

		if (headerSourceMode === 'custom') {
			const customUri = resolveCustomHeaderUri(savedCustomHeader)
			if (customUri) {
				return { uri: customUri, isCustom: true, isEnabled: true }
			}
			// 独立主页头图模式下，未单独上传的页面回退展示装扮默认头图
			if (separateTabs && skinHead) {
				return { uri: skinHead, isCustom: false, isEnabled: true }
			}
			return { uri: null, isCustom: false, isEnabled: true }
		}

		return {
			uri: skinHead,
			isCustom: false,
			isEnabled: Boolean(skinHead),
		}
	}, [
		pureWhiteBackground,
		headerEnabled,
		headerSourceMode,
		savedCustomHeader,
		separateTabs,
		skinHead,
	])
}
