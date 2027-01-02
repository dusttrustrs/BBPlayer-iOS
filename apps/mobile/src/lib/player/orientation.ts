import * as ScreenOrientation from 'expo-screen-orientation'
import { Dimensions, Platform } from 'react-native'

import { storage } from '@/utils/mmkv'

let playerScreenRefCount = 0
let cachedIPadMode: boolean | null = null
let playerOrientationLock: ScreenOrientation.OrientationLock | null = null

function readPersistedIPadMode(): boolean {
	try {
		const raw = storage.getString('app-storage')
		if (!raw) return false
		const parsed = JSON.parse(raw) as {
			state?: { settings?: { enableIPadMode?: boolean } }
		}
		return parsed?.state?.settings?.enableIPadMode === true
	} catch {
		return false
	}
}

export function isIPadModeEnabled(): boolean {
	return cachedIPadMode ?? readPersistedIPadMode()
}

export function applyAppOrientation(enableIPadMode?: boolean): void {
	if (typeof enableIPadMode === 'boolean') {
		cachedIPadMode = enableIPadMode
	}
	if (Platform.OS === 'web') return

	if (
		Platform.OS === 'ios' &&
		playerScreenRefCount > 0 &&
		playerOrientationLock !== null
	) {
		void ScreenOrientation.lockAsync(playerOrientationLock).catch(
			() => undefined,
		)
		return
	}

	const iPadMode = isIPadModeEnabled()
	const allowFreeLandscape =
		iPadMode || (Platform.OS === 'ios' && playerScreenRefCount > 0)

	if (allowFreeLandscape) {
		void ScreenOrientation.unlockAsync().catch(() => undefined)
	} else {
		void ScreenOrientation.lockAsync(
			ScreenOrientation.OrientationLock.PORTRAIT_UP,
		).catch(() => undefined)
	}
}

export async function lockPlayerToCurrentOrientation(): Promise<boolean> {
	if (Platform.OS === 'web') return false

	const current = await ScreenOrientation.getOrientationAsync().catch(
		() => ScreenOrientation.Orientation.UNKNOWN,
	)

	let targetLock: ScreenOrientation.OrientationLock
	switch (current) {
		case ScreenOrientation.Orientation.PORTRAIT_UP:
			targetLock = ScreenOrientation.OrientationLock.PORTRAIT_UP
			break
		case ScreenOrientation.Orientation.PORTRAIT_DOWN: {
			const supportsDown = await ScreenOrientation.supportsOrientationLockAsync(
				ScreenOrientation.OrientationLock.PORTRAIT_DOWN,
			).catch(() => false)
			targetLock = supportsDown
				? ScreenOrientation.OrientationLock.PORTRAIT_DOWN
				: ScreenOrientation.OrientationLock.PORTRAIT_UP
			break
		}
		case ScreenOrientation.Orientation.LANDSCAPE_LEFT:
			targetLock = ScreenOrientation.OrientationLock.LANDSCAPE_LEFT
			break
		case ScreenOrientation.Orientation.LANDSCAPE_RIGHT:
			targetLock = ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT
			break
		default: {
			const { width, height } = Dimensions.get('window')
			targetLock =
				width > height
					? ScreenOrientation.OrientationLock.LANDSCAPE
					: ScreenOrientation.OrientationLock.PORTRAIT_UP
			break
		}
	}

	playerOrientationLock = targetLock
	applyAppOrientation()
	return true
}

export function unlockPlayerOrientation(): void {
	playerOrientationLock = null
	applyAppOrientation()
}

export async function rotatePlayerScreenOrientation(): Promise<
	'landscape' | 'portrait' | null
> {
	if (Platform.OS === 'web') return null

	const current = await ScreenOrientation.getOrientationAsync().catch(
		() => ScreenOrientation.Orientation.UNKNOWN,
	)

	let isCurrentlyLandscape: boolean
	switch (current) {
		case ScreenOrientation.Orientation.LANDSCAPE_LEFT:
		case ScreenOrientation.Orientation.LANDSCAPE_RIGHT:
			isCurrentlyLandscape = true
			break
		case ScreenOrientation.Orientation.PORTRAIT_UP:
		case ScreenOrientation.Orientation.PORTRAIT_DOWN:
			isCurrentlyLandscape = false
			break
		default: {
			const { width, height } = Dimensions.get('window')
			isCurrentlyLandscape = width > height
			break
		}
	}

	const nextOrientation: 'landscape' | 'portrait' = isCurrentlyLandscape
		? 'portrait'
		: 'landscape'
	const targetLock = isCurrentlyLandscape
		? ScreenOrientation.OrientationLock.PORTRAIT_UP
		: ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT

	playerOrientationLock = targetLock
	await ScreenOrientation.lockAsync(targetLock).catch(() => undefined)
	return nextOrientation
}

export function enterPlayerOrientationScope(): () => void {
	playerScreenRefCount += 1
	applyAppOrientation()
	return () => {
		playerScreenRefCount = Math.max(0, playerScreenRefCount - 1)
		playerOrientationLock = null
		applyAppOrientation()
	}
}
