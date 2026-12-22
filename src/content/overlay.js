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
      this.selectedSet = new Set();
      this.filter = 'all'; // 'all' | 'selected' | 'kept' | 'unmarked' | 'unsubscribed'
      this.searchQuery = '';
      this.delayMs = 1500;

      this.isOpen = false;
      this.isScanning = false;
      this.scanAbortController = null;

      this.isBatchRunning = false;
      this.isBatchPaused = false;
      this.batchStopRequested = false;
      this.confirmingBatch = false;

      this.busyIds = new Set();
      this.statusMessage = 'Click "Scan All" to load your subscriptions. Nothing is unsubscribed automatically.';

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

      this.refreshVisible();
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
                <div class="mu-stat-value remove" id="mu-stat-selected">0</div>
                <div class="mu-stat-label">Selected</div>
              </div>
              <div class="mu-stat">
                <div class="mu-stat-value keep" id="mu-stat-kept">0</div>
                <div class="mu-stat-label">Keeping</div>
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
                <button class="mu-btn ghost" id="mu-select-nonkept-btn" title="Select every subscribed channel not marked as Keep">Select Non-Kept</button>
                <button class="mu-btn ghost" id="mu-select-visible-btn" title="Select all channels matching the current filter">Select Filtered</button>
                <button class="mu-btn ghost" id="mu-clear-select-btn">Clear Selection</button>
              </div>

              <div class="mu-row">
                <input type="search" id="mu-search" class="mu-search" placeholder="Search by name, handle, or description..." />
                <select id="mu-delay" class="mu-select" title="Delay between unsubscribes">
                  <option value="1000">1.0s</option>
                  <option value="1500" selected>1.5s (Safe)</option>
                  <option value="2500">2.5s (Extra safe)</option>
                </select>
                <button class="mu-btn danger" id="mu-batch-btn">Unsubscribe Selected (0)</button>
              </div>

              <div class="mu-pills" id="mu-pills">
                <button class="mu-pill active" data-filter="all">All</button>
                <button class="mu-pill" data-filter="selected">Selected</button>
                <button class="mu-pill" data-filter="kept">Keeping</button>
                <button class="mu-pill" data-filter="unmarked">Unmarked</button>
                <button class="mu-pill" data-filter="unsubscribed">Unsubscribed</button>
              </div>
            </div>

            <div class="mu-banner warn hidden" id="mu-confirm-banner">
              <div id="mu-confirm-text"></div>
              <div class="mu-row">
                <button class="mu-btn danger" id="mu-confirm-yes">Yes, Unsubscribe Selected</button>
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
        statSelected: q('mu-stat-selected'),
        statKept: q('mu-stat-kept'),
        statUnsub: q('mu-stat-unsub'),
        scanBtn: q('mu-scan-btn'),
        refreshBtn: q('mu-refresh-btn'),
        selectNonKeptBtn: q('mu-select-nonkept-btn'),
        selectVisibleBtn: q('mu-select-visible-btn'),
        clearSelectBtn: q('mu-clear-select-btn'),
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

      this.els.selectNonKeptBtn.addEventListener('click', () => {
        let count = 0;
        for (const item of this.items) {
          if (item.subscribed && !this.keepSet.has(item.id)) {
            this.selectedSet.add(item.id);
            count++;
          }
        }
        this.setStatus(`Selected ${count} non-kept ${this.provider.itemLabelPlural}. Review them, then click "Unsubscribe Selected".`);
        this.render();
      });

      this.els.selectVisibleBtn.addEventListener('click', () => {
        const filtered = this.getFilteredItems();
        let count = 0;
        for (const item of filtered) {
          if (item.subscribed && !this.keepSet.has(item.id)) {
            this.selectedSet.add(item.id);
            count++;
          }
        }
        this.setStatus(`Selected ${count} filtered ${this.provider.itemLabelPlural}.`);
        this.render();
      });

      this.els.clearSelectBtn.addEventListener('click', () => {
        this.selectedSet.clear();
        this.setStatus('Cleared selection.');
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

      this.els.list.addEventListener('change', (e) => {
        const cb = e.target.closest('.mu-checkbox');
        if (!cb) return;
        this.toggleSelect(cb.dataset.id, cb.checked);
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
      this.setStatus(`Loaded ${fresh.length} ${this.provider.itemLabelPlural}. Select any you want to unsubscribe from.`);
      this.render();
    }

    async startScan() {
      if (this.isScanning || this.isBatchRunning) return;
      this.isScanning = true;
      this.scanAbortController = new AbortController();
      this.els.scanBtn.textContent = 'Stop Scan';
      this.els.scanBtn.classList.remove('primary');
      this.els.scanBtn.classList.add('danger');
      this.setStatus('Auto-scrolling page to load all subscriptions (no changes will be made)...');

      try {
        await this.provider.scanAll({
          signal: this.scanAbortController.signal,
          onProgress: (items, scanning) => {
            this.items = items;
            this.setStatus(
              scanning
                ? `Scanning... found ${items.length} ${this.provider.itemLabelPlural} so far.`
                : `Scan complete! Found ${items.length} ${this.provider.itemLabelPlural}. Check the ones you want to unsubscribe from.`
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

    toggleSelect(id, checked) {
      if (checked) {
        this.keepSet.delete(id);
        this.selectedSet.add(id);
        this.saveKeepList();
      } else {
        this.selectedSet.delete(id);
      }
      this.render();
    }

    async toggleKeep(id) {
      if (this.keepSet.has(id)) {
        this.keepSet.delete(id);
      } else {
        this.keepSet.add(id);
        this.selectedSet.delete(id);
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
        this.selectedSet.delete(id);
        await this.saveKeepList();
        this.setStatus(`Unsubscribed from ${item.name}.`);
      } else {
        this.setStatus(`Failed for ${item.name}: ${res.error || 'Unknown error'}`);
      }
      this.render();
    }

    getSelectedSubscribed() {
      return this.items.filter((i) => i.subscribed && this.selectedSet.has(i.id));
    }

    promptBatchUnsubscribe() {
      if (this.isBatchRunning || this.isScanning) return;
      const targets = this.getSelectedSubscribed();
      if (targets.length === 0) {
        this.setStatus('Select one or more channels first (or click "Select Non-Kept").');
        return;
      }
      this.confirmingBatch = true;
      this.els.confirmText.innerHTML =
        `<strong>Confirm Unsubscribe:</strong> Unsubscribe from the <strong>${targets.length}</strong> ` +
        `selected ${this.provider.itemLabelPlural}? You can pause or stop at any time.`;
      this.els.confirmBanner.classList.remove('hidden');
    }

    async runBatchUnsubscribe() {
      const targets = this.getSelectedSubscribed();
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
          this.selectedSet.delete(item.id);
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
      const selected = this.items.filter((i) => i.subscribed && this.selectedSet.has(i.id)).length;
      const kept = this.items.filter((i) => i.subscribed && this.keepSet.has(i.id)).length;
      const unsub = this.items.filter((i) => !i.subscribed).length;

      this.els.statTotal.textContent = String(total);
      this.els.statSelected.textContent = String(selected);
      this.els.statKept.textContent = String(kept);
      this.els.statUnsub.textContent = String(unsub);

      this.els.batchBtn.textContent = `Unsubscribe Selected (${selected})`;
      this.els.batchBtn.disabled = this.isBatchRunning || this.isScanning || selected === 0;
      this.els.refreshBtn.disabled = this.isBatchRunning || this.isScanning;
      this.els.selectNonKeptBtn.disabled = this.isBatchRunning;
      this.els.selectVisibleBtn.disabled = this.isBatchRunning;
      this.els.clearSelectBtn.disabled = this.isBatchRunning || selected === 0;
    }

    getFilteredItems() {
      return this.items.filter((item) => {
        const isKept = this.keepSet.has(item.id);
        const isSelected = this.selectedSet.has(item.id);
        if (this.filter === 'selected' && !(item.subscribed && isSelected)) return false;
        if (this.filter === 'kept' && !(item.subscribed && isKept)) return false;
        if (this.filter === 'unmarked' && !(item.subscribed && !isKept && !isSelected)) return false;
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
          const isSelected = this.selectedSet.has(item.id);
          const isBusy = this.busyIds.has(item.id);
          const classes = ['mu-item'];
          if (item.subscribed && isKept) classes.push('kept');
          if (item.subscribed && isSelected) classes.push('selected');
          if (!item.subscribed) classes.push('unsubscribed');

          const avatarHtml = item.avatar
            ? `<img class="mu-avatar" src="${this.escapeHtml(item.avatar)}" alt="" loading="lazy" />`
            : `<div class="mu-avatar"></div>`;

          const checkboxHtml = `
            <input
              type="checkbox"
              class="mu-checkbox"
              data-id="${this.escapeHtml(item.id)}"
              title="Select to unsubscribe"
              ${isSelected ? 'checked' : ''}
              ${!item.subscribed || this.isBatchRunning ? 'disabled' : ''}
            />
          `;

          const actionsHtml = item.subscribed
            ? `
              <button class="mu-keep-btn ${isKept ? 'active' : ''}" data-id="${this.escapeHtml(item.id)}" ${this.isBatchRunning ? 'disabled' : ''}>
                ${isKept ? '✓ Keeping' : 'Keep'}
              </button>
              <button class="mu-unsub-btn" data-id="${this.escapeHtml(item.id)}" title="Immediately unsubscribe from this channel" ${isBusy || this.isBatchRunning ? 'disabled' : ''}>
                ${isBusy ? '...' : 'Unsubscribe'}
              </button>
            `
            : `<span style="font-size:12px; color:#94a3b8; font-weight:600; padding:0 6px;">Unsubscribed</span>`;

          return `
            <div class="${classes.join(' ')}">
              ${checkboxHtml}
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
