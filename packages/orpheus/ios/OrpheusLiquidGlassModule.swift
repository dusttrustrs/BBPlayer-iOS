import UIKit
import ExpoModulesCore

public final class BBPlayerLiquidGlassModule: Module {
    public func definition() -> ModuleDefinition {
        Name("BBPlayerLiquidGlass")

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
