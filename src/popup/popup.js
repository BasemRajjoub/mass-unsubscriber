const URLS = {
  youtube: 'https://www.youtube.com/feed/channels',
  fbFollowing: 'https://www.facebook.com/me/following',
  fbLikedPages: 'https://www.facebook.com/pages/?category=liked'
};

const statusBox = document.getElementById('status-box');
const openManagerBtn = document.getElementById('open-manager-btn');
const goYoutubeBtn = document.getElementById('go-youtube-btn');
const goFbFollowingBtn = document.getElementById('go-fb-following-btn');
const goFbPagesBtn = document.getElementById('go-fb-pages-btn');

function openManageUrl(url) {
  chrome.runtime.sendMessage({ type: 'OPEN_MANAGE_PAGE', url }, () => {
    window.close();
  });
}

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
      openManagerBtn.classList.remove('hidden');
      openManagerBtn.addEventListener('click', async () => {
        await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_OVERLAY' });
        window.close();
      });
      return;
    }

    if (state?.supported) {
      statusBox.textContent = `You are on ${state.providerName}. Open your Following / Subscriptions page below.`;
    } else {
      statusBox.textContent = 'Choose a platform below to open its Subscriptions / Following page.';
    }
  } catch {
    statusBox.textContent = 'Choose a platform below to open its Subscriptions / Following page.';
  }
}

goYoutubeBtn.addEventListener('click', () => openManageUrl(URLS.youtube));
goFbFollowingBtn.addEventListener('click', () => openManageUrl(URLS.fbFollowing));
goFbPagesBtn.addEventListener('click', () => openManageUrl(URLS.fbLikedPages));

init();
