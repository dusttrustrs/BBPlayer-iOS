let activePlayerForceDismiss: (() => void) | null = null

export function registerPlayerForceDismiss(handler: (() => void) | null): void {
	activePlayerForceDismiss = handler
}

export function triggerPlayerForceDismiss(): boolean {
	if (!activePlayerForceDismiss) return false
	activePlayerForceDismiss()
	return true
}
