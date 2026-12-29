import type { MultiSelectActionId } from '@/types/core/appStore'

export type { MultiSelectActionId }

export interface MultiSelectActionMeta {
	id: MultiSelectActionId
	label: string
	trayLabel: string
	icon: string
	destructive?: boolean
}

export const DEFAULT_MULTI_SELECT_TOOLBAR_ACTIONS: MultiSelectActionId[] = [
	'selectAll',
	'addToLocal',
	'addToBilibiliFav',
	'download',
	'hide',
	'delete',
	'export',
	'group',
]

export const MULTI_SELECT_ACTION_CATALOG: MultiSelectActionMeta[] = [
	{
		id: 'selectAll',
		label: '全选',
		trayLabel: '全选',
		icon: 'checkbox-multiple-marked-outline',
	},
	{
		id: 'addToLocal',
		label: '添加到本地歌单',
		trayLabel: '本地歌单',
		icon: 'playlist-plus',
	},
	{
		id: 'addToBilibiliFav',
		label: '添加到 B 站收藏夹',
		trayLabel: 'B站收藏夹',
		icon: 'star-plus-outline',
	},
	{
		id: 'download',
		label: '下载',
		trayLabel: '下载',
		icon: 'download-outline',
	},
	{
		id: 'hide',
		label: '隐藏',
		trayLabel: '隐藏',
		icon: 'eye-off-outline',
	},
	{
		id: 'delete',
		label: '删除',
		trayLabel: '删除',
		icon: 'trash-can-outline',
		destructive: true,
	},
	{
		id: 'invertSelect',
		label: '反选',
		trayLabel: '反选',
		icon: 'contrast-box',
	},
	{
		id: 'export',
		label: '导出',
		trayLabel: '导出',
		icon: 'export-variant',
	},
	{
		id: 'group',
		label: '绑定分组',
		trayLabel: '绑定分组',
		icon: 'link-variant-plus',
	},
]

const VALID_ACTION_ID_SET = new Set<MultiSelectActionId>(
	MULTI_SELECT_ACTION_CATALOG.map((item) => item.id),
)

export const MULTI_SELECT_ACTION_META_MAP: Record<
	MultiSelectActionId,
	MultiSelectActionMeta
> = MULTI_SELECT_ACTION_CATALOG.reduce(
	(acc, item) => {
		acc[item.id] = item
		return acc
	},
	{} as Record<MultiSelectActionId, MultiSelectActionMeta>,
)

export function normalizeMultiSelectToolbarActions(
	saved?: MultiSelectActionId[],
): MultiSelectActionId[] {
	if (!Array.isArray(saved)) {
		return [...DEFAULT_MULTI_SELECT_TOOLBAR_ACTIONS]
	}
	const seen = new Set<MultiSelectActionId>()
	const normalized: MultiSelectActionId[] = []
	for (const id of saved) {
		if (VALID_ACTION_ID_SET.has(id) && !seen.has(id)) {
			seen.add(id)
			normalized.push(id)
		}
	}
	return normalized
}

/**
 * Reorders `draggedId` to `targetVisibleIdx` within `visibleIds`, while preserving
 * the relative positions of actions unavailable on the current screen.
 */
export function reorderToolbarAction(
	globalIds: MultiSelectActionId[],
	visibleIds: MultiSelectActionId[],
	draggedId: MultiSelectActionId,
	targetVisibleIdx: number,
): MultiSelectActionId[] {
	const currentVisibleIdx = visibleIds.indexOf(draggedId)
	if (currentVisibleIdx === -1) return globalIds
	const clampedTarget = Math.max(
		0,
		Math.min(visibleIds.length - 1, targetVisibleIdx),
	)
	if (currentVisibleIdx === clampedTarget) return globalIds

	const nextVisible = [...visibleIds]
	nextVisible.splice(currentVisibleIdx, 1)
	nextVisible.splice(clampedTarget, 0, draggedId)

	const visibleSet = new Set(visibleIds)
	let cursor = 0
	return globalIds.map((id) =>
		visibleSet.has(id) ? nextVisible[cursor++] : id,
	)
}

/**
 * Inserts `newId` at `insertVisibleIdx` relative to the currently visible toolbar actions.
 */
export function insertToolbarAction(
	globalIds: MultiSelectActionId[],
	visibleIds: MultiSelectActionId[],
	newId: MultiSelectActionId,
	insertVisibleIdx: number,
): MultiSelectActionId[] {
	if (globalIds.includes(newId)) return globalIds
	const clampedIdx = Math.max(0, Math.min(visibleIds.length, insertVisibleIdx))
	if (visibleIds.length === 0 || clampedIdx >= visibleIds.length) {
		return [...globalIds, newId]
	}
	const anchorId = visibleIds[clampedIdx]
	const globalIdx = globalIds.indexOf(anchorId)
	if (globalIdx === -1) {
		return [...globalIds, newId]
	}
	const next = [...globalIds]
	next.splice(globalIdx, 0, newId)
	return next
}

export function removeToolbarAction(
	globalIds: MultiSelectActionId[],
	removeId: MultiSelectActionId,
): MultiSelectActionId[] {
	return globalIds.filter((id) => id !== removeId)
}
