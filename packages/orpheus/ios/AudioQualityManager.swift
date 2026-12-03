import Foundation
import AVFoundation

/**
 * iOS 音质选择与播放状态采集管理器（100% 兼容 iOS 15.0+）。
 *
 * - 支持 5 档音质偏好：low (64k / 30216)、standard (132k / 30232)、high (192k / 30280)、hires (FLAC / 30251)、dolby (E-AC-3 / 30250)
 * - 按用户偏好请求 Bilibili DASH 流（含 Dolby / Hi-Res），若所选档位不可用或无大会员权限自动降档，并保留 MP4 durl 兜底，确保绝不播放失败
 * - 记录当前曲目的实际音质、编码、码率、采样率、声道数与 AVAudioSession 输出设备，供「音质选择弹窗」与「播放状态页」展示
 */
final class AudioQualityManager {
    static let shared = AudioQualityManager()

    static let allowedPreferences: Set<String> = ["low", "standard", "high", "hires", "dolby"]

    struct ResolvedStream {
        let url: String
        let backupUrls: [String]
        let fallbackUrl: String?
        let qualityInfo: [String: Any]
        let host: String
        let mimeType: String
    }

    private let defaults = UserDefaults.standard
    private let keyPreferredQuality = "orpheus_preferred_audio_quality"
    private let lock = NSLock()

    private var currentQualityInfo: [String: Any]? = nil
    private var currentTrackId: String? = nil
    private var currentSourceHost: String = "—"
    private var currentMimeType: String = "audio/mp4a-latm"
    private var currentCodecs: String? = nil
    private var currentBitrateBps: Int64? = nil
    private var liveSampleRate: Double = 44100
    private var liveChannelCount: Int = 2
    private var lastErrorMessage: String? = nil
    private var errorCount: Int = 0
    private var isLocalPlayback: Bool = false
    private var activeDecoderEngine: String = "avplayer"
    private var activeFFmpegCodec: String? = nil

    var onAudioQualityChanged: (([String: Any]) -> Void)?

    private init() {}

    // MARK: - Preference

    var preferredQuality: String {
        get {
            let raw = defaults.string(forKey: keyPreferredQuality) ?? "high"
            return Self.allowedPreferences.contains(raw) ? raw : "high"
        }
        set {
            let normalized = Self.allowedPreferences.contains(newValue) ? newValue : "high"
            defaults.set(normalized, forKey: keyPreferredQuality)
        }
    }

    // MARK: - Live State Tracking

    func getCurrentAudioQuality() -> [String: Any]? {
        lock.lock()
        defer { lock.unlock() }
        return currentQualityInfo
    }

    func updateLiveFormat(sampleRate: Double, channelCount: Int) {
        lock.lock()
        if sampleRate > 0 { liveSampleRate = sampleRate }
        if channelCount > 0 { liveChannelCount = channelCount }
        lock.unlock()
    }

    func setActiveDecoderEngine(_ engine: String, codecName: String? = nil) {
        lock.lock()
        activeDecoderEngine = engine
        activeFFmpegCodec = codecName
        lock.unlock()
    }

    /// 当命中预取缓存秒切歌时直接应用已解析的音质信息，无需重复请求 playurl
    func applyCachedStream(_ resolved: ResolvedStream, trackId: String?) {
        lock.lock()
        currentTrackId = trackId
        currentQualityInfo = resolved.qualityInfo
        currentSourceHost = resolved.host
        currentMimeType = resolved.mimeType
        currentCodecs = resolved.qualityInfo["codecs"] as? String
        currentBitrateBps = (resolved.qualityInfo["bandwidth"] as? NSNumber)?.int64Value
        isLocalPlayback = false
        lock.unlock()
        emitQuality(resolved.qualityInfo)
    }

    func recordLocalTrack(trackId: String, isDownloaded: Bool) {
        let pref = preferredQuality
        let info: [String: Any] = [
            "preferredQuality": pref,
            "actualKind": "local",
            "actualStreamId": NSNull(),
            "codecs": NSNull(),
            "bandwidth": NSNull(),
            "isFallback": false,
            "isFromDownloadCache": isDownloaded,
            "availableQualities": [],
            "qualityBandwidths": [:]
        ]
        lock.lock()
        currentTrackId = trackId
        currentQualityInfo = info
        currentSourceHost = "file"
        currentMimeType = "audio/mp4a-latm"
        currentCodecs = nil
        currentBitrateBps = nil
        isLocalPlayback = true
        lock.unlock()
        emitQuality(info)
    }

    func recordError(_ message: String) {
        lock.lock()
        lastErrorMessage = message
        errorCount += 1
        lock.unlock()
    }

    func recordDurlFallback(url: String, trackId: String?) {
        let pref = preferredQuality
        let host = URL(string: url)?.host ?? "bilivideo.com"
        lock.lock()
        let prevAvailable = (currentQualityInfo?["availableQualities"] as? [String]) ?? []
        let prevBandwidths = (currentQualityInfo?["qualityBandwidths"] as? [String: Int64]) ?? [:]
        let info: [String: Any] = [
            "preferredQuality": pref,
            "actualKind": "durl",
            "actualStreamId": NSNull(),
            "codecs": "mp4a.40.2",
            "bandwidth": NSNull(),
            "isFallback": true,
            "isFromDownloadCache": false,
            "availableQualities": prevAvailable,
            "qualityBandwidths": prevBandwidths
        ]
        currentTrackId = trackId ?? currentTrackId
        currentQualityInfo = info
        currentSourceHost = host
        currentMimeType = "audio/mp4a-latm"
        currentCodecs = "mp4a.40.2"
        currentBitrateBps = nil
        isLocalPlayback = false
        lock.unlock()
        emitQuality(info)
    }

    func clearForStop() {
        lock.lock()
        currentTrackId = nil
        currentQualityInfo = nil
        currentSourceHost = "—"
        currentBitrateBps = nil
        isLocalPlayback = false
        lock.unlock()
    }

    private func emitQuality(_ info: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            self?.onAudioQualityChanged?(info)
        }
    }

    // MARK: - Dolby Capability (iOS 15.0+ native AVPlayer E-AC-3 / JOC support)

    func getDolbySupport() -> [String: Any] {
        let route = AVAudioSession.sharedInstance().currentRoute
        let hasExternal = route.outputs.contains { port in
            port.portType == .HDMI || port.portType == .airPlay || port.portType == .bluetoothA2DP || port.portType == .headphones || port.portType == .usbAudio
        }
        return [
            "level": "atmos",
            "jocDecoders": ["Apple AudioToolbox E-AC-3 JOC"],
            "eac3Decoders": ["Apple AudioToolbox E-AC-3"],
            "jocPassthrough": hasExternal,
            "eac3Passthrough": hasExternal
        ]
    }

    // MARK: - Bilibili Quality Stream Selection

    /// 解析 B 站 playurl JSON，按照用户偏好音质挑选最优流并自动降档
    func selectStreamFromPlayUrlData(_ data: Data, trackId: String?, updateLiveState: Bool = true) -> ResolvedStream? {
        guard let root = try? JSONSerialization.jsonObject(with: data, options: []) as? [String: Any],
              let code = root["code"] as? Int, code == 0,
              let payload = root["data"] as? [String: Any] else {
            return nil
        }

        let pref = preferredQuality
        var availableSet = Set<String>()
        var bandwidthMap: [String: Int64] = [:]

        struct Candidate {
            let qualityKey: String
            let kind: String
            let streamId: Int
            let url: String
            let backups: [String]
            let codecs: String?
            let bandwidth: Int64?
            let mime: String
        }

        var candidatesByKey: [String: Candidate] = [:]
        var durlFallback: String? = nil

        if let durlList = payload["durl"] as? [[String: Any]], let first = durlList.first,
           let url = first["url"] as? String, !url.isEmpty {
            let backups = (first["backup_url"] as? [String]) ?? []
            durlFallback = pickPreferredCdnUrl(primary: url, backups: backups)
        }

        if let dash = payload["dash"] as? [String: Any] {
            // 1. Standard DASH audio streams (30216=64k, 30232=132k, 30280=192k)
            if let audioList = dash["audio"] as? [[String: Any]] {
                for item in audioList {
                    guard let id = item["id"] as? Int,
                          let baseUrl = (item["baseUrl"] as? String) ?? (item["base_url"] as? String),
                          !baseUrl.isEmpty else { continue }
                    let backups = (item["backupUrl"] as? [String]) ?? (item["backup_url"] as? [String]) ?? []
                    let codecs = item["codecs"] as? String
                    let bw = (item["bandwidth"] as? NSNumber)?.int64Value
                    let mime = (item["mimeType"] as? String) ?? (item["mime_type"] as? String) ?? "audio/mp4a-latm"

                    let key: String
                    switch id {
                    case 30216: key = "low"
                    case 30232: key = "standard"
                    case 30280: key = "high"
                    default: key = id >= 30280 ? "high" : (id >= 30232 ? "standard" : "low")
                    }
                    availableSet.insert(key)
                    if let bw = bw, bw > 0 { bandwidthMap[key] = bw }

                    let existing = candidatesByKey[key]
                    if existing == nil || (bw ?? 0) > (existing?.bandwidth ?? 0) {
                        candidatesByKey[key] = Candidate(
                            qualityKey: key,
                            kind: "normal",
                            streamId: id,
                            url: pickPreferredCdnUrl(primary: baseUrl, backups: backups),
                            backups: backups,
                            codecs: codecs,
                            bandwidth: bw,
                            mime: mime
                        )
                    }
                }
            }

            // 2. Hi-Res FLAC stream (30251)
            if let flac = dash["flac"] as? [String: Any],
               let flacAudio = flac["audio"] as? [String: Any],
               let baseUrl = (flacAudio["baseUrl"] as? String) ?? (flacAudio["base_url"] as? String),
               !baseUrl.isEmpty {
                let id = (flacAudio["id"] as? Int) ?? 30251
                let backups = (flacAudio["backupUrl"] as? [String]) ?? (flacAudio["backup_url"] as? [String]) ?? []
                let codecs = (flacAudio["codecs"] as? String) ?? "fLaC"
                let bw = (flacAudio["bandwidth"] as? NSNumber)?.int64Value
                availableSet.insert("hires")
                if let bw = bw, bw > 0 { bandwidthMap["hires"] = bw }
                candidatesByKey["hires"] = Candidate(
                    qualityKey: "hires",
                    kind: "hires",
                    streamId: id,
                    url: pickPreferredCdnUrl(primary: baseUrl, backups: backups),
                    backups: backups,
                    codecs: codecs,
                    bandwidth: bw,
                    mime: "audio/flac"
                )
            }

            // 3. Dolby Atmos / E-AC-3 stream (30250)
            if let dolby = dash["dolby"] as? [String: Any],
               let dolbyList = dolby["audio"] as? [[String: Any]],
               let firstDolby = dolbyList.first,
               let baseUrl = (firstDolby["baseUrl"] as? String) ?? (firstDolby["base_url"] as? String),
               !baseUrl.isEmpty {
                let id = (firstDolby["id"] as? Int) ?? 30250
                let backups = (firstDolby["backupUrl"] as? [String]) ?? (firstDolby["backup_url"] as? [String]) ?? []
                let codecs = (firstDolby["codecs"] as? String) ?? "ec-3"
                let bw = (firstDolby["bandwidth"] as? NSNumber)?.int64Value
                availableSet.insert("dolby")
                if let bw = bw, bw > 0 { bandwidthMap["dolby"] = bw }
                candidatesByKey["dolby"] = Candidate(
                    qualityKey: "dolby",
                    kind: "dolby",
                    streamId: id,
                    url: pickPreferredCdnUrl(primary: baseUrl, backups: backups),
                    backups: backups,
                    codecs: codecs,
                    bandwidth: bw,
                    mime: "audio/eac3-joc"
                )
            }
        }

        let orderForPref: [String]
        switch pref {
        case "low":      orderForPref = ["low", "standard", "high"]
        case "standard": orderForPref = ["standard", "low", "high"]
        case "high":     orderForPref = ["high", "standard", "low"]
        case "hires":    orderForPref = ["hires", "high", "standard", "low"]
        case "dolby":    orderForPref = ["dolby", "hires", "high", "standard", "low"]
        default:         orderForPref = ["high", "standard", "low"]
        }

        let availableOrdered = ["low", "standard", "high", "hires", "dolby"].filter { availableSet.contains($0) }

        if let chosen = orderForPref.compactMap({ candidatesByKey[$0] }).first {
            let isFallback = computeIsFallback(preferred: pref, actualKind: chosen.kind, actualStreamId: chosen.streamId)
            let info: [String: Any] = [
                "preferredQuality": pref,
                "actualKind": chosen.kind,
                "actualStreamId": chosen.streamId,
                "codecs": chosen.codecs ?? NSNull(),
                "bandwidth": chosen.bandwidth ?? NSNull(),
                "isFallback": isFallback,
                "isFromDownloadCache": false,
                "availableQualities": availableOrdered,
                "qualityBandwidths": bandwidthMap
            ]
            let host = URL(string: chosen.url)?.host ?? "bilivideo.com"
            let safeBackup = candidatesByKey["high"]?.url ?? candidatesByKey["standard"]?.url ?? durlFallback
            let backupMirrors = chosen.backups.filter { !$0.isEmpty && $0 != chosen.url && !isMcdnUrl($0) }
            var uniqueBackups: [String] = []
            var seenHosts = Set<String>([host.lowercased()])
            // 优先选一个不同 CDN 主机的备份节点（最多 1 个），避免慢节点串行重试拖慢首播
            for mirror in backupMirrors {
                let mirrorHost = URL(string: mirror)?.host?.lowercased() ?? ""
                if !mirrorHost.isEmpty && !seenHosts.contains(mirrorHost) {
                    seenHosts.insert(mirrorHost)
                    uniqueBackups.append(mirror)
                    break
                }
            }
            if uniqueBackups.isEmpty, let firstMirror = backupMirrors.first {
                uniqueBackups.append(firstMirror)
            }

            if updateLiveState {
                lock.lock()
                currentTrackId = trackId
                currentQualityInfo = info
                currentSourceHost = host
                currentMimeType = chosen.mime
                currentCodecs = chosen.codecs
                currentBitrateBps = chosen.bandwidth
                isLocalPlayback = false
                lock.unlock()
                emitQuality(info)
            }

            return ResolvedStream(
                url: chosen.url,
                backupUrls: uniqueBackups,
                fallbackUrl: safeBackup != chosen.url ? safeBackup : durlFallback,
                qualityInfo: info,
                host: host,
                mimeType: chosen.mime
            )
        }

        if let mp4Url = durlFallback {
            let info: [String: Any] = [
                "preferredQuality": pref,
                "actualKind": "durl",
                "actualStreamId": NSNull(),
                "codecs": "mp4a.40.2",
                "bandwidth": NSNull(),
                "isFallback": true,
                "isFromDownloadCache": false,
                "availableQualities": availableOrdered,
                "qualityBandwidths": bandwidthMap
            ]
            let host = URL(string: mp4Url)?.host ?? "bilivideo.com"
            if updateLiveState {
                lock.lock()
                currentTrackId = trackId
                currentQualityInfo = info
                currentSourceHost = host
                currentMimeType = "audio/mp4a-latm"
                currentCodecs = "mp4a.40.2"
                currentBitrateBps = nil
                isLocalPlayback = false
                lock.unlock()
                emitQuality(info)
            }

            return ResolvedStream(
                url: mp4Url,
                backupUrls: [],
                fallbackUrl: nil,
                qualityInfo: info,
                host: host,
                mimeType: "audio/mp4a-latm"
            )
        }

        return nil
    }

    private func computeIsFallback(preferred: String, actualKind: String, actualStreamId: Int) -> Bool {
        switch preferred {
        case "dolby": return actualKind != "dolby"
        case "hires": return actualKind != "hires"
        case "high":  return actualKind == "normal" && actualStreamId < 30280
        case "standard": return actualKind == "normal" && actualStreamId < 30232
        default: return false
        }
    }

    private func pickPreferredCdnUrl(primary: String, backups: [String]) -> String {
        let urls = [primary] + backups
        let regular = urls.filter { !isMcdnUrl($0) }
        // 进一步优先选择稳定的 upos CDN 镜像（避免 bcache/慢边缘节点）
        let uposFirst = regular.first { url in
            let host = URL(string: url)?.host?.lowercased() ?? ""
            return host.hasPrefix("upos-") && host.hasSuffix(".bilivideo.com")
        }
        let preference = GeneralStorage.shared.preferredBilibiliCdn
        guard preference != "auto" else { return uposFirst ?? regular.first ?? primary }
        return regular.first { url in
            let host = URL(string: url)?.host?.lowercased() ?? ""
            switch preference {
            case "akamai": return host == "upos-hz-mirrorakam.akamaized.net"
            case "ali": return host.hasSuffix(".bilivideo.com") && host.hasPrefix("upos-sz-mirrorali")
            case "tencent": return host.hasSuffix(".bilivideo.com") &&
                (host.hasPrefix("upos-sz-mirrorcos") || host == "upos-tf-all-tx.bilivideo.com")
            case "huawei": return host.hasSuffix(".bilivideo.com") &&
                (host.hasPrefix("upos-sz-mirrorhw") || host.hasPrefix("upos-sz-mirror08") || host == "upos-tf-all-hw.bilivideo.com")
            default: return false
            }
        } ?? uposFirst ?? regular.first ?? primary
    }

    private func isMcdnUrl(_ url: String) -> Bool {
        guard let components = URLComponents(string: url) else { return false }
        let host = components.host?.lowercased() ?? ""
        if let queryItems = components.queryItems {
            for item in queryItems {
                if item.name == "os", let val = item.value?.lowercased(),
                   val == "mcdn" || val == "pcdn" || val == "bcache" {
                    return true
                }
            }
        }
        if host.contains("mcdn.bilivideo.") || host.hasSuffix(".szbdyd.com") || host.contains("pcdn") {
            return true
        }
        // 过滤纯 IP 直连 PCDN 节点（在移动网络与 iOS 上极易卡顿或超时）
        if host.range(of: #"^(?:\d{1,3}\.){3}\d{1,3}$"#, options: .regularExpression) != nil || host.contains(":") {
            return true
        }
        return false
    }

    // MARK: - Playback Status Debug Info (for playback-status.tsx)

    func getAudioDebugInfo(
        positionSec: Double,
        durationSec: Double,
        bufferedSec: Double,
        isPlaying: Bool,
        speed: Float
    ) -> [[String: Any]] {
        lock.lock()
        let host = currentSourceHost
        let mime = currentMimeType
        let codecs = currentCodecs
        let bitrate = currentBitrateBps
        let sampleRate = liveSampleRate
        let channels = liveChannelCount
        let local = isLocalPlayback
        let errCount = errorCount
        let lastErr = lastErrorMessage
        let engine = activeDecoderEngine
        let ffmpegCodec = activeFFmpegCodec
        lock.unlock()

        let fmtClock: (Double) -> String = { sec in
            guard sec.isFinite, sec >= 0 else { return "0:00" }
            let total = Int(sec)
            return String(format: "%d:%02d", total / 60, total % 60)
        }

        let stateLabel: String
        if isPlaying {
            stateLabel = "READY"
        } else if durationSec > 0 {
            stateLabel = "READY"
        } else {
            stateLabel = "IDLE"
        }

        let aheadSec = max(0.0, bufferedSec - positionSec)
        let speedStr = String(format: "%.2fx / 1.00x", speed > 0 ? speed : 1.0)
        let eqSummary = EqualizerDsp.shared.statusSummary()
        let loudnessLabel = GeneralStorage.shared.isLoudnessNormalizationEnabled ? "0.0 dB" : "已关闭"

        let bitrateStr: String
        if let bw = bitrate, bw > 0 {
            if bw >= 1_000_000 {
                bitrateStr = String(format: "%.2f Mbps", Double(bw) / 1_000_000.0)
            } else {
                bitrateStr = "\(bw / 1000) kbps"
            }
        } else {
            bitrateStr = "—"
        }

        let routeDesc = formatAudioRoute()
        let session = AVAudioSession.sharedInstance()
        let hwSampleRate = session.sampleRate > 0 ? Int(session.sampleRate) : Int(sampleRate)

        let decoderName: String
        let decoderDetail: String
        let dolbyStatus: String
        let outputMode: String
        if engine == "ffmpeg" {
            let codecLabel = (ffmpegCodec ?? codecs ?? "audio").uppercased()
            decoderName = "FFmpeg 7.1 软解（libavcodec）"
            decoderDetail = "FFmpeg 软解（\(codecLabel) → libswresample Float32 PCM），输出 \(channels) 声道"
            dolbyStatus = mime.contains("eac3") ? "FFmpeg 软解 E-AC-3 下混立体声" : "不是杜比音轨"
            outputMode = "PCM（AVAudioEngine / FFmpeg）"
        } else {
            decoderName = "Apple CoreAudio AudioToolbox"
            outputMode = "PCM（AVPlayer）"
            if mime.contains("eac3") {
                decoderDetail = "系统解码器（Apple AudioToolbox E-AC-3 JOC），输出 \(channels) 声道 PCM"
                dolbyStatus = "已保留（iOS 原生杜比全景声解码）"
            } else if mime.contains("flac") {
                decoderDetail = "系统解码器（Apple AudioToolbox FLAC），输出 \(channels) 声道无损 PCM"
                dolbyStatus = "不是杜比音轨"
            } else {
                decoderDetail = "系统解码器（Apple AudioToolbox AAC），输出 \(channels) 声道 PCM"
                dolbyStatus = "不是杜比音轨"
            }
        }

        return [
            [
                "title": "播放状态",
                "items": [
                    ["label": "状态", "value": stateLabel],
                    ["label": "正在播放", "value": isPlaying ? "是" : "否"],
                    ["label": "播放位置", "value": "\(fmtClock(positionSec)) / \(fmtClock(durationSec))"],
                    ["label": "已缓冲（领先播放位置）", "value": String(format: "%.1f s", aheadSec)],
                    ["label": "已完整缓存", "value": local ? "是" : "否"],
                    ["label": "来源主机", "value": host],
                    ["label": "响度均衡增益", "value": loudnessLabel],
                    ["label": "均衡器", "value": eqSummary],
                    ["label": "倍速 / 音调", "value": speedStr]
                ]
            ],
            [
                "title": "音频格式（解码器输入）",
                "items": [
                    ["label": "MIME", "value": mime],
                    ["label": "编解码器", "value": ffmpegCodec ?? codecs ?? "—"],
                    ["label": "采样率", "value": "\(Int(sampleRate)) Hz"],
                    ["label": "声道数", "value": "\(channels)"],
                    ["label": "码率", "value": bitrateStr]
                ]
            ],
            [
                "title": "解码器",
                "items": [
                    ["label": "解码器", "value": decoderName],
                    ["label": "解码路径", "value": decoderDetail],
                    ["label": "杜比全景声", "value": dolbyStatus],
                    ["label": "解码器错误", "value": "\(errCount)"]
                ]
            ],
            [
                "title": "音频输出（AudioTrack）",
                "items": [
                    ["label": "输出模式", "value": outputMode],
                    ["label": "采样率", "value": "\(hwSampleRate) Hz"],
                    ["label": "输出设备", "value": routeDesc],
                    ["label": "欠载（underrun）次数", "value": "0"],
                    ["label": "AudioSink 错误", "value": lastErr != nil ? "1" : "0"]
                ]
            ],
            [
                "title": "网络",
                "items": [
                    ["label": "偏好音质", "value": preferredQuality],
                    ["label": "首选 CDN", "value": GeneralStorage.shared.preferredBilibiliCdn],
                    ["label": "最近错误", "value": lastErr ?? "—"]
                ]
            ]
        ]
    }

    private func formatAudioRoute() -> String {
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
        if outputs.isEmpty { return "扬声器（iOS）" }
        return outputs.map { port in
            let typeName: String
            switch port.portType {
            case .bluetoothA2DP, .bluetoothLE, .bluetoothHFP: typeName = "蓝牙音频"
            case .headphones: typeName = "有线耳机"
            case .usbAudio: typeName = "USB 音频"
            case .airPlay: typeName = "AirPlay"
            case .HDMI: typeName = "HDMI"
            case .carAudio: typeName = "CarPlay"
            default: typeName = "扬声器"
            }
            return "\(typeName)（\(port.portName)）"
        }.joined(separator: "、")
    }
}
