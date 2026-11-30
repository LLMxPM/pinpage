# PinPage 文档

| 文档 | 内容 |
| --- | --- |
| [用户指南](user-guide.md) | 安装启动、添加与管理页面、窗口操作与预设停靠、设置、智能体 CLI 与技能、托盘、数据迁移、常见问题 |
| [架构与数据](architecture.md) | 模块组成、窗口生命周期、权限与安全边界、本地副本、页面包、配置模型、本机自动化与性能 |
| [页面包与示例制作](page-packages.md) | `.pinpage` 清单、随包默认窗口预设、标准示例源码与分发打包 |
| [示例开发与接入](examples-development.md) | 通过 `AGENTS.md` 引用唯一页面技能的公共规范，维护示例源码、内置注册、打包与验证 |
| [智能体 CLI 与 skill](agent-cli.md) | 命令、连接、页面更新、命名窗口预设、页面包导出、截图、诊断与离线技能管理；[原始实施规划](agent-cli-plan.md)保留设计基准 |
| [开发与构建](development.md) | 环境准备、目录结构、检查与测试、打包、独立验证实例、性能测量与验收脚本 |
| [当前状态与验收](acceptance.md) | 已实现能力、自动检查结果、桌面实测记录与待验收项 |
| [平台支持](platforms.md) | Windows 与 macOS／其他平台的能力矩阵、配置回退、macOS 当前范围与验收状态 |
| [macOS 开发与社区验收](macos-development.md) | 默认／Option 实验构建、环境与打包、CI 验证包、实机报告和协作门槛 |
| [版本与升级](releases.md) | 统一版本号、本地签名构建、GitHub Release 发布与升级数据保护 |

项目概览见英文 [README](../README.md) 或中文 [README](../README.zh-CN.md)。

## 截图

`docs/screenshots/` 中的截图用于 README 与用户指南。下表记录 Windows 正式版 v0.4.0 的桌面实拍刷新状态。

| 文件 | 用途 | v0.4.0 刷新说明 |
| --- | --- | --- |
| `desktop.jpg` | 桌面悬浮窗口主图 | 已刷新，展示六个透明磨砂工具，文件夹中的本机文件名已脱敏 |
| `floating-over-browser.png` | 置顶浮动模式 | 保留旧图，待重新实拍 |
| `workspace.png` | 管理工作台 | 已刷新，展示顶栏三个入口、页面卡片和示例库入口 |
| `pin-settings.png` | 页面设置 | 已刷新，展示预设快捷条、外观和四分组导航 |
| `guide-add-page.png` | 添加页面弹窗 | 已刷新，展示网页地址和导入页面入口 |
| `guide-settings-geometry.png` | 尺寸与位置 | 已刷新，展示目标屏幕的逻辑边距和九宫格快速停靠 |
| `guide-preferences.png` | 应用设置 | 已刷新，展示单页导航、开机自启和 Windows 系统代理开关 |
| `guide-examples.png` | 示例库 | 已刷新，完整展示 3×2 六工具卡片 |
| `guide-agent-cli.png` | 智能体与 CLI | 已新增，用户技能目录与 CLI 路径中的用户名均已脱敏 |
| `guide-tray.png` | 托盘菜单 | 保留旧图，待重新实拍 |

GitHub Social Preview 已从脱敏后的桌面原图裁切，尺寸为 1280 × 640。成片保存在 Git 忽略的本地路径 `runtime-data/github-social-preview.png`，供在 GitHub 仓库 Settings 中手动上传。

文档统一使用中文；项目 README 提供中英文两个版本，功能与命令变化时需要同步更新。
