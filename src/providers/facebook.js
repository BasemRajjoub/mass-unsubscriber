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
 * Uses semantic ARIA roles and link structure rather than Facebook's obfuscated
 * CSS class names so it stays resilient across builds.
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

  function isValidProfileLink(a) {
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return false;
    let u;
    try {
      u = new URL(href, window.location.origin);
    } catch {
      return false;
    }
    if (!u.hostname.endsWith('facebook.com')) return false;
    const p = u.pathname.toLowerCase();
    // Ignore non-profile/page utility links
    const ignored = [
      '/following',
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
      '/hashtag'
    ];
    if (ignored.some((seg) => p === seg || p.endsWith('/following') || p.endsWith('/friends'))) {
      return false;
    }
    return true;
  }

  function isActionTriggerButton(btn) {
    if (!isVisible(btn)) return false;
    const label = (btn.getAttribute('aria-label') || '').trim().toLowerCase();
    const text = (btn.textContent || '').trim().toLowerCase();

    // Direct "Following" / "Liked" button
    if (isExactOrStartsWord(text, FOLLOWING_WORDS) || isExactOrStartsWord(label, FOLLOWING_WORDS)) {
      return true;
    }

    // 3-dot / "More" menu button on a card
    if (btn.getAttribute('aria-haspopup') === 'menu') {
      if (
        label.includes('more') ||
        label.includes('option') ||
        label.includes('action') ||
        label.includes('mehr') ||
        label.includes('plus') ||
        label.includes('más') ||
        label.includes('خيارات') ||
        text === '⋯' ||
        text === '...' ||
        text === ''
      ) {
        return true;
      }
    }

    return false;
  }

  function findCardForButton(btn) {
    let el = btn.parentElement;
    for (let depth = 0; depth < 7 && el && el !== document.body; depth++) {
      const rect = el.getBoundingClientRect();
      // A single profile/page card is compact (not the whole page container)
      if (rect.height > 40 && rect.height < 260 && rect.width > 180) {
        const links = Array.from(el.querySelectorAll('a[href]')).filter(
          (a) => isVisible(a) && isValidProfileLink(a) && (a.textContent || '').trim().length > 0
        );
        if (links.length >= 1) {
          // Make sure this container doesn't wrap multiple cards
          const buttonsInside = Array.from(
            el.querySelectorAll('div[role="button"], button')
          ).filter(isActionTriggerButton);
          if (buttonsInside.length <= 2) {
            return { card: el, primaryLink: links[0], actionBtn: btn };
          }
        }
      }
      el = el.parentElement;
    }
    return null;
  }

  function extractAvatar(card) {
    const img = card.querySelector('img[src*="fbcdn"], img[src*="scontent"], img');
    if (img?.src) return img.src;
    const svgImg = card.querySelector('image');
    if (svgImg) {
      return svgImg.getAttribute('xlink:href') || svgImg.getAttribute('href') || '';
    }
    return '';
  }

  function isCardStillFollowing(card, actionBtn) {
    if (!card || !card.isConnected) return false;
    const btns = Array.from(card.querySelectorAll('div[role="button"], button')).filter(isVisible);
    for (const b of btns) {
      const txt = (b.textContent || '').trim().toLowerCase();
      // If a plain "Follow" / "Like" button appeared (and not "Following"/"Liked"), it's unfollowed
      if (isExactOrStartsWord(txt, FOLLOW_WORDS) && !isExactOrStartsWord(txt, FOLLOWING_WORDS)) {
        return false;
      }
    }
    if (actionBtn && !actionBtn.isConnected) return false;
    return true;
  }

  function collectCards() {
    const main = document.querySelector('[role="main"]') || document.body;
    const buttons = Array.from(main.querySelectorAll('div[role="button"], button')).filter(
      isActionTriggerButton
    );

    const byId = new Map();
    for (const btn of buttons) {
      const found = findCardForButton(btn);
      if (!found) continue;
      const { card, primaryLink, actionBtn } = found;

      const href = primaryLink.getAttribute('href') || '';
      const id = normalizeProfileId(href);
      if (!id || byId.has(id)) continue;

      const name = (primaryLink.textContent || '').trim();
      if (!name) continue;

      // Secondary text (e.g. "Public figure", "12 mutual friends", category)
      const spans = Array.from(card.querySelectorAll('span'))
        .map((s) => (s.textContent || '').trim())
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
          avatar: extractAvatar(card),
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

    // Step 1: Click the "Following" / "Liked" or "More" (⋯) button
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
      // Some Facebook actions also show a confirmation modal after clicking Unfollow/Unlike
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
