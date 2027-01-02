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
					width={26}
					height={18}
					viewBox='0 0 26 18'
					pointerEvents='none'
				>
					{/* 迷你红金宫灯 */}
					<Line
						x1={7.5}
						y1={1}
						x2={7.5}
						y2={3.4}
						stroke='#E8B84B'
						strokeWidth={1.15}
					/>
					<Rect
						x={4.8}
						y={3.2}
						width={5.4}
						height={1.5}
						rx={0.6}
						fill='#E8B84B'
					/>
					<Path
						d='M 5.2 4.6 H 9.8 L 12 9 L 9.8 13.2 H 5.2 L 3 9 Z'
						fill='#DC2E40'
						stroke='#F6CF6E'
						strokeWidth={0.7}
					/>
					<Line
						x1={7.5}
						y1={4.8}
						x2={7.5}
						y2={13}
						stroke='#F6CF6E'
						strokeWidth={0.7}
					/>
					<Rect
						x={5.2}
						y={13.2}
						width={4.6}
						height={1.4}
						rx={0.5}
						fill='#E8B84B'
					/>
					<Line
						x1={7.5}
						y1={14.6}
						x2={7.5}
						y2={17.2}
						stroke='#F0C250'
						strokeWidth={1.05}
						strokeLinecap='round'
					/>
					{/* 右侧五瓣红梅 */}
					<G transform='translate(19.5 9) scale(0.42)'>
						<Path
							d='M0 0 C-2.5 -5, -1.5 -9.5, 0 -9.5 C1.5 -9.5, 2.5 -5, 0 0 Z M0 0 C4.5 -3.5, 9 -3.5, 9.3 -1.8 C9.6 -0.1, 5.5 1.8, 0 0 Z M0 0 C4.8 2.6, 6.8 7.3, 5.2 8.4 C3.6 9.5, 0.6 5.8, 0 0 Z M0 0 C-0.6 5.8, -3.6 9.5, -5.2 8.4 C-6.8 7.3, -4.8 2.6, 0 0 Z M0 0 C-5.5 1.8, -9.6 -0.1, -9.3 -1.8 C-9 -3.5, -4.5 -3.5, 0 0 Z'
							fill='#E03546'
						/>
						<Circle
							cx={0}
							cy={0}
							r={2.2}
							fill='#F8D476'
						/>
					</G>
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
					width={68}
					height={16}
					viewBox='0 0 68 16'
					style={styles.garlandLeft}
				>
					<Path
						d='M 0 2.5 Q 16 10.5 32 3 Q 50 10.5 68 2.5'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.3}
						strokeLinecap='round'
					/>
					<Path
						d='M 13 6.2 H 19 L 20.8 9.2 L 19 12.2 H 13 L 11.2 9.2 Z'
						fill='#DC2E40'
						stroke='#F8D476'
						strokeWidth={0.6}
					/>
					<Line
						x1={16}
						y1={12.2}
						x2={16}
						y2={15.2}
						stroke='#F0C250'
						strokeWidth={0.9}
					/>
					<G transform='translate(49 8.6) scale(0.28)'>
						<Path
							d='M0 0 C-2.5 -5, -1.5 -9.5, 0 -9.5 C1.5 -9.5, 2.5 -5, 0 0 Z M0 0 C4.5 -3.5, 9 -3.5, 9.3 -1.8 C9.6 -0.1, 5.5 1.8, 0 0 Z M0 0 C4.8 2.6, 6.8 7.3, 5.2 8.4 C3.6 9.5, 0.6 5.8, 0 0 Z M0 0 C-0.6 5.8, -3.6 9.5, -5.2 8.4 C-6.8 7.3, -4.8 2.6, 0 0 Z M0 0 C-5.5 1.8, -9.6 -0.1, -9.3 -1.8 C-9 -3.5, -4.5 -3.5, 0 0 Z'
							fill='#E03546'
						/>
						<Circle
							cx={0}
							cy={0}
							r={2.2}
							fill='#F8D476'
						/>
					</G>
				</Svg>
				<Svg
					width={68}
					height={16}
					viewBox='0 0 68 16'
					style={styles.garlandRight}
				>
					<Path
						d='M 0 2.5 Q 18 10.5 36 3 Q 52 10.5 68 2.5'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.3}
						strokeLinecap='round'
					/>
					<G transform='translate(19 8.6) scale(0.28)'>
						<Path
							d='M0 0 C-2.5 -5, -1.5 -9.5, 0 -9.5 C1.5 -9.5, 2.5 -5, 0 0 Z M0 0 C4.5 -3.5, 9 -3.5, 9.3 -1.8 C9.6 -0.1, 5.5 1.8, 0 0 Z M0 0 C4.8 2.6, 6.8 7.3, 5.2 8.4 C3.6 9.5, 0.6 5.8, 0 0 Z M0 0 C-0.6 5.8, -3.6 9.5, -5.2 8.4 C-6.8 7.3, -4.8 2.6, 0 0 Z M0 0 C-5.5 1.8, -9.6 -0.1, -9.3 -1.8 C-9 -3.5, -4.5 -3.5, 0 0 Z'
							fill='#E03546'
						/>
						<Circle
							cx={0}
							cy={0}
							r={2.2}
							fill='#F8D476'
						/>
					</G>
					<Path
						d='M 49 6.2 H 55 L 56.8 9.2 L 55 12.2 H 49 L 47.2 9.2 Z'
						fill='#DC2E40'
						stroke='#F8D476'
						strokeWidth={0.6}
					/>
					<Line
						x1={52}
						y1={12.2}
						x2={52}
						y2={15.2}
						stroke='#F0C250'
						strokeWidth={0.9}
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
						width={46}
						height={40}
						viewBox='0 0 46 40'
						style={{
							position: 'absolute',
							top: Math.max(topInset, 6),
							right: 10,
							opacity: 0.62,
						}}
					>
						<Path
							d='M 44 4 Q 28 11 10 6'
							fill='none'
							stroke='#23191A'
							strokeWidth={2}
							strokeLinecap='round'
						/>
						<G transform='translate(14 6.8) scale(0.34)'>
							<Path
								d='M0 0 C-2.5 -5, -1.5 -9.5, 0 -9.5 C1.5 -9.5, 2.5 -5, 0 0 Z M0 0 C4.5 -3.5, 9 -3.5, 9.3 -1.8 C9.6 -0.1, 5.5 1.8, 0 0 Z M0 0 C4.8 2.6, 6.8 7.3, 5.2 8.4 C3.6 9.5, 0.6 5.8, 0 0 Z M0 0 C-0.6 5.8, -3.6 9.5, -5.2 8.4 C-6.8 7.3, -4.8 2.6, 0 0 Z M0 0 C-5.5 1.8, -9.6 -0.1, -9.3 -1.8 C-9 -3.5, -4.5 -3.5, 0 0 Z'
								fill='#E03546'
							/>
							<Circle
								cx={0}
								cy={0}
								r={2.2}
								fill='#F8D476'
							/>
						</G>
						<Line
							x1={27}
							y1={8}
							x2={27}
							y2={13}
							stroke='#E8B84B'
							strokeWidth={0.85}
						/>
						<Path
							d='M 23.5 13 H 30.5 L 33.5 19 L 30.5 25 H 23.5 L 20.5 19 Z'
							fill='#DC2E40'
							stroke='#F6CF6E'
							strokeWidth={0.8}
						/>
						<Line
							x1={27}
							y1={13.2}
							x2={27}
							y2={24.8}
							stroke='#F6CF6E'
							strokeWidth={0.75}
						/>
						<Line
							x1={27}
							y1={25}
							x2={27}
							y2={33}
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
				{/* 左上角：水墨红梅斜枝悬挂六角宫灯 */}
				<Svg
					width={56}
					height={44}
					viewBox='0 0 56 44'
					style={{
						position: 'absolute',
						top: Math.max(topInset - 6, 8),
						left: 12,
						opacity: 0.64,
					}}
				>
					<Path
						d='M 2 5 Q 24 12 52 6'
						fill='none'
						stroke='#23191A'
						strokeWidth={2.2}
						strokeLinecap='round'
					/>
					<G transform='translate(38 8) scale(0.38)'>
						<Path
							d='M0 0 C-2.5 -5, -1.5 -9.5, 0 -9.5 C1.5 -9.5, 2.5 -5, 0 0 Z M0 0 C4.5 -3.5, 9 -3.5, 9.3 -1.8 C9.6 -0.1, 5.5 1.8, 0 0 Z M0 0 C4.8 2.6, 6.8 7.3, 5.2 8.4 C3.6 9.5, 0.6 5.8, 0 0 Z M0 0 C-0.6 5.8, -3.6 9.5, -5.2 8.4 C-6.8 7.3, -4.8 2.6, 0 0 Z M0 0 C-5.5 1.8, -9.6 -0.1, -9.3 -1.8 C-9 -3.5, -4.5 -3.5, 0 0 Z'
							fill='#E03546'
						/>
						<Circle
							cx={0}
							cy={0}
							r={2.2}
							fill='#F8D476'
						/>
					</G>
					<Line
						x1={20}
						y1={8}
						x2={20}
						y2={14.5}
						stroke='#E8B84B'
						strokeWidth={0.85}
					/>
					<Path
						d='M 16 14.5 H 24 L 27.5 21 L 24 27.5 H 16 L 12.5 21 Z'
						fill='#DC2E40'
						stroke='#F6CF6E'
						strokeWidth={0.8}
					/>
					<Line
						x1={20}
						y1={14.7}
						x2={20}
						y2={27.3}
						stroke='#F6CF6E'
						strokeWidth={0.75}
					/>
					<Line
						x1={20}
						y1={27.5}
						x2={20}
						y2={36.5}
						stroke='#F0C250'
						strokeWidth={1.2}
						strokeLinecap='round'
					/>
				</Svg>

				{/* 右上角：水墨祥云与盘长中国结 */}
				<Svg
					width={48}
					height={42}
					viewBox='0 0 48 42'
					style={{
						position: 'absolute',
						top: Math.max(topInset - 6, 8),
						right: 12,
						opacity: 0.58,
					}}
				>
					<Path
						d='M 46 6 C 38 1, 28 3, 22 7 C 16 3, 8 5, 4 9'
						fill='none'
						stroke='#E8B84B'
						strokeWidth={1.3}
						strokeLinecap='round'
					/>
					<Line
						x1={26}
						y1={6}
						x2={26}
						y2={12}
						stroke='#E8B84B'
						strokeWidth={0.85}
					/>
					<Path
						d='M 26 12 L 33 19 L 26 26 L 19 19 Z'
						fill='#DC2E40'
						stroke='#F6CF6E'
						strokeWidth={0.8}
					/>
					<Path
						d='M 26 15.2 L 29.8 19 L 26 22.8 L 22.2 19 Z'
						fill='none'
						stroke='#FFF5DC'
						strokeWidth={0.75}
					/>
					<Path
						d='M 26 26 V 35 M 24 26.8 L 22.8 34 M 28 26.8 L 29.2 34'
						stroke='#F0C250'
						strokeWidth={1.15}
						strokeLinecap='round'
					/>
				</Svg>

				{/* 左下角：淡墨远山剪影 + 红梅祥云 */}
				<Svg
					width={72}
					height={32}
					viewBox='0 0 72 32'
					style={{
						position: 'absolute',
						bottom: bottomInset + 8,
						left: 12,
						opacity: 0.44,
					}}
				>
					<Path
						d='M 2 28 C 14 14, 26 16, 36 22 C 46 12, 58 14, 70 28 Z'
						fill='rgba(26, 18, 20, 0.55)'
					/>
					<Path
						d='M 6 20 C 12 15, 20 15, 25 19'
						fill='none'
						stroke='#F6CF6E'
						strokeWidth={1}
						strokeLinecap='round'
					/>
					<G transform='translate(52 13) scale(0.36)'>
						<Path
							d='M0 0 C-2.5 -5, -1.5 -9.5, 0 -9.5 C1.5 -9.5, 2.5 -5, 0 0 Z M0 0 C4.5 -3.5, 9 -3.5, 9.3 -1.8 C9.6 -0.1, 5.5 1.8, 0 0 Z M0 0 C4.8 2.6, 6.8 7.3, 5.2 8.4 C3.6 9.5, 0.6 5.8, 0 0 Z M0 0 C-0.6 5.8, -3.6 9.5, -5.2 8.4 C-6.8 7.3, -4.8 2.6, 0 0 Z M0 0 C-5.5 1.8, -9.6 -0.1, -9.3 -1.8 C-9 -3.5, -4.5 -3.5, 0 0 Z'
							fill='#E03546'
						/>
						<Circle
							cx={0}
							cy={0}
							r={2.2}
							fill='#F8D476'
						/>
					</G>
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
