import {
  getControllerIds,
  getFloatingTabs,
  getPipHostTabId,
  isHttpUrl,
} from './state.js';
import { joinExistingPip } from './pip-manager.js';
import { dockTab, mergeAllFloatingTabs, openOrFocusController, popOutToPopup } from './popup-manager.js';

export const MENU_IDS = {
  ROOT: 'bft-root',
  TOGGLE_POPUP: 'bft-toggle-popup',
  TOGGLE_PIP: 'bft-toggle-pip',
  OPEN_CONTROLLER: 'bft-open-controller',
  DOCK_ALL: 'bft-dock-all',
};

async function createMenuItem(props) {
  return new Promise((resolve, reject) => {
    try {
      chrome.contextMenus.create(props, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      });
    } catch (err) {
      reject(err);
    }
  });
}

async function updateMenuItem(id, props) {
  if (!chrome.contextMenus?.update) return false;
  return new Promise((resolve) => {
    try {
      chrome.contextMenus.update(id, props, () => {
        if (chrome.runtime.lastError) {
          resolve(false);
          return;
        }
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

async function removeAllMenus() {
  return new Promise((resolve) => {
    try {
      chrome.contextMenus.removeAll(() => resolve());
    } catch {
      resolve();
    }
  });
}

async function createMenuTree(contexts) {
  await createMenuItem({
    id: MENU_IDS.ROOT,
    title: 'Browser Floating Tab',
    contexts,
  });
  await createMenuItem({
    id: MENU_IDS.TOGGLE_POPUP,
    parentId: MENU_IDS.ROOT,
    title: 'To Popup Overlay',
    contexts,
  });
  await createMenuItem({
    id: MENU_IDS.TOGGLE_PIP,
    parentId: MENU_IDS.ROOT,
    title: 'To PiP',
    contexts,
  });
  await createMenuItem({
    id: MENU_IDS.OPEN_CONTROLLER,
    parentId: MENU_IDS.ROOT,
    title: 'Open Controller',
    contexts,
  });
  await createMenuItem({
    id: MENU_IDS.DOCK_ALL,
    parentId: MENU_IDS.ROOT,
    title: 'Dock All Floating Tabs',
    enabled: false,
    contexts,
  });
}

let menuQueue = Promise.resolve();

export async function registerContextMenus() {
  const task = async () => {
    if (!chrome.contextMenus) return { ok: false, contexts: [] };

    await removeAllMenus();

    try {
      await createMenuTree(['tab', 'page', 'action']);
      await syncContextMenuLabels();
      return { ok: true, contexts: ['tab', 'page', 'action'] };
    } catch {
      await removeAllMenus();
      try {
        await createMenuTree(['page', 'action']);
        await syncContextMenuLabels();
        return { ok: true, contexts: ['page', 'action'] };
      } catch (err) {
        console.warn('[BFT] Context menu registration failed:', err);
        return { ok: false, contexts: [] };
      }
    }
  };

  const next = menuQueue.then(task, task);
  menuQueue = next.catch(() => {});
  return next;
}

export async function ensureContextMenusRegistered() {
  if (!chrome.contextMenus) return { ok: false, contexts: [] };
  const exists = await updateMenuItem(MENU_IDS.ROOT, { title: 'Browser Floating Tab' });
  if (exists) {
    await syncContextMenuLabels();
    return { ok: true };
  }
  return registerContextMenus();
}

async function resolveTargetTab(tab) {
  if (tab?.id && tab.id >= 0) {
    return tab;
  }

  const { tabId: controllerTabId } = await getControllerIds();
  const allWins = await chrome.windows.getAll({ populate: true });
  const focusedWin = allWins.find((w) => w.focused);

  if (focusedWin) {
    const activeInFocused = focusedWin.tabs?.find((t) => t.active && t.id !== controllerTabId);
    if (activeInFocused) {
      return activeInFocused;
    }
  }

  const normalWins = allWins.filter((w) => w.type === 'normal');
  const focusedNormal = normalWins.find((w) => w.focused) || normalWins[0];
  return focusedNormal?.tabs?.find((t) => t.active && t.id !== controllerTabId) || null;
}

export async function syncContextMenuLabels(preferredTabId = null) {
  if (!chrome.contextMenus?.update) return;

  const floatingTabs = await getFloatingTabs();
  const floatingCount = Object.keys(floatingTabs).length;

  let targetTabId = preferredTabId;
  if (targetTabId == null) {
    const active = await resolveTargetTab(null);
    targetTabId = active?.id ?? null;
  }

  const entry = targetTabId != null ? floatingTabs[targetTabId] : null;
  const mode = entry?.mode || null;

  await Promise.all([
    updateMenuItem(MENU_IDS.TOGGLE_POPUP, {
      title: mode === 'popup' ? 'Back from Popup Overlay' : 'To Popup Overlay',
    }),
    updateMenuItem(MENU_IDS.TOGGLE_PIP, {
      title: mode === 'pip' ? 'Back from PiP' : 'To PiP',
    }),
    updateMenuItem(MENU_IDS.DOCK_ALL, {
      enabled: floatingCount > 0,
    }),
  ]);
}

export async function handleContextMenuClick(info, tab) {
  switch (info?.menuItemId) {
    case MENU_IDS.TOGGLE_POPUP: {
      const target = await resolveTargetTab(tab);
      if (!target?.id) return { ok: false };
      const floatingTabs = await getFloatingTabs();
      if (floatingTabs[target.id]?.mode === 'popup') {
        return dockTab(target.id, { focus: true });
      }
      return popOutToPopup(target.id);
    }

    case MENU_IDS.TOGGLE_PIP: {
      const target = await resolveTargetTab(tab);
      if (!target?.id) {
        await openOrFocusController();
        return { ok: true, action: 'open-controller' };
      }

      const floatingTabs = await getFloatingTabs();
      const entry = floatingTabs[target.id];
      if (entry?.mode === 'pip') {
        return dockTab(target.id, { focus: true });
      }

      const hostTabId = await getPipHostTabId();
      if (hostTabId && isHttpUrl(target.url)) {
        const res = await joinExistingPip(target.id);
        if (res?.ok) return res;
      }

      // First-time PiP opens via Browser Floating Tab (Controller) with the clicked tab focused.
      const winIdToFocus = entry?.popupWindowId ?? target.windowId;
      try {
        if (winIdToFocus) {
          await chrome.windows.update(winIdToFocus, { state: 'normal', focused: true });
        }
        await chrome.tabs.update(target.id, { active: true });
      } catch {}

      await openOrFocusController();
      return { ok: true, action: 'open-controller' };
    }

    case MENU_IDS.OPEN_CONTROLLER: {
      await openOrFocusController();
      return { ok: true, action: 'open-controller' };
    }

    case MENU_IDS.DOCK_ALL: {
      return mergeAllFloatingTabs();
    }

    default:
      return { ok: false };
  }
}
