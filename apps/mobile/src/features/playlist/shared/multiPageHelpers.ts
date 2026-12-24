import { getCachedOrFetchMultiPageList } from '@/lib/cache/multiPageCache'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import type { BilibiliMultipageVideo } from '@/types/apis/bilibili'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { addToQueue } from '@/utils/player'

export type LocalDisplayRow =
	| {
			kind: 'track'
			key: string
			track: Track
			displayIndex: number
			originalIndex: number
			isMultiPageParent: boolean
			pageCount?: number
			isExpanded?: boolean
	  }
	| {
			kind: 'multipage-group'
			key: string
			bvid: string
			parentTrack: BilibiliTrack
			parts: BilibiliTrack[]
			displayIndex: number
			originalIndex: number
			pageCount: number
			isExpanded: boolean
			totalDuration: number
	  }
	| {
			kind: 'multipage-part'
			key: string
			parentBvid: string
			parentTrack: BilibiliTrack
			track: BilibiliTrack
			allParts: BilibiliTrack[]
			partNumber: number
			isLastPart: boolean
			isLocalPart: boolean
	  }
	| {
			kind: 'multipage-loading'
			key: string
			parentBvid: string
	  }

export function buildSubPartTracks(
	parent: BilibiliTrack,
	pages: BilibiliMultipageVideo[],
): BilibiliTrack[] {
	const bvid = parent.bilibiliMetadata.bvid
	const mainTitle = parent.bilibiliMetadata.mainTrackTitle ?? parent.title
	return pages.map((page) => ({
		id: page.cid,
		uniqueKey: `bilibili::${bvid}::${page.cid}`,
		source: 'bilibili',
		title: page.part,
		artist: parent.artist,
		coverUrl: parent.coverUrl,
		duration: page.duration,
		createdAt: parent.createdAt,
		updatedAt: parent.updatedAt,
		bilibiliMetadata: {
			bvid,
			cid: page.cid,
			isMultiPage: true,
			videoIsValid: true,
			mainTrackTitle: mainTitle,
			pageCount: pages.length,
		},
	}))
}

export async function playMultiPageFromFirstPart({
	bvid,
	parentTrack,
	existingParts,
	startPartKey,
	playlistId,
	isRemote = false,
	playNext = false,
}: {
	bvid: string
	parentTrack: Track
	existingParts?: Track[]
	startPartKey?: string
	playlistId?: number
	isRemote?: boolean
	playNext?: boolean
}): Promise<boolean> {
	let targetParts: Track[] = []

	if (existingParts && existingParts.length > 0) {
		targetParts = existingParts
	} else if (parentTrack.source === 'bilibili') {
		const pages = await getCachedOrFetchMultiPageList(bvid)
		if (pages && pages.length > 1) {
			targetParts = buildSubPartTracks(parentTrack, pages)
		}
	}

	if (targetParts.length > 0) {
		const startTrack =
			(startPartKey
				? targetParts.find((t) => t.uniqueKey === startPartKey)
				: undefined) ?? targetParts[0]

		if (playNext) {
			if (isRemote && startTrack.source === 'bilibili') {
				await syncFacade.addTrackToLocal(startTrack)
			}
			return addToQueue({
				playlistId,
				tracks: [startTrack],
				playNow: false,
				clearQueue: false,
				playNext: true,
			})
		}

		if ((isRemote || !existingParts) && startTrack.source === 'bilibili') {
			await syncFacade.addTrackToLocal(startTrack)
			const others = targetParts.filter(
				(t): t is BilibiliTrack =>
					t.source === 'bilibili' && t.uniqueKey !== startTrack.uniqueKey,
			)
			if (others.length > 0) {
				void Promise.allSettled(
					others.map((t) => syncFacade.addTrackToLocal(t)),
				)
			}
		}

		return addToQueue({
			playlistId,
			tracks: targetParts,
			playNow: true,
			clearQueue: false,
			startFromKey: startTrack.uniqueKey,
			playNext: false,
		})
	}

	if (isRemote && parentTrack.source === 'bilibili') {
		const saved = await syncFacade.addTrackToLocal(parentTrack)
		if (saved.isErr()) return false
	}

	return addToQueue({
		playlistId,
		tracks: [parentTrack],
		playNow: !playNext,
		clearQueue: false,
		startFromKey: parentTrack.uniqueKey,
		playNext,
	})
}

export function buildLocalDisplayRows(
	tracks: Track[],
	expandedBvids: Set<string>,
	multiPageCountMap: Record<string, number>,
	fetchedPartsByBvid: Record<string, BilibiliTrack[]>,
	loadingBvids: Set<string>,
	options: { collapseEnabled: boolean },
): LocalDisplayRow[] {
	if (!options.collapseEnabled) {
		return tracks.map((track, idx) => ({
			kind: 'track',
			key: `track-${track.id}-${idx}`,
			track,
			displayIndex: idx,
			originalIndex: idx,
			isMultiPageParent:
				track.source === 'bilibili' &&
				(track.bilibiliMetadata.isMultiPage ||
					(track.bilibiliMetadata.pageCount ??
						multiPageCountMap[track.bilibiliMetadata.bvid] ??
						0) > 1),
			pageCount:
				track.source === 'bilibili'
					? (track.bilibiliMetadata.pageCount ??
						multiPageCountMap[track.bilibiliMetadata.bvid])
					: undefined,
			isExpanded: false,
		}))
	}

	const localMultiPageGroups = new Map<string, BilibiliTrack[]>()
	for (const track of tracks) {
		if (track.source === 'bilibili' && track.bilibiliMetadata.isMultiPage) {
			const bvid = track.bilibiliMetadata.bvid
			const group = localMultiPageGroups.get(bvid)
			if (group) {
				group.push(track)
			} else {
				localMultiPageGroups.set(bvid, [track])
			}
		}
	}

	const emittedGroupBvids = new Set<string>()
	const rows: LocalDisplayRow[] = []
	let displayIndex = 0

	for (let i = 0; i < tracks.length; i++) {
		const track = tracks[i]

		if (track.source === 'bilibili' && track.bilibiliMetadata.isMultiPage) {
			const bvid = track.bilibiliMetadata.bvid
			const group = localMultiPageGroups.get(bvid) ?? []
			if (group.length > 1) {
				if (emittedGroupBvids.has(bvid)) continue
				emittedGroupBvids.add(bvid)

				const first = group[0]
				const isExpanded = expandedBvids.has(bvid)
				const totalDuration = group.reduce(
					(acc, part) => acc + (part.duration || 0),
					0,
				)
				const mainTitle =
					first.bilibiliMetadata.mainTrackTitle?.trim() || first.title
				const parentSynth: BilibiliTrack = {
					...first,
					title: mainTitle,
					duration: totalDuration,
					bilibiliMetadata: {
						...first.bilibiliMetadata,
						pageCount: group.length,
					},
				}

				rows.push({
					kind: 'multipage-group',
					key: `mp-group-${bvid}`,
					bvid,
					parentTrack: parentSynth,
					parts: group,
					displayIndex: displayIndex++,
					originalIndex: i,
					pageCount: group.length,
					isExpanded,
					totalDuration,
				})

				if (isExpanded) {
					group.forEach((part, partIdx) => {
						rows.push({
							kind: 'multipage-part',
							key: `mp-part-${bvid}-${part.uniqueKey}`,
							parentBvid: bvid,
							parentTrack: parentSynth,
							track: part,
							allParts: group,
							partNumber: partIdx + 1,
							isLastPart: partIdx === group.length - 1,
							isLocalPart: true,
						})
					})
				}
				continue
			}

			// Single lone multi-page part in playlist: keep visible, allow expanding all parts on double-tap
			const cachedCount = multiPageCountMap[bvid] ?? group.length
			const isExpanded = expandedBvids.has(bvid)
			const remoteParts = fetchedPartsByBvid[bvid]
			rows.push({
				kind: 'track',
				key: `track-${track.id}-${i}`,
				track,
				displayIndex: displayIndex++,
				originalIndex: i,
				isMultiPageParent: true,
				pageCount: cachedCount > 1 ? cachedCount : undefined,
				isExpanded,
			})
			if (isExpanded) {
				if (loadingBvids.has(bvid) && !remoteParts) {
					rows.push({
						kind: 'multipage-loading',
						key: `mp-loading-${bvid}`,
						parentBvid: bvid,
					})
				} else if (remoteParts && remoteParts.length > 0) {
					remoteParts.forEach((part, partIdx) => {
						rows.push({
							kind: 'multipage-part',
							key: `mp-part-${bvid}-${part.uniqueKey}`,
							parentBvid: bvid,
							parentTrack: track,
							track: part,
							allParts: remoteParts,
							partNumber: partIdx + 1,
							isLastPart: partIdx === remoteParts.length - 1,
							isLocalPart: false,
						})
					})
				}
			}
			continue
		}

		if (track.source === 'bilibili' && !track.bilibiliMetadata.cid) {
			const bvid = track.bilibiliMetadata.bvid
			const count =
				track.bilibiliMetadata.pageCount ?? multiPageCountMap[bvid] ?? 0
			const isMultiPageParent = count > 1
			const isExpanded = isMultiPageParent && expandedBvids.has(bvid)

			rows.push({
				kind: 'track',
				key: `track-${track.id}-${i}`,
				track,
				displayIndex: displayIndex++,
				originalIndex: i,
				isMultiPageParent,
				pageCount: isMultiPageParent ? count : undefined,
				isExpanded,
			})

			if (isExpanded) {
				const remoteParts = fetchedPartsByBvid[bvid]
				if (loadingBvids.has(bvid) && !remoteParts) {
					rows.push({
						kind: 'multipage-loading',
						key: `mp-loading-${bvid}`,
						parentBvid: bvid,
					})
				} else if (remoteParts && remoteParts.length > 0) {
					remoteParts.forEach((part, partIdx) => {
						rows.push({
							kind: 'multipage-part',
							key: `mp-part-${bvid}-${part.uniqueKey}`,
							parentBvid: bvid,
							parentTrack: track,
							track: part,
							allParts: remoteParts,
							partNumber: partIdx + 1,
							isLastPart: partIdx === remoteParts.length - 1,
							isLocalPart: false,
						})
					})
				}
			}
			continue
		}

		rows.push({
			kind: 'track',
			key: `track-${track.id}-${i}`,
			track,
			displayIndex: displayIndex++,
			originalIndex: i,
			isMultiPageParent: false,
			isExpanded: false,
		})
	}

	return rows
}
