#import "OrpheusFFmpegBridge.h"
#import <stdatomic.h>

@interface OrpheusFFmpegStreamInfo ()
@property (nonatomic, assign, readwrite) double durationSeconds;
@property (nonatomic, assign, readwrite) double sampleRate;
@property (nonatomic, assign, readwrite) NSInteger channels;
@property (nonatomic, assign, readwrite) int64_t bitRate;
@property (nonatomic, copy, readwrite) NSString *codecName;
@end

@implementation OrpheusFFmpegStreamInfo
@end

#if defined(ORPHEUS_HAS_FFMPEG) && ORPHEUS_HAS_FFMPEG

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/channel_layout.h>
#include <libavutil/error.h>
#include <libavutil/mem.h>
#include <libavutil/opt.h>
#include <libswresample/swresample.h>

static NSString *orpheusFFmpegErrorString(int errnum) {
    char buf[256] = {0};
    av_strerror(errnum, buf, sizeof(buf));
    return [NSString stringWithUTF8String:buf] ?: [NSString stringWithFormat:@"FFmpeg error %d", errnum];
}

typedef struct {
    __unsafe_unretained OrpheusFFmpegBridge *bridge;
    int64_t totalLength;
    atomic_bool aborted;
} OrpheusIOOpaque;

@interface OrpheusFFmpegBridge () {
    AVFormatContext *_fmtCtx;
    AVIOContext *_avioCtx;
    AVCodecContext *_codecCtx;
    SwrContext *_swrCtx;
    AVPacket *_packet;
    AVFrame *_frame;
    int _audioStreamIndex;
    AVRational _timeBase;
    double _outSampleRate;
    OrpheusIOOpaque _ioOpaque;

    // 溢出缓冲：当单个解码 AVFrame 大于调用方剩余容量时暂存多余 PCM 帧，避免丢失采样
    float *_pendingLeft;
    float *_pendingRight;
    NSInteger _pendingCapacity;
    NSInteger _pendingCount;
    NSInteger _pendingOffset;
    double _pendingPts;
}
@property (nonatomic, copy, nullable) OrpheusFFmpegReadBlock readBlock;
@property (nonatomic, copy, nullable) OrpheusFFmpegSeekBlock seekBlock;
@end

static int orpheus_io_read(void *opaque, uint8_t *buf, int buf_size) {
    OrpheusIOOpaque *io = (OrpheusIOOpaque *)opaque;
    if (!io || atomic_load(&io->aborted)) {
        return AVERROR_EXIT;
    }
    OrpheusFFmpegBridge *bridge = io->bridge;
    OrpheusFFmpegReadBlock block = bridge.readBlock;
    if (!block) {
        return AVERROR_EOF;
    }
    NSInteger n = block(buf, (NSInteger)buf_size);
    if (atomic_load(&io->aborted)) {
        return AVERROR_EXIT;
    }
    if (n <= 0) {
        return AVERROR_EOF;
    }
    return (int)n;
}

static int64_t orpheus_io_seek(void *opaque, int64_t offset, int whence) {
    OrpheusIOOpaque *io = (OrpheusIOOpaque *)opaque;
    if (!io || atomic_load(&io->aborted)) {
        return AVERROR_EXIT;
    }
    if (whence == AVSEEK_SIZE) {
        return io->totalLength > 0 ? io->totalLength : AVERROR(ENOSYS);
    }
    OrpheusFFmpegBridge *bridge = io->bridge;
    OrpheusFFmpegSeekBlock block = bridge.seekBlock;
    if (!block) {
        return AVERROR(ENOSYS);
    }
    int64_t pos = block(offset, whence & ~AVSEEK_FORCE);
    return pos >= 0 ? pos : AVERROR(EIO);
}

static int orpheus_interrupt_cb(void *opaque) {
    OrpheusIOOpaque *io = (OrpheusIOOpaque *)opaque;
    return (io && atomic_load(&io->aborted)) ? 1 : 0;
}

@implementation OrpheusFFmpegBridge

+ (BOOL)isFFmpegAvailable {
    return YES;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _audioStreamIndex = -1;
        _outSampleRate = 44100.0;
        atomic_init(&_ioOpaque.aborted, false);
        _ioOpaque.bridge = self;
        _ioOpaque.totalLength = -1;
    }
    return self;
}

- (void)dealloc {
    [self close];
}

- (void)ensurePendingCapacity:(NSInteger)needed {
    if (needed <= _pendingCapacity) return;
    NSInteger newCap = MAX(needed, MAX((NSInteger)8192, _pendingCapacity * 2));
    _pendingLeft = (float *)realloc(_pendingLeft, (size_t)newCap * sizeof(float));
    _pendingRight = (float *)realloc(_pendingRight, (size_t)newCap * sizeof(float));
    _pendingCapacity = newCap;
}

- (nullable OrpheusFFmpegStreamInfo *)openWithReadBlock:(OrpheusFFmpegReadBlock)readBlock
                                              seekBlock:(nullable OrpheusFFmpegSeekBlock)seekBlock
                                            totalLength:(int64_t)totalLength
                                                  error:(NSError * _Nullable * _Nullable)error {
    [self close];

    atomic_store(&_ioOpaque.aborted, false);
    _ioOpaque.bridge = self;
    _ioOpaque.totalLength = totalLength;
    self.readBlock = readBlock;
    self.seekBlock = seekBlock;

    const int ioBufferSize = 32768;
    uint8_t *ioBuffer = (uint8_t *)av_malloc(ioBufferSize);
    if (!ioBuffer) {
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-1 userInfo:@{NSLocalizedDescriptionKey: @"Out of memory allocating AVIO buffer"}];
        }
        return nil;
    }

    _avioCtx = avio_alloc_context(
        ioBuffer,
        ioBufferSize,
        0,
        &_ioOpaque,
        orpheus_io_read,
        NULL,
        seekBlock ? orpheus_io_seek : NULL
    );
    if (!_avioCtx) {
        av_free(ioBuffer);
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-2 userInfo:@{NSLocalizedDescriptionKey: @"Failed to allocate AVIOContext"}];
        }
        return nil;
    }

    _fmtCtx = avformat_alloc_context();
    if (!_fmtCtx) {
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-3 userInfo:@{NSLocalizedDescriptionKey: @"Failed to allocate AVFormatContext"}];
        }
        return nil;
    }

    _fmtCtx->pb = _avioCtx;
    _fmtCtx->flags |= AVFMT_FLAG_CUSTOM_IO | AVFMT_FLAG_FAST_SEEK;
    _fmtCtx->interrupt_callback.callback = orpheus_interrupt_cb;
    _fmtCtx->interrupt_callback.opaque = &_ioOpaque;
    // 针对纯音频极速探测：64 KB 探针 + 0.5s 最大分析时长，大幅压缩首播延迟
    _fmtCtx->probesize = 65536;
    _fmtCtx->max_analyze_duration = 500000;

    int ret = avformat_open_input(&_fmtCtx, NULL, NULL, NULL);
    if (ret < 0) {
        NSString *msg = orpheusFFmpegErrorString(ret);
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:ret userInfo:@{NSLocalizedDescriptionKey: msg}];
        }
        return nil;
    }

    ret = avformat_find_stream_info(_fmtCtx, NULL);
    if (ret < 0) {
        NSString *msg = orpheusFFmpegErrorString(ret);
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:ret userInfo:@{NSLocalizedDescriptionKey: msg}];
        }
        return nil;
    }

    const AVCodec *decoder = NULL;
    _audioStreamIndex = av_find_best_stream(_fmtCtx, AVMEDIA_TYPE_AUDIO, -1, -1, &decoder, 0);
    if (_audioStreamIndex < 0 || !decoder) {
        NSString *msg = @"No playable audio stream found";
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-4 userInfo:@{NSLocalizedDescriptionKey: msg}];
        }
        return nil;
    }

    AVStream *audioStream = _fmtCtx->streams[_audioStreamIndex];
    _timeBase = audioStream->time_base;

    _codecCtx = avcodec_alloc_context3(decoder);
    if (!_codecCtx) {
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-5 userInfo:@{NSLocalizedDescriptionKey: @"Failed to allocate AVCodecContext"}];
        }
        return nil;
    }

    ret = avcodec_parameters_to_context(_codecCtx, audioStream->codecpar);
    if (ret < 0) {
        NSString *msg = orpheusFFmpegErrorString(ret);
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:ret userInfo:@{NSLocalizedDescriptionKey: msg}];
        }
        return nil;
    }

    // 单线程低延迟软解（纯音频在 arm64 上 <0.4% CPU，无需多线程帧缓冲延迟）
    _codecCtx->thread_count = 1;
    ret = avcodec_open2(_codecCtx, decoder, NULL);
    if (ret < 0) {
        NSString *msg = orpheusFFmpegErrorString(ret);
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:ret userInfo:@{NSLocalizedDescriptionKey: msg}];
        }
        return nil;
    }

    int inSampleRate = _codecCtx->sample_rate > 0 ? _codecCtx->sample_rate : 44100;
    _outSampleRate = (double)inSampleRate;

    AVChannelLayout outLayout = AV_CHANNEL_LAYOUT_STEREO;
    AVChannelLayout inLayout = {0};
    if (_codecCtx->ch_layout.nb_channels > 0) {
        av_channel_layout_copy(&inLayout, &_codecCtx->ch_layout);
    } else {
        av_channel_layout_default(&inLayout, 2);
    }

    ret = swr_alloc_set_opts2(
        &_swrCtx,
        &outLayout,
        AV_SAMPLE_FMT_FLTP,
        inSampleRate,
        &inLayout,
        _codecCtx->sample_fmt,
        inSampleRate,
        0,
        NULL
    );
    av_channel_layout_uninit(&inLayout);
    if (ret < 0 || !_swrCtx || (ret = swr_init(_swrCtx)) < 0) {
        NSString *msg = orpheusFFmpegErrorString(ret);
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:ret userInfo:@{NSLocalizedDescriptionKey: msg}];
        }
        return nil;
    }

    _packet = av_packet_alloc();
    _frame = av_frame_alloc();
    if (!_packet || !_frame) {
        [self close];
        if (error) {
            *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-6 userInfo:@{NSLocalizedDescriptionKey: @"Failed to allocate packet/frame"}];
        }
        return nil;
    }

    double durationSec = 0.0;
    if (audioStream->duration != AV_NOPTS_VALUE && audioStream->duration > 0) {
        durationSec = (double)audioStream->duration * av_q2d(audioStream->time_base);
    } else if (_fmtCtx->duration != AV_NOPTS_VALUE && _fmtCtx->duration > 0) {
        durationSec = (double)_fmtCtx->duration / (double)AV_TIME_BASE;
    }

    OrpheusFFmpegStreamInfo *info = [[OrpheusFFmpegStreamInfo alloc] init];
    info.durationSeconds = isfinite(durationSec) && durationSec > 0 ? durationSec : 0.0;
    info.sampleRate = _outSampleRate;
    info.channels = MAX(1, _codecCtx->ch_layout.nb_channels);
    info.bitRate = _codecCtx->bit_rate > 0 ? _codecCtx->bit_rate : _fmtCtx->bit_rate;
    info.codecName = [NSString stringWithUTF8String:decoder->name] ?: @"audio";
    return info;
}

- (NSInteger)decodeIntoLeft:(float *)leftBuffer
                      right:(float *)rightBuffer
                  maxFrames:(NSInteger)maxFrames
              outPtsSeconds:(double *)outPtsSeconds {
    if (!_fmtCtx || !_codecCtx || !_swrCtx || !_packet || !_frame || maxFrames <= 0) {
        return -1;
    }
    if (atomic_load(&_ioOpaque.aborted)) {
        return -1;
    }

    NSInteger written = 0;
    BOOL recordedPts = NO;

    // 1. 先消费上次多余的 PCM 溢出帧
    if (_pendingCount > _pendingOffset) {
        NSInteger avail = _pendingCount - _pendingOffset;
        NSInteger toCopy = MIN(avail, maxFrames);
        memcpy(leftBuffer, _pendingLeft + _pendingOffset, (size_t)toCopy * sizeof(float));
        memcpy(rightBuffer, _pendingRight + _pendingOffset, (size_t)toCopy * sizeof(float));
        if (outPtsSeconds && !recordedPts) {
            *outPtsSeconds = _pendingPts + (double)_pendingOffset / _outSampleRate;
            recordedPts = YES;
        }
        written += toCopy;
        _pendingOffset += toCopy;
        if (_pendingOffset >= _pendingCount) {
            _pendingOffset = 0;
            _pendingCount = 0;
        }
        if (written >= maxFrames) {
            return written;
        }
    }

    // 2. 循环解封装与软解直到填满目标块或到达 EOF
    while (written < maxFrames && !atomic_load(&_ioOpaque.aborted)) {
        int ret = avcodec_receive_frame(_codecCtx, _frame);
        if (ret == 0) {
            double framePts = 0.0;
            if (_frame->best_effort_timestamp != AV_NOPTS_VALUE) {
                framePts = (double)_frame->best_effort_timestamp * av_q2d(_timeBase);
            } else if (_frame->pts != AV_NOPTS_VALUE) {
                framePts = (double)_frame->pts * av_q2d(_timeBase);
            }

            int outSamplesEstimate = (int)swr_get_out_samples(_swrCtx, _frame->nb_samples) + 32;
            [self ensurePendingCapacity:outSamplesEstimate];

            uint8_t *outPlanes[2] = {
                (uint8_t *)_pendingLeft,
                (uint8_t *)_pendingRight
            };
            int converted = swr_convert(
                _swrCtx,
                outPlanes,
                (int)_pendingCapacity,
                (const uint8_t **)_frame->extended_data,
                _frame->nb_samples
            );
            av_frame_unref(_frame);

            if (converted > 0) {
                NSInteger remaining = maxFrames - written;
                NSInteger toCopy = MIN((NSInteger)converted, remaining);
                memcpy(leftBuffer + written, _pendingLeft, (size_t)toCopy * sizeof(float));
                memcpy(rightBuffer + written, _pendingRight, (size_t)toCopy * sizeof(float));
                if (outPtsSeconds && !recordedPts) {
                    *outPtsSeconds = framePts;
                    recordedPts = YES;
                }
                written += toCopy;
                if (converted > toCopy) {
                    _pendingOffset = toCopy;
                    _pendingCount = converted;
                    _pendingPts = framePts;
                } else {
                    _pendingOffset = 0;
                    _pendingCount = 0;
                }
            }
            continue;
        }

        if (ret == AVERROR_EOF) {
            break;
        }

        if (ret != AVERROR(EAGAIN)) {
            return written > 0 ? written : -1;
        }

        // 需要送入下一个数据包
        int readRet = av_read_frame(_fmtCtx, _packet);
        if (readRet < 0) {
            if (readRet == AVERROR_EOF) {
                avcodec_send_packet(_codecCtx, NULL);
                continue;
            }
            return written > 0 ? written : -1;
        }

        if (_packet->stream_index == _audioStreamIndex) {
            int sendRet = avcodec_send_packet(_codecCtx, _packet);
            av_packet_unref(_packet);
            if (sendRet < 0 && sendRet != AVERROR(EAGAIN)) {
                continue;
            }
        } else {
            av_packet_unref(_packet);
        }
    }

    return written;
}

- (BOOL)seekToSeconds:(double)seconds {
    if (!_fmtCtx || !_codecCtx || _audioStreamIndex < 0) {
        return NO;
    }
    if (atomic_load(&_ioOpaque.aborted)) {
        return NO;
    }
    if (_fmtCtx->pb) {
        _fmtCtx->pb->eof_reached = 0;
        _fmtCtx->pb->error = 0;
    }
    double clamped = MAX(0.0, seconds);
    int64_t targetTs = (int64_t)(clamped / av_q2d(_timeBase));
    int ret = av_seek_frame(_fmtCtx, _audioStreamIndex, targetTs, AVSEEK_FLAG_BACKWARD);
    if (ret < 0) {
        ret = avformat_seek_file(_fmtCtx, -1, INT64_MIN, (int64_t)(clamped * AV_TIME_BASE), INT64_MAX, AVSEEK_FLAG_BACKWARD);
    }
    if (ret < 0) {
        return NO;
    }
    avcodec_flush_buffers(_codecCtx);
    if (_swrCtx) {
        swr_init(_swrCtx);
    }
    _pendingCount = 0;
    _pendingOffset = 0;
    return YES;
}

- (void)abort {
    atomic_store(&_ioOpaque.aborted, true);
}

- (void)close {
    atomic_store(&_ioOpaque.aborted, true);
    self.readBlock = nil;
    self.seekBlock = nil;

    if (_packet) {
        av_packet_free(&_packet);
        _packet = NULL;
    }
    if (_frame) {
        av_frame_free(&_frame);
        _frame = NULL;
    }
    if (_swrCtx) {
        swr_free(&_swrCtx);
        _swrCtx = NULL;
    }
    if (_codecCtx) {
        avcodec_free_context(&_codecCtx);
        _codecCtx = NULL;
    }
    if (_fmtCtx) {
        avformat_close_input(&_fmtCtx);
        _fmtCtx = NULL;
    }
    if (_avioCtx) {
        av_freep(&_avioCtx->buffer);
        avio_context_free(&_avioCtx);
        _avioCtx = NULL;
    }
    if (_pendingLeft) {
        free(_pendingLeft);
        _pendingLeft = NULL;
    }
    if (_pendingRight) {
        free(_pendingRight);
        _pendingRight = NULL;
    }
    _pendingCapacity = 0;
    _pendingCount = 0;
    _pendingOffset = 0;
    _audioStreamIndex = -1;
}

@end

#else

@implementation OrpheusFFmpegBridge

+ (BOOL)isFFmpegAvailable {
    return NO;
}

- (nullable OrpheusFFmpegStreamInfo *)openWithReadBlock:(OrpheusFFmpegReadBlock)readBlock
                                              seekBlock:(nullable OrpheusFFmpegSeekBlock)seekBlock
                                            totalLength:(int64_t)totalLength
                                                  error:(NSError * _Nullable * _Nullable)error {
    if (error) {
        *error = [NSError errorWithDomain:@"OrpheusFFmpeg" code:-100 userInfo:@{NSLocalizedDescriptionKey: @"FFmpeg libraries not linked in this build"}];
    }
    return nil;
}

- (NSInteger)decodeIntoLeft:(float *)leftBuffer
                      right:(float *)rightBuffer
                  maxFrames:(NSInteger)maxFrames
              outPtsSeconds:(double *)outPtsSeconds {
    return -1;
}

- (BOOL)seekToSeconds:(double)seconds {
    return NO;
}

- (void)abort {}
- (void)close {}

@end

#endif
