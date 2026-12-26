import Foundation
import AVFoundation
import Accelerate

class AudioSpectrumAnalyzer {
    static let shared = AudioSpectrumAnalyzer()
    
    // Configuration
    private let fftSize: Int = 1024
    private lazy var log2n = vDSP_Length(log2(Float(fftSize)))
    
    // Buffers and Setup
    private var fftSetup: vDSP_DFT_Setup?
    private let hannWindow: [Float]
    
    // Safe data storage ensuring thread safety (Tap runs on audio thread)
    private var frequencyData = [Float](repeating: 0, count: 512) // fftSize / 2
    private let lock = NSLock()
    private var lastReadTime: TimeInterval = 0

    var isRecentlyConsumed: Bool {
        guard lock.try() else { return true }
        let elapsed = Date().timeIntervalSinceReferenceDate - lastReadTime
        lock.unlock()
        return elapsed >= 0 && elapsed < 1.5
    }
    
    private init() {
        fftSetup = vDSP_DFT_zop_CreateSetup(nil, vDSP_Length(fftSize), vDSP_DFT_Direction.FORWARD)
        var window = [Float](repeating: 0, count: fftSize)
        vDSP_hann_window(&window, vDSP_Length(fftSize), Int32(vDSP_HANN_NORM))
        hannWindow = window
    }
    
    deinit {
        if let setup = fftSetup {
            vDSP_DFT_DestroySetup(setup)
        }
    }
    
    // MARK: - Tap Creation
    
    func createTap() -> MTAudioProcessingTap? {
        var callbacks = MTAudioProcessingTapCallbacks(
            version: kMTAudioProcessingTapCallbacksVersion_0,
            clientInfo: nil,
            init: { (tap, clientInfo, tapStorageOut) in
                // Init
            },
            finalize: { (tap) in
                // Finalize
            },
            prepare: { (tap, maxFrames, format) in
                let sr = format.pointee.mSampleRate
                let ch = Int(format.pointee.mChannelsPerFrame)
                EqualizerDsp.shared.prepare(sampleRate: sr, channelCount: ch)
                AudioQualityManager.shared.updateLiveFormat(sampleRate: sr, channelCount: ch)
            },
            unprepare: { (tap) in
                // Unprepare
            },
            process: { (tap, numberFrames, flags, bufferListInOut, numberFramesOut, flagsOut) in
                // Process
                let status = MTAudioProcessingTapGetSourceAudio(tap, numberFrames, bufferListInOut, flagsOut, nil, numberFramesOut)
                
                if status == noErr {
                    EqualizerDsp.shared.processBufferList(bufferListInOut, frames: numberFrames)
                    AudioSpectrumAnalyzer.shared.processAudio(bufferList: bufferListInOut, frames: numberFrames)
                }
            }
        )
        
        var tap: Unmanaged<MTAudioProcessingTap>?
        let err = MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PreEffects, &tap)
        
        if err == noErr {
            return tap?.takeRetainedValue()
        }
        
        return nil
    }
    
    // MARK: - Processing
    
    // Called from Audio Thread - performance critical!
    private func processAudio(bufferList: UnsafeMutablePointer<AudioBufferList>, frames: CMItemCount) {
        let buffers = UnsafeMutableAudioBufferListPointer(bufferList)
        guard let firstBuffer = buffers.first, let dataPointer = firstBuffer.mData else { return }
        let floatPointer = dataPointer.assumingMemoryBound(to: Float.self)
        processMonoFloatSamples(floatPointer, count: Int(frames))
    }

    /// 供 FFmpeg 软解引擎与 MTAudioProcessingTap 共用的单声道 Float32 FFT 频谱分析入口
    func processMonoFloatSamples(_ floatPointer: UnsafePointer<Float>, count: Int) {
        guard count > 0, let setup = fftSetup else { return }
        let captureSize = min(count, fftSize)

        var realIn = [Float](repeating: 0, count: fftSize)
        var imagIn = [Float](repeating: 0, count: fftSize)
        var realOut = [Float](repeating: 0, count: fftSize)
        var imagOut = [Float](repeating: 0, count: fftSize)

        for i in 0..<captureSize {
            realIn[i] = floatPointer[i] * hannWindow[i]
        }

        vDSP_DFT_Execute(setup, &realIn, &imagIn, &realOut, &imagOut)

        var magnitudes = [Float](repeating: 0, count: fftSize)
        realOut.withUnsafeMutableBufferPointer { rBuf in
            imagOut.withUnsafeMutableBufferPointer { iBuf in
                guard let rp = rBuf.baseAddress, let ip = iBuf.baseAddress else { return }
                var splitComplex = DSPSplitComplex(realp: rp, imagp: ip)
                vDSP_zvabs(&splitComplex, 1, &magnitudes, 1, vDSP_Length(fftSize))
            }
        }

        var normalized = [Float](repeating: 0, count: fftSize)
        // 补偿单边 FFT 与 Hann 窗相干衰减（4.0 / fftSize），对齐 Android 频谱动态范围
        var scale = 4.0 / Float(fftSize)
        vDSP_vsmul(magnitudes, 1, &scale, &normalized, 1, vDSP_Length(fftSize))

        let validCount = fftSize / 2
        if lock.try() {
            for i in 0..<validCount {
                frequencyData[i] = max(normalized[i], frequencyData[i] * 0.65)
            }
            lock.unlock()
        }
    }
    
    // MARK: - Public Accessor
    
    func fillSpectrumData(destination: UnsafeMutablePointer<Float32>, count: Int) {
        lock.lock()
        defer { lock.unlock() }
        lastReadTime = Date().timeIntervalSinceReferenceDate
        
        let copyCount = min(count, frequencyData.count)
        // Safe copy
        for i in 0..<copyCount {
            destination[i] = frequencyData[i]
        }
        
        // Zero pad if destination is larger
        if count > copyCount {
            for i in copyCount..<count {
                destination[i] = 0
            }
        }
    }
}
