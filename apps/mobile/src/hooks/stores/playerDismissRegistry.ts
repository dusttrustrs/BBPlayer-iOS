let activePlayerForceDismiss: (() => void) | null = null
let activePlayerOpen: (() => void) | null = null
let activePlayerBack: (() => void) | null = null

export function registerPlayerForceDismiss(handler: (() => void) | null): void {
	activePlayerForceDismiss = handler
}

export function triggerPlayerForceDismiss(): boolean {
	if (!activePlayerForceDismiss) return false
	activePlayerForceDismiss()
	return true
}

export function registerPlayerOpen(handler: (() => void) | null): void {
	activePlayerOpen = handler
}

export function triggerPlayerOpen(): boolean {
	if (!activePlayerOpen) return false
	activePlayerOpen()
	return true
}

export function registerPlayerBack(handler: (() => void) | null): void {
	activePlayerBack = handler
}

export function triggerPlayerBack(): boolean {
	if (!activePlayerBack) return false
	activePlayerBack()
	return true
}
