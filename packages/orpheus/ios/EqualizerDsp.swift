import Foundation
import AVFoundation

/**
 * 10 段参数均衡器 iOS 原生 DSP 引擎（100% 兼容 iOS 15.0+）。
 *
 * 与上游 Android EqualizerDsp.kt 保持完全一致的滤波器拓扑与参数：
 * - 10 频段中心频率：[31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] Hz
 * - Band 0 为 Low Shelf，Band 9 为 High Shelf，Band 1..8 为 Peaking（Q = sqrt(2)）
 * - 支持前级增益（preampDb）、软限幅器（tanh soft-clipper 防削波失真）与平滑参数渐变
 * - 实时运行在 MTAudioProcessingTap 音频线程中，使用轻量锁快照避免音频卡顿
 */
final class EqualizerDsp {
    static let shared = EqualizerDsp()

    static let bandCount = 10
    static let frequencies: [Double] = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
    static let minGainDb: Double = -12.0
    static let maxGainDb: Double = 12.0
    private static let peakingQ: Double = sqrt(2.0)
    private static let sqrt2: Double = sqrt(2.0)

    private let defaults = UserDefaults.standard
    private let keyEnabled = "orpheus_eq_enabled"
    private let keyPreamp = "orpheus_eq_preamp_db"
    private let keyLimiter = "orpheus_eq_limiter_enabled"
    private let keyGains = "orpheus_eq_gains_db"
    private let keyActivePreset = "orpheus_eq_active_preset"
    private let keyCustomPresets = "orpheus_eq_custom_presets_json"

    private let configLock = NSLock()

    // Persisted configuration state
    private var _enabled: Bool = false
    private var _preampDb: Double = 0.0
    private var _limiterEnabled: Bool = true
    private var _gainsDb: [Double] = Array(repeating: 0.0, count: 10)
    private var _activePresetId: String? = "flat"
    private var configVersion: UInt64 = 1

    // Audio-thread DSP state (only accessed on the audio tap thread after prepare)
    private var sampleRate: Double = 44100.0
    private var channelCount: Int = 2
    private var appliedVersion: UInt64 = 0
    // Per-band biquad coefficients [band][0..4] = [b0, b1, b2, a1, a2]
    private var coeffs: [[Double]] = Array(repeating: [1.0, 0.0, 0.0, 0.0, 0.0], count: 10)
    // Direct Form II Transposed delay states: z1[ch * bandCount + band]
    private var z1: [Double] = Array(repeating: 0.0, count: 20)
    private var z2: [Double] = Array(repeating: 0.0, count: 20)
    private var currentPreampLinear: Double = 1.0
    private var targetPreampLinear: Double = 1.0
    private var audioLimiterEnabled: Bool = true
    private var audioEnabled: Bool = false

    var onSettingsChanged: (([String: Any]) -> Void)?

    private init() {
        loadPersistedState()
    }

    // MARK: - Persistence

    private func loadPersistedState() {
        configLock.lock()
        defer { configLock.unlock() }

        _enabled = defaults.bool(forKey: keyEnabled)
        if defaults.object(forKey: keyPreamp) != nil {
            _preampDb = clampGain(defaults.double(forKey: keyPreamp))
        } else {
            _preampDb = 0.0
        }
        if defaults.object(forKey: keyLimiter) != nil {
            _limiterEnabled = defaults.bool(forKey: keyLimiter)
        } else {
            _limiterEnabled = true
        }
        if let savedGains = defaults.array(forKey: keyGains) as? [Double], savedGains.count == Self.bandCount {
            _gainsDb = savedGains.map { clampGain($0) }
        } else {
            _gainsDb = Array(repeating: 0.0, count: Self.bandCount)
        }
        if defaults.object(forKey: keyActivePreset) != nil {
            let stored = defaults.string(forKey: keyActivePreset)
            _activePresetId = (stored?.isEmpty == false) ? stored : nil
        } else {
            _activePresetId = "flat"
        }
        configVersion &+= 1
    }

    private func persistLocked() {
        defaults.set(_enabled, forKey: keyEnabled)
        defaults.set(_preampDb, forKey: keyPreamp)
        defaults.set(_limiterEnabled, forKey: keyLimiter)
        defaults.set(_gainsDb, forKey: keyGains)
        defaults.set(_activePresetId ?? "", forKey: keyActivePreset)
        configVersion &+= 1
    }

    private func clampGain(_ value: Double) -> Double {
        guard value.isFinite else { return 0.0 }
        return min(Self.maxGainDb, max(Self.minGainDb, value))
    }

    private func snapshotDictionaryLocked() -> [String: Any] {
        var dict: [String: Any] = [
            "enabled": _enabled,
            "preampDb": _preampDb,
            "limiterEnabled": _limiterEnabled,
            "gainsDb": _gainsDb
        ]
        if let presetId = _activePresetId {
            dict["activePresetId"] = presetId
        } else {
            dict["activePresetId"] = NSNull()
        }
        return dict
    }

    private func notifyChanged(_ snapshot: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            self?.onSettingsChanged?(snapshot)
        }
    }

    // MARK: - Public API

    var isEnabled: Bool {
        configLock.lock()
        defer { configLock.unlock() }
        return _enabled
    }

    func getSettings() -> [String: Any] {
        configLock.lock()
        defer { configLock.unlock() }
        return snapshotDictionaryLocked()
    }

    @discardableResult
    func setEnabled(_ enabled: Bool) -> [String: Any] {
        configLock.lock()
        _enabled = enabled
        persistLocked()
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    @discardableResult
    func applyPreset(presetId: String, preampDb: Double, gainsDb: [Double]) -> [String: Any] {
        configLock.lock()
        _activePresetId = presetId.isEmpty ? nil : presetId
        _preampDb = clampGain(preampDb)
        var nextGains = Array(repeating: 0.0, count: Self.bandCount)
        for i in 0..<Self.bandCount {
            if i < gainsDb.count {
                nextGains[i] = clampGain(gainsDb[i])
            }
        }
        _gainsDb = nextGains
        persistLocked()
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    @discardableResult
    func clearActivePreset(ifMatches presetId: String) -> [String: Any] {
        configLock.lock()
        if _activePresetId == presetId {
            _activePresetId = nil
            persistLocked()
        }
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    @discardableResult
    func setBandGain(bandIndex: Int, gainDb: Double) -> [String: Any] {
        configLock.lock()
        if bandIndex >= 0 && bandIndex < Self.bandCount {
            _gainsDb[bandIndex] = clampGain(gainDb)
            _activePresetId = nil
            persistLocked()
        }
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    @discardableResult
    func setPreamp(_ preampDb: Double) -> [String: Any] {
        configLock.lock()
        _preampDb = clampGain(preampDb)
        _activePresetId = nil
        persistLocked()
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    @discardableResult
    func setLimiterEnabled(_ enabled: Bool) -> [String: Any] {
        configLock.lock()
        _limiterEnabled = enabled
        persistLocked()
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    @discardableResult
    func reset() -> [String: Any] {
        configLock.lock()
        _preampDb = 0.0
        _gainsDb = Array(repeating: 0.0, count: Self.bandCount)
        _activePresetId = "flat"
        persistLocked()
        let snapshot = snapshotDictionaryLocked()
        configLock.unlock()
        notifyChanged(snapshot)
        return snapshot
    }

    func getCustomPresetsJson() -> String {
        return defaults.string(forKey: keyCustomPresets) ?? "[]"
    }

    func setCustomPresetsJson(_ json: String) {
        defaults.set(json, forKey: keyCustomPresets)
    }

    /// 生成与上游 playbackStatus.ts `parseEqualizer` 兼容的中文摘要
    func statusSummary() -> String {
        configLock.lock()
        let enabled = _enabled
        let preamp = _preampDb
        let limiter = _limiterEnabled
        let gains = _gainsDb
        configLock.unlock()

        guard enabled else { return "已关闭" }
        let isFlat = abs(preamp) < 1e-6 && gains.allSatisfy { abs($0) < 1e-6 }
        let preampStr = String(format: "%+.1f dB", preamp)
        let limiterStr = limiter ? "限幅器开" : "限幅器关"
        let bandsStr = gains.map { String(format: "%+.1f", $0) }.joined(separator: " ")
        let prefix = isFlat ? "已开启（平直）" : "已开启"
        return "\(prefix)，前级 \(preampStr)，\(limiterStr)，频段 \(bandsStr)"
    }

    // MARK: - Audio Thread DSP

    func prepare(sampleRate: Double, channelCount: Int) {
        guard sampleRate > 0, channelCount > 0 else { return }
        let safeChannels = min(max(channelCount, 1), 8)
        self.sampleRate = sampleRate
        self.channelCount = safeChannels
        let stateSize = safeChannels * Self.bandCount
        if z1.count != stateSize {
            z1 = Array(repeating: 0.0, count: stateSize)
            z2 = Array(repeating: 0.0, count: stateSize)
        } else {
            for i in 0..<stateSize {
                z1[i] = 0.0
                z2[i] = 0.0
            }
        }
        appliedVersion = 0
        syncConfigIfNeeded(immediate: true)
    }

    private func syncConfigIfNeeded(immediate: Bool) {
        guard configLock.try() else { return }
        let version = configVersion
        if version == appliedVersion {
            configLock.unlock()
            return
        }
        let enabled = _enabled
        let preampDb = _preampDb
        let limiter = _limiterEnabled
        let gains = _gainsDb
        configLock.unlock()

        appliedVersion = version
        audioEnabled = enabled
        audioLimiterEnabled = limiter
        targetPreampLinear = pow(10.0, preampDb / 20.0)
        if immediate {
            currentPreampLinear = targetPreampLinear
        }

        if enabled && sampleRate > 0 {
            for band in 0..<Self.bandCount {
                coeffs[band] = designBand(band: band, gainDb: gains[band], sampleRate: sampleRate)
            }
        }
    }

    private func designBand(band: Int, gainDb: Double, sampleRate: Double) -> [Double] {
        if abs(gainDb) < 1e-4 {
            return [1.0, 0.0, 0.0, 0.0, 0.0]
        }
        let freq = Self.frequencies[band]
        let nyquist = sampleRate * 0.49
        let clampedFreq = min(freq, nyquist)
        let a = pow(10.0, gainDb / 40.0)
        let w0 = 2.0 * Double.pi * clampedFreq / sampleRate
        let cosW0 = cos(w0)
        let sinW0 = sin(w0)

        if band == 0 {
            // Low Shelf
            let alpha = (sinW0 / 2.0) * Self.sqrt2
            let shelfAlpha = 2.0 * sqrt(a) * alpha
            return normalizeBiquad(
                b0: a * ((a + 1.0) - (a - 1.0) * cosW0 + shelfAlpha),
                b1: 2.0 * a * ((a - 1.0) - (a + 1.0) * cosW0),
                b2: a * ((a + 1.0) - (a - 1.0) * cosW0 - shelfAlpha),
                a1: -2.0 * ((a - 1.0) + (a + 1.0) * cosW0),
                a2: (a + 1.0) + (a - 1.0) * cosW0 - shelfAlpha,
                a0: (a + 1.0) + (a - 1.0) * cosW0 + shelfAlpha
            )
        } else if band == Self.bandCount - 1 {
            // High Shelf
            let alpha = (sinW0 / 2.0) * Self.sqrt2
            let shelfAlpha = 2.0 * sqrt(a) * alpha
            return normalizeBiquad(
                b0: a * ((a + 1.0) + (a - 1.0) * cosW0 + shelfAlpha),
                b1: -2.0 * a * ((a - 1.0) + (a + 1.0) * cosW0),
                b2: a * ((a + 1.0) + (a - 1.0) * cosW0 - shelfAlpha),
                a1: 2.0 * ((a - 1.0) - (a + 1.0) * cosW0),
                a2: (a + 1.0) - (a - 1.0) * cosW0 - shelfAlpha,
                a0: (a + 1.0) - (a - 1.0) * cosW0 + shelfAlpha
            )
        } else {
            // Peaking EQ
            let alpha = sinW0 / (2.0 * Self.peakingQ)
            return normalizeBiquad(
                b0: 1.0 + alpha * a,
                b1: -2.0 * cosW0,
                b2: 1.0 - alpha * a,
                a1: -2.0 * cosW0,
                a2: 1.0 - alpha / a,
                a0: 1.0 + alpha / a
            )
        }
    }

    private func normalizeBiquad(b0: Double, b1: Double, b2: Double, a1: Double, a2: Double, a0: Double) -> [Double] {
        guard a0.isFinite, a0 != 0.0 else {
            return [1.0, 0.0, 0.0, 0.0, 0.0]
        }
        let inv = 1.0 / a0
        let result = [b0 * inv, b1 * inv, b2 * inv, a1 * inv, a2 * inv]
        for v in result where !v.isFinite {
            return [1.0, 0.0, 0.0, 0.0, 0.0]
        }
        return result
    }

    /// 在 MTAudioProcessingTap 音频线程中就地处理 Float32 PCM 缓冲区
    func processBufferList(_ bufferList: UnsafeMutablePointer<AudioBufferList>, frames: CMItemCount) {
        syncConfigIfNeeded(immediate: false)
        guard audioEnabled, frames > 0 else { return }

        let buffers = UnsafeMutableAudioBufferListPointer(bufferList)
        let frameCount = Int(frames)
        guard !buffers.isEmpty else { return }

        let preampStart = currentPreampLinear
        let preampDelta = (targetPreampLinear - preampStart) / Double(max(frameCount, 1))
        let limiterOn = audioLimiterEnabled

        // Non-interleaved buffers (standard for AVPlayer MTAudioProcessingTap: 1 buffer per channel)
        if buffers.count > 1 || buffers[0].mNumberChannels == 1 {
            let activeChannels = min(buffers.count, channelCount)
            for ch in 0..<activeChannels {
                guard let rawData = buffers[ch].mData else { continue }
                let samplePtr = rawData.assumingMemoryBound(to: Float.self)
                let stateBase = ch * Self.bandCount

                var gain = preampStart
                for i in 0..<frameCount {
                    var x = Double(samplePtr[i]) * gain
                    gain += preampDelta

                    for band in 0..<Self.bandCount {
                        let c = coeffs[band]
                        let idx = stateBase + band
                        let y = c[0] * x + z1[idx]
                        z1[idx] = c[1] * x - c[3] * y + z2[idx]
                        z2[idx] = c[2] * x - c[4] * y
                        x = y
                    }

                    if limiterOn && abs(x) > 0.92 {
                        let sign = x >= 0 ? 1.0 : -1.0
                        let excess = (abs(x) - 0.92) / 0.08
                        x = sign * (0.92 + 0.08 * tanh(excess))
                    } else if x > 1.0 {
                        x = 1.0
                    } else if x < -1.0 {
                        x = -1.0
                    }
                    samplePtr[i] = Float(x)
                }
            }
        } else {
            // Interleaved fallback
            let interleavedChannels = min(Int(buffers[0].mNumberChannels), channelCount)
            guard interleavedChannels > 0, let rawData = buffers[0].mData else { return }
            let samplePtr = rawData.assumingMemoryBound(to: Float.self)

            var gain = preampStart
            for i in 0..<frameCount {
                for ch in 0..<interleavedChannels {
                    let pos = i * interleavedChannels + ch
                    var x = Double(samplePtr[pos]) * gain
                    let stateBase = ch * Self.bandCount

                    for band in 0..<Self.bandCount {
                        let c = coeffs[band]
                        let idx = stateBase + band
                        let y = c[0] * x + z1[idx]
                        z1[idx] = c[1] * x - c[3] * y + z2[idx]
                        z2[idx] = c[2] * x - c[4] * y
                        x = y
                    }

                    if limiterOn && abs(x) > 0.92 {
                        let sign = x >= 0 ? 1.0 : -1.0
                        let excess = (abs(x) - 0.92) / 0.08
                        x = sign * (0.92 + 0.08 * tanh(excess))
                    } else if x > 1.0 {
                        x = 1.0
                    } else if x < -1.0 {
                        x = -1.0
                    }
                    samplePtr[pos] = Float(x)
                }
                gain += preampDelta
            }
        }

        currentPreampLinear = targetPreampLinear
    }

    /// 供 FFmpeg 软解引擎（AVAudioEngine）直接处理非交错立体声 Float32 PCM
    func processNonInterleaved(
        left: UnsafeMutablePointer<Float>,
        right: UnsafeMutablePointer<Float>,
        frames: Int,
        sampleRate incomingSampleRate: Double
    ) {
        guard frames > 0 else { return }
        if incomingSampleRate > 0 && abs(incomingSampleRate - self.sampleRate) > 1.0 {
            prepare(sampleRate: incomingSampleRate, channelCount: 2)
        } else {
            syncConfigIfNeeded(immediate: false)
        }
        guard audioEnabled else { return }

        let preampStart = currentPreampLinear
        let preampDelta = (targetPreampLinear - preampStart) / Double(max(frames, 1))
        let limiterOn = audioLimiterEnabled
        let channels: [UnsafeMutablePointer<Float>] = [left, right]
        let activeChannels = min(channels.count, channelCount)

        for ch in 0..<activeChannels {
            let samplePtr = channels[ch]
            let stateBase = ch * Self.bandCount
            var gain = preampStart
            for i in 0..<frames {
                var x = Double(samplePtr[i]) * gain
                gain += preampDelta

                for band in 0..<Self.bandCount {
                    let c = coeffs[band]
                    let idx = stateBase + band
                    let y = c[0] * x + z1[idx]
                    z1[idx] = c[1] * x - c[3] * y + z2[idx]
                    z2[idx] = c[2] * x - c[4] * y
                    x = y
                }

                if limiterOn && abs(x) > 0.92 {
                    let sign = x >= 0 ? 1.0 : -1.0
                    let excess = (abs(x) - 0.92) / 0.08
                    x = sign * (0.92 + 0.08 * tanh(excess))
                } else if x > 1.0 {
                    x = 1.0
                } else if x < -1.0 {
                    x = -1.0
                }
                samplePtr[i] = Float(x)
            }
        }

        currentPreampLinear = targetPreampLinear
    }
}
