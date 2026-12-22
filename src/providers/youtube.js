/**
 * YouTube Provider for Mass Unsubscriber.
 *
 * Works directly on https://www.youtube.com/feed/channels using the user's
 * active YouTube session — no API keys or OAuth setup required.
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function normalizeChannelPath(href) {
    if (!href) return '';
    try {
      const u = new URL(href, window.location.origin);
      return u.pathname.replace(/\/+$/, '');
    } catch {
      return href.trim();
    }
  }

  function isRowSubscribed(row) {
    const subRenderer = row.querySelector('ytd-subscribe-button-renderer');
    if (!subRenderer) return false;

    // Modern YouTube: notification toggle button is shown when subscribed
    const notifToggle = subRenderer.querySelector(
      'ytd-subscription-notification-toggle-button-renderer-next button, ytd-subscription-notification-toggle-button-renderer button'
    );
    if (notifToggle && isVisible(notifToggle)) return true;

    // Legacy / alternate attribute on ytd-subscribe-button-renderer
    if (subRenderer.hasAttribute('subscribed')) return true;

    // Check aria-label or button state
    const legacyUnsubBtn = subRenderer.querySelector(
      'button[aria-label*="Unsubscribe" i], tp-yt-paper-button[subscribed]'
    );
    if (legacyUnsubBtn && isVisible(legacyUnsubBtn)) return true;

    // Check if the visible button inside subscribe-button-renderer is NOT the plain "Subscribe" button
    const smartBtn = subRenderer.querySelector('#subscribe-button-shape button');
    if (smartBtn && isVisible(smartBtn)) {
      const label = (smartBtn.getAttribute('aria-label') || smartBtn.textContent || '').trim().toLowerCase();
      if (label.startsWith('unsubscribe') || label.startsWith('current setting')) {
        return true;
      }
      return false;
    }

    return false;
  }

  function extractItemFromRow(row) {
    const link = row.querySelector('a#main-link, a.channel-link');
    const href = link?.getAttribute('href') || '';
    const id = normalizeChannelPath(href);
    if (!id) return null;

    const nameEl =
      row.querySelector('#channel-title yt-formatted-string#text') ||
      row.querySelector('#channel-title') ||
      row.querySelector('yt-formatted-string#text');
    const name = (nameEl?.textContent || id).trim();

    const handleEl = row.querySelector('#subscribers');
    const videoCountEl = row.querySelector('#video-count');
    const subtitleParts = [
      handleEl?.textContent?.trim(),
      videoCountEl?.textContent?.trim()
    ].filter(Boolean);

    const descEl = row.querySelector('#description');
    const description = (descEl?.textContent || '').trim();

    const imgEl = row.querySelector('#avatar img, yt-img-shadow img');
    const avatar = imgEl?.src || '';

    return {
      id,
      name,
      subtitle: subtitleParts.join(' · '),
      description,
      url: new URL(href, window.location.origin).toString(),
      avatar,
      subscribed: isRowSubscribed(row)
    };
  }

  function readVisibleItems() {
    const rows = document.querySelectorAll('ytd-channel-renderer');
    const seen = new Map();
    for (const row of rows) {
      const item = extractItemFromRow(row);
      if (item && !seen.has(item.id)) {
        seen.set(item.id, item);
      }
    }
    return Array.from(seen.values());
  }

  function findRowById(targetId) {
    const rows = document.querySelectorAll('ytd-channel-renderer');
    for (const row of rows) {
      const link = row.querySelector('a#main-link, a.channel-link');
      const id = normalizeChannelPath(link?.getAttribute('href') || '');
      if (id === targetId) return row;
    }
    return null;
  }

  async function waitForCondition(fn, timeoutMs = 2500, intervalMs = 80) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const result = fn();
      if (result) return result;
      await sleep(intervalMs);
    }
    return null;
  }

  function findVisibleConfirmButton() {
    const dialogs = document.querySelectorAll('yt-confirm-dialog-renderer');
    for (const dialog of dialogs) {
      if (!isVisible(dialog)) continue;
      const btn =
        dialog.querySelector('#confirm-button button') ||
        dialog.querySelector('#confirm-button tp-yt-paper-button') ||
        dialog.querySelector('yt-button-renderer#confirm-button button') ||
        dialog.querySelector('[aria-label*="Unsubscribe" i]');
      if (btn && isVisible(btn)) return btn;
    }
    return null;
  }

  function findUnsubscribeMenuItem() {
    const dropdowns = document.querySelectorAll('tp-yt-iron-dropdown');
    for (const dropdown of dropdowns) {
      if (!isVisible(dropdown)) continue;
      const items = Array.from(
        dropdown.querySelectorAll('ytd-menu-service-item-renderer, tp-yt-paper-item')
      ).filter(isVisible);
      if (items.length === 0) continue;

      // Prefer explicit text match across common languages
      const textMatch = items.find((el) => {
        const txt = (el.textContent || '').trim().toLowerCase();
        return (
          txt.includes('unsubscribe') ||
          txt.includes('abbestellen') ||
          txt.includes('deabonnieren') ||
          txt.includes('désabonner') ||
          txt.includes('anular suscripción') ||
          txt.includes('إلغاء الاشتراك')
        );
      });
      if (textMatch) return textMatch;

      // In YouTube's 4-item notification menu (All / Personalized / None / Unsubscribe),
      // Unsubscribe is consistently the last menu item.
      if (items.length >= 2) {
        return items[items.length - 1];
      }
    }
    return null;
  }

  function dismissStrayPopups() {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
    );
  }

  async function unsubscribe(item) {
    const row = findRowById(item.id);
    if (!row) {
      return { ok: false, error: 'Channel row not found in page. Try re-scanning.' };
    }

    if (!isRowSubscribed(row)) {
      return { ok: true };
    }

    row.scrollIntoView({ behavior: 'instant', block: 'center' });
    await sleep(120);

    const subRenderer = row.querySelector('ytd-subscribe-button-renderer');
    if (!subRenderer) {
      return { ok: false, error: 'Subscribe button container not found.' };
    }

    // Step 1: Click the "Subscribed" / notification dropdown button
    const triggerBtn =
      subRenderer.querySelector('ytd-subscription-notification-toggle-button-renderer-next button') ||
      subRenderer.querySelector('ytd-subscription-notification-toggle-button-renderer button') ||
      subRenderer.querySelector('button[aria-label*="Unsubscribe" i]') ||
      subRenderer.querySelector('tp-yt-paper-button[subscribed]') ||
      subRenderer.querySelector('button');

    if (!triggerBtn) {
      return { ok: false, error: 'Could not locate the Subscribed button.' };
    }

    triggerBtn.click();

    // Step 2: Either a confirmation dialog opens directly (old UI)
    // OR a notification dropdown opens (modern UI) with "Unsubscribe" inside it.
    let confirmBtn = null;
    const outcome = await waitForCondition(() => {
      const c = findVisibleConfirmButton();
      if (c) return { type: 'confirm', el: c };
      const m = findUnsubscribeMenuItem();
      if (m) return { type: 'menu', el: m };
      return null;
    }, 2500);

    if (!outcome) {
      dismissStrayPopups();
      return { ok: false, error: 'YouTube did not open the unsubscribe menu or dialog.' };
    }

    if (outcome.type === 'menu') {
      outcome.el.click();
      confirmBtn = await waitForCondition(() => findVisibleConfirmButton(), 2500);
    } else {
      confirmBtn = outcome.el;
    }

    // Step 3: Click Confirm in the dialog (if shown)
    if (confirmBtn) {
      confirmBtn.click();
    }

    // Step 4: Verify the row actually transitioned to unsubscribed
    const verified = await waitForCondition(() => !isRowSubscribed(row), 3500, 120);
    if (!verified) {
      dismissStrayPopups();
      return { ok: false, error: 'Unsubscribe click did not confirm (possible rate limit).' };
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

      // Check if YouTube still has a continuation spinner / loader
      const continuation = document.querySelector('ytd-continuation-item-renderer');
      if (stagnantRounds >= maxStagnantRounds && !continuation) {
        break;
      }
      if (stagnantRounds >= maxStagnantRounds + 4) {
        break;
      }

      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(750);
    }

    const finalItems = readVisibleItems();
    window.scrollTo({ top: 0, behavior: 'instant' });
    onProgress?.(finalItems, false);
    return finalItems;
  }

  window.MassUnsubProviders.register({
    id: 'youtube',
    name: 'YouTube',
    itemLabel: 'channel',
    itemLabelPlural: 'channels',
    actionLabel: 'Unsubscribe',
    targetUrl: 'https://www.youtube.com/feed/channels',
    theme: {
      accent: '#ef4444',
      accentDark: '#dc2626',
      accentSoft: 'rgba(239, 68, 68, 0.16)',
      accentBorder: 'rgba(239, 68, 68, 0.35)',
      accentText: '#fca5a5'
    },
    defaultDelayMs: 1500,
    matchesHost(url) {
      return url.hostname === 'www.youtube.com' || url.hostname === 'youtube.com';
    },
    isOnManagePage(url) {
      return url.pathname.startsWith('/feed/channels');
    },
    readVisibleItems,
    scanAll,
    unsubscribe
  });
})();
