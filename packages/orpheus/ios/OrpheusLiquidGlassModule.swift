import UIKit
import ExpoModulesCore

public final class BBPlayerLiquidGlassModule: Module {
    public func definition() -> ModuleDefinition {
        Name("BBPlayerLiquidGlass")

        AsyncFunction("measureViewInWindow") { (viewTag: Int) -> [String: Double]? in
            guard let view = self.appContext?.findView(withTag: viewTag, ofType: UIView.self),
                  let window = view.window else {
                return nil
            }

            let anchorRect = view.convert(view.bounds, to: window)
            guard anchorRect.origin.x.isFinite,
                  anchorRect.origin.y.isFinite,
                  anchorRect.size.width.isFinite,
                  anchorRect.size.height.isFinite,
                  (anchorRect.size.width > 0 || anchorRect.size.height > 0) else {
                return nil
            }

            var boundsRect = window.bounds
            var responder: UIResponder? = view.next
            while let current = responder {
                if let vc = current as? UIViewController,
                   vc.presentingViewController != nil,
                   vc.view.window === window {
                    let vcRect = vc.view.convert(vc.view.bounds, to: window).intersection(window.bounds)
                    if !vcRect.isNull && !vcRect.isEmpty && vcRect.width >= 200 && vcRect.height >= 200 {
                        boundsRect = vcRect
                        break
                    }
                }
                responder = current.next
            }

            return [
                "x": Double(anchorRect.origin.x),
                "y": Double(anchorRect.origin.y),
                "width": Double(anchorRect.size.width),
                "height": Double(anchorRect.size.height),
                "boundsX": Double(boundsRect.origin.x),
                "boundsY": Double(boundsRect.origin.y),
                "boundsWidth": Double(boundsRect.size.width),
                "boundsHeight": Double(boundsRect.size.height),
                "windowWidth": Double(window.bounds.size.width),
                "windowHeight": Double(window.bounds.size.height),
            ]
        }.runOnQueue(.main)

        View(OrpheusLiquidGlassView.self) {
            Prop("cornerRadius") { (view: OrpheusLiquidGlassView, value: Double?) in
                view.setCornerRadius(value)
            }

            Prop("isDark") { (view: OrpheusLiquidGlassView, value: Bool?) in
                view.setIsDark(value)
            }

            Prop("glassStyle") { (view: OrpheusLiquidGlassView, value: String?) in
                view.setGlassStyle(value)
            }

            Prop("tintColor") { (view: OrpheusLiquidGlassView, value: UIColor?) in
                view.setTintColorProp(value)
            }

            Prop("blurRadius") { (view: OrpheusLiquidGlassView, value: Double?) in
                view.setBlurRadius(value)
            }

            Prop("isInteractive") { (view: OrpheusLiquidGlassView, value: Bool?) in
                view.setIsInteractive(value)
            }

            Prop("refractionEnabled") { (view: OrpheusLiquidGlassView, value: Bool?) in
                view.setRefractionEnabled(value)
            }

            Prop("shadowEnabled") { (view: OrpheusLiquidGlassView, value: Bool?) in
                view.setShadowEnabled(value)
            }

            Prop("borderOpacity") { (view: OrpheusLiquidGlassView, value: Double?) in
                view.setBorderOpacity(value)
            }
        }
    }
}
