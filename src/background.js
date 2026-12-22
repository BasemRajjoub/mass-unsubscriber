/**
 * Background service worker for Mass Unsubscriber.
 * Handles opening a platform's subscriptions/following page cleanly.
 */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'OPEN_MANAGE_PAGE' && message.url) {
    let targetOrigin = '';
    try {
      targetOrigin = new URL(message.url).origin;
    } catch {
      sendResponse({ ok: false });
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (activeTab?.id && activeTab.url?.startsWith(targetOrigin)) {
        chrome.tabs.update(activeTab.id, { url: message.url }, () => sendResponse({ ok: true }));
      } else {
        chrome.tabs.create({ url: message.url }, () => sendResponse({ ok: true }));
      }
    });
    return true;
  }
});
