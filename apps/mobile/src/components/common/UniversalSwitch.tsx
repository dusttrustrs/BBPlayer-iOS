import { Host, Switch as ExpoSwitch } from '@expo/ui'
import { memo } from 'react'
import { Platform, Switch as RNSwitch } from 'react-native'

import useAppStore from '@/hooks/stores/useAppStore'

type UniversalSwitchProps = {
	value: boolean
	onValueChange: (value: boolean) => void
	disabled?: boolean
	testID?: string
}

const UniversalSwitch = memo(function UniversalSwitch({
	disabled,
	onValueChange,
	testID,
	value,
}: UniversalSwitchProps) {
	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)

	// iOS 端使用原生 UIKit UISwitch，避免 @expo/ui SwiftUI Host(matchContents)
	// 在 ScrollView 上下滑动时出现位置偏移与层叠错位问题。
	if (Platform.OS === 'ios') {
		return (
			<RNSwitch
				disabled={disabled}
				ios_backgroundColor={
					pureWhiteBackground ? 'rgba(120, 120, 128, 0.16)' : undefined
				}
				onValueChange={onValueChange}
				testID={testID}
				value={value}
			/>
		)
	}

	return (
		<Host
			matchContents
			colorScheme={pureWhiteBackground ? 'light' : undefined}
		>
			<ExpoSwitch
				disabled={disabled}
				onValueChange={onValueChange}
				testID={testID}
				value={value}
			/>
		</Host>
	)
})

export default UniversalSwitch
