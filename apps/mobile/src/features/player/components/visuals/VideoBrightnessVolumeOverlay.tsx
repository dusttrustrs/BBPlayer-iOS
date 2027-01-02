import { Orpheus } from '@bbplayer/orpheus'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Icon, Text } from 'react-native-paper'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import type { VerticalControlKind } from '@/features/player/hooks/useVideoSurfaceGestures'
import * as Haptics from '@/utils/haptics'

const HUD_HIDE_DELAY_MS = 450

function clamp01(value: number): number {
	return Math.max(0, Math.min(1, value))
}

export interface VideoBrightnessVolumeState {
	kind: VerticalControlKind
	value: number
}

export function useVideoBrightnessVolumeControl() {
	const [hudState, setHudState] = useState<VideoBrightnessVolumeState | null>(
		null,
	)
	const baseValueRef = useRef(0.5)
	const activeKindRef = useRef<VerticalControlKind | null>(null)
	const lastEdgeHapticRef = useRef<'min' | 'max' | null>(null)
	const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const clearHideTimer = useCallback(() => {
		if (hideTimerRef.current) {
			clearTimeout(hideTimerRef.current)
			hideTimerRef.current = null
		}
	}, [])

	useEffect(() => clearHideTimer, [clearHideTimer])

	const onStart = useCallback(
		(kind: VerticalControlKind) => {
			clearHideTimer()
			activeKindRef.current = kind
			lastEdgeHapticRef.current = null
			const raw =
				kind === 'brightness'
					? Orpheus.getScreenBrightness?.()
					: Orpheus.getSystemVolume?.()
			const current =
				typeof raw === 'number' && Number.isFinite(raw) ? clamp01(raw) : 0.5
			baseValueRef.current = current
			setHudState({ kind, value: current })
		},
		[clearHideTimer],
	)

	const onUpdate = useCallback(
		(kind: VerticalControlKind, deltaRatio: number) => {
			if (activeKindRef.current !== kind) {
				onStart(kind)
			}
			const next = clamp01(baseValueRef.current + deltaRatio)
			if (kind === 'brightness') {
				Orpheus.setScreenBrightness?.(next)
			} else {
				Orpheus.setSystemVolume?.(next)
			}
			if (next <= 0.001 && lastEdgeHapticRef.current !== 'min') {
				lastEdgeHapticRef.current = 'min'
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			} else if (next >= 0.999 && lastEdgeHapticRef.current !== 'max') {
				lastEdgeHapticRef.current = 'max'
				void Haptics.performHaptics(Haptics.AndroidHaptics.Clock_Tick)
			} else if (next > 0.02 && next < 0.98) {
				lastEdgeHapticRef.current = null
			}
			setHudState({ kind, value: next })
		},
		[onStart],
	)

	const onEnd = useCallback(() => {
		activeKindRef.current = null
		clearHideTimer()
		hideTimerRef.current = setTimeout(() => {
			hideTimerRef.current = null
			setHudState(null)
		}, HUD_HIDE_DELAY_MS)
	}, [clearHideTimer])

	return {
		hudState,
		onStart,
		onUpdate,
		onEnd,
	}
}

function resolveIconName(kind: VerticalControlKind, value: number): string {
	if (kind === 'brightness') {
		if (value <= 0.3) return 'brightness-5'
		if (value >= 0.72) return 'brightness-7'
		return 'brightness-6'
	}
	if (value <= 0.005) return 'volume-off'
	if (value < 0.5) return 'volume-medium'
	return 'volume-high'
}

export const VideoBrightnessVolumeOverlay = memo(
	function VideoBrightnessVolumeOverlay({
		state,
		accentColor = '#FFFFFF',
		compact = false,
	}: {
		state: VideoBrightnessVolumeState | null
		accentColor?: string
		compact?: boolean
	}) {
		if (!state) return null

		const percent = Math.round(clamp01(state.value) * 100)
		const iconName = resolveIconName(state.kind, state.value)

		return (
			<View
				pointerEvents='none'
				style={[styles.overlay, compact && styles.overlayCompact]}
			>
				<Animated.View
					entering={FadeIn.duration(120)}
					exiting={FadeOut.duration(180)}
					style={[styles.pill, compact && styles.pillCompact]}
				>
					<Icon
						source={iconName}
						size={compact ? 15 : 18}
						color={accentColor}
					/>
					<View style={[styles.track, compact && styles.trackCompact]}>
						<View
							style={[
								styles.fill,
								{
									width: `${percent}%`,
									backgroundColor: accentColor,
								},
							]}
						/>
					</View>
					<Text style={[styles.percentText, compact && styles.percentCompact]}>
						{percent}%
					</Text>
				</Animated.View>
			</View>
		)
	},
)

const styles = StyleSheet.create({
	overlay: {
		position: 'absolute',
		top: '22%',
		left: 0,
		right: 0,
		alignItems: 'center',
		zIndex: 25,
	},
	overlayCompact: {
		top: '18%',
	},
	pill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingHorizontal: 14,
		paddingVertical: 10,
		borderRadius: 999,
		backgroundColor: 'rgba(12, 12, 16, 0.78)',
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(255, 255, 255, 0.18)',
	},
	pillCompact: {
		gap: 8,
		paddingHorizontal: 11,
		paddingVertical: 7,
	},
	track: {
		width: 112,
		height: 4,
		borderRadius: 2,
		backgroundColor: 'rgba(255, 255, 255, 0.24)',
		overflow: 'hidden',
	},
	trackCompact: {
		width: 78,
		height: 3.5,
	},
	fill: {
		height: '100%',
		borderRadius: 2,
	},
	percentText: {
		color: '#FFFFFF',
		fontSize: 12,
		fontWeight: '600',
		minWidth: 34,
		textAlign: 'right',
		fontVariant: ['tabular-nums'],
		includeFontPadding: false,
	},
	percentCompact: {
		fontSize: 11,
		minWidth: 30,
	},
})
