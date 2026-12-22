/**
 * GitHub Provider for Mass Unsubscriber.
 *
 * Works cleanly on:
 *   - https://github.com/watching          (Watched repositories → Unwatch)
 *   - https://github.com/<user>?tab=following  (Followed users → Unfollow)
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isFollowingTab() {
    const u = new URL(window.location.href);
    return u.searchParams.get('tab') === 'following';
  }

  function collectFollowingUsers() {
    const rows = Array.from(document.querySelectorAll('turbo-frame .d-table, div.d-table.table-fixed'));
    const byId = new Map();

    for (const row of rows) {
      if (!isVisible(row)) continue;
      const unfollowBtn = row.querySelector('input[type="submit"][value="Unfollow"], button[aria-label^="Unfollow"]');
      const followBtn = row.querySelector('input[type="submit"][value="Follow"], button[aria-label^="Follow"]');
      const btn = unfollowBtn || followBtn;
      if (!btn) continue;

      const link = row.querySelector('a[data-hovercard-type="user"], a[href^="/"]');
      const href = link?.getAttribute('href') || '';
      const handle = href.replace(/^\/|\/$/g, '');
      if (!handle || byId.has(handle)) continue;

      const nameEl = row.querySelector('.f4.Link--primary, span.f4');
      const name = (nameEl?.textContent || handle).trim();
      const bioEl = row.querySelector('p.color-fg-muted, div.color-fg-muted');
      const img = row.querySelector('img.avatar, img[src]');

      byId.set(handle, {
        item: {
          id: handle,
          name,
          subtitle: `@${handle}`,
          description: (bioEl?.textContent || '').replace(/\s+/g, ' ').trim(),
          url: `https://github.com/${handle}`,
          avatar: img?.src || '',
          subscribed: Boolean(unfollowBtn && isVisible(unfollowBtn))
        },
        row,
        btn: unfollowBtn
      });
    }
    return byId;
  }

  function collectWatchedRepos() {
    const rows = Array.from(document.querySelectorAll('li.Box-row, div.Box-row'));
    const byId = new Map();

    for (const row of rows) {
      if (!isVisible(row)) continue;
      const link = row.querySelector('a[href*="/"]');
      const href = link?.getAttribute('href') || '';
      const clean = href.replace(/^\/|\/$/g, '');
      if (!clean || !clean.includes('/') || byId.has(clean)) continue;

      const unwatchBtn = row.querySelector(
        'button[data-target*="unwatch" i], button[aria-label*="Unwatch" i], summary[aria-label*="Unwatch" i], input[value="Unwatch"], notifications-list-subscription-form button, button'
      );
      const isWatching = Boolean(
        unwatchBtn &&
          /unwatch|watching|stop ignoring|all activity/i.test(
            (unwatchBtn.getAttribute('aria-label') || unwatchBtn.textContent || '')
          )
      );

      const descEl = row.querySelector('p');
      byId.set(clean, {
        item: {
          id: clean,
          name: clean,
          subtitle: 'Watched repository',
          description: (descEl?.textContent || '').replace(/\s+/g, ' ').trim(),
          url: `https://github.com/${clean}`,
          avatar: '',
          subscribed: isWatching
        },
        row,
        btn: unwatchBtn
      });
    }
    return byId;
  }

  function collectRows() {
    return isFollowingTab() ? collectFollowingUsers() : collectWatchedRepos();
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
      return { ok: false, error: 'Item not found on page.' };
    }
    if (!entry.item.subscribed) return { ok: true };
    if (!entry.btn) return { ok: false, error: 'Unfollow/Unwatch button not found.' };

    entry.row.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(100);
    entry.btn.click();

    // If watching dropdown opened, click "Participating and @mentions" or "Ignore"
    await sleep(250);
    const menuItem = Array.from(entry.row.querySelectorAll('button[role="menuitemradio"], button[value="subscribed"]')).find(
      (b) => isVisible(b) && /participating|ignore/i.test(b.textContent || '')
    );
    if (menuItem) {
      menuItem.click();
    }

    const verified = await waitForCondition(() => {
      const updated = collectRows().get(item.id);
      return !updated || !updated.item.subscribed;
    }, 3000, 100);

    if (!verified) {
      return { ok: false, error: 'Action did not confirm on GitHub.' };
    }
    return { ok: true };
  }

  async function scanAll({ onProgress }) {
    const items = readVisibleItems();
    onProgress?.(items, false);
    return items;
  }

  window.MassUnsubProviders.register({
    id: 'github',
    name: 'GitHub',
    itemLabel: 'item',
    itemLabelPlural: 'items',
    actionLabel: 'Unfollow',
    targetUrl: 'https://github.com/watching',
    theme: {
      accent: '#8957e5',
      accentDark: '#6e40c9',
      accentSoft: 'rgba(137, 87, 229, 0.2)',
      accentBorder: 'rgba(163, 113, 247, 0.45)',
      accentText: '#d2a8ff'
    },
    defaultDelayMs: 1000,
    matchesHost(url) {
      return url.hostname === 'github.com';
    },
    isOnManagePage(url) {
      return url.pathname.startsWith('/watching') || url.searchParams.get('tab') === 'following';
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
