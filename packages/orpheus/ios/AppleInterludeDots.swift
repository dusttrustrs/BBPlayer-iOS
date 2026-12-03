import UIKit
import CoreGraphics

/// Exact CSS cubic-bezier(x1, y1, x2, y2) solver matching Jetpack Compose CubicBezierEasing
struct AppleCubicBezierEasing {
    let x1: Double
    let y1: Double
    let x2: Double
    let y2: Double

    init(_ x1: Double, _ y1: Double, _ x2: Double, _ y2: Double) {
        self.x1 = x1
        self.y1 = y1
        self.x2 = x2
        self.y2 = y2
    }

    @inline(__always)
    private func sampleX(_ u: Double) -> Double {
        let inv = 1.0 - u
        return 3.0 * inv * inv * u * x1 + 3.0 * inv * u * u * x2 + u * u * u
    }

    @inline(__always)
    private func sampleY(_ u: Double) -> Double {
        let inv = 1.0 - u
        return 3.0 * inv * inv * u * y1 + 3.0 * inv * u * u * y2 + u * u * u
    }

    @inline(__always)
    private func sampleDerivativeX(_ u: Double) -> Double {
        let inv = 1.0 - u
        return 3.0 * inv * inv * x1 + 6.0 * inv * u * (x2 - x1) + 3.0 * u * u * (1.0 - x2)
    }

    func transform(_ x: CGFloat) -> CGFloat {
        let t = Double(x)
        if t <= 0.0 { return 0.0 }
        if t >= 1.0 { return 1.0 }

        var u = t
        for _ in 0..<6 {
            let err = sampleX(u) - t
            if abs(err) < 1e-6 {
                return CGFloat(sampleY(u))
            }
            let d = sampleDerivativeX(u)
            if abs(d) < 1e-6 { break }
            u = min(max(u - err / d, 0.0), 1.0)
        }

        // Monotonic binary search fallback
        var lo = 0.0
        var hi = 1.0
        u = t
        for _ in 0..<18 {
            let midX = sampleX(u)
            if abs(midX - t) < 1e-6 { break }
            if midX < t {
                lo = u
            } else {
                hi = u
            }
            u = 0.5 * (lo + hi)
        }
        return CGFloat(sampleY(u))
    }
}

@inline(__always)
func appleClamp01(_ value: CGFloat) -> CGFloat {
    return min(max(value, 0.0), 1.0)
}

/// 间奏点在某一时刻的外观
final class AppleInterludeDotsFrame {
    var opacity: CGFloat = 0.0
    var scale: CGFloat = 1.0
    var dotOpacities: [CGFloat] = [0.0, 0.0, 0.0]
}

/// 间奏点的演出时间轴，1:1 移植自上游 InterludeDots.kt (AMLL InterludeDotsBase)：
/// 入场淡入 -> 三颗圆点依次点亮并整体呼吸缩放 -> 放大蓄力后缩小退场。
final class AppleInterludeDotsTimeline {
    /// 正常进入间奏时的入场等待；首行之前的间奏不等待
    static let enterHoldMs: Int64 = 500
    static let dotCount: Int = 3

    private static let dot3TrailingMs: Int64 = 750
    private static let exitPhase1Ms: Int64 = 750
    private static let exitPhase2Ms: Int64 = 250
    private static let exitTotalMs: Int64 = exitPhase1Ms + exitPhase2Ms
    private static let exitFadeMs: Int64 = 250
    private static let enterFadeMs: Int64 = 180
    private static let dotEnterFadeMs: Int64 = 750
    private static let dotEnterStaggerMs: Int64 = 80
    private static let dotEnterTotalMs: Int64 = Int64(dotCount - 1) * dotEnterStaggerMs + dotEnterFadeMs
    private static let breatheBasePeriodMs: Int64 = 4000
    private static let fallbackHoldThresholdMs: Int64 = 3000
    private static let breatheMaxScale: CGFloat = 1.25
    private static let breatheMinScale: CGFloat = 0.4
    private static let dotInactiveOpacity: CGFloat = 0.2
    private static let dotActiveOpacity: CGFloat = 0.9

    private static let lightingEasing = AppleCubicBezierEasing(0.56, 0.01, 0.45, 1.0)
    private static let enterFadeEasing = AppleCubicBezierEasing(0.59, 0.02, 0.07, 1.0)
    private static let exitPhase1Easing = AppleCubicBezierEasing(0.14, 0.06, 0.25, 1.0)
    private static let exitPhase2Easing = AppleCubicBezierEasing(0.29, 0.03, 1.0, 0.38)
    private static let exitFadeEasing = AppleCubicBezierEasing(0.43, 0.08, 0.83, 0.31)

    private let anchorMs: Int64
    private let delayEndMs: Int64
    private var isPerforming: Bool = false
    private var isBreathing: Bool = false
    private var bodyEndMs: Int64 = 0
    private var totalEndMs: Int64 = 0
    private var breathePeriodMs: Double = Double(breatheBasePeriodMs)
    private var segmentMs: Int64 = 0
    private var dot3DurationMs: Int64 = 0
    private var dot3Target: CGFloat = 1.0

    init(startMs: Int64, endMs: Int64, anchorMs: Int64, delayEndMs: Int64) {
        self.anchorMs = anchorMs
        self.delayEndMs = delayEndMs
        let remainingMs = max(0, endMs - anchorMs)
        let bodyMs = remainingMs - delayEndMs - Self.exitTotalMs
        // 连进退场都不足以支撑时不显示
        if bodyMs >= Self.dotEnterTotalMs {
            isPerforming = true
            bodyEndMs = delayEndMs + bodyMs
            totalEndMs = bodyEndMs + Self.exitTotalMs
            if bodyMs < Self.fallbackHoldThresholdMs {
                dot3Target = 1.0
            } else {
                isBreathing = true
                let cycles = max(1.0, floor(Double(bodyMs) / Double(Self.breatheBasePeriodMs)))
                breathePeriodMs = Double(bodyMs) / cycles
                segmentMs = Int64((Double(bodyMs + Self.dot3TrailingMs) / Double(Self.dotCount)).rounded())
                dot3DurationMs = bodyMs - segmentMs * 2
                dot3Target = segmentMs > 0 ? CGFloat(dot3DurationMs) / CGFloat(segmentMs) : 1.0
            }
        }
        _ = startMs
    }

    /// 是否有足够时长演出，不足时焦点应顺延到下一行
    var canDisplay: Bool { isPerforming }

    func resolve(timeMs: Int64, out: AppleInterludeDotsFrame) {
        let elapsedMs = timeMs - anchorMs
        if !isPerforming || elapsedMs >= totalEndMs || elapsedMs < delayEndMs {
            out.opacity = 0.0
            out.scale = 1.0
            out.dotOpacities[0] = 0.0
            out.dotOpacities[1] = 0.0
            out.dotOpacities[2] = 0.0
            return
        }

        let internalMs = elapsedMs - delayEndMs

        if elapsedMs >= bodyEndMs {
            let exitElapsedMs = elapsedMs - bodyEndMs
            let fadeT = appleClamp01(CGFloat(exitElapsedMs - (Self.exitTotalMs - Self.exitFadeMs)) / CGFloat(Self.exitFadeMs))
            out.opacity = Self.enterOpacity(internalMs) * (1.0 - Self.exitFadeEasing.transform(fadeT))
            if exitElapsedMs < Self.exitPhase1Ms {
                out.scale = 1.0 + Self.exitPhase1Easing.transform(CGFloat(exitElapsedMs) / CGFloat(Self.exitPhase1Ms)) * (Self.breatheMaxScale - 1.0)
            } else {
                let t = appleClamp01(CGFloat(exitElapsedMs - Self.exitPhase1Ms) / CGFloat(Self.exitPhase2Ms))
                out.scale = Self.breatheMaxScale - Self.exitPhase2Easing.transform(t) * (Self.breatheMaxScale - Self.breatheMinScale)
            }
            let trailing = appleClamp01(CGFloat(exitElapsedMs) / CGFloat(Self.dot3TrailingMs))
            writeDotOpacities(internalMs: internalMs, f0: 1.0, f1: 1.0, f2: dot3Target + (1.0 - dot3Target) * trailing, out: out)
            return
        }

        out.opacity = Self.enterOpacity(internalMs)
        if !isBreathing {
            out.scale = 1.0
            writeDotOpacities(internalMs: internalMs, f0: 1.0, f1: 1.0, f2: 1.0, out: out)
            return
        }

        let cycleT = CGFloat(Double(internalMs).truncatingRemainder(dividingBy: breathePeriodMs) / breathePeriodMs)
        let progress = Self.breathingProgress(cycleT)
        if progress <= 0.5 {
            out.scale = 1.0 + (progress / 0.5) * (Self.breatheMaxScale - 1.0)
        } else {
            out.scale = Self.breatheMaxScale - ((progress - 0.5) / 0.5) * (Self.breatheMaxScale - 1.0)
        }
        writeDotOpacities(
            internalMs: internalMs,
            f0: Self.dotFraction(startDelay: 0, duration: segmentMs, internalMs: internalMs, target: 1.0),
            f1: Self.dotFraction(startDelay: segmentMs, duration: segmentMs, internalMs: internalMs, target: 1.0),
            f2: Self.dotFraction(startDelay: segmentMs * 2, duration: dot3DurationMs, internalMs: internalMs, target: dot3Target),
            out: out
        )
    }

    private func writeDotOpacities(internalMs: Int64, f0: CGFloat, f1: CGFloat, f2: CGFloat, out: AppleInterludeDotsFrame) {
        out.dotOpacities[0] = Self.dotOpacity(f0) * Self.dotEnterAlpha(index: 0, internalMs: internalMs)
        out.dotOpacities[1] = Self.dotOpacity(f1) * Self.dotEnterAlpha(index: 1, internalMs: internalMs)
        out.dotOpacities[2] = Self.dotOpacity(f2) * Self.dotEnterAlpha(index: 2, internalMs: internalMs)
    }

    private static func breathingProgress(_ t: CGFloat) -> CGFloat {
        if t <= 0.0 { return 0.0 }
        if t >= 1.0 { return 1.0 }
        let dt = Double(t)
        let angle = 4.0 * Double.pi * dt
        let s = sin(angle)
        let c = cos(angle)
        return CGFloat(dt - 0.084 * s + 0.008 * (1.0 - c) + 0.0046 * s * (c - s))
    }

    private static func dotOpacity(_ fraction: CGFloat) -> CGFloat {
        return dotInactiveOpacity + (dotActiveOpacity - dotInactiveOpacity) * appleClamp01(fraction)
    }

    private static func enterOpacity(_ internalMs: Int64) -> CGFloat {
        return enterFadeEasing.transform(appleClamp01(CGFloat(internalMs) / CGFloat(enterFadeMs)))
    }

    private static func dotEnterAlpha(index: Int, internalMs: Int64) -> CGFloat {
        let t = appleClamp01(CGFloat(internalMs - Int64(index) * dotEnterStaggerMs) / CGFloat(dotEnterFadeMs))
        return t * t
    }

    private static func dotFraction(startDelay: Int64, duration: Int64, internalMs: Int64, target: CGFloat) -> CGFloat {
        if internalMs <= startDelay || duration <= 0 { return 0.0 }
        let localT = CGFloat(internalMs - startDelay) / CGFloat(duration)
        return lightingEasing.transform(appleClamp01(localT)) * target
    }
}

/// 间奏三圆点绘制视图，尺寸与间距完全复刻上游 InterludeDots Composable
final class AppleInterludeDotsView: UIView {
    private let frameState = AppleInterludeDotsFrame()
    private var dotSize: CGFloat = 9.0
    private var gap: CGFloat = 5.4
    private var paddingHorizontal: CGFloat = 20.0
    private var color: UIColor = .white
    private var hasVisibleFrame: Bool = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isOpaque = false
        isUserInteractionEnabled = false
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func configure(fontPx: CGFloat, linePaddingHorizontal: CGFloat, color: UIColor) -> CGSize {
        self.dotSize = fontPx * 0.3
        self.gap = fontPx * 0.18
        self.paddingHorizontal = linePaddingHorizontal
        self.color = color
        let contentHeight = fontPx * 0.5
        let paddingVertical = fontPx * 0.4
        let width = paddingHorizontal * 2.0 + dotSize * 3.0 + gap * 2.0
        let height = contentHeight + paddingVertical * 2.0
        return CGSize(width: width, height: height)
    }

    func update(timeline: AppleInterludeDotsTimeline?, timeMs: Int64) {
        guard let timeline = timeline else {
            if hasVisibleFrame {
                hasVisibleFrame = false
                frameState.opacity = 0.0
                setNeedsDisplay()
            }
            return
        }
        timeline.resolve(timeMs: timeMs, out: frameState)
        let visible = frameState.opacity > 0.001
        if visible || hasVisibleFrame {
            hasVisibleFrame = visible
            setNeedsDisplay()
        }
    }

    override func draw(_ rect: CGRect) {
        guard frameState.opacity > 0.001, let ctx = UIGraphicsGetCurrentContext() else { return }
        ctx.saveGState()
        let cx = bounds.midX
        let cy = bounds.midY
        ctx.translateBy(x: cx, y: cy)
        ctx.scaleBy(x: frameState.scale, y: frameState.scale)
        ctx.translateBy(x: -cx, y: -cy)

        let radius = dotSize * 0.5
        for i in 0..<AppleInterludeDotsTimeline.dotCount {
            let alpha = appleClamp01(frameState.opacity * frameState.dotOpacities[i])
            if alpha <= 0.001 { continue }
            let centerX = paddingHorizontal + radius + CGFloat(i) * (dotSize + gap)
            let ellipseRect = CGRect(x: centerX - radius, y: cy - radius, width: dotSize, height: dotSize)
            ctx.setFillColor(color.withAlphaComponent(alpha).cgColor)
            ctx.fillEllipse(in: ellipseRect)
        }
        ctx.restoreGState()
    }
}
