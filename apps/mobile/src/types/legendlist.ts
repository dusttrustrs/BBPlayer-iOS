import type { LegendListRenderItemProps } from '@legendapp/list/react-native'
import type { Dispatch, SetStateAction } from 'react'

export type ListRenderItemInfoWithExtraData<TItem, TExtraData> = Omit<
	LegendListRenderItemProps<TItem>,
	'extraData'
> & {
	extraData: TExtraData
}

/**
 * 播放列表页面的多选状态管理
 */
export interface SelectionState {
	/**
	 * 是否处于多选模式
	 */
	active: boolean
	/**
	 * 已选中的项目ID
	 */
	selected: Set<number>
	/**
	 * 切换项目的选中状态
	 */
	toggle: (id: number) => void
	/**
	 * 进入多选模式
	 */
	enter: (id: number) => void
	/**
	 * 批量替换选中集合（用于滑动批量多选）
	 */
	setSelected?: Dispatch<SetStateAction<Set<number>>>
}
