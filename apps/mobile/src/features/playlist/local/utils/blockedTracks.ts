import { useMemo } from 'react'

import useAppStore from '@/hooks/stores/useAppStore'
import type { Playlist } from '@/types/core/media'

const EMPTY_BLOCKED_SET: Set<string> = new Set()

export function isBilibiliSyncedPlaylist(
	playlist?: Pick<Playlist, 'type'> | null,
): boolean {
	return Boolean(
		playlist && playlist.type !== 'local' && playlist.type !== 'dynamic',
	)
}

export function getBlockedTrackKeySet(
	playlistId: number | undefined,
): Set<string> {
	if (playlistId === undefined) return EMPTY_BLOCKED_SET
	const list =
		useAppStore.getState().settings.blockedPlaylistTracks?.[String(playlistId)]
	if (!list || list.length === 0) return EMPTY_BLOCKED_SET
	return new Set(list)
}

export function useBlockedTrackKeySet(
	playlistId: number | undefined,
): Set<string> {
	const rawList = useAppStore((state) =>
		playlistId === undefined
			? undefined
			: state.settings.blockedPlaylistTracks?.[String(playlistId)],
	)
	return useMemo(() => {
		if (!rawList || rawList.length === 0) return EMPTY_BLOCKED_SET
		return new Set(rawList)
	}, [rawList])
}

export function setTracksBlockedInPlaylist(
	playlistId: number,
	uniqueKeys: string[],
	blocked: boolean,
): number {
	const uniqueList = Array.from(new Set(uniqueKeys.filter(Boolean)))
	if (uniqueList.length === 0) return 0

	const state = useAppStore.getState()
	const map = { ...state.settings.blockedPlaylistTracks }
	const key = String(playlistId)
	const currentSet = new Set(map[key] ?? [])
	let changed = 0

	for (const trackKey of uniqueList) {
		if (blocked) {
			if (!currentSet.has(trackKey)) {
				currentSet.add(trackKey)
				changed += 1
			}
		} else if (currentSet.delete(trackKey)) {
			changed += 1
		}
	}

	if (changed === 0) return 0

	if (currentSet.size === 0) {
		delete map[key]
	} else {
		map[key] = Array.from(currentSet)
	}
	state.setSettings({ blockedPlaylistTracks: map })
	return changed
}

export function toggleTracksBlockedInPlaylist(
	playlistId: number,
	uniqueKeys: string[],
): { blocked: boolean; count: number } {
	const uniqueList = Array.from(new Set(uniqueKeys.filter(Boolean)))
	if (uniqueList.length === 0) return { blocked: false, count: 0 }

	const blockedSet = getBlockedTrackKeySet(playlistId)
	const allBlocked = uniqueList.every((k) => blockedSet.has(k))
	const nextBlocked = !allBlocked
	const count = setTracksBlockedInPlaylist(playlistId, uniqueList, nextBlocked)
	return { blocked: nextBlocked, count }
}

export function clearBlockedTracksForPlaylist(playlistId: number): void {
	const state = useAppStore.getState()
	const currentMap = state.settings.blockedPlaylistTracks
	const key = String(playlistId)
	if (!currentMap || !(key in currentMap)) return
	const nextMap = { ...currentMap }
	delete nextMap[key]
	state.setSettings({ blockedPlaylistTracks: nextMap })
}
