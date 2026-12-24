import * as Clipboard from 'expo-clipboard'
import type { ImageRef } from 'expo-image'
import { useRouter } from 'expo-router'
import { memo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Divider, Icon, Text, TouchableRipple } from 'react-native-paper'
import type { IconSource } from 'react-native-paper/lib/typescript/components/Icon'

import Button from '@/components/common/Button'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { ResumeCard } from '@/features/playlist/resume/ResumeCard'
import type { ResumeCardInfo } from '@/features/playlist/resume/useMultiPageResume'
import toast from '@/utils/toast'

interface PlaylistHeaderProps {
	cover?: string | undefined | ImageRef
	coverIcon?: { name: string; backgroundColor: string; color: string }
	title: string | undefined
	subtitles: string | string[] | undefined // 通常格式： "Author • n Tracks"
	description: string | undefined
	onClickMainButton?: () => void
	mainButtonIcon: IconSource
	linkedPlaylistId?: number
	id: string | number
	mainButtonText?: string
	disableMainButton?: boolean
	mainButtonLoading?: boolean
	secondaryButtonText?: string
	secondaryButtonIcon?: string
	onClickSecondaryButton?: () => void
	disableSecondaryButton?: boolean
	resumeCard?: ResumeCardInfo
	onClickResume?: () => void
	primaryButtonColor?: string
	primaryButtonTextColor?: string
	secondaryButtonContainerColor?: string
	secondaryButtonIconColor?: string
}

/**
 * 可复用的播放列表头部组件。
 */
export const PlaylistHeader = memo(function PlaylistHeader({
	cover,
	coverIcon,
	title,
	subtitles,
	description,
	onClickMainButton,
	mainButtonIcon,
	mainButtonText,
	linkedPlaylistId,
	id,
	primaryButtonColor,
	primaryButtonTextColor,
	secondaryButtonIconColor,
	...props
}: PlaylistHeaderProps) {
	const router = useRouter()
	const [showFullTitle, setShowFullTitle] = useState(false)
	const { resumeCard, onClickResume } = props
	const showResumeCard = !!resumeCard && !!onClickResume
	if (!title) return null

	return (
		<View style={styles.container}>
			{/* 收藏夹信息 */}
			<View style={styles.headerContainer}>
				{coverIcon ? (
					<SquircleView
						style={[
							styles.iconCover,
							{ backgroundColor: coverIcon.backgroundColor },
						]}
						cornerSmoothing={0.6}
					>
						<Icon
							source={coverIcon.name}
							size={56}
							color={coverIcon.color}
						/>
					</SquircleView>
				) : (
					<CoverWithPlaceHolder
						id={id}
						cover={cover}
						title={title}
						size={120}
					/>
				)}
				<View style={styles.headerTextContainer}>
					<TouchableRipple
						onPress={() => setShowFullTitle(!showFullTitle)}
						onLongPress={async () => {
							const result = await Clipboard.setStringAsync(title)
							if (!result) {
								toast.error('复制失败')
							} else {
								toast.success('已复制标题到剪贴板')
							}
						}}
					>
						<Text
							variant='titleLarge'
							style={styles.title}
							numberOfLines={showFullTitle ? undefined : 2}
						>
							{title}
						</Text>
					</TouchableRipple>
					<Text
						variant='bodyMedium'
						numberOfLines={Array.isArray(subtitles) ? subtitles.length : 1}
					>
						{Array.isArray(subtitles) ? subtitles.join('\n') : subtitles}
					</Text>
				</View>
			</View>

			{/* 操作按钮 */}
			<View
				style={[
					styles.actionsContainer,
					{ marginBottom: description || showResumeCard ? 0 : 16 },
				]}
			>
				{linkedPlaylistId ? (
					<Button
						mode='contained'
						icon='arrow-right'
						onPress={() =>
							router.navigate({
								pathname: '/playlist/local/[id]',
								params: { id: linkedPlaylistId.toString() },
							})
						}
						testID='playlist-header-main-button'
						buttonColor={primaryButtonColor}
						textColor={primaryButtonTextColor}
					>
						进入播放列表
					</Button>
				) : (
					onClickMainButton && (
						<Button
							mode='contained'
							icon={mainButtonIcon}
							onPress={onClickMainButton}
							disabled={props.disableMainButton}
							loading={props.mainButtonLoading}
							testID='playlist-header-main-button'
							buttonColor={primaryButtonColor}
							textColor={primaryButtonTextColor}
						>
							{mainButtonText ?? '同步到本地'}
						</Button>
					)
				)}
				{props.secondaryButtonText && props.onClickSecondaryButton && (
					<Button
						mode='outlined'
						icon={props.secondaryButtonIcon}
						onPress={props.onClickSecondaryButton}
						disabled={props.disableSecondaryButton}
						textColor={secondaryButtonIconColor}
					>
						{props.secondaryButtonText}
					</Button>
				)}
			</View>

			{resumeCard && onClickResume && (
				<View
					style={[styles.resumeCard, { marginBottom: description ? 0 : 16 }]}
				>
					<ResumeCard
						info={resumeCard}
						onPress={onClickResume}
						containerColor={props.secondaryButtonContainerColor}
						contentColor={secondaryButtonIconColor}
					/>
				</View>
			)}

			<Text
				variant='bodyMedium'
				style={[styles.description, !!description && styles.descriptionMargin]}
			>
				{description ?? ''}
			</Text>

			<Divider />
		</View>
	)
})

const styles = StyleSheet.create({
	container: {
		position: 'relative',
		flexDirection: 'column',
	},
	headerContainer: {
		flexDirection: 'row',
		padding: 16,
		alignItems: 'center',
	},
	iconCover: {
		width: 120,
		height: 120,
		borderRadius: 120 * 0.22,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	headerTextContainer: {
		marginLeft: 16,
		flex: 1,
		justifyContent: 'center',
	},
	title: {
		fontWeight: 'bold',
	},
	actionsContainer: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		alignItems: 'center',
		justifyContent: 'flex-start',
		marginHorizontal: 16,
	},
	resumeCard: {
		marginTop: 12,
		marginHorizontal: 16,
	},
	description: {
		margin: 0,
	},
	descriptionMargin: {
		margin: 16,
	},
})
