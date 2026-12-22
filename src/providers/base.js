/**
 * Provider registry for Mass Unsubscriber.
 *
 * Each platform (YouTube, Instagram, Facebook, etc.) registers a provider object
 * implementing a small, uniform interface so the UI and batch runner stay
 * platform-agnostic.
 */
(() => {
  const providers = [];

  /**
   * @typedef {Object} SubscriptionItem
   * @property {string} id          Stable unique identifier (e.g. channel path/handle)
   * @property {string} name        Display name
   * @property {string} subtitle    Secondary info (handle, subscriber count, etc.)
   * @property {string} description Short description/bio
   * @property {string} url         Full URL to open & inspect the channel/account
   * @property {string} avatar      Avatar image URL (optional)
   * @property {boolean} subscribed Current subscription state
   */

  /**
   * @typedef {Object} PlatformProvider
   * @property {string} id
   * @property {string} name
   * @property {string} itemLabel          Singular label, e.g. "channel"
   * @property {string} itemLabelPlural    Plural label, e.g. "channels"
   * @property {string} targetUrl          Canonical subscriptions management URL
   * @property {(url: URL) => boolean} matchesHost
   * @property {(url: URL) => boolean} isOnManagePage
   * @property {() => SubscriptionItem[]} readVisibleItems
   * @property {(opts: { onProgress: (items: SubscriptionItem[], scanning: boolean) => void, signal: AbortSignal }) => Promise<SubscriptionItem[]>} scanAll
   * @property {(item: SubscriptionItem) => Promise<{ ok: boolean, error?: string }>} unsubscribe
   */

  window.MassUnsubProviders = {
    register(provider) {
      providers.push(provider);
    },
    getAll() {
      return [...providers];
    },
    getActive(href = window.location.href) {
      let url;
      try {
        url = new URL(href);
      } catch {
        return null;
      }
      return providers.find((p) => p.matchesHost(url)) || null;
    }
  };
})();
