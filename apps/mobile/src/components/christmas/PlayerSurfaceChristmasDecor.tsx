import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg'

import type { ActiveFestivalThemeId } from '@/types/core/appStore'

/**
 * 评论区标题旁小巧节日徽章（圣诞：冬青金铃；元旦：迷你红金灯笼与星芒）
 */
export const CommentsTitleHolidayBadge = memo(
	function CommentsTitleHolidayBadge({
		theme = 'christmas',
	}: {
		theme?: ActiveFestivalThemeId
	}) {
		if (theme === 'newyear') {
			return (
				<Svg
					width={22}
					height={18}
					viewBox='0 0 22 18'
					pointerEvents='none'
				>
					<Line
						x1={8.5}
						y1={1}
						x2={8.5}
						y2={3.5}
						stroke='#E8B84B'
						strokeWidth={1.2}
					/>
					<Rect
						x={5.8}
						y={3.2}
						width={5.4}
						height={1.6}
						rx={0.7}
						fill='#E8B84B'
					/>
					<Path
						d='M 8.5 4.6 C 3.8 4.6, 3.2 9, 3.2 9 C 3.2 9, 3.8 13.4, 8.5 13.4 C 13.2 13.4, 13.8 9, 13.8 9 C 13.8 9, 13.2 4.6, 8.5 4.6 Z'
						fill='#DC2E40'
					/>
					<Path
						d='M 8.5 4.8 C 6.6 6.8, 6.6 11.2, 8.5 13.2 M 8.5 4.8 C 10.4 6.8, 10.4 11.2, 8.5 13.2'
						stroke='#F6CF6E'
						strokeWidth={0.85}
						fill='none'
						opacity={0.85}
					/>
					<Rect
						x={6.2}
						y={13.2}
						width={4.6}
						height={1.4}
						rx={0.6}
						fill='#E8B84B'
					/>
					<Line
						x1={8.5}
						y1={14.6}
						x2={8.5}
						y2={17.2}
						stroke='#F0C250'
						strokeWidth={1.1}
						strokeLinecap='round'
					/>
					<Path
						d='M 17.5 3.5 L 18.4 6 L 21 6.9 L 18.4 7.8 L 17.5 10.3 L 16.6 7.8 L 14 6.9 L 16.6 6 Z'
						fill='#F8D476'
					/>
				</Svg>
			)
		}

		return (
			<Svg
				width={22}
				height={16}
				viewBox='0 0 22 16'
				pointerEvents='none'
			>
				{/* 两片深松绿冬青叶 */}
				<Path
					d='M 9 8.2 C 6.2 4.2 2.4 5.2 1.2 9 C 4.2 8.9 6.6 10 9 8.2 Z'
					fill='#2E7D4F'
				/>
				<Path
					d='M 9 8.2 C 11.4 3.8 15.6 4.4 17 8.4 C 14 8.6 11.6 9.8 9 8.2 Z'
					fill='#3B9661'
				/>
				{/* 三颗红果 */}
				<Circle
					cx={9}
					cy={8.6}
					r={2.1}
					fill='#D93848'
				/>
				<Circle
					cx={6.8}
					cy={10.1}
					r={1.7}
					fill='#C72C3C'
				/>
				<Circle
					cx={11.1}
					cy={10.1}
					r={1.7}
					fill='#C72C3C'
				/>
				<Circle
					cx={8.5}
					cy={8.1}
					r={0.5}
					fill='#FFD5D9'
				/>
				{/* 右侧迷你哑光金铃 */}
				<Path
					d='M 17.5 6.8 C 15.8 6.8 15 8.5 14.8 10.7 L 14.2 11.6 H 20.8 L 20.2 10.7 C 20 8.5 19.2 6.8 17.5 6.8 Z'
					fill='#E0B764'
				/>
				<Circle
					cx={17.5}
					cy={12.4}
					r={1}
					fill='#B88635'
				/>
			</Svg>
		)
	},
)

/**
 * 评论区顶部细长花环饰边（零光晕）
 */
export const CommentsHeaderGarland = memo(function CommentsHeaderGarland({
	theme = 'christmas',
}: {
	theme?: ActiveFestivalThemeId
}) {
	if (theme === 'newyear') {
		return (
			<View
				pointerEvents='none'
				style={styles.garlandWrap}
			>
				<View style={styles.nyGarlandLine} />
				<Svg
					width={56}
					height={14}
					viewBox='0 0 56 14'
					style={styles.garlandLeft}
				>
					<Path
						d='M 0 2 Q 14 10 28 3 Q 42 10 56 2'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.45}
						strokeLinecap='round'
					/>
					<Circle
						cx={14}
						cy={8.4}
						r={2.8}
						fill='#DC2E40'
					/>
					<Circle
						cx={14}
						cy={8.4}
						r={1}
						fill='#F8D476'
					/>
					<Circle
						cx={42}
						cy={8.2}
						r={2}
						fill='#F8D476'
					/>
				</Svg>
				<Svg
					width={56}
					height={14}
					viewBox='0 0 56 14'
					style={styles.garlandRight}
				>
					<Path
						d='M 0 2 Q 14 10 28 3 Q 42 10 56 2'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.45}
						strokeLinecap='round'
					/>
					<Circle
						cx={14}
						cy={8.2}
						r={2}
						fill='#F8D476'
					/>
					<Circle
						cx={42}
						cy={8.4}
						r={2.8}
						fill='#DC2E40'
					/>
					<Circle
						cx={42}
						cy={8.4}
						r={1}
						fill='#F8D476'
					/>
				</Svg>
			</View>
		)
	}

	return (
		<View
			pointerEvents='none'
			style={styles.garlandWrap}
		>
			<View style={styles.garlandLine} />
			<Svg
				width={56}
				height={14}
				viewBox='0 0 56 14'
				style={styles.garlandLeft}
			>
				<Path
					d='M 0 2 Q 14 11 28 4 Q 42 11 56 2'
					fill='none'
					stroke='#2E7D4F'
					strokeWidth={1.7}
					strokeLinecap='round'
				/>
				<Circle
					cx={14}
					cy={8.6}
					r={2.5}
					fill='#D93848'
				/>
				<Circle
					cx={13.2}
					cy={7.9}
					r={0.65}
					fill='#FFD5D9'
				/>
				<Circle
					cx={42}
					cy={8.4}
					r={2.1}
					fill='#E0B764'
				/>
			</Svg>
			<Svg
				width={56}
				height={14}
				viewBox='0 0 56 14'
				style={styles.garlandRight}
			>
				<Path
					d='M 0 2 Q 14 11 28 4 Q 42 11 56 2'
					fill='none'
					stroke='#2E7D4F'
					strokeWidth={1.7}
					strokeLinecap='round'
				/>
				<Circle
					cx={14}
					cy={8.4}
					r={2.1}
					fill='#E0B764'
				/>
				<Circle
					cx={42}
					cy={8.6}
					r={2.5}
					fill='#D93848'
				/>
				<Circle
					cx={41.2}
					cy={7.9}
					r={0.65}
					fill='#FFD5D9'
				/>
			</Svg>
		</View>
	)
})

function FineSnowflake({
	cx,
	cy,
	r,
	color,
	opacity,
}: {
	cx: number
	cy: number
	r: number
	color: string
	opacity: number
}) {
	const branch = r * 0.45
	const angles = [0, 60, 120]
	return (
		<G opacity={opacity}>
			{angles.map((deg) => {
				const rad = (deg * Math.PI) / 180
				const dx = Math.cos(rad) * r
				const dy = Math.sin(rad) * r
				const px = -Math.sin(rad) * branch * 0.55
				const py = Math.cos(rad) * branch * 0.55
				const mx1 = Math.cos(rad) * r * 0.58
				const my1 = Math.sin(rad) * r * 0.58
				return (
					<G key={deg}>
						<Line
							x1={cx - dx}
							y1={cy - dy}
							x2={cx + dx}
							y2={cy + dy}
							stroke={color}
							strokeWidth={0.95}
							strokeLinecap='round'
						/>
						<Line
							x1={cx + mx1}
							y1={cy + my1}
							x2={cx + mx1 + Math.cos(rad) * branch * 0.5 + px}
							y2={cy + my1 + Math.sin(rad) * branch * 0.5 + py}
							stroke={color}
							strokeWidth={0.75}
							strokeLinecap='round'
						/>
						<Line
							x1={cx + mx1}
							y1={cy + my1}
							x2={cx + mx1 + Math.cos(rad) * branch * 0.5 - px}
							y2={cy + my1 + Math.sin(rad) * branch * 0.5 - py}
							stroke={color}
							strokeWidth={0.75}
							strokeLinecap='round'
						/>
						<Line
							x1={cx - mx1}
							y1={cy - my1}
							x2={cx - mx1 - Math.cos(rad) * branch * 0.5 + px}
							y2={cy - my1 - Math.sin(rad) * branch * 0.5 + py}
							stroke={color}
							strokeWidth={0.75}
							strokeLinecap='round'
						/>
						<Line
							x1={cx - mx1}
							y1={cy - my1}
							x2={cx - mx1 - Math.cos(rad) * branch * 0.5 - px}
							y2={cy - my1 - Math.sin(rad) * branch * 0.5 - py}
							stroke={color}
							strokeWidth={0.75}
							strokeLinecap='round'
						/>
					</G>
				)
			})}
		</G>
	)
}

interface LyricsChristmasDecorProps {
	splitMode?: boolean
	topInset: number
	bottomInset: number
	immersiveMode?: boolean
	theme?: ActiveFestivalThemeId
}

/**
 * 歌词页面克制零光晕角落节日挂件装饰（沉浸模式下自动隐藏）
 */
export const LyricsChristmasDecor = memo(function LyricsChristmasDecor({
	splitMode = false,
	topInset,
	bottomInset,
	immersiveMode = false,
	theme = 'christmas',
}: LyricsChristmasDecorProps) {
	if (immersiveMode) {
		return null
	}

	if (theme === 'newyear') {
		if (splitMode) {
			return (
				<View
					pointerEvents='none'
					style={StyleSheet.absoluteFill}
				>
					<Svg
						width={36}
						height={36}
						viewBox='0 0 36 36'
						style={{
							position: 'absolute',
							top: Math.max(topInset, 6),
							right: 10,
							opacity: 0.58,
						}}
					>
						<Path
							d='M 34 2 Q 22 8 10 4'
							fill='none'
							stroke='#E8B84B'
							strokeWidth={1.3}
							strokeLinecap='round'
						/>
						<Line
							x1={19}
							y1={5.5}
							x2={19}
							y2={12}
							stroke='#E8B84B'
							strokeWidth={0.85}
						/>
						<Path
							d='M 19 12 C 13 12, 12.5 17.5, 12.5 17.5 C 12.5 17.5, 13 23, 19 23 C 25 23, 25.5 17.5, 25.5 17.5 C 25.5 17.5, 25 12, 19 12 Z'
							fill='#DC2E40'
						/>
						<Path
							d='M 19 12.2 C 16.5 14.8, 16.5 20, 19 22.8 M 19 12.2 C 21.5 14.8, 21.5 20, 19 22.8'
							stroke='#F6CF6E'
							strokeWidth={0.85}
							fill='none'
						/>
						<Line
							x1={19}
							y1={23}
							x2={19}
							y2={30}
							stroke='#F0C250'
							strokeWidth={1.2}
							strokeLinecap='round'
						/>
					</Svg>
				</View>
			)
		}

		return (
			<View
				pointerEvents='none'
				style={StyleSheet.absoluteFill}
			>
				{/* 左上角：金线悬挂红灯笼 */}
				<Svg
					width={46}
					height={42}
					viewBox='0 0 46 42'
					style={{
						position: 'absolute',
						top: Math.max(topInset - 6, 8),
						left: 14,
						opacity: 0.62,
					}}
				>
					<Path
						d='M 2 3 Q 20 10 42 5'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.4}
						strokeLinecap='round'
					/>
					<Line
						x1={18}
						y1={7}
						x2={18}
						y2={13.5}
						stroke='#E8B84B'
						strokeWidth={0.8}
					/>
					<Path
						d='M 18 13.5 C 12 13.5, 11.5 19, 11.5 19 C 11.5 19, 12 24.5, 18 24.5 C 24 24.5, 24.5 19, 24.5 19 C 24.5 19, 24 13.5, 18 13.5 Z'
						fill='#DC2E40'
					/>
					<Line
						x1={18}
						y1={24.5}
						x2={18}
						y2={33}
						stroke='#F0C250'
						strokeWidth={1.2}
						strokeLinecap='round'
					/>
					<Path
						d='M 33 13 L 34.2 16 L 37.2 17 L 34.2 18 L 33 21 L 31.8 18 L 28.8 17 L 31.8 16 Z'
						fill='#F8D476'
					/>
				</Svg>

				{/* 右上角：精致金红烟花星芒 */}
				<Svg
					width={42}
					height={38}
					viewBox='0 0 42 38'
					style={{
						position: 'absolute',
						top: Math.max(topInset - 6, 8),
						right: 14,
						opacity: 0.56,
					}}
				>
					<Path
						d='M 40 3 Q 24 10 6 5'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.4}
						strokeLinecap='round'
					/>
					<Path
						d='M 24 12 L 24 16 M 24 26 L 24 30 M 15 21 L 19 21 M 29 21 L 33 21'
						stroke='#F8D476'
						strokeWidth={1.5}
						strokeLinecap='round'
					/>
					<Path
						d='M 18 15 L 20.5 17.5 M 27.5 24.5 L 30 27 M 30 15 L 27.5 17.5 M 20.5 24.5 L 18 27'
						stroke='#E54454'
						strokeWidth={1.4}
						strokeLinecap='round'
					/>
					<Circle
						cx={24}
						cy={21}
						r={2}
						fill='#FFF5DC'
					/>
				</Svg>

				{/* 左下角：极简中国结剪影 */}
				<Svg
					width={34}
					height={30}
					viewBox='0 0 34 30'
					style={{
						position: 'absolute',
						bottom: bottomInset + 10,
						left: 16,
						opacity: 0.44,
					}}
				>
					<Path
						d='M 17 4 L 25 12 L 17 20 L 9 12 Z'
						fill='#DC2E40'
					/>
					<Path
						d='M 17 7.5 L 21.5 12 L 17 16.5 L 12.5 12 Z'
						fill='none'
						stroke='#F8D476'
						strokeWidth={1.1}
					/>
					<Path
						d='M 17 20 V 27 M 14.5 21 L 13 26.5 M 19.5 21 L 21 26.5'
						stroke='#E8B84B'
						strokeWidth={1.25}
						strokeLinecap='round'
					/>
				</Svg>
			</View>
		)
	}

	if (splitMode) {
		return (
			<View
				pointerEvents='none'
				style={StyleSheet.absoluteFill}
			>
				<Svg
					width={38}
					height={34}
					viewBox='0 0 38 34'
					style={{
						position: 'absolute',
						top: Math.max(topInset, 6),
						right: 10,
						opacity: 0.52,
					}}
				>
					<Path
						d='M 36 2 Q 24 8 12 4'
						fill='none'
						stroke='#2E7D4F'
						strokeWidth={1.6}
						strokeLinecap='round'
					/>
					<Line
						x1={19}
						y1={5.5}
						x2={19}
						y2={15}
						stroke='#E0B764'
						strokeWidth={0.75}
					/>
					<FineSnowflake
						cx={19}
						cy={21.5}
						r={6.2}
						color='#FFF6E5'
						opacity={0.95}
					/>
				</Svg>
			</View>
		)
	}

	return (
		<View
			pointerEvents='none'
			style={StyleSheet.absoluteFill}
		>
			{/* 左上角：松枝悬挂小红球与小金星 */}
			<Svg
				width={52}
				height={36}
				viewBox='0 0 52 36'
				style={{
					position: 'absolute',
					top: Math.max(topInset - 6, 8),
					left: 14,
					opacity: 0.62,
				}}
			>
				<Path
					d='M 2 3 Q 20 11 44 5'
					fill='none'
					stroke='#2E7D4F'
					strokeWidth={1.8}
					strokeLinecap='round'
				/>
				<Path
					d='M 11 6 L 7 12 M 18 8 L 15 13 M 28 8 L 26 14 M 36 7 L 39 12'
					stroke='#3B9661'
					strokeWidth={1.1}
					strokeLinecap='round'
				/>
				<Line
					x1={20}
					y1={8}
					x2={20}
					y2={18.5}
					stroke='#E0B764'
					strokeWidth={0.75}
				/>
				<Circle
					cx={20}
					cy={22.2}
					r={3.8}
					fill='#D93848'
				/>
				<Circle
					cx={18.8}
					cy={20.9}
					r={0.9}
					fill='#FFD5D9'
				/>
				<Line
					x1={36}
					y1={6.5}
					x2={36}
					y2={13.5}
					stroke='#E0B764'
					strokeWidth={0.7}
				/>
				<Path
					d='M 36 13.5 L 37.3 16.4 L 40.4 16.7 L 38 18.7 L 38.7 21.8 L 36 20.1 L 33.3 21.8 L 34 18.7 L 31.6 16.7 L 34.7 16.4 Z'
					fill='#E0B764'
				/>
			</Svg>

			{/* 右上角：悬挂细线六角雪花与小金铃 */}
			<Svg
				width={44}
				height={38}
				viewBox='0 0 44 38'
				style={{
					position: 'absolute',
					top: Math.max(topInset - 6, 8),
					right: 14,
					opacity: 0.58,
				}}
			>
				<Path
					d='M 42 3 Q 26 10 8 5'
					fill='none'
					stroke='#2E7D4F'
					strokeWidth={1.7}
					strokeLinecap='round'
				/>
				<Line
					x1={26}
					y1={7.5}
					x2={26}
					y2={16}
					stroke='#E0B764'
					strokeWidth={0.75}
				/>
				<FineSnowflake
					cx={26}
					cy={22.5}
					r={6.4}
					color='#FFF6E5'
					opacity={0.95}
				/>
				<Line
					x1={13}
					y1={6}
					x2={13}
					y2={12.5}
					stroke='#E0B764'
					strokeWidth={0.7}
				/>
				<Path
					d='M 13 12.5 C 11 12.5 10.1 14.5 9.8 17.2 L 9 18.3 H 17 L 16.2 17.2 C 15.9 14.5 15 12.5 13 12.5 Z'
					fill='#E0B764'
				/>
				<Circle
					cx={13}
					cy={19.3}
					r={1.1}
					fill='#B88635'
				/>
			</Svg>

			{/* 左下角：极简积雪迷你圣诞树与礼物剪影（避开中心控件与右下歌词源） */}
			<Svg
				width={42}
				height={26}
				viewBox='0 0 42 26'
				style={{
					position: 'absolute',
					bottom: bottomInset + 10,
					left: 16,
					opacity: 0.42,
				}}
			>
				{/* 小圣诞树 */}
				<Path
					d='M 13 3 L 7 12 H 10.5 L 5.5 19.5 H 20.5 L 15.5 12 H 19 Z'
					fill='#2E7D4F'
				/>
				<Path
					d='M 13 3 L 10.5 7 L 13 6 L 15.5 7 Z'
					fill='#FFF6E5'
				/>
				<Path
					d='M 11.5 19.5 H 14.5 V 23.5 H 11.5 Z'
					fill='#7D5432'
				/>
				{/* 小礼物盒 */}
				<Path
					d='M 23.5 16 H 33.5 V 23.5 H 23.5 Z'
					fill='#D93848'
				/>
				<Path
					d='M 27.6 16 H 29.4 V 23.5 H 27.6 Z M 23.5 19 H 33.5 V 20.6 H 23.5 Z'
					fill='#E8C57B'
				/>
			</Svg>
		</View>
	)
})

const styles = StyleSheet.create({
	garlandWrap: {
		height: 14,
		width: '100%',
		position: 'relative',
		justifyContent: 'flex-start',
		marginTop: -2,
		marginBottom: -8,
		zIndex: 4,
	},
	garlandLine: {
		position: 'absolute',
		top: 2,
		left: 0,
		right: 0,
		height: StyleSheet.hairlineWidth,
		backgroundColor: 'rgba(46, 125, 79, 0.42)',
	},
	nyGarlandLine: {
		position: 'absolute',
		top: 2,
		left: 0,
		right: 0,
		height: StyleSheet.hairlineWidth,
		backgroundColor: 'rgba(232, 184, 75, 0.5)',
	},
	garlandLeft: {
		position: 'absolute',
		top: 0,
		left: 8,
	},
	garlandRight: {
		position: 'absolute',
		top: 0,
		right: 8,
	},
})
