# Mass Unsubscriber

A zero-setup Manifest V3 browser extension (Chrome, Brave, Edge, Arc) for reviewing, whitelisting (**Keep**), and bulk-unsubscribing from channels and accounts across **YouTube** and **Facebook** (with a modular provider architecture for adding more platforms later).

## Supported Platforms

- **YouTube:** `https://www.youtube.com/feed/channels`
- **Facebook:**
  - Following: `https://www.facebook.com/me/following` (auto-redirects to your profile's Following list)
  - Liked Pages: `https://www.facebook.com/pages/?category=liked`

## Features

- **Zero API keys or OAuth setup** — works directly in your logged-in browser session.
- **Full count & auto-scan** — automatically scrolls through your list to discover and count all channels/accounts (never unsubscribes during scanning).
- **Inspect before deciding** — click any name to open it in a new tab.
- **Keep-list (whitelist) + Mass Unsubscribe** — mark the channels/accounts you want to **Keep** (saved per platform in extension storage), then click **Unsubscribe Non-Kept (N)** with confirmation, configurable rate-limiting (`1.0s` / `1.5s` / `2.5s`), live progress, and Pause/Resume/Stop controls.
- **1-click immediate Unsubscribe** — also available on every row.
- **Shadow-DOM isolated UI** — site styles never break the panel, and the panel never breaks the site.

## Installation (Chrome / Brave / Edge)

1. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this repository folder (`mass-unsubscriber`).
4. Click the extension icon and choose **YouTube — Subscriptions**, **Facebook — Following**, or **Facebook — Liked Pages**.
5. Click the red **Mass Unsubscriber** button in the bottom-right corner.

## Architecture (Adding More Platforms)

Each platform is a self-contained provider under `src/providers/`:

- `src/providers/base.js` — provider registry & interface (`matchesHost`, `isOnManagePage`, `readVisibleItems`, `scanAll`, `unsubscribe`).
- `src/providers/youtube.js` — YouTube implementation.
- `src/providers/facebook.js` — Facebook implementation.
- `src/content/overlay.js` + `src/content/overlay.css` — platform-agnostic Shadow DOM UI.
- `src/content/main.js` — SPA navigation watcher & popup bridge.

To add a new platform (e.g., Instagram), add its host permissions in `manifest.json`, create `src/providers/<platform>.js`, and register it with `window.MassUnsubProviders.register(...)`.
