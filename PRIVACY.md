# Privacy Policy — Mass Unsubscriber

**Last updated:** December 22, 2026

**Mass Unsubscriber** is designed with privacy as a core principle.

## Data Collection

**Mass Unsubscriber does not collect, transmit, sell, or share any personal or user data.**

- No analytics or telemetry
- No external servers or third-party APIs
- No account credentials, cookies, or browsing history ever leave your browser

## Local Storage

The extension uses `chrome.storage.local` solely to store your personal **"Keep" whitelist** (channel/account identifiers you choose to protect from unsubscribing) locally on your device. This data never leaves your browser and is removed if you clear extension storage or uninstall the extension.

## Permissions Used

- **`storage`**: Saves your local "Keep" whitelist across sessions.
- **`tabs`**: Detects whether the active tab is a supported platform so the toolbar popup can open the manager overlay or navigate to a platform's subscriptions/following page.
- **Host permissions (`youtube.com`, `facebook.com`, `linkedin.com`, `instagram.com`, `reddit.com`, `github.com`, `x.com`, `twitter.com`)**: Injects the local Shadow-DOM subscription manager UI onto supported pages so you can scan your visible subscriptions and trigger unsubscribe/unfollow actions inside your own active browser session.

## Open Source

The complete source code is publicly available for inspection at:
https://github.com/BasemRajjoub/mass-unsubscriber

## Contact

If you have any questions or privacy concerns, please open an issue at:
https://github.com/BasemRajjoub/mass-unsubscriber/issues
