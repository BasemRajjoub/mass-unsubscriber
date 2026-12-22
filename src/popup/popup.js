const YOUTUBE_CHANNELS_URL = 'https://www.youtube.com/feed/channels';

const statusBox = document.getElementById('status-box');
const openManagerBtn = document.getElementById('open-manager-btn');
const goYoutubeBtn = document.getElementById('go-youtube-btn');

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab?.id || !tab.url) {
    statusBox.textContent = 'Open YouTube Subscriptions to start managing your channels.';
    return;
  }

  try {
    const state = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PAGE_STATE' });
    if (state?.isOnManagePage) {
      statusBox.textContent = `Ready on ${state.providerName} Subscriptions.`;
      openManagerBtn.classList.remove('hidden');
      goYoutubeBtn.classList.add('hidden');
      openManagerBtn.addEventListener('click', async () => {
        await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_OVERLAY' });
        window.close();
      });
      return;
    }

    if (state?.supported) {
      statusBox.textContent = `You are on ${state.providerName}. Open your Subscriptions list to start.`;
    } else {
      statusBox.textContent = 'Navigate to YouTube Subscriptions to scan and clean up your channels.';
    }
  } catch {
    statusBox.textContent = 'Navigate to YouTube Subscriptions to scan and clean up your channels.';
  }
}

goYoutubeBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_MANAGE_PAGE', url: YOUTUBE_CHANNELS_URL }, () => {
    window.close();
  });
});

init();
