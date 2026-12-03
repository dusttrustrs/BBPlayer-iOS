#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NSInteger (^OrpheusFFmpegReadBlock)(uint8_t *buffer, NSInteger maxLength);
typedef int64_t (^OrpheusFFmpegSeekBlock)(int64_t offset, int whence);

@interface OrpheusFFmpegStreamInfo : NSObject
@property (nonatomic, assign, readonly) double durationSeconds;
@property (nonatomic, assign, readonly) double sampleRate;
@property (nonatomic, assign, readonly) NSInteger channels;
@property (nonatomic, assign, readonly) int64_t bitRate;
@property (nonatomic, copy, readonly) NSString *codecName;
@end

/**
 * FFmpeg 7.1 音频软解桥接层（libavformat + libavcodec + libswresample）。
 * 通过自定义 AVIOContext 接入 Swift HTTP/2 流式缓冲与本地预取缓存，
 * 零拷贝输出非交错立体声 Float32 PCM，直接送入 AVAudioEngine 播放。
 */
@interface OrpheusFFmpegBridge : NSObject

+ (BOOL)isFFmpegAvailable;

- (nullable OrpheusFFmpegStreamInfo *)openWithReadBlock:(OrpheusFFmpegReadBlock)readBlock
                                              seekBlock:(nullable OrpheusFFmpegSeekBlock)seekBlock
                                            totalLength:(int64_t)totalLength
                                                  error:(NSError * _Nullable * _Nullable)error
    NS_SWIFT_NAME(open(readBlock:seekBlock:totalLength:));

/**
 * 解码下一批音频帧为非交错立体声 Float32 PCM。
 * 返回值：>0 表示写入的每声道采样帧数；0 表示正常 EOF；<0 表示解码错误。
 */
- (NSInteger)decodeIntoLeft:(float *)leftBuffer
                      right:(float *)rightBuffer
                  maxFrames:(NSInteger)maxFrames
              outPtsSeconds:(double *)outPtsSeconds
    NS_SWIFT_NAME(decode(left:right:maxFrames:outPtsSeconds:));

- (BOOL)seekToSeconds:(double)seconds
    NS_SWIFT_NAME(seek(toSeconds:));

- (void)abort;
- (void)close;

@end

NS_ASSUME_NONNULL_END
