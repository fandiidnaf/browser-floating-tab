(() => {
  if (window.__BFT_CONTROLLER_LOADED__) return;
  window.__BFT_CONTROLLER_LOADED__ = true;

  const MSG = {
    SAVE_SETTINGS: 'BFT_SAVE_SETTINGS',
    POP_OUT_POPUP: 'BFT_POP_OUT_POPUP',
    REGISTER_PIP_HOST: 'BFT_REGISTER_PIP_HOST',
    JOIN_EXISTING_PIP: 'BFT_JOIN_EXISTING_PIP',
    LIST_AVAILABLE_TABS: 'BFT_LIST_AVAILABLE_TABS',
    PIP_SESSION_ENDED: 'BFT_PIP_SESSION_ENDED',
    UNPIN_TO_POPUP: 'BFT_UNPIN_TO_POPUP',
    DOCK_TAB: 'BFT_DOCK_TAB',
    GET_MY_TAB_INFO: 'BFT_GET_MY_TAB_INFO',
    ADD_TAB_TO_PIP: 'BFT_ADD_TAB_TO_PIP',
    REMOVE_TAB_FROM_PIP: 'BFT_REMOVE_TAB_FROM_PIP',
    CLOSE_PIP_SESSION: 'BFT_CLOSE_PIP_SESSION',
    FOCUS_PIP_WINDOW: 'BFT_FOCUS_PIP_WINDOW',
    UPDATE_PIP_SETTINGS: 'BFT_UPDATE_PIP_SETTINGS',
    HIGHLIGHT_EDGE_TRIGGER: 'BFT_HIGHLIGHT_EDGE_TRIGGER',
    REFRESH_CONTENT_UI: 'BFT_REFRESH_CONTENT_UI',
  };

  let myTabId = null;
  let tabState = {
    entry: null,
    pipSessionActive: false,
    isPipHost: false,
    pipTabCount: 0,
    settings: {
      width: 480,
      height: 640,
      pipOpacity: 1,
      pipTabLayout: 'horizontal',
      edgeHandleEnabled: true,
      edgeHandleY: 42,
      disabledHosts: [],
    },
  };

  let pipWindow = null;
  let pipShell = null;
  let silentPipClose = false;

  let shadowHost = null;
  let shadowRoot = null;
  let savedRootPaddingTop = null;

  function applyPopupTopOffset(enabled) {
    const root = document.documentElement;
    if (!root) return;
    if (enabled) {
      if (savedRootPaddingTop === null) {
        savedRootPaddingTop = root.style.paddingTop || '';
      }
      root.style.paddingTop = '32px';
    } else if (savedRootPaddingTop !== null) {
      root.style.paddingTop = savedRootPaddingTop;
      savedRootPaddingTop = null;
    }
  }

  function sendMessage(payload) {
    return chrome.runtime.sendMessage(payload).catch(() => null);
  }

  function getHostname(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }

  function ensureShadowRoot() {
    if (shadowRoot && document.documentElement.contains(shadowHost)) {
      return shadowRoot;
    }

    shadowHost = document.createElement('div');
    shadowHost.id = 'bft-shadow-host';
    shadowHost.style.all = 'initial';
    shadowRoot = shadowHost.attachShadow({ mode: 'open' });

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('src/content/tab-controller.css');
    shadowRoot.appendChild(link);

    const mount = document.createElement('div');
    mount.id = 'bft-ui-mount';
    shadowRoot.appendChild(mount);

    (document.body || document.documentElement).appendChild(shadowHost);
    return shadowRoot;
  }

  function getMount() {
    return ensureShadowRoot().getElementById('bft-ui-mount');
  }

  function clearHostUi() {
    applyPopupTopOffset(false);
    if (!shadowRoot) return;
    const mount = shadowRoot.getElementById('bft-ui-mount');
    if (mount) mount.innerHTML = '';
  }

  function removeTabFromLocalPip(tabId) {
    if (!pipShell) return;
    const remaining = pipShell.removeTab(tabId);
    if (remaining === 0) {
      closePipWindow({ silent: true });
    }
  }

  function closePipWindow({ silent = false } = {}) {
    if (!pipWindow || pipWindow.closed) {
      pipWindow = null;
      pipShell = null;
      return;
    }
    silentPipClose = silent;
    pipWindow.close();
  }

  function showEdgeError(message) {
    showEdgeDock({ expanded: true });
    const panel = shadowRoot?.querySelector('.bft-edge-panel');
    if (!panel) return;
    let errEl = shadowRoot.getElementById('bft-edge-err');
    if (!errEl) {
      errEl = document.createElement('span');
      errEl.id = 'bft-edge-err';
      errEl.className = 'bft-edge-err';
      panel.appendChild(errEl);
    }
    errEl.textContent = message;
  }

  async function openPipOnThisTab() {
    if (!('documentPictureInPicture' in window)) {
      showEdgeError('Document PiP API is not available in this browser.');
      return;
    }

    if (pipWindow && !pipWindow.closed) {
      pipWindow.focus();
      return;
    }

    const width = Math.max(280, Number(tabState.settings.width) || 480);
    const height = Math.max(240, Number(tabState.settings.height) || 640);

    let win;
    try {
      win = await window.documentPictureInPicture.requestWindow({
        width,
        height,
        disallowReturnToOpener: true,
      });
    } catch (err) {
      showEdgeError(`PiP failed (${err?.name || 'Error'}): ${err?.message || 'Blocked by browser'}`);
      return;
    }

    const openedAt = Date.now();
    pipWindow = win;
    silentPipClose = false;

    pipShell = window.__BFT_CREATE_PIP_SHELL(win, tabState.settings, {
      listAvailableTabs: async () => {
        const res = await sendMessage({ type: MSG.LIST_AVAILABLE_TABS });
        return res?.ok ? res.tabs : [];
      },
      onAddTab: async (tabId) => {
        const res = await sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId });
        if (res?.ok && res.tab) {
          pipShell?.addTab(res.tab, { focus: true });
        }
        await syncAndRender();
      },
      onMoveToPopup: async (tabId, lastUrl) => {
        const res = await sendMessage({
          type: MSG.UNPIN_TO_POPUP,
          tabId,
          lastUrl,
          notifyHost: false,
        });
        if (res?.ok) {
          removeTabFromLocalPip(tabId);
        } else if (res?.error) {
          alert(res.error);
        }
        await syncAndRender();
      },
      onDockTab: async (tabId) => {
        removeTabFromLocalPip(tabId);
        await sendMessage({ type: MSG.DOCK_TAB, tabId, notifyHost: false });
        await syncAndRender();
      },
      onSaveSettings: async (partial) => {
        tabState.settings = { ...tabState.settings, ...partial };
        await sendMessage({ type: MSG.SAVE_SETTINGS, settings: partial });
      },
    });

    let resizeTimer = null;
    win.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!win || win.closed) return;
        const w = win.outerWidth || win.innerWidth;
        const h = win.outerHeight || win.innerHeight;
        if (w >= 240 && h >= 200) {
          tabState.settings.width = w;
          tabState.settings.height = h;
          sendMessage({ type: MSG.SAVE_SETTINGS, settings: { width: w, height: h } });
        }
      }, 300);
    });

    win.addEventListener('pagehide', async () => {
      const wasSilent = silentPipClose;
      const elapsed = Date.now() - openedAt;
      silentPipClose = false;
      pipWindow = null;
      pipShell = null;

      if (!wasSilent) {
        await sendMessage({ type: MSG.PIP_SESSION_ENDED });
        await syncAndRender();
        if (elapsed < 800) {
          showEdgeError('PiP window closed immediately by browser. Try launching from the Controller window.');
        }
      }
    });

    const res = await sendMessage({ type: MSG.REGISTER_PIP_HOST });
    if (res?.ok && res.tab) {
      pipShell.addTab(res.tab, { focus: true });
    }
    await syncAndRender();
  }

  function showParkedOverlay(errorMessage = '') {
    applyPopupTopOffset(false);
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
            <button type="button" class="bft-btn" id="bft-to-popup-btn">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.5 2.5h4v4" />
                <path d="M13.5 2.5L7.5 8.5" />
                <path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9" />
              </svg>
              <span>Move to Popup</span>
            </button>
          </div>
          ${errorMessage ? `<div class="bft-error-note">${errorMessage}</div>` : ''}
        </div>
      </div>
    `;

    mount.querySelector('#bft-dock-btn')?.addEventListener('click', async () => {
      await sendMessage({ type: MSG.DOCK_TAB, tabId: myTabId });
      await syncAndRender();
    });

    mount.querySelector('#bft-to-popup-btn')?.addEventListener('click', async () => {
      const res = await sendMessage({ type: MSG.UNPIN_TO_POPUP, tabId: myTabId });
      if (res && !res.ok && res.error) {
        showParkedOverlay(res.error);
      }
    });
  }

  function showPopupBar() {
    applyPopupTopOffset(true);
    const mount = getMount();
    const pinText = tabState.pipSessionActive ? 'Add to PiP' : 'Pin to PiP';
    mount.innerHTML = `
      <div class="bft-popup-bar" role="toolbar" aria-label="Floating popup window controls">
        <div class="bft-popup-bar-label">
          <span class="bft-popup-bar-dot" aria-hidden="true"></span>
          <span>Popup Window</span>
        </div>
        <div class="bft-popup-bar-actions">
          <button type="button" class="bft-btn bft-btn-primary" id="bft-pill-pin" title="${tabState.pipSessionActive ? 'Add to active Always-on-Top PiP' : 'Switch to Always-on-Top PiP'}">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <rect x="7.5" y="7" width="5" height="4.5" rx="1" fill="currentColor" stroke="none" />
            </svg>
            <span>${pinText}</span>
          </button>
          <button type="button" class="bft-btn" id="bft-pill-dock" title="Return tab to main window">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 12.5h10" />
              <path d="M8 2.5v7" />
              <path d="M5 6.5l3 3 3-3" />
            </svg>
            <span>Dock</span>
          </button>

        </div>
      </div>
    `;

    mount.querySelector('#bft-pill-pin')?.addEventListener('click', async () => {
      if (tabState.pipSessionActive && (!pipWindow || pipWindow.closed)) {
        const res = await sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: myTabId });
        if (!res?.ok) {
          tabState.pipSessionActive = false;
          await syncAndRender();
        }
        return;
      }

      openPipOnThisTab();
    });

    mount.querySelector('#bft-pill-dock')?.addEventListener('click', async () => {
      await sendMessage({ type: MSG.DOCK_TAB, tabId: myTabId });
    });

    mount.querySelector('#bft-pill-hide')?.addEventListener('click', () => {
      clearHostUi();
    });
  }

  function showEdgeDock({ expanded = false } = {}) {
    applyPopupTopOffset(false);
    const host = getHostname(window.location.href);
    const disabledHosts = tabState.settings.disabledHosts || [];
    const isHostingOtherTabs = tabState.isPipHost && tabState.pipTabCount > 0;

    if (!isHostingOtherTabs && (!tabState.settings.edgeHandleEnabled || disabledHosts.includes(host))) {
      clearHostUi();
      return;
    }

    const mount = getMount();
    const yPct = Math.min(85, Math.max(10, Number(tabState.settings.edgeHandleY) || 42));
    const pinLabel = tabState.pipSessionActive ? 'Add to PiP' : 'Pin';

    mount.innerHTML = `
      <div class="bft-edge-dock ${expanded ? 'expanded' : ''} ${isHostingOtherTabs ? 'hosting' : ''}" id="bft-edge-dock" style="top: ${yPct}%;">
        <div class="bft-edge-handle" title="Browser Floating Tab — Hover for 1-click Pin / Pop Out"></div>
        <div class="bft-edge-panel">
          <span class="bft-drag-grip" id="bft-drag-grip" title="Drag vertically to reposition">
            <svg viewBox="0 0 16 16" fill="currentColor" stroke="none" aria-hidden="true">
              <circle cx="5.5" cy="4" r="1.1"/><circle cx="10.5" cy="4" r="1.1"/>
              <circle cx="5.5" cy="8" r="1.1"/><circle cx="10.5" cy="8" r="1.1"/>
              <circle cx="5.5" cy="12" r="1.1"/><circle cx="10.5" cy="12" r="1.1"/>
            </svg>
          </span>
          ${isHostingOtherTabs ? `<span class="bft-host-tag">Hosting ${tabState.pipTabCount} PiP</span>` : ''}
          <button type="button" class="bft-btn bft-btn-primary" id="bft-edge-pin" title="${tabState.pipSessionActive ? 'Add this tab to active Always-on-Top PiP' : 'Open 1-click Always-on-Top PiP'}">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <rect x="7.5" y="7" width="5" height="4.5" rx="1" fill="currentColor" stroke="none" />
            </svg>
            <span>${pinLabel}</span>
          </button>
          <button type="button" class="bft-btn" id="bft-edge-popup" title="Pop out as standalone Popup window">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9.5 2.5h4v4" />
              <path d="M13.5 2.5L7.5 8.5" />
              <path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9" />
            </svg>
            <span>Popup</span>
          </button>
          <button type="button" class="bft-pill-close" id="bft-edge-disable" title="Hide handle on ${host || 'this site'}" aria-label="Hide handle on this site">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </div>
    `;

    const dockEl = mount.querySelector('#bft-edge-dock');
    const handleEl = mount.querySelector('.bft-edge-handle');
    const gripEl = mount.querySelector('#bft-drag-grip');

    handleEl?.addEventListener('click', () => {
      dockEl?.classList.toggle('expanded');
    });

    gripEl?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      gripEl.setPointerCapture(e.pointerId);
      dockEl.classList.add('expanded');

      const onMove = (ev) => {
        const pct = Math.min(85, Math.max(10, Math.round((ev.clientY / window.innerHeight) * 100)));
        dockEl.style.top = `${pct}%`;
        tabState.settings.edgeHandleY = pct;
      };

      const onUp = () => {
        gripEl.removeEventListener('pointermove', onMove);
        gripEl.removeEventListener('pointerup', onUp);
        dockEl.classList.remove('expanded');
        sendMessage({ type: MSG.SAVE_SETTINGS, settings: { edgeHandleY: tabState.settings.edgeHandleY } });
      };

      gripEl.addEventListener('pointermove', onMove);
      gripEl.addEventListener('pointerup', onUp);
    });

    mount.querySelector('#bft-edge-pin')?.addEventListener('click', async () => {
      if (tabState.pipSessionActive && (!pipWindow || pipWindow.closed)) {
        const res = await sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: myTabId });
        if (!res?.ok) {
          tabState.pipSessionActive = false;
          await syncAndRender();
          showEdgeError(res?.error || 'Previous PiP session ended. Click Pin again.');
        }
        return;
      }

      openPipOnThisTab();
    });

    mount.querySelector('#bft-edge-popup')?.addEventListener('click', async () => {
      await sendMessage({ type: MSG.POP_OUT_POPUP, tabId: myTabId });
    });

    mount.querySelector('#bft-edge-disable')?.addEventListener('click', async () => {
      if (!host) {
        clearHostUi();
        return;
      }
      const updated = Array.from(new Set([...(tabState.settings.disabledHosts || []), host]));
      tabState.settings.disabledHosts = updated;
      await sendMessage({ type: MSG.SAVE_SETTINGS, settings: { disabledHosts: updated } });
      clearHostUi();
    });
  }

  function renderCurrentState() {
    if (tabState.entry?.mode === 'pip') {
      showParkedOverlay();
    } else if (tabState.entry?.mode === 'popup') {
      showPopupBar();
    } else {
      showEdgeDock();
    }
  }

  async function syncAndRender() {
    const res = await sendMessage({ type: MSG.GET_MY_TAB_INFO });
    if (!res?.ok) return;
    myTabId = res.tabId;
    tabState = {
      entry: res.entry || null,
      pipSessionActive: Boolean(res.pipSessionActive),
      isPipHost: Boolean(res.isPipHost),
      pipTabCount: Number(res.pipTabCount) || 0,
      settings: { ...tabState.settings, ...(res.settings || {}) },
    };
    renderCurrentState();
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    (async () => {
      switch (msg?.type) {
        case MSG.REFRESH_CONTENT_UI:
          if (msg.settings) {
            tabState.settings = { ...tabState.settings, ...msg.settings };
          }
          await syncAndRender();
          return { ok: true };

        case MSG.HIGHLIGHT_EDGE_TRIGGER: {
          await syncAndRender();
          showEdgeDock({ expanded: true });
          setTimeout(() => {
            const dock = shadowRoot?.getElementById('bft-edge-dock');
            dock?.classList.remove('expanded');
          }, 3500);
          return { ok: true };
        }

        case MSG.ADD_TAB_TO_PIP: {
          if (pipWindow && !pipWindow.closed && pipShell && msg.tab) {
            pipShell.addTab(msg.tab, { focus: true });
            pipWindow.focus();
          }
          return { ok: true };
        }

        case MSG.REMOVE_TAB_FROM_PIP: {
          if (msg.tabId) {
            removeTabFromLocalPip(msg.tabId);
          }
          return { ok: true };
        }

        case MSG.FOCUS_PIP_WINDOW: {
          if (pipWindow && !pipWindow.closed) {
            if (msg.tabId && pipShell) pipShell.focusTab(msg.tabId);
            pipWindow.focus();
          }
          return { ok: true };
        }

        case MSG.UPDATE_PIP_SETTINGS: {
          if (msg.settings) {
            tabState.settings = { ...tabState.settings, ...msg.settings };
            pipShell?.updateSettings(msg.settings);
          }
          return { ok: true };
        }

        case MSG.CLOSE_PIP_SESSION: {
          closePipWindow({ silent: Boolean(msg.silent) });
          await syncAndRender();
          return { ok: true };
        }

        default:
          return { ok: false };
      }
    })().then(sendResponse);

    return true;
  });

  syncAndRender();
})();
