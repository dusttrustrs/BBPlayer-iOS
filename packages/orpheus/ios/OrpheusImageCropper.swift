import UIKit
import Foundation

enum OrpheusImageCropper {
    /// Crops a local image using normalized coordinates [0, 1] after normalizing EXIF orientation.
    static func cropImage(
        uri: String,
        normX: Double,
        normY: Double,
        normW: Double,
        normH: Double
    ) -> String? {
        let path: String
        if uri.hasPrefix("file://") {
            let raw = String(uri.dropFirst("file://".count))
            path = raw.removingPercentEncoding ?? raw
        } else {
            path = uri
        }

        guard let rawImage = UIImage(contentsOfFile: path) else {
            return nil
        }

        // Normalize EXIF orientation so pixel coordinates match visual display 1:1
        let normalizedImage: UIImage
        if rawImage.imageOrientation == .up {
            normalizedImage = rawImage
        } else {
            let format = UIGraphicsImageRendererFormat()
            format.scale = rawImage.scale
            format.opaque = false
            let renderer = UIGraphicsImageRenderer(size: rawImage.size, format: format)
            normalizedImage = renderer.image { _ in
                rawImage.draw(in: CGRect(origin: .zero, size: rawImage.size))
            }
        }

        guard let cgImage = normalizedImage.cgImage else {
            return nil
        }

        let pixelW = Double(cgImage.width)
        let pixelH = Double(cgImage.height)
        guard pixelW > 1.0 && pixelH > 1.0 else {
            return nil
        }

        let clampedX = min(max(normX, 0.0), 0.999)
        let clampedY = min(max(normY, 0.0), 0.999)
        let clampedW = min(max(normW, 0.001), 1.0 - clampedX)
        let clampedH = min(max(normH, 0.001), 1.0 - clampedY)

        let cropX = floor(clampedX * pixelW)
        let cropY = floor(clampedY * pixelH)
        let cropW = max(1.0, min(pixelW - cropX, ceil(clampedW * pixelW)))
        let cropH = max(1.0, min(pixelH - cropY, ceil(clampedH * pixelH)))

        let cropRect = CGRect(x: cropX, y: cropY, width: cropW, height: cropH)
        guard let croppedCG = cgImage.cropping(to: cropRect) else {
            return nil
        }

        let resultImage = UIImage(cgImage: croppedCG, scale: 1.0, orientation: .up)
        let ext = (path as NSString).pathExtension.lowercased()
        let usePng = (ext == "png")
        let data: Data?
        let outExt: String
        if usePng, let pngData = resultImage.pngData() {
            data = pngData
            outExt = "png"
        } else if let jpgData = resultImage.jpegData(compressionQuality: 0.92) {
            data = jpgData
            outExt = "jpg"
        } else {
            return nil
        }

        guard let finalData = data else { return nil }
        let fileName = "bbp_crop_\(UUID().uuidString).\(outExt)"
        let destUrl = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
        do {
            try finalData.write(to: destUrl, options: .atomic)
            return destUrl.absoluteString
        } catch {
            return nil
        }
    }
}
