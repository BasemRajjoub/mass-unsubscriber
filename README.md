# Mass Unsubscriber

A zero-setup Manifest V3 browser extension (Chrome, Brave, Edge, Arc) with one unified interface to review, whitelist (**Keep**), and bulk-unsubscribe across **7 major platforms** — each automatically tinted with its platform accent color.

## Supported Platforms

| Platform | Theme Color | Supported Pages |
| :--- | :--- | :--- |
| **YouTube** | Red (`#ef4444`) | `youtube.com/feed/channels` |
| **Facebook** | Blue (`#1877f2`) | `facebook.com/me/following`, `facebook.com/pages/?category=liked` |
| **LinkedIn** | LinkedIn Blue (`#0a66c2`) | `linkedin.com/mynetwork/network-manager/people-follow/following/` |
| **Instagram** | Magenta (`#e1306c`) | `instagram.com/<user>/following/` (Following popup) |
| **Reddit** | Orange (`#ff4500`) | `old.reddit.com/subreddits/mine/`, `reddit.com/subreddits/mine/` |
| **GitHub** | Purple (`#8957e5`) | `github.com/watching`, `github.com/<user>?tab=following` |
| **X / Twitter** | Sky Blue (`#1d9bf0`) | `x.com/<user>/following`, `twitter.com/<user>/following` |

## Features

- **Unified experience across every site:** Exact same Shadow-DOM side drawer, keyboard/scroll-safe controls, and workflow — with subtle per-platform accent theming so you always know which site you're managing.
- **Zero API keys or OAuth setup:** Works directly inside your logged-in browser session.
- **Auto-scan & exact count:** Automatically scrolls to discover every subscription/followed account without making any changes.
- **Inspect before deciding:** Click any name to open the channel/profile in a new tab.
- **Keep-list (whitelist) + Bulk Unsubscribe:** Mark the accounts you want to **Keep** (saved per platform in `chrome.storage.local`), then click **Unsubscribe Non-Kept (N)** with confirmation, configurable rate-limiting (`1.0s` – `5.0s`), live progress, and Pause/Resume/Stop controls.
- **1-click immediate Unsubscribe:** Also available on every row.

## Installation (Chrome / Brave / Edge)

1. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this repository folder (`mass-unsubscriber`).
4. Click the **Mass Unsubscriber** toolbar icon and pick any platform.
5. Click the floating **Mass Unsubscriber** button in the bottom-right corner → **Scan All**.

## Architecture

Each platform is a self-contained provider under `src/providers/`:

- `src/providers/base.js` — provider registry & interface.
- `src/providers/youtube.js`, `facebook.js`, `linkedin.js`, `instagram.js`, `reddit.js`, `github.js`, `x.js` — platform providers.
- `src/content/overlay.js` + `src/content/overlay.css` — unified, platform-themed Shadow DOM UI.
- `src/content/main.js` — SPA navigation watcher & popup bridge.
