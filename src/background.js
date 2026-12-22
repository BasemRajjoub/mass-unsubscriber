/**
 * Background service worker for Mass Unsubscriber.
 * Handles opening the platform's subscriptions page and messaging the active tab.
 */
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'OPEN_MANAGE_PAGE' && message.url) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (activeTab?.id && activeTab.url?.startsWith('https://www.youtube.com')) {
        chrome.tabs.update(activeTab.id, { url: message.url }, () => sendResponse({ ok: true }));
      } else {
        chrome.tabs.create({ url: message.url }, () => sendResponse({ ok: true }));
      }
    });
    return true;
  }
});
