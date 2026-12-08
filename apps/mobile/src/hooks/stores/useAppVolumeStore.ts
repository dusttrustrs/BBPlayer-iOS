import { Orpheus } from '@bbplayer/orpheus'
import { create } from 'zustand'

export const APP_VOLUME_MUTE_THRESHOLD = 0.005
export const DEFAULT_UNMUTE_APP_VOLUME = 0.7
export const KEYBOARD_APP_VOLUME_STEP = 0.05

function clampVolume(volume: number): number {
	if (!Number.isFinite(volume)) return 1
	return Math.max(0, Math.min(1, volume))
}

export function readNativeAppVolume(): number {
	try {
		if (typeof Orpheus.getAppVolume === 'function') {
			return clampVolume(Orpheus.getAppVolume())
		}
	} catch {
		// fallback to full volume if native method is unavailable
	}
	return 1
}

export function writeNativeAppVolume(volume: number): void {
	try {
		if (typeof Orpheus.setAppVolume === 'function') {
			Orpheus.setAppVolume(clampVolume(volume))
		}
	} catch {
		// ignore if unavailable
	}
}

interface AppVolumeState {
	volume: number
	lastNonZeroVolume: number
	syncFromNative: () => number
	setVolume: (next: number) => number
	stepVolume: (delta: number) => number
	toggleMute: () => number
}

const initialVolume = readNativeAppVolume()

export const useAppVolumeStore = create<AppVolumeState>((set, get) => ({
	volume: initialVolume,
	lastNonZeroVolume:
		initialVolume > APP_VOLUME_MUTE_THRESHOLD
			? initialVolume
			: DEFAULT_UNMUTE_APP_VOLUME,

	syncFromNative: () => {
		const synced = readNativeAppVolume()
		set((state) => ({
			volume: synced,
			lastNonZeroVolume:
				synced > APP_VOLUME_MUTE_THRESHOLD ? synced : state.lastNonZeroVolume,
		}))
		return synced
	},

	setVolume: (next) => {
		const clamped = clampVolume(next)
		writeNativeAppVolume(clamped)
		set((state) => ({
			volume: clamped,
			lastNonZeroVolume:
				clamped > APP_VOLUME_MUTE_THRESHOLD ? clamped : state.lastNonZeroVolume,
		}))
		return clamped
	},

	stepVolume: (delta) => {
		const current = get().volume
		const next = Math.round(clampVolume(current + delta) * 100) / 100
		return get().setVolume(next)
	},

	toggleMute: () => {
		const { volume, lastNonZeroVolume } = get()
		const target =
			volume <= APP_VOLUME_MUTE_THRESHOLD
				? lastNonZeroVolume > APP_VOLUME_MUTE_THRESHOLD
					? lastNonZeroVolume
					: DEFAULT_UNMUTE_APP_VOLUME
				: 0
		return get().setVolume(target)
	},
}))
