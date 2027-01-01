import type { Result } from 'neverthrow'

interface Settings {
	defaultPlayerMode: 'music' | 'podcast'
	podcastSubtitleLanguage?: string
	sendPlayHistory: boolean
	enableDebugLog: boolean
	playerBackgroundStyle: 'gradient' | 'fluid'
	nowPlayingBarStyle: 'float' | 'bottom'
	lyricSource: 'auto' | 'netease' | 'qqmusic' | 'kugou'
	enableVerbatimLyrics: boolean
	enableAppleStyleLyrics: boolean
	enableDataCollection: boolean
	downloadMaxParallelTasks: number
	downloadAudioOnly?: boolean
	enableMinimalistMode: boolean
	allowSimultaneousPlayback: boolean
	expandMultiPageOnSync: boolean | null // null = 用户尚未选择过（首次同步时询问）
	hideStarPrompt: boolean // 用户是否点击过「不再显示」Star 提示
	enableWavyProgressBar?: boolean
	enableSwipeToOpenComments?: boolean
	enableSwipeToSwitchTrack?: boolean
	enableIPadMode?: boolean
	transparentBilibiliCard?: boolean
	transparentBBPlayerCard?: boolean
	enableSplitPlayerLayout?: boolean
	enableFloatingTabBar?: boolean
	collapseListeningHeatmap?: boolean
	themeColor?: string
	adaptiveBackground?: boolean
	customBackgroundSeparateTabs?: boolean
	customBackgroundSearch?: string | null
	customBackgroundLibrary?: string | null
	customBackgroundMy?: string | null
	enableTabBackgroundThemeColor?: boolean
	hideBilibiliCard?: boolean
	openPlayerOnTrackPress?: boolean
	enableSystemMediaControl?: boolean
	clearQueueKeepPlaying?: boolean
	enableQueueGrouping?: boolean
	enableIntraGroupShuffle?: boolean
	blockedPlaylistTracks?: Record<string, string[]>
	playEntirePlaylistOnTrackTap?: boolean
	likedPlaylistId?: number | null
	rotatePlayerCover?: boolean
	rotatePlayerCoverDirection?: 'cw' | 'ccw'
	spectrumVisualizerStyle?: 'native' | 'wave'
	playlistOrder?: number[]
	downloadedOrder?: string[]
	customFontFileName?: string | null
	customFontFamily?: string | null
	customFontDisplayName?: string | null
	lyricsCustomFontFileName?: string | null
	lyricsCustomFontFamily?: string | null
	lyricsCustomFontDisplayName?: string | null
	lyricControlButtonMode?: 'always' | 'auto-hide' | 'never'
	lyricsTextAlign?: 'left' | 'center' | 'right'
	lyricsLineSpacing?: 'compact' | 'normal' | 'relaxed'
	separateCustomFonts?: boolean
	enableLongPressCoverSwitchLayout?: boolean
	enableImmersivePlayback?: boolean
	immersivePlaybackMode?: ImmersivePlaybackMode
	enableSyncedVideo?: boolean
	listPlayOrderMode?: ListPlayOrderMode
	multiSelectToolbarActions?: MultiSelectActionId[]
	enableChristmasTheme?: boolean
	enablePlayerChristmasTheme?: boolean
	enableChristmasSnow?: boolean
	christmasSnowSpeed?: number
	christmasLightsIdleMode?: ChristmasLightsIdleMode
	christmasLightsPlayingMode?: ChristmasLightsPlayingMode
	festivalTheme?: FestivalThemeId
	enablePlayerFestivalTheme?: boolean
	enableFestivalAmbientEffect?: boolean
	festivalAmbientSpeed?: number
	festivalLightsIdleMode?: FestivalLightsMode
	festivalLightsPlayingMode?: FestivalLightsMode
}

type MultiSelectActionId =
	| 'selectAll'
	| 'addToLocal'
	| 'addToBilibiliFav'
	| 'download'
	| 'hide'
	| 'delete'
	| 'invertSelect'
	| 'export'
	| 'group'
type ImmersivePlaybackMode = 'manual' | 'auto' | 'always'
type ListPlayOrderMode = 'sequential' | 'shuffle' | 'loop'
type FestivalThemeId = 'none' | 'christmas' | 'newyear'
type ActiveFestivalThemeId = Exclude<FestivalThemeId, 'none'>
type FestivalLightsMode = 'rhythm' | 'steady'
type ChristmasLightsIdleMode = FestivalLightsMode
type ChristmasLightsPlayingMode = FestivalLightsMode

interface BilibiliUserSummary {
	mid?: number
	name?: string
	face?: string
	cachedAt?: number
}

interface BBPlayerAccount {
	id: string
	username: string
	name: string
	face?: string | null
}

interface AppState {
	bilibiliCookie: Record<string, string> | null
	bilibiliUserInfo: BilibiliUserSummary | null
	bbplayerToken: string | null
	bbplayerAccount: BBPlayerAccount | null
	settings: Settings

	// Cookies
	hasBilibiliCookie: () => boolean
	setBilibiliCookie: (cookieString: string) => Result<void, Error>
	updateBilibiliCookie: (updates: Record<string, string>) => Result<void, Error>
	clearBilibiliCookie: () => void
	setBilibiliUserInfo: (info: BilibiliUserSummary | null) => void

	// Auth
	setBbplayerToken: (token: string) => void
	setBBPlayerAccount: (account: BBPlayerAccount | null) => void
	clearBbplayerToken: () => void
	clearBBPlayerAccount: () => void

	// Settings
	setSettings: (updates: Partial<Settings>) => void

	setEnableDebugLog: (value: boolean) => void
	setEnableDataCollection: (value: boolean) => void
}

export type {
	ActiveFestivalThemeId,
	AppState,
	BBPlayerAccount,
	BilibiliUserSummary,
	ChristmasLightsIdleMode,
	ChristmasLightsPlayingMode,
	FestivalLightsMode,
	FestivalThemeId,
	ImmersivePlaybackMode,
	ListPlayOrderMode,
	MultiSelectActionId,
	Settings,
}
