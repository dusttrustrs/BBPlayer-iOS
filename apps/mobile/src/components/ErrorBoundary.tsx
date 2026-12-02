import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { Button } from 'react-native-paper'

import { flatErrorMessage } from '@/utils/log'

export default function GlobalErrorFallback({
	error,
	resetError,
}: {
	error: unknown
	resetError: () => void
}) {
	const [copied, setCopied] = useState(false)
	const message =
		error instanceof Error ? flatErrorMessage(error) : String(error)
	const stack = error instanceof Error && error.stack ? error.stack : message

	const handleCopy = async () => {
		try {
			await Clipboard.setStringAsync(`${message}\n\n${stack}`)
			setCopied(true)
			setTimeout(() => setCopied(false), 2000)
		} catch {
			// ignore clipboard errors inside error boundary
		}
	}

	return (
		<View style={styles.container}>
			<Text style={styles.title}>发生未捕获错误</Text>
			<ScrollView
				style={styles.messageBox}
				contentContainerStyle={styles.messageBoxContent}
			>
				<Text
					selectable
					style={styles.message}
				>
					{message}
				</Text>
			</ScrollView>
			<View style={styles.actions}>
				<Button
					mode='outlined'
					labelStyle={styles.buttonLabel}
					onPress={() => void handleCopy()}
				>
					{copied ? '已复制错误信息' : '复制错误信息'}
				</Button>
				<Button
					mode='contained'
					labelStyle={styles.buttonLabel}
					onPress={resetError}
				>
					重试
				</Button>
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		padding: 20,
		backgroundColor: '#121212',
	},
	title: {
		marginBottom: 12,
		fontWeight: 'bold',
		fontSize: 20,
		color: '#FFFFFF',
	},
	messageBox: {
		maxHeight: 220,
		width: '100%',
		marginBottom: 20,
		borderRadius: 12,
		backgroundColor: 'rgba(255,255,255,0.08)',
	},
	messageBoxContent: {
		padding: 12,
	},
	message: {
		textAlign: 'left',
		color: '#E0E0E0',
		fontSize: 13,
		lineHeight: 19,
	},
	actions: {
		flexDirection: 'row',
		gap: 12,
	},
	buttonLabel: {
		fontWeight: 'bold',
	},
})
