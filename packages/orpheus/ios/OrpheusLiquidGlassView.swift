import UIKit
import UIKit.UIGestureRecognizerSubclass
import QuartzCore
import ExpoModulesCore

private final class OrpheusNullActionDelegate: NSObject, CALayerDelegate {
    func action(for layer: CALayer, forKey event: String) -> (any CAAction)? {
        return NSNull()
    }
}

private final class OrpheusGlassHighlightRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
    weak var highlightLayer: CALayer?
    weak var scaleTargetView: UIView?
    private var initialTouchPoint: CGPoint?
    private var isTrackingTouch = false

    override init(target: Any?, action: Selector?) {
        super.init(target: target, action: action)
        delegate = self
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        requiresExclusiveTouchType = false
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool {
        return false
    }

    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
        return false
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        return true
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        guard isEnabled, let targetView = scaleTargetView ?? view, let touch = touches.first else { return }
        let loc = touch.location(in: targetView)
        initialTouchPoint = loc
        isTrackingTouch = true
        updateHighlight(at: loc, visible: true, animated: true)
        applyPressSpring(pressed: true, stretch: .zero)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        guard isEnabled, isTrackingTouch, let targetView = scaleTargetView ?? view, let touch = touches.first else { return }
        let loc = touch.location(in: targetView)
        let origin = initialTouchPoint ?? loc
        updateHighlight(at: loc, visible: true, animated: false)
        applyPressSpring(
            pressed: true,
            stretch: CGPoint(x: loc.x - origin.x, y: loc.y - origin.y)
        )
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        endTracking()
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        endTracking()
    }

    override func reset() {
        endTracking()
    }

    private func endTracking() {
        if !isTrackingTouch { return }
        isTrackingTouch = false
        initialTouchPoint = nil
        updateHighlight(at: nil, visible: false, animated: true)
        applyPressSpring(pressed: false, stretch: .zero)
    }

    private func updateHighlight(at point: CGPoint?, visible: Bool, animated: Bool) {
        guard let highlightLayer else { return }
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if let point {
            highlightLayer.bounds = CGRect(x: 0.0, y: 0.0, width: 280.0, height: 280.0)
            highlightLayer.position = point
        }
        CATransaction.commit()

        let targetOpacity: Float = visible ? 0.14 : 0.0
        if animated {
            let anim = CABasicAnimation(keyPath: "opacity")
            anim.fromValue = highlightLayer.presentation()?.opacity ?? highlightLayer.opacity
            highlightLayer.opacity = targetOpacity
            anim.toValue = targetOpacity
            anim.duration = visible ? 0.12 : 0.22
            anim.timingFunction = CAMediaTimingFunction(name: visible ? .easeOut : .easeInEaseOut)
            highlightLayer.add(anim, forKey: "opacity")
        } else {
            highlightLayer.opacity = targetOpacity
        }
    }

    private func applyPressSpring(pressed: Bool, stretch: CGPoint) {
        guard let targetView = scaleTargetView ?? view else { return }
        var targetTransform = CATransform3DIdentity
        if pressed {
            let width = max(1.0, targetView.bounds.width)
            let height = max(1.0, targetView.bounds.height)
            let baseScale = width < height
                ? min(1.045, 1.0 + 8.0 / height)
                : min(1.035, 1.0 + 10.0 / width)
            let maxShift: CGFloat = 4.0
            let norm = hypot(stretch.x, stretch.y)
            let shiftK = norm > 0.0 ? min(1.0, norm / 60.0) / norm : 0.0
            targetTransform = CATransform3DScale(CATransform3DIdentity, baseScale, baseScale, 1.0)
            targetTransform.m41 = stretch.x * shiftK * maxShift
            targetTransform.m42 = stretch.y * shiftK * maxShift
        }

        let spring = CASpringAnimation(keyPath: "sublayerTransform")
        spring.fromValue = NSValue(
            caTransform3D: targetView.layer.presentation()?.sublayerTransform ?? targetView.layer.sublayerTransform
        )
        spring.toValue = NSValue(caTransform3D: targetTransform)
        spring.mass = pressed ? 1.36 : 2.0
        spring.stiffness = pressed ? 568.0 : 460.0
        spring.damping = pressed ? 39.7 : 21.8
        spring.duration = spring.settlingDuration
        spring.fillMode = .both
        spring.isRemovedOnCompletion = false
        targetView.layer.sublayerTransform = targetTransform
        targetView.layer.add(spring, forKey: "orpheusGlassTouchSpring")
    }
}

@MainActor
public final class OrpheusLiquidGlassView: ExpoView {
    private let layerDelegate = OrpheusNullActionDelegate()
    private let glassClipContainer = UIView()
    private let reactContentView = UIView()

    private var backdropLayer: CALayer?
    private var fallbackBlurView: UIVisualEffectView?

    private let tintLayer = CALayer()
    private let sheenClipLayer = CALayer()
    private let sheenLayer = CAGradientLayer()
    private let rimLayer = CAGradientLayer()
    private let rimMaskLayer = CAShapeLayer()
    private let radialHighlightLayer = CAGradientLayer()

    private var highlightRecognizer: OrpheusGlassHighlightRecognizer?

    // Subtle iOS 26/27-aligned vibrancy color matrix (1.12x saturation) to avoid orange/oversaturated shift
    private static let subtleGlassColorMatrix: [Float] = [
        1.0945, -0.0858, -0.0087, 0.0, 0.0,
        -0.0255, 1.0342, -0.0087, 0.0, 0.0,
        -0.0255, -0.0858, 1.1113, 0.0, 0.0,
        0.0, 0.0, 0.0, 1.0, 0.0
    ]

    private var propCornerRadius: CGFloat = -1.0
    private var propIsDark: Bool = false
    private var propGlassStyle: String = "regular"
    private var propTintColor: UIColor?
    private var propBlurRadius: CGFloat?
    private var propIsInteractive: Bool = false
    private var propRefractionEnabled: Bool = true
    private var propShadowEnabled: Bool = true
    private var propBorderOpacity: CGFloat = 1.0

    private var lastAppliedMeshKey: String = ""
    private var lastFilterConfigKey: String = ""

    public required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        backgroundColor = .clear
        isOpaque = false
        clipsToBounds = false
        layer.masksToBounds = false

        glassClipContainer.isUserInteractionEnabled = false
        glassClipContainer.clipsToBounds = true
        glassClipContainer.backgroundColor = .clear
        glassClipContainer.layer.cornerCurve = .continuous

        reactContentView.backgroundColor = .clear
        reactContentView.isOpaque = false
        reactContentView.clipsToBounds = false

        tintLayer.delegate = layerDelegate
        sheenClipLayer.delegate = layerDelegate
        sheenClipLayer.masksToBounds = true
        sheenLayer.delegate = layerDelegate
        sheenLayer.startPoint = CGPoint(x: 0.5, y: 0.0)
        sheenLayer.endPoint = CGPoint(x: 0.5, y: 1.0)
        sheenLayer.locations = [0.0, 0.28, 0.58, 0.82, 1.0]

        rimLayer.delegate = layerDelegate
        rimLayer.startPoint = CGPoint(x: 0.08, y: 0.0)
        rimLayer.endPoint = CGPoint(x: 0.92, y: 1.0)
        rimLayer.locations = [0.0, 0.45, 0.72, 1.0]

        rimMaskLayer.delegate = layerDelegate
        rimMaskLayer.fillColor = UIColor.clear.cgColor
        rimMaskLayer.strokeColor = UIColor.black.cgColor
        rimLayer.mask = rimMaskLayer

        radialHighlightLayer.delegate = layerDelegate
        radialHighlightLayer.type = .radial
        radialHighlightLayer.colors = [
            UIColor(white: 1.0, alpha: 0.95).cgColor,
            UIColor(white: 1.0, alpha: 0.45).cgColor,
            UIColor(white: 1.0, alpha: 0.0).cgColor
        ]
        radialHighlightLayer.locations = [0.0, 0.45, 1.0]
        radialHighlightLayer.startPoint = CGPoint(x: 0.5, y: 0.5)
        radialHighlightLayer.endPoint = CGPoint(x: 1.0, y: 1.0)
        radialHighlightLayer.opacity = 0.0

        glassClipContainer.layer.addSublayer(tintLayer)
        glassClipContainer.layer.addSublayer(sheenClipLayer)
        sheenClipLayer.addSublayer(sheenLayer)
        glassClipContainer.layer.addSublayer(rimLayer)
        glassClipContainer.layer.addSublayer(radialHighlightLayer)

        addSubview(glassClipContainer)
        addSubview(reactContentView)

        setupBackdropOrFallback()

        let recognizer = OrpheusGlassHighlightRecognizer(target: self, action: #selector(handleHighlightTap))
        recognizer.highlightLayer = radialHighlightLayer
        recognizer.scaleTargetView = self
        recognizer.isEnabled = false
        addGestureRecognizer(recognizer)
        highlightRecognizer = recognizer

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleReduceTransparencyChanged),
            name: UIAccessibility.reduceTransparencyStatusDidChangeNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func handleHighlightTap() {
    }

    @objc private func handleReduceTransparencyChanged() {
        lastFilterConfigKey = ""
        lastAppliedMeshKey = ""
        setupBackdropOrFallback()
        setNeedsLayout()
    }

    public override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
        let safeIndex = max(0, min(index, reactContentView.subviews.count))
        reactContentView.insertSubview(childComponentView, at: safeIndex)
    }

    public override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
        childComponentView.removeFromSuperview()
    }

    // MARK: - Props

    func setCornerRadius(_ value: Double?) {
        let next = CGFloat(value ?? -1.0)
        if propCornerRadius != next {
            propCornerRadius = next
            setNeedsLayout()
        }
    }

    func setIsDark(_ value: Bool?) {
        let next = value ?? false
        if propIsDark != next {
            propIsDark = next
            lastFilterConfigKey = ""
            setNeedsLayout()
        }
    }

    func setGlassStyle(_ value: String?) {
        let next = value ?? "regular"
        if propGlassStyle != next {
            propGlassStyle = next
            lastFilterConfigKey = ""
            lastAppliedMeshKey = ""
            setNeedsLayout()
        }
    }

    func setTintColorProp(_ value: UIColor?) {
        propTintColor = value
        setNeedsLayout()
    }

    func setBlurRadius(_ value: Double?) {
        let next = value.map { CGFloat($0) }
        if propBlurRadius != next {
            propBlurRadius = next
            lastFilterConfigKey = ""
            setNeedsLayout()
        }
    }

    func setIsInteractive(_ value: Bool?) {
        let next = value ?? false
        if propIsInteractive != next {
            propIsInteractive = next
            highlightRecognizer?.isEnabled = next
        }
    }

    func setRefractionEnabled(_ value: Bool?) {
        let next = value ?? true
        if propRefractionEnabled != next {
            propRefractionEnabled = next
            lastAppliedMeshKey = ""
            setNeedsLayout()
        }
    }

    func setShadowEnabled(_ value: Bool?) {
        let next = value ?? true
        if propShadowEnabled != next {
            propShadowEnabled = next
            setNeedsLayout()
        }
    }

    func setBorderOpacity(_ value: Double?) {
        let next = max(0.0, min(1.0, CGFloat(value ?? 1.0)))
        if propBorderOpacity != next {
            propBorderOpacity = next
            setNeedsLayout()
        }
    }

    // MARK: - Backdrop Setup

    private func setupBackdropOrFallback() {
        let shouldUseFallback = UIAccessibility.isReduceTransparencyEnabled
        if !shouldUseFallback, backdropLayer == nil, let created = OrpheusLiquidGlassBridge.createBackdropLayer() {
            fallbackBlurView?.removeFromSuperview()
            fallbackBlurView = nil

            created.delegate = layerDelegate
            glassClipContainer.layer.insertSublayer(created, at: 0)
            backdropLayer = created
            return
        }

        if shouldUseFallback || backdropLayer == nil {
            backdropLayer?.removeFromSuperlayer()
            backdropLayer = nil
            if fallbackBlurView == nil {
                let style: UIBlurEffect.Style = propIsDark ? .systemChromeMaterialDark : .systemChromeMaterialLight
                let blurView = UIVisualEffectView(effect: UIBlurEffect(style: style))
                blurView.isUserInteractionEnabled = false
                glassClipContainer.insertSubview(blurView, at: 0)
                fallbackBlurView = blurView
            }
        }
    }

    private func resolvedRadius(for size: CGSize) -> CGFloat {
        let maxRadius = min(size.width, size.height) * 0.5
        if propCornerRadius < 0.0 {
            return maxRadius
        }
        return max(0.0, min(propCornerRadius, maxRadius))
    }

    private func resolvedBlurRadius() -> CGFloat {
        if let custom = propBlurRadius {
            return max(0.0, custom)
        }
        switch propGlassStyle {
        case "lens":
            return 1.2
        case "clear":
            if #available(iOS 17.0, *) {
                return 2.0
            }
            return 3.0
        case "menu":
            if #available(iOS 17.0, *) {
                return 6.5
            }
            return 8.5
        default:
            if #available(iOS 17.0, *) {
                return 2.5
            }
            return 4.0
        }
    }

    private func resolvedTintColor() -> UIColor {
        if let custom = propTintColor {
            return custom
        }
        switch propGlassStyle {
        case "lens":
            return propIsDark
                ? UIColor(white: 1.0, alpha: 0.13)
                : UIColor(white: 0.0, alpha: 0.065)
        case "clear":
            return propIsDark
                ? UIColor(white: 0.10, alpha: 0.20)
                : UIColor(white: 1.0, alpha: 0.24)
        case "menu":
            return propIsDark
                ? UIColor(red: 0.11, green: 0.11, blue: 0.13, alpha: 0.44)
                : UIColor(white: 0.99, alpha: 0.56)
        default:
            return propIsDark
                ? UIColor(red: 0.10, green: 0.10, blue: 0.12, alpha: 0.26)
                : UIColor(white: 1.0, alpha: 0.34)
        }
    }

    private func updateFiltersIfNeeded() {
        guard let backdropLayer else {
            if let fallbackBlurView {
                fallbackBlurView.effect = UIBlurEffect(
                    style: propIsDark ? .systemChromeMaterialDark : .systemChromeMaterialLight
                )
            }
            return
        }

        let radius = resolvedBlurRadius()
        let skipColorMatrix = propGlassStyle == "clear" || propGlassStyle == "lens"
        let configKey = "\(propGlassStyle)-\(radius)-\(skipColorMatrix)"
        if lastFilterConfigKey == configKey {
            return
        }
        lastFilterConfigKey = configKey

        var filters: [Any] = []
        if !skipColorMatrix {
            if let colorMatrix = OrpheusLiquidGlassBridge.createColorMatrixFilter(
                values: Self.subtleGlassColorMatrix,
                backdropAware: true
            ) {
                filters.append(colorMatrix)
            }
        }
        if let blur = OrpheusLiquidGlassBridge.createGaussianBlurFilter(
            radius: Double(radius),
            normalizeEdges: true
        ) {
            filters.append(blur)
        }
        backdropLayer.filters = filters.isEmpty ? nil : filters
    }

    private func updateMeshTransformIfNeeded(size: CGSize, radius: CGFloat) {
        guard let backdropLayer else { return }
        if #available(iOS 17.0, *), propRefractionEnabled, size.width >= 16.0, size.height >= 16.0 {
            let magnitude: CGFloat
            switch propGlassStyle {
            case "menu":
                magnitude = 12.0
            case "lens":
                magnitude = 14.0
            default:
                magnitude = 18.0
            }
            let meshKey = "\(Int((size.width * 2.0).rounded()))x\(Int((size.height * 2.0).rounded()))-r\(Int((radius * 2.0).rounded()))-\(propGlassStyle)"
            if lastAppliedMeshKey != meshKey {
                lastAppliedMeshKey = meshKey
                let mesh = OrpheusLiquidGlassMesh.makeMeshTransform(
                    size: size,
                    cornerRadius: radius,
                    displacementMagnitudePoints: magnitude,
                    cornerResolution: 10,
                    outerEdgeDistance: 2.0
                )
                OrpheusLiquidGlassBridge.applyMeshTransform(mesh, to: backdropLayer)
            }
        } else if !lastAppliedMeshKey.isEmpty {
            lastAppliedMeshKey = ""
            OrpheusLiquidGlassBridge.applyMeshTransform(nil, to: backdropLayer)
        }
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        let size = bounds.size
        guard size.width > 0.0, size.height > 0.0 else {
            return
        }

        let radius = resolvedRadius(for: size)
        updateFiltersIfNeeded()

        CATransaction.begin()
        CATransaction.setDisableActions(true)

        glassClipContainer.frame = bounds
        glassClipContainer.layer.cornerRadius = radius
        reactContentView.frame = bounds

        if let backdropLayer {
            backdropLayer.frame = bounds
        }
        if let fallbackBlurView {
            fallbackBlurView.frame = bounds
        }

        tintLayer.frame = bounds
        tintLayer.backgroundColor = resolvedTintColor().cgColor

        sheenClipLayer.frame = bounds
        sheenClipLayer.cornerRadius = radius
        sheenLayer.frame = bounds
        if propIsDark {
            sheenLayer.colors = [
                UIColor(white: 1.0, alpha: 0.11).cgColor,
                UIColor(white: 1.0, alpha: 0.03).cgColor,
                UIColor(white: 1.0, alpha: 0.0).cgColor,
                UIColor(white: 1.0, alpha: 0.0).cgColor,
                UIColor(white: 1.0, alpha: 0.04).cgColor
            ]
        } else {
            sheenLayer.colors = [
                UIColor(white: 1.0, alpha: 0.28).cgColor,
                UIColor(white: 1.0, alpha: 0.08).cgColor,
                UIColor(white: 1.0, alpha: 0.0).cgColor,
                UIColor(white: 1.0, alpha: 0.0).cgColor,
                UIColor(white: 1.0, alpha: 0.08).cgColor
            ]
        }

        let strokeWidth: CGFloat = propIsDark ? 0.85 : 1.0
        rimLayer.frame = bounds
        if propBorderOpacity <= 0.001 {
            rimLayer.opacity = 0.0
        } else {
            rimLayer.opacity = 1.0
            let b = propBorderOpacity
            if propIsDark {
                rimLayer.colors = [
                    UIColor(white: 1.0, alpha: 0.38 * b).cgColor,
                    UIColor(white: 1.0, alpha: 0.07 * b).cgColor,
                    UIColor(white: 1.0, alpha: 0.09 * b).cgColor,
                    UIColor(white: 1.0, alpha: 0.22 * b).cgColor
                ]
            } else {
                rimLayer.colors = [
                    UIColor(white: 1.0, alpha: 0.82 * b).cgColor,
                    UIColor(white: 1.0, alpha: 0.20 * b).cgColor,
                    UIColor(white: 1.0, alpha: 0.26 * b).cgColor,
                    UIColor(white: 1.0, alpha: 0.54 * b).cgColor
                ]
            }
        }

        let insetRect = bounds.insetBy(dx: strokeWidth * 0.5, dy: strokeWidth * 0.5)
        let rimRadius = max(0.0, radius - strokeWidth * 0.5)
        rimMaskLayer.frame = bounds
        rimMaskLayer.lineWidth = strokeWidth
        rimMaskLayer.path = UIBezierPath(roundedRect: insetRect, cornerRadius: rimRadius).cgPath

        if propShadowEnabled {
            layer.shadowColor = UIColor.black.cgColor
            layer.shadowOffset = CGSize(width: 0.0, height: propGlassStyle == "menu" ? 10.0 : 6.0)
            layer.shadowRadius = propGlassStyle == "menu" ? 22.0 : 16.0
            layer.shadowOpacity = propIsDark ? 0.38 : 0.15
            layer.shadowPath = UIBezierPath(roundedRect: bounds, cornerRadius: radius).cgPath
        } else {
            layer.shadowOpacity = 0.0
            layer.shadowPath = nil
        }

        CATransaction.commit()

        updateMeshTransformIfNeeded(size: size, radius: radius)
    }
}
