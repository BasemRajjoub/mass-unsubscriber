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
    if (state?.isOnManagePage) {
      statusBox.textContent = `Ready on ${state.providerName}! Open the manager panel to scan & clean up.`;
      openManagerBtn.textContent = `Open ${state.providerName} Manager`;
      openManagerBtn.classList.remove('hidden');
      openManagerBtn.addEventListener('click', async () => {
        await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_OVERLAY' });
        window.close();
      });
      return;
    }

    if (state?.supported) {
      statusBox.textContent = `You are on ${state.providerName}. Jump to its Subscriptions / Following page below.`;
    } else {
      statusBox.textContent = 'Choose a platform below to open its Subscriptions / Following page.';
    }
  } catch {
    statusBox.textContent = 'Choose a platform below to open its Subscriptions / Following page.';
  }
}

init();
