import { NativeLiquidGlassView } from '@bbplayer/orpheus'
import Color from 'color'
import {
	cloneElement,
	forwardRef,
	Fragment,
	isValidElement,
	useCallback,
	useEffect,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from 'react'
import {
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
	type StyleProp,
	type ViewStyle,
} from 'react-native'
import {
	Divider,
	Icon as PaperIcon,
	Surface,
	Text,
	useTheme,
} from 'react-native-paper'
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'

import useAppStore from '@/hooks/stores/useAppStore'

import { resolveSfSymbolToMdi } from './sfSymbols'

export type MenuState = 'on' | 'off' | 'mixed'

export type MenuAttributes = {
	disabled?: boolean
	destructive?: boolean
	hidden?: boolean
	keepsMenuPresented?: boolean
}

export type MenuAction = {
	id?: string
	title: string
	subtitle?: string
	titleColor?: string
	image?: unknown
	imageColor?: string
	state?: MenuState
	attributes?: MenuAttributes
	displayInline?: boolean
	subactions?: MenuAction[]
}

export type NativeActionEvent = {
	nativeEvent: {
		event: string
	}
}

export type MenuComponentRef = {
	show: () => void
}

export type MenuComponentProps = {
	actions: MenuAction[]
	onPressAction?: (event: NativeActionEvent) => void
	onOpenMenu?: () => void
	onCloseMenu?: () => void
	shouldOpenOnLongPress?: boolean
	title?: string
	style?: StyleProp<ViewStyle>
	themeVariant?: 'light' | 'dark'
	isAnchoredToRight?: boolean
	hitSlop?:
		| number
		| { top?: number; left?: number; bottom?: number; right?: number }
	children?: ReactNode
}

type AnchorRect = {
	x: number
	y: number
	width: number
	height: number
}

type TriggerElementProps = {
	onPress?: (...args: unknown[]) => void
	onLongPress?: (...args: unknown[]) => void
	disabled?: boolean
}

const MENU_MIN_WIDTH = 200
const MENU_MAX_WIDTH = 280
const MENU_ITEM_HEIGHT = 46
const SCREEN_MARGIN = 12
const MENU_RADIUS = 18

export const MenuView = forwardRef<MenuComponentRef, MenuComponentProps>(
	function MenuView(
		{
			actions,
			onPressAction,
			onOpenMenu,
			onCloseMenu,
			shouldOpenOnLongPress = false,
			title,
			style,
			themeVariant,
			children,
		},
		ref,
	) {
		const theme = useTheme()
		const { colors } = theme
		const pureWhiteBackground = useAppStore(
			(state) => state.settings.pureWhiteBackground,
		)
		const isDark =
			themeVariant === 'dark'
				? true
				: themeVariant === 'light'
					? false
					: theme.dark
		const { width: screenWidth, height: screenHeight } = useWindowDimensions()
		const anchorRef = useRef<View>(null)
		const pendingActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
			null,
		)
		const [visible, setVisible] = useState(false)
		const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null)
		const [submenuStack, setSubmenuStack] = useState<
			{ title?: string; actions: MenuAction[] }[]
		>([])

		const menuScale = useSharedValue(0.9)
		const menuOpacity = useSharedValue(0)

		useEffect(() => {
			if (visible) {
				menuScale.set(0.9)
				menuOpacity.set(0)
				menuScale.set(
					withSpring(1, {
						damping: 24,
						stiffness: 340,
						mass: 0.78,
					}),
				)
				menuOpacity.set(
					withTiming(1, {
						duration: 140,
						easing: Easing.out(Easing.cubic),
					}),
				)
			} else {
				menuScale.set(0.9)
				menuOpacity.set(0)
			}
		}, [visible, menuOpacity, menuScale])

		const menuAnimatedStyle = useAnimatedStyle(() => ({
			opacity: menuOpacity.value,
			transform: [{ scale: menuScale.value }],
		}))

		useEffect(
			() => () => {
				if (pendingActionTimerRef.current !== null) {
					clearTimeout(pendingActionTimerRef.current)
					pendingActionTimerRef.current = null
				}
			},
			[],
		)

		const currentLevel =
			submenuStack.length > 0
				? submenuStack[submenuStack.length - 1]
				: { title, actions }

		const visibleActions = useMemo(
			() =>
				(currentLevel.actions ?? []).filter(
					(action) => !action.attributes?.hidden,
				),
			[currentLevel.actions],
		)

		const closeMenu = useCallback(() => {
			setVisible(false)
			setSubmenuStack([])
			onCloseMenu?.()
		}, [onCloseMenu])

		const openMenu = useCallback(() => {
			if (!actions || actions.length === 0) return
			onOpenMenu?.()
			setSubmenuStack([])
			setVisible(true)
		}, [actions, onOpenMenu])

		useEffect(() => {
			if (!visible) return
			const node = anchorRef.current
			if (node && typeof node.measureInWindow === 'function') {
				node.measureInWindow((x, y, width, height) => {
					if (
						Number.isFinite(x) &&
						Number.isFinite(y) &&
						(width > 0 || height > 0)
					) {
						setAnchorRect({ x, y, width, height })
					} else {
						setAnchorRect(null)
					}
				})
			} else {
				setAnchorRect(null)
			}
		}, [visible])

		useImperativeHandle(
			ref,
			() => ({
				show: openMenu,
			}),
			[openMenu],
		)

		const handleActionPress = useCallback(
			(action: MenuAction) => {
				if (action.attributes?.disabled) return
				if (
					action.subactions &&
					action.subactions.length > 0 &&
					!action.displayInline
				) {
					setSubmenuStack((prev) => [
						...prev,
						{ title: action.title, actions: action.subactions ?? [] },
					])
					return
				}
				const eventId = action.id ?? action.title
				const keepsPresented = Boolean(action.attributes?.keepsMenuPresented)
				if (!keepsPresented) {
					closeMenu()
					if (pendingActionTimerRef.current !== null) {
						clearTimeout(pendingActionTimerRef.current)
					}
					pendingActionTimerRef.current = setTimeout(() => {
						pendingActionTimerRef.current = null
						onPressAction?.({
							nativeEvent: {
								event: eventId,
							},
						})
					}, 120)
					return
				}
				onPressAction?.({
					nativeEvent: {
						event: eventId,
					},
				})
			},
			[closeMenu, onPressAction],
		)

		const flattenedRows = useMemo(() => {
			const rows: (
				| { kind: 'action'; action: MenuAction; key: string }
				| { kind: 'divider'; key: string }
			)[] = []

			visibleActions.forEach((action, index) => {
				if (
					action.displayInline &&
					action.subactions &&
					action.subactions.length > 0
				) {
					if (rows.length > 0) {
						rows.push({ kind: 'divider', key: `div-before-${index}` })
					}
					action.subactions
						.filter((sub) => !sub.attributes?.hidden)
						.forEach((sub, subIdx) => {
							rows.push({
								kind: 'action',
								action: sub,
								key: `${sub.id ?? sub.title}-${index}-${subIdx}`,
							})
						})
					if (index < visibleActions.length - 1) {
						rows.push({ kind: 'divider', key: `div-after-${index}` })
					}
				} else {
					rows.push({
						kind: 'action',
						action,
						key: `${action.id ?? action.title}-${index}`,
					})
				}
			})

			return rows
		}, [visibleActions])

		const estimatedHeight = Math.min(
			screenHeight - SCREEN_MARGIN * 4,
			(currentLevel.title || submenuStack.length > 0 ? 40 : 0) +
				flattenedRows.length * MENU_ITEM_HEIGHT +
				16,
		)
		const menuWidth = Math.min(MENU_MAX_WIDTH, screenWidth - SCREEN_MARGIN * 2)

		const positionStyle = useMemo<ViewStyle>(() => {
			if (!anchorRect) {
				return {
					top: Math.max(SCREEN_MARGIN, (screenHeight - estimatedHeight) / 2),
					left: Math.max(SCREEN_MARGIN, (screenWidth - menuWidth) / 2),
				}
			}

			let left = anchorRect.x + anchorRect.width - menuWidth
			if (left < SCREEN_MARGIN) {
				left = anchorRect.x
			}
			left = Math.max(
				SCREEN_MARGIN,
				Math.min(left, screenWidth - menuWidth - SCREEN_MARGIN),
			)

			let top = anchorRect.y + anchorRect.height + 6
			if (top + estimatedHeight > screenHeight - SCREEN_MARGIN) {
				top = Math.max(SCREEN_MARGIN, anchorRect.y - estimatedHeight - 6)
			}

			return { top, left }
		}, [anchorRect, estimatedHeight, menuWidth, screenHeight, screenWidth])

		const triggerNode = isValidElement<TriggerElementProps>(children) ? (
			shouldOpenOnLongPress ? (
				cloneElement(children, {
					onLongPress: (...args: unknown[]) => {
						children.props.onLongPress?.(...args)
						if (!children.props.disabled) openMenu()
					},
				})
			) : (
				cloneElement(children, {
					onPress: (...args: unknown[]) => {
						children.props.onPress?.(...args)
						if (!children.props.disabled) openMenu()
					},
				})
			)
		) : (
			<Pressable
				onPress={shouldOpenOnLongPress ? undefined : openMenu}
				onLongPress={shouldOpenOnLongPress ? openMenu : undefined}
			>
				{children}
			</Pressable>
		)

		const menuTintColor = isDark
			? Color(colors.elevation.level3).alpha(0.56).rgb().string()
			: Color(colors.elevation.level1).alpha(0.62).rgb().string()
		const dividerColor = isDark
			? 'rgba(255, 255, 255, 0.12)'
			: 'rgba(0, 0, 0, 0.08)'
		const pressedBgColor = isDark
			? 'rgba(255, 255, 255, 0.12)'
			: 'rgba(0, 0, 0, 0.07)'

		const menuInnerContent = (
			<>
				{submenuStack.length > 0 ? (
					<>
						<Pressable
							onPress={() => setSubmenuStack((prev) => prev.slice(0, -1))}
							style={styles.headerRow}
						>
							<Text
								variant='labelMedium'
								style={{ color: colors.primary }}
								numberOfLines={1}
							>
								‹ {currentLevel.title || '返回'}
							</Text>
						</Pressable>
						<Divider style={{ backgroundColor: dividerColor }} />
					</>
				) : currentLevel.title ? (
					<>
						<View style={styles.headerRow}>
							<Text
								variant='labelMedium'
								style={{ color: colors.onSurfaceVariant }}
								numberOfLines={1}
							>
								{currentLevel.title}
							</Text>
						</View>
						<Divider style={{ backgroundColor: dividerColor }} />
					</>
				) : null}
				<ScrollView bounces={false}>
					{flattenedRows.map((row) => {
						if (row.kind === 'divider') {
							return (
								<Divider
									key={row.key}
									style={{
										backgroundColor: dividerColor,
										marginHorizontal: 10,
									}}
								/>
							)
						}
						const { action } = row
						const isDisabled = Boolean(action.attributes?.disabled)
						const isDestructive = Boolean(action.attributes?.destructive)
						const isChecked = action.state === 'on'
						const hasSubmenu = Boolean(
							action.subactions &&
							action.subactions.length > 0 &&
							!action.displayInline,
						)
						const iconName = resolveSfSymbolToMdi(action.image)
						const textColor = isDisabled
							? colors.onSurfaceDisabled
							: isDestructive
								? colors.error
								: (action.titleColor ?? colors.onSurface)
						const iconColor = isDisabled
							? colors.onSurfaceDisabled
							: isDestructive
								? colors.error
								: (action.imageColor ?? textColor)

						return (
							<Fragment key={row.key}>
								<Pressable
									disabled={isDisabled}
									onPress={() => handleActionPress(action)}
									style={({ pressed }) => [
										styles.menuItem,
										pressed && {
											backgroundColor: pressedBgColor,
										},
									]}
								>
									{isChecked ? (
										<View style={styles.leadingIcon}>
											<PaperIcon
												source='check'
												size={18}
												color={colors.primary}
											/>
										</View>
									) : iconName ? (
										<View style={styles.leadingIcon}>
											<PaperIcon
												source={iconName}
												size={18}
												color={iconColor}
											/>
										</View>
									) : null}
									<View style={styles.menuItemTextContainer}>
										<Text
											variant='bodyMedium'
											style={{ color: textColor }}
											numberOfLines={1}
										>
											{action.title}
										</Text>
										{action.subtitle ? (
											<Text
												variant='bodySmall'
												style={{ color: colors.onSurfaceVariant }}
												numberOfLines={1}
											>
												{action.subtitle}
											</Text>
										) : null}
									</View>
									{hasSubmenu ? (
										<PaperIcon
											source='chevron-right'
											size={18}
											color={colors.onSurfaceVariant}
										/>
									) : null}
								</Pressable>
							</Fragment>
						)
					})}
				</ScrollView>
			</>
		)

		return (
			<View
				ref={anchorRef}
				collapsable={false}
				style={style}
			>
				{triggerNode}
				{visible ? (
					<Modal
						transparent
						visible={visible}
						presentationStyle='overFullScreen'
						animationType='none'
						statusBarTranslucent
						onRequestClose={closeMenu}
					>
						<View style={styles.modalRoot}>
							<Pressable
								style={StyleSheet.absoluteFill}
								onPress={closeMenu}
							/>
							<Animated.View
								style={[
									styles.menuPositioner,
									{
										width: menuWidth,
										minWidth: MENU_MIN_WIDTH,
										maxHeight: screenHeight - SCREEN_MARGIN * 4,
									},
									positionStyle,
									menuAnimatedStyle,
								]}
							>
								{pureWhiteBackground ? (
									<Surface
										elevation={4}
										style={[
											styles.menuSurface,
											{
												backgroundColor: colors.background,
												borderWidth: 1,
												borderColor: colors.outlineVariant,
											},
										]}
									>
										{menuInnerContent}
									</Surface>
								) : (
									<NativeLiquidGlassView
										glassStyle='menu'
										cornerRadius={MENU_RADIUS}
										isDark={isDark}
										blurRadius={12}
										tintColor={menuTintColor}
										refractionEnabled
										shadowEnabled
										style={styles.menuGlass}
									>
										<View style={styles.menuInner}>{menuInnerContent}</View>
									</NativeLiquidGlassView>
								)}
							</Animated.View>
						</View>
					</Modal>
				) : null}
			</View>
		)
	},
)

export default MenuView

const styles = StyleSheet.create({
	modalRoot: {
		flex: 1,
		backgroundColor: 'rgba(0, 0, 0, 0.06)',
	},
	menuPositioner: {
		position: 'absolute',
	},
	menuSurface: {
		borderRadius: MENU_RADIUS,
		overflow: 'hidden',
		paddingVertical: 6,
	},
	menuGlass: {
		borderRadius: MENU_RADIUS,
	},
	menuInner: {
		paddingVertical: 6,
	},
	headerRow: {
		paddingHorizontal: 14,
		paddingVertical: 10,
	},
	menuItem: {
		flexDirection: 'row',
		alignItems: 'center',
		marginHorizontal: 6,
		paddingHorizontal: 10,
		borderRadius: 12,
		minHeight: MENU_ITEM_HEIGHT,
		paddingVertical: 8,
	},
	leadingIcon: {
		marginRight: 12,
		width: 20,
		alignItems: 'center',
	},
	menuItemTextContainer: {
		flex: 1,
	},
})
