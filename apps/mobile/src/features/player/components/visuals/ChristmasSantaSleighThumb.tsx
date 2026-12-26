import { memo } from 'react'
import Svg, {
	Circle,
	Defs,
	Ellipse,
	LinearGradient,
	Path,
	RadialGradient,
	Stop,
} from 'react-native-svg'

const THUMB_WIDTH = 40
const THUMB_HEIGHT = 26

const ChristmasSantaSleighThumb = memo(function ChristmasSantaSleighThumb() {
	return (
		<Svg
			width={THUMB_WIDTH}
			height={THUMB_HEIGHT}
			viewBox='0 0 44 28'
		>
			<Defs>
				<RadialGradient
					id='santaSleighGlow'
					cx='50%'
					cy='50%'
					r='50%'
				>
					<Stop
						offset='0%'
						stopColor='#FFE7A8'
						stopOpacity='0.55'
					/>
					<Stop
						offset='55%'
						stopColor='#FFD67A'
						stopOpacity='0.18'
					/>
					<Stop
						offset='100%'
						stopColor='#FFD67A'
						stopOpacity='0'
					/>
				</RadialGradient>
				<LinearGradient
					id='sleighGold'
					x1='0%'
					y1='0%'
					x2='100%'
					y2='100%'
				>
					<Stop
						offset='0%'
						stopColor='#FFF4D4'
					/>
					<Stop
						offset='50%'
						stopColor='#E7BE70'
					/>
					<Stop
						offset='100%'
						stopColor='#B98338'
					/>
				</LinearGradient>
				<LinearGradient
					id='sleighRed'
					x1='0%'
					y1='0%'
					x2='0%'
					y2='100%'
				>
					<Stop
						offset='0%'
						stopColor='#E04545'
					/>
					<Stop
						offset='100%'
						stopColor='#A81F26'
					/>
				</LinearGradient>
			</Defs>

			<Ellipse
				cx={22}
				cy={15}
				rx={21}
				ry={12}
				fill='url(#santaSleighGlow)'
			/>

			{/* 驯鹿缰绳 */}
			<Path
				d='M15.5 13 Q21 15.6 27.5 12.6'
				stroke='#F6DFB0'
				strokeWidth={0.9}
				strokeLinecap='round'
				fill='none'
			/>

			{/* 礼物袋 */}
			<Path
				d='M4.8 14.2 C3.8 11.4 6.2 9.4 8.6 10.6 C9.6 11.1 9.8 13.4 9.5 14.6 Z'
				fill='#2F7A4D'
				stroke='#F0CF89'
				strokeWidth={0.6}
			/>
			<Circle
				cx={6.7}
				cy={10.2}
				r={0.9}
				fill='#F5D89B'
			/>

			{/* 圣诞老人 */}
			<Path
				d='M9.6 15.2 C9.6 12.2 10.9 10.9 12.6 10.9 C14.3 10.9 15.4 12.2 15.5 15.2 Z'
				fill='url(#sleighRed)'
			/>
			<Circle
				cx={12.8}
				cy={9.4}
				r={2.15}
				fill='#FAD7B8'
			/>
			{/* 白色胡须 */}
			<Path
				d='M11.6 10.1 C12.4 11.9 14.8 11.9 15.0 10.0 C14.2 10.5 12.6 10.5 11.6 10.1 Z'
				fill='#FFF9F0'
			/>
			{/* 圣诞帽 */}
			<Path
				d='M10.5 8.5 C10.7 6.1 13.3 5.2 15.0 6.5 L14.4 8.5 Z'
				fill='#D62E35'
			/>
			<Path
				d='M10.2 8.5 L14.8 8.5'
				stroke='#FFFDF8'
				strokeWidth={1.35}
				strokeLinecap='round'
			/>
			<Circle
				cx={9.9}
				cy={7.1}
				r={1.0}
				fill='#FFFDF8'
			/>

			{/* 雪橇主体与金色冰刀滑轨 */}
			<Path
				d='M4.2 14.0 L17.4 14.0 C18.5 14.0 19.2 15.0 18.8 16.2 L17.8 18.4 C17.4 19.3 16.6 19.8 15.6 19.8 L6.2 19.8 C4.9 19.8 4.0 18.8 4.0 17.5 Z'
				fill='url(#sleighRed)'
				stroke='url(#sleighGold)'
				strokeWidth={0.95}
				strokeLinejoin='round'
			/>
			<Path
				d='M4.3 14.5 L17.7 14.5'
				stroke='#FFF1CA'
				strokeWidth={0.8}
				strokeLinecap='round'
				opacity={0.72}
			/>
			<Path
				d='M3.2 21.8 L16.9 21.8 C19.1 21.8 20.5 20.5 20.7 18.7'
				stroke='url(#sleighGold)'
				strokeWidth={1.35}
				strokeLinecap='round'
				fill='none'
			/>
			<Path
				d='M6.6 19.8 L6.6 21.8 M14.8 19.8 L14.8 21.8'
				stroke='url(#sleighGold)'
				strokeWidth={1.15}
				strokeLinecap='round'
			/>

			{/* 跃起驯鹿（鲁道夫） */}
			{/* 鹿角 */}
			<Path
				d='M33.8 8.3 L32.2 4.6 M33.0 6.4 L31.2 6.0 M34.9 8.2 L36.0 4.3 M35.5 6.3 L37.3 5.8'
				stroke='#F2CA7A'
				strokeWidth={1.0}
				strokeLinecap='round'
				fill='none'
			/>
			{/* 跃起前蹄与后蹄 */}
			<Path
				d='M26.5 16.5 L24.2 20.4 L22.9 21.5 M28.0 17.0 L27.3 21.3 L28.4 22.0 M33.8 16.2 L36.4 18.8 L38.6 18.4 M32.6 17.1 L34.6 20.6 L36.8 21.1'
				stroke='#8A522B'
				strokeWidth={1.55}
				strokeLinecap='round'
				strokeLinejoin='round'
				fill='none'
			/>
			{/* 尾巴 */}
			<Path
				d='M25.6 14.3 L24.2 13.0'
				stroke='#F6E4C5'
				strokeWidth={1.3}
				strokeLinecap='round'
			/>
			{/* 躯干、颈部与头部 */}
			<Path
				d='M25.6 14.8 C25.6 13.2 27.6 12.6 30.8 13.1 C32.4 13.3 33.4 12.2 33.8 10.6 L34.6 8.8 C35.1 8.1 36.2 8.2 37.3 8.8 L39.2 9.8 C39.7 10.1 39.7 10.9 39.0 11.2 L36.6 11.8 C35.6 12.0 35.2 12.7 35.0 14.0 C34.8 16.0 33.4 17.2 30.8 17.2 C27.8 17.2 25.6 16.5 25.6 14.8 Z'
				fill='#9C6238'
				stroke='#E8C57B'
				strokeWidth={0.55}
			/>
			{/* 红色项圈与金铃铛 */}
			<Path
				d='M32.8 12.1 L35.1 13.2'
				stroke='#D62E35'
				strokeWidth={1.35}
				strokeLinecap='round'
			/>
			<Circle
				cx={34.4}
				cy={13.5}
				r={0.95}
				fill='#FFE69B'
			/>
			{/* 眼睛与发光红鼻子 */}
			<Circle
				cx={36.3}
				cy={9.7}
				r={0.55}
				fill='#2B180E'
			/>
			<Circle
				cx={39.4}
				cy={10.4}
				r={2.1}
				fill='#FF9E9E'
				opacity={0.42}
			/>
			<Circle
				cx={39.4}
				cy={10.4}
				r={1.1}
				fill='#FF5454'
			/>
		</Svg>
	)
})

export default ChristmasSantaSleighThumb
