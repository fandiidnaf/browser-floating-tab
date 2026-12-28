import { DEFAULT_SETTINGS, MSG } from '../shared/constants.js';
import {
  getControllerIds,
  getFloatingTabs,
  getPipHostTabId,
  getSettings,
  sendMessageToTab,
  sendToHostTab,
  setControllerIds,
  setFloatingTabs,
  setPipHostTabId,
  withStateLock,
} from './state.js';
import { unparkTab } from './tab-parking.js';

export async function openOrFocusController() {
  const { windowId } = await getControllerIds();
  if (windowId != null) {
    try {
      await chrome.windows.get(windowId);
      await chrome.windows.update(windowId, { state: 'normal', focused: true });
      return;
    } catch {
      await setControllerIds(null, null);
    }
  }

  const win = await chrome.windows.create({
    url: chrome.runtime.getURL('src/controller/controller.html'),
    type: 'popup',
    width: 372,
    height: 676,
    focused: true,
  });
  const tabId = win.tabs?.[0]?.id ?? null;
  await setControllerIds(win.id, tabId);
}

export async function minimizeController() {
  const { windowId } = await getControllerIds();
  if (windowId != null) {
    try {
      await chrome.windows.update(windowId, { state: 'minimized' });
    } catch {}
  }
  return { ok: true };
}

function buildPopupBounds(settings) {
  const width = Math.max(280, Number(settings.width) || DEFAULT_SETTINGS.width);
  const height = Math.max(240, Number(settings.height) || DEFAULT_SETTINGS.height);
  const opts = {
    type: 'popup',
    width,
    height,
    focused: true,
  };
  if (typeof settings.left === 'number' && typeof settings.top === 'number') {
    opts.left = Math.max(0, settings.left);
    opts.top = Math.max(0, settings.top);
  }
  return opts;
}

async function detachTabFromPipHost(tabId, hostTabId, otherPipTabs, notifyHost) {
  if (!hostTabId) return;

  const shouldCloseSession = otherPipTabs.length === 0;

  if (tabId === hostTabId) {
    if (shouldCloseSession) {
      await setPipHostTabId(null);
      if (notifyHost) {
        await sendToHostTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
      }
    }
    return;
  }

  if (notifyHost) {
    await sendToHostTab(hostTabId, { type: MSG.REMOVE_TAB_FROM_PIP, tabId });
  }

  if (shouldCloseSession) {
    await setPipHostTabId(null);
    if (notifyHost) {
      await sendToHostTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
    }
  }
}

export async function popOutToPopup(tabId, { notifyHost = true } = {}) {
  return withStateLock(async () => {
    let tab = await chrome.tabs.get(tabId);
    const floatingTabs = await getFloatingTabs();
    const existing = floatingTabs[tabId];
    const hostTabId = await getPipHostTabId();
    const settings = await getSettings();

    if (existing?.mode === 'pip') {
      const otherPipTabs = Object.entries(floatingTabs).filter(
        ([idStr, entry]) => Number(idStr) !== tabId && entry.mode === 'pip'
      );

      if (tabId === hostTabId && otherPipTabs.length > 0) {
        return {
          ok: false,
          error: 'Move or dock the other pinned tabs first before detaching the PiP host tab to Popup.',
        };
      }

      await detachTabFromPipHost(tabId, hostTabId, otherPipTabs, notifyHost);
      await unparkTab(tabId, existing, { focus: false, moveToNormal: false });
      tab = await chrome.tabs.get(tabId);
    }

    const currentWin = await chrome.windows.get(tab.windowId);
    const originalWindowId =
      existing?.originalWindowId ?? (currentWin.type === 'normal' ? tab.windowId : null);
    const originalIndex = existing?.originalIndex ?? tab.index;
    const targetUrl = existing?.lastUrl || tab.url;

    if (currentWin.type === 'popup') {
      await chrome.windows.update(currentWin.id, { state: 'normal', focused: true });
      floatingTabs[tabId] = {
        mode: 'popup',
        originalWindowId,
        originalIndex,
        popupWindowId: currentWin.id,
        floatingGroupId: null,
        frameHostTabId: null,
        frameId: null,
        lastUrl: targetUrl,
        title: tab.title || existing?.title || 'Untitled Tab',
        favIconUrl: tab.favIconUrl || existing?.favIconUrl || '',
        addedAt: existing?.addedAt || Date.now(),
      };
      await setFloatingTabs(floatingTabs);
      sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI }).catch(() => {});
      return { ok: true, mode: 'popup', windowId: currentWin.id };
    }

    const popupWin = await chrome.windows.create({
      tabId,
      ...buildPopupBounds(settings),
    });

    floatingTabs[tabId] = {
      mode: 'popup',
      originalWindowId,
      originalIndex,
      popupWindowId: popupWin.id,
      floatingGroupId: null,
      frameHostTabId: null,
      frameId: null,
      lastUrl: targetUrl,
      title: tab.title || existing?.title || 'Untitled Tab',
      favIconUrl: tab.favIconUrl || existing?.favIconUrl || '',
      addedAt: existing?.addedAt || Date.now(),
    };
    await setFloatingTabs(floatingTabs);

    sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI }).catch(() => {});
    return { ok: true, mode: 'popup', windowId: popupWin.id };
  });
}

export async function dockTab(tabId, { focus = true, notifyHost = true } = {}) {
  return withStateLock(async () => {
    const floatingTabs = await getFloatingTabs();
    const entry = floatingTabs[tabId];
    if (!entry) return { ok: true };

    const hostTabId = await getPipHostTabId();
    const otherPipTabs = Object.entries(floatingTabs).filter(
      ([idStr, item]) => Number(idStr) !== tabId && item.mode === 'pip'
    );

    if (entry.mode === 'pip' && hostTabId) {
      await detachTabFromPipHost(tabId, hostTabId, otherPipTabs, notifyHost);
    }

    delete floatingTabs[tabId];
    await setFloatingTabs(floatingTabs);

    const keepInPlaceForHostedTabs = tabId === hostTabId && otherPipTabs.length > 0;
    if (keepInPlaceForHostedTabs && entry?.popupWindowId) {
      try {
        await chrome.windows.update(entry.popupWindowId, { state: 'normal', focused: focus });
      } catch {}
    }
    await unparkTab(tabId, entry, { focus, moveToNormal: !keepInPlaceForHostedTabs });
    return { ok: true };
  });
}

export async function mergeAllFloatingTabs() {
  return withStateLock(async () => {
    const floatingTabs = await getFloatingTabs();
    const hostTabId = await getPipHostTabId();
    const entries = Object.entries(floatingTabs);

    if (hostTabId) {
      await setPipHostTabId(null);
      await sendToHostTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
    }

    if (entries.length === 0) {
      await setFloatingTabs({});
      return { ok: true, count: 0 };
    }

    entries.sort(([, a], [, b]) => (a.originalIndex ?? 0) - (b.originalIndex ?? 0));

    let restoredCount = 0;
    let lastTabId = null;

    for (const [idStr, entry] of entries) {
      const tabId = Number(idStr);
      await unparkTab(tabId, entry, { focus: false, moveToNormal: true });
      lastTabId = tabId;
      restoredCount += 1;
    }

    await setFloatingTabs({});

    if (lastTabId != null) {
      try {
        const tab = await chrome.tabs.get(lastTabId);
        await chrome.windows.update(tab.windowId, { focused: true });
        await chrome.tabs.update(lastTabId, { active: true });
      } catch {}
    }

    return { ok: true, count: restoredCount };
  });
}

export async function cleanupClosedPopupWindow(windowId) {
  return withStateLock(async () => {
    const { windowId: controllerWinId } = await getControllerIds();
    if (windowId === controllerWinId) {
      await setControllerIds(null, null);
      return;
    }

    const floatingTabs = await getFloatingTabs();
    let changed = false;

    for (const [idStr, entry] of Object.entries(floatingTabs)) {
      if (entry.popupWindowId === windowId) {
        delete floatingTabs[idStr];
        changed = true;
      }
    }

    if (changed) {
      await setFloatingTabs(floatingTabs);
    }
  });
}
