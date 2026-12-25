import UIKit
import PhotosUI
import UniformTypeIdentifiers

@available(iOS 14.0, *)
public final class PhotoPickerHelper: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    public static let shared = PhotoPickerHelper()

    private var activeToken: Int = 0
    private var activeCompletion: ((String?) -> Void)?
    private var isLoadingSelection: Bool = false

    public func pickSingleImage(
        from presenter: UIViewController? = nil,
        completion: @escaping (String?) -> Void
    ) {
        DispatchQueue.main.async {
            self.activeToken &+= 1
            let token = self.activeToken
            self.isLoadingSelection = false

            if let prev = self.activeCompletion {
                self.activeCompletion = nil
                prev(nil)
            }

            guard let hostVC = Self.resolveTopViewController(from: presenter) else {
                completion(nil)
                return
            }

            var config = PHPickerConfiguration()
            config.filter = .images
            config.selectionLimit = 1
            config.preferredAssetRepresentationMode = .compatible

            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            picker.presentationController?.delegate = self

            self.activeCompletion = completion
            hostVC.present(picker, animated: true) { [weak self] in
                guard let self = self, self.activeToken == token else { return }
                // Presentation succeeded; waiting for user selection or dismissal.
            }
        }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        let token = activeToken
        picker.dismiss(animated: true)

        guard let result = results.first else {
            finish(token: token, uri: nil)
            return
        }

        isLoadingSelection = true
        let provider = result.itemProvider

        if provider.canLoadObject(ofClass: UIImage.self) {
            provider.loadObject(ofClass: UIImage.self) { [weak self] object, _ in
                guard let self = self else { return }
                if let image = object as? UIImage {
                    self.saveNormalizedImage(image, token: token)
                } else {
                    self.loadImageFileFallback(provider: provider, token: token)
                }
            }
        } else {
            loadImageFileFallback(provider: provider, token: token)
        }
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard !isLoadingSelection else { return }
        finish(token: activeToken, uri: nil)
    }

    private func loadImageFileFallback(provider: NSItemProvider, token: Int) {
        let imageTypeId = UTType.image.identifier
        guard provider.hasItemConformingToTypeIdentifier(imageTypeId) else {
            finish(token: token, uri: nil)
            return
        }

        provider.loadFileRepresentation(forTypeIdentifier: imageTypeId) { [weak self] url, _ in
            guard let self = self else { return }
            guard let url = url, let image = UIImage(contentsOfFile: url.path) else {
                self.finish(token: token, uri: nil)
                return
            }
            self.saveNormalizedImage(image, token: token)
        }
    }

    private func saveNormalizedImage(_ image: UIImage, token: Int) {
        let normalized = Self.normalizeImage(image, maxDimension: 2560)
        guard let data = normalized.jpegData(compressionQuality: 0.9) else {
            finish(token: token, uri: nil)
            return
        }
        let fileName = "picked_bg_\(Int(Date().timeIntervalSince1970 * 1000))_\(UUID().uuidString.prefix(6)).jpg"
        let tempURL = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
        do {
            try data.write(to: tempURL, options: .atomic)
            finish(token: token, uri: tempURL.absoluteString)
        } catch {
            finish(token: token, uri: nil)
        }
    }

    private func finish(token: Int, uri: String?) {
        DispatchQueue.main.async {
            guard self.activeToken == token else { return }
            self.isLoadingSelection = false
            if let callback = self.activeCompletion {
                self.activeCompletion = nil
                callback(uri)
            }
        }
    }

    private static func normalizeImage(_ image: UIImage, maxDimension: CGFloat) -> UIImage {
        let size = image.size
        guard size.width > 0, size.height > 0 else { return image }
        let maxSide = max(size.width, size.height)
        let scaleFactor = maxSide > maxDimension ? (maxDimension / maxSide) : 1.0
        let targetSize = CGSize(
            width: max(1, round(size.width * scaleFactor)),
            height: max(1, round(size.height * scaleFactor))
        )

        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1.0
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
        return renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
    }

    private static func resolveTopViewController(from presenter: UIViewController?) -> UIViewController? {
        var top: UIViewController?
        if let presenter = presenter, !presenter.isBeingDismissed {
            top = presenter
        } else {
            let scenes = UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
            let foregroundScenes = scenes.filter {
                $0.activationState == .foregroundActive || $0.activationState == .foregroundInactive
            }
            let candidateScenes = foregroundScenes.isEmpty ? scenes : foregroundScenes
            let keyWindow = candidateScenes
                .flatMap { $0.windows }
                .first { $0.isKeyWindow }
                ?? candidateScenes.flatMap { $0.windows }.first
            top = keyWindow?.rootViewController
        }

        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }
}
