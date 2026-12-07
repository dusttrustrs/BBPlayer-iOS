#import "OrpheusLiquidGlassBridge.h"
#import <objc/runtime.h>

@implementation OrpheusLiquidGlassBridge

+ (nullable CALayer *)createBackdropLayer {
    NSString *className = [@"CA" stringByAppendingString:@"BackdropLayer"];
    Class cls = NSClassFromString(className);
    if (cls == Nil) {
        return nil;
    }

    id instance = [[cls alloc] init];
    if (![instance isKindOfClass:[CALayer class]]) {
        return nil;
    }

    CALayer *backdropLayer = (CALayer *)instance;
    [self setBackdropScale:1.0 onLayer:backdropLayer];
    backdropLayer.rasterizationScale = 1.0;
    backdropLayer.allowsEdgeAntialiasing = YES;
    return backdropLayer;
}

+ (void)setBackdropScale:(double)scale onLayer:(CALayer *)layer {
    if (layer == nil) {
        return;
    }
    SEL selector = NSSelectorFromString(@"setScale:");
    if ([layer respondsToSelector:selector]) {
        IMP imp = [layer methodForSelector:selector];
        if (imp != NULL) {
            void (*fn)(id, SEL, double) = (void (*)(id, SEL, double))imp;
            @try {
                fn(layer, selector, scale);
            } @catch (__unused NSException *exception) {
            }
        }
    }
}

+ (nullable id)createFilterWithName:(NSString *)filterName {
    if (filterName.length == 0) {
        return nil;
    }
    NSString *filterClassName = [@"CA" stringByAppendingString:@"Filter"];
    Class filterCls = NSClassFromString(filterClassName);
    if (filterCls == Nil) {
        return nil;
    }
    SEL selector = NSSelectorFromString(@"filterWithName:");
    if (![(id)filterCls respondsToSelector:selector]) {
        return nil;
    }
    IMP imp = [(id)filterCls methodForSelector:selector];
    if (imp == NULL) {
        return nil;
    }
    id (*fn)(id, SEL, NSString *) = (id (*)(id, SEL, NSString *))imp;
    @try {
        return fn(filterCls, selector, filterName);
    } @catch (__unused NSException *exception) {
        return nil;
    }
}

+ (nullable id)createGaussianBlurFilterWithRadius:(double)radius normalizeEdges:(BOOL)normalizeEdges {
    NSString *filterName = [@"gaussian" stringByAppendingString:@"Blur"];
    id filter = [self createFilterWithName:filterName];
    if (filter == nil) {
        return nil;
    }
    @try {
        [filter setValue:@(radius) forKey:@"inputRadius"];
        [filter setValue:@(normalizeEdges) forKey:@"inputNormalizeEdges"];
        return filter;
    } @catch (__unused NSException *exception) {
        return nil;
    }
}

+ (nullable id)createColorMatrixFilterWithValues:(const float *)values backdropAware:(BOOL)backdropAware {
    if (values == NULL) {
        return nil;
    }
    NSString *filterName = [@"color" stringByAppendingString:@"Matrix"];
    id filter = [self createFilterWithName:filterName];
    if (filter == nil) {
        return nil;
    }

    NSValue *matrixValue = [NSValue valueWithBytes:values objCType:"{CAColorMatrix=ffffffffffffffffffff}"];
    @try {
        [filter setValue:matrixValue forKey:@"inputColorMatrix"];
    } @catch (__unused NSException *exception) {
        return nil;
    }

    @try {
        [filter setValue:@(backdropAware) forKey:@"inputBackdropAware"];
    } @catch (__unused NSException *exception) {
    }

    return filter;
}

+ (nullable id)createMeshTransformWithVertices:(const OrpheusMeshVertex *)vertices
                                   vertexCount:(NSInteger)vertexCount
                                         faces:(const OrpheusMeshFace *)faces
                                     faceCount:(NSInteger)faceCount {
    if (vertices == NULL || faces == NULL || vertexCount <= 0 || faceCount <= 0) {
        return nil;
    }

    NSString *className = [@"CA" stringByAppendingString:@"MutableMeshTransform"];
    Class meshCls = NSClassFromString(className);
    if (meshCls == Nil) {
        return nil;
    }

    NSString *selName = [@"meshTransf" stringByAppendingString:@"ormWithVertexCount:vertices:faceCount:faces:depthNormalization:"];
    SEL createSel = NSSelectorFromString(selName);
    if (![(id)meshCls respondsToSelector:createSel]) {
        return nil;
    }

    IMP imp = [(id)meshCls methodForSelector:createSel];
    if (imp == NULL) {
        return nil;
    }

    id (*createFn)(id, SEL, NSUInteger, const OrpheusMeshVertex *, NSUInteger, const OrpheusMeshFace *, NSString *) =
        (id (*)(id, SEL, NSUInteger, const OrpheusMeshVertex *, NSUInteger, const OrpheusMeshFace *, NSString *))imp;

    id mesh = nil;
    @try {
        mesh = createFn(meshCls, createSel, (NSUInteger)vertexCount, vertices, (NSUInteger)faceCount, faces, @"none");
    } @catch (__unused NSException *exception) {
        return nil;
    }

    if (mesh != nil) {
        SEL subSel = NSSelectorFromString(@"setSubdivisionSteps:");
        if ([mesh respondsToSelector:subSel]) {
            IMP subImp = [mesh methodForSelector:subSel];
            if (subImp != NULL) {
                void (*subFn)(id, SEL, NSInteger) = (void (*)(id, SEL, NSInteger))subImp;
                @try {
                    subFn(mesh, subSel, 0);
                } @catch (__unused NSException *exception) {
                }
            }
        }
    }

    return mesh;
}

+ (void)applyMeshTransform:(nullable id)meshTransform toLayer:(CALayer *)layer {
    if (layer == nil) {
        return;
    }
    NSString *key = [@"mesh" stringByAppendingString:@"Transform"];
    @try {
        [layer setValue:meshTransform forKey:key];
    } @catch (__unused NSException *exception) {
    }
}

@end
