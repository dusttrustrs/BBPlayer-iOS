import UIKit
import CoreText
import CoreGraphics
import CoreImage
import Metal

// MARK: - 1:1 Upstream Constants (from AppleLyrics.kt / AMLL)

let kAppleAlignPosition: CGFloat = 0.35
let kAppleStaggerStepMs: Double = 50.0
let kAppleInactiveScale: CGFloat = 0.97
let kAppleMaxBlurPt: CGFloat = 5.0
let kAppleNarrowBlurFactor: CGFloat = 0.8
let kAppleNarrowViewportPt: CGFloat = 1024.0

/// 高亮行整组的不透明度；非逐字歌词的非高亮行整组压到 0.2
let kAppleActiveGroupAlpha: CGFloat = 0.85
let kAppleNonDynamicInactiveGroupAlpha: CGFloat = 0.2

/// 逐字歌词的明暗：非高亮 0.2，高亮行未唱部分 0.4、已唱部分 1
let kAppleDimAlpha: CGFloat = 0.2
let kAppleUnsungAlpha: CGFloat = 0.4
let kAppleSubLineAlpha: CGFloat = 0.3
let kAppleHoverAlpha: CGFloat = 0.067

/// 渐变过渡宽度占单词高度的比例（AMLL 默认 0.5）
let kAppleWordFadeWidth: CGFloat = 0.5
let kAppleWordFloatEm: CGFloat = 0.05
let kAppleWordFloatMinDurationMs: CGFloat = 1000.0

let kAppleActivateMs: Double = 300.0
let kAppleDeactivateMs: Double = 450.0
let kAppleBlurTransitionMs: Double = 400.0
let kAppleAutoAlignResumeDelayMs: Double = 500.0
let kAppleOverscanPt: CGFloat = 300.0
let kAppleMotionBufferRatio: CGFloat = 0.4
let kAppleLinePaddingHorizontal: CGFloat = 20.0

/// Compose exponentialDecay(frictionMultiplier = 0.73f) -> friction = 0.73 * 4.2 = 3.066 / sec (0.95 per 1/60s)
private let kAppleScrollDecayFriction: Double = 0.73 * 4.2

private let kApplePositionVisibilityThreshold: Double = 0.1
private let kAppleScaleVisibilityThreshold: Double = 0.0001

let kAppleCssEase = AppleCubicBezierEasing(0.25, 0.1, 0.25, 1.0)
let kAppleCssEaseOut = AppleCubicBezierEasing(0.0, 0.0, 0.58, 1.0)
private let kAppleEmphasisInEasing = AppleCubicBezierEasing(0.2, 0.4, 0.58, 1.0)
private let kAppleEmphasisOutEasing = AppleCubicBezierEasing(0.3, 0.0, 0.58, 1.0)

@inline(__always)
func appleLerp(_ start: CGFloat, _ stop: CGFloat, _ fraction: CGFloat) -> CGFloat {
    return start + (stop - start) * fraction
}

@inline(__always)
private func appleEmphasisEasing(_ x: CGFloat) -> CGFloat {
    if x < 0.5 {
        return kAppleEmphasisInEasing.transform(x / 0.5)
    } else {
        return 1.0 - kAppleEmphasisOutEasing.transform((x - 0.5) / 0.5)
    }
}

// MARK: - Metrics

enum AppleLyricsTextAlign: String {
    case left
    case center
    case right

    var nsTextAlignment: NSTextAlignment {
        switch self {
        case .left: return .left
        case .center: return .center
        case .right: return .right
        }
    }
}

enum AppleLyricsLineSpacing: String {
    case compact
    case normal
    case relaxed
}

final class AppleLyricsMetrics {
    let fontPx: CGFloat
    let fontFamily: String?
    let textAlign: AppleLyricsTextAlign
    let lineSpacing: AppleLyricsLineSpacing
    let mainFont: UIFont
    let subFont: UIFont
    let mainLineHeight: CGFloat
    let subLineHeight: CGFloat
    let linePaddingVertical: CGFloat
    let subLineGap: CGFloat
    let cornerRadius: CGFloat
    let dotMargin: CGFloat

    private static func resolveFont(size: CGFloat, weight: UIFont.Weight, family: String?) -> UIFont {
        let trimmed = family?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !trimmed.isEmpty {
            let descriptor = UIFontDescriptor(fontAttributes: [
                .family: trimmed,
                .traits: [UIFontDescriptor.TraitKey.weight: weight],
            ])
            let matched = UIFont(descriptor: descriptor, size: size)
            if matched.familyName.localizedCaseInsensitiveContains(trimmed)
                || matched.fontName.localizedCaseInsensitiveContains(trimmed) {
                return matched
            }
            if let direct = UIFont(name: trimmed, size: size) {
                return direct
            }
            if let firstMember = UIFont.fontNames(forFamilyName: trimmed).first,
               let familyFont = UIFont(name: firstMember, size: size) {
                return familyFont
            }
        }
        return UIFont.systemFont(ofSize: size, weight: weight)
    }

    init(
        fontPx: CGFloat,
        fontFamily: String? = nil,
        textAlign: AppleLyricsTextAlign = .left,
        lineSpacing: AppleLyricsLineSpacing = .normal
    ) {
        self.fontPx = fontPx
        let normalizedFamily = fontFamily?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.fontFamily = (normalizedFamily?.isEmpty == false) ? normalizedFamily : nil
        self.textAlign = textAlign
        self.lineSpacing = lineSpacing
        self.mainFont = Self.resolveFont(size: fontPx, weight: .bold, family: self.fontFamily)
        self.subFont = Self.resolveFont(size: fontPx * 0.5, weight: .medium, family: self.fontFamily)
        switch lineSpacing {
        case .compact:
            self.mainLineHeight = fontPx * 1.12
            self.subLineHeight = fontPx * 0.70
            self.linePaddingVertical = fontPx * 0.24
            self.subLineGap = fontPx * 0.16
            self.dotMargin = fontPx * 0.26
        case .normal:
            self.mainLineHeight = fontPx * 1.2
            self.subLineHeight = fontPx * 0.75
            self.linePaddingVertical = fontPx * 0.4
            self.subLineGap = fontPx * 0.3
            self.dotMargin = fontPx * 0.4
        case .relaxed:
            self.mainLineHeight = fontPx * 1.32
            self.subLineHeight = fontPx * 0.84
            self.linePaddingVertical = fontPx * 0.62
            self.subLineGap = fontPx * 0.44
            self.dotMargin = fontPx * 0.56
        }
        self.cornerRadius = fontPx * 0.25
    }
}

// MARK: - Analytical Physics Primitives (1:1 with Compose Spring / Tween / Decay)

struct AppleSpringSpec {
    let stiffness: Double
    let damping: Double
    let mass: Double
    let visibilityThreshold: Double

    static let slowPosition = AppleSpringSpec(
        stiffness: 90.0,
        damping: 15.0,
        mass: 0.9,
        visibilityThreshold: kApplePositionVisibilityThreshold
    )

    static let scale = AppleSpringSpec(
        stiffness: 100.0,
        damping: 25.0,
        mass: 2.0,
        visibilityThreshold: kAppleScaleVisibilityThreshold
    )

    static func position(intervalMs: Int64?) -> AppleSpringSpec {
        guard let interval = intervalMs else { return .slowPosition }
        let clamped = Double(min(max(interval, 100), 800))
        let ratio = pow(1.0 - (clamped - 100.0) / 700.0, 0.2)
        let stiffness = 170.0 + ratio * 50.0
        return AppleSpringSpec(
            stiffness: stiffness,
            damping: sqrt(stiffness) * 2.2,
            mass: 0.9,
            visibilityThreshold: kApplePositionVisibilityThreshold
        )
    }
}

final class AppleSpringValue {
    var value: Double
    var velocity: Double = 0.0
    private(set) var target: Double
    private var spec: AppleSpringSpec
    private var delayRemainingSec: Double = 0.0
    private(set) var isAnimating: Bool = false

    init(_ initial: Double, spec: AppleSpringSpec) {
        self.value = initial
        self.target = initial
        self.spec = spec
    }

    func snapTo(_ newValue: Double) {
        value = newValue
        target = newValue
        velocity = 0.0
        delayRemainingSec = 0.0
        isAnimating = false
    }

    func animateTo(_ newTarget: Double, spec: AppleSpringSpec, delayMs: Double = 0.0) {
        self.target = newTarget
        self.spec = spec
        self.delayRemainingSec = max(0.0, delayMs / 1000.0)
        if abs(value - newTarget) < spec.visibilityThreshold && abs(velocity) < spec.visibilityThreshold * 62.5 && delayRemainingSec <= 0.0 {
            value = newTarget
            velocity = 0.0
            isAnimating = false
        } else {
            isAnimating = true
        }
    }

    func step(dt rawDt: Double) {
        guard isAnimating else { return }
        var dt = min(max(rawDt, 0.0), 0.05)
        if delayRemainingSec > 0.0 {
            if dt <= delayRemainingSec {
                delayRemainingSec -= dt
                return
            } else {
                dt -= delayRemainingSec
                delayRemainingSec = 0.0
            }
        }
        if dt <= 0.0 { return }

        let x0 = value - target
        let v0 = velocity
        let m = spec.mass
        let k = spec.stiffness
        let c = spec.damping
        let omega0 = sqrt(k / m)
        let zeta = c / (2.0 * sqrt(k * m))

        let x: Double
        let v: Double
        if zeta < 1.0 - 1e-4 {
            let omegaD = omega0 * sqrt(1.0 - zeta * zeta)
            let decay = exp(-zeta * omega0 * dt)
            let cosT = cos(omegaD * dt)
            let sinT = sin(omegaD * dt)
            let a = x0
            let b = (v0 + zeta * omega0 * x0) / omegaD
            x = decay * (a * cosT + b * sinT)
            v = decay * ((b * omegaD - a * zeta * omega0) * cosT - (a * omegaD + b * zeta * omega0) * sinT)
        } else if zeta <= 1.0 + 1e-4 {
            let decay = exp(-omega0 * dt)
            let a = x0
            let b = v0 + omega0 * x0
            x = decay * (a + b * dt)
            v = decay * (b - omega0 * (a + b * dt))
        } else {
            let root = sqrt(zeta * zeta - 1.0)
            let r1 = omega0 * (-zeta + root)
            let r2 = omega0 * (-zeta - root)
            let c2 = (v0 - r1 * x0) / (r2 - r1)
            let c1 = x0 - c2
            let e1 = exp(r1 * dt)
            let e2 = exp(r2 * dt)
            x = c1 * e1 + c2 * e2
            v = c1 * r1 * e1 + c2 * r2 * e2
        }

        if abs(x) < spec.visibilityThreshold && abs(v) < spec.visibilityThreshold * 62.5 {
            value = target
            velocity = 0.0
            isAnimating = false
        } else {
            value = target + x
            velocity = v
        }
    }
}

final class AppleTweenValue {
    var value: Double
    private var startValue: Double
    private(set) var target: Double
    private var elapsedSec: Double = 0.0
    private var durationSec: Double = 0.0
    private var easing: AppleCubicBezierEasing = kAppleCssEase
    private(set) var isAnimating: Bool = false

    init(_ initial: Double) {
        self.value = initial
        self.startValue = initial
        self.target = initial
    }

    func snapTo(_ newValue: Double) {
        value = newValue
        startValue = newValue
        target = newValue
        elapsedSec = 0.0
        durationSec = 0.0
        isAnimating = false
    }

    func animateTo(_ newTarget: Double, durationMs: Double, easing: AppleCubicBezierEasing) {
        if abs(value - newTarget) < 1e-4 {
            snapTo(newTarget)
            return
        }
        startValue = value
        target = newTarget
        elapsedSec = 0.0
        durationSec = max(0.001, durationMs / 1000.0)
        self.easing = easing
        isAnimating = true
    }

    func step(dt rawDt: Double) {
        guard isAnimating else { return }
        let dt = min(max(rawDt, 0.0), 0.05)
        elapsedSec += dt
        if elapsedSec >= durationSec {
            value = target
            isAnimating = false
            return
        }
        let fraction = Double(easing.transform(CGFloat(elapsedSec / durationSec)))
        value = startValue + (target - startValue) * fraction
    }
}

final class AppleDecayScrollValue {
    var value: Double = 0.0
    private var velocity: Double = 0.0
    private var lowerBound: Double = -Double.greatestFiniteMagnitude
    private var upperBound: Double = Double.greatestFiniteMagnitude
    private(set) var isFlinging: Bool = false

    func updateBounds(lower: Double, upper: Double) {
        lowerBound = min(lower, upper)
        upperBound = max(lower, upper)
        value = min(max(value, lowerBound), upperBound)
    }

    func snapTo(_ newValue: Double) {
        velocity = 0.0
        isFlinging = false
        value = min(max(newValue, lowerBound), upperBound)
    }

    func resetToZeroUnbounded() {
        velocity = 0.0
        isFlinging = false
        lowerBound = -Double.greatestFiniteMagnitude
        upperBound = Double.greatestFiniteMagnitude
        value = 0.0
    }

    func startFling(velocity initialVelocity: Double) {
        self.velocity = initialVelocity
        self.isFlinging = abs(initialVelocity) > 1.0
    }

    func cancelFling() {
        velocity = 0.0
        isFlinging = false
    }

    /// Returns true if fling just finished on this step
    @discardableResult
    func step(dt rawDt: Double) -> Bool {
        guard isFlinging else { return false }
        let dt = min(max(rawDt, 0.0), 0.05)
        if dt <= 0.0 { return false }

        let decay = exp(-kAppleScrollDecayFriction * dt)
        let delta = velocity * (1.0 - decay) / kAppleScrollDecayFriction
        let nextVal = value + delta
        let nextVel = velocity * decay

        if nextVal <= lowerBound {
            value = lowerBound
            velocity = 0.0
            isFlinging = false
            return true
        } else if nextVal >= upperBound {
            value = upperBound
            velocity = 0.0
            isFlinging = false
            return true
        } else if abs(nextVel) < 2.0 {
            value = nextVal
            velocity = 0.0
            isFlinging = false
            return true
        } else {
            value = nextVal
            velocity = nextVel
            return false
        }
    }
}

// MARK: - Layout State (1:1 Port of LyricsLayoutState)

private enum AppleLayoutReason {
    case playbackTick
    case seek
    case rebuild
    case resize
    case config
    case interactionStart

    var disableStagger: Bool {
        return self != .playbackTick
    }
}

private enum AppleFocus {
    case line(Int)
    case interlude(Int)
}

final class AppleLyricsLayoutState {
    private let lines: [ApplePreparedLine]
    let count: Int

    let ys: [AppleSpringValue]
    let scales: [AppleSpringValue]
    let blurs: [AppleTweenValue]
    let actives: [AppleTweenValue]
    let dotsY: AppleSpringValue
    let userScroll = AppleDecayScrollValue()

    /// 是否已完成首次排版，之前各行都在原点，不能显示
    private(set) var isBuilt: Bool = false
    /// 当前间奏的演出时间轴，绘制间奏点时读取
    private(set) var dots: AppleInterludeDotsTimeline? = nil

    private var heights: [CGFloat]
    private var dotsHeight: CGFloat = 0.0
    private var viewport: CGFloat = 0.0
    private var widthPt: CGFloat = 0.0
    private var metrics: AppleLyricsMetrics? = nil

    private var snapshot: AppleTimelineSnapshot? = nil
    private var isPlaying: Bool = false
    private var currentInterlude: AppleLyricInterlude? = nil
    private var focus: AppleFocus = .line(0)

    private var autoAlignSuspended: Bool = false
    private var touchScrolled: Bool = false
    private var isDragging: Bool = false
    private var scrollEndAtMs: Double = 0.0

    private var posTargets: [Double]
    private var scaleTargets: [Double]
    private var blurTargets: [Double]
    private var activeTargets: [Double]
    private var dotsAnchorIndex: Int = Int.min

    private var lastBase: Double = 0.0
    private var lastFocalTop: Double = 0.0
    private var lastTotalHeight: Double = 0.0

    init(lines: [ApplePreparedLine]) {
        self.lines = lines
        self.count = lines.count
        self.ys = (0..<lines.count).map { _ in AppleSpringValue(0.0, spec: .slowPosition) }
        self.scales = (0..<lines.count).map { _ in AppleSpringValue(1.0, spec: .scale) }
        self.blurs = (0..<lines.count).map { _ in AppleTweenValue(0.0) }
        self.actives = (0..<lines.count).map { _ in AppleTweenValue(0.0) }
        self.dotsY = AppleSpringValue(0.0, spec: .slowPosition)
        self.heights = [CGFloat](repeating: 0.0, count: lines.count)
        self.posTargets = [Double](repeating: .nan, count: lines.count)
        self.scaleTargets = [Double](repeating: 1.0, count: lines.count)
        self.blurTargets = [Double](repeating: 0.0, count: lines.count)
        self.activeTargets = [Double](repeating: 0.0, count: lines.count)
    }

    func onMeasured(
        heights: [CGFloat],
        dotsHeight: CGFloat,
        viewport: CGFloat,
        widthPt: CGFloat,
        metrics: AppleLyricsMetrics
    ) {
        let changed = heights != self.heights ||
            abs(dotsHeight - self.dotsHeight) > 0.25 ||
            abs(viewport - self.viewport) > 0.25 ||
            abs(widthPt - self.widthPt) > 0.25 ||
            self.metrics !== metrics
        if !changed { return }

        self.heights = heights
        self.dotsHeight = dotsHeight
        self.viewport = viewport
        self.widthPt = widthPt
        self.metrics = metrics
        relayout(isBuilt ? .resize : .rebuild)
    }

    func onFrame(
        next: AppleTimelineSnapshot,
        playing: Bool,
        seeked: Bool,
        timeMs: Int64,
        uptimeMs: Double,
        dt: Double
    ) {
        let interlude = next.interlude
        if interlude !== currentInterlude || (seeked && interlude != nil) {
            currentInterlude = interlude
            if let it = interlude {
                let anchorMs = seeked ? timeMs : it.startMs
                let delayMs: Int64 = (!seeked && it.anchorIndex == -1) ? 0 : AppleInterludeDotsTimeline.enterHoldMs
                dots = AppleInterludeDotsTimeline(startMs: it.startMs, endMs: it.endMs, anchorMs: anchorMs, delayEndMs: delayMs)
            } else {
                dots = nil
            }
        }

        let previous = snapshot
        let playingChanged = playing != isPlaying
        snapshot = next
        isPlaying = playing

        if seeked {
            // 手指滑动挂起期间跳转不打断，等下一次换行再恢复
            if !touchScrolled {
                resumeAutoAlign()
            }
            relayout(isBuilt ? .seek : .rebuild)
        } else if previous == nil {
            relayout(.rebuild)
        } else if previous != next {
            let focusChanged = previous!.scrollToIndex != next.scrollToIndex ||
                (previous!.interlude == nil) != (next.interlude == nil)
            if focusChanged && autoAlignSuspended && !isDragging && !userScroll.isFlinging &&
                (uptimeMs - scrollEndAtMs) >= kAppleAutoAlignResumeDelayMs {
                resumeAutoAlign()
            }
            relayout(.playbackTick)
        } else if playingChanged {
            relayout(.config)
        }

        // 推进所有物理动画一步
        for i in 0..<count {
            ys[i].step(dt: dt)
            scales[i].step(dt: dt)
            blurs[i].step(dt: dt)
            actives[i].step(dt: dt)
        }
        dotsY.step(dt: dt)
        if userScroll.step(dt: dt) {
            scrollEndAtMs = uptimeMs
        }
    }

    private func relayout(_ reason: AppleLayoutReason) {
        guard let snap = snapshot, let metrics = metrics else { return }
        if count == 0 || viewport <= 0.0 { return }

        let interlude = snap.interlude
        let canShowDots = interlude != nil && dots?.canDisplay == true

        if autoAlignSuspended {
            // 挂起期间维持原焦点；离开间奏时顺延到间奏后的下一行
            if case let .interlude(anchorIdx) = focus, !canShowDots {
                focus = .line(min(max(anchorIdx + 1, 0), count - 1))
            }
        } else {
            if let it = interlude, canShowDots {
                focus = .interlude(it.anchorIndex)
            } else if let it = interlude {
                focus = .line(min(max(it.anchorIndex + 1, 0), count - 1))
            } else {
                focus = .line(min(max(snap.scrollToIndex, 0), count - 1))
            }
        }

        let interludeAnchor: Int?
        if canShowDots, let it = interlude {
            interludeAnchor = it.anchorIndex
        } else if case let .interlude(anchorIdx) = focus {
            interludeAnchor = anchorIdx
        } else {
            interludeAnchor = nil
        }

        let dotsTotal = Double(dotsHeight + metrics.dotMargin * 2.0)

        var prefix = [Double](repeating: 0.0, count: count + 1)
        for i in 0..<count {
            prefix[i + 1] = prefix[i] + Double(heights[i])
        }
        func lineTop(_ i: Int) -> Double {
            if let anchor = interludeAnchor, i > anchor {
                return prefix[i] + dotsTotal
            }
            return prefix[i]
        }

        let focalTop: Double
        let focalHeight: Double
        switch focus {
        case .line(let idx):
            focalTop = lineTop(idx)
            focalHeight = Double(heights[idx])
        case .interlude(let anchorIdx):
            focalTop = prefix[anchorIdx + 1]
            focalHeight = dotsTotal
        }

        let vp = Double(viewport)
        let base = vp * Double(kAppleAlignPosition) - focalHeight / 2.0 - focalTop
        lastBase = base
        lastFocalTop = focalTop
        lastTotalHeight = prefix[count] + (interludeAnchor != nil ? dotsTotal : 0.0)

        let scrollTo = min(max(snap.scrollToIndex, 0), count - 1)
        let latest = min(max(snap.latestIndex, 0), count - 1)
        let intervalMs: Int64? = (scrollTo > 0) ? (lines[scrollTo].startMs - lines[scrollTo - 1].startMs) : nil
        let posSpec: AppleSpringSpec
        if reason == .seek || reason == .rebuild || interlude != nil {
            posSpec = .slowPosition
        } else {
            posSpec = AppleSpringSpec.position(intervalMs: intervalMs)
        }

        let overscan = Double(kAppleOverscanPt) + vp * Double(kAppleMotionBufferRatio)
        let isNarrow = widthPt <= kAppleNarrowViewportPt

        var delayMs = 0.0
        var step = reason.disableStagger ? 0.0 : kAppleStaggerStepMs

        for i in 0..<count {
            let target = base + lineTop(i)
            let height = Double(heights[i])
            let isActive = snap.highlighted.contains(i) || (i >= scrollTo && i < latest)
            let inViewport = target <= vp + overscan && target + height >= -overscan

            animatePosition(i: i, target: target, delayMs: delayMs, spec: posSpec, reason: reason)
            animateScale(i: i, target: (!isActive && isPlaying) ? Double(kAppleInactiveScale) : 1.0, delayMs: delayMs)
            animateBlur(i: i, target: blurSigmaFor(i: i, isActive: isActive, inViewport: inViewport, scrollTo: scrollTo, latest: latest, isNarrow: isNarrow))
            animateActive(i: i, target: isActive ? 1.0 : 0.0)

            // 阶梯式延迟只在可见行之间累加，焦点之后逐行递减
            if target + height >= 0.0 {
                delayMs += step
                if i >= scrollTo {
                    step /= 1.05
                }
            }
        }

        if let anchor = interludeAnchor {
            let target = base + prefix[anchor + 1] + Double(metrics.dotMargin)
            let isNewInterlude = anchor != dotsAnchorIndex
            dotsAnchorIndex = anchor
            if reason == .playbackTick && !isNewInterlude {
                dotsY.animateTo(target, spec: posSpec)
            } else {
                dotsY.snapTo(target)
            }
        }

        if reason == .rebuild {
            isBuilt = true
        }
    }

    /// 返回 CSS 高斯标准差 sigma（pt），CIGaussianBlur 的 inputRadius 与之完全等价
    private func blurSigmaFor(
        i: Int,
        isActive: Bool,
        inViewport: Bool,
        scrollTo: Int,
        latest: Int,
        isNarrow: Bool
    ) -> Double {
        if touchScrolled || isActive || !inViewport { return 0.0 }
        let distance = (i < scrollTo) ? (scrollTo - i + 1) : abs(i - latest)
        var level = 1.0 + Double(distance)
        if isNarrow { level *= Double(kAppleNarrowBlurFactor) }
        return min(Double(kAppleMaxBlurPt), level)
    }

    private func animatePosition(i: Int, target: Double, delayMs: Double, spec: AppleSpringSpec, reason: AppleLayoutReason) {
        if posTargets[i] == target && reason != .rebuild { return }
        posTargets[i] = target
        let anim = ys[i]

        if reason == .rebuild {
            // 首次载入时从视口下方飞入
            anim.snapTo(target + Double(viewport))
            anim.animateTo(target, spec: spec)
            return
        }

        let vp = Double(viewport)
        let h = Double(heights[i])
        let isFar: (Double) -> Bool = { y in y + h < -vp || y > vp * 2.0 }
        if reason == .resize || (isFar(anim.value) && isFar(target)) {
            anim.snapTo(target)
            return
        }

        anim.animateTo(target, spec: spec, delayMs: delayMs)
    }

    private func animateScale(i: Int, target: Double, delayMs: Double) {
        if scaleTargets[i] == target { return }
        scaleTargets[i] = target
        scales[i].animateTo(target, spec: .scale, delayMs: delayMs)
    }

    private func animateBlur(i: Int, target: Double) {
        if blurTargets[i] == target { return }
        blurTargets[i] = target
        blurs[i].animateTo(target, durationMs: kAppleBlurTransitionMs, easing: kAppleCssEase)
    }

    private func animateActive(i: Int, target: Double) {
        if activeTargets[i] == target { return }
        activeTargets[i] = target
        let duration = (target > 0.0) ? kAppleActivateMs : kAppleDeactivateMs
        actives[i].animateTo(target, durationMs: duration, easing: kAppleCssEaseOut)
    }

    // MARK: - Touch Interaction

    func startDrag() {
        isDragging = true
        userScroll.cancelFling()
        autoAlignSuspended = true
        touchScrolled = true
        // 内容最多下拉到首行对齐焦点位置，最多上推到末尾停在视口中线
        let upper = max(0.0, lastFocalTop)
        let lower = -max(0.0, lastBase + lastTotalHeight - Double(viewport) / 2.0)
        userScroll.updateBounds(lower: lower, upper: upper)
        relayout(.interactionStart)
    }

    func dragBy(_ delta: CGFloat) {
        userScroll.snapTo(userScroll.value + Double(delta))
    }

    func endDrag(velocity: CGFloat, uptimeMs: Double) {
        isDragging = false
        scrollEndAtMs = uptimeMs
        userScroll.startFling(velocity: Double(velocity))
    }

    /// 点击歌词行时立即恢复自动对齐
    func resumeNow() {
        if !autoAlignSuspended { return }
        resumeAutoAlign()
        relayout(.playbackTick)
    }

    private func resumeAutoAlign() {
        if !autoAlignSuspended { return }
        userScroll.cancelFling()
        autoAlignSuspended = false
        touchScrolled = false
        let offset = userScroll.value
        for i in 0..<count {
            posTargets[i] = .nan
            ys[i].snapTo(ys[i].value + offset)
        }
        dotsY.snapTo(dotsY.value + offset)
        userScroll.resetToZeroUnbounded()
    }
}

// MARK: - CoreText Karaoke Layout & Rendering (1:1 Port of measureWord & drawLyricText)

struct AppleWordSegment {
    let charStart: Int
    let left: CGFloat
    let baselineY: CGFloat
    let ctLine: CTLine
    let width: CGFloat
    let ascent: CGFloat
    let descent: CGFloat
    let lineHeight: CGFloat
    let offsetInWord: CGFloat
}

struct AppleCharGlyph {
    let charOffset: Int
    let charX: CGFloat
    let baselineY: CGFloat
    let positionInWord: CGFloat
    let ctLine: CTLine
    let width: CGFloat
    let ascent: CGFloat
    let descent: CGFloat
}

struct AppleWordGlyphs {
    let segments: [AppleWordSegment]
    let width: CGFloat
    let chars: [AppleCharGlyph]
}

final class AppleMeasuredLineLayout {
    let line: ApplePreparedLine
    let contentWidth: CGFloat
    let mainHeight: CGFloat
    let subHeight: CGFloat
    let totalHeight: CGFloat
    let mainCTLines: [CTLine]
    let mainBaselines: [CGFloat]
    let mainOriginsX: [CGFloat]
    let subCTLines: [CTLine]
    let subBaselines: [CGFloat]
    let subOriginsX: [CGFloat]
    let words: [AppleWordGlyphs]
    let metrics: AppleLyricsMetrics

    init(line: ApplePreparedLine, maxWidth: CGFloat, metrics: AppleLyricsMetrics) {
        self.line = line
        self.metrics = metrics
        let innerWidth = max(1.0, maxWidth - kAppleLinePaddingHorizontal * 2.0)
        self.contentWidth = maxWidth

        // 1. 主歌词排版
        let (mLines, mBaselines, mOriginsX, mHeight, mRanges) = Self.layoutText(
            line.data.text,
            font: metrics.mainFont,
            lineHeight: metrics.mainLineHeight,
            maxWidth: innerWidth,
            alignment: metrics.textAlign.nsTextAlignment
        )
        self.mainCTLines = mLines
        self.mainBaselines = mBaselines
        self.mainOriginsX = mOriginsX
        self.mainHeight = mHeight

        // 2. 逐词/逐字独立排版（用于逐词上浮、羽化扫字与长音强调）
        if line.isDynamic && !mLines.isEmpty {
            let nsMain = line.data.text as NSString
            self.words = line.spans.map { span in
                Self.measureWord(
                    span: span,
                    nsMain: nsMain,
                    mainLines: mLines,
                    mainBaselines: mBaselines,
                    mainOriginsX: mOriginsX,
                    mainRanges: mRanges,
                    metrics: metrics
                )
            }
        } else {
            self.words = []
        }

        // 3. 翻译/罗马音排版
        if let subText = line.data.subText, !subText.isEmpty {
            let (sLines, sBaselines, sOriginsX, sHeight, _) = Self.layoutText(
                subText,
                font: metrics.subFont,
                lineHeight: metrics.subLineHeight,
                maxWidth: innerWidth,
                alignment: metrics.textAlign.nsTextAlignment
            )
            self.subCTLines = sLines
            self.subBaselines = sBaselines
            self.subOriginsX = sOriginsX
            self.subHeight = sHeight
        } else {
            self.subCTLines = []
            self.subBaselines = []
            self.subOriginsX = []
            self.subHeight = 0.0
        }

        let subBlock = (self.subHeight > 0.0) ? (metrics.subLineGap + self.subHeight) : 0.0
        self.totalHeight = metrics.linePaddingVertical * 2.0 + self.mainHeight + subBlock
    }

    private static func layoutText(
        _ text: String,
        font: UIFont,
        lineHeight: CGFloat,
        maxWidth: CGFloat,
        alignment: NSTextAlignment
    ) -> ([CTLine], [CGFloat], [CGFloat], CGFloat, [CFRange]) {
        guard !text.isEmpty else { return ([], [], [], 0.0, []) }
        let para = NSMutableParagraphStyle()
        para.minimumLineHeight = lineHeight
        para.maximumLineHeight = lineHeight
        para.lineBreakMode = .byWordWrapping
        para.alignment = alignment

        let attrs: [NSAttributedString.Key: Any] = [
            .font: font,
            .paragraphStyle: para,
            .foregroundColor: UIColor.white,
        ]
        let attrStr = NSAttributedString(string: text, attributes: attrs)
        let framesetter = CTFramesetterCreateWithAttributedString(attrStr)
        let tempHeight: CGFloat = 10000.0
        let path = CGPath(rect: CGRect(x: 0, y: 0, width: maxWidth, height: tempHeight), transform: nil)
        let ctFrame = CTFramesetterCreateFrame(framesetter, CFRangeMake(0, 0), path, nil)
        let ctLines = (CTFrameGetLines(ctFrame) as? [CTLine]) ?? []
        guard !ctLines.isEmpty else { return ([], [], [], 0.0, []) }

        var origins = [CGPoint](repeating: .zero, count: ctLines.count)
        CTFrameGetLineOrigins(ctFrame, CFRangeMake(0, 0), &origins)

        var baselines: [CGFloat] = []
        var originsX: [CGFloat] = []
        var ranges: [CFRange] = []
        baselines.reserveCapacity(ctLines.count)
        originsX.reserveCapacity(ctLines.count)
        ranges.reserveCapacity(ctLines.count)
        for i in 0..<ctLines.count {
            baselines.append(tempHeight - origins[i].y)
            originsX.append(origins[i].x)
            ranges.append(CTLineGetStringRange(ctLines[i]))
        }

        var lastAscent: CGFloat = 0
        var lastDescent: CGFloat = 0
        var lastLeading: CGFloat = 0
        CTLineGetTypographicBounds(ctLines[ctLines.count - 1], &lastAscent, &lastDescent, &lastLeading)
        let computedHeight = max(
            CGFloat(ctLines.count) * lineHeight,
            ceil(baselines[ctLines.count - 1] + lastDescent)
        )
        return (ctLines, baselines, originsX, computedHeight, ranges)
    }

    private static func lineIndex(forUtf16Offset offset: Int, ranges: [CFRange]) -> Int {
        for i in 0..<ranges.count {
            let r = ranges[i]
            if offset >= r.location && offset < r.location + r.length {
                return i
            }
        }
        return max(0, ranges.count - 1)
    }

    private static func rangeLeft(
        mainLine: CTLine,
        originX: CGFloat,
        nsMain: NSString,
        start: Int,
        end: Int
    ) -> CGFloat {
        var left = CGFloat.greatestFiniteMagnitude
        var offset = start
        let maxLen = nsMain.length
        let clampedEnd = min(end, maxLen)
        while offset < clampedEnd {
            let x = originX + CTLineGetOffsetForStringIndex(mainLine, offset, nil)
            if x < left { left = x }
            let unit = nsMain.character(at: offset)
            if unit >= 0xD800 && unit <= 0xDBFF && offset + 1 < clampedEnd {
                offset += 2
            } else {
                offset += 1
            }
        }
        return left == CGFloat.greatestFiniteMagnitude ? originX : left
    }

    private static func makeSingleCTLine(_ text: String, font: UIFont) -> (CTLine, CGFloat, CGFloat, CGFloat) {
        let attr = NSAttributedString(
            string: text,
            attributes: [
                .font: font,
                .foregroundColor: UIColor.white,
            ]
        )
        let ctLine = CTLineCreateWithAttributedString(attr)
        var ascent: CGFloat = 0
        var descent: CGFloat = 0
        var leading: CGFloat = 0
        let width = CGFloat(CTLineGetTypographicBounds(ctLine, &ascent, &descent, &leading))
        return (ctLine, width, ascent, descent)
    }

    private static func measureWord(
        span: ApplePreparedSpan,
        nsMain: NSString,
        mainLines: [CTLine],
        mainBaselines: [CGFloat],
        mainOriginsX: [CGFloat],
        mainRanges: [CFRange],
        metrics: AppleLyricsMetrics
    ) -> AppleWordGlyphs {
        let spanStart = span.data.charStart
        let spanEnd = min(span.data.charEnd, nsMain.length)
        if spanStart >= spanEnd {
            return AppleWordGlyphs(segments: [], width: 0, chars: [])
        }

        var segments: [AppleWordSegment] = []
        var totalWidth: CGFloat = 0.0
        var start = spanStart

        while start < spanEnd {
            let lineIdx = lineIndex(forUtf16Offset: start, ranges: mainRanges)
            let lineEnd = mainRanges[lineIdx].location + mainRanges[lineIdx].length
            let end = (lineEnd > start && lineEnd <= spanEnd) ? lineEnd : spanEnd
            let segText = nsMain.substring(with: NSRange(location: start, length: end - start))
            let (ctLine, width, ascent, descent) = makeSingleCTLine(segText, font: metrics.mainFont)
            let left = rangeLeft(
                mainLine: mainLines[lineIdx],
                originX: mainOriginsX[lineIdx],
                nsMain: nsMain,
                start: start,
                end: end
            )
            segments.append(
                AppleWordSegment(
                    charStart: start,
                    left: left,
                    baselineY: mainBaselines[lineIdx],
                    ctLine: ctLine,
                    width: width,
                    ascent: ascent,
                    descent: descent,
                    lineHeight: metrics.mainLineHeight,
                    offsetInWord: totalWidth
                )
            )
            totalWidth += width
            start = end
        }

        var chars: [AppleCharGlyph] = []
        if span.emphasis != nil {
            let spanText = span.data.text
            var idx = spanText.startIndex
            while idx < spanText.endIndex {
                let nextIdx = spanText.index(after: idx)
                let charStr = String(spanText[idx..<nextIdx])
                if !charStr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    let utf16Rel = spanText.utf16.distance(from: spanText.startIndex, to: idx)
                    let charOffset = spanStart + utf16Rel
                    let lineIdx = lineIndex(forUtf16Offset: charOffset, ranges: mainRanges)
                    let charX = mainOriginsX[lineIdx] + CTLineGetOffsetForStringIndex(mainLines[lineIdx], charOffset, nil)
                    let baselineY = mainBaselines[lineIdx]
                    let segment = segments.last { $0.charStart <= charOffset } ?? segments.first
                    let posInWord = (segment?.offsetInWord ?? 0.0) + (charX - (segment?.left ?? charX))
                    let (ctLine, width, ascent, descent) = makeSingleCTLine(charStr, font: metrics.mainFont)
                    chars.append(
                        AppleCharGlyph(
                            charOffset: charOffset,
                            charX: charX,
                            baselineY: baselineY,
                            positionInWord: posInWord,
                            ctLine: ctLine,
                            width: width,
                            ascent: ascent,
                            descent: descent
                        )
                    )
                }
                idx = nextIdx
            }
        }

        return AppleWordGlyphs(segments: segments, width: totalWidth, chars: chars)
    }

    // MARK: - CoreGraphics Drawing (Exact 1:1 with drawLyricText)

    func draw(in ctx: CGContext, progress: CGFloat, timeMs: Int64, color: UIColor) {
        let baseX = kAppleLinePaddingHorizontal
        let baseY = metrics.linePaddingVertical

        // 1. 绘制主歌词
        ctx.saveGState()
        ctx.translateBy(x: baseX, y: baseY)
        drawMainText(in: ctx, progress: progress, timeMs: timeMs, color: color)
        ctx.restoreGState()

        // 2. 绘制翻译 / 罗马音
        if !subCTLines.isEmpty {
            let subColor = color.withAlphaComponent(color.cgColor.alpha * kAppleSubLineAlpha)
            ctx.saveGState()
            ctx.translateBy(x: baseX, y: baseY + mainHeight + metrics.subLineGap)
            drawSolidCTLines(subCTLines, baselines: subBaselines, originsX: subOriginsX, color: subColor, in: ctx)
            ctx.restoreGState()
        }
    }

    private func drawMainText(in ctx: CGContext, progress: CGFloat, timeMs: Int64, color: UIColor) {
        let baseAlpha = color.cgColor.alpha

        // 非逐字歌词整行实色，明暗由整组透明度决定
        if !line.isDynamic || words.count != line.spans.count {
            drawSolidCTLines(mainCTLines, baselines: mainBaselines, originsX: mainOriginsX, color: color, in: ctx)
            return
        }

        // 非高亮行不读取播放时间，直接静态绘制
        if progress <= 0.0 {
            let dimColor = color.withAlphaComponent(baseAlpha * kAppleDimAlpha)
            drawSolidCTLines(mainCTLines, baselines: mainBaselines, originsX: mainOriginsX, color: dimColor, in: ctx)
            return
        }

        let bright = color.withAlphaComponent(baseAlpha * appleLerp(kAppleDimAlpha, 1.0, progress))
        let dark = color.withAlphaComponent(baseAlpha * appleLerp(kAppleDimAlpha, kAppleUnsungAlpha, progress))
        let em = metrics.fontPx
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let gradient = CGGradient(
            colorsSpace: colorSpace,
            colors: [bright.cgColor, dark.cgColor] as CFArray,
            locations: [0.0, 1.0]
        ) else { return }

        for i in 0..<line.spans.count {
            let span = line.spans[i]
            let word = words[i]
            guard let firstSeg = word.segments.first else { continue }

            let width = word.width
            let fade = max(1.0, firstSeg.lineHeight * kAppleWordFadeWidth)
            let duration = CGFloat(max(Int64(1), span.data.endMs - span.data.startMs))
            let elapsed = CGFloat(timeMs - span.data.startMs)

            // 渐变中心从词首匀速扫到词尾，两端各留出半个过渡宽度；跨行的词按片段宽度依次扫过
            let rawCenter = (elapsed / duration) * width
            let center = min(max(rawCenter, -fade * 0.5), width + fade * 0.5)

            if let emphasis = span.emphasis, !word.chars.isEmpty {
                // 长音强调：逐字依次放大、发光并互相推开，最后一个词效果更强
                let count = word.chars.count
                let fCount = CGFloat(count)
                for (k, ch) in word.chars.enumerated() {
                    let fk = CGFloat(k)
                    let charElapsed = elapsed - emphasis.durationMs / 2.5 / fCount * fk
                    let glowT = appleClamp01(charElapsed / emphasis.durationMs)
                    let trans = appleEmphasisEasing(glowT) * progress
                    let floatT = appleClamp01(charElapsed / (emphasis.durationMs * 1.4))
                    let floatY = -(sin(floatT * CGFloat.pi) * 0.05 + floatT * 0.05) * em * progress
                    let scale = 1.0 + trans * 0.1 * emphasis.amount
                    let offsetX = -trans * 0.03 * emphasis.amount * (fCount / 2.0 - fk) * em
                    let offsetY = -trans * 0.025 * emphasis.amount * em
                    let glow = trans * emphasis.blur

                    let startX = center - fade * 0.5 - ch.positionInWord
                    let endX = center + fade * 0.5 - ch.positionInWord

                    let pivotX = ch.width * 0.5
                    let pivotY = (ch.descent - ch.ascent) * 0.5

                    ctx.saveGState()
                    ctx.translateBy(x: ch.charX + offsetX + pivotX, y: ch.baselineY + offsetY + floatY + pivotY)
                    ctx.scaleBy(x: scale, y: scale)
                    ctx.translateBy(x: -pivotX, y: -pivotY)

                    // 1) 柔和发光阴影（仅渲染阴影，避免污染半透明前景色）
                    if glow > 0.01 {
                        let shadowBlur = min(0.3, emphasis.blur * 0.3) * em
                        let shadowColor = color.withAlphaComponent(min(1.0, glow))
                        ctx.saveGState()
                        ctx.setShadow(offset: CGSize(width: -10000.0, height: 0.0), blur: shadowBlur, color: shadowColor.cgColor)
                        ctx.translateBy(x: 10000.0, y: 0.0)
                        ctx.scaleBy(x: 1.0, y: -1.0)
                        ctx.textMatrix = .identity
                        ctx.textPosition = .zero
                        CTLineDraw(ch.ctLine, ctx)
                        ctx.restoreGState()
                    }

                    // 2) 羽化渐变填充字形
                    drawGradientCTLine(
                        ch.ctLine,
                        width: ch.width,
                        ascent: ch.ascent,
                        descent: ch.descent,
                        em: em,
                        gradient: gradient,
                        startX: startX,
                        endX: endX,
                        in: ctx
                    )
                    ctx.restoreGState()
                }
            } else {
                // 普通逐字上浮 + 羽化渐变扫字
                let floatT = appleClamp01(elapsed / max(kAppleWordFloatMinDurationMs, duration))
                let lift = -kAppleCssEaseOut.transform(floatT) * kAppleWordFloatEm * em * progress

                for seg in word.segments {
                    let startX = center - fade * 0.5 - seg.offsetInWord
                    let endX = center + fade * 0.5 - seg.offsetInWord

                    ctx.saveGState()
                    ctx.translateBy(x: seg.left, y: seg.baselineY + lift)
                    drawGradientCTLine(
                        seg.ctLine,
                        width: seg.width,
                        ascent: seg.ascent,
                        descent: seg.descent,
                        em: em,
                        gradient: gradient,
                        startX: startX,
                        endX: endX,
                        in: ctx
                    )
                    ctx.restoreGState()
                }
            }
        }
    }

    private func drawGradientCTLine(
        _ ctLine: CTLine,
        width: CGFloat,
        ascent: CGFloat,
        descent: CGFloat,
        em: CGFloat,
        gradient: CGGradient,
        startX: CGFloat,
        endX: CGFloat,
        in ctx: CGContext
    ) {
        let pad = max(4.0, em * 0.25)
        let layerRect = CGRect(
            x: -pad,
            y: -ascent - pad,
            width: width + pad * 2.0,
            height: ascent + descent + pad * 2.0
        )
        ctx.beginTransparencyLayer(in: layerRect, auxiliaryInfo: nil)
        ctx.saveGState()
        ctx.scaleBy(x: 1.0, y: -1.0)
        ctx.textMatrix = .identity
        ctx.textPosition = .zero
        CTLineDraw(ctLine, ctx)
        ctx.restoreGState()

        ctx.setBlendMode(.sourceIn)
        ctx.drawLinearGradient(
            gradient,
            start: CGPoint(x: startX, y: 0.0),
            end: CGPoint(x: endX, y: 0.0),
            options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        )
        ctx.endTransparencyLayer()
    }

    private func drawSolidCTLines(
        _ lines: [CTLine],
        baselines: [CGFloat],
        originsX: [CGFloat],
        color: UIColor,
        in ctx: CGContext
    ) {
        guard !lines.isEmpty else { return }
        let fullRect = CGRect(x: -4.0, y: -4.0, width: contentWidth + 8.0, height: max(mainHeight, subHeight) + 16.0)
        ctx.beginTransparencyLayer(in: fullRect, auxiliaryInfo: nil)
        for i in 0..<lines.count {
            ctx.saveGState()
            ctx.translateBy(x: originsX[i], y: baselines[i])
            ctx.scaleBy(x: 1.0, y: -1.0)
            ctx.textMatrix = .identity
            ctx.textPosition = .zero
            CTLineDraw(lines[i], ctx)
            ctx.restoreGState()
        }
        ctx.setBlendMode(.sourceIn)
        ctx.setFillColor(color.cgColor)
        ctx.fill(fullRect)
        ctx.endTransparencyLayer()
    }
}

// MARK: - GPU Metal Gaussian Blur Engine (1:1 Gaussian Sigma)

final class AppleGaussianBlurEngine {
    static let shared = AppleGaussianBlurEngine()

    /// Extra padding around blurred line images so Gaussian halos never clip at edges (3 * MAX_BLUR_PT = 15pt -> 18pt)
    static let blurPaddingPt: CGFloat = 18.0
    /// 1.5x scale is visually indistinguishable from 3x under Gaussian blur (sigma >= 0.5pt) while 4x faster on GPU
    static let blurRenderScale: CGFloat = 1.5

    private let ciContext: CIContext

    private init() {
        if let device = MTLCreateSystemDefaultDevice() {
            self.ciContext = CIContext(mtlDevice: device, options: [.cacheIntermediates: false])
        } else {
            self.ciContext = CIContext(options: [.cacheIntermediates: false])
        }
    }

    func renderSnapshot(
        layout: AppleMeasuredLineLayout,
        progress: CGFloat,
        timeMs: Int64,
        color: UIColor
    ) -> CGImage? {
        let pad = Self.blurPaddingPt
        let size = CGSize(
            width: layout.contentWidth + pad * 2.0,
            height: layout.totalHeight + pad * 2.0
        )
        guard size.width > 1.0 && size.height > 1.0 else { return nil }

        let format = UIGraphicsImageRendererFormat()
        format.scale = Self.blurRenderScale
        format.opaque = false
        let renderer = UIGraphicsImageRenderer(size: size, format: format)
        let img = renderer.image { rendererCtx in
            let ctx = rendererCtx.cgContext
            ctx.translateBy(x: pad, y: pad)
            layout.draw(in: ctx, progress: progress, timeMs: timeMs, color: color)
        }
        return img.cgImage
    }

    func blur(cgImage: CGImage, sigmaPt: CGFloat) -> CGImage? {
        guard sigmaPt > 0.01 else { return cgImage }
        let input = CIImage(cgImage: cgImage)
        let radiusPx = Double(sigmaPt * Self.blurRenderScale)
        guard let filter = CIFilter(name: "CIGaussianBlur") else { return cgImage }
        filter.setValue(input, forKey: kCIInputImageKey)
        filter.setValue(radiusPx, forKey: kCIInputRadiusKey)
        guard let output = filter.outputImage else { return cgImage }
        let cropped = output.cropped(to: input.extent)
        return ciContext.createCGImage(cropped, from: input.extent)
    }
}
