/**
 * Facebook Provider for Mass Unsubscriber.
 *
 * Works directly on:
 *   - https://www.facebook.com/me/following  (redirects to /<user>/following)
 *   - https://www.facebook.com/<user>/following
 *   - https://www.facebook.com/<user>/friends_following
 *   - https://www.facebook.com/profile.php?...&sk=following
 *   - https://www.facebook.com/pages/?category=liked
 *
 * Uses semantic ARIA roles, card geometry, and link structure rather than
 * Facebook's obfuscated CSS class names.
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const FOLLOWING_WORDS = [
    'following',
    'liked',
    'folge ich',
    'abonniert',
    'gefällt mir',
    'abonné',
    'suivi',
    'siguiendo',
    'تتابع'
  ];

  const UNFOLLOW_WORDS = [
    'unfollow',
    'unlike',
    'nicht mehr folgen',
    'entfolgen',
    'gefällt mir nicht mehr',
    'ne plus suivre',
    'dejar de seguir',
    'إلغاء المتابعة',
    'إلغاء الإعجاب'
  ];

  const FOLLOW_WORDS = [
    'follow',
    'like',
    'folgen',
    'suivre',
    'seguir',
    'متابعة'
  ];

  const CONFIRM_WORDS = [
    'unfollow',
    'unlike',
    'confirm',
    'remove',
    'bestätigen',
    'confirmer',
    'confirmar',
    'تأكيد'
  ];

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
    return ((el?.getAttribute?.('aria-label') || '') + ' ' + (el?.textContent || ''))
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function matchesAnyWord(text, words) {
    return words.some((w) => text.includes(w));
  }

  function isExactOrStartsWord(text, words) {
    const clean = text.trim().toLowerCase();
    return words.some((w) => clean === w || clean.startsWith(w + ' '));
  }

  function normalizeProfileId(href) {
    if (!href) return '';
    try {
      const u = new URL(href, window.location.origin);
      if (u.pathname === '/profile.php' && u.searchParams.get('id')) {
        return `/profile.php?id=${u.searchParams.get('id')}`;
      }
      return u.pathname.replace(/\/+$/, '');
    } catch {
      return '';
    }
  }

  function getOwnProfileBaseId() {
    try {
      const u = new URL(window.location.href);
      if (u.pathname === '/profile.php' && u.searchParams.get('id')) {
        return `/profile.php?id=${u.searchParams.get('id')}`;
      }
      const m = u.pathname.match(/^\/([^/]+)\/(following|friends_following)/i);
      if (m) return `/${m[1]}`;
    } catch {
      // ignore
    }
    return '';
  }

  function isValidProfileLink(a, ownBaseId) {
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return false;
    let u;
    try {
      u = new URL(href, window.location.origin);
    } catch {
      return false;
    }
    if (!u.hostname.endsWith('facebook.com')) return false;

    const id = normalizeProfileId(href);
    if (!id || id === '/' || (ownBaseId && id.toLowerCase() === ownBaseId.toLowerCase())) {
      return false;
    }

    const p = u.pathname.toLowerCase();
    const ignoredExact = [
      '/following',
      '/followers',
      '/friends',
      '/settings',
      '/help',
      '/notifications',
      '/messages',
      '/watch',
      '/marketplace',
      '/groups/feed',
      '/gaming',
      '/bookmarks',
      '/photo',
      '/reel',
      '/stories',
      '/hashtag',
      '/pages'
    ];
    if (
      ignoredExact.some(
        (seg) =>
          p === seg ||
          p.endsWith('/following') ||
          p.endsWith('/followers') ||
          p.endsWith('/friends') ||
          p.endsWith('/about') ||
          p.endsWith('/photos') ||
          p.endsWith('/videos')
      )
    ) {
      return false;
    }

    // Reject follower-count links like "1K followers"
    const txt = (a.textContent || '').trim().toLowerCase();
    if (/^\d[\d.,kmb\s]*followers?$/.test(txt) || /^\d[\d.,kmb\s]*friends?$/.test(txt)) {
      return false;
    }

    return true;
  }

  function isActionTriggerButton(btn) {
    if (!isVisible(btn)) return false;
    const label = (btn.getAttribute('aria-label') || '').trim().toLowerCase();
    const text = (btn.textContent || '').trim().toLowerCase();

    // 1) Direct "Following" / "Liked" button (e.g. Liked Pages)
    if (isExactOrStartsWord(text, FOLLOWING_WORDS) || isExactOrStartsWord(label, FOLLOWING_WORDS)) {
      return true;
    }

    // 2) Compact 3-dot / "More" icon button on each Following card
    const rect = btn.getBoundingClientRect();
    const isCompactIconBtn = rect.width >= 18 && rect.width <= 60 && rect.height >= 18 && rect.height <= 60;
    if (!isCompactIconBtn) return false;

    if (
      label.includes('more') ||
      label.includes('option') ||
      label.includes('action') ||
      label.includes('menu') ||
      label.includes('mehr') ||
      label.includes('plus') ||
      label.includes('más') ||
      label.includes('خيارات') ||
      btn.getAttribute('aria-haspopup') === 'menu'
    ) {
      return true;
    }

    // Icon-only compact button (SVG or <i> icon, empty text)
    if (text === '' && btn.querySelector('svg, i')) {
      return true;
    }

    return false;
  }

  function getCardAvatarElements(container) {
    const imgs = Array.from(container.querySelectorAll('img')).filter((img) => {
      if (!isVisible(img)) return false;
      const r = img.getBoundingClientRect();
      return r.width >= 36 && r.width <= 130 && r.height >= 36 && r.height <= 130;
    });
    if (imgs.length > 0) return imgs;

    return Array.from(container.querySelectorAll('svg image')).filter((img) => {
      const r = img.getBoundingClientRect();
      return r.width >= 36 && r.width <= 130 && r.height >= 36 && r.height <= 130;
    });
  }

  function findCardForButton(btn, ownBaseId) {
    let el = btn.parentElement;
    for (let depth = 0; depth < 7 && el && el !== document.body; depth++) {
      const rect = el.getBoundingClientRect();
      // A single profile/page card in Facebook's grid is ~70–220px tall and ~200–950px wide
      if (rect.height >= 55 && rect.height <= 230 && rect.width >= 190 && rect.width <= 980) {
        const avatars = getCardAvatarElements(el);
        // Must contain exactly 1 avatar (ensures we didn't walk up into a multi-card row/grid)
        if (avatars.length === 1) {
          const links = Array.from(el.querySelectorAll('a[href]')).filter(
            (a) => isVisible(a) && isValidProfileLink(a, ownBaseId) && (a.textContent || '').trim().length > 0
          );
          if (links.length >= 1) {
            return { card: el, primaryLink: links[0], actionBtn: btn, avatarEl: avatars[0] };
          }
        }
      }
      el = el.parentElement;
    }
    return null;
  }

  function extractAvatarSrc(avatarEl) {
    if (!avatarEl) return '';
    if (avatarEl.tagName?.toLowerCase() === 'img') {
      return avatarEl.src || '';
    }
    return avatarEl.getAttribute('xlink:href') || avatarEl.getAttribute('href') || '';
  }

  function isCardStillFollowing(card, actionBtn) {
    if (!card || !card.isConnected) return false;
    const btns = Array.from(card.querySelectorAll('div[role="button"], button')).filter(isVisible);
    for (const b of btns) {
      const txt = (b.textContent || '').trim().toLowerCase();
      if (isExactOrStartsWord(txt, FOLLOW_WORDS) && !isExactOrStartsWord(txt, FOLLOWING_WORDS)) {
        return false;
      }
    }
    if (actionBtn && !actionBtn.isConnected) return false;
    return true;
  }

  function collectCards() {
    const main = document.querySelector('[role="main"]') || document.body;
    const ownBaseId = getOwnProfileBaseId();
    const buttons = Array.from(main.querySelectorAll('div[role="button"], button')).filter(
      isActionTriggerButton
    );

    const byId = new Map();
    for (const btn of buttons) {
      const found = findCardForButton(btn, ownBaseId);
      if (!found) continue;
      const { card, primaryLink, actionBtn, avatarEl } = found;

      const href = primaryLink.getAttribute('href') || '';
      const id = normalizeProfileId(href);
      if (!id || byId.has(id)) continue;

      const name = (primaryLink.textContent || '').replace(/\s+/g, ' ').trim();
      if (!name) continue;

      const spans = Array.from(card.querySelectorAll('span'))
        .map((s) => (s.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(
          (t) =>
            t.length > 0 &&
            t !== name &&
            !isExactOrStartsWord(t, FOLLOWING_WORDS) &&
            !isExactOrStartsWord(t, FOLLOW_WORDS)
        );
      const subtitle = spans.find((t) => t.length < 80) || '';

      byId.set(id, {
        item: {
          id,
          name,
          subtitle,
          description: '',
          url: new URL(href, window.location.origin).toString(),
          avatar: extractAvatarSrc(avatarEl),
          subscribed: isCardStillFollowing(card, actionBtn)
        },
        card,
        actionBtn
      });
    }

    return byId;
  }

  function readVisibleItems() {
    return Array.from(collectCards().values()).map((entry) => entry.item);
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

  function findUnfollowMenuItem() {
    const items = Array.from(
      document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], div[role="menu"] div[role="button"]')
    ).filter(isVisible);

    return (
      items.find((el) => matchesAnyWord(normText(el), UNFOLLOW_WORDS)) || null
    );
  }

  function findConfirmDialogButton() {
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]')).filter(isVisible);
    for (const dlg of dialogs) {
      const buttons = Array.from(dlg.querySelectorAll('div[role="button"], button')).filter(isVisible);
      const match = buttons.find((b) => matchesAnyWord(normText(b), CONFIRM_WORDS));
      if (match) return match;
    }
    return null;
  }

  function dismissStrayPopups() {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
    );
  }

  async function unsubscribe(item) {
    const cards = collectCards();
    const entry = cards.get(item.id);
    if (!entry) {
      return { ok: false, error: 'Account card not found on page. Try re-scanning.' };
    }

    const { card, actionBtn } = entry;
    if (!isCardStillFollowing(card, actionBtn)) {
      return { ok: true };
    }

    card.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(150);

    // Step 1: Click the 3-dot ("More") or "Following"/"Liked" button
    actionBtn.click();

    // Step 2: Wait for either immediate state change, a menu item, or a confirmation dialog
    const outcome = await waitForCondition(() => {
      if (!isCardStillFollowing(card, actionBtn)) return { type: 'done' };
      const menuItem = findUnfollowMenuItem();
      if (menuItem) return { type: 'menu', el: menuItem };
      const confirmBtn = findConfirmDialogButton();
      if (confirmBtn) return { type: 'confirm', el: confirmBtn };
      return null;
    }, 2500);

    if (!outcome) {
      dismissStrayPopups();
      return { ok: false, error: 'Facebook did not open an Unfollow menu or dialog.' };
    }

    if (outcome.type === 'menu') {
      outcome.el.click();
      await sleep(250);
      const maybeConfirm = await waitForCondition(() => {
        if (!isCardStillFollowing(card, actionBtn)) return { type: 'done' };
        const c = findConfirmDialogButton();
        if (c) return { type: 'confirm', el: c };
        return null;
      }, 1500);

      if (maybeConfirm?.type === 'confirm') {
        maybeConfirm.el.click();
      }
    } else if (outcome.type === 'confirm') {
      outcome.el.click();
    }

    // Step 3: Verify the card was removed or switched to Follow/Like
    const verified = await waitForCondition(
      () => !isCardStillFollowing(card, actionBtn),
      3500,
      120
    );

    if (!verified) {
      dismissStrayPopups();
      return { ok: false, error: 'Unfollow action did not confirm (possible Facebook rate limit).' };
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

      if (stagnantRounds >= maxStagnantRounds) {
        break;
      }

      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(950);
    }

    const finalItems = readVisibleItems();
    window.scrollTo({ top: 0, behavior: 'instant' });
    onProgress?.(finalItems, false);
    return finalItems;
  }

  window.MassUnsubProviders.register({
    id: 'facebook',
    name: 'Facebook',
    itemLabel: 'account',
    itemLabelPlural: 'accounts',
    actionLabel: 'Unfollow',
    targetUrl: 'https://www.facebook.com/me/following',
    theme: {
      accent: '#1877f2',
      accentDark: '#1565d8',
      accentSoft: 'rgba(24, 119, 242, 0.18)',
      accentBorder: 'rgba(59, 130, 246, 0.42)',
      accentText: '#93c5fd'
    },
    defaultDelayMs: 2000,
    matchesHost(url) {
      return url.hostname === 'www.facebook.com' || url.hostname === 'facebook.com';
    },
    isOnManagePage(url) {
      const p = url.pathname.toLowerCase();
      if (p.includes('/following') || p.includes('/friends_following')) return true;
      if (url.searchParams.get('sk') === 'following') return true;
      if (p.startsWith('/pages') && url.searchParams.get('category') === 'liked') return true;
      if (p.includes('/feed_preferences')) return true;
      return false;
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
