(() => {
  if (globalThis.__BFT_CONTENT_PIP_HOST) return;

  const { DEFAULT_SETTINGS, MSG } = globalThis.__BFT_CONSTANTS;

  function createPipHost({ getTabState, sendMessage, onSync, onError, onParkedError }) {
    let pipWindow = null;
    let pipShell = null;
    let silentPipClose = false;

    function closePipWindow({ silent = false } = {}) {
      if (!pipWindow || pipWindow.closed) {
        pipWindow = null;
        pipShell = null;
        return;
      }
      silentPipClose = silent;
      pipWindow.close();
    }

    function removeTabFromLocalPip(tabId) {
      if (!pipShell) return;
      const remaining = pipShell.removeTab(tabId);
      if (remaining === 0) {
        closePipWindow({ silent: true });
      }
    }

    async function openPipOnThisTab() {
      const tabState = getTabState();
      if (!('documentPictureInPicture' in window)) {
        onError('Document PiP API is not available in this browser.');
        return;
      }

      if (pipWindow && !pipWindow.closed) {
        pipWindow.focus();
        return;
      }

      const width = Math.max(280, Number(tabState.settings.width) || DEFAULT_SETTINGS.width);
      const height = Math.max(240, Number(tabState.settings.height) || DEFAULT_SETTINGS.height);

      let win;
      try {
        win = await window.documentPictureInPicture.requestWindow({
          width,
          height,
          disallowReturnToOpener: true,
        });
      } catch (err) {
        onError(`PiP failed (${err?.name || 'Error'}): ${err?.message || 'Blocked by browser'}`);
        return;
      }

      if (!win || win.closed) {
        onError('PiP window closed immediately by browser. Try launching from the Controller window.');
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
          await onSync();
        },
        onNavigateHistory: async (tabId, delta) => {
          const res = await sendMessage({ type: MSG.PIP_NAVIGATE_HISTORY, tabId, delta });
          return res || { ok: false, fallback: true };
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
            onParkedError(res.error);
          }
          await onSync();
        },
        onDockTab: async (tabId) => {
          removeTabFromLocalPip(tabId);
          await sendMessage({ type: MSG.DOCK_TAB, tabId, notifyHost: false });
          await onSync();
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
          await onSync();
          if (elapsed < 800) {
            onError('PiP window closed immediately by browser. Try launching from the Controller window.');
          }
        }
      });

      const res = await sendMessage({ type: MSG.REGISTER_PIP_HOST });

      // Guard against immediate browser teardown while REGISTER_PIP_HOST was awaiting.
      if (!win || win.closed) {
        pipWindow = null;
        pipShell = null;
        await sendMessage({ type: MSG.PIP_SESSION_ENDED });
        await onSync();
        return;
      }

      if (res?.ok && res.tab) {
        pipShell.addTab(res.tab, { focus: true });
      } else {
        closePipWindow({ silent: true });
        if (res?.error) onError(res.error);
      }
      await onSync();
    }

    return {
      isOpen: () => Boolean(pipWindow && !pipWindow.closed && pipShell),
      openPipOnThisTab,
      closePipWindow,
      removeTabFromLocalPip,
      addTab(tab) {
        if (!pipWindow || pipWindow.closed || !pipShell || !tab) {
          return { ok: false, reason: 'no-active-pip-window' };
        }
        pipShell.addTab(tab, { focus: true });
        pipWindow.focus();
        return { ok: true };
      },
      focusTab(tabId) {
        if (pipWindow && !pipWindow.closed) {
          if (tabId && pipShell) pipShell.focusTab(tabId);
          pipWindow.focus();
        }
      },
      updateSettings(settings) {
        pipShell?.updateSettings(settings);
      },
      updateHistoryState(state) {
        pipShell?.updateHistoryState(state);
      },
      navigateHistory(delta, tabId, options) {
        return pipShell?.navigateHistory(delta, tabId, options);
      },
    };
  }

  globalThis.__BFT_CONTENT_PIP_HOST = {
    createPipHost,
  };
})();
