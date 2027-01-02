import { create } from 'zustand'

import {
	lockPlayerToCurrentOrientation,
	rotatePlayerScreenOrientation,
	unlockPlayerOrientation,
} from '@/lib/player/orientation'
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
	isRotationLocked: boolean
	isVideoZoomed: boolean
	openVideo: () => void
	closeVideo: () => void
	toggleVideo: () => void
	setFullscreen: (value: boolean) => void
	setPreferredQuality: (qn: number) => void
	toggleResizeMode: () => void
	toggleDanmaku: () => void
	setRotationLocked: (locked: boolean) => Promise<void>
	toggleRotationLock: () => Promise<boolean>
	rotateScreenOrientation: () => Promise<'landscape' | 'portrait' | null>
	setVideoZoomed: (zoomed: boolean) => void
	reset: () => void
}

export const usePlayerVideoStore = create<PlayerVideoStoreState>(
	(set, get) => ({
		isVideoMode: false,
		isFullscreen: false,
		preferredQuality: readStoredQuality(),
		resizeMode: 'contain',
		enableDanmaku: readStoredDanmakuEnabled(),
		isRotationLocked: false,
		isVideoZoomed: false,
		openVideo: () => set({ isVideoMode: true }),
		closeVideo: () => {
			unlockPlayerOrientation()
			set({
				isVideoMode: false,
				isFullscreen: false,
				isRotationLocked: false,
				isVideoZoomed: false,
			})
		},
		toggleVideo: () => {
			if (get().isVideoMode) {
				unlockPlayerOrientation()
				set({
					isVideoMode: false,
					isFullscreen: false,
					isRotationLocked: false,
					isVideoZoomed: false,
				})
			} else {
				set({ isVideoMode: true })
			}
		},
		setFullscreen: (isFullscreen) =>
			set({ isFullscreen, isVideoZoomed: false }),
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
		setRotationLocked: async (locked) => {
			if (locked) {
				const ok = await lockPlayerToCurrentOrientation()
				if (ok) {
					set({ isRotationLocked: true })
				}
			} else {
				unlockPlayerOrientation()
				set({ isRotationLocked: false })
			}
		},
		toggleRotationLock: async () => {
			const nextLocked = !get().isRotationLocked
			if (nextLocked) {
				const ok = await lockPlayerToCurrentOrientation()
				set({ isRotationLocked: ok })
				return ok
			}
			unlockPlayerOrientation()
			set({ isRotationLocked: false })
			return false
		},
		rotateScreenOrientation: async () => {
			return await rotatePlayerScreenOrientation()
		},
		setVideoZoomed: (isVideoZoomed) => set({ isVideoZoomed }),
		reset: () => {
			unlockPlayerOrientation()
			set({
				isVideoMode: false,
				isFullscreen: false,
				isRotationLocked: false,
				isVideoZoomed: false,
			})
		},
	}),
)
