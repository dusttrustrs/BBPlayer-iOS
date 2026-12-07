import Foundation
import CoreGraphics

private func bezierA(_ a1: CGFloat, _ a2: CGFloat) -> CGFloat {
    return 1.0 - 3.0 * a2 + 3.0 * a1
}

private func bezierB(_ a1: CGFloat, _ a2: CGFloat) -> CGFloat {
    return 3.0 * a2 - 6.0 * a1
}

private func bezierC(_ a1: CGFloat) -> CGFloat {
    return 3.0 * a1
}

private func calcBezier(_ t: CGFloat, _ a1: CGFloat, _ a2: CGFloat) -> CGFloat {
    return ((bezierA(a1, a2) * t + bezierB(a1, a2)) * t + bezierC(a1)) * t
}

private func calcSlope(_ t: CGFloat, _ a1: CGFloat, _ a2: CGFloat) -> CGFloat {
    return 3.0 * bezierA(a1, a2) * t * t + 2.0 * bezierB(a1, a2) * t + bezierC(a1)
}

private func getTForX(_ x: CGFloat, _ x1: CGFloat, _ x2: CGFloat) -> CGFloat {
    var t = x
    for _ in 0..<4 {
        let slope = calcSlope(t, x1, x2)
        if slope == 0.0 {
            return t
        }
        t -= (calcBezier(t, x1, x2) - x) / slope
    }
    return t
}

private func bezierPoint(_ x1: CGFloat, _ y1: CGFloat, _ x2: CGFloat, _ y2: CGFloat, _ x: CGFloat) -> CGFloat {
    var value = calcBezier(getTForX(x, x1, x2), y1, y2)
    if value >= 0.997 {
        value = 1.0
    }
    return value
}

private func roundedRectSDF(
    x: CGFloat,
    y: CGFloat,
    width: CGFloat,
    height: CGFloat,
    cornerRadius: CGFloat
) -> CGFloat {
    let px = x - width * 0.5
    let py = y - height * 0.5
    let qx = abs(px) - width * 0.5 + cornerRadius
    let qy = abs(py) - height * 0.5 + cornerRadius
    let outsideDist = hypot(max(qx, 0.0), max(qy, 0.0))
    let insideDist = min(max(qx, qy), 0.0)
    return outsideDist + insideDist - cornerRadius
}

private func roundedRectGradient(
    x: CGFloat,
    y: CGFloat,
    width: CGFloat,
    height: CGFloat,
    cornerRadius: CGFloat
) -> (nx: CGFloat, ny: CGFloat) {
    let px = x - width * 0.5
    let py = y - height * 0.5
    let qx = abs(px) - width * 0.5 + cornerRadius
    let qy = abs(py) - height * 0.5 + cornerRadius

    var nx: CGFloat = 0.0
    var ny: CGFloat = 0.0
    if qx > 0.0 && qy > 0.0 {
        let d = hypot(qx, qy)
        if d > 0.0 {
            nx = qx / d
            ny = qy / d
        }
    } else if qx > qy {
        nx = 1.0
        ny = 0.0
    } else {
        nx = 0.0
        ny = 1.0
    }

    if px < 0.0 { nx = -nx }
    if py < 0.0 { ny = -ny }
    return (nx, ny)
}

private func computeDisplacement(
    x: CGFloat,
    y: CGFloat,
    width: CGFloat,
    height: CGFloat,
    cornerRadius: CGFloat,
    edgeDistance: CGFloat
) -> (dx: CGFloat, dy: CGFloat, sdf: CGFloat) {
    let sdf = roundedRectSDF(x: x, y: y, width: width, height: height, cornerRadius: cornerRadius)
    let (nx, ny) = roundedRectGradient(x: x, y: y, width: width, height: height, cornerRadius: cornerRadius)

    let inwardX = -nx
    let inwardY = -ny
    let distFromEdge = -sdf
    let safeEdgeDistance = max(0.001, edgeDistance)
    let weight = max(0.0, min(1.0, 1.0 - distFromEdge / safeEdgeDistance))

    var dx = inwardX * weight
    var dy = inwardY * weight

    let mag = hypot(dx, dy)
    if mag > 0.0 {
        // Telegram-iOS GlassMesh refraction easing curve
        let newMag = bezierPoint(
            0.816137566137566,
            0.20502645502645533,
            0.5806878306878306,
            0.873015873015873,
            mag
        )
        let scale = newMag / mag
        dx *= scale
        dy *= scale
    }
    return (dx, dy, sdf)
}

private struct GlassMeshCacheKey: Hashable {
    var quantizedRadius: Int
    var quantizedEdgeDistance: Int
    var cornerResolution: Int
    var quantizedOuterEdgeDistance: Int
}

private struct GlassMeshTemplate {
    struct VertexTemplate {
        var baseX: CGFloat
        var sizeScaleX: CGFloat
        var baseY: CGFloat
        var sizeScaleY: CGFloat
        var dispX: CGFloat
        var dispY: CGFloat
        var depth: CGFloat
    }

    var vertices: [VertexTemplate]
    var faces: [OrpheusMeshFace]
}

@MainActor
enum OrpheusLiquidGlassMesh {
    private static var templateCache: [GlassMeshCacheKey: GlassMeshTemplate] = [:]

    private static func makeTemplate(
        cornerRadius: CGFloat,
        edgeDistance: CGFloat,
        cornerResolution: Int,
        outerEdgeDistance: CGFloat
    ) -> GlassMeshTemplate {
        let clampedRadius = max(1.0, cornerRadius)
        let refW = max(4.0 * clampedRadius, 100.0)
        let refH = max(4.0 * clampedRadius, 100.0)

        var vertices: [GlassMeshTemplate.VertexTemplate] = []
        var faces: [OrpheusMeshFace] = []
        var vertexIndex = 0

        func templateDisplacement(worldX: CGFloat, worldY: CGFloat) -> (CGFloat, CGFloat) {
            let (rawDispX, rawDispY, sdf) = computeDisplacement(
                x: worldX,
                y: worldY,
                width: refW,
                height: refH,
                cornerRadius: clampedRadius,
                edgeDistance: edgeDistance
            )
            let distToEdge = max(0.0, -sdf)
            let edgeBand = max(0.0, outerEdgeDistance)
            let edgeBoost: CGFloat
            if edgeBand > 0.0 {
                let t = max(0.0, min(1.0, (edgeBand - distToEdge) / edgeBand))
                edgeBoost = 1.0 + t * t * (3.0 - 2.0 * t) * 0.5
            } else {
                edgeBoost = 1.0
            }
            return (rawDispX * edgeBoost, rawDispY * edgeBoost)
        }

        func addVertex(
            baseX: CGFloat,
            scaleX: CGFloat,
            baseY: CGFloat,
            scaleY: CGFloat,
            depth: CGFloat = 0.0
        ) -> Int {
            let worldX = baseX + scaleX * refW
            let worldY = baseY + scaleY * refH
            let (dispX, dispY) = templateDisplacement(worldX: worldX, worldY: worldY)
            vertices.append(
                GlassMeshTemplate.VertexTemplate(
                    baseX: baseX,
                    sizeScaleX: scaleX,
                    baseY: baseY,
                    sizeScaleY: scaleY,
                    dispX: dispX,
                    dispY: dispY,
                    depth: depth
                )
            )
            let idx = vertexIndex
            vertexIndex += 1
            return idx
        }

        func addQuadFace(_ i0: Int, _ i1: Int, _ i2: Int, _ i3: Int) {
            faces.append(
                OrpheusMeshFace(
                    indices: (UInt32(i0), UInt32(i1), UInt32(i2), UInt32(i3)),
                    w: (0.0, 0.0, 0.0, 0.0)
                )
            )
        }

        let angularStepsBase = max(3, cornerResolution)
        let angularSteps = angularStepsBase % 2 == 0 ? angularStepsBase : angularStepsBase + 1
        let radialSteps = max(2, cornerResolution)
        let horizontalSegments = max(2, cornerResolution / 2 + 1)
        let verticalSegments = max(2, cornerResolution / 2 + 1)
        let r = clampedRadius

        func depthFactorsWithOuterBand(count: Int, band: CGFloat, maxRadius: CGFloat) -> [CGFloat] {
            guard count > 0, maxRadius > 0.0 else { return [0.0, 1.0] }
            let bandNorm = max(0.0, min(1.0, band / maxRadius))
            let innerSegments = max(1, count - 1)
            let innerMax = max(0.0, 1.0 - bandNorm)
            var factors: [CGFloat] = (0...innerSegments).map { i in
                innerMax * CGFloat(i) / CGFloat(innerSegments)
            }
            if let last = factors.last, abs(last - innerMax) >= 1e-4 {
                factors.append(innerMax)
            }
            if let last = factors.last, abs(last - 1.0) >= 1e-4 {
                factors.append(1.0)
            }
            return factors
        }

        let depthFactors = depthFactorsWithOuterBand(count: radialSteps, band: outerEdgeDistance, maxRadius: r)
        let angularFactors = (0...angularSteps).map { CGFloat($0) / CGFloat(angularSteps) }
        let outerToInner = Array(depthFactors.reversed())

        let topXCoeffs: [(base: CGFloat, scale: CGFloat)] = (0...horizontalSegments).map { i in
            let t = CGFloat(i) / CGFloat(horizontalSegments)
            return (base: r * (1.0 - 2.0 * t), scale: t)
        }
        let sideYCoeffs: [(base: CGFloat, scale: CGFloat)] = (0...verticalSegments).map { j in
            let t = CGFloat(j) / CGFloat(verticalSegments)
            return (base: r * (1.0 - 2.0 * t), scale: t)
        }
        let topYCoeffs: [(base: CGFloat, scale: CGFloat)] = outerToInner.map { factor in
            (base: r * (1.0 - factor), scale: 0.0)
        }
        let bottomYCoeffs: [(base: CGFloat, scale: CGFloat)] = depthFactors.map { factor in
            (base: -r * (1.0 - factor), scale: 1.0)
        }
        let leftXCoeffs: [(base: CGFloat, scale: CGFloat)] = outerToInner.map { factor in
            (base: r * (1.0 - factor), scale: 0.0)
        }
        let rightXCoeffs: [(base: CGFloat, scale: CGFloat)] = depthFactors.map { factor in
            (base: -r * (1.0 - factor), scale: 1.0)
        }

        func buildGridTemplate(
            xCoeffs: [(base: CGFloat, scale: CGFloat)],
            yCoeffs: [(base: CGFloat, scale: CGFloat)]
        ) {
            var indexGrid: [[Int]] = []
            for yc in yCoeffs {
                var row: [Int] = []
                for xc in xCoeffs {
                    row.append(addVertex(baseX: xc.base, scaleX: xc.scale, baseY: yc.base, scaleY: yc.scale))
                }
                indexGrid.append(row)
            }
            let numRows = indexGrid.count - 1
            let numCols = (indexGrid.first?.count ?? 1) - 1
            guard numRows > 0, numCols > 0 else { return }
            for row in 0..<numRows {
                for col in 0..<numCols {
                    addQuadFace(
                        indexGrid[row][col],
                        indexGrid[row][col + 1],
                        indexGrid[row + 1][col + 1],
                        indexGrid[row + 1][col]
                    )
                }
            }
        }

        func buildCornerTemplate(
            centerBaseX: CGFloat,
            centerScaleX: CGFloat,
            centerBaseY: CGFloat,
            centerScaleY: CGFloat,
            startAngle: CGFloat,
            endAngle: CGFloat
        ) {
            let ringRadials = outerToInner.filter { $0 > 0.0 }
            guard !ringRadials.isEmpty else { return }

            var ringIndices: [[Int]] = []
            for radial in ringRadials {
                let rad = r * radial
                var row: [Int] = []
                for t in angularFactors {
                    let angle = startAngle + (endAngle - startAngle) * t
                    let offsetX = rad * cos(angle)
                    let offsetY = rad * sin(angle)
                    row.append(
                        addVertex(
                            baseX: centerBaseX + offsetX,
                            scaleX: centerScaleX,
                            baseY: centerBaseY + offsetY,
                            scaleY: centerScaleY
                        )
                    )
                }
                ringIndices.append(row)
            }

            if ringIndices.count >= 2 {
                for ring in 0..<(ringIndices.count - 1) {
                    let outerRing = ringIndices[ring]
                    let innerRing = ringIndices[ring + 1]
                    for i in 0..<(outerRing.count - 1) {
                        addQuadFace(outerRing[i], outerRing[i + 1], innerRing[i + 1], innerRing[i])
                    }
                }
            }

            if let innermostRing = ringIndices.last {
                let ringSegments = innermostRing.count - 1
                guard ringSegments >= 2 else { return }
                let centerAnchor = addVertex(
                    baseX: centerBaseX,
                    scaleX: centerScaleX,
                    baseY: centerBaseY,
                    scaleY: centerScaleY,
                    depth: -0.02
                )
                var i = 0
                while i + 2 <= ringSegments {
                    addQuadFace(centerAnchor, innermostRing[i], innermostRing[i + 1], innermostRing[i + 2])
                    i += 2
                }
                if i < ringSegments {
                    addQuadFace(
                        centerAnchor,
                        innermostRing[ringSegments - 1],
                        innermostRing[ringSegments],
                        innermostRing[ringSegments]
                    )
                }
            }
        }

        buildGridTemplate(xCoeffs: topXCoeffs, yCoeffs: topYCoeffs)
        buildGridTemplate(xCoeffs: topXCoeffs, yCoeffs: bottomYCoeffs)
        buildGridTemplate(xCoeffs: leftXCoeffs, yCoeffs: sideYCoeffs)
        buildGridTemplate(xCoeffs: rightXCoeffs, yCoeffs: sideYCoeffs)
        buildGridTemplate(xCoeffs: topXCoeffs, yCoeffs: sideYCoeffs)

        buildCornerTemplate(centerBaseX: r, centerScaleX: 0.0, centerBaseY: r, centerScaleY: 0.0, startAngle: .pi, endAngle: 1.5 * .pi)
        buildCornerTemplate(centerBaseX: -r, centerScaleX: 1.0, centerBaseY: r, centerScaleY: 0.0, startAngle: 1.5 * .pi, endAngle: 2.0 * .pi)
        buildCornerTemplate(centerBaseX: -r, centerScaleX: 1.0, centerBaseY: -r, centerScaleY: 1.0, startAngle: .pi * 0.5, endAngle: 0.0)
        buildCornerTemplate(centerBaseX: r, centerScaleX: 0.0, centerBaseY: -r, centerScaleY: 1.0, startAngle: .pi, endAngle: .pi * 0.5)

        return GlassMeshTemplate(vertices: vertices, faces: faces)
    }

    static func makeMeshTransform(
        size: CGSize,
        cornerRadius: CGFloat,
        displacementMagnitudePoints: CGFloat = 18.0,
        cornerResolution: Int = 10,
        outerEdgeDistance: CGFloat = 2.0
    ) -> AnyObject? {
        guard size.width >= 8.0, size.height >= 8.0 else {
            return nil
        }

        let clampedRadius = max(2.0, min(cornerRadius, min(size.width, size.height) * 0.5))
        let edgeDistance = min(12.0, clampedRadius)

        let key = GlassMeshCacheKey(
            quantizedRadius: Int((clampedRadius * 2.0).rounded()),
            quantizedEdgeDistance: Int((edgeDistance * 2.0).rounded()),
            cornerResolution: cornerResolution,
            quantizedOuterEdgeDistance: Int((outerEdgeDistance * 2.0).rounded())
        )

        let template: GlassMeshTemplate
        if let cached = templateCache[key] {
            template = cached
        } else {
            if templateCache.count > 64 {
                templateCache.removeAll(keepingCapacity: true)
            }
            template = makeTemplate(
                cornerRadius: CGFloat(key.quantizedRadius) * 0.5,
                edgeDistance: CGFloat(key.quantizedEdgeDistance) * 0.5,
                cornerResolution: cornerResolution,
                outerEdgeDistance: CGFloat(key.quantizedOuterEdgeDistance) * 0.5
            )
            templateCache[key] = template
        }

        guard !template.vertices.isEmpty, !template.faces.isEmpty else {
            return nil
        }

        let w = size.width
        let h = size.height
        let displacementU = displacementMagnitudePoints / w
        let displacementV = displacementMagnitudePoints / h
        let insetPoints: CGFloat = -1.0
        let insetUOffset = insetPoints / w
        let insetVOffset = insetPoints / h
        let usableUNorm = (w - insetPoints * 2.0) / w
        let usableVNorm = (h - insetPoints * 2.0) / h

        var meshVertices: [OrpheusMeshVertex] = []
        meshVertices.reserveCapacity(template.vertices.count)
        for v in template.vertices {
            let worldX = v.baseX + v.sizeScaleX * w
            let worldY = v.baseY + v.sizeScaleY * h
            let u = worldX / w
            let vCoord = worldY / h
            let mappedU = insetUOffset + u * usableUNorm
            let mappedV = insetVOffset + vCoord * usableVNorm
            let fromX = max(0.0, min(1.0, mappedU + v.dispX * displacementU))
            let fromY = max(0.0, min(1.0, mappedV + v.dispY * displacementV))
            meshVertices.append(
                OrpheusMeshVertex(
                    from: CGPoint(x: fromX, y: fromY),
                    to: OrpheusMeshPoint3D(x: mappedU, y: mappedV, z: v.depth)
                )
            )
        }

        return meshVertices.withUnsafeBufferPointer { vBuf in
            template.faces.withUnsafeBufferPointer { fBuf in
                guard let vBase = vBuf.baseAddress, let fBase = fBuf.baseAddress else {
                    return nil
                }
                return OrpheusLiquidGlassBridge.createMeshTransform(
                    vertices: vBase,
                    vertexCount: meshVertices.count,
                    faces: fBase,
                    faceCount: template.faces.count
                ) as AnyObject?
            }
        }
    }
}
