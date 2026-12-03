<div align="center">

<img src="./assets/brand/banner/readme-banner.jpg" alt="BBPlayer：B 站上想听的，值得一个专门的播放器" />

<h1>BBPlayer for iOS</h1>

**B 站上想听的，值得一个专门的播放器。**

[![Release](https://img.shields.io/github/v/release/dusttrustrs/BBPlayer-iOS?style=flat-square&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC&color=9db8ff)](https://github.com/dusttrustrs/BBPlayer-iOS/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/dusttrustrs/BBPlayer-iOS/total?style=flat-square&label=%E4%B8%8B%E8%BD%BD%E9%87%8F&color=b5a6ff)](https://github.com/dusttrustrs/BBPlayer-iOS/releases)
[![iOS](https://img.shields.io/badge/iOS-15.0%2B-007aff?style=flat-square&logo=apple&logoColor=white)](#下载与安装)
[![Upstream](https://img.shields.io/badge/Upstream-bbplayer--app%2FBBPlayer-purple?style=flat-square)](https://github.com/bbplayer-app/BBPlayer)
[![License](https://img.shields.io/github/license/dusttrustrs/BBPlayer-iOS?style=flat-square&label=%E8%AE%B8%E5%8F%AF&color=lightgrey)](./LICENSE)
[![Stars](https://img.shields.io/github/stars/dusttrustrs/BBPlayer-iOS?style=flat-square&label=Stars&color=ffcb47)](https://github.com/dusttrustrs/BBPlayer-iOS/stargazers)

[![下载 IPA](https://img.shields.io/badge/%E4%B8%8B%E8%BD%BD%20IPA-GitHub%20Releases-24292f?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/dusttrustrs/BBPlayer-iOS/releases/latest)
[![使用指南](https://img.shields.io/badge/%E4%BD%BF%E7%94%A8%E6%8C%87%E5%8D%97-bbplayer.roitium.com-4c6ef5?style=for-the-badge&logo=readthedocs&logoColor=white)](https://bbplayer.roitium.com/guides/)

[上游官网](https://bbplayer.roitium.com) · [使用指南](https://bbplayer.roitium.com/guides/) · [更新日志](https://github.com/dusttrustrs/BBPlayer-iOS/releases) · [问题反馈](https://github.com/dusttrustrs/BBPlayer-iOS/issues) · [上游仓库](https://github.com/bbplayer-app/BBPlayer)

</div>

> 📌 **项目说明**：本项目为 [bbplayer-app/BBPlayer](https://github.com/bbplayer-app/BBPlayer) 的 **iOS 社区维护与深度适配改版**。已同步上游最新特性（含 v2.9.0 核心更新），并将多项原仅限 Android 的特性移植至 iOS，同时针对 iOS / iPadOS 提供原生灵动岛、自定义主页背景与取色、悬浮底栏、双分支版本兼容与自动化 IPA 构建。

## 截图

<p align="center">
  <img src="./assets/readme/player.png" alt="音乐播放器：圆形封面、实时音频频谱、波浪进度条与装扮点赞动效" width="23%" />
  <img src="./assets/readme/lyrics.png" alt="逐字歌词：日文歌词逐字高亮，下方显示中文翻译与快捷翻译按钮" width="23%" />
  <img src="./assets/readme/podcast.png" alt="播客模式：长音频快退快进 15 秒、倍速、定时关闭与章节列表" width="23%" />
  <img src="./assets/readme/subtitles.png" alt="播客字幕：B 站字幕随播放实时定位高亮，支持搜索与点句跳转" width="23%" />
</p>

<p align="center"><sub>音乐播放器 · 逐字歌词 · 播客模式 · 播客字幕</sub></p>

<p align="center">
  <img src="./assets/readme/search.png" alt="搜索页：支持关键词、b23.tv 短链、视频链接与 AV/BV 号直达" width="23%" />
  <img src="./assets/readme/library.png" alt="音乐库：本地歌单、B 站收藏夹、合集、推荐与装扮顶栏" width="23%" />
  <img src="./assets/readme/profile.png" alt="我的页面：账号信息、累计听歌时长、完整播放次数与可折叠听歌热力图" width="23%" />
</p>

<p align="center"><sub>搜索 · 音乐库 · 我的</sub></p>

## 功能

### 听歌

- **逐字歌词与 Apple Music 风格**：自动从网易云音乐、QQ 音乐、酷狗匹配歌词，支持逐字进度、翻译、罗马音以及 Apple Music 风格弹簧聚焦动效；对不上时支持手动搜索、编辑歌词、时间轴偏移与歌词分享。歌词格式基于 [SPL 规范](https://bbplayer.roitium.com/SPL/)。
- **音质选择与 10 段均衡器**：支持 5 档音质选择（不可用时自动降档，下载同步生效），并移植了基于原生 PCM 处理的 **10 段均衡器**（内置 8 套预设与自定义调音）。
- **会变色的播放器**：从封面提取主题色，支持流体渐变与普通渐变背景；可选 Google 波浪进度条、封面周围实时音频频谱、黑胶圆形封面旋转、横屏双栏与分栏歌词播放器布局。
- **iOS 灵动岛与系统控制中心**：原生适配 iOS Now Playing 灵动岛 Live Activity、锁屏控制中心与后台持续播放，支持自由切换是否允许与其他应用同时播放。
- **完整的播放控制**：随机、循环、Gmail 风格左右滑动队列管理（左滑移除、右滑多选批量删除）、清空队列保留当前播放、定时关闭、响度均衡、启动时恢复进度。

### 播客

- **断点续播**：每段音频及多 P 视频单独记住播放进度，支持多 P 同步续播。
- **为长内容准备的控制**：快退 / 快进 15 秒、倍速调节、定时关闭、章节列表。
- **字幕跟读**：B 站字幕随播放实时定位并高亮当前句子，支持搜索关键词、点句跳转、导出 LRC。

### 音乐库

- **多种来源**：B 站收藏夹、订阅合集、稍后再看、关注的 UP 主投稿和分 P 视频都能直接浏览播放。
- **一键同步到本地**：值得留下的内容同步成本地歌单，支持多种排序方式、自由改名、拖动排序、批量整理，也能反向同步到 B 站。
- **导入外部歌单**：粘贴网易云音乐或 QQ 音乐歌单链接，自动在 B 站匹配对应曲目。
- **链接直达**：搜索框直接识别 BV / AV 号、b23.tv 短链和完整视频链接。
- **共享歌单**：通过独立的 BBPlayer 账号，一条链接邀请朋友订阅或一起协作编辑歌单。

### 离线与数据

- **iOS 端下载与导出**：整个歌单一键缓存离线播放，支持仅下载音频文件，并可将缓存曲目导出为带封面、元数据与内嵌歌词的 `.m4a` 文件。
- **听歌记录与年度报告**：累计听歌时长、完整播放次数、可折叠听歌热力图、每日历史、播放排行与年度听歌报告，数据只保存在本地。
- **备份**：导出 `.bbplayer` 备份文件，或直接备份到自己的 WebDAV。

### 个性化

- **B 站装扮与「我的主题」**：搜索并下载任意 B 站主题装扮和收藏集，换上对应的标题栏、进度滑块（支持自定义大小与偏移）、点赞动画、下拉刷新动画、头像框和开屏动画，并在独立的「我的主题」页面统一管理。
- **主题色与背景图片**：支持全局自定义主题色、Material Design 3 背景色自适应浸润、自定义主页背景图片（支持三页独立设置或统一设置），以及**主页背景自动取色**（自动提取「搜索」「音乐库」「我的」各自背景图主色调作为该页主题色）。
- **更多显示选项**：浅色 / 深色模式、墨水屏纯白背景、悬浮胶囊底栏、账号卡片透明化、iPad 大屏与全局横屏模式。

更多基础功能和使用方法可参考上游[使用指南](https://bbplayer.roitium.com/guides/)。

## 下载与安装

前往本仓库的 [GitHub Releases](https://github.com/dusttrustrs/BBPlayer-iOS/releases/latest)（或 GitHub Actions 构建产物）下载未签名 `.ipa` 安装包：

| 构建分支  | 产物名称                  | 适用系统                                 | 说明                                                         |
| --------- | ------------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| `dev`     | `BBPlayer-iOS-Unsigned`   | 较新 iOS / iPadOS（含 iOS 16.1+ 灵动岛） | 主开发分支，包含完整 Live Activity 灵动岛与现代系统特性      |
| `old-dev` | `BBPlayer-iOS15-Unsigned` | **iOS 15.0+**                            | 旧系统兼容分支，内置 iOS 15 兼容层与 Mach-O 二进制兼容性修补 |

### 自签安装方式

| 安装方式                              | 适用场景           | 说明                                                |
| ------------------------------------- | ------------------ | --------------------------------------------------- |
| **Sideloadly / AltStore / SideStore** | 未越狱真机         | 使用个人 Apple ID 签名安装（免费账号需每 7 天续签） |
| **企业 / 个人开发者自签证书**         | 任意支持设备       | 配合全能签、牛蛙助手、轻松签等工具直接签名安装      |
| **TrollStore（巨魔）**                | 支持巨魔的系统版本 | 永久有效、免越狱免续签                              |

> 💡 **开发者模式提示**：首次安装若提示「不受信任的开发者」或无法打开，请前往 iPhone **「设置 → 隐私与安全性」**，滑至底部开启 **「开发者模式」** 并重启设备。
>
> 安装后可在应用内 **「设置 → 通用 → 检查更新」** 检测本改版仓库的最新 Release。

## 常见问题

<details>
<summary><b>这是 B 站官方的应用吗？</b></summary>
<br />

不是。BBPlayer 是第三方开源项目，与哔哩哔哩没有任何关联。

</details>

<details>
<summary><b>必须登录 B 站账号吗？</b></summary>
<br />

不必。选择「游客模式」也能使用搜索、本地歌单、查看合集等大部分功能。访问自己的收藏夹、稍后再看等内容需要登录，支持扫码、手机验证码和手动填写 Cookie 三种方式。Cookie 只保存在设备上，只会发送给 B 站。

共享歌单使用独立的 BBPlayer 账号，与 B 站账号无关。

</details>

<details>
<summary><b>支持哪些 iOS / iPadOS 版本？<code>dev</code> 和 <code>old-dev</code> 应该选哪个？</b></summary>
<br />

本仓库同时维护两个构建分支：

- 如果设备运行较新的 iOS / iPadOS 系统，建议优先选择 **`dev`** 分支构建的 `BBPlayer-iOS-Unsigned`，可体验完整的灵动岛 Live Activity 等特性。
- 如果设备为 **iOS 15** 或使用主分支安装时出现兼容性问题，请下载 **`old-dev`** 分支构建的 `BBPlayer-iOS15-Unsigned`。

欢迎在 [Issues](https://github.com/dusttrustrs/BBPlayer-iOS/issues) 反馈你的设备型号与系统版本测试结果。

</details>

<details>
<summary><b>换手机或重装后，数据还在吗？</b></summary>
<br />

歌单、设置、播放记录都保存在本地。迁移或卸载重装前请在「设置 → 数据与备份」中导出 `.bbplayer` 备份，或者配置 WebDAV 云端备份。

</details>

<details>
<summary><b>应用会收集哪些数据？</b></summary>
<br />

构建中集成了脱敏的崩溃报告与匿名性能统计（只关联随机生成的匿名 ID，不收集 Cookie 或个人隐私信息）。你可以随时在「设置 → 通用设置」中关闭「分享数据」，完全停止上传。完整说明见[隐私政策](./PRIVACY.md)。

</details>

## 参与开发

BBPlayer 是一个 pnpm monorepo，移动端基于 React Native + Expo，播放引擎 [@bbplayer/orpheus](./packages/orpheus) 在 iOS 端基于 Swift / AVFoundation / AVAudioEngine，在 Android 端基于 Media3（ExoPlayer）。

```bash
pnpm install                              # 只能用 pnpm
pnpm --filter @bbplayer/mobile ios        # 构建并运行 iOS 开发版
pnpm lint && pnpm type-check              # 提交前检查
```

也可直接在 GitHub Actions 中手动触发 `Build iOS IPA (Unsigned)` 工作流完成云端免签 `.ipa` 编译打包。

欢迎通过 [Issue](https://github.com/dusttrustrs/BBPlayer-iOS/issues) 反馈 iOS 适配问题、提出建议，或直接提交 Pull Request。

<details>
<summary><b>项目结构</b></summary>
<br />

| 目录                                                                             | 说明                                                                        |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [apps/mobile](./apps/mobile)                                                     | 移动端应用（Expo、Drizzle ORM、Zustand、TanStack Query、Material Design 3） |
| [apps/backend](./apps/backend)                                                   | 歌单共享与更新查询服务（Hono、Cloudflare Workers）                          |
| [apps/docs](./apps/docs)                                                         | 官网与使用指南                                                              |
| [apps/update-server](./apps/update-server)                                       | 自托管的 Expo Updates 热更新服务                                            |
| [apps/update-publisher](./apps/update-publisher)                                 | 发布版本更新信息的 TUI 工具                                                 |
| [apps/hot-update-cli](./apps/hot-update-cli)                                     | 发布与管理热更新的命令行工具                                                |
| [packages/orpheus](./packages/orpheus)                                           | 跨平台音频播放引擎（iOS AVFoundation / 10 段 PCM 均衡器 & Android Media3）  |
| [packages/splash](./packages/splash)                                             | LRC / SPL 歌词解析与转换                                                    |
| [packages/image-theme-colors](./packages/image-theme-colors)                     | 封面与背景图主题色提取                                                      |
| [packages/expo-wavy-slider](./packages/expo-wavy-slider)                         | 波浪进度条与装扮滑块组件封装                                                |
| [packages/heatmap](./packages/heatmap)                                           | 基于 SVG 的日期热力图组件                                                   |
| [packages/native](./packages/native)                                             | BBPlayer 原生能力集成                                                       |
| [packages/react-native-bottom-tabs](./packages/react-native-bottom-tabs)         | 跨平台原生底部标签栏组件                                                    |
| [packages/bottom-tabs-react-navigation](./packages/bottom-tabs-react-navigation) | 原生底部标签栏与 React Navigation 桥接层                                    |
| [packages/logs](./packages/logs)                                                 | 日志库                                                                      |
| [packages/eslint-plugin](./packages/eslint-plugin)                               | 项目自定义 lint 规则（经 oxlint 运行）                                      |

</details>

## 捐赠（上游原作者）

如果 BBPlayer 对你有帮助，欢迎支持上游原作者 Roitium，请作者吃顿疯狂星期四，或者买一部 Galgame！

<table>
<tr>
<td align="center">
<details>
<summary>微信支付</summary>
<br />
<img src="./apps/mobile/assets/images/wechat.png" alt="微信支付收款码" width="200" />
</details>
</td>
<td align="center">
<details>
<summary>支付宝</summary>
<br />
<img src="./apps/mobile/assets/images/alipay.jpg" alt="支付宝收款码" width="200" />
</details>
</td>
</tr>
</table>

## 致谢

- 感谢上游项目 [bbplayer-app/BBPlayer](https://github.com/bbplayer-app/BBPlayer) 及其原作者团队带来的优秀设计与持续更新！
- BBPlayer 的许多功能和设计也受到了这些项目的启发：
  - [AzusaPlayer](https://github.com/lovegaoshi/azusa-player-mobile)
  - [HanversionOvO/BiliMusic](https://github.com/HanversionOvO/BiliMusic)
  - [BiliSound](https://github.com/bilisound/client-mobile)
  - [Salt Player](https://github.com/Moriafly/SaltPlayerSource)
  - [Spotify](https://spotify.com)
  - [FFmpeg](https://ffmpeg.org/)
  - 以及最重要的：[Bilibili](https://www.bilibili.com/)。在此表示感谢！（鞠躬）

## Star History

<a href="https://www.star-history.com/?repos=dusttrustrs%2FBBPlayer-iOS&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=dusttrustrs/BBPlayer-iOS&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=dusttrustrs/BBPlayer-iOS&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=dusttrustrs/BBPlayer-iOS&type=Date" />
 </picture>
</a>

## 免责声明

BBPlayer 是第三方开源项目，与哔哩哔哩（Bilibili）及文中提到的其他平台没有任何关联。BBPlayer 本身不提供、不托管任何音视频内容，所有内容均来自 Bilibili，版权归原作者所有。

## 许可

[MIT](./LICENSE) © Roitium & BBPlayer-iOS Contributors
