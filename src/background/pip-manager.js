import { MSG } from '../shared/constants.js';
import {
  getControllerIds,
  getFloatingTabs,
  getPipHostTabId,
  isHttpUrl,
  sendMessageToTab,
  sendToHostTab,
  setFloatingTabs,
  setPipHostTabId,
  withStateLock,
} from './state.js';
import { parkTabInFloatingGroup, resolveTargetNormalWindow, unparkTab } from './tab-parking.js';

export async function addOrRegisterPipTab(tabId, { asHostTab = false } = {}) {
  let tab = await chrome.tabs.get(tabId);
  if (!isHttpUrl(tab.url)) {
    return { ok: false, error: 'Only http/https web pages can be pinned inside PiP.' };
  }

  const floatingTabs = await getFloatingTabs();
  const existing = floatingTabs[tabId];
  const currentWin = await chrome.windows.get(tab.windowId);

  let originalWindowId =
    existing?.originalWindowId ?? (currentWin.type === 'normal' ? tab.windowId : null);
  const originalIndex = existing?.originalIndex ?? tab.index;

  if (currentWin.type === 'popup') {
    if (asHostTab) {
      try {
        await chrome.windows.update(currentWin.id, { state: 'minimized' });
      } catch {}
    } else {
      const targetWindowId = await resolveTargetNormalWindow(originalWindowId);
      if (targetWindowId != null) {
        originalWindowId = targetWindowId;
        await chrome.tabs.move(tabId, {
          windowId: targetWindowId,
          index: typeof originalIndex === 'number' ? originalIndex : -1,
        });
        tab = await chrome.tabs.get(tabId);
      }
    }
  }

  if (asHostTab) {
    await setPipHostTabId(tabId);
  }

  let floatingGroupId = null;
  if (currentWin.type === 'popup' && asHostTab) {
    try {
      await chrome.tabs.update(tabId, { muted: true });
    } catch {}
  } else {
    floatingGroupId = await parkTabInFloatingGroup(tabId, tab.windowId);
  }

  floatingTabs[tabId] = {
    mode: 'pip',
    originalWindowId,
    originalIndex,
    popupWindowId: currentWin.type === 'popup' && asHostTab ? currentWin.id : null,
    floatingGroupId,
    lastUrl: existing?.lastUrl || tab.url,
    title: tab.title || existing?.title || 'Untitled Tab',
    favIconUrl: tab.favIconUrl || existing?.favIconUrl || '',
    addedAt: existing?.addedAt || Date.now(),
  };

  await setFloatingTabs(floatingTabs);
  sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI }).catch(() => {});

  return {
    ok: true,
    tab: {
      tabId,
      url: floatingTabs[tabId].lastUrl,
      title: floatingTabs[tabId].title,
      favIconUrl: floatingTabs[tabId].favIconUrl,
    },
  };
}

export async function verifyPipHostAlive(hostTabId) {
  if (!hostTabId) return false;
  const res = await sendToHostTab(hostTabId, { type: MSG.PING_PIP_WINDOW });
  return Boolean(res?.ok && res?.alive);
}

export async function cleanupStalePipSessionUnlocked(hostTabId = null) {
  await setPipHostTabId(null);
  const floatingTabs = await getFloatingTabs();
  const pipEntries = Object.entries(floatingTabs).filter(([, entry]) => entry.mode === 'pip');

  pipEntries.sort(([, a], [, b]) => (a.originalIndex ?? 0) - (b.originalIndex ?? 0));

  for (const [idStr, entry] of pipEntries) {
    const tabId = Number(idStr);
    delete floatingTabs[idStr];
    await unparkTab(tabId, entry, { focus: false, moveToNormal: true });
  }

  await setFloatingTabs(floatingTabs);
  if (hostTabId) {
    await sendToHostTab(hostTabId, { type: MSG.REFRESH_CONTENT_UI }).catch(() => {});
  }
  return pipEntries.length;
}

export async function registerPipHost(hostTabId) {
  return withStateLock(async () => {
    return addOrRegisterPipTab(hostTabId, { asHostTab: true });
  });
}

export async function registerControllerPip(controllerTabId, targetTabId) {
  return withStateLock(async () => {
    await setPipHostTabId(controllerTabId);
    const res = await addOrRegisterPipTab(targetTabId, { asHostTab: false });
    if (!res.ok) {
      await setPipHostTabId(null);
      return res;
    }
    return res;
  });
}

export async function joinExistingPip(tabId) {
  return withStateLock(async () => {
    const hostTabId = await getPipHostTabId();
    if (!hostTabId) {
      return { ok: false, error: 'No active PiP session.' };
    }

    const alive = await verifyPipHostAlive(hostTabId);
    if (!alive) {
      await cleanupStalePipSessionUnlocked(hostTabId);
      return {
        ok: false,
        staleCleared: true,
        error: 'Previous PiP window is no longer open. Please try Pin again.',
      };
    }

    const previousTabs = await getFloatingTabs();
    const previousEntry = previousTabs[tabId] ? { ...previousTabs[tabId] } : null;

    const res = await addOrRegisterPipTab(tabId, { asHostTab: false });
    if (!res.ok) return res;

    const addRes = await sendToHostTab(hostTabId, {
      type: MSG.ADD_TAB_TO_PIP,
      tab: res.tab,
    });

    if (!addRes?.ok) {
      // Roll back parked state so the parent tab never gets stuck in PiP mode without a live window.
      const currentTabs = await getFloatingTabs();
      if (previousEntry) {
        currentTabs[tabId] = previousEntry;
      } else {
        delete currentTabs[tabId];
      }
      await setFloatingTabs(currentTabs);
      if (!previousEntry) {
        await unparkTab(tabId, currentTabs[tabId], { focus: false, moveToNormal: true });
      }
      if (addRes?.reason === 'no-active-pip-window') {
        await cleanupStalePipSessionUnlocked(hostTabId);
      }
      return {
        ok: false,
        staleCleared: addRes?.reason === 'no-active-pip-window',
        error: 'PiP window did not accept the tab. Try pinning again.',
      };
    }

    await sendToHostTab(hostTabId, { type: MSG.FOCUS_PIP_WINDOW, tabId: res.tab.tabId });
    return res;
  });
}

export async function handlePipSessionEnded(senderTabId) {
  return withStateLock(async () => {
    const hostTabId = await getPipHostTabId();
    if (senderTabId && hostTabId && senderTabId !== hostTabId) {
      return { ok: true, ignored: true };
    }
    const count = await cleanupStalePipSessionUnlocked(hostTabId);
    return { ok: true, count };
  });
}

export async function listAvailableNormalTabs() {
  const floatingTabs = await getFloatingTabs();
  const { tabId: controllerTabId } = await getControllerIds();
  const normalWins = await chrome.windows.getAll({ windowTypes: ['normal'], populate: true });
  const list = [];

  for (const win of normalWins) {
    for (const t of win.tabs || []) {
      if (!t.id || t.id === controllerTabId) continue;
      if (!isHttpUrl(t.url)) continue;
      if (floatingTabs[t.id]?.mode === 'pip') continue;
      list.push({
        id: t.id,
        title: t.title || t.url,
        url: t.url,
        favIconUrl: t.favIconUrl || '',
        active: Boolean(t.active && win.focused),
      });
    }
  }

  list.sort((a, b) => Number(b.active) - Number(a.active));
  return list;
}
