import Foundation

/// 每帧从 OrpheusPlayerManager 读取播放进度，并按帧间隔外推，
/// 避免音频底层进度跳变导致逐字动画抖动（1:1 复刻上游 PlaybackClock.kt）。
/// 只能在主线程调用。
final class ApplePlaybackClock {
    private static let seekThresholdMs: Double = 150.0
    private static let driftCorrection: Double = 0.1

    private var predictedMs: Double = 0.0
    private var lastFrameSeconds: Double = 0.0
    private var hasBaseline: Bool = false
    private var seeked: Bool = false

    private(set) var isPlaying: Bool = false

    func reset() {
        predictedMs = 0.0
        lastFrameSeconds = 0.0
        hasBaseline = false
        seeked = false
        isPlaying = false
    }

    func sample(frameTimestampSeconds: Double) -> Int64 {
        let manager = OrpheusPlayerManager.shared
        let rawSec = manager.getPosition()
        let actualMs = (rawSec.isFinite && rawSec > 0.0) ? rawSec * 1000.0 : 0.0
        let elapsedMs: Double
        if lastFrameSeconds == 0.0 {
            elapsedMs = 0.0
        } else {
            elapsedMs = max(0.0, (frameTimestampSeconds - lastFrameSeconds) * 1000.0)
        }
        lastFrameSeconds = frameTimestampSeconds
        isPlaying = manager.isPlaying()

        let rawSpeed = Double(manager.getPlaybackSpeed())
        let speed = (rawSpeed.isFinite && rawSpeed > 0.0) ? rawSpeed : 1.0
        let expectedMs = isPlaying ? (predictedMs + elapsedMs * speed) : predictedMs
        let drift = actualMs - expectedMs

        // 偏差超出容忍范围说明发生了跳转（含暂停时拖动进度条和切歌），直接对齐；否则缓慢修正
        if !hasBaseline || abs(drift) > Self.seekThresholdMs {
            if hasBaseline {
                seeked = true
            }
            hasBaseline = true
            predictedMs = actualMs
        } else {
            predictedMs = isPlaying ? (expectedMs + drift * Self.driftCorrection) : actualMs
        }
        return Int64(predictedMs)
    }

    /// 读取并清除「上一帧之后发生过跳转」的标记
    func consumeSeek() -> Bool {
        let result = seeked
        seeked = false
        return result
    }
}
