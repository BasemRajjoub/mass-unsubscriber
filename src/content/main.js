/**
 * Content-script entrypoint for Mass Unsubscriber.
 * Watches SPA navigation (e.g. YouTube's client-side routing) and mounts the
 * overlay whenever the user is on a supported subscriptions management page.
 */
(() => {
  let activeOverlay = null;
  let lastHref = '';

  function syncOverlayForCurrentUrl() {
    const href = window.location.href;
    if (href === lastHref) return;
    lastHref = href;

    const provider = window.MassUnsubProviders?.getActive(href);
    let url;
    try {
      url = new URL(href);
    } catch {
      return;
    }

    if (provider && provider.isOnManagePage(url)) {
      if (!activeOverlay) {
        activeOverlay = new window.MassUnsubOverlay(provider);
        activeOverlay.mount();
      }
    } else if (activeOverlay) {
      activeOverlay.unmount();
      activeOverlay = null;
    }
  }

  // Handle messages from the toolbar popup
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'GET_PAGE_STATE') {
      const provider = window.MassUnsubProviders?.getActive(window.location.href);
      const url = new URL(window.location.href);
      sendResponse({
        supported: Boolean(provider),
        providerId: provider?.id || null,
        providerName: provider?.name || null,
        isOnManagePage: Boolean(provider?.isOnManagePage(url)),
        targetUrl: provider?.targetUrl || null
      });
      return;
    }

    if (message?.type === 'TOGGLE_OVERLAY') {
      syncOverlayForCurrentUrl();
      if (activeOverlay) {
        activeOverlay.toggle();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
    }
  });

  // Initial mount check
  syncOverlayForCurrentUrl();

  // YouTube fires yt-navigate-finish on SPA route transitions; also watch URL changes cleanly
  window.addEventListener('yt-navigate-finish', syncOverlayForCurrentUrl);
  window.addEventListener('popstate', syncOverlayForCurrentUrl);
  setInterval(syncOverlayForCurrentUrl, 1000);
})();
