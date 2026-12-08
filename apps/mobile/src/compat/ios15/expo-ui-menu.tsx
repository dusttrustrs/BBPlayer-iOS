import {
	measureViewInWindow,
	NativeLiquidGlassView,
	type LiquidGlassAnchorMeasurement,
} from '@bbplayer/orpheus'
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
	findNodeHandle,
	Modal,
	Pressable,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
	type LayoutChangeEvent,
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
	cancelAnimation,
	Easing,
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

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
} & Partial<
	Pick<
		LiquidGlassAnchorMeasurement,
		| 'boundsX'
		| 'boundsY'
		| 'boundsWidth'
		| 'boundsHeight'
		| 'windowWidth'
		| 'windowHeight'
	>
>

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

type FlattenedMenuRow =
	| { kind: 'action'; action: MenuAction; key: string }
	| { kind: 'divider'; key: string }

function flattenMenuRows(visibleActions: MenuAction[]): FlattenedMenuRow[] {
	const rows: FlattenedMenuRow[] = []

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
}

function estimateMenuHeight(
	hasHeader: boolean,
	rowCount: number,
	maxHeight: number,
): number {
	return Math.min(
		maxHeight,
		(hasHeader ? 40 : 0) + rowCount * MENU_ITEM_HEIGHT + 16,
	)
}

function computeMenuLayout(
	anchorRect: AnchorRect | null,
	hasHeader: boolean,
	rowCount: number,
	screenWidth: number,
	screenHeight: number,
	measuredHeight: number | null,
) {
	const container =
		anchorRect &&
		typeof anchorRect.boundsX === 'number' &&
		Number.isFinite(anchorRect.boundsX) &&
		typeof anchorRect.boundsY === 'number' &&
		Number.isFinite(anchorRect.boundsY) &&
		typeof anchorRect.boundsWidth === 'number' &&
		Number.isFinite(anchorRect.boundsWidth) &&
		anchorRect.boundsWidth > 0 &&
		typeof anchorRect.boundsHeight === 'number' &&
		Number.isFinite(anchorRect.boundsHeight) &&
		anchorRect.boundsHeight > 0
			? {
					x: anchorRect.boundsX,
					y: anchorRect.boundsY,
					width: anchorRect.boundsWidth,
					height: anchorRect.boundsHeight,
				}
			: {
					x: 0,
					y: 0,
					width: screenWidth,
					height: screenHeight,
				}

	const containerMargin = SCREEN_MARGIN
	const containerLeft = container.x
	const containerTop = container.y
	const containerRight = container.x + container.width
	const containerBottom = container.y + container.height

	const effectiveMenuWidth = Math.min(
		MENU_MAX_WIDTH,
		Math.max(MENU_MIN_WIDTH, container.width - containerMargin * 2),
	)
	const effectiveMaxHeight = Math.max(
		120,
		container.height - containerMargin * 2,
	)
	const estimatedHeight = estimateMenuHeight(
		hasHeader,
		rowCount,
		effectiveMaxHeight,
	)
	const originHeight = Math.min(
		effectiveMaxHeight,
		measuredHeight ?? estimatedHeight,
	)

	if (!anchorRect) {
		const top = Math.max(
			containerTop + containerMargin,
			containerTop + (container.height - estimatedHeight) / 2,
		)
		const left = Math.max(
			containerLeft + containerMargin,
			containerLeft + (container.width - effectiveMenuWidth) / 2,
		)
		return {
			top,
			left,
			width: effectiveMenuWidth,
			maxHeight: effectiveMaxHeight,
			dx: 0,
			dy: 0,
		}
	}

	let left = anchorRect.x + anchorRect.width - effectiveMenuWidth
	if (left < containerLeft + containerMargin) {
		left = anchorRect.x
	}
	left = Math.max(
		containerLeft + containerMargin,
		Math.min(left, containerRight - effectiveMenuWidth - containerMargin),
	)

	let top = anchorRect.y + anchorRect.height + 6
	if (top + estimatedHeight > containerBottom - containerMargin) {
		const aboveTop = anchorRect.y - estimatedHeight - 6
		if (aboveTop >= containerTop + containerMargin) {
			top = aboveTop
		} else {
			top = Math.max(
				containerTop + containerMargin,
				containerBottom - estimatedHeight - containerMargin,
			)
		}
	}
	top = Math.max(containerTop + containerMargin, top)

	const anchorCenterX = anchorRect.x + anchorRect.width / 2
	const anchorCenterY = anchorRect.y + anchorRect.height / 2
	const menuCenterX = left + effectiveMenuWidth / 2
	const menuCenterY = top + originHeight / 2
	const dx = anchorCenterX - menuCenterX
	const dy = anchorCenterY - menuCenterY

	return {
		top,
		left,
		width: effectiveMenuWidth,
		maxHeight: effectiveMaxHeight,
		dx,
		dy,
	}
}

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
		const layoutContextRef = useRef({ screenWidth, screenHeight, title })
		useEffect(() => {
			layoutContextRef.current = { screenWidth, screenHeight, title }
		}, [screenWidth, screenHeight, title])
		const anchorRef = useRef<View>(null)
		const pendingActionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
			null,
		)
		const closeFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
			null,
		)
		const isClosingRef = useRef(false)
		const isMountedRef = useRef(false)
		const lastHandledOpenSeqRef = useRef(0)
		const pendingEventIdRef = useRef<string | null>(null)
		const [mounted, setMounted] = useState(false)
		const [openRequestSeq, setOpenRequestSeq] = useState(0)
		const [openSeq, setOpenSeq] = useState(0)
		const [isClosing, setIsClosing] = useState(false)
		const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null)
		const [measuredMenuHeight, setMeasuredMenuHeight] = useState<number | null>(
			null,
		)
		const [submenuStack, setSubmenuStack] = useState<
			{ title?: string; actions: MenuAction[] }[]
		>([])

		const progress = useSharedValue(0)
		const originOffsetX = useSharedValue(0)
		const originOffsetY = useSharedValue(0)
		const submenuPulse = useSharedValue(1)

		const backdropAnimatedStyle = useAnimatedStyle(() => ({
			opacity: interpolate(progress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
		}))

		const menuAnimatedStyle = useAnimatedStyle(() => {
			const p = progress.value
			const scale = interpolate(p, [0, 1], [0.08, 1]) * submenuPulse.value
			const t = 1 - p
			const tx = originOffsetX.value * t
			const ty = originOffsetY.value * t
			const opacity = interpolate(
				p,
				[0, 0.22, 1],
				[0, 1, 1],
				Extrapolation.CLAMP,
			)
			return {
				opacity,
				transform: [{ translateX: tx }, { translateY: ty }, { scale }],
			}
		})

		const contentAnimatedStyle = useAnimatedStyle(() => ({
			opacity: interpolate(
				progress.value,
				[0, 0.22, 0.72, 1],
				[0, 0, 1, 1],
				Extrapolation.CLAMP,
			),
		}))

		useEffect(
			() => () => {
				if (pendingActionTimerRef.current !== null) {
					clearTimeout(pendingActionTimerRef.current)
					pendingActionTimerRef.current = null
				}
				if (closeFallbackTimerRef.current !== null) {
					clearTimeout(closeFallbackTimerRef.current)
					closeFallbackTimerRef.current = null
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

		const finishClose = useCallback(() => {
			if (closeFallbackTimerRef.current !== null) {
				clearTimeout(closeFallbackTimerRef.current)
				closeFallbackTimerRef.current = null
			}
			if (!isClosingRef.current) return
			isClosingRef.current = false
			isMountedRef.current = false
			setIsClosing(false)
			setMounted(false)
			setMeasuredMenuHeight(null)
			setSubmenuStack([])
			onCloseMenu?.()

			const eventId = pendingEventIdRef.current
			pendingEventIdRef.current = null
			if (eventId !== null) {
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
				}, 50)
			}
		}, [onCloseMenu, onPressAction])

		const closeMenu = useCallback(
			(eventId?: string) => {
				if (!mounted || isClosingRef.current) return
				isClosingRef.current = true
				setIsClosing(true)
				pendingEventIdRef.current = eventId ?? null
				if (closeFallbackTimerRef.current !== null) {
					clearTimeout(closeFallbackTimerRef.current)
				}
				closeFallbackTimerRef.current = setTimeout(() => {
					finishClose()
				}, 240)
				cancelAnimation(progress)
				progress.set(
					withTiming(
						0,
						{
							duration: 190,
							easing: Easing.bezier(0.32, 0, 0.24, 1),
						},
						(finished) => {
							'worklet'
							if (finished) {
								scheduleOnRN(finishClose)
							}
						},
					),
				)
			},
			[finishClose, mounted, progress],
		)

		const handleDismissMenu = useCallback(() => {
			closeMenu()
		}, [closeMenu])

		const openMenu = useCallback(() => {
			if (!actions || actions.length === 0) return
			setOpenRequestSeq((n) => n + 1)
		}, [actions])

		useEffect(() => {
			if (
				openRequestSeq === 0 ||
				openRequestSeq === lastHandledOpenSeqRef.current
			) {
				return
			}
			lastHandledOpenSeqRef.current = openRequestSeq
			if (!actions || actions.length === 0) return
			if (isMountedRef.current && !isClosingRef.current) return

			if (closeFallbackTimerRef.current !== null) {
				clearTimeout(closeFallbackTimerRef.current)
				closeFallbackTimerRef.current = null
			}
			if (pendingActionTimerRef.current !== null) {
				clearTimeout(pendingActionTimerRef.current)
				pendingActionTimerRef.current = null
			}
			isClosingRef.current = false
			setIsClosing(false)
			pendingEventIdRef.current = null

			let cancelled = false
			const startPresent = (rect: AnchorRect | null) => {
				if (cancelled) return
				cancelAnimation(progress)
				progress.set(0)
				submenuPulse.set(1)
				const topLevelVisible = (actions ?? []).filter(
					(action) => !action.attributes?.hidden,
				)
				const topLevelRows = flattenMenuRows(topLevelVisible)
				const {
					screenWidth: currentScreenWidth,
					screenHeight: currentScreenHeight,
					title: currentTitle,
				} = layoutContextRef.current
				const initialLayout = computeMenuLayout(
					rect,
					Boolean(currentTitle),
					topLevelRows.length,
					currentScreenWidth,
					currentScreenHeight,
					null,
				)
				originOffsetX.set(initialLayout.dx)
				originOffsetY.set(initialLayout.dy)
				isMountedRef.current = true
				setMeasuredMenuHeight(null)
				setAnchorRect(rect)
				setSubmenuStack([])
				onOpenMenu?.()
				setOpenSeq((n) => n + 1)
				setMounted(true)
			}

			const node = anchorRef.current
			const finishWithFallback = () => {
				if (cancelled) return
				if (node && typeof node.measureInWindow === 'function') {
					node.measureInWindow((x, y, width, height) => {
						if (
							Number.isFinite(x) &&
							Number.isFinite(y) &&
							(width > 0 || height > 0)
						) {
							startPresent({ x, y, width, height })
						} else {
							startPresent(null)
						}
					})
				} else {
					startPresent(null)
				}
			}

			const nodeTag = node ? findNodeHandle(node) : null
			if (typeof nodeTag === 'number') {
				void measureViewInWindow(nodeTag).then((nativeRect) => {
					if (cancelled) return
					if (
						nativeRect &&
						Number.isFinite(nativeRect.x) &&
						Number.isFinite(nativeRect.y) &&
						(nativeRect.width > 0 || nativeRect.height > 0)
					) {
						startPresent(nativeRect)
					} else {
						finishWithFallback()
					}
				})
			} else {
				finishWithFallback()
			}

			return () => {
				cancelled = true
			}
		}, [
			actions,
			onOpenMenu,
			openRequestSeq,
			originOffsetX,
			originOffsetY,
			progress,
			submenuPulse,
		])

		useImperativeHandle(
			ref,
			() => ({
				show: openMenu,
			}),
			[openMenu],
		)

		const handleActionPress = useCallback(
			(action: MenuAction) => {
				if (isClosingRef.current || action.attributes?.disabled) return
				if (
					action.subactions &&
					action.subactions.length > 0 &&
					!action.displayInline
				) {
					submenuPulse.set(0.96)
					submenuPulse.set(
						withSpring(1, { damping: 22, stiffness: 380, mass: 0.7 }),
					)
					setMeasuredMenuHeight(null)
					setSubmenuStack((prev) => [
						...prev,
						{ title: action.title, actions: action.subactions ?? [] },
					])
					return
				}
				const eventId = action.id ?? action.title
				const keepsPresented = Boolean(action.attributes?.keepsMenuPresented)
				if (!keepsPresented) {
					closeMenu(eventId)
					return
				}
				onPressAction?.({
					nativeEvent: {
						event: eventId,
					},
				})
			},
			[closeMenu, onPressAction, submenuPulse],
		)

		const handleMenuLayout = useCallback((event: LayoutChangeEvent) => {
			if (isClosingRef.current) return
			const nextHeight = event.nativeEvent.layout.height
			if (!Number.isFinite(nextHeight) || nextHeight <= 0) return
			setMeasuredMenuHeight((prev) =>
				prev !== null && Math.abs(prev - nextHeight) <= 1 ? prev : nextHeight,
			)
		}, [])

		const flattenedRows = useMemo(
			() => flattenMenuRows(visibleActions),
			[visibleActions],
		)

		const hasHeader = Boolean(currentLevel.title || submenuStack.length > 0)
		const menuLayout = useMemo(
			() =>
				computeMenuLayout(
					anchorRect,
					hasHeader,
					flattenedRows.length,
					screenWidth,
					screenHeight,
					measuredMenuHeight,
				),
			[
				anchorRect,
				hasHeader,
				flattenedRows.length,
				screenWidth,
				screenHeight,
				measuredMenuHeight,
			],
		)

		useEffect(() => {
			originOffsetX.set(menuLayout.dx)
			originOffsetY.set(menuLayout.dy)
		}, [menuLayout.dx, menuLayout.dy, originOffsetX, originOffsetY])

		useEffect(() => {
			if (!mounted) return
			cancelAnimation(progress)
			progress.set(0)
			progress.set(
				withSpring(1, {
					damping: 24,
					stiffness: 360,
					mass: 0.78,
				}),
			)
			return () => {
				cancelAnimation(progress)
			}
		}, [mounted, openSeq, progress])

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
			? 'rgba(26, 26, 30, 0.46)'
			: 'rgba(252, 252, 254, 0.58)'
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
							onPress={() => {
								setMeasuredMenuHeight(null)
								setSubmenuStack((prev) => prev.slice(0, -1))
							}}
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
				{mounted ? (
					<Modal
						transparent
						visible={mounted}
						presentationStyle='overFullScreen'
						animationType='none'
						statusBarTranslucent
						onRequestClose={handleDismissMenu}
					>
						<View
							style={styles.modalRoot}
							pointerEvents={isClosing ? 'none' : 'auto'}
						>
							<Animated.View
								pointerEvents='none'
								style={[styles.backdropTint, backdropAnimatedStyle]}
							/>
							<Pressable
								style={StyleSheet.absoluteFill}
								onPress={handleDismissMenu}
							/>
							<Animated.View
								onLayout={handleMenuLayout}
								style={[
									styles.menuPositioner,
									{
										width: menuLayout.width,
										minWidth: Math.min(MENU_MIN_WIDTH, menuLayout.width),
										maxHeight: menuLayout.maxHeight,
										top: menuLayout.top,
										left: menuLayout.left,
									},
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
										<Animated.View
											style={[styles.menuContentWrapper, contentAnimatedStyle]}
										>
											{menuInnerContent}
										</Animated.View>
									</Surface>
								) : (
									<NativeLiquidGlassView
										glassStyle='menu'
										cornerRadius={MENU_RADIUS}
										isDark={isDark}
										blurRadius={6}
										tintColor={menuTintColor}
										refractionEnabled
										shadowEnabled
										style={styles.menuGlass}
									>
										<Animated.View
											style={[styles.menuInner, contentAnimatedStyle]}
										>
											{menuInnerContent}
										</Animated.View>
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
	},
	backdropTint: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'rgba(0, 0, 0, 0.08)',
	},
	menuPositioner: {
		position: 'absolute',
	},
	menuSurface: {
		flexShrink: 1,
		borderRadius: MENU_RADIUS,
		overflow: 'hidden',
		paddingVertical: 6,
	},
	menuGlass: {
		flexShrink: 1,
		borderRadius: MENU_RADIUS,
	},
	menuInner: {
		flexShrink: 1,
		paddingVertical: 6,
	},
	menuContentWrapper: {
		flexShrink: 1,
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
