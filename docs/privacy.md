# Privacy and data

## Where data is stored

Everything the app writes outside the game folders you change lives in `%LOCALAPPDATA%\HybridLauncher`:

| Path | What |
|---|---|
| `settings.json` | Your settings, per-game choices, custom artwork picks, and play time |
| `accounts\` | Sign-in tokens for Steam, Epic, GOG, GitHub, and MEGA, encrypted with Windows DPAPI for your Windows user only. Passwords are never stored. |
| `backups\` | Files replaced by mods, and zips of your saves before cloud sync replaced them |
| `cache\` | Resized artwork, store and wiki metadata, downloads in progress, updates |
| `covers\` | Local and custom covers, banners, logos, and transcoded animated WebM artwork |
| `profiles\` | Saved OptiScaler.ini profiles and custom builds |
| `sounds\` | Optional user-supplied achievement and Big Picture sound files |
| `WebView2\` | Embedded WebView2 browser profile and local cache |
| `logs\` | One log per session of the app (the newest 20, none older than 30 days), for bug reports |

Deleting the folder resets the app. Sign out first if you want the stores to forget the session too.

## Local OS data read (read-only)

- **Windows notifications (optional):** When Big Picture Hub Alerts is switched to *All notifications*, Hybrid Launcher reads Windows' local notification database (`wpndatabase.db`) read-only to list recent system notifications. Nothing is modified or sent off your PC.

## What is sent where

- **Stores** (Steam, Epic, GOG): only when you sign in, to list, download, and update your games.
- **Public game information**: Steam store pages, Steam Deck compatibility reports, SteamGridDB (when picking or fetching artwork), PCGamingWiki, HowLongToBeat, Metacritic, and the OptiScaler wiki, to fill the game pages. These requests carry the game's name or store id, nothing about you.
- **GitHub**: OptiScaler and mod releases, the app's own update check, and once a day the AMD, Intel, and NVIDIA SDK release lists that keep My PC's technology versions current.
- **Cloud saves**: only to the place you chose (your OneDrive folder, your MEGA account, or your custom folder).

There is no analytics, telemetry, or account of the app's own.
