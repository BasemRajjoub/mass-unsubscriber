/**
 * X (Twitter) Provider for Mass Unsubscriber.
 *
 * Works on:
 *   - https://x.com/<username>/following
 *   - https://twitter.com/<username>/following
 *
 * Note: X virtualizes its Following list, so Scan All accumulates every unique
 * account encountered while scrolling, and unsubscribe locates each visible
 * account row cleanly.
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function extractCell(cell) {
    const links = Array.from(cell.querySelectorAll('a[href^="/"]')).filter((a) => {
      const href = a.getAttribute('href') || '';
      return /^\/[A-Za-z0-9_]{1,20}$/.test(href);
    });
    if (links.length === 0) return null;

    const handle = links[0].getAttribute('href').slice(1);
    const nameLink = links.find((a) => {
      const t = (a.textContent || '').trim();
      return t && !t.startsWith('@');
    });
    const name = (nameLink?.textContent || `@${handle}`).trim();
    const unfollowBtn = cell.querySelector('button[data-testid$="-unfollow"]');
    const followBtn = cell.querySelector('button[data-testid$="-follow"]');
    const img = cell.querySelector('img[src*="profile_images"], img[src]');

    const bioCandidates = Array.from(cell.querySelectorAll('div[dir="auto"]'))
      .map((d) => (d.textContent || '').trim())
      .filter((t) => t && t !== name && t !== `@${handle}` && t !== 'Follows you' && t !== 'Following');

    return {
      item: {
        id: handle.toLowerCase(),
        name,
        subtitle: `@${handle}`,
        description: bioCandidates[0] || '',
        url: `${window.location.origin}/${handle}`,
        avatar: img?.src || '',
        subscribed: Boolean(unfollowBtn && !followBtn)
      },
      cell,
      unfollowBtn
    };
  }

  function collectVisibleCells() {
    const cells = Array.from(document.querySelectorAll('[data-testid="UserCell"]')).filter(isVisible);
    const byId = new Map();
    for (const cell of cells) {
      const parsed = extractCell(cell);
      if (parsed && !byId.has(parsed.item.id)) {
        byId.set(parsed.item.id, parsed);
      }
    }
    return byId;
  }

  function readVisibleItems() {
    return Array.from(collectVisibleCells().values()).map((e) => e.item);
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

  async function findCellByScrolling(targetId) {
    let entry = collectVisibleCells().get(targetId);
    if (entry) return entry;

    // X virtualizes rows; scroll from top down in steps to locate the target cell
    window.scrollTo(0, 0);
    await sleep(300);
    for (let step = 0; step < 30; step++) {
      entry = collectVisibleCells().get(targetId);
      if (entry) return entry;
      const prevY = window.scrollY;
      window.scrollBy(0, Math.round(window.innerHeight * 0.75));
      await sleep(350);
      if (window.scrollY === prevY) break;
    }
    return null;
  }

  async function unsubscribe(item) {
    const entry = await findCellByScrolling(item.id);
    if (!entry) {
      return { ok: false, error: 'Account cell not currently mounted in X list.' };
    }
    if (!entry.item.subscribed) return { ok: true };
    if (!entry.unfollowBtn) return { ok: false, error: 'Following button not found.' };

    entry.cell.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(120);

    entry.unfollowBtn.click();

    const confirmBtn = await waitForCondition(
      () => document.querySelector('[data-testid="confirmationSheetConfirm"]'),
      2500
    );
    if (confirmBtn) {
      confirmBtn.click();
    }

    const verified = await waitForCondition(() => {
      const updated = collectVisibleCells().get(item.id);
      return !updated || !updated.item.subscribed;
    }, 3000, 100);

    if (!verified) {
      return { ok: false, error: 'Unfollow did not confirm (possible X rate limit).' };
    }
    return { ok: true };
  }

  async function scanAll({ onProgress, signal }) {
    const accumulated = new Map();
    let lastCount = 0;
    let stagnantRounds = 0;

    window.scrollTo(0, 0);
    await sleep(300);

    while (!signal?.aborted) {
      for (const [id, entry] of collectVisibleCells()) {
        accumulated.set(id, entry.item);
      }
      const list = Array.from(accumulated.values());
      onProgress?.(list, true);

      if (list.length > lastCount) {
        lastCount = list.length;
        stagnantRounds = 0;
      } else {
        stagnantRounds++;
      }

      if (stagnantRounds >= 5) break;

      window.scrollBy(0, Math.round(window.innerHeight * 0.85));
      await sleep(850);
    }

    const finalList = Array.from(accumulated.values());
    window.scrollTo({ top: 0, behavior: 'instant' });
    onProgress?.(finalList, false);
    return finalList;
  }

  window.MassUnsubProviders.register({
    id: 'x',
    name: 'X (Twitter)',
    itemLabel: 'account',
    itemLabelPlural: 'accounts',
    actionLabel: 'Unfollow',
    targetUrl: 'https://x.com/home#mu-go-following',
    theme: {
      accent: '#1d9bf0',
      accentDark: '#1a8cd8',
      accentSoft: 'rgba(29, 155, 240, 0.18)',
      accentBorder: 'rgba(29, 155, 240, 0.45)',
      accentText: '#7dd3fc'
    },
    defaultDelayMs: 2000,
    onPageTick(url) {
      if (url.hash === '#mu-go-following') {
        const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
        const href = profileLink?.getAttribute('href');
        if (href && /^\/[A-Za-z0-9_]+$/.test(href)) {
          window.location.href = `${window.location.origin}${href}/following`;
        }
      }
    },
    matchesHost(url) {
      return url.hostname === 'x.com' || url.hostname === 'www.x.com' || url.hostname === 'twitter.com' || url.hostname === 'www.twitter.com';
    },
    isOnManagePage(url) {
      return url.pathname.toLowerCase().endsWith('/following');
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
