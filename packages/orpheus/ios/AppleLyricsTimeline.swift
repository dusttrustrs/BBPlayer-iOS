import Foundation
import CoreGraphics

struct AppleLyricSpanData {
    let text: String
    let startMs: Int64
    let endMs: Int64
    /// UTF-16 offset in line.text (matches NSString / CoreText CFRange indices 1:1 with JVM String.length)
    let charStart: Int
    let charEnd: Int
}

struct AppleLyricLineData {
    let startMs: Int64
    let endMs: Int64
    let text: String
    let subText: String?
    let spans: [AppleLyricSpanData]
}

/// 长音强调的参数，算法与 AMLL 的 calculateEmphasizeParams 及上游 LyricsTimeline.kt 完全一致
struct AppleLyricEmphasis {
    let amount: CGFloat
    let blur: CGFloat
    let durationMs: CGFloat
}

struct ApplePreparedSpan {
    let data: AppleLyricSpanData
    let emphasis: AppleLyricEmphasis?
}

struct ApplePreparedLine {
    let data: AppleLyricLineData
    /// 修正后的结束时间：没有给出结束时间的行（普通 LRC）用下一行开始时间兜底
    let endMs: Int64
    let spans: [ApplePreparedSpan]

    var startMs: Int64 { data.startMs }
    var isDynamic: Bool { !spans.isEmpty }
}

final class AppleLyricInterlude: Equatable {
    let startMs: Int64
    let endMs: Int64
    let anchorIndex: Int

    init(startMs: Int64, endMs: Int64, anchorIndex: Int) {
        self.startMs = startMs
        self.endMs = endMs
        self.anchorIndex = anchorIndex
    }

    static func == (lhs: AppleLyricInterlude, rhs: AppleLyricInterlude) -> Bool {
        return lhs === rhs
    }
}

/// 某一时刻的歌词状态，规则与 AMLL 的 TimelineController / 上游 LyricsTimeline.kt 一致：
/// - 一行开始后会一直亮到下一行开始（唱完不熄灭），重叠的行可以同时高亮
/// - 处于间奏且没有行正在播放时清空高亮
struct AppleTimelineSnapshot: Equatable {
    let scrollToIndex: Int
    let latestIndex: Int
    let highlighted: [Int]
    let interlude: AppleLyricInterlude?
}

private let kDefaultLineDurationMs: Int64 = 5000
private let kEmphasisMinDurationMs: Int64 = 1000
private let kMinInterludeGapMs: Int64 = 7000

func prepareAppleLyricLines(_ lines: [AppleLyricLineData]) -> [ApplePreparedLine] {
    return lines.enumerated().map { index, line in
        let nextStart: Int64? = (index + 1 < lines.count) ? lines[index + 1].startMs : nil
        let endMs: Int64
        if line.endMs > line.startMs {
            endMs = line.endMs
        } else if let ns = nextStart, ns > line.startMs {
            endMs = ns
        } else {
            endMs = line.startMs + kDefaultLineDurationMs
        }

        let lastWordIndex = line.spans.lastIndex { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty } ?? -1
        let spans = line.spans.enumerated().map { spanIndex, span in
            ApplePreparedSpan(
                data: span,
                emphasis: appleEmphasisOf(span, isLastWord: spanIndex == lastWordIndex)
            )
        }
        return ApplePreparedLine(data: line, endMs: endMs, spans: spans)
    }
}

private func appleEmphasisOf(_ span: AppleLyricSpanData, isLastWord: Bool) -> AppleLyricEmphasis? {
    let duration = span.endMs - span.startMs
    let word = span.text.trimmingCharacters(in: .whitespacesAndNewlines)
    let shouldEmphasize: Bool
    if appleIsCjk(word) {
        shouldEmphasize = duration >= kEmphasisMinDurationMs
    } else {
        let len = (word as NSString).length
        shouldEmphasize = duration >= kEmphasisMinDurationMs && len >= 2 && len <= 7
    }
    if !shouldEmphasize { return nil }

    var du = max(CGFloat(1000.0), CGFloat(duration))
    var amount = du / 2000.0
    amount = (amount > 1.0) ? sqrt(amount) : (amount * amount * amount)
    var blur = du / 3000.0
    blur = (blur > 1.0) ? sqrt(blur) : (blur * blur * blur)
    amount *= 0.6
    blur *= 0.5
    // 为了演出效果，给最后一个词应用更强的效果
    if isLastWord {
        amount *= 1.6
        blur *= 1.5
        du *= 1.2
    }
    return AppleLyricEmphasis(
        amount: min(amount, 1.2),
        blur: min(blur, 0.8),
        durationMs: du
    )
}

private func appleIsCjk(_ text: String) -> Bool {
    if text.isEmpty { return false }
    for scalar in text.unicodeScalars {
        let v = scalar.value
        if (0x4E00...0x9FFF).contains(v) ||      // CJK Unified Ideographs (Han)
            (0x3400...0x4DBF).contains(v) ||     // CJK Extension A
            (0x20000...0x2FA1F).contains(v) ||   // CJK Extensions B-F & Compatibility
            (0xF900...0xFAFF).contains(v) ||     // CJK Compatibility Ideographs
            (0x3040...0x309F).contains(v) ||     // Hiragana
            (0x30A0...0x30FF).contains(v) ||     // Katakana
            (0x31F0...0x31FF).contains(v) ||     // Katakana Phonetic Extensions
            (0xAC00...0xD7AF).contains(v) ||     // Hangul Syllables
            (0x1100...0x11FF).contains(v) ||     // Hangul Jamo
            (0x3130...0x318F).contains(v) {      // Hangul Compatibility Jamo
            return true
        }
    }
    return false
}

final class AppleLyricsTimeline {
    private let lines: [ApplePreparedLine]
    let interludes: [AppleLyricInterlude]
    /// prefixMaxEnd[i] 为第 0 ~ i 行的最晚结束时间，用来判断还需不需要继续往前找重叠的行
    private let prefixMaxEnd: [Int64]

    init(lines: [ApplePreparedLine]) {
        self.lines = lines

        var prefix = [Int64](repeating: Int64.min, count: lines.count)
        var maxEnd = Int64.min
        for i in 0..<lines.count {
            maxEnd = max(maxEnd, lines[i].endMs)
            prefix[i] = maxEnd
        }
        self.prefixMaxEnd = prefix

        // 按前缀最大结束时间扫描区间并集，产出与任何歌词行都不重叠的间奏区间
        var result: [AppleLyricInterlude] = []
        if !lines.isEmpty {
            var scanMaxEnd: Int64 = 0
            for i in -1..<(lines.count - 1) {
                if i >= 0 {
                    scanMaxEnd = max(scanMaxEnd, lines[i].endMs)
                }
                let gapEnd = max(scanMaxEnd, lines[i + 1].startMs)
                if gapEnd - scanMaxEnd >= kMinInterludeGapMs {
                    result.append(AppleLyricInterlude(startMs: scanMaxEnd, endMs: gapEnd, anchorIndex: i))
                }
            }
        }
        self.interludes = result
    }

    func snapshotAt(_ timeMs: Int64) -> AppleTimelineSnapshot {
        let interlude = interludes.first { timeMs >= $0.startMs && timeMs < $0.endMs }

        // 最后一行真正开始过（且时长不为零）的歌词作为锚点
        var anchor = lastStartedIndex(timeMs)
        while anchor >= 0 && lines[anchor].endMs <= lines[anchor].startMs {
            anchor -= 1
        }
        if anchor < 0 {
            return AppleTimelineSnapshot(
                scrollToIndex: 0,
                latestIndex: 0,
                highlighted: [],
                interlude: interlude
            )
        }

        // 锚点开始时还没唱完的行会一直亮到下一行开始
        let anchorStart = lines[anchor].startMs
        var highlighted: [Int] = []
        highlighted.reserveCapacity(2)
        var isAnyPlaying = false
        var i = anchor
        // 更早的行都已在锚点开始前结束时停止回扫
        while i >= 0 && prefixMaxEnd[i] > anchorStart {
            let line = lines[i]
            if line.endMs > anchorStart {
                highlighted.insert(i, at: 0)
                if line.startMs <= timeMs && line.endMs > timeMs {
                    isAnyPlaying = true
                }
            }
            i -= 1
        }

        let scrollToIndex = highlighted.first ?? anchor
        // 间奏期间没有行在播放时清空高亮
        if interlude != nil && !isAnyPlaying {
            highlighted.removeAll(keepingCapacity: true)
        }

        return AppleTimelineSnapshot(
            scrollToIndex: scrollToIndex,
            latestIndex: highlighted.last ?? scrollToIndex,
            highlighted: highlighted,
            interlude: interlude
        )
    }

    private func lastStartedIndex(_ timeMs: Int64) -> Int {
        var lo = 0
        var hi = lines.count - 1
        var ans = -1
        while lo <= hi {
            let mid = (lo + hi) >> 1
            if lines[mid].startMs <= timeMs {
                ans = mid
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        return ans
    }
}
