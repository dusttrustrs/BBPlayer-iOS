import { useRequireProfilerDevTools } from '@rozenite/require-profiler-plugin'
import {
	createMMKVStorageAdapter,
	useRozeniteStoragePlugin,
} from '@rozenite/storage-plugin'
import { useTanStackQueryDevTools } from '@rozenite/tanstack-query-plugin'
import * as Sentry from '@sentry/react-native'
import { QueryClientProvider } from '@tanstack/react-query'
import {
	DarkTheme as NavDarkTheme,
	DefaultTheme as NavDefaultTheme,
	ThemeProvider as NavigationThemeProvider,
} from 'expo-router'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useRef } from 'react'
import {
	Appearance,
	Platform,
	StyleSheet,
	useColorScheme,
	View,
} from 'react-native'
import { SystemBars } from 'react-native-edge-to-edge'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { MD3DarkTheme, MD3LightTheme, PaperProvider } from 'react-native-paper'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import RNShake from 'react-native-shake'

import GlobalErrorFallback from '@/components/ErrorBoundary'
import { alert } from '@/components/modals/AlertModal'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { queryClient } from '@/lib/config/queryClient'
import {
	captureProfiling,
	isShakeProfilingEnabled,
	PROFILING_DURATION_MS,
} from '@/lib/performance'
import { ensureCustomFontRegisteredSync } from '@/lib/theme/customFont'
import {
	buildMaterial3PaperColors,
	buildPureWhitePaperColors,
} from '@/lib/theme/material3Colors'
import { installPaperAppbarPatch } from '@/lib/ui/patchPaperAppbar'
import { storage } from '@/utils/mmkv'

installPaperAppbarPatch()

// Paper 与 React Navigation 默认给 iOS 字体 token 写入 fontFamily: 'System'，
// 会导致 RN Fabric 跳过系统字体快路径，使 SnowBoard Fonts Extension 这类系统字体挂载插件在应用内失效。
function withoutIosSystemFontFamily<T extends object>(fonts: T): T {
	if (Platform.OS !== 'ios') return fonts
	return Object.fromEntries(
		Object.entries(fonts).map(([key, token]) => {
			if (token && typeof token === 'object') {
				const nextToken: Record<string, unknown> = { ...token }
				delete nextToken.fontFamily
				return [key, nextToken]
			}
			return [key, token]
		}),
	) as T
}

function applyCustomFontFamily<T extends object>(
	fonts: T,
	fontFamily: string,
): T {
	return Object.fromEntries(
		Object.entries(fonts).map(([key, token]) => {
			if (token && typeof token === 'object') {
				return [key, { ...token, fontFamily }]
			}
			return [key, token]
		}),
	) as T
}

const lightPaperFonts = withoutIosSystemFontFamily(MD3LightTheme.fonts)
const darkPaperFonts = withoutIosSystemFontFamily(MD3DarkTheme.fonts)
const lightNavFonts = withoutIosSystemFontFamily(NavDefaultTheme.fonts)
const darkNavFonts = withoutIosSystemFontFamily(NavDarkTheme.fonts)

function DevTools() {
	useTanStackQueryDevTools(queryClient)
	useRozeniteStoragePlugin({
		storages: [
			createMMKVStorageAdapter({
				storages: {
					app: storage,
				},
			}),
		],
	})
	useRequireProfilerDevTools()
	return null
}

function ShakeProfiler() {
	const promptVisibleRef = useRef(false)

	useEffect(() => {
		const subscription = RNShake.addListener(() => {
			if (!isShakeProfilingEnabled() || promptVisibleRef.current) return
			promptVisibleRef.current = true

			alert(
				'记录性能分析',
				'是否记录接下来 10 秒的性能分析？完成后会保存到 Downloads 文件夹。',
				[
					{
						text: '取消',
						onPress: () => {
							promptVisibleRef.current = false
							useModalStore.getState().close('Alert')
						},
					},
					{
						text: '开始记录',
						onPress: () => {
							promptVisibleRef.current = false
							void captureProfiling(PROFILING_DURATION_MS)
						},
					},
				],
			)
		})

		return () => subscription.remove()
	}, [])

	return null
}

export default function AppProviders({ children }: { children: ReactNode }) {
	const colorScheme = useColorScheme()
	const themeColor = useAppStore((state) => state.settings.themeColor)
	const adaptiveBackground = useAppStore(
		(state) => state.settings.adaptiveBackground,
	)
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)
	const customFontFileName = useAppStore(
		(state) => state.settings.customFontFileName,
	)
	const customFontFamily = useAppStore(
		(state) => state.settings.customFontFamily,
	)
	const lyricsCustomFontFileName = useAppStore(
		(state) => state.settings.lyricsCustomFontFileName,
	)
	const lyricsCustomFontFamily = useAppStore(
		(state) => state.settings.lyricsCustomFontFamily,
	)
	const activeCustomFontFamily = useMemo(() => {
		if (customFontFileName) {
			return ensureCustomFontRegisteredSync(
				customFontFileName,
				customFontFamily,
			)
		}
		return customFontFamily?.trim() || null
	}, [customFontFileName, customFontFamily])

	useEffect(() => {
		if (lyricsCustomFontFileName) {
			ensureCustomFontRegisteredSync(
				lyricsCustomFontFileName,
				lyricsCustomFontFamily,
			)
		}
	}, [lyricsCustomFontFileName, lyricsCustomFontFamily])

	useEffect(() => {
		// 同步原生控件、系统菜单，以及仍读取 useColorScheme 的组件。
		Appearance.setColorScheme(pureWhiteBackground ? 'light' : 'unspecified')
		return () => Appearance.setColorScheme('unspecified')
	}, [pureWhiteBackground])

	const paperTheme = useMemo(() => {
		const basePaperFonts = pureWhiteBackground
			? lightPaperFonts
			: colorScheme === 'dark'
				? darkPaperFonts
				: lightPaperFonts
		const resolvedPaperFonts = activeCustomFontFamily
			? applyCustomFontFamily(basePaperFonts, activeCustomFontFamily)
			: basePaperFonts
		const resolvedColors = pureWhiteBackground
			? buildPureWhitePaperColors(themeColor)
			: buildMaterial3PaperColors(colorScheme, themeColor, adaptiveBackground)

		return pureWhiteBackground
			? {
					...MD3LightTheme,
					fonts: resolvedPaperFonts,
					colors: resolvedColors,
				}
			: colorScheme === 'dark'
				? {
						...MD3DarkTheme,
						fonts: resolvedPaperFonts,
						colors: resolvedColors,
					}
				: {
						...MD3LightTheme,
						fonts: resolvedPaperFonts,
						colors: resolvedColors,
					}
	}, [
		colorScheme,
		pureWhiteBackground,
		themeColor,
		adaptiveBackground,
		activeCustomFontFamily,
	])

	const navigationTheme = useMemo(() => {
		const isDark = !pureWhiteBackground && colorScheme === 'dark'
		const base = isDark ? NavDarkTheme : NavDefaultTheme
		const baseNavFonts = isDark ? darkNavFonts : lightNavFonts
		return {
			...base,
			dark: isDark,
			fonts: activeCustomFontFamily
				? applyCustomFontFamily(baseNavFonts, activeCustomFontFamily)
				: baseNavFonts,
			colors: {
				...base.colors,
				background: paperTheme.colors.background,
				card: paperTheme.colors.elevation.level1,
				text: paperTheme.colors.onSurface,
				border: paperTheme.colors.outlineVariant,
				primary: paperTheme.colors.primary,
				notification: isDark ? '#ff453a' : '#ff3b30',
			},
		}
	}, [colorScheme, pureWhiteBackground, paperTheme, activeCustomFontFamily])

	return (
		<SafeAreaProvider>
			<KeyboardProvider>
				<View
					style={[
						styles.container,
						{ backgroundColor: paperTheme.colors.background },
					]}
				>
					<Sentry.ErrorBoundary
						// oxlint-disable-next-line @typescript-eslint/unbound-method
						fallback={({ error, resetError }) => (
							<GlobalErrorFallback
								error={error}
								resetError={resetError}
							/>
						)}
					>
						<GestureHandlerRootView
							style={[
								styles.container,
								{ backgroundColor: paperTheme.colors.background },
							]}
						>
							<QueryClientProvider client={queryClient}>
								<NavigationThemeProvider value={navigationTheme}>
									<PaperProvider theme={paperTheme}>
										{__DEV__ ? <DevTools /> : null}
										<ShakeProfiler />
										{children}
									</PaperProvider>
								</NavigationThemeProvider>
							</QueryClientProvider>
						</GestureHandlerRootView>
					</Sentry.ErrorBoundary>
					<SystemBars style={pureWhiteBackground ? 'dark' : 'auto'} />
				</View>
			</KeyboardProvider>
		</SafeAreaProvider>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
})
