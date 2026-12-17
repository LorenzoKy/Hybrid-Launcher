# Hybrid Launcher

> [!NOTE]
> **Archive.** This repository is archived and read-only. Public development has paused; future updates and support are unknown.

Hybrid Launcher is a Windows (x64) game launcher and mod manager built on Win32, WebView2, .NET 10, and React/TypeScript.

## Overview

- **Library aggregation:** Detects installed and owned games from Steam, Epic Games, GOG, Xbox / Game Pass, Ubisoft Connect, the EA app, Rockstar Games Launcher, and user-defined folders.
- **Game management:** Per-game metadata, play time tracking, media gallery (HLS trailers and screenshots), PCGamingWiki integration, Steam reviews, hardware requirement checks, direct store downloads (Steam, Epic, GOG), and cloud save synchronization (OneDrive, MEGA, local/network folders).
- **Mod management:** Installation, configuration, conflict checks, and file-backup restoration for OptiScaler (including unofficial forks and custom DLLs), ReShade, RenoDX, Luma, DXVK, VKD3D-Proton, Ultra+, and experimental DLSS 5 tooling.
- **Interfaces:** Desktop window (`Win32Host` + WebView2), full-screen controller-oriented Big Picture mode, and DirectComposition achievement pop-up overlays.

## Repository layout

- `src/HybridLauncher/` — Win32 window host, WebView2 bridge, JSON-RPC feeds, overlay host, and session controller.
- `src/HybridLauncher.Core/` — Store scanners, direct downloaders, cloud sync, mod installers, hardware checks, achievement readers, and localization.
- `src/HybridLauncher.Starter/` — Native launcher stub (`HybridLauncher.exe`) that starts `app\HybridLauncher.exe`.
- `src/HybridLauncher.Web/` — React + TypeScript + Vite frontend compiled into `src/HybridLauncher/wwwroot/`.
- `tests/HybridLauncher.Smoke/` — Offline and online integration smoke tests.

## Building

Requirements: Windows 10/11 (x64), .NET 10 SDK, Windows 10 SDK build tools, Node.js.

```powershell
dotnet build src\HybridLauncher\HybridLauncher.csproj -c Release -p:Platform=x64
```

## Privacy and local data

Application settings, cached assets, logs, and Windows DPAPI-encrypted store tokens are stored locally in `%LOCALAPPDATA%\HybridLauncher`. The application includes no analytics or telemetry services.

## License and disclaimer

Licensed under the [GNU General Public License v3.0](LICENSE). See [NOTICE.md](NOTICE.md) for attribution terms.

This software is provided "AS IS", without warranty of any kind.
