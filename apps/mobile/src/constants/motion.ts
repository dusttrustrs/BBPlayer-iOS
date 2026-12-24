import { Easing } from 'react-native-reanimated'

/**
 * 统一的非线性动效参数（Spring 物理弹簧 + Material 3 Emphasized 贝塞尔曲线）。
 */
export const SPRING_SNAPPY = {
	damping: 20,
	stiffness: 380,
	mass: 0.72,
} as const

export const SPRING_SMOOTH = {
	damping: 24,
	stiffness: 280,
	mass: 0.85,
} as const

export const SPRING_GENTLE = {
	damping: 22,
	stiffness: 220,
	mass: 0.9,
} as const

export const EASING_EMPHASIZED_DECEL = Easing.bezier(0.05, 0.7, 0.1, 1.0)
export const EASING_EMPHASIZED_ACCEL = Easing.bezier(0.3, 0.0, 0.8, 0.15)
export const EASING_STANDARD = Easing.bezier(0.2, 0.0, 0.0, 1.0)

export const EASE_SPRING_SMOOTH = {
	type: 'spring' as const,
	damping: 24,
	stiffness: 280,
	mass: 0.85,
}
