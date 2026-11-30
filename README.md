# PinPage

PinPage turns any web page or local HTML tool into an always-visible desktop widget: float online pages above other windows or pin them to the desktop, and run local HTML directly with no browser tabs and no app packaging.

PinPage is built for content you want at a glance—timers, notes, weather, market watch, folder browsers, system monitors, and local HTML tools generated with an LLM.

[![Latest Release](https://img.shields.io/github/v/release/LLMxPM/pinpage?display_name=tag)](https://github.com/LLMxPM/pinpage/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20macOS%20Experimental-0078D4)](docs/platforms.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![CI](https://github.com/LLMxPM/pinpage/actions/workflows/ci.yml/badge.svg)](https://github.com/LLMxPM/pinpage/actions/workflows/ci.yml)

English | [简体中文](README.zh-CN.md)

## Screenshots

![Floating pages over the desktop](docs/screenshots/desktop.jpg)
_Pages pinned to the desktop or floating in view—staying unobtrusive and always at hand._

![Workspace](docs/screenshots/workspace.png)
_The on-demand workspace: page cards, built-in tool gallery, Agents & CLI entry, and quick actions._

![Page settings](docs/screenshots/pin-settings.png)
_Page settings: preset quick bar, appearance, size & position, source, and per-page permissions._

## Highlights

- **Always-visible desktop widgets & transparency** — Float pages above other apps (with optional always-on-top) or pin them to the desktop layer. Choose per-page frame styles (system frame, borderless, or 6px native rounded borderless; both borderless modes suppress system shadows and outlines). On Windows, toggle transparent backgrounds per page without reloading running state. Pages stay off the taskbar, the workspace is created on demand and destroyed on close, and the system tray keeps every window recoverable.
- **Any web page or local HTML, ready to run** — Open HTTP/HTTPS URLs or local dev servers, or import a folder or single HTML file directly. LLM-generated HTML tools run natively with relative CSS, images, ES modules, and JSON intact. Export any imported page—along with its `localStorage`, `sessionStorage`, `IndexedDB`, default layout, and named presets—as a portable `.pinpage` package.
- **Precise window control, presets & 3×3 quick dock** — Position windows with logical sizes, absolute coordinates, or display-relative logical margins (with DPI and monitor correction on restore), plus independent position and size locks. Window changes apply and save immediately with undo for the last adjustment. Save page-scoped named presets (optionally keeping current window position so layout switches don't jump away), overwrite existing presets, or snap to any of 9 screen anchors via the 3×3 quick dock grid. Move borderless windows with `Ctrl` + left-drag (configurable) and open the window menu with a plain right-click (or hand right-clicks back to the page per window).
- **AI / Agent workflow for custom tools** — Bundled with `pinpage-cli` and the self-contained `pinpage-pages` skill, accessible from the workspace **Agents & CLI** panel. Once the skill is installed, your AI coding assistant can create, update, configure window presets, inspect logs, capture real desktop screenshots, and export `.pinpage` packages for your custom widgets.
- **Scoped host capabilities & clear security boundaries** — The workspace and content WebViews are strictly isolated; imported pages run in a `.localhost` secure context with an independent CSP and no shell or window-management privileges. Content pages can read host info and a shared 1-second system sample by default, request per-page read-only access to multiple folder roots and recent-file queries, and make host-mediated HTTPS requests to individually approved public domains (following the Windows system proxy by default) or explicitly approved LAN endpoints (scheme, private IP, and port).
- **Lightweight native experience** — Supports Simplified Chinese, English, or Windows system language without reloading open pages; optional launch at startup to the tray; signed GitHub Release in-app updates. In first-round Release sampling, 1 / 3 / 5 idle timers used about 205 / 291 / 377 MiB of private commit memory across the process group (see [architecture notes](docs/architecture.md#性能与资源)).

## Built-in desktop tools

The gallery includes six ready-to-use transparent desktop tools, each shipped as a `.pinpage` package with named window presets:

| Tool | What it does | Requirements |
| --- | --- | --- |
| **Time Tools** | Focus/break presets, 1–1440 min countdowns, 3 clock faces, stopwatch, daily focus stats | Offline |
| **Scratchpad & Notes** | Freehand scratchpad, one-click line/selection to to-do or summary notes, search, JSON backup | Offline |
| **Desktop Weather** | Live weather, alerts, 24h curve, 7-day forecast, indices, city search & first-run IP location | Internet (per-page host grant) |
| **Market Watch** | Watchlist quotes, intraday charts, filtering, sorting, color conventions & cache ([details](examples/stocks/README.md)) | Internet |
| **Folder** | Multi-root authorization (up to 16), folder tree, recent activity scan, stars & reveal in Explorer | Per-page folder grant |
| **System Monitor** | Shared CPU/memory/network/disk sampling, trend waveforms (30s/60s/120s), alerts & volume filter | Host system sample |

## Quick start

### Everyday use

1. Download and install the Windows x64 installer from [GitHub Releases](https://github.com/LLMxPM/pinpage/releases/latest).
2. Click **Add page** to open a web URL, import a local HTML file/folder or `.pinpage` package, or add a built-in tool from the gallery.
3. Right-click any page to switch window presets, snap via **Dock position**, or open **Page settings…**. Hold `Ctrl` (default) and left-drag to move borderless windows; reopen the workspace anytime from the system tray.

### Build custom widgets with an AI assistant

1. Click **Agents & CLI** in the workspace toolbar and install the `pinpage-pages` skill to your agent's skills directory (then refresh your agent's skill list or start a new session).
2. Keep local CLI control enabled and ask your AI assistant to build, install, debug, and package a desktop widget tailored to your workflow.

Full instructions live in the [user guide](docs/user-guide.md) (Chinese). To build from source, see [Development and build](docs/development.md) (Chinese).

## Releases & platform support

- **Latest release ([v0.4.0](https://github.com/LLMxPM/pinpage/releases/tag/v0.4.0))**: Updates the six built-in transparent desktop tools, adds optional window positions in presets, 3×3 quick docking, display-margin positioning, per-page multi-root folder access with recent-file queries, and per-page host network grants (with system proxy and LAN support). Users on v0.2.0 or later can update in-app; users on v0.1.0 need to install manually. See the [v0.4.0 release notes](docs/release-notes/0.4.0.md) (Chinese).
- **Platforms**: **Windows x64** is the fully supported platform. **macOS** is experimental (standard floating windows by default, with `experimental-macos-drag` for fixed Option-drag testing; desktop mode, rounded corners, transparent backgrounds, locks, and configurable gestures are unavailable). See [Platform support](docs/platforms.md) and [macOS development and verification](docs/macos-development.md) (Chinese).

## Documentation

- [User guide](docs/user-guide.md) (Chinese) — installation, pages, window control, presets & docking, agent CLI & skill, tray, migration, and FAQ.
- [Architecture and data](docs/architecture.md) (Chinese) — window lifecycle, security boundaries, local copies, page packages, configuration model, local automation, and memory measurements.
- [Agent CLI and skill](docs/agent-cli.md) (Chinese) — `pinpage-cli` commands, page install/update, named presets, package export, diagnostics, desktop screenshots, and offline skill management.
- [Page packages and examples](docs/page-packages.md) (Chinese) — `.pinpage` structure, default layouts, named presets, and CLI packaging workflows.
- [Example development and integration](docs/examples-development.md) (Chinese) — developing `examples/` with the shared `pinpage-pages` skill references, gallery registration, and verification.
- [Development and build](docs/development.md) (Chinese) — environment setup, checks, packaging, verification instances, and acceptance scripts.
- [Implementation and acceptance status](docs/acceptance.md) (Chinese) — implemented features, automated checks, desktop test records, and pending verification.
- [Platform support](docs/platforms.md) (Chinese) — Windows vs. macOS capability matrix, config fallbacks, and acceptance boundaries.
- [macOS development and verification](docs/macos-development.md) (Chinese) — setup, default and experimental builds, CI artifacts, and community test reports.
- [Versioning and updates](docs/releases.md) (Chinese) — version scripts, signed builds, GitHub Release publishing, and updater behavior.

## License

PinPage is released under the [MIT License](LICENSE).
