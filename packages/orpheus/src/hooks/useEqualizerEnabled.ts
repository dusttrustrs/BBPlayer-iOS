import { useEffect, useState } from 'react'

import { Orpheus } from '../ExpoOrpheusModule'

/**
 * 订阅原生均衡器变化（支持 iOS 与 Android），并返回当前是否启用。
 * 拖动滑块时事件很密，这里只在开关真正变化时才更新状态，避免订阅方跟着重渲染。
 */
export function useEqualizerEnabled(): boolean {
	const [enabled, setEnabled] = useState(() => Orpheus.isEqualizerEnabled)

	useEffect(() => {
		const sub = Orpheus.addListener('onEqualizerChanged', (event) => {
			setEnabled(event.enabled)
		})

		return () => sub.remove()
	}, [])

	return enabled
}
