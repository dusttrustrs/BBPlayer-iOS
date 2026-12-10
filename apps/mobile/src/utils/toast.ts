import { toast as sonner } from 'sonner-native'

import type { AppStorageSchema } from '@/types/storage'

import * as Haptics from './haptics'
import { storage } from './mmkv-instance'

interface Options {
	description?: string
	id?: string | number
	duration?: number
	action?: {
		label: string
		onClick: () => void
	}
}

type BooleanStorageKey = {
	[K in keyof AppStorageSchema]: AppStorageSchema[K] extends boolean ? K : never
}[keyof AppStorageSchema]

const show = (message: string, options?: Options) => {
	return sonner(message, {
		description: options?.description,
		duration: options?.duration,
		id: options?.id,
		action: options?.action,
	})
}

const success = (message: string, options?: Options) => {
	void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
	return sonner.success(message, {
		description: options?.description,
		duration: options?.duration,
		id: options?.id,
		action: options?.action,
	})
}

const showOnce = (
	key: BooleanStorageKey,
	message: string,
	options?: Options,
) => {
	if (storage.getBoolean(key)) return
	storage.set(key, true)
	return show(message, options)
}

const successOnce = (
	key: BooleanStorageKey,
	message: string,
	options?: Options,
) => {
	if (storage.getBoolean(key)) return
	storage.set(key, true)
	return success(message, options)
}

const error = (message: string, options?: Options) => {
	void Haptics.performHaptics(Haptics.AndroidHaptics.Reject)
	return sonner.error(message, {
		description: options?.description,
		duration: options?.duration,
		id: options?.id,
		action: options?.action,
	})
}

const info = (message: string, options?: Options) => {
	return sonner.info(message, {
		description: options?.description,
		duration: options?.duration,
		id: options?.id,
		action: options?.action,
	})
}

const dismiss = (id?: string | number) => {
	if (id !== undefined && id !== null) {
		sonner.dismiss(id)
	} else {
		sonner.dismiss()
	}
}

const loading = (message: string, options?: Options) => {
	return sonner.loading(message, {
		description: options?.description,
		duration: options?.duration,
		id: options?.id,
		action: options?.action,
	})
}

const toast = {
	show,
	showOnce,
	success,
	successOnce,
	error,
	info,
	loading,
	dismiss,
}

export default toast
