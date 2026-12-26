import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Circle, G, Line, Path } from 'react-native-svg'

/**
 * 评论区标题旁小巧冬青叶红果与小金铃徽章（零光晕）
 */
export const CommentsTitleHolidayBadge = memo(
	function CommentsTitleHolidayBadge() {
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
 * 评论区顶部细长松枝花环饰边（左右自适应圆润不拉伸，零光晕）
 */
export const CommentsHeaderGarland = memo(function CommentsHeaderGarland() {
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
}

/**
 * 歌词页面克制零光晕角落圣诞挂件装饰（沉浸模式下自动隐藏）
 */
export const LyricsChristmasDecor = memo(function LyricsChristmasDecor({
	splitMode = false,
	topInset,
	bottomInset,
	immersiveMode = false,
}: LyricsChristmasDecorProps) {
	if (immersiveMode) {
		return null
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
