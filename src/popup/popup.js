const statusBox = document.getElementById('status-box');
const openManagerBtn = document.getElementById('open-manager-btn');

document.querySelectorAll('.plat-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const url = btn.dataset.url;
    if (!url) return;
    chrome.runtime.sendMessage({ type: 'OPEN_MANAGE_PAGE', url }, () => {
      window.close();
    });
  });
});

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab?.id || !tab.url) {
    statusBox.textContent = 'Pick a platform below to start managing your subscriptions.';
    return;
  }

  try {
    const state = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_STATE' });
    if (state?.supported) {
      statusBox.textContent = state.isOnManagePage
        ? `Ready on ${state.providerName}! Open the manager panel to scan & clean up.`
        : `You are on ${state.providerName}. Open your Following / Subscriptions page (or open the manager now).`;
      openManagerBtn.textContent = `Open ${state.providerName} Manager`;
      openManagerBtn.classList.remove('hidden');
      openManagerBtn.addEventListener('click', async () => {
        try {
          await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_OVERLAY' });
          window.close();
        } catch {
          statusBox.textContent = 'Please refresh this tab once (F5) after reloading the extension, then try again.';
        }
      });
      return;
    }

    statusBox.textContent = 'Choose a platform below to open its Subscriptions / Following page.';
  } catch {
    statusBox.textContent = 'Choose a platform below to open its Subscriptions / Following page.';
  }
}

init();
