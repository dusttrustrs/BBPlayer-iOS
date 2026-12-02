import Color from 'color'
import { createContext, use } from 'react'

/**
 * 年终总结是沉浸式的深色页面，不跟随应用主题，而是从一个种子色相生成整套高对比度深色配色：
 * 有年度歌曲封面就用封面的色相，没有就用这个人自己的数据做哈希。
 */
export interface ReviewPalette {
	hue: number
	background: string
	surface: string
	surfaceHigh: string
	text: string
	textDim: string
	primary: string
	onPrimary: string
	primaryContainer: string
	secondaryContainer: string
	/** 分享卡渐变的最深一档 */
	deep: string
	tertiary: string
	hairline: string
	track: string
	/** 背景光晕，每页在主色相附近小幅偏移 */
	glow: Record<GlowPage, string>
}

type GlowPage =
	| 'cover'
	| 'total'
	| 'tracks'
	| 'artists'
	| 'time'
	| 'discovery'
	| 'share'

/** 默认的玫红，取不到种子时用，也是加载页的配色 */
const DEFAULT_HUE = 0

/**
 * 黄、橙、黄绿这一段色相在暗色调上会变成土黄、橄榄、咖啡色，落进来就挪到两边。
 */
const DIRTY_FROM = 42
const DIRTY_TO = 140

function normalizeHue(hue: number) {
	return ((hue % 360) + 360) % 360
}

export function safeHue(hue: number) {
	const h = normalizeHue(hue)

	if (h < DIRTY_FROM || h >= DIRTY_TO) return h
	const middle = (DIRTY_FROM + DIRTY_TO) / 2

	// 偏橙的挪回橙红，偏绿的挪到青绿
	return h < middle ? DIRTY_FROM - 20 : DIRTY_TO + 18
}

/** 把一个整数种子均匀映射到「干净」的色相区间里 */
export function hueFromSeed(seed: number) {
	const span = 360 - (DIRTY_TO - DIRTY_FROM)
	const offset = Math.abs(seed) % span

	return normalizeHue(DIRTY_TO + offset)
}

/** FNV-1a，对同一份数据每次都得到同一个种子 */
export function hashSeed(text: string) {
	let hash = 0x811c9dc5

	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i)
		hash = Math.imul(hash, 0x01000193)
	}

	return hash >>> 0
}

/** 图片取色的结果只保留色相；接近灰色的图片色相没有意义，返回 null */
export function hueFromHex(hex: string) {
	try {
		const c = Color(hex)
		if (c.saturationl() < 15) return null
		return normalizeHue(c.hue())
	} catch {
		return null
	}
}

function toneHex(hue: number, saturation: number, lightness: number) {
	return Color.hsl(normalizeHue(hue), saturation, lightness).hex()
}

function withAlphaHex(hex: string, alpha: number) {
	return Color(hex).alpha(alpha).rgb().string()
}

const GLOW_OFFSETS: Record<GlowPage, number> = {
	cover: 0,
	total: 14,
	tracks: 0,
	artists: -16,
	time: 28,
	discovery: -26,
	share: 0,
}

/** 背景光：深色容器档位 */
export function glowColor(hue: number) {
	return toneHex(safeHue(hue), 58, 30)
}

export function buildPalette(seedHue: number): ReviewPalette {
	const hue = safeHue(seedHue)
	const tertiaryHue = safeHue(hue + 30)
	const textHex = toneHex(hue, 12, 92)

	// SAFETY: Object.entries 遍历的就是 GLOW_OFFSETS 的全部键
	const glow = Object.fromEntries(
		Object.entries(GLOW_OFFSETS).map(([page, offset]) => [
			page,
			glowColor(hue + offset),
		]),
	) as Record<GlowPage, string>

	return {
		hue,
		background: toneHex(hue, 14, 6),
		surface: toneHex(hue, 14, 12),
		surfaceHigh: toneHex(hue, 16, 22),
		text: textHex,
		textDim: withAlphaHex(textHex, 0.68),
		primary: toneHex(hue, 72, 78),
		onPrimary: toneHex(hue, 64, 18),
		primaryContainer: toneHex(hue, 56, 28),
		secondaryContainer: toneHex(hue, 28, 28),
		deep: toneHex(hue, 58, 14),
		tertiary: toneHex(tertiaryHue, 58, 78),
		hairline: withAlphaHex(textHex, 0.14),
		track: withAlphaHex(textHex, 0.1),
		glow,
	}
}

export const DEFAULT_PALETTE = buildPalette(DEFAULT_HUE)

export const PaletteContext = createContext<ReviewPalette>(DEFAULT_PALETTE)

export function usePalette() {
	return use(PaletteContext)
}

/**
 * 样式表随配色生成，同一套配色只建一次。
 * 用法：const useStyles = makeStyles((palette) => StyleSheet.create({...}))，组件里 useStyles()
 */
export function makeStyles<T>(factory: (palette: ReviewPalette) => T) {
	const cache = new WeakMap<ReviewPalette, T>()

	return function useStyles() {
		const palette = usePalette()
		let styles = cache.get(palette)

		if (!styles) {
			styles = factory(palette)
			cache.set(palette, styles)
		}

		return styles
	}
}

/** 秒数转成适合大字展示的数值与单位 */
export function formatListenTime(seconds: number) {
	if (seconds >= 3600)
		return { value: Math.round(seconds / 3600), unit: '小时' }

	return { value: Math.max(0, Math.round(seconds / 60)), unit: '分钟' }
}

/** 精确到 0.1 小时的时长，同一处数字在各页保持一致的口径 */
export function formatHours(seconds: number) {
	if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} 分钟`

	return `${Number((seconds / 3600).toFixed(1))} 小时`
}

export const WEEKDAY_NAMES = [
	'周日',
	'周一',
	'周二',
	'周三',
	'周四',
	'周五',
	'周六',
]
