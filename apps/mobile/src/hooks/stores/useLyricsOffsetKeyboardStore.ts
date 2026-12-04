import { create } from 'zustand'

interface LyricsOffsetKeyboardState {
	isOpen: boolean
	adjustOffset: ((delta: number) => void) | null
	confirmAndClose: (() => void) | null
	register: (handlers: {
		adjustOffset: (delta: number) => void
		confirmAndClose: () => void
	}) => void
	unregister: () => void
}

export const useLyricsOffsetKeyboardStore = create<LyricsOffsetKeyboardState>(
	(set) => ({
		isOpen: false,
		adjustOffset: null,
		confirmAndClose: null,
		register: ({ adjustOffset, confirmAndClose }) =>
			set({ isOpen: true, adjustOffset, confirmAndClose }),
		unregister: () =>
			set({ isOpen: false, adjustOffset: null, confirmAndClose: null }),
	}),
)
