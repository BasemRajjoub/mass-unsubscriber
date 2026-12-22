/**
 * Content-script entrypoint for Mass Unsubscriber.
 * Watches SPA navigation and dynamic DOM state (e.g. Instagram's Following dialog)
 * so the floating launcher always appears when on a supported page.
 */
(() => {
  let activeOverlay = null;
  let activeProviderId = null;
  let manuallyMountedHost = null;

  function syncOverlayForCurrentUrl() {
    const href = window.location.href;
    const provider = window.MassUnsubProviders?.getActive(href);
    let url;
    try {
      url = new URL(href);
    } catch {
      return;
    }

    // Optional provider hook for auto-routing (e.g. X / Instagram #mu-go-following -> /<user>/following)
    if (provider?.onPageTick) {
      provider.onPageTick(url);
    }

    const isManuallyKept = Boolean(manuallyMountedHost && manuallyMountedHost === url.hostname);
    const shouldMount = Boolean(provider && (provider.isOnManagePage(url) || isManuallyKept));

    if (shouldMount) {
      if (!activeOverlay || activeProviderId !== provider.id) {
        if (activeOverlay) activeOverlay.unmount();
        activeOverlay = new window.MassUnsubOverlay(provider);
        activeProviderId = provider.id;
        activeOverlay.mount();
      }
    } else if (activeOverlay && !activeOverlay.isOpen) {
      activeOverlay.unmount();
      activeOverlay = null;
      activeProviderId = null;
    }
  }

  // Handle messages from the toolbar popup
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'GET_PAGE_STATE') {
      const provider = window.MassUnsubProviders?.getActive(window.location.href);
      let url;
      try {
        url = new URL(window.location.href);
      } catch {
        sendResponse({ supported: false });
        return;
      }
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
      const provider = window.MassUnsubProviders?.getActive(window.location.href);
      if (!provider) {
        sendResponse({ ok: false });
        return;
      }
      manuallyMountedHost = window.location.hostname;

      if (!activeOverlay || activeProviderId !== provider.id) {
        if (activeOverlay) activeOverlay.unmount();
        const overlay = new window.MassUnsubOverlay(provider);
        activeOverlay = overlay;
        activeProviderId = provider.id;
        overlay
          .mount()
          .then(() => {
            overlay.open();
            sendResponse({ ok: true });
          })
          .catch((err) => {
            console.error('[Mass Unsubscriber] Failed to mount overlay:', err);
            sendResponse({ ok: false, error: String(err) });
          });
        return true;
      }

      activeOverlay.toggle();
      sendResponse({ ok: true });
    }
  });

  // Initial check + SPA navigation + periodic check for modal-based pages (like Instagram)
  syncOverlayForCurrentUrl();
  window.addEventListener('yt-navigate-finish', syncOverlayForCurrentUrl);
  window.addEventListener('popstate', syncOverlayForCurrentUrl);
  setInterval(syncOverlayForCurrentUrl, 800);
})();
