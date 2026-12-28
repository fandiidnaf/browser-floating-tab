(() => {
  if (globalThis.__BFT_CONTENT_OVERLAYS) return;

  const { getHostname } = globalThis.__BFT_DOM_UTILS;
  const { getMount, setCleanup, setPopupTopOffset } = globalThis.__BFT_SHADOW_UI;

  const POPUP_COLLAPSED_KEY = '__bft_popup_bar_collapsed';

  function readPopupCollapsed() {
    try {
      return sessionStorage.getItem(POPUP_COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  function writePopupCollapsed(collapsed) {
    try {
      sessionStorage.setItem(POPUP_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {}
  }

  function getPopupHistoryFlags() {
    try {
      const nav = window.navigation;
      if (nav && typeof nav.canGoBack === 'boolean' && typeof nav.canGoForward === 'boolean') {
        return { canGoBack: nav.canGoBack, canGoForward: nav.canGoForward };
      }
    } catch {}
    // When Navigation API is unavailable, keep Back/Forward clickable.
    return { canGoBack: true, canGoForward: true };
  }

  function showParkedOverlay({ errorMessage = '', onDock, onSwitchMode }) {
    setCleanup(null);
    setPopupTopOffset(false);
    const mount = getMount();

    mount.innerHTML = `
      <div class="bft-parked-backdrop">
        <div class="bft-parked-panel" role="dialog" aria-label="Pinned tab status">
          <div class="bft-status-row">
            <span class="bft-status-dot" aria-hidden="true"></span>
            <span>Pinned in Always-on-Top PiP</span>
          </div>
          <h2>This tab is floating</h2>
          <p>The page is active inside the Always-on-Top PiP container. Audio on this tab is muted to avoid duplicate playback.</p>
          <div class="bft-actions">
            <button type="button" class="bft-btn bft-btn-primary" id="bft-dock-btn">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 12.5h10" />
                <path d="M8 2.5v7" />
                <path d="M5 6.5l3 3 3-3" />
              </svg>
              <span>Dock to Tab</span>
            </button>
            <button type="button" class="bft-btn" id="bft-switch-btn">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.5 2.5h4v4" />
                <path d="M13.5 2.5L7.5 8.5" />
                <path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9" />
              </svg>
              <span>Move to Popup</span>
            </button>
          </div>
          <div class="bft-error-note" id="bft-parked-err" style="display:none;"></div>
        </div>
      </div>
    `;

    const errEl = mount.querySelector('#bft-parked-err');
    if (errorMessage && errEl) {
      errEl.textContent = errorMessage;
      errEl.style.display = 'block';
    }

    mount.querySelector('#bft-dock-btn')?.addEventListener('click', () => onDock?.());
    mount.querySelector('#bft-switch-btn')?.addEventListener('click', () => onSwitchMode?.());
  }

  function showPopupTopBar({ pipSessionActive = false, onToPip, onDock } = {}) {
    setCleanup(null);
    const mount = getMount();
    const collapsed = readPopupCollapsed();

    if (collapsed) {
      setPopupTopOffset(false);
      mount.innerHTML = `
        <button type="button" class="bft-popup-restore-chip" id="bft-popup-restore" title="Show floating popup controls" aria-label="Show floating popup controls">
          <span class="bft-popup-bar-dot" aria-hidden="true"></span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4.5 6.5l3.5 3.5 3.5-3.5" />
          </svg>
        </button>
      `;

      mount.querySelector('#bft-popup-restore')?.addEventListener('click', () => {
        writePopupCollapsed(false);
        showPopupTopBar({ pipSessionActive, onToPip, onDock });
      });
      return;
    }

    setPopupTopOffset(true);
    const host = getHostname(window.location.href) || 'Popup';
    const pinLabel = pipSessionActive ? 'Add to PiP' : 'To PiP';

    mount.innerHTML = `
      <div class="bft-popup-bar" role="toolbar" aria-label="Floating popup window controls">
        <div class="bft-popup-bar-left">
          <div class="bft-popup-nav">
            <button type="button" class="bft-popup-icon-btn" id="bft-popup-back" title="Back (Cmd+[ or Alt+Left)" aria-label="Go back">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M10 3.5L5.5 8l4.5 4.5" />
              </svg>
            </button>
            <button type="button" class="bft-popup-icon-btn" id="bft-popup-forward" title="Forward (Cmd+] or Alt+Right)" aria-label="Go forward">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6 3.5L10.5 8 6 12.5" />
              </svg>
            </button>
            <button type="button" class="bft-popup-icon-btn" id="bft-popup-reload" title="Reload page" aria-label="Reload page">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65" />
                <path d="M13.5 2.5v2.75h-2.75" />
              </svg>
            </button>
          </div>
          <div class="bft-popup-host" id="bft-popup-host" title="${host}">
            <span class="bft-popup-bar-dot" aria-hidden="true"></span>
            <span class="bft-popup-host-text">${host}</span>
          </div>
        </div>
        <div class="bft-popup-bar-actions">
          <button type="button" class="bft-btn bft-btn-primary" id="bft-popup-pip" title="${pipSessionActive ? 'Add to active Always-on-Top PiP' : 'Switch to Always-on-Top PiP'}">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <rect x="7.5" y="7" width="5" height="4.5" rx="1" fill="currentColor" stroke="none" />
            </svg>
            <span>${pinLabel}</span>
          </button>
          <button type="button" class="bft-btn" id="bft-popup-dock" title="Return tab to main browser window">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 12.5h10" />
              <path d="M8 2.5v7" />
              <path d="M5 6.5l3 3 3-3" />
            </svg>
            <span>Dock</span>
          </button>
          <button type="button" class="bft-pill-close" id="bft-popup-collapse" title="Collapse top bar" aria-label="Collapse top bar">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </div>
    `;

    const btnBack = mount.querySelector('#bft-popup-back');
    const btnForward = mount.querySelector('#bft-popup-forward');
    const hostTextEl = mount.querySelector('.bft-popup-host-text');
    const hostWrapEl = mount.querySelector('#bft-popup-host');

    function syncPopupNav() {
      const { canGoBack, canGoForward } = getPopupHistoryFlags();
      if (btnBack) btnBack.disabled = !canGoBack;
      if (btnForward) btnForward.disabled = !canGoForward;
      const currentHost = getHostname(window.location.href) || 'Popup';
      if (hostTextEl) hostTextEl.textContent = currentHost;
      if (hostWrapEl) hostWrapEl.title = currentHost;
    }

    syncPopupNav();

    btnBack?.addEventListener('click', () => {
      try {
        window.history.back();
      } catch {}
    });

    btnForward?.addEventListener('click', () => {
      try {
        window.history.forward();
      } catch {}
    });

    mount.querySelector('#bft-popup-reload')?.addEventListener('click', () => {
      try {
        window.location.reload();
      } catch {}
    });

    mount.querySelector('#bft-popup-pip')?.addEventListener('click', () => onToPip?.());
    mount.querySelector('#bft-popup-dock')?.addEventListener('click', () => onDock?.());

    mount.querySelector('#bft-popup-collapse')?.addEventListener('click', () => {
      writePopupCollapsed(true);
      showPopupTopBar({ pipSessionActive, onToPip, onDock });
    });

    window.addEventListener('popstate', syncPopupNav);
    window.addEventListener('hashchange', syncPopupNav);
    const nav = window.navigation;
    nav?.addEventListener?.('currententrychange', syncPopupNav);

    setCleanup(() => {
      window.removeEventListener('popstate', syncPopupNav);
      window.removeEventListener('hashchange', syncPopupNav);
      nav?.removeEventListener?.('currententrychange', syncPopupNav);
    });
  }

  globalThis.__BFT_CONTENT_OVERLAYS = {
    showParkedOverlay,
    showPopupTopBar,
  };
})();