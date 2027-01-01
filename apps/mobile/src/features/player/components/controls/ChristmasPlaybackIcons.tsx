import { memo } from 'react'
import Svg, {
	Circle,
	ClipPath,
	Defs,
	G,
	Line,
	Path,
	Rect,
} from 'react-native-svg'

interface SkipIconProps {
	size: number
}

interface PlayPauseIconProps {
	size: number
	isPlaying: boolean
}

/**
 * 圣诞主题上一首图标：糖果拐杖竖条 + 暖象牙白圆角左向三角（无外发光）
 */
export const ChristmasPrevIcon = memo(function ChristmasPrevIcon({
	size,
}: SkipIconProps) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 36 36'
			pointerEvents='none'
		>
			<Defs>
				<ClipPath id='prevCandyClip'>
					<Path d='M 9.6 25.5 V 12.2 C 9.6 9.3 13.8 9.3 13.8 12.2' />
				</ClipPath>
			</Defs>
			{/* 糖果拐杖竖杆 */}
			<Path
				d='M 9.6 25.5 V 12.2 C 9.6 9.3 13.8 9.3 13.8 12.2'
				fill='none'
				stroke='#FFF7EA'
				strokeWidth={3.1}
				strokeLinecap='round'
			/>
			<G clipPath='url(#prevCandyClip)'>
				<Line
					x1={7}
					y1={14.5}
					x2={14}
					y2={9.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
				<Line
					x1={7}
					y1={19.5}
					x2={14}
					y2={14.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
				<Line
					x1={7}
					y1={24.5}
					x2={14}
					y2={19.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
				<Line
					x1={7}
					y1={28.5}
					x2={14}
					y2={23.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
			</G>
			{/* 左向暖象牙白圆角三角 */}
			<Path
				d='M 27.2 10.6 C 27.2 9.4 25.9 8.7 24.9 9.3 L 15.1 16.5 C 14.3 17.1 14.3 18.9 15.1 19.5 L 24.9 26.7 C 25.9 27.3 27.2 26.6 27.2 25.4 Z'
				fill='#FFF4DE'
				stroke='#E2B969'
				strokeWidth={0.9}
				strokeLinejoin='round'
			/>
		</Svg>
	)
})

/**
 * 圣诞主题下一首图标：右向暖象牙白圆角三角 + 糖果拐杖竖条（无外发光）
 */
export const ChristmasNextIcon = memo(function ChristmasNextIcon({
	size,
}: SkipIconProps) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 36 36'
			pointerEvents='none'
		>
			<Defs>
				<ClipPath id='nextCandyClip'>
					<Path d='M 26.4 25.5 V 12.2 C 26.4 9.3 22.2 9.3 22.2 12.2' />
				</ClipPath>
			</Defs>
			{/* 右向暖象牙白圆角三角 */}
			<Path
				d='M 8.8 10.6 C 8.8 9.4 10.1 8.7 11.1 9.3 L 20.9 16.5 C 21.7 17.1 21.7 18.9 20.9 19.5 L 11.1 26.7 C 10.1 27.3 8.8 26.6 8.8 25.4 Z'
				fill='#FFF4DE'
				stroke='#E2B969'
				strokeWidth={0.9}
				strokeLinejoin='round'
			/>
			{/* 糖果拐杖竖杆 */}
			<Path
				d='M 26.4 25.5 V 12.2 C 26.4 9.3 22.2 9.3 22.2 12.2'
				fill='none'
				stroke='#FFF7EA'
				strokeWidth={3.1}
				strokeLinecap='round'
			/>
			<G clipPath='url(#nextCandyClip)'>
				<Line
					x1={22}
					y1={14.5}
					x2={29}
					y2={9.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
				<Line
					x1={22}
					y1={19.5}
					x2={29}
					y2={14.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
				<Line
					x1={22}
					y1={24.5}
					x2={29}
					y2={19.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
				<Line
					x1={22}
					y1={28.5}
					x2={29}
					y2={23.2}
					stroke='#D93848'
					strokeWidth={1.7}
				/>
			</G>
		</Svg>
	)
})

/**
 * 圣诞主题播放/暂停图标：松针绿与香槟金花环圆框 + 顶部冬青红果装饰 + 中心糖果条纹暂停 / 暖白播放三角（零光晕）
 */
export const ChristmasPlayPauseIcon = memo(function ChristmasPlayPauseIcon({
	size,
	isPlaying,
}: PlayPauseIconProps) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 64 64'
			pointerEvents='none'
		>
			<Defs>
				<ClipPath id='pauseBarLeftClip'>
					<Rect
						x={22.2}
						y={22}
						width={6.8}
						height={20}
						rx={3.4}
					/>
				</ClipPath>
				<ClipPath id='pauseBarRightClip'>
					<Rect
						x={35}
						y={22}
						width={6.8}
						height={20}
						rx={3.4}
					/>
				</ClipPath>
			</Defs>

			{/* 细松针绿外圈与香槟金花环圆框（无任何外发光） */}
			<Circle
				cx={32}
				cy={32}
				r={24.5}
				fill='rgba(46, 125, 79, 0.14)'
				stroke='#2E7D4F'
				strokeWidth={2.4}
				strokeOpacity={0.78}
			/>
			<Circle
				cx={32}
				cy={32}
				r={21.6}
				fill='none'
				stroke='#E4BC6E'
				strokeWidth={1.7}
			/>

			{/* 顶部 12 点冬青叶 + 三颗红果装饰 */}
			<G>
				<Path
					d='M 32 9.2 C 28.4 5.5 22.8 6.4 20.5 10.6 C 24.4 10.5 28.1 11.4 31.6 10.3 Z'
					fill='#2E7D4F'
					stroke='#53A874'
					strokeWidth={0.5}
				/>
				<Path
					d='M 32 9.2 C 35.6 5.5 41.2 6.4 43.5 10.6 C 39.6 10.5 35.9 11.4 32.4 10.3 Z'
					fill='#3B9661'
					stroke='#64BC86'
					strokeWidth={0.5}
				/>
				<Circle
					cx={32}
					cy={9.8}
					r={2.5}
					fill='#D93848'
				/>
				<Circle
					cx={29.4}
					cy={11.1}
					r={2.1}
					fill='#C72C3C'
				/>
				<Circle
					cx={34.6}
					cy={11.1}
					r={2.1}
					fill='#C72C3C'
				/>
				<Circle
					cx={31.4}
					cy={9.1}
					r={0.65}
					fill='#FFD5D9'
				/>
			</G>

			{isPlaying ? (
				<G>
					<Rect
						x={22.2}
						y={22}
						width={6.8}
						height={20}
						rx={3.4}
						fill='#FFF7EA'
					/>
					<G clipPath='url(#pauseBarLeftClip)'>
						<Line
							x1={20}
							y1={28.5}
							x2={31}
							y2={21.5}
							stroke='#D93848'
							strokeWidth={2.5}
						/>
						<Line
							x1={20}
							y1={36.5}
							x2={31}
							y2={29.5}
							stroke='#D93848'
							strokeWidth={2.5}
						/>
						<Line
							x1={20}
							y1={44.5}
							x2={31}
							y2={37.5}
							stroke='#D93848'
							strokeWidth={2.5}
						/>
					</G>
					<Rect
						x={35}
						y={22}
						width={6.8}
						height={20}
						rx={3.4}
						fill='#FFF7EA'
					/>
					<G clipPath='url(#pauseBarRightClip)'>
						<Line
							x1={32.8}
							y1={28.5}
							x2={43.8}
							y2={21.5}
							stroke='#D93848'
							strokeWidth={2.5}
						/>
						<Line
							x1={32.8}
							y1={36.5}
							x2={43.8}
							y2={29.5}
							stroke='#D93848'
							strokeWidth={2.5}
						/>
						<Line
							x1={32.8}
							y1={44.5}
							x2={43.8}
							y2={37.5}
							stroke='#D93848'
							strokeWidth={2.5}
						/>
					</G>
				</G>
			) : (
				<Path
					d='M 25.5 22.2 C 25.5 20.6 27.3 19.6 28.7 20.4 L 44.3 30.2 C 45.6 31 45.6 33 44.3 33.8 L 28.7 43.6 C 27.3 44.4 25.5 43.4 25.5 41.8 Z'
					fill='#FFF7EA'
					stroke='#E4BC6E'
					strokeWidth={1.1}
					strokeLinejoin='round'
				/>
			)}
		</Svg>
	)
})

/**
 * 元旦主题上一首图标：朱砂绯红镶金竖柱 + 暖玉象牙白圆角左向三角（零光晕）
 */
export const NewYearPrevIcon = memo(function NewYearPrevIcon({
	size,
}: SkipIconProps) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 36 36'
			pointerEvents='none'
		>
			<Rect
				x={8.6}
				y={9.4}
				width={4.2}
				height={17.2}
				rx={2.1}
				fill='#D93242'
				stroke='#F4C96B'
				strokeWidth={1}
			/>
			<Circle
				cx={10.7}
				cy={7.6}
				r={1.35}
				fill='#F8D980'
			/>
			<Path
				d='M 27.4 10.6 C 27.4 9.4 26.1 8.7 25.1 9.3 L 15.3 16.5 C 14.5 17.1 14.5 18.9 15.3 19.5 L 25.1 26.7 C 26.1 27.3 27.4 26.6 27.4 25.4 Z'
				fill='#FFF7E6'
				stroke='#F0C160'
				strokeWidth={0.95}
				strokeLinejoin='round'
			/>
		</Svg>
	)
})

/**
 * 元旦主题下一首图标：暖玉象牙白圆角右向三角 + 朱砂绯红镶金竖柱（零光晕）
 */
export const NewYearNextIcon = memo(function NewYearNextIcon({
	size,
}: SkipIconProps) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 36 36'
			pointerEvents='none'
		>
			<Path
				d='M 8.6 10.6 C 8.6 9.4 9.9 8.7 10.9 9.3 L 20.7 16.5 C 21.5 17.1 21.5 18.9 20.7 19.5 L 10.9 26.7 C 9.9 27.3 8.6 26.6 8.6 25.4 Z'
				fill='#FFF7E6'
				stroke='#F0C160'
				strokeWidth={0.95}
				strokeLinejoin='round'
			/>
			<Rect
				x={23.2}
				y={9.4}
				width={4.2}
				height={17.2}
				rx={2.1}
				fill='#D93242'
				stroke='#F4C96B'
				strokeWidth={1}
			/>
			<Circle
				cx={25.3}
				cy={7.6}
				r={1.35}
				fill='#F8D980'
			/>
		</Svg>
	)
})

/**
 * 元旦主题播放/暂停图标：朱砂红双环玉璧圆框 + 顶部迷你金结与四芒星 + 暖玉象牙白符号（零光晕）
 */
export const NewYearPlayPauseIcon = memo(function NewYearPlayPauseIcon({
	size,
	isPlaying,
}: PlayPauseIconProps) {
	return (
		<Svg
			width={size}
			height={size}
			viewBox='0 0 64 64'
			pointerEvents='none'
		>
			{/* 外圈朱砂绯红与内圈流金细环（无外发光） */}
			<Circle
				cx={32}
				cy={32}
				r={24.5}
				fill='rgba(201, 42, 56, 0.16)'
				stroke='#C92A38'
				strokeWidth={2.4}
				strokeOpacity={0.85}
			/>
			<Circle
				cx={32}
				cy={32}
				r={21.6}
				fill='none'
				stroke='#F2C360'
				strokeWidth={1.65}
			/>
			{/* 顶部 12 点迷你祥云红菱结与金星 */}
			<G>
				<Path
					d='M32 6.8 L35.2 10 L32 13.2 L28.8 10 Z'
					fill='#D93242'
					stroke='#F8D980'
					strokeWidth={0.85}
				/>
				<Circle
					cx={32}
					cy={10}
					r={1.2}
					fill='#FFF7E6'
				/>
				<Path
					d='M26.2 10.6 L27.2 11.4 L26.2 12.2 L25.2 11.4 Z M37.8 10.6 L38.8 11.4 L37.8 12.2 L36.8 11.4 Z'
					fill='#F8D980'
				/>
			</G>
			{isPlaying ? (
				<G>
					<Rect
						x={22.2}
						y={22}
						width={6.8}
						height={20}
						rx={3.4}
						fill='#FFF7E6'
						stroke='#F0BE58'
						strokeWidth={1}
					/>
					<Rect
						x={35}
						y={22}
						width={6.8}
						height={20}
						rx={3.4}
						fill='#FFF7E6'
						stroke='#F0BE58'
						strokeWidth={1}
					/>
					<Rect
						x={24.1}
						y={26}
						width={3}
						height={12}
						rx={1.5}
						fill='#D93242'
					/>
					<Rect
						x={36.9}
						y={26}
						width={3}
						height={12}
						rx={1.5}
						fill='#D93242'
					/>
				</G>
			) : (
				<Path
					d='M 25.5 22.2 C 25.5 20.6 27.3 19.6 28.7 20.4 L 44.3 30.2 C 45.6 31 45.6 33 44.3 33.8 L 28.7 43.6 C 27.3 44.4 25.5 43.4 25.5 41.8 Z'
					fill='#FFF7E6'
					stroke='#F2C360'
					strokeWidth={1.15}
					strokeLinejoin='round'
				/>
			)}
		</Svg>
	)
})
