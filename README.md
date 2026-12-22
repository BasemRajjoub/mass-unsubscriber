# Mass Unsubscriber

A zero-setup Manifest V3 browser extension (Chrome, Brave, Edge, Arc) for reviewing, whitelisting, and bulk-unsubscribing from channels and accounts — starting with **YouTube**, and structured with a modular provider architecture to support additional platforms later (Instagram, Facebook, etc.).

## Features

- **Zero API keys or OAuth setup** — works directly in your logged-in browser session on `youtube.com/feed/channels`.
- **Full channel count & auto-scan** — automatically scrolls through your subscriptions page so you can see exactly how many channels you are subscribed to.
- **Inspect before deciding** — click any channel name to open it in a new tab.
- **Two workflows in one (nothing unsubscribes automatically):**
  - **Select to Unsubscribe:** Check the specific channels you want to remove (or filter + **Select Filtered**), review them under the `Selected` tab, and click **Unsubscribe Selected (N)**.
  - **Keep-list (whitelist) + Bulk Select:** Mark the channels you want to **Keep** (saved automatically in extension storage), click **Select Non-Kept** to stage all remaining channels for review, and then click **Unsubscribe Selected (N)** with safe rate-limiting (`1.0s` / `1.5s` / `2.5s`), live progress, and Pause/Resume/Stop controls.
  - **1-click immediate Unsubscribe** is also available on each row if you want to drop a channel right after inspecting it.
- **Shadow-DOM isolated UI** — YouTube's styles never break the panel, and the panel never breaks YouTube.

## Installation (Chrome / Brave / Edge)

1. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this repository folder (`mass-unsubscriber`).
4. Navigate to [youtube.com/feed/channels](https://www.youtube.com/feed/channels) (or click the extension icon → **Go to YouTube Subscriptions**).
5. Click the red **Mass Unsubscriber** button in the bottom-right corner.

## Architecture (Adding More Platforms)

Each platform is a self-contained provider under `src/providers/`:

- `src/providers/base.js` — provider registry & interface (`matchesHost`, `isOnManagePage`, `readVisibleItems`, `scanAll`, `unsubscribe`).
- `src/providers/youtube.js` — YouTube implementation.
- `src/content/overlay.js` + `src/content/overlay.css` — platform-agnostic Shadow DOM UI.
- `src/content/main.js` — SPA navigation watcher & popup bridge.

To add a new platform (e.g., Instagram or Facebook), add its host permissions in `manifest.json`, create `src/providers/<platform>.js`, and register it with `window.MassUnsubProviders.register(...)`.
