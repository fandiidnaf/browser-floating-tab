(() => {
  if (window.__BFT_CONTROLLER_LOADED__) return;
  window.__BFT_CONTROLLER_LOADED__ = true;

  const { DEFAULT_SETTINGS, MSG } = globalThis.__BFT_CONSTANTS;
  const { getShadowRoot } = globalThis.__BFT_SHADOW_UI;
  const { showEdgeDock, showEdgeError } = globalThis.__BFT_EDGE_DOCK;
  const { showParkedOverlay, showPopupTopBar } = globalThis.__BFT_CONTENT_OVERLAYS;
  const { createPipHost } = globalThis.__BFT_CONTENT_PIP_HOST;

  let myTabId = null;
  let tabState = {
    entry: null,
    pipSessionActive: false,
    isPipHost: false,
    pipTabCount: 0,
    settings: { ...DEFAULT_SETTINGS },
  };

  function sendMessage(payload) {
    return chrome.runtime.sendMessage(payload).catch(() => null);
  }

  const pipHost = createPipHost({
    getTabState: () => tabState,
    sendMessage,
    onSync: () => syncAndRender(),
    onError: (msg) => showEdgeError(tabState, msg, edgeCallbacks),
    onParkedError: (msg) =>
      showParkedOverlay({
        errorMessage: msg,
        onDock: handleDock,
        onSwitchMode: handleMoveToPopup,
      }),
  });

  async function handlePinAction() {
    if (tabState.pipSessionActive && !pipHost.isOpen()) {
      const res = await sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: myTabId });
      if (!res?.ok) {
        tabState.pipSessionActive = false;
        await syncAndRender();
        showEdgeError(
          tabState,
          res?.error || 'Previous PiP session ended. Click Pin again.',
          edgeCallbacks
        );
      }
      return;
    }

    pipHost.openPipOnThisTab();
  }

  async function handlePopupAction() {
    await sendMessage({ type: MSG.POP_OUT_POPUP, tabId: myTabId });
  }

  async function handleDock() {
    await sendMessage({ type: MSG.DOCK_TAB, tabId: myTabId });
    await syncAndRender();
  }

  async function handleMoveToPopup() {
    const res = await sendMessage({ type: MSG.UNPIN_TO_POPUP, tabId: myTabId });
    if (res && !res.ok && res.error) {
      showParkedOverlay({
        errorMessage: res.error,
        onDock: handleDock,
        onSwitchMode: handleMoveToPopup,
      });
    }
  }

  const edgeCallbacks = {
    sendMessage,
    onPinClick: handlePinAction,
    onPopupClick: handlePopupAction,
  };

  function renderCurrentState() {
    const mode = tabState.entry?.mode;
    if (mode === 'pip') {
      showParkedOverlay({
        onDock: handleDock,
        onSwitchMode: handleMoveToPopup,
      });
    } else if (mode === 'popup') {
      showPopupTopBar({
        pipSessionActive: tabState.pipSessionActive,
        onToPip: handlePinAction,
        onDock: handleDock,
      });
    } else {
      showEdgeDock(tabState, {}, edgeCallbacks);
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
          showEdgeDock(tabState, { expanded: true }, edgeCallbacks);
          setTimeout(() => {
            const dock = getShadowRoot()?.getElementById('bft-edge-dock');
            dock?.classList.remove('expanded');
          }, 3500);
          return { ok: true };
        }

        case MSG.PING_PIP_WINDOW:
          return { ok: true, alive: pipHost.isOpen() };

        case MSG.ADD_TAB_TO_PIP:
          return pipHost.addTab(msg.tab);

        case MSG.REMOVE_TAB_FROM_PIP:
          if (msg.tabId) pipHost.removeTabFromLocalPip(msg.tabId);
          return { ok: true };

        case MSG.FOCUS_PIP_WINDOW:
          pipHost.focusTab(msg.tabId);
          return { ok: true };

        case MSG.UPDATE_PIP_SETTINGS:
          if (msg.settings) {
            tabState.settings = { ...tabState.settings, ...msg.settings };
            pipHost.updateSettings(msg.settings);
          }
          return { ok: true };

        case MSG.FRAME_HISTORY_STATE:
          pipHost.updateHistoryState({
            tabId: msg.openerTabId,
            url: msg.url,
            title: msg.title,
            navType: msg.navType,
            canGoBack: msg.canGoBack,
            canGoForward: msg.canGoForward,
          });
          return { ok: true };

        case MSG.PIP_HOST_NAVIGATE_HISTORY:
          pipHost.navigateHistory(msg.delta === 1 ? 1 : -1, msg.openerTabId, { skipRemote: true });
          return { ok: true };

        case MSG.CLOSE_PIP_SESSION:
          pipHost.closePipWindow({ silent: Boolean(msg.silent) });
          await syncAndRender();
          return { ok: true };

        default:
          return { ok: false };
      }
    })().then(sendResponse);

    return true;
  });

  syncAndRender();
})();
