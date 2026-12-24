import UIKit
import QuartzCore
import ExpoModulesCore

// MARK: - Weak CADisplayLink Proxy (prevents retain cycles)

private final class AppleDisplayLinkProxy: NSObject {
    weak var target: AppleLyricsView?

    init(target: AppleLyricsView) {
        self.target = target
    }

    @objc func onFrame(_ link: CADisplayLink) {
        target?.handleDisplayLinkFrame(link)
    }
}

// MARK: - Crisp Vector Content View (drawn on active / unblurred lines)

private final class AppleLyricContentView: UIView {
    var measuredLayout: AppleMeasuredLineLayout?
    var activeProgress: CGFloat = 0.0
    var currentTimeMs: Int64 = 0
    var lyricColor: UIColor = .white

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isOpaque = false
        isUserInteractionEnabled = false
        contentMode = .redraw
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func draw(_ rect: CGRect) {
        guard let layout = measuredLayout, let ctx = UIGraphicsGetCurrentContext() else { return }
        layout.draw(in: ctx, progress: activeProgress, timeMs: currentTimeMs, color: lyricColor)
    }
}

// MARK: - Per-Line View (Crisp Vector + GPU Gaussian Blur + Hover Highlight)

private final class AppleLyricLineView: UIView {
    private let hoverLayer = CALayer()
    private let crispView = AppleLyricContentView()
    private let blurImageLayer = CALayer()

    private(set) var measuredLayout: AppleMeasuredLineLayout?
    private var lyricColor: UIColor = .white
    private var textAlign: AppleLyricsTextAlign = .left
    private var isPressed: Bool = false

    /// Cached static inactive snapshot at 1.5x scale (zero re-render cost for static blurred lines)
    private var cachedInactiveImage: CGImage?
    private var lastBlurStep: Int = -1
    private var lastRenderedProgress: CGFloat = -1.0
    private var lastRenderedTimeMs: Int64 = Int64.min
    private var crispNeedsInitialDraw: Bool = true

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .clear
        isOpaque = false
        clipsToBounds = false
        isUserInteractionEnabled = false
        // 1:1 with TransformOrigin(0f, 0.5f) in AppleLyrics.kt
        layer.anchorPoint = CGPoint(x: 0.0, y: 0.5)

        hoverLayer.backgroundColor = UIColor.clear.cgColor
        layer.addSublayer(hoverLayer)

        addSubview(crispView)

        blurImageLayer.contentsGravity = .resize
        blurImageLayer.isHidden = true
        layer.addSublayer(blurImageLayer)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func applyLayout(_ layout: AppleMeasuredLineLayout, color: UIColor) {
        self.measuredLayout = layout
        self.lyricColor = color
        self.textAlign = layout.metrics.textAlign

        let anchorX: CGFloat
        switch self.textAlign {
        case .left: anchorX = 0.0
        case .center: anchorX = 0.5
        case .right: anchorX = 1.0
        }
        layer.anchorPoint = CGPoint(x: anchorX, y: 0.5)

        let size = CGSize(width: layout.contentWidth, height: layout.totalHeight)
        layer.bounds = CGRect(origin: .zero, size: size)
        hoverLayer.frame = CGRect(origin: .zero, size: size)
        hoverLayer.cornerRadius = layout.metrics.cornerRadius
        updateHoverAppearance()

        crispView.frame = CGRect(origin: .zero, size: size)
        crispView.measuredLayout = layout
        crispView.lyricColor = color

        let pad = AppleGaussianBlurEngine.blurPaddingPt
        blurImageLayer.frame = CGRect(
            x: -pad,
            y: -pad,
            width: size.width + pad * 2.0,
            height: size.height + pad * 2.0
        )

        invalidateCaches()
    }

    func updateColor(_ color: UIColor) {
        self.lyricColor = color
        crispView.lyricColor = color
        updateHoverAppearance()
        invalidateCaches()
    }

    func setPressed(_ pressed: Bool) {
        if isPressed == pressed { return }
        isPressed = pressed
        updateHoverAppearance()
    }

    private func updateHoverAppearance() {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        hoverLayer.backgroundColor = isPressed
            ? lyricColor.withAlphaComponent(lyricColor.cgColor.alpha * kAppleHoverAlpha).cgColor
            : UIColor.clear.cgColor
        CATransaction.commit()
    }

    func invalidateCaches() {
        cachedInactiveImage = nil
        lastBlurStep = -1
        lastRenderedProgress = -1.0
        lastRenderedTimeMs = Int64.min
        crispNeedsInitialDraw = true
        blurImageLayer.contents = nil
    }

    func evictOffscreenMemory() {
        if cachedInactiveImage != nil || blurImageLayer.contents != nil {
            cachedInactiveImage = nil
            blurImageLayer.contents = nil
            lastBlurStep = -1
        }
    }

    func updateVisual(
        y: CGFloat,
        scale: CGFloat,
        alpha: CGFloat,
        blurSigma: CGFloat,
        activeProgress: CGFloat,
        timeMs: Int64,
        inView: Bool
    ) {
        guard let layout = measuredLayout else {
            isHidden = true
            return
        }

        if !inView || alpha <= 0.001 {
            if !isHidden {
                isHidden = true
            }
            if !inView {
                evictOffscreenMemory()
            }
            return
        }

        if isHidden {
            isHidden = false
        }

        let h = layout.totalHeight
        let posX: CGFloat
        switch textAlign {
        case .left: posX = 0.0
        case .center: posX = layout.contentWidth * 0.5
        case .right: posX = layout.contentWidth
        }
        layer.position = CGPoint(x: posX, y: y + h * 0.5)
        layer.transform = CATransform3DMakeScale(scale, scale, 1.0)
        layer.opacity = Float(alpha)

        let isDynamic = layout.line.isDynamic

        if blurSigma <= 0.05 {
            // 清晰路径：原生矢量 CoreText 渲染
            if !blurImageLayer.isHidden {
                blurImageLayer.isHidden = true
            }
            if crispView.isHidden {
                crispView.isHidden = false
            }

            let progressChanged = abs(activeProgress - lastRenderedProgress) > 0.001
            let timeNeedsRedraw = isDynamic && activeProgress > 0.001 && timeMs != lastRenderedTimeMs
            if crispNeedsInitialDraw || progressChanged || timeNeedsRedraw {
                crispView.activeProgress = activeProgress
                crispView.currentTimeMs = timeMs
                crispView.setNeedsDisplay()
                crispNeedsInitialDraw = false
                lastRenderedProgress = activeProgress
                if isDynamic && activeProgress > 0.001 {
                    lastRenderedTimeMs = timeMs
                }
            }
        } else {
            // 模糊路径：GPU Metal CIGaussianBlur（1:1 CSS 高斯标准差）
            if !crispView.isHidden {
                crispView.isHidden = true
            }
            if blurImageLayer.isHidden {
                blurImageLayer.isHidden = false
            }

            // 按 0.25pt 量化，既平滑过渡又极大减少稳态 GPU 开销
            let step = max(1, min(20, Int((blurSigma * 4.0).rounded())))
            let quantizedSigma = CGFloat(step) * 0.25

            if !isDynamic || activeProgress <= 0.001 {
                // 静态非高亮行：离线快照缓存一次，仅在模糊档位变化时重算
                if step != lastBlurStep || blurImageLayer.contents == nil {
                    if cachedInactiveImage == nil {
                        cachedInactiveImage = AppleGaussianBlurEngine.shared.renderSnapshot(
                            layout: layout,
                            progress: 0.0,
                            timeMs: 0,
                            color: lyricColor
                        )
                    }
                    if let baseImg = cachedInactiveImage,
                       let blurred = AppleGaussianBlurEngine.shared.blur(cgImage: baseImg, sigmaPt: quantizedSigma) {
                        blurImageLayer.contents = blurred
                        lastBlurStep = step
                    }
                }
            } else {
                // 正在失活并逐渐模糊的过渡行（通常同时仅 1~2 行）
                if let liveImg = AppleGaussianBlurEngine.shared.renderSnapshot(
                    layout: layout,
                    progress: activeProgress,
                    timeMs: timeMs,
                    color: lyricColor
                ),
                   let blurred = AppleGaussianBlurEngine.shared.blur(cgImage: liveImg, sigmaPt: blurSigma) {
                    blurImageLayer.contents = blurred
                    lastBlurStep = -1
                }
            }
        }
    }
}

// MARK: - Main Native ExpoView (1:1 Port of AppleLyrics.kt + LyricsView.kt)

public final class AppleLyricsView: ExpoView, UIGestureRecognizerDelegate {
    let onLinePress = EventDispatcher()
    let onBackgroundPress = EventDispatcher()

    private let contentContainer = UIView()
    private let edgeFadeMaskLayer = CAGradientLayer()
    private let dotsView = AppleInterludeDotsView()

    private var rawLines: [AppleLyricLineData] = []
    private var timingKey: [(Int64, Int64)] = []
    private var preparedLines: [ApplePreparedLine] = []
    private var timeline = AppleLyricsTimeline(lines: [])
    private var layoutState = AppleLyricsLayoutState(lines: [])
    private var lineViews: [AppleLyricLineView] = []
    private var measuredLayouts: [AppleMeasuredLineLayout] = []
    private var metrics: AppleLyricsMetrics? = nil

    private var offsetMs: Int64 = 0
    private var isPaused: Bool = false
    private var isAppBackgrounded: Bool = false
    private var lyricColor: UIColor = .white
    private var blendPlus: Bool = false
    private var customFontSize: CGFloat = 0.0
    private var customFontFamily: String? = nil
    private var textAlign: AppleLyricsTextAlign = .left
    private var lineSpacing: AppleLyricsLineSpacing = .normal
    private var fadeTop: CGFloat = 60.0
    private var fadeBottom: CGFloat = 60.0
    private var topInset: CGFloat = 0.0
    private var targetTopInset: CGFloat = 0.0
    private var startTopInset: CGFloat = 0.0
    private var bottomInset: CGFloat = 0.0
    private var targetBottomInset: CGFloat = 0.0
    private var startBottomInset: CGFloat = 0.0
    private var insetAnimElapsed: Double = 0.0
    private var insetAnimDuration: Double = 0.0

    private let playbackClock = ApplePlaybackClock()
    private var displayLink: CADisplayLink?
    private var lastDisplayLinkTimestamp: CFTimeInterval = 0.0

    private var lastLayoutWidth: CGFloat = 0.0
    private var lastLayoutHeight: CGFloat = 0.0
    private var pressedLineIndex: Int? = nil

    private lazy var panGesture: UIPanGestureRecognizer = {
        let pan = UIPanGestureRecognizer(target: self, action: #selector(handlePan(_:)))
        pan.delegate = self
        pan.cancelsTouchesInView = true
        if #available(iOS 13.4, *) {
            pan.allowedScrollTypesMask = .all
        }
        return pan
    }()

    public required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        backgroundColor = .clear
        isOpaque = false
        clipsToBounds = true

        contentContainer.backgroundColor = .clear
        contentContainer.isOpaque = false
        contentContainer.clipsToBounds = true
        addSubview(contentContainer)

        edgeFadeMaskLayer.startPoint = CGPoint(x: 0.5, y: 0.0)
        edgeFadeMaskLayer.endPoint = CGPoint(x: 0.5, y: 1.0)
        contentContainer.layer.mask = edgeFadeMaskLayer

        contentContainer.addSubview(dotsView)
        addGestureRecognizer(panGesture)

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleDidEnterBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        stopDisplayLink()
    }

    // MARK: - Prop Setters

    func setLines(_ lines: [AppleLyricLineData]) {
        self.rawLines = lines
        let newTimingKey = lines.map { ($0.startMs, $0.endMs) }
        let sameTiming = newTimingKey.count == timingKey.count &&
            zip(newTimingKey, timingKey).allSatisfy { $0.0 == $1.0 && $0.1 == $1.1 }

        self.preparedLines = prepareAppleLyricLines(lines)

        if !sameTiming {
            self.timingKey = newTimingKey
            self.timeline = AppleLyricsTimeline(lines: preparedLines)
            self.layoutState = AppleLyricsLayoutState(lines: preparedLines)
            rebuildLineViews()
        }

        remeasureAllLines(force: true)
    }

    func setOffsetSeconds(_ offset: Double) {
        self.offsetMs = Int64((offset * 1000.0).rounded())
    }

    func setPaused(_ paused: Bool) {
        if self.isPaused == paused { return }
        self.isPaused = paused
        updateDisplayLinkState()
    }

    func setLyricColor(_ color: UIColor) {
        self.lyricColor = color
        for view in lineViews {
            view.updateColor(color)
        }
        if let m = metrics {
            _ = dotsView.configure(fontPx: m.fontPx, linePaddingHorizontal: kAppleLinePaddingHorizontal, color: lyricColor)
        }
    }

    func setBlendMode(_ mode: String) {
        let enabled = (mode == "plus")
        if blendPlus == enabled { return }
        blendPlus = enabled
        layer.compositingFilter = enabled ? "plusL" : nil
    }

    func setFontSize(_ size: Double) {
        let next = CGFloat(size)
        if abs(customFontSize - next) < 0.01 { return }
        customFontSize = next
        remeasureAllLines(force: true)
    }

    func setFontFamily(_ value: String?) {
        let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalized = (trimmed?.isEmpty == false) ? trimmed : nil
        if customFontFamily == normalized { return }
        customFontFamily = normalized
        remeasureAllLines(force: true)
    }

    func setTextAlign(_ value: String) {
        let next = AppleLyricsTextAlign(rawValue: value) ?? .left
        if textAlign == next { return }
        textAlign = next
        remeasureAllLines(force: true)
    }

    func setLineSpacing(_ value: String) {
        let next = AppleLyricsLineSpacing(rawValue: value) ?? .normal
        if lineSpacing == next { return }
        lineSpacing = next
        remeasureAllLines(force: true)
    }

    func setFadeTop(_ value: Double) {
        fadeTop = CGFloat(value)
        updateEdgeFadeMask()
    }

    func setFadeBottom(_ value: Double) {
        fadeBottom = CGFloat(value)
        updateEdgeFadeMask()
    }

    func setTopInset(_ value: Double) {
        let next = max(0.0, CGFloat(value))
        if abs(targetTopInset - next) < 0.25 && abs(topInset - next) < 0.25 { return }
        if bounds.height <= 1.0 || displayLink == nil {
            topInset = next
            targetTopInset = next
            startTopInset = next
            insetAnimDuration = 0.0
            updateEdgeFadeMask()
            remeasureAllLines(force: false)
            return
        }
        startTopInset = topInset
        startBottomInset = bottomInset
        targetTopInset = next
        insetAnimElapsed = 0.0
        insetAnimDuration = 0.28
    }

    func setBottomInset(_ value: Double) {
        let next = max(0.0, CGFloat(value))
        if abs(targetBottomInset - next) < 0.25 && abs(bottomInset - next) < 0.25 { return }
        if bounds.height <= 1.0 || displayLink == nil {
            bottomInset = next
            targetBottomInset = next
            startBottomInset = next
            insetAnimDuration = 0.0
            updateEdgeFadeMask()
            remeasureAllLines(force: false)
            return
        }
        startTopInset = topInset
        startBottomInset = bottomInset
        targetBottomInset = next
        insetAnimElapsed = 0.0
        insetAnimDuration = 0.28
    }

    // MARK: - Lifecycle & Layout

    public override func didMoveToWindow() {
        super.didMoveToWindow()
        updateDisplayLinkState()
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width
        let h = bounds.height
        contentContainer.frame = bounds
        updateEdgeFadeMask()

        if abs(w - lastLayoutWidth) > 0.5 || abs(h - lastLayoutHeight) > 0.5 {
            let widthChanged = abs(w - lastLayoutWidth) > 0.5
            lastLayoutWidth = w
            lastLayoutHeight = h
            remeasureAllLines(force: widthChanged)
        }
    }

    @objc private func handleDidEnterBackground() {
        isAppBackgrounded = true
        updateDisplayLinkState()
    }

    @objc private func handleWillEnterForeground() {
        isAppBackgrounded = false
        updateDisplayLinkState()
    }

    private func updateDisplayLinkState() {
        let shouldRun = (window != nil) && !isPaused && !isAppBackgrounded
        if shouldRun {
            startDisplayLink()
        } else {
            stopDisplayLink()
        }
    }

    private func startDisplayLink() {
        if displayLink != nil { return }
        playbackClock.reset()
        lastDisplayLinkTimestamp = 0.0
        let proxy = AppleDisplayLinkProxy(target: self)
        let link = CADisplayLink(target: proxy, selector: #selector(AppleDisplayLinkProxy.onFrame(_:)))
        if #available(iOS 15.0, *) {
            link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
        }
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    private func stopDisplayLink() {
        displayLink?.invalidate()
        displayLink = nil
        lastDisplayLinkTimestamp = 0.0
        if insetAnimDuration > 0.0 {
            topInset = targetTopInset
            bottomInset = targetBottomInset
            insetAnimDuration = 0.0
            updateEdgeFadeMask()
            remeasureAllLines(force: false)
        }
    }

    private func rebuildLineViews() {
        clearPressedLine()
        for v in lineViews {
            v.removeFromSuperview()
        }
        lineViews = preparedLines.map { _ in
            let v = AppleLyricLineView()
            v.isHidden = true
            contentContainer.insertSubview(v, belowSubview: dotsView)
            return v
        }
    }

    private func remeasureAllLines(force: Bool) {
        let w = bounds.width
        let h = bounds.height
        guard w > 1.0 && h > 1.0 else { return }

        let fontPx: CGFloat = (customFontSize > 0.0) ? customFontSize : max(w * 0.08, 12.0)
        let needMetrics = (metrics == nil)
            || abs(metrics!.fontPx - fontPx) > 0.1
            || metrics!.fontFamily != customFontFamily
            || metrics!.textAlign != textAlign
            || metrics!.lineSpacing != lineSpacing
        if needMetrics {
            metrics = AppleLyricsMetrics(
                fontPx: fontPx,
                fontFamily: customFontFamily,
                textAlign: textAlign,
                lineSpacing: lineSpacing
            )
        }
        guard let currentMetrics = metrics else { return }

        if force || needMetrics || measuredLayouts.count != preparedLines.count {
            measuredLayouts = preparedLines.map { line in
                AppleMeasuredLineLayout(line: line, maxWidth: w, metrics: currentMetrics)
            }
            for i in 0..<min(lineViews.count, measuredLayouts.count) {
                lineViews[i].applyLayout(measuredLayouts[i], color: lyricColor)
            }
        }

        let dotsSize = dotsView.configure(
            fontPx: currentMetrics.fontPx,
            linePaddingHorizontal: kAppleLinePaddingHorizontal,
            color: lyricColor
        )
        dotsView.bounds = CGRect(origin: .zero, size: dotsSize)

        let heights = measuredLayouts.map { $0.totalHeight }
        let visibleTop = min(max(topInset, 0.0), h)
        let visibleBottom = min(max(h - bottomInset, visibleTop), h)
        let viewport = max(0.0, visibleBottom - visibleTop)
        layoutState.onMeasured(
            heights: heights,
            dotsHeight: dotsSize.height,
            viewport: viewport,
            widthPt: w,
            metrics: currentMetrics
        )
    }

    private func updateEdgeFadeMask() {
        let h = bounds.height
        let w = bounds.width
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        edgeFadeMaskLayer.frame = CGRect(x: 0.0, y: 0.0, width: w, height: h)
        if h <= 0.0 {
            CATransaction.commit()
            return
        }
        let visibleTop = min(max(topInset, 0.0), h)
        let visibleBottom = min(max(h - bottomInset, visibleTop), h)
        if visibleBottom <= visibleTop {
            edgeFadeMaskLayer.colors = [UIColor.clear.cgColor, UIColor.clear.cgColor]
            edgeFadeMaskLayer.locations = [NSNumber(value: 0.0), NSNumber(value: 1.0)]
            CATransaction.commit()
            return
        }
        let topStart = visibleTop / h
        let midStop = (visibleTop + visibleBottom) * 0.5 / h
        let topEnd = min(max((visibleTop + fadeTop) / h, topStart), midStop)
        let bottomEnd = visibleBottom / h
        let bottomStart = max(min((visibleBottom - fadeBottom) / h, bottomEnd), topEnd)

        var maskColors: [CGColor] = []
        var maskLocations: [NSNumber] = []
        if topStart > 0.0001 {
            maskColors.append(UIColor.clear.cgColor)
            maskLocations.append(NSNumber(value: 0.0))
        }
        maskColors.append(UIColor.clear.cgColor)
        maskLocations.append(NSNumber(value: Double(topStart)))
        maskColors.append(UIColor.black.cgColor)
        maskLocations.append(NSNumber(value: Double(topEnd)))
        maskColors.append(UIColor.black.cgColor)
        maskLocations.append(NSNumber(value: Double(bottomStart)))
        maskColors.append(UIColor.clear.cgColor)
        maskLocations.append(NSNumber(value: Double(bottomEnd)))
        if bottomEnd < 0.9999 {
            maskColors.append(UIColor.clear.cgColor)
            maskLocations.append(NSNumber(value: 1.0))
        }
        edgeFadeMaskLayer.colors = maskColors
        edgeFadeMaskLayer.locations = maskLocations
        CATransaction.commit()
    }

    // MARK: - 60/120Hz Frame Tick

    fileprivate func handleDisplayLinkFrame(_ link: CADisplayLink) {
        let ts = link.timestamp
        let dt: Double = (lastDisplayLinkTimestamp == 0.0) ? (1.0 / 60.0) : max(0.0, min(ts - lastDisplayLinkTimestamp, 0.05))
        lastDisplayLinkTimestamp = ts

        if insetAnimDuration > 0.0 {
            insetAnimElapsed += dt
            let t = min(1.0, insetAnimElapsed / insetAnimDuration)
            let oneMinusT = 1.0 - t
            let eased = 1.0 - oneMinusT * oneMinusT * oneMinusT
            topInset = startTopInset + (targetTopInset - startTopInset) * CGFloat(eased)
            bottomInset = startBottomInset + (targetBottomInset - startBottomInset) * CGFloat(eased)
            if t >= 1.0 {
                topInset = targetTopInset
                bottomInset = targetBottomInset
                insetAnimDuration = 0.0
            }
            updateEdgeFadeMask()
            remeasureAllLines(force: false)
        }

        let timeMs = playbackClock.sample(frameTimestampSeconds: ts) - offsetMs
        let seeked = playbackClock.consumeSeek()
        let uptimeMs = ProcessInfo.processInfo.systemUptime * 1000.0
        let snapshot = timeline.snapshotAt(timeMs)

        layoutState.onFrame(
            next: snapshot,
            playing: playbackClock.isPlaying,
            seeked: seeked,
            timeMs: timeMs,
            uptimeMs: uptimeMs,
            dt: dt
        )

        renderFrame(timeMs: timeMs)
    }

    private func renderFrame(timeMs: Int64) {
        let h = bounds.height
        let visibleTop = min(max(topInset, 0.0), h)
        let visibleBottom = min(max(h - bottomInset, visibleTop), h)
        let viewport = max(0.0, visibleBottom - visibleTop)
        let overscan = kAppleOverscanPt + viewport * kAppleMotionBufferRatio
        let scrollOffset = CGFloat(layoutState.userScroll.value)
        let built = layoutState.isBuilt

        CATransaction.begin()
        CATransaction.setDisableActions(true)

        for i in 0..<lineViews.count {
            let lineView = lineViews[i]
            guard i < measuredLayouts.count else { continue }
            let y = visibleTop + CGFloat(layoutState.ys[i].value) + scrollOffset
            let lineHeight = measuredLayouts[i].totalHeight
            let inView = built && (y < visibleBottom + overscan) && (y + lineHeight > visibleTop - overscan)

            if !built {
                lineView.isHidden = true
                continue
            }

            let scale = CGFloat(layoutState.scales[i].value)
            let active = CGFloat(layoutState.actives[i].value)
            let blurSigma = CGFloat(layoutState.blurs[i].value)
            let inactiveAlpha: CGFloat = preparedLines[i].isDynamic ? 1.0 : kAppleNonDynamicInactiveGroupAlpha
            let alpha = inView ? appleLerp(inactiveAlpha, kAppleActiveGroupAlpha, active) : 0.0

            lineView.updateVisual(
                y: y,
                scale: scale,
                alpha: alpha,
                blurSigma: blurSigma,
                activeProgress: active,
                timeMs: timeMs,
                inView: inView
            )
        }

        // 间奏点位置与逐帧演出
        let dotsY = visibleTop + CGFloat(layoutState.dotsY.value) + scrollOffset
        let dotsSize = dotsView.bounds.size
        let dotsCenterX: CGFloat
        switch textAlign {
        case .left:
            dotsCenterX = dotsSize.width * 0.5
        case .center:
            dotsCenterX = bounds.width * 0.5
        case .right:
            dotsCenterX = bounds.width - dotsSize.width * 0.5
        }
        dotsView.layer.position = CGPoint(x: dotsCenterX, y: dotsY + dotsSize.height * 0.5)
        dotsView.isHidden = !built || layoutState.dots == nil
        if built {
            dotsView.update(timeline: layoutState.dots, timeMs: timeMs)
        }

        CATransaction.commit()
    }

    // MARK: - Gestures (Vertical Drag + Fling, Line Tap w/ Hover, Background Tap)

    public override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        if gestureRecognizer === panGesture {
            let vel = panGesture.velocity(in: self)
            if abs(vel.y) > 0.01 || abs(vel.x) > 0.01 {
                // 仅在垂直滑动主导时接管，避免阻断播放器封面页与歌词页的水平左右滑动切换
                return abs(vel.y) > abs(vel.x)
            }
            // 触控板双指滚动初始事件 velocity 可能为 0，回退检查 translation
            let trans = panGesture.translation(in: self)
            return abs(trans.y) > abs(trans.x)
        }
        return super.gestureRecognizerShouldBegin(gestureRecognizer)
    }

    @objc private func handlePan(_ recognizer: UIPanGestureRecognizer) {
        switch recognizer.state {
        case .began:
            clearPressedLine()
            layoutState.startDrag()
            let initialTranslation = recognizer.translation(in: self)
            if abs(initialTranslation.y) > 0.01 {
                recognizer.setTranslation(.zero, in: self)
                layoutState.dragBy(initialTranslation.y)
            }
        case .changed:
            let translation = recognizer.translation(in: self)
            recognizer.setTranslation(.zero, in: self)
            layoutState.dragBy(translation.y)
        case .ended, .cancelled, .failed:
            let velocityY = recognizer.velocity(in: self).y
            let uptimeMs = ProcessInfo.processInfo.systemUptime * 1000.0
            layoutState.endDrag(velocity: velocityY, uptimeMs: uptimeMs)
        default:
            break
        }
    }

    private func hitTestLineIndex(at point: CGPoint) -> Int? {
        guard layoutState.isBuilt else { return nil }
        let h = bounds.height
        let visibleTop = min(max(topInset, 0.0), h)
        let visibleBottom = min(max(h - bottomInset, visibleTop), h)
        if point.y < visibleTop || point.y > visibleBottom { return nil }
        let scrollOffset = CGFloat(layoutState.userScroll.value)
        for i in 0..<measuredLayouts.count {
            let y = visibleTop + CGFloat(layoutState.ys[i].value) + scrollOffset
            let lineHeight = measuredLayouts[i].totalHeight
            if point.y >= y && point.y <= y + lineHeight {
                return i
            }
        }
        return nil
    }

    private func clearPressedLine() {
        if let idx = pressedLineIndex, idx < lineViews.count {
            lineViews[idx].setPressed(false)
        }
        pressedLineIndex = nil
    }

    public override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesBegan(touches, with: event)
        guard let point = touches.first?.location(in: self) else { return }
        clearPressedLine()
        if let idx = hitTestLineIndex(at: point), idx < lineViews.count {
            pressedLineIndex = idx
            lineViews[idx].setPressed(true)
        }
    }

    public override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesEnded(touches, with: event)
        let startedIndex = pressedLineIndex
        clearPressedLine()
        guard let point = touches.first?.location(in: self) else { return }

        if let idx = startedIndex, hitTestLineIndex(at: point) == idx {
            layoutState.resumeNow()
            onLinePress(["index": idx])
        } else if startedIndex == nil && hitTestLineIndex(at: point) == nil {
            onBackgroundPress([:])
        }
    }

    public override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesCancelled(touches, with: event)
        clearPressedLine()
    }
}
