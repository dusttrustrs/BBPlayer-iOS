import { TrueSheet } from '@lodev09/react-native-true-sheet'
import { create } from 'zustand'

export interface OpenPlayerQueueOptions {
	/** 仅当从主页底部悬浮播放器打开且开启「主页背景取色」时传入当前页背景主色调 */
	overridePrimaryColor?: string | null
}

interface PlayerQueueSheetState {
	isOpen: boolean
	overridePrimaryColor: string | null
	open: (options?: OpenPlayerQueueOptions) => Promise<void>
	close: () => Promise<void>
	setOpen: (value: boolean) => void
}

export const usePlayerQueueSheetStore = create<PlayerQueueSheetState>(
	(set, get) => ({
		isOpen: false,
		overridePrimaryColor: null,

		open: async (options) => {
			const nextOverride = options?.overridePrimaryColor ?? null
			const changed = get().overridePrimaryColor !== nextOverride
			set({ overridePrimaryColor: nextOverride })
			if (changed) {
				// 等待一帧让 ThemeProvider 与 TrueSheet backgroundColor 提交到原生层，避免弹出瞬间色差闪烁
				await new Promise<void>((resolve) => {
					requestAnimationFrame(() => resolve())
				})
			}
			return TrueSheet.present('playerQueueModal').catch(() => {
				// Ignore error if view not found or already presented
			})
		},

		close: async () =>
			TrueSheet.dismiss('playerQueueModal').catch(() => {
				// Ignore error if view not found or already dismissed
			}),

		setOpen: (value: boolean) =>
			set(
				value
					? { isOpen: true }
					: { isOpen: false, overridePrimaryColor: null },
			),
	}),
)
