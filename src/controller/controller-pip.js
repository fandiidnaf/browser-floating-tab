import { DEFAULT_SETTINGS, MSG } from '../shared/constants.js';

const { isHttpUrl } = globalThis.__BFT_DOM_UTILS;

export function createControllerPipManager({ onStateSync, onSettingsPersist, onNotice }) {
  let pipWindow = null;
  let pipShell = null;
  let silentPipClose = false;
  let launchingPip = false;

  function closeLocalPip({ silent = false } = {}) {
    if (!pipWindow || pipWindow.closed) {
      pipWindow = null;
      pipShell = null;
      return;
    }
    silentPipClose = silent;
    pipWindow.close();
  }

  function removeLocalPipTab(tabId) {
    if (!pipShell) return;
    const remaining = pipShell.removeTab(tabId);
    if (remaining === 0) {
      closeLocalPip({ silent: true });
    }
  }

  async function pinTabFromController(targetTab, currentState, cachedSettings) {
    if (!targetTab?.id || !isHttpUrl(targetTab.url)) {
      onNotice('Only http/https web pages can be pinned inside PiP.');
      return;
    }

    if (currentState?.pipSessionActive) {
      if (pipWindow && !pipWindow.closed && pipShell) {
        const res = await chrome.runtime.sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: targetTab.id });
        if (res?.ok && res.tab) {
          pipShell.addTab(res.tab, { focus: true });
          pipWindow.focus();
          await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER });
          await onStateSync();
          return;
        }
        if (res?.error) onNotice(res.error);
        await onStateSync();
        return;
      }

      const res = await chrome.runtime.sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: targetTab.id });
      if (res?.ok) {
        await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER });
        await onStateSync();
        return;
      }
      if (res?.staleCleared) {
        onNotice('Previous PiP window was closed. Click Pin to PiP again.');
        await onStateSync();
        return;
      }
      if (res?.error) {
        onNotice(res.error);
        await onStateSync();
        return;
      }
    }

    if (!('documentPictureInPicture' in window)) {
      onNotice('Document Picture-in-Picture API is not supported in this browser.');
      return;
    }

    const width = Math.max(280, Number(cachedSettings.width) || DEFAULT_SETTINGS.width);
    const height = Math.max(240, Number(cachedSettings.height) || DEFAULT_SETTINGS.height);

    let win;
    launchingPip = true;
    try {
      // Synchronously triggered inside controller window click handler -> works in 1 click.
      win = await window.documentPictureInPicture.requestWindow({
        width,
        height,
        disallowReturnToOpener: true,
      });
    } catch (err) {
      onNotice(`Unable to open PiP: ${err?.message || err?.name || 'Blocked by browser'}`);
      return;
    } finally {
      launchingPip = false;
    }

    if (!win || win.closed) {
      onNotice('PiP window closed immediately before initialization.');
      return;
    }

    pipWindow = win;
    silentPipClose = false;

    pipShell = window.__BFT_CREATE_PIP_SHELL(win, cachedSettings, {
      listAvailableTabs: async () => {
        const res = await chrome.runtime.sendMessage({ type: MSG.LIST_AVAILABLE_TABS });
        return res?.ok ? res.tabs : [];
      },
      onAddTab: async (tabId) => {
        const res = await chrome.runtime.sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId });
        if (res?.ok && res.tab) {
          pipShell?.addTab(res.tab, { focus: true });
        }
        await onStateSync();
      },
      onNavigateHistory: async (tabId, delta) => {
        return chrome.runtime
          .sendMessage({ type: MSG.PIP_NAVIGATE_HISTORY, tabId, delta })
          .catch(() => ({ ok: false, fallback: true }));
      },
      onMoveToPopup: async (tabId, lastUrl) => {
        removeLocalPipTab(tabId);
        const res = await chrome.runtime.sendMessage({
          type: MSG.UNPIN_TO_POPUP,
          tabId,
          lastUrl,
          notifyHost: false,
        });
        if (res && !res.ok && res.error) onNotice(res.error);
        await onStateSync();
      },
      onDockTab: async (tabId) => {
        removeLocalPipTab(tabId);
        await chrome.runtime.sendMessage({ type: MSG.DOCK_TAB, tabId, notifyHost: false });
        await onStateSync();
      },
      onSaveSettings: async (partial) => {
        await onSettingsPersist(partial);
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
          onSettingsPersist({ width: w, height: h });
        }
      }, 300);
    });

    win.addEventListener('pagehide', async () => {
      const wasSilent = silentPipClose;
      silentPipClose = false;
      pipWindow = null;
      pipShell = null;

      if (!wasSilent) {
        await chrome.runtime.sendMessage({ type: MSG.PIP_SESSION_ENDED }).catch(() => {});
        await onStateSync();
      }
    });

    const res = await chrome.runtime.sendMessage({
      type: MSG.REGISTER_CONTROLLER_PIP,
      targetTabId: targetTab.id,
    });

    // Guard against immediate teardown race while REGISTER_CONTROLLER_PIP was awaiting.
    if (!win || win.closed) {
      pipWindow = null;
      pipShell = null;
      await chrome.runtime.sendMessage({ type: MSG.PIP_SESSION_ENDED }).catch(() => {});
      await onStateSync();
      return;
    }

    if (res?.ok && res.tab) {
      pipShell.addTab(res.tab, { focus: true });
      win.focus();
      await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER });
    } else {
      closeLocalPip({ silent: true });
      onNotice(res?.error || 'Could not register PiP session.');
    }

    await onStateSync();
  }

  function handleMessage(msg, myControllerTabId) {
    if (msg?.targetHostTabId && myControllerTabId && msg.targetHostTabId !== myControllerTabId) {
      return null;
    }

    switch (msg?.type) {
      case MSG.PING_PIP_WINDOW:
        return {
          ok: true,
          alive: Boolean(pipWindow && !pipWindow.closed && pipShell),
        };

      case MSG.ADD_TAB_TO_PIP: {
        const alive = Boolean(pipWindow && !pipWindow.closed && pipShell);
        if (!alive || !msg.tab) {
          return { ok: false, reason: 'no-active-pip-window' };
        }
        pipShell.addTab(msg.tab, { focus: true });
        pipWindow.focus();
        onStateSync();
        return { ok: true };
      }

      case MSG.REMOVE_TAB_FROM_PIP:
        if (msg.tabId) removeLocalPipTab(msg.tabId);
        return { ok: true };

      case MSG.FOCUS_PIP_WINDOW:
        if (pipWindow && !pipWindow.closed) {
          if (msg.tabId && pipShell) pipShell.focusTab(msg.tabId);
          pipWindow.focus();
        }
        return { ok: true };

      case MSG.UPDATE_PIP_SETTINGS:
        if (msg.settings) pipShell?.updateSettings(msg.settings);
        return { ok: true };

      case MSG.FRAME_HISTORY_STATE:
        pipShell?.updateHistoryState({
          tabId: msg.openerTabId,
          url: msg.url,
          title: msg.title,
          navType: msg.navType,
          canGoBack: msg.canGoBack,
          canGoForward: msg.canGoForward,
        });
        return { ok: true };

      case MSG.PIP_HOST_NAVIGATE_HISTORY:
        pipShell?.navigateHistory(msg.delta === 1 ? 1 : -1, msg.openerTabId, { skipRemote: true });
        return { ok: true };

      case MSG.CLOSE_PIP_SESSION:
        closeLocalPip({ silent: Boolean(msg.silent) });
        return { ok: true };

      default:
        return null;
    }
  }

  return {
    isLaunching: () => launchingPip,
    isPipOpen: () => Boolean(pipWindow && !pipWindow.closed && pipShell),
    focusTabInPip(tabId) {
      if (pipWindow && !pipWindow.closed && pipShell) {
        pipShell.focusTab(tabId);
        pipWindow.focus();
        return true;
      }
      return false;
    },
    syncMetadata: (list) => pipShell?.syncMetadata(list),
    updateSettings: (settings) => pipShell?.updateSettings(settings),
    closeLocalPip,
    pinTabFromController,
    handleMessage,
    cleanupOnUnload() {
      if (pipWindow && !pipWindow.closed) {
        try {
          pipWindow.close();
        } catch {}
        chrome.runtime.sendMessage({ type: MSG.PIP_SESSION_ENDED }).catch(() => {});
      }
    },
  };
}
