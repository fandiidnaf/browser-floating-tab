import { MSG } from '../shared/constants.js';
import {
  getControllerIds,
  getFloatingTabs,
  getPipHostTabId,
  getSettings,
  isHttpUrl,
  saveSettings,
  sendMessageToTab,
  sendToHostTab,
  setControllerIds,
  setFloatingTabs,
  setOnStateMutated,
  withStateLock,
} from './state.js';
import {
  cleanupStalePipSessionUnlocked,
  handlePipSessionEnded,
  joinExistingPip,
  listAvailableNormalTabs,
  registerControllerPip,
  registerPipHost,
} from './pip-manager.js';
import {
  cleanupClosedPopupWindow,
  dockTab,
  mergeAllFloatingTabs,
  minimizeController,
  openOrFocusController,
  popOutToPopup,
} from './popup-manager.js';
import {
  ensureContextMenusRegistered,
  handleContextMenuClick,
  registerContextMenus,
  syncContextMenuLabels,
} from './context-menu.js';

async function resolveActiveNormalTab() {
  const { tabId: controllerTabId } = await getControllerIds();
  const normalWins = await chrome.windows.getAll({ windowTypes: ['normal'], populate: true });
  const focusedNormal = normalWins.find((w) => w.focused) || normalWins[0];
  let activeTab =
    focusedNormal?.tabs?.find(
      (t) =>
        t.active &&
        t.id !== controllerTabId &&
        t.url !== 'about:blank' &&
        !t.url?.startsWith('chrome-extension://')
    ) || null;

  if (!activeTab) {
    const allTabs = await chrome.tabs.query({ active: true });
    activeTab =
      allTabs.find(
        (t) =>
          t.id !== controllerTabId &&
          t.url !== 'about:blank' &&
          !t.url?.startsWith('chrome-extension://')
      ) || null;
  }

  return activeTab;
}

export async function buildExtensionState() {
  const floatingTabs = await getFloatingTabs();
  const settings = await getSettings();
  const hostTabId = await getPipHostTabId();
  const activeTab = await resolveActiveNormalTab();

  const floatingList = [];
  let pruned = false;

  for (const [idStr, entry] of Object.entries(floatingTabs)) {
    const tabId = Number(idStr);
    try {
      const tab = await chrome.tabs.get(tabId);
      floatingList.push({
        tabId,
        mode: entry.mode,
        isHost: tabId === hostTabId,
        title:
          entry.mode === 'pip'
            ? entry.title || tab.title || 'Untitled Tab'
            : tab.title || entry.title || 'Untitled Tab',
        url: entry.lastUrl || tab.url,
        favIconUrl: tab.favIconUrl || entry.favIconUrl || '',
      });
    } catch {
      delete floatingTabs[idStr];
      pruned = true;
    }
  }

  if (pruned) {
    await setFloatingTabs(floatingTabs);
  }

  floatingList.sort((a, b) => {
    const entryA = floatingTabs[a.tabId]?.addedAt ?? 0;
    const entryB = floatingTabs[b.tabId]?.addedAt ?? 0;
    return entryA - entryB;
  });

  return {
    ok: true,
    settings,
    pipSessionActive: hostTabId != null,
    pipHostTabId: hostTabId,
    activeTab: activeTab
      ? {
          id: activeTab.id,
          title: activeTab.title,
          url: activeTab.url,
          favIconUrl: activeTab.favIconUrl || '',
          entry: floatingTabs[activeTab.id] || null,
        }
      : null,
    floatingList,
  };
}

export function createMessageHandler() {
  return async (msg, sender) => {
    const senderTabId = sender?.tab?.id;

    switch (msg?.type) {
      case MSG.GET_MY_TAB_INFO: {
        if (!senderTabId) return { ok: false };
        const floatingTabs = await getFloatingTabs();
        const settings = await getSettings();
        const hostTabId = await getPipHostTabId();
        const pipTabCount = Object.values(floatingTabs).filter((e) => e.mode === 'pip').length;

        return {
          ok: true,
          tabId: senderTabId,
          entry: floatingTabs[senderTabId] || null,
          settings,
          pipSessionActive: hostTabId != null,
          isPipHost: hostTabId === senderTabId,
          pipTabCount,
        };
      }

      case MSG.GET_STATE:
        return buildExtensionState();

      case MSG.SAVE_SETTINGS: {
        const updated = await saveSettings(msg.settings || {});
        return { ok: true, settings: updated };
      }

      case MSG.REGISTER_PIP_HOST:
        if (!senderTabId) return { ok: false };
        return registerPipHost(senderTabId);

      case MSG.REGISTER_CONTROLLER_PIP:
        if (!senderTabId || !msg.targetTabId) return { ok: false };
        return registerControllerPip(senderTabId, Number(msg.targetTabId));

      case MSG.JOIN_EXISTING_PIP: {
        const targetId = msg.tabId ?? senderTabId;
        if (!targetId) return { ok: false };
        return joinExistingPip(Number(targetId));
      }

      case MSG.LIST_AVAILABLE_TABS: {
        const tabs = await listAvailableNormalTabs();
        return { ok: true, tabs };
      }

      case MSG.MINIMIZE_CONTROLLER:
        return minimizeController();

      case MSG.PIP_SESSION_ENDED:
        return handlePipSessionEnded(senderTabId);

      case MSG.POP_OUT_POPUP:
        return popOutToPopup(Number(msg.tabId), { notifyHost: msg.notifyHost !== false });

      case MSG.UNPIN_TO_POPUP: {
        const targetId = msg.tabId ?? senderTabId;
        if (!targetId) return { ok: false };
        if (msg.lastUrl) {
          await withStateLock(async () => {
            const floatingTabs = await getFloatingTabs();
            if (floatingTabs[targetId]) {
              floatingTabs[targetId].lastUrl = msg.lastUrl;
              await setFloatingTabs(floatingTabs);
            }
          });
        }
        return popOutToPopup(Number(targetId), { notifyHost: msg.notifyHost !== false });
      }

      case MSG.DOCK_TAB: {
        const targetId = msg.tabId ?? senderTabId;
        if (!targetId) return { ok: false };
        return dockTab(Number(targetId), {
          focus: msg.focus !== false,
          notifyHost: msg.notifyHost !== false,
        });
      }

      case MSG.MERGE_ALL:
        return mergeAllFloatingTabs();

      case MSG.FOCUS_TAB: {
        if (!msg.tabId) return { ok: false };
        const floatingTabs = await getFloatingTabs();
        const entry = floatingTabs[msg.tabId];
        const hostTabId = await getPipHostTabId();
        if (entry?.mode === 'pip' && hostTabId) {
          await sendToHostTab(hostTabId, { type: MSG.FOCUS_PIP_WINDOW, tabId: msg.tabId });
        } else if (entry?.mode === 'popup' && entry.popupWindowId) {
          await chrome.windows.update(entry.popupWindowId, { state: 'normal', focused: true });
        } else {
          const tab = await chrome.tabs.get(msg.tabId);
          await chrome.windows.update(tab.windowId, { focused: true });
          await chrome.tabs.update(msg.tabId, { active: true });
        }
        return { ok: true };
      }

      case MSG.HIGHLIGHT_EDGE_TRIGGER:
        if (!msg.tabId) return { ok: false };
        await sendMessageToTab(msg.tabId, { type: MSG.HIGHLIGHT_EDGE_TRIGGER });
        return { ok: true };

      case MSG.PIP_NAVIGATE_HISTORY: {
        const targetId = Number(msg.tabId);
        const delta = msg.delta === 1 ? 1 : -1;
        if (!targetId) return { ok: false, fallback: true };

        const floatingTabs = await getFloatingTabs();
        const entry = floatingTabs[targetId];
        if (!entry || entry.mode !== 'pip') {
          return { ok: false, fallback: true };
        }

        const frameHostTabId = entry.frameHostTabId ?? (await getPipHostTabId());
        const frameId = entry.frameId;

        if (!frameHostTabId || typeof frameId !== 'number') {
          return { ok: false, fallback: true };
        }

        try {
          const res = await chrome.tabs.sendMessage(
            frameHostTabId,
            { type: MSG.FRAME_HISTORY_GO, delta },
            { frameId }
          );
          if (res?.ok && res?.navigated !== false) {
            return { ok: true, delivered: true };
          }
          return { ok: false, fallback: true };
        } catch {
          return { ok: false, fallback: true };
        }
      }

      case MSG.FRAME_HISTORY_REQUEST: {
        const targetId = Number(msg.openerTabId);
        const delta = msg.delta === 1 ? 1 : -1;
        if (!targetId) return { ok: false };

        const hostTabId = await getPipHostTabId();
        if (!hostTabId) return { ok: false };

        await sendToHostTab(hostTabId, {
          type: MSG.PIP_HOST_NAVIGATE_HISTORY,
          openerTabId: targetId,
          delta,
        }).catch(() => {});
        return { ok: true };
      }

      case MSG.FRAME_NAVIGATED: {
        const targetId = Number(msg.openerTabId);
        if (!targetId || !isHttpUrl(msg.url)) return { ok: false };
        try {
          const parsed = new URL(msg.url);
          if (parsed.pathname === '/_/bscframe') {
            return { ok: false, ignored: true };
          }
        } catch {}

        const frameHostTabId = sender?.tab?.id ?? null;
        const frameId = typeof sender?.frameId === 'number' ? sender.frameId : null;
        let hostTabIdForState = null;

        await withStateLock(async () => {
          const floatingTabs = await getFloatingTabs();
          if (floatingTabs[targetId]) {
            const entry = floatingTabs[targetId];
            entry.lastUrl = msg.url;
            if (msg.title) entry.title = msg.title;
            if (frameHostTabId != null) entry.frameHostTabId = frameHostTabId;
            if (frameId != null) entry.frameId = frameId;
            await setFloatingTabs(floatingTabs);
            hostTabIdForState = await getPipHostTabId();
          }
        });

        if (hostTabIdForState) {
          sendToHostTab(hostTabIdForState, {
            type: MSG.FRAME_HISTORY_STATE,
            openerTabId: targetId,
            url: msg.url,
            title: msg.title || '',
            navType: msg.navType || 'load',
            canGoBack: typeof msg.canGoBack === 'boolean' ? msg.canGoBack : null,
            canGoForward: typeof msg.canGoForward === 'boolean' ? msg.canGoForward : null,
          }).catch(() => {});
        }
        return { ok: true };
      }

      default:
        return { ok: false, error: 'Unknown message type' };
    }
  };
}

export function registerBackgroundListeners() {
  const handleMessage = createMessageHandler();
  setOnStateMutated(() => {
    syncContextMenuLabels().catch(() => {});
  });

  chrome.runtime.onInstalled?.addListener(() => {
    registerContextMenus();
  });

  chrome.contextMenus?.onClicked?.addListener((info, tab) => {
    handleContextMenuClick(info, tab).catch((err) => {
      console.error('[BFT] Context menu error:', err);
    });
  });

  chrome.action.onClicked.addListener(() => {
    openOrFocusController();
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.targetHostTabId) {
      // Messages tagged for a specific host tab are handled by that tab/controller, not the SW.
      return false;
    }

    handleMessage(msg, sender)
      .then((res) => sendResponse(res))
      .catch((err) => {
        console.error('[BFT] Message handler error:', err);
        sendResponse({ ok: false, error: err?.message || 'Internal error' });
      });

    return true;
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'merge-all') {
      await mergeAllFloatingTabs();
      return;
    }

    if (command === 'toggle-float') {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) return;
      const floatingTabs = await getFloatingTabs();
      const existing = floatingTabs[activeTab.id];

      if (existing?.mode === 'popup' || existing?.mode === 'pip') {
        await dockTab(activeTab.id, { focus: true });
        return;
      }

      const hostTabId = await getPipHostTabId();
      const settings = await getSettings();

      if (hostTabId && settings.defaultMode === 'pip' && isHttpUrl(activeTab.url)) {
        const res = await joinExistingPip(activeTab.id);
        if (!res?.ok) {
          await sendMessageToTab(activeTab.id, { type: MSG.HIGHLIGHT_EDGE_TRIGGER });
        }
      } else if (settings.defaultMode === 'pip' && isHttpUrl(activeTab.url)) {
        await sendMessageToTab(activeTab.id, { type: MSG.HIGHLIGHT_EDGE_TRIGGER });
      } else {
        await popOutToPopup(activeTab.id);
      }
    }
  });

  chrome.windows.onBoundsChanged.addListener((win) => {
    if (win.type !== 'popup') return;
    return withStateLock(async () => {
      const { windowId: controllerWinId } = await getControllerIds();
      if (win.id === controllerWinId) return;

      const floatingTabs = await getFloatingTabs();
      const isManaged = Object.values(floatingTabs).some((e) => e.popupWindowId === win.id);
      if (!isManaged) return;
      if (win.width && win.height) {
        await saveSettings({
          width: win.width,
          height: win.height,
          left: typeof win.left === 'number' ? win.left : null,
          top: typeof win.top === 'number' ? win.top : null,
        });
      }
    });
  });

  chrome.tabs.onRemoved.addListener((tabId) =>
    withStateLock(async () => {
      const { tabId: controllerTabId } = await getControllerIds();
      if (tabId === controllerTabId) {
        await setControllerIds(null, null);
      }

      const hostTabId = await getPipHostTabId();
      if (tabId === hostTabId) {
        await cleanupStalePipSessionUnlocked(null);
        return;
      }

      const floatingTabs = await getFloatingTabs();
      const entry = floatingTabs[tabId];
      if (!entry) return;
      if (entry.mode === 'pip' && hostTabId) {
        await sendToHostTab(hostTabId, { type: MSG.REMOVE_TAB_FROM_PIP, tabId });
      }
      delete floatingTabs[tabId];
      await setFloatingTabs(floatingTabs);
    })
  );

  chrome.windows.onRemoved.addListener((windowId) => cleanupClosedPopupWindow(windowId));

  chrome.tabs.onActivated?.addListener((activeInfo) => {
    if (activeInfo?.tabId) {
      syncContextMenuLabels(activeInfo.tabId).catch(() => {});
    }
  });

  chrome.windows.onFocusChanged?.addListener((windowId) => {
    if (windowId && windowId !== -1) {
      syncContextMenuLabels().catch(() => {});
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    const tasks = [];
    if (changeInfo.status === 'loading' || changeInfo.url) {
      tasks.push(
        withStateLock(async () => {
          const hostTabId = await getPipHostTabId();
          const { tabId: controllerTabId } = await getControllerIds();
          if (hostTabId && tabId === hostTabId && tabId !== controllerTabId) {
            // A reload or navigation on a web-tab PiP host destroys its Document PiP window.
            await cleanupStalePipSessionUnlocked(tabId);
          }
        })
      );
    }

    if (changeInfo.status === 'complete') {
      tasks.push(sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI }));
    }

    return tasks.length ? Promise.all(tasks) : undefined;
  });

  ensureContextMenusRegistered();
}

// Auto-register when executed as MV3 service worker (skip during unit tests unless explicitly invoked).
if (typeof globalThis.__BFT_SKIP_AUTO_INIT__ === 'undefined') {
  registerBackgroundListeners();
}
