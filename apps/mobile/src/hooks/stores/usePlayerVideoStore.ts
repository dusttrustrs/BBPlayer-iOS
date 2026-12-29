import { create } from 'zustand'

import { storage } from '@/utils/mmkv'

const PREFERRED_QUALITY_KEY = 'player_video_preferred_quality'
const DANMAKU_ENABLED_KEY = 'player_video_danmaku_enabled'
const DEFAULT_VIDEO_QUALITY = 64 // 720P

function readStoredQuality(): number {
	const raw = storage.getNumber(PREFERRED_QUALITY_KEY)
	if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
		return raw
	}
	return DEFAULT_VIDEO_QUALITY
}

function readStoredDanmakuEnabled(): boolean {
	const raw = storage.getBoolean(DANMAKU_ENABLED_KEY)
	return typeof raw === 'boolean' ? raw : true
}

export type VideoResizeMode = 'contain' | 'cover'

interface PlayerVideoStoreState {
	isVideoMode: boolean
	isFullscreen: boolean
	preferredQuality: number
	resizeMode: VideoResizeMode
	enableDanmaku: boolean
	openVideo: () => void
	closeVideo: () => void
	toggleVideo: () => void
	setFullscreen: (value: boolean) => void
	setPreferredQuality: (qn: number) => void
	toggleResizeMode: () => void
	toggleDanmaku: () => void
	reset: () => void
}

export const usePlayerVideoStore = create<PlayerVideoStoreState>((set) => ({
	isVideoMode: false,
	isFullscreen: false,
	preferredQuality: readStoredQuality(),
	resizeMode: 'contain',
	enableDanmaku: readStoredDanmakuEnabled(),
	openVideo: () => set({ isVideoMode: true }),
	closeVideo: () => set({ isVideoMode: false, isFullscreen: false }),
	toggleVideo: () =>
		set((state) =>
			state.isVideoMode
				? { isVideoMode: false, isFullscreen: false }
				: { isVideoMode: true },
		),
	setFullscreen: (isFullscreen) => set({ isFullscreen }),
	setPreferredQuality: (qn) => {
		if (Number.isFinite(qn) && qn > 0) {
			storage.set(PREFERRED_QUALITY_KEY, qn)
			set({ preferredQuality: qn })
		}
	},
	toggleResizeMode: () =>
		set((state) => ({
			resizeMode: state.resizeMode === 'contain' ? 'cover' : 'contain',
		})),
	toggleDanmaku: () =>
		set((state) => {
			const next = !state.enableDanmaku
			storage.set(DANMAKU_ENABLED_KEY, next)
			return { enableDanmaku: next }
		}),
	reset: () => set({ isVideoMode: false, isFullscreen: false }),
}))
