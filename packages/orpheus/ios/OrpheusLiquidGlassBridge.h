#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#import <QuartzCore/QuartzCore.h>

NS_ASSUME_NONNULL_BEGIN

typedef struct OrpheusMeshPoint3D {
    CGFloat x;
    CGFloat y;
    CGFloat z;
} OrpheusMeshPoint3D;

typedef struct OrpheusMeshVertex {
    CGPoint from;
    OrpheusMeshPoint3D to;
} OrpheusMeshVertex;

typedef struct OrpheusMeshFace {
    unsigned int indices[4];
    float w[4];
} OrpheusMeshFace;

@interface OrpheusLiquidGlassBridge : NSObject

+ (nullable CALayer *)createBackdropLayer
    NS_SWIFT_NAME(createBackdropLayer());
+ (void)setBackdropScale:(double)scale onLayer:(CALayer *)layer
    NS_SWIFT_NAME(setBackdropScale(_:on:));
+ (nullable id)createGaussianBlurFilterWithRadius:(double)radius normalizeEdges:(BOOL)normalizeEdges
    NS_SWIFT_NAME(createGaussianBlurFilter(radius:normalizeEdges:));
+ (nullable id)createColorMatrixFilterWithValues:(const float *)values backdropAware:(BOOL)backdropAware
    NS_SWIFT_NAME(createColorMatrixFilter(values:backdropAware:));
+ (nullable id)createMeshTransformWithVertices:(const OrpheusMeshVertex *)vertices
                                   vertexCount:(NSInteger)vertexCount
                                         faces:(const OrpheusMeshFace *)faces
                                     faceCount:(NSInteger)faceCount
    NS_SWIFT_NAME(createMeshTransform(vertices:vertexCount:faces:faceCount:));
+ (void)applyMeshTransform:(nullable id)meshTransform toLayer:(CALayer *)layer
    NS_SWIFT_NAME(applyMeshTransform(_:to:));

@end

NS_ASSUME_NONNULL_END
