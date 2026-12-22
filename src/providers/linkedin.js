/**
 * LinkedIn Provider for Mass Unsubscriber.
 *
 * Works on:
 *   - https://www.linkedin.com/mynetwork/network-manager/people-follow/following/
 *   - https://www.linkedin.com/mynetwork/network-manager/company/
 *   - https://www.linkedin.com/feed/following/
 *
 * Unfollowing on LinkedIn cleans up your feed without removing connections.
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const FOLLOWING_WORDS = ['following', 'folge ich', 'suivi', 'siguiendo', 'تتابع'];
  const FOLLOW_WORDS = ['follow', 'folgen', 'suivre', 'seguir', 'متابعة'];
  const UNFOLLOW_WORDS = ['unfollow', 'nicht mehr folgen', 'ne plus suivre', 'dejar de seguir', 'إلغاء المتابعة'];

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function normText(el) {
    return (el?.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function normAria(el) {
    return (el?.getAttribute?.('aria-label') || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function isFollowingBtn(btn) {
    if (!isVisible(btn)) return false;
    const txt = normText(btn);
    const aria = normAria(btn);
    if (FOLLOWING_WORDS.some((w) => txt === w || aria.startsWith('click to stop following') || aria.startsWith('unfollow '))) {
      return true;
    }
    return false;
  }

  function isFollowBtn(btn) {
    if (!isVisible(btn)) return false;
    const txt = normText(btn);
    return FOLLOW_WORDS.some((w) => txt === w || txt === `+ ${w}`);
  }

  function normalizeLinkedInId(href) {
    if (!href) return '';
    try {
      const u = new URL(href, window.location.origin);
      return u.pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
  }

  function collectCards() {
    const main = document.querySelector('main') || document.body;
    const rows = Array.from(
      main.querySelectorAll(
        'li.reusable-search__result-container, li[class*="follows"], div.entity-result, div[class*="follow-card"], li'
      )
    );

    const byId = new Map();
    for (const row of rows) {
      if (!isVisible(row)) continue;
      const rect = row.getBoundingClientRect();
      if (rect.height < 45 || rect.height > 260) continue;

      const btns = Array.from(row.querySelectorAll('button')).filter(isVisible);
      const actionBtn = btns.find((b) => isFollowingBtn(b) || isFollowBtn(b));
      if (!actionBtn) continue;

      const links = Array.from(row.querySelectorAll('a[href]')).filter((a) => {
        const href = a.getAttribute('href') || '';
        return (
          (href.includes('/in/') || href.includes('/company/') || href.includes('/school/') || href.includes('/showcase/')) &&
          normText(a).length > 0
        );
      });
      if (links.length === 0) continue;

      const primaryLink = links[0];
      const href = primaryLink.getAttribute('href') || '';
      const id = normalizeLinkedInId(href);
      if (!id || byId.has(id)) continue;

      const name = (primaryLink.textContent || '').replace(/\s+/g, ' ').trim();
      const subtitleEl = row.querySelector(
        '.entity-result__primary-subtitle, [class*="subtitle"], [class*="occupation"], p'
      );
      const subtitle = (subtitleEl?.textContent || '').replace(/\s+/g, ' ').trim();
      const img = row.querySelector('img[src]');

      byId.set(id, {
        item: {
          id,
          name,
          subtitle: subtitle !== name ? subtitle : '',
          description: '',
          url: new URL(href, window.location.origin).toString(),
          avatar: img?.src || '',
          subscribed: isFollowingBtn(actionBtn)
        },
        row,
        actionBtn
      });
    }

    return byId;
  }

  function readVisibleItems() {
    return Array.from(collectCards().values()).map((e) => e.item);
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

  function findConfirmUnfollowBtn() {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .artdeco-modal')).filter(isVisible);
    for (const dlg of dialogs) {
      const buttons = Array.from(dlg.querySelectorAll('button')).filter(isVisible);
      const match = buttons.find((b) => {
        const t = normText(b);
        return UNFOLLOW_WORDS.some((w) => t === w || t.includes(w));
      });
      if (match) return match;
    }
    return null;
  }

  async function unsubscribe(item) {
    const entry = collectCards().get(item.id);
    if (!entry) {
      return { ok: false, error: 'Account row not found on page. Try re-scanning.' };
    }
    if (!entry.item.subscribed) return { ok: true };

    entry.row.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(120);

    entry.actionBtn.click();

    const outcome = await waitForCondition(() => {
      if (!entry.row.isConnected || !isFollowingBtn(entry.actionBtn)) return { type: 'done' };
      const confirmBtn = findConfirmUnfollowBtn();
      if (confirmBtn) return { type: 'confirm', el: confirmBtn };
      return null;
    }, 2200);

    if (outcome?.type === 'confirm') {
      outcome.el.click();
    }

    const verified = await waitForCondition(
      () => !entry.row.isConnected || !isFollowingBtn(entry.actionBtn),
      3000,
      100
    );

    if (!verified) {
      return { ok: false, error: 'Unfollow did not confirm. LinkedIn may be rate-limiting.' };
    }
    return { ok: true };
  }

  async function scanAll({ onProgress, signal }) {
    let lastCount = 0;
    let stagnantRounds = 0;
    const maxStagnantRounds = 5;

    while (!signal?.aborted) {
      const items = readVisibleItems();
      onProgress?.(items, true);

      if (items.length > lastCount) {
        lastCount = items.length;
        stagnantRounds = 0;
      } else {
        stagnantRounds++;
      }

      // LinkedIn sometimes has a "Show more results" button
      const showMoreBtn = Array.from(document.querySelectorAll('button')).find((b) => {
        if (!isVisible(b)) return false;
        const t = normText(b);
        return t === 'show more results' || t === 'load more' || t === 'mehr ergebnisse anzeigen';
      });
      if (showMoreBtn) {
        showMoreBtn.click();
        stagnantRounds = 0;
        await sleep(900);
        continue;
      }

      if (stagnantRounds >= maxStagnantRounds) break;

      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(850);
    }

    const finalItems = readVisibleItems();
    window.scrollTo({ top: 0, behavior: 'instant' });
    onProgress?.(finalItems, false);
    return finalItems;
  }

  window.MassUnsubProviders.register({
    id: 'linkedin',
    name: 'LinkedIn',
    itemLabel: 'account',
    itemLabelPlural: 'accounts',
    actionLabel: 'Unfollow',
    targetUrl: 'https://www.linkedin.com/mynetwork/network-manager/people-follow/following/',
    theme: {
      accent: '#0a66c2',
      accentDark: '#004182',
      accentSoft: 'rgba(10, 102, 194, 0.2)',
      accentBorder: 'rgba(56, 152, 236, 0.45)',
      accentText: '#93c5fd'
    },
    defaultDelayMs: 1500,
    matchesHost(url) {
      return url.hostname === 'www.linkedin.com' || url.hostname === 'linkedin.com';
    },
    isOnManagePage(url) {
      const p = url.pathname.toLowerCase();
      return (
        p.includes('/network-manager/people-follow/following') ||
        p.includes('/network-manager/company') ||
        p.startsWith('/feed/following')
      );
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
