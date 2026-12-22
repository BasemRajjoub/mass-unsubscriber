/**
 * Instagram Provider for Mass Unsubscriber.
 *
 * Works when the user opens their profile or "Following" popup on Instagram
 * (e.g. https://www.instagram.com/<username>/ and clicking "following").
 *
 * Instagram enforces strict unfollow rate limits, so the default delay is 3.5s.
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const FOLLOWING_WORDS = ['following', 'abonniert', 'suivi(e)', 'suivi', 'siguiendo', 'أتابع'];
  const FOLLOW_WORDS = ['follow', 'folgen', 'suivre', 'seguir', 'متابعة'];
  const UNFOLLOW_WORDS = ['unfollow', 'nicht mehr folgen', 'ne plus suivre', 'dejar de seguir', 'إلغاء المتابعة'];

  const NON_PROFILE_PATHS = new Set([
    '',
    'explore',
    'reels',
    'direct',
    'accounts',
    'stories',
    'p',
    'reel',
    'tv',
    'legal',
    'about',
    'developer',
    'privacy'
  ]);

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

  function findFollowingDialog() {
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(isVisible);
    return (
      dialogs.find((d) => {
        const btns = Array.from(d.querySelectorAll('button, div[role="button"]')).filter(isVisible);
        return btns.some((b) => FOLLOWING_WORDS.includes(normText(b)));
      }) ||
      dialogs.find((d) => {
        const heading = (d.querySelector('h1, h2, [role="heading"]')?.textContent || '').toLowerCase();
        return heading.includes('following') || heading.includes('abonniert') || heading.includes('أتابع');
      }) ||
      null
    );
  }

  function findScrollContainer(dialog) {
    if (!dialog) return null;
    const candidates = Array.from(dialog.querySelectorAll('div')).filter((div) => {
      const style = window.getComputedStyle(div);
      return (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        div.scrollHeight > div.clientHeight + 10
      );
    });
    candidates.sort((a, b) => b.scrollHeight - a.scrollHeight);
    return candidates[0] || null;
  }

  function collectRows() {
    const dialog = findFollowingDialog();
    const root = dialog || (window.location.pathname.includes('/following') ? document.querySelector('main') : null);
    if (!root) return new Map();

    const buttons = Array.from(root.querySelectorAll('button, div[role="button"]')).filter(isVisible);

    const byId = new Map();
    for (const btn of buttons) {
      const txt = normText(btn);
      const isSub = FOLLOWING_WORDS.includes(txt);
      const isFollow = FOLLOW_WORDS.includes(txt);
      if (!isSub && !isFollow) continue;

      // Walk up to find the account row container
      let row = btn.parentElement;
      let link = null;
      for (let d = 0; d < 7 && row && row !== root; d++) {
        const anchors = Array.from(row.querySelectorAll('a[href^="/"]')).filter((a) => {
          const href = a.getAttribute('href') || '';
          const seg = href.replace(/^\/|\/$/g, '');
          return (
            /^[A-Za-z0-9._]+$/.test(seg) &&
            !NON_PROFILE_PATHS.has(seg.toLowerCase()) &&
            (a.textContent || '').trim().length > 0
          );
        });
        if (anchors.length > 0) {
          link = anchors[0];
          break;
        }
        row = row.parentElement;
      }

      if (!row || !link) continue;
      const href = link.getAttribute('href') || '';
      const handle = href.replace(/^\/|\/$/g, '');
      if (!handle || byId.has(handle)) continue;

      const spans = Array.from(row.querySelectorAll('span'))
        .map((s) => (s.textContent || '').trim())
        .filter(
          (t) =>
            t &&
            t !== handle &&
            !FOLLOWING_WORDS.includes(t.toLowerCase()) &&
            !FOLLOW_WORDS.includes(t.toLowerCase()) &&
            t !== '·'
        );
      const fullName = spans[0] || '';
      const img = row.querySelector('img[src]');

      byId.set(handle, {
        item: {
          id: handle,
          name: fullName || `@${handle}`,
          subtitle: `@${handle}`,
          description: '',
          url: `https://www.instagram.com/${handle}/`,
          avatar: img?.src || '',
          subscribed: isSub
        },
        row,
        btn
      });
    }

    return byId;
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

  function findConfirmUnfollowBtn() {
    const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]')).filter(isVisible);
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const buttons = Array.from(dialogs[i].querySelectorAll('button, div[role="button"]')).filter(isVisible);
      const match = buttons.find((b) => UNFOLLOW_WORDS.includes(normText(b)));
      if (match) return match;
    }
    return null;
  }

  async function unsubscribe(item) {
    const entry = collectRows().get(item.id);
    if (!entry) {
      return { ok: false, error: 'Account not visible in Following dialog. Keep the Following popup open and re-scan.' };
    }
    if (!entry.item.subscribed) return { ok: true };

    entry.row.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(150);

    entry.btn.click();

    const confirmBtn = await waitForCondition(() => findConfirmUnfollowBtn(), 2500);
    if (confirmBtn) {
      confirmBtn.click();
    }

    const verified = await waitForCondition(
      () => !entry.btn.isConnected || !FOLLOWING_WORDS.includes(normText(entry.btn)),
      3500,
      120
    );

    if (!verified) {
      return { ok: false, error: 'Unfollow did not confirm (Instagram may have rate-limited you — try a slower delay).' };
    }
    return { ok: true };
  }

  async function scanAll({ onProgress, signal }) {
    let lastCount = 0;
    let stagnantRounds = 0;
    const maxStagnantRounds = 6;

    while (!signal?.aborted) {
      const items = readVisibleItems();
      onProgress?.(items, true);

      if (items.length > lastCount) {
        lastCount = items.length;
        stagnantRounds = 0;
      } else {
        stagnantRounds++;
      }

      if (stagnantRounds >= maxStagnantRounds) break;

      const dialog = findFollowingDialog();
      const scroller = findScrollContainer(dialog);
      if (scroller) {
        scroller.scrollTop = scroller.scrollHeight;
      } else {
        window.scrollTo(0, document.documentElement.scrollHeight);
      }
      await sleep(1000);
    }

    const finalItems = readVisibleItems();
    onProgress?.(finalItems, false);
    return finalItems;
  }

  function isProfileUrl(url) {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return false;
    if (NON_PROFILE_PATHS.has(parts[0].toLowerCase())) return false;
    return parts.length === 1 || parts[1].toLowerCase() === 'following';
  }

  function findOwnProfileHref() {
    const links = Array.from(document.querySelectorAll('a[href^="/"]'));
    for (const a of links) {
      const href = a.getAttribute('href') || '';
      const seg = href.replace(/^\/|\/$/g, '');
      if (!seg || seg.includes('/') || NON_PROFILE_PATHS.has(seg.toLowerCase())) continue;

      const txt = normText(a);
      if (txt === 'profile' || txt === 'profil' || txt === 'perfil' || txt === 'الملف الشخصي') {
        return `/${seg}`;
      }
      const img = a.querySelector('img[alt*="profile picture" i], img[alt*="Profilbild" i]');
      if (img && a.closest('nav, [role="navigation"], div[style*="height"]')) {
        return `/${seg}`;
      }
    }
    return '';
  }

  window.MassUnsubProviders.register({
    id: 'instagram',
    name: 'Instagram',
    itemLabel: 'account',
    itemLabelPlural: 'accounts',
    actionLabel: 'Unfollow',
    targetUrl: 'https://www.instagram.com/#mu-go-following',
    theme: {
      accent: '#e1306c',
      accentDark: '#c13584',
      accentSoft: 'rgba(225, 48, 108, 0.18)',
      accentBorder: 'rgba(225, 48, 108, 0.45)',
      accentText: '#f9a8d4'
    },
    defaultDelayMs: 3500,
    warningNote: 'Go to your Profile → click "following" to open the list, then click Scan All. Keep delay at 3.5s–5.0s.',
    onPageTick(url) {
      if (url.hash === '#mu-go-following') {
        const profileHref = findOwnProfileHref();
        if (profileHref) {
          window.location.href = `${window.location.origin}${profileHref}/following/`;
        }
      }
    },
    matchesHost(url) {
      return url.hostname === 'www.instagram.com' || url.hostname === 'instagram.com';
    },
    isOnManagePage(url) {
      return isProfileUrl(url) || Boolean(findFollowingDialog());
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
