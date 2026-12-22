/**
 * Reddit Provider for Mass Unsubscriber.
 *
 * Works cleanly on:
 *   - https://old.reddit.com/subreddits/mine/  (most reliable — lists all communities)
 *   - https://www.reddit.com/subreddits/mine/
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function collectOldRedditRows() {
    const things = Array.from(document.querySelectorAll('.thing.subreddit, div.thing[data-subreddit]'));
    const byId = new Map();

    for (const row of things) {
      const link = row.querySelector('a.title, a[href*="/r/"]');
      const href = link?.getAttribute('href') || '';
      const match = href.match(/\/r\/([^/?#]+)/i);
      const subName = match ? match[1] : row.getAttribute('data-subreddit');
      if (!subName) continue;
      const id = `r/${subName.toLowerCase()}`;
      if (byId.has(id)) continue;

      const toggleBtn = row.querySelector('.subscribe-button a.option.active, a.option.remove.active, a.option.add.active');
      const isSub = Boolean(row.querySelector('.subscribe-button a.option.remove.active'));
      const desc = (row.querySelector('.md, .description')?.textContent || '').trim();
      const subs = (row.querySelector('.score.subscribers, .subscribers')?.textContent || '').trim();

      byId.set(id, {
        item: {
          id,
          name: `r/${subName}`,
          subtitle: subs,
          description: desc.slice(0, 140),
          url: `https://www.reddit.com/r/${subName}/`,
          avatar: '',
          subscribed: isSub
        },
        row,
        btn: toggleBtn
      });
    }
    return byId;
  }

  function collectNewRedditRows() {
    const byId = new Map();
    const links = Array.from(document.querySelectorAll('a[href*="/r/"]')).filter(isVisible);

    for (const link of links) {
      const href = link.getAttribute('href') || '';
      const match = href.match(/^\/r\/([^/?#]+)\/?$/i) || href.match(/reddit\.com\/r\/([^/?#]+)\/?$/i);
      if (!match) continue;
      const subName = match[1];
      const id = `r/${subName.toLowerCase()}`;
      if (byId.has(id)) continue;

      let container = link.parentElement;
      let actionBtn = null;
      for (let d = 0; d < 6 && container && container !== document.body; d++) {
        const btns = Array.from(container.querySelectorAll('button')).filter(isVisible);
        const found = btns.find((b) => {
          const t = (b.textContent || '').trim().toLowerCase();
          return t === 'joined' || t === 'join' || t === 'leave';
        });
        if (found) {
          actionBtn = found;
          break;
        }
        container = container.parentElement;
      }

      if (!actionBtn) continue;
      const txt = (actionBtn.textContent || '').trim().toLowerCase();
      const isSub = txt === 'joined' || txt === 'leave';
      const img = container.querySelector('img[src]');

      byId.set(id, {
        item: {
          id,
          name: `r/${subName}`,
          subtitle: '',
          description: '',
          url: `https://www.reddit.com/r/${subName}/`,
          avatar: img?.src || '',
          subscribed: isSub
        },
        row: container,
        btn: actionBtn
      });
    }

    return byId;
  }

  function collectRows() {
    if (window.location.hostname === 'old.reddit.com') {
      return collectOldRedditRows();
    }
    const modern = collectNewRedditRows();
    return modern.size > 0 ? modern : collectOldRedditRows();
  }

  function readVisibleItems() {
    return Array.from(collectRows().values()).map((e) => e.item);
  }

  async function waitForCondition(fn, timeoutMs = 2500, intervalMs = 80) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const res = fn();
      if (res) return res;
      await sleep(intervalMs);
    }
    return null;
  }

  async function unsubscribe(item) {
    const entry = collectRows().get(item.id);
    if (!entry) {
      return { ok: false, error: 'Subreddit row not found on page.' };
    }
    if (!entry.item.subscribed) return { ok: true };

    entry.row.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(100);

    if (!entry.btn) {
      return { ok: false, error: 'Leave button not found.' };
    }
    entry.btn.click();

    const verified = await waitForCondition(() => {
      const updated = collectRows().get(item.id);
      return !updated || !updated.item.subscribed;
    }, 3000, 100);

    if (!verified) {
      return { ok: false, error: 'Could not confirm leaving subreddit.' };
    }
    return { ok: true };
  }

  async function scanAll({ onProgress, signal }) {
    let lastCount = 0;
    let stagnantRounds = 0;

    while (!signal?.aborted) {
      const items = readVisibleItems();
      onProgress?.(items, true);

      if (items.length > lastCount) {
        lastCount = items.length;
        stagnantRounds = 0;
      } else {
        stagnantRounds++;
      }

      // Old Reddit uses pagination (no infinite scroll); stop quickly if no new rows appear
      if (stagnantRounds >= 3) break;

      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(750);
    }

    const finalItems = readVisibleItems();
    window.scrollTo({ top: 0, behavior: 'instant' });
    onProgress?.(finalItems, false);
    return finalItems;
  }

  window.MassUnsubProviders.register({
    id: 'reddit',
    name: 'Reddit',
    itemLabel: 'community',
    itemLabelPlural: 'communities',
    actionLabel: 'Leave',
    targetUrl: 'https://old.reddit.com/subreddits/mine/',
    theme: {
      accent: '#ff4500',
      accentDark: '#d93a00',
      accentSoft: 'rgba(255, 69, 0, 0.18)',
      accentBorder: 'rgba(255, 69, 0, 0.45)',
      accentText: '#fdba74'
    },
    defaultDelayMs: 1000,
    matchesHost(url) {
      return url.hostname === 'www.reddit.com' || url.hostname === 'old.reddit.com' || url.hostname === 'reddit.com';
    },
    isOnManagePage(url) {
      return url.pathname.toLowerCase().startsWith('/subreddits/mine');
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
