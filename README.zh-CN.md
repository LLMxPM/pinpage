# PinPage

PinPage 把任意网页或本地 HTML 工具变成常驻桌面的小组件：在线页面可以浮在其他窗口上方或固定在桌面，本地 HTML 直接导入即可运行，不占浏览器标签，也不用单独打包成桌面应用。

PinPage 适合需要随时瞥一眼的内容：计时器、便签、桌面天气、自选行情、文件夹、系统监控，以及用大模型生成的本地 HTML 小工具。

[![Latest Release](https://img.shields.io/github/v/release/LLMxPM/pinpage?display_name=tag)](https://github.com/LLMxPM/pinpage/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20macOS%20Experimental-0078D4)](docs/platforms.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![CI](https://github.com/LLMxPM/pinpage/actions/workflows/ci.yml/badge.svg)](https://github.com/LLMxPM/pinpage/actions/workflows/ci.yml)

[English](README.md) | 简体中文

## 截图

![桌面悬浮窗口](docs/screenshots/desktop.jpg)
_把需要常驻的页面固定在桌面或悬浮在视线内，低打扰、随时可见。_

![管理工作台](docs/screenshots/workspace.png)
_按需打开的工作台：页面卡片、内置工具示例库、「智能体与 CLI」入口与快捷操作。_

![页面设置](docs/screenshots/pin-settings.png)
_页面设置：顶部预设快捷条、外观、尺寸与位置、页面与来源及逐页权限。_

## 项目特点

- **桌面常驻与透明美学**：页面可浮动在其他应用上方（支持始终置顶），或直接固定在桌面层；逐页设置边框样式（系统边框／无边框／6 逻辑像素原生圆角，两种无边框均清除系统阴影与描边）。Windows 下支持逐页开启页面背景透明且不重载运行状态。悬浮页不占任务栏，工作台按需创建、关闭即销毁，托盘随时找回窗口。
- **网页和本地 HTML 都能用，无需打包部署**：支持 HTTP/HTTPS 与本地开发地址，也可直接导入目录或单个 HTML 文件；大模型生成的本地小工具开箱即用，相对路径的 CSS、图片、ES 模块和 JSON 正常工作。导入页可连同 `localStorage`、`sessionStorage`、`IndexedDB`、默认窗口布局与命名预设一起导出为便携的 `.pinpage` 页面包。
- **精确窗口控制、预设与九宫格停靠**：支持逻辑尺寸、绝对桌面坐标或目标屏幕逻辑边距定位，多屏及 DPI 变化后恢复仍可找回；独立位置锁和大小锁，窗口设置即时生效并支持撤销上次调整。支持页面级命名预设（位置可选绑定，切换形态不乱飞）、覆盖更新现有预设，以及在右键菜单、卡片菜单与设置中一键使用 3×3 九宫格停靠。默认按住 `Ctrl` + 左键拖动无边框窗口（可修改或关闭），直接右键即可打开窗口菜单（也可按页交给网页自行处理）。
- **面向 AI / 智能体的桌面工具工作流**：随 Windows 安装包提供 `pinpage-cli` 与自包含技能 `pinpage-pages`，工作台顶栏设有独立的「智能体与 CLI」面板。安装技能后，AI 编程助手可直接编写、安装、更新页面、制作命名窗口预设、查看诊断日志、采集真实桌面截图并导出 `.pinpage` 页面包。
- **分级宿主能力与清晰安全边界**：工作台与内容页使用独立 WebView，导入页运行在 `.localhost` 安全上下文与独立 CSP 下，不受信任页面不获得 Shell 或窗口管理权限。内容页默认可读只读宿主信息与约每秒一次的共享系统采样；并支持逐页授权多根目录文件夹只读与最近文件查询，以及逐页受控宿主网络请求（公网域名默认跟随 Windows 系统代理，局域网服务精确授权到协议、私有 IP 和端口）。
- **轻量与系统集成**：简体中文／English／跟随系统语言切换不重载已打开页面，支持可选 Windows 开机自启到托盘，以及 GitHub Release 签名应用内更新。首轮 Release 采样中，1、3、5 个静置计时器的整组私有提交内存约为 205 / 291 / 377 MiB（详见[架构与数据](docs/architecture.md#性能与资源)）。

## 内置六个桌面工具

示例库内置六个开箱即用的透明磨砂桌面工具，均以标准 `.pinpage` 包分发并自带命名窗口预设：

| 工具 | 用途 | 使用条件 |
| --- | --- | --- |
| **时间工具** | 专注／休息预设、1～1440 分钟自定义倒计时、三种时钟外观、秒表与今日专注统计 | 离线可用 |
| **随手便签** | 自由草稿纸、选区或光标行一键转待办／归入汇总便签、搜索与 JSON 备份恢复 | 离线可用 |
| **桌面天气** | 实况天气、预警、24 小时趋势曲线、7 日预报、生活指数、城市搜索与首次 IP 定位 | 需要联网（逐页宿主授权） |
| **自选行情** | 自选报价与真实分时、自动轮播、本地筛选、展示排序、涨跌配色与缓存（[说明](examples/stocks/README.md)） | 需要联网 |
| **文件夹** | 多根目录授权（最多 16 个）、目录树、近期动态扫描、星标快捷与资源管理器定位 | 需逐页授权文件夹 |
| **系统监控** | 共享 CPU／内存／网络／磁盘采样、历史趋势波形（30s/60s/120s）、高负载高亮与磁盘筛选 | 使用宿主系统采样 |

## 快速开始

### 日常使用

1. 从 [GitHub Releases](https://github.com/LLMxPM/pinpage/releases/latest) 下载 Windows x64 安装包并安装。
2. 点击「添加页面」，输入网页地址、导入本地 HTML／目录或 `.pinpage` 页面包，或直接从示例库添加工具。
3. 在页面上直接右键即可切换窗口预设、通过「停靠位置」九宫格靠边或打开「页面设置…」。默认按住 `Ctrl` 用左键拖动无边框窗口移动位置，从托盘可随时重新打开工作台。

### 配合 AI 编程助手制作专属工具

1. 点击工作台顶栏「智能体与 CLI」，将 `pinpage-pages` 技能安装到智能体的技能目录（安装后刷新智能体技能列表或开启新会话）。
2. 保持本机 CLI 控制开启，直接向你的 AI 助手描述想做的桌面小工具，即可自动完成页面编写、安装、调试与打包。

完整使用说明见[用户指南](docs/user-guide.md)，从源码构建见[开发与构建](docs/development.md)。

## 版本与平台支持

- **最新版本（[v0.4.0](https://github.com/LLMxPM/pinpage/releases/tag/v0.4.0)）**：更新六个内置透明桌面工具，支持预设按需包含窗口位置、九宫格快速停靠、目标屏幕逻辑边距定位、单页多根目录与最近文件查询，以及逐页宿主网络授权（含系统代理与局域网白名单）。v0.2.0 及以上用户可在应用内更新，v0.1.0 用户需手动安装。详见 [v0.4.0 更新说明](docs/release-notes/0.4.0.md)。
- **平台支持**：**Windows x64** 为完整支持平台。**macOS** 为实验性平台（默认仅提供标准浮动窗口，`experimental-macos-drag` 可显式启用固定 Option 拖动供社区测试；桌面模式、圆角、透明背景、窗口锁与可配置手势不可用）。详见[平台支持](docs/platforms.md)和[macOS 开发与社区验收](docs/macos-development.md)。

## 文档

- [用户指南](docs/user-guide.md)：安装启动、页面管理、窗口操作与预设停靠、智能体 CLI 与技能、托盘、数据迁移与常见问题。
- [架构与数据](docs/architecture.md)：窗口生命周期、安全边界、本地副本、页面包、配置模型、本机自动化与性能采样。
- [智能体 CLI 与 skill](docs/agent-cli.md)：`pinpage-cli` 命令、页面安装更新、命名窗口预设、页面包导出、诊断、桌面截图与离线技能管理。
- [页面包与示例制作](docs/page-packages.md)：`.pinpage` 清单结构、随包默认布局、命名预设与 CLI 打包流程。
- [示例开发与接入](docs/examples-development.md)：通过仓库 `AGENTS.md` 复用 `pinpage-pages` 公共参考，完成示例源码维护、内置注册、打包与验证。
- [开发与构建](docs/development.md)：环境准备、检查与测试、打包、独立验证实例与验收脚本。
- [当前状态与验收](docs/acceptance.md)：已实现能力、自动检查结果、桌面实测记录与待验收项。
- [平台支持](docs/platforms.md)：Windows 与 macOS 能力矩阵、配置回退与待验收范围。
- [macOS 开发与社区验收](docs/macos-development.md)：开发环境、默认与实验构建、CI 验证包和社区实机报告。
- [版本与升级](docs/releases.md)：版本脚本、签名构建、GitHub Release 发布与客户端升级行为。

## 许可证

PinPage 以 [MIT 许可证](LICENSE) 开源。
