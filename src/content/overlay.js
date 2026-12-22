/**
 * Shadow-DOM isolated overlay drawer for Mass Unsubscriber.
 * Works with any provider registered in window.MassUnsubProviders.
 */
(() => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  class MassUnsubOverlay {
    constructor(provider) {
      this.provider = provider;
      this.items = [];
      this.keepSet = new Set();
      this.filter = 'all'; // 'all' | 'not_kept' | 'kept' | 'unsubscribed'
      this.searchQuery = '';
      this.delayMs = provider.defaultDelayMs || 1500;

      this.isOpen = false;
      this.isScanning = false;
      this.scanAbortController = null;

      this.isBatchRunning = false;
      this.isBatchPaused = false;
      this.batchStopRequested = false;
      this.confirmingBatch = false;

      this.busyIds = new Set();
      this.statusMessage = 'Click "Scan All" to load every subscription on this page.';

      this.host = null;
      this.shadow = null;
      this.els = {};
    }

    get storageKey() {
      return `keepList:${this.provider.id}`;
    }

    async loadKeepList() {
      try {
        const data = await chrome.storage.local.get(this.storageKey);
        const saved = data[this.storageKey];
        if (Array.isArray(saved)) {
          this.keepSet = new Set(saved);
        }
      } catch (err) {
        console.warn('[Mass Unsubscriber] Could not load keep list:', err);
      }
    }

    async saveKeepList() {
      try {
        await chrome.storage.local.set({ [this.storageKey]: Array.from(this.keepSet) });
      } catch (err) {
        console.warn('[Mass Unsubscriber] Could not save keep list:', err);
      }
    }

    async mount() {
      if (this.host) return;
      await this.loadKeepList();

      this.host = document.createElement('div');
      this.host.id = 'mass-unsubscriber-root';
      if (this.provider.theme) {
        const t = this.provider.theme;
        if (t.accent) this.host.style.setProperty('--mu-accent', t.accent);
        if (t.accentDark) this.host.style.setProperty('--mu-accent-dark', t.accentDark);
        if (t.accentSoft) this.host.style.setProperty('--mu-accent-soft', t.accentSoft);
        if (t.accentBorder) this.host.style.setProperty('--mu-accent-border', t.accentBorder);
        if (t.accentText) this.host.style.setProperty('--mu-accent-text', t.accentText);
      }
      this.shadow = this.host.attachShadow({ mode: 'open' });

      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = chrome.runtime.getURL('src/content/overlay.css');
      this.shadow.appendChild(link);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = this.renderShell();
      this.shadow.appendChild(wrapper);

      this.cacheElements();
      this.bindEvents();
      document.documentElement.appendChild(this.host);

      this.els.fab.querySelector('span').textContent = `Mass Unsubscriber · ${this.provider.name}`;
      // Load whatever is already visible on the page
      this.refreshVisible();
      if (this.provider.warningNote) {
        this.setStatus(this.provider.warningNote);
      }
    }

    unmount() {
      if (this.scanAbortController) {
        this.scanAbortController.abort();
      }
      this.batchStopRequested = true;
      if (this.host) {
        this.host.remove();
        this.host = null;
        this.shadow = null;
      }
    }

    renderShell() {
      const p = this.provider;
      return `
        <button class="mu-fab" id="mu-fab" title="Open Mass Unsubscriber">
          <span>Mass Unsubscriber</span>
        </button>

        <div class="mu-backdrop hidden" id="mu-backdrop">
          <div class="mu-panel" role="dialog" aria-label="Mass Unsubscriber">
            <div class="mu-header">
              <div class="mu-title-group">
                <h2 class="mu-title">Mass Unsubscriber</h2>
                <span class="mu-badge">${p.name}</span>
              </div>
              <button class="mu-icon-btn" id="mu-close" title="Close">&times;</button>
            </div>

            <div class="mu-stats">
              <div class="mu-stat">
                <div class="mu-stat-value" id="mu-stat-total">0</div>
                <div class="mu-stat-label">Loaded ${p.itemLabelPlural}</div>
              </div>
              <div class="mu-stat">
                <div class="mu-stat-value keep" id="mu-stat-kept">0</div>
                <div class="mu-stat-label">Keeping</div>
              </div>
              <div class="mu-stat">
                <div class="mu-stat-value remove" id="mu-stat-remove">0</div>
                <div class="mu-stat-label">To Unsubscribe</div>
              </div>
              <div class="mu-stat">
                <div class="mu-stat-value done" id="mu-stat-unsub">0</div>
                <div class="mu-stat-label">Unsubscribed</div>
              </div>
            </div>

            <div class="mu-toolbar">
              <div class="mu-row">
                <button class="mu-btn primary" id="mu-scan-btn">Scan All ${p.itemLabelPlural}</button>
                <button class="mu-btn ghost" id="mu-refresh-btn" title="Read currently loaded items">Refresh</button>
                <button class="mu-btn ghost" id="mu-keep-all-btn">Keep All</button>
                <button class="mu-btn ghost" id="mu-clear-keep-btn">Clear Keep</button>
                <div style="margin-left:auto; display:flex; align-items:center; gap:6px;">
                  <label for="mu-delay" style="font-size:11.5px; color:#94a3b8;">Delay:</label>
                  <select id="mu-delay" class="mu-select">
                    <option value="1000" ${this.delayMs === 1000 ? 'selected' : ''}>1.0s</option>
                    <option value="1500" ${this.delayMs === 1500 ? 'selected' : ''}>1.5s (Safe)</option>
                    <option value="2000" ${this.delayMs === 2000 ? 'selected' : ''}>2.0s (Steady)</option>
                    <option value="3500" ${this.delayMs === 3500 ? 'selected' : ''}>3.5s (Extra safe)</option>
                    <option value="5000" ${this.delayMs === 5000 ? 'selected' : ''}>5.0s (Strict sites)</option>
                  </select>
                </div>
              </div>

              <div class="mu-row">
                <input type="search" id="mu-search" class="mu-search" placeholder="Filter by name, handle, or description..." />
                <button class="mu-btn danger" id="mu-batch-btn">Unsubscribe Non-Kept (0)</button>
              </div>

              <div class="mu-pills" id="mu-pills">
                <button class="mu-pill active" data-filter="all">All</button>
                <button class="mu-pill" data-filter="not_kept">Not Kept</button>
                <button class="mu-pill" data-filter="kept">Keeping</button>
                <button class="mu-pill" data-filter="unsubscribed">Unsubscribed</button>
              </div>
            </div>

            <div class="mu-banner warn hidden" id="mu-confirm-banner">
              <div id="mu-confirm-text"></div>
              <div class="mu-row">
                <button class="mu-btn danger" id="mu-confirm-yes">Yes, Unsubscribe Now</button>
                <button class="mu-btn ghost" id="mu-confirm-no">Cancel</button>
              </div>
            </div>

            <div class="mu-banner progress hidden" id="mu-progress-banner">
              <div class="mu-row" style="justify-content:space-between;">
                <span id="mu-progress-text" style="font-size:12.5px; font-weight:600;">Working...</span>
                <div class="mu-row">
                  <button class="mu-btn ghost" id="mu-pause-btn">Pause</button>
                  <button class="mu-btn danger" id="mu-stop-btn">Stop</button>
                </div>
              </div>
              <div class="mu-progress-track">
                <div class="mu-progress-fill" id="mu-progress-fill"></div>
              </div>
            </div>

            <div class="mu-list" id="mu-list"></div>

            <div class="mu-footer">
              <span class="mu-status-msg" id="mu-status"></span>
              <span style="flex-shrink:0; margin-left:12px;">Click a name to inspect in new tab</span>
            </div>
          </div>
        </div>
      `;
    }

    cacheElements() {
      const q = (id) => this.shadow.getElementById(id);
      this.els = {
        fab: q('mu-fab'),
        backdrop: q('mu-backdrop'),
        close: q('mu-close'),
        statTotal: q('mu-stat-total'),
        statKept: q('mu-stat-kept'),
        statRemove: q('mu-stat-remove'),
        statUnsub: q('mu-stat-unsub'),
        scanBtn: q('mu-scan-btn'),
        refreshBtn: q('mu-refresh-btn'),
        keepAllBtn: q('mu-keep-all-btn'),
        clearKeepBtn: q('mu-clear-keep-btn'),
        delaySelect: q('mu-delay'),
        searchInput: q('mu-search'),
        batchBtn: q('mu-batch-btn'),
        pills: q('mu-pills'),
        confirmBanner: q('mu-confirm-banner'),
        confirmText: q('mu-confirm-text'),
        confirmYes: q('mu-confirm-yes'),
        confirmNo: q('mu-confirm-no'),
        progressBanner: q('mu-progress-banner'),
        progressText: q('mu-progress-text'),
        progressFill: q('mu-progress-fill'),
        pauseBtn: q('mu-pause-btn'),
        stopBtn: q('mu-stop-btn'),
        list: q('mu-list'),
        status: q('mu-status')
      };
    }

    bindEvents() {
      this.els.fab.addEventListener('click', () => this.open());
      this.els.close.addEventListener('click', () => this.close());
      this.els.backdrop.addEventListener('click', (e) => {
        if (e.target === this.els.backdrop) this.close();
      });

      this.els.scanBtn.addEventListener('click', () => {
        if (this.isScanning) {
          this.stopScan();
        } else {
          this.startScan();
        }
      });

      this.els.refreshBtn.addEventListener('click', () => this.refreshVisible());

      this.els.keepAllBtn.addEventListener('click', async () => {
        for (const item of this.items) {
          if (item.subscribed) this.keepSet.add(item.id);
        }
        await this.saveKeepList();
        this.setStatus('Marked all loaded channels as Keep.');
        this.render();
      });

      this.els.clearKeepBtn.addEventListener('click', async () => {
        this.keepSet.clear();
        await this.saveKeepList();
        this.setStatus('Cleared Keep list.');
        this.render();
      });

      this.els.delaySelect.addEventListener('change', (e) => {
        this.delayMs = Number(e.target.value) || 1500;
      });

      this.els.searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.trim().toLowerCase();
        this.renderList();
      });

      this.els.pills.addEventListener('click', (e) => {
        const pill = e.target.closest('.mu-pill');
        if (!pill) return;
        this.filter = pill.dataset.filter;
        for (const el of this.els.pills.querySelectorAll('.mu-pill')) {
          el.classList.toggle('active', el === pill);
        }
        this.renderList();
      });

      this.els.batchBtn.addEventListener('click', () => this.promptBatchUnsubscribe());
      this.els.confirmNo.addEventListener('click', () => {
        this.confirmingBatch = false;
        this.els.confirmBanner.classList.add('hidden');
      });
      this.els.confirmYes.addEventListener('click', () => {
        this.confirmingBatch = false;
        this.els.confirmBanner.classList.add('hidden');
        this.runBatchUnsubscribe();
      });

      this.els.pauseBtn.addEventListener('click', () => {
        this.isBatchPaused = !this.isBatchPaused;
        this.els.pauseBtn.textContent = this.isBatchPaused ? 'Resume' : 'Pause';
        this.setStatus(this.isBatchPaused ? 'Batch paused.' : 'Batch resumed.');
      });

      this.els.stopBtn.addEventListener('click', () => {
        this.batchStopRequested = true;
        this.isBatchPaused = false;
        this.setStatus('Stopping batch after current item...');
      });

      this.els.list.addEventListener('click', (e) => {
        const keepBtn = e.target.closest('.mu-keep-btn');
        if (keepBtn) {
          this.toggleKeep(keepBtn.dataset.id);
          return;
        }
        const unsubBtn = e.target.closest('.mu-unsub-btn');
        if (unsubBtn) {
          this.unsubscribeSingle(unsubBtn.dataset.id);
        }
      });
    }

    open() {
      this.isOpen = true;
      this.els.backdrop.classList.remove('hidden');
      this.refreshVisible();
    }

    close() {
      this.isOpen = false;
      this.els.backdrop.classList.add('hidden');
    }

    toggle() {
      if (this.isOpen) this.close();
      else this.open();
    }

    setStatus(msg) {
      this.statusMessage = msg;
      if (this.els.status) this.els.status.textContent = msg;
    }

    refreshVisible() {
      const fresh = this.provider.readVisibleItems();
      this.items = fresh;
      this.setStatus(`Loaded ${fresh.length} ${this.provider.itemLabelPlural} from page.`);
      this.render();
    }

    async startScan() {
      if (this.isScanning || this.isBatchRunning) return;
      this.isScanning = true;
      this.scanAbortController = new AbortController();
      this.els.scanBtn.textContent = 'Stop Scan';
      this.els.scanBtn.classList.remove('primary');
      this.els.scanBtn.classList.add('danger');
      this.setStatus('Auto-scrolling page to load all subscriptions...');

      try {
        await this.provider.scanAll({
          signal: this.scanAbortController.signal,
          onProgress: (items, scanning) => {
            this.items = items;
            this.setStatus(
              scanning
                ? `Scanning... found ${items.length} ${this.provider.itemLabelPlural} so far.`
                : `Scan complete! Found ${items.length} ${this.provider.itemLabelPlural}.`
            );
            this.render();
          }
        });
      } finally {
        this.isScanning = false;
        this.scanAbortController = null;
        this.els.scanBtn.textContent = `Scan All ${this.provider.itemLabelPlural}`;
        this.els.scanBtn.classList.remove('danger');
        this.els.scanBtn.classList.add('primary');
        this.render();
      }
    }

    stopScan() {
      if (this.scanAbortController) {
        this.scanAbortController.abort();
      }
    }

    async toggleKeep(id) {
      if (this.keepSet.has(id)) {
        this.keepSet.delete(id);
      } else {
        this.keepSet.add(id);
      }
      await this.saveKeepList();
      this.render();
    }

    async unsubscribeSingle(id) {
      if (this.isBatchRunning || this.busyIds.has(id)) return;
      const item = this.items.find((i) => i.id === id);
      if (!item || !item.subscribed) return;

      this.busyIds.add(id);
      this.setStatus(`Unsubscribing from ${item.name}...`);
      this.render();

      const res = await this.provider.unsubscribe(item);
      this.busyIds.delete(id);

      if (res.ok) {
        item.subscribed = false;
        this.keepSet.delete(id);
        await this.saveKeepList();
        this.setStatus(`Unsubscribed from ${item.name}.`);
      } else {
        this.setStatus(`Failed for ${item.name}: ${res.error || 'Unknown error'}`);
      }
      this.render();
    }

    getNonKeptSubscribed() {
      return this.items.filter((i) => i.subscribed && !this.keepSet.has(i.id));
    }

    promptBatchUnsubscribe() {
      if (this.isBatchRunning || this.isScanning) return;
      const targets = this.getNonKeptSubscribed();
      if (targets.length === 0) {
        this.setStatus('Nothing to unsubscribe — all loaded channels are marked Keep or already unsubscribed.');
        return;
      }
      const keptCount = this.items.filter((i) => i.subscribed && this.keepSet.has(i.id)).length;
      this.confirmingBatch = true;
      this.els.confirmText.innerHTML =
        `<strong>Confirm Mass Unsubscribe:</strong> Unsubscribe from <strong>${targets.length}</strong> ` +
        `${this.provider.itemLabelPlural} while keeping <strong>${keptCount}</strong>? ` +
        `You can pause or stop at any time.`;
      this.els.confirmBanner.classList.remove('hidden');
    }

    async runBatchUnsubscribe() {
      const targets = this.getNonKeptSubscribed();
      if (targets.length === 0) return;

      this.isBatchRunning = true;
      this.isBatchPaused = false;
      this.batchStopRequested = false;
      this.els.pauseBtn.textContent = 'Pause';
      this.els.progressBanner.classList.remove('hidden');
      this.render();

      let succeeded = 0;
      let failed = 0;

      for (let i = 0; i < targets.length; i++) {
        while (this.isBatchPaused && !this.batchStopRequested) {
          await sleep(250);
        }
        if (this.batchStopRequested) break;

        const item = targets[i];
        const pct = Math.round(((i + 1) / targets.length) * 100);
        this.els.progressText.textContent = `Unsubscribing ${i + 1} / ${targets.length}: ${item.name}`;
        this.els.progressFill.style.width = `${pct}%`;

        this.busyIds.add(item.id);
        this.renderList();

        const res = await this.provider.unsubscribe(item);
        this.busyIds.delete(item.id);

        if (res.ok) {
          item.subscribed = false;
          succeeded++;
          this.setStatus(`Unsubscribed (${succeeded}/${targets.length}): ${item.name}`);
        } else {
          failed++;
          this.setStatus(`Skipped ${item.name}: ${res.error}`);
        }

        this.renderStats();
        this.renderList();

        if (i < targets.length - 1 && !this.batchStopRequested) {
          await sleep(this.delayMs);
        }
      }

      this.isBatchRunning = false;
      this.isBatchPaused = false;
      this.els.progressBanner.classList.add('hidden');
      this.els.progressFill.style.width = '0%';

      const summary = this.batchStopRequested
        ? `Stopped. Unsubscribed: ${succeeded}, Failed: ${failed}.`
        : `Done! Unsubscribed: ${succeeded}, Failed: ${failed}.`;
      this.setStatus(summary);
      this.render();
    }

    renderStats() {
      const total = this.items.length;
      const kept = this.items.filter((i) => i.subscribed && this.keepSet.has(i.id)).length;
      const toRemove = this.items.filter((i) => i.subscribed && !this.keepSet.has(i.id)).length;
      const unsub = this.items.filter((i) => !i.subscribed).length;

      this.els.statTotal.textContent = String(total);
      this.els.statKept.textContent = String(kept);
      this.els.statRemove.textContent = String(toRemove);
      this.els.statUnsub.textContent = String(unsub);

      this.els.batchBtn.textContent = `Unsubscribe Non-Kept (${toRemove})`;
      this.els.batchBtn.disabled = this.isBatchRunning || this.isScanning || toRemove === 0;
      this.els.refreshBtn.disabled = this.isBatchRunning || this.isScanning;
      this.els.keepAllBtn.disabled = this.isBatchRunning;
      this.els.clearKeepBtn.disabled = this.isBatchRunning;
    }

    getFilteredItems() {
      return this.items.filter((item) => {
        const isKept = this.keepSet.has(item.id);
        if (this.filter === 'kept' && !(item.subscribed && isKept)) return false;
        if (this.filter === 'not_kept' && !(item.subscribed && !isKept)) return false;
        if (this.filter === 'unsubscribed' && item.subscribed) return false;

        if (this.searchQuery) {
          const haystack = `${item.name} ${item.subtitle} ${item.description}`.toLowerCase();
          if (!haystack.includes(this.searchQuery)) return false;
        }
        return true;
      });
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    renderList() {
      const filtered = this.getFilteredItems();
      if (filtered.length === 0) {
        this.els.list.innerHTML = `
          <div class="mu-empty">
            ${this.items.length === 0
              ? `No ${this.provider.itemLabelPlural} loaded yet. Click <strong>Scan All ${this.provider.itemLabelPlural}</strong> above.`
              : `No ${this.provider.itemLabelPlural} match the current filter.`}
          </div>
        `;
        return;
      }

      const html = filtered
        .map((item) => {
          const isKept = this.keepSet.has(item.id);
          const isBusy = this.busyIds.has(item.id);
          const classes = ['mu-item'];
          if (item.subscribed && isKept) classes.push('kept');
          if (!item.subscribed) classes.push('unsubscribed');

          const avatarHtml = item.avatar
            ? `<img class="mu-avatar" src="${this.escapeHtml(item.avatar)}" alt="" loading="lazy" />`
            : `<div class="mu-avatar"></div>`;

          const actionsHtml = item.subscribed
            ? `
              <button class="mu-keep-btn ${isKept ? 'active' : ''}" data-id="${this.escapeHtml(item.id)}" ${this.isBatchRunning ? 'disabled' : ''}>
                ${isKept ? '✓ Keeping' : 'Keep'}
              </button>
              <button class="mu-unsub-btn" data-id="${this.escapeHtml(item.id)}" ${isBusy || this.isBatchRunning ? 'disabled' : ''}>
                ${isBusy ? '...' : 'Unsubscribe'}
              </button>
            `
            : `<span style="font-size:12px; color:#94a3b8; font-weight:600; padding:0 6px;">Unsubscribed</span>`;

          return `
            <div class="${classes.join(' ')}">
              ${avatarHtml}
              <div class="mu-item-info">
                <a class="mu-item-name" href="${this.escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" title="Open in new tab">
                  ${this.escapeHtml(item.name)} ↗
                </a>
                ${item.subtitle ? `<div class="mu-item-sub">${this.escapeHtml(item.subtitle)}</div>` : ''}
                ${item.description ? `<div class="mu-item-desc">${this.escapeHtml(item.description)}</div>` : ''}
              </div>
              <div class="mu-item-actions">${actionsHtml}</div>
            </div>
          `;
        })
        .join('');

      this.els.list.innerHTML = html;
    }

    render() {
      this.renderStats();
      this.renderList();
      if (this.els.status) this.els.status.textContent = this.statusMessage;
    }
  }

  window.MassUnsubOverlay = MassUnsubOverlay;
})();
