/**
 * Content-script entrypoint for Mass Unsubscriber.
 * Watches SPA navigation and dynamic DOM state (e.g. Instagram's Following dialog)
 * so the floating launcher always appears when on a supported page.
 */
(() => {
  let activeOverlay = null;
  let activeProviderId = null;

  function syncOverlayForCurrentUrl() {
    const href = window.location.href;
    const provider = window.MassUnsubProviders?.getActive(href);
    let url;
    try {
      url = new URL(href);
    } catch {
      return;
    }

    // Optional provider hook for auto-routing (e.g. X /home#mu-go-following -> /<user>/following)
    if (provider?.onPageTick) {
      provider.onPageTick(url);
    }

    const shouldMount = Boolean(provider && provider.isOnManagePage(url));

    if (shouldMount) {
      if (!activeOverlay || activeProviderId !== provider.id) {
        if (activeOverlay) activeOverlay.unmount();
        activeOverlay = new window.MassUnsubOverlay(provider);
        activeProviderId = provider.id;
        activeOverlay.mount();
      }
    } else if (activeOverlay && !activeOverlay.isOpen) {
      // Only auto-unmount when the user isn't actively using the open drawer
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
      if (!activeOverlay || activeProviderId !== provider.id) {
        if (activeOverlay) activeOverlay.unmount();
        activeOverlay = new window.MassUnsubOverlay(provider);
        activeProviderId = provider.id;
        activeOverlay.mount().then(() => {
          activeOverlay.open();
          sendResponse({ ok: true });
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
