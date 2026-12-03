require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ExpoOrpheus'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author']
  s.homepage       = package['homepage']
  s.platforms      = {
    :ios => '15.0',
    :tvos => '15.1'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/bbplayer-app/bbplayer.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'MMKV'

  # Swift/Objective-C compatibility + optional static FFmpeg audio soft-decoder
  ffmpeg_dir = File.join(__dir__, 'ffmpeg')
  if File.exist?(File.join(ffmpeg_dir, 'lib', 'libavformat.a'))
    s.vendored_libraries = 'ffmpeg/lib/*.a'
    s.libraries = 'z'
    s.pod_target_xcconfig = {
      'DEFINES_MODULE' => 'YES',
      'HEADER_SEARCH_PATHS' => '"$(PODS_TARGET_SRCROOT)/ffmpeg/include"',
      'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) ORPHEUS_HAS_FFMPEG=1',
      'OTHER_SWIFT_FLAGS' => '$(inherited) -DORPHEUS_HAS_FFMPEG'
    }
  else
    s.pod_target_xcconfig = {
      'DEFINES_MODULE' => 'YES'
    }
  end
  
  s.source_files = "*.{h,m,swift}"
end
