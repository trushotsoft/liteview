<div align="center">

# 轻览 LiteView

预览 PSD、AI、PDF、SVG 等设计文件，支持多页翻页、5%–800% 缩放与打印当前页。

[下载最新版](https://github.com/TrushotSoft/liteview/releases/latest) · [更新日志](./CHANGELOG.md) · [反馈问题](https://github.com/TrushotSoft/liteview/issues) · [全部软件](https://www.qunxiang.com.cn/products/)

</div>

![轻览 LiteView 主界面](./images/preview.png)

*轻览 v1.2.0 · 主界面*

## 快速开始

1. 打开[最新版发布页](https://github.com/TrushotSoft/liteview/releases/latest)，在 **Assets** 中下载以 `LiteView-setup-` 开头的安装包，双击运行并按向导完成安装。
2. 启动轻览，按 `Ctrl+O` 选择文件，或将 AI、PSD、TIFF、PDF、SVG 与 JPEG、PNG 等图片拖入窗口。
3. 滚轮或缩放按钮调整比例（5%–800%），拖动平移，左右方向键翻页；点「适应」或双击画面恢复整页显示。
4. 需要纸质稿时点「打印」，输出当前页。

> 程序不提供编辑、保存与另存功能，翻页、缩放与打印均不写入源文件。工具栏「删除文件」会将当前文件移入回收站，执行前请确认已备份。

## 功能

| 功能 | 说明 |
| --- | --- |
| **格式支持** | 打开 AI、PSD、TIFF、PDF、SVG 与 JPEG、PNG、GIF、WebP、BMP |
| **翻页浏览** | 多页 PDF、TIFF 与含 PDF 数据的 AI 连续翻页，支持左右方向键 |
| **自由缩放** | 5%–800% 缩放，拖动平移查看细节 |
| **打印输出** | 打印当前页 |

## 使用边界

- AI 文件须保存为包含 PDF 兼容数据的形式，否则无法预览。
- PSD 以合成图显示；缺少字体、使用特殊混合模式或色彩模式时，显示结果可能与 Photoshop 不一致。
- 像素总量超过约 8000 万的 TIFF 或 PSD 受内存限制，可能无法打开并给出提示。
- 加密 PDF 暂不支持打开。
- 程序不改动系统已有的文件关联，文件仍可用对应软件打开。
- 「删除文件」在支持回收站的磁盘上将文件移入回收站；U 盘、网络盘或不支持回收站的位置会直接永久删除。
- 打印效果取决于打印机与驱动。

> 预览结果仅供参考；制稿、校对与印刷请以原程序为准。

## 运行要求

| 项目 | 要求 |
| --- | --- |
| 系统 | Windows 10 及以上，64 位 |
| 内存 | 512 MB 及以上 |
| 磁盘 | 可用空间 100 MB 以上 |
| WebView2 | 需具备 WebView2 运行时，Windows 11 已自带，Windows 10 通常已随 Microsoft Edge 安装 |

## 从源码构建

1. 准备 Windows 10/11、Node.js 22 及以上、Rust 稳定版工具链（MSVC）、Visual Studio 生成工具（勾选「使用 C++ 的桌面开发」与 Windows SDK）及 WebView2 运行时。
2. 在仓库根目录执行 `npm install`。
3. 运行 `build.bat`，产物位于 `build\liteview.exe`。

首次编译需下载并编译 Rust 依赖，耗时数分钟至数十分钟。`src-tauri/.cargo/config.toml` 已配置静态链接 MSVC 运行库，产物不依赖 `VCRUNTIME140.dll`。

## 反馈

请在 [Issues](https://github.com/TrushotSoft/liteview/issues) 中注明软件版本、系统版本、文件格式、操作步骤与报错原文。截图请遮盖客户资料，勿上传原始文件。

## 许可

本项目采用 [MIT](./LICENSE) 许可。第三方组件声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)，许可证全文见 [licenses/](./licenses/)。

---

群像设计工作室 · [hi@qunxiang.com.cn](mailto:hi@qunxiang.com.cn)
