import {
  DEFAULT_SETTINGS,
  DNR_RULE_IDS,
  FLOATING_GROUP_COLOR,
  FLOATING_GROUP_TITLE,
  MSG,
  STORAGE_KEYS,
} from '../shared/constants.js';

let stateQueue = Promise.resolve();
function withStateLock(task) {
  const next = stateQueue.then(task, task);
  stateQueue = next.catch(() => {});
  return next;
}

async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(stored[STORAGE_KEYS.SETTINGS] || {}) };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  await broadcastSettingsUpdate(next);
  return next;
}

async function getFloatingTabs() {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.FLOATING_TABS);
  return stored[STORAGE_KEYS.FLOATING_TABS] || {};
}

async function getPipHostTabId() {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.PIP_HOST_TAB_ID);
  return stored[STORAGE_KEYS.PIP_HOST_TAB_ID] ?? null;
}

async function setPipHostTabId(tabId) {
  await chrome.storage.session.set({ [STORAGE_KEYS.PIP_HOST_TAB_ID]: tabId ?? null });
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    if (t.id) {
      chrome.tabs.sendMessage(t.id, { type: MSG.REFRESH_CONTENT_UI }).catch(() => {});
    }
  }
}

async function getControllerIds() {
  const stored = await chrome.storage.session.get([
    STORAGE_KEYS.CONTROLLER_WINDOW_ID,
    STORAGE_KEYS.CONTROLLER_TAB_ID,
  ]);
  return {
    windowId: stored[STORAGE_KEYS.CONTROLLER_WINDOW_ID] ?? null,
    tabId: stored[STORAGE_KEYS.CONTROLLER_TAB_ID] ?? null,
  };
}

async function setControllerIds(windowId, tabId) {
  await chrome.storage.session.set({
    [STORAGE_KEYS.CONTROLLER_WINDOW_ID]: windowId ?? null,
    [STORAGE_KEYS.CONTROLLER_TAB_ID]: tabId ?? null,
  });
}

async function setFloatingTabs(map) {
  await chrome.storage.session.set({ [STORAGE_KEYS.FLOATING_TABS]: map });
  await syncDnrRules(map);
  broadcastStateChanged();
}

function broadcastStateChanged() {
  chrome.runtime.sendMessage({ type: MSG.STATE_CHANGED }).catch(() => {});
}

async function broadcastSettingsUpdate(settings) {
  const hostTabId = await getPipHostTabId();
  if (hostTabId) {
    chrome.tabs.sendMessage(hostTabId, { type: MSG.UPDATE_PIP_SETTINGS, settings }).catch(() => {});
  }
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    if (t.id) {
      chrome.tabs.sendMessage(t.id, { type: MSG.REFRESH_CONTENT_UI, settings }).catch(() => {});
    }
  }
}

async function syncDnrRules(floatingTabs) {
  const hostTabId = await getPipHostTabId();
  const hasActivePip =
    hostTabId != null || Object.values(floatingTabs).some((entry) => entry.mode === 'pip');

  try {
    if (hasActivePip) {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [DNR_RULE_IDS.STRIP_FRAME_HEADERS],
        addRules: [
          {
            id: DNR_RULE_IDS.STRIP_FRAME_HEADERS,
            priority: 1,
            action: {
              type: 'modifyHeaders',
              responseHeaders: [
                { header: 'x-frame-options', operation: 'remove' },
                { header: 'content-security-policy', operation: 'remove' },
                { header: 'content-security-policy-report-only', operation: 'remove' },
              ],
            },
            condition: {
              urlFilter: '*',
              resourceTypes: ['sub_frame'],
            },
          },
        ],
      });
    } else {
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [DNR_RULE_IDS.STRIP_FRAME_HEADERS],
      });
    }
  } catch (err) {
    console.warn('[BFT] Failed to update DNR session rules:', err);
  }
}

function isHttpUrl(url) {
  return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
}

async function sendMessageToTab(tabId, payload) {
  try {
    return await chrome.tabs.sendMessage(tabId, payload);
  } catch {
    const { tabId: controllerTabId } = await getControllerIds();
    if (tabId === controllerTabId) {
      return null;
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['src/shared/pip-shell.js', 'src/content/tab-controller.js'],
      });
      return await chrome.tabs.sendMessage(tabId, payload);
    } catch {
      return null;
    }
  }
}

async function openOrFocusController() {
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

chrome.action.onClicked.addListener(() => {
  openOrFocusController();
});

async function resolveTargetNormalWindow(preferredWindowId) {
  if (preferredWindowId) {
    try {
      const win = await chrome.windows.get(preferredWindowId);
      if (win && win.type === 'normal') return win.id;
    } catch {}
  }

  const normalWindows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const focused = normalWindows.find((w) => w.focused);
  return focused?.id ?? normalWindows[0]?.id ?? null;
}

async function parkTabInFloatingGroup(tabId, windowId) {
  try {
    await chrome.tabs.update(tabId, { muted: true });
  } catch {}

  let groupId = null;
  try {
    const groups = await chrome.tabGroups.query({ windowId, title: FLOATING_GROUP_TITLE });
    groupId = groups[0]?.id ?? null;

    if (groupId != null) {
      await chrome.tabs.group({ tabIds: [tabId], groupId });
    } else {
      groupId = await chrome.tabs.group({
        tabIds: [tabId],
        createProperties: { windowId },
      });
      await chrome.tabGroups.update(groupId, {
        title: FLOATING_GROUP_TITLE,
        color: FLOATING_GROUP_COLOR,
      });
    }

    try {
      const tab = await chrome.tabs.get(tabId);
      if (!tab.active) {
        await chrome.tabGroups.update(groupId, { collapsed: true });
      }
    } catch {}
  } catch (err) {
    console.warn('[BFT] Failed to group tab:', err);
  }

  return groupId;
}

async function unparkTab(tabId, entry, { focus = false, moveToNormal = true } = {}) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return;
  }

  try {
    await chrome.tabs.update(tabId, { muted: false });
  } catch {}

  try {
    if (tab.groupId != null && tab.groupId !== -1) {
      await chrome.tabs.ungroup(tabId);
    }
  } catch {}

  if (entry?.lastUrl && entry.lastUrl !== tab.url && isHttpUrl(entry.lastUrl)) {
    try {
      await chrome.tabs.update(tabId, { url: entry.lastUrl });
    } catch {}
  }

  await sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI });

  if (!moveToNormal) return;

  const targetWindowId = await resolveTargetNormalWindow(entry?.originalWindowId);
  if (targetWindowId != null) {
    const targetIndex = typeof entry?.originalIndex === 'number' ? entry.originalIndex : -1;
    if (tab.windowId !== targetWindowId || (targetIndex >= 0 && tab.index !== targetIndex)) {
      try {
        await chrome.tabs.move(tabId, { windowId: targetWindowId, index: targetIndex });
      } catch {
        try {
          await chrome.tabs.move(tabId, { windowId: targetWindowId, index: -1 });
        } catch {}
      }
    }
    if (focus) {
      try {
        await chrome.windows.update(targetWindowId, { focused: true });
        await chrome.tabs.update(tabId, { active: true });
      } catch {}
    }
  } else {
    try {
      await chrome.windows.create({ tabId, focused: focus });
    } catch {}
  }
}

async function addOrRegisterPipTab(tabId, { asHostTab = false } = {}) {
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

async function registerPipHost(hostTabId) {
  return withStateLock(async () => {
    return addOrRegisterPipTab(hostTabId, { asHostTab: true });
  });
}

async function registerControllerPip(controllerTabId, targetTabId) {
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

async function joinExistingPip(tabId) {
  return withStateLock(async () => {
    const hostTabId = await getPipHostTabId();
    if (!hostTabId) {
      return { ok: false, error: 'No active PiP session.' };
    }

    const res = await addOrRegisterPipTab(tabId, { asHostTab: false });
    if (!res.ok) return res;

    const { tabId: controllerTabId } = await getControllerIds();
    if (hostTabId === controllerTabId) {
      chrome.runtime.sendMessage({ type: MSG.ADD_TAB_TO_PIP, tab: res.tab }).catch(() => {});
      chrome.runtime.sendMessage({ type: MSG.FOCUS_PIP_WINDOW }).catch(() => {});
    } else {
      await sendMessageToTab(hostTabId, {
        type: MSG.ADD_TAB_TO_PIP,
        tab: res.tab,
      });
      await sendMessageToTab(hostTabId, { type: MSG.FOCUS_PIP_WINDOW });
    }

    return res;
  });
}

async function listAvailableNormalTabs() {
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

async function popOutToPopup(tabId, { notifyHost = true } = {}) {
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

      if (notifyHost && hostTabId) {
        if (tabId === hostTabId) {
          await setPipHostTabId(null);
          await sendMessageToTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
        } else {
          await sendMessageToTab(hostTabId, { type: MSG.REMOVE_TAB_FROM_PIP, tabId });
          if (otherPipTabs.length === 0) {
            await setPipHostTabId(null);
            await sendMessageToTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
          }
        }
      }

      await unparkTab(tabId, existing, { focus: false, moveToNormal: false });
      tab = await chrome.tabs.get(tabId);
    }

    const currentWin = await chrome.windows.get(tab.windowId);
    if (currentWin.type === 'popup') {
      await chrome.windows.update(currentWin.id, { state: 'normal', focused: true });

      floatingTabs[tabId] = {
        mode: 'popup',
        originalWindowId: existing?.originalWindowId ?? null,
        originalIndex: existing?.originalIndex ?? tab.index,
        popupWindowId: currentWin.id,
        floatingGroupId: null,
        lastUrl: existing?.lastUrl || tab.url,
        title: tab.title,
        favIconUrl: tab.favIconUrl || '',
        addedAt: existing?.addedAt || Date.now(),
      };
      await setFloatingTabs(floatingTabs);

      setTimeout(() => {
        sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI });
      }, 150);

      return { ok: true, mode: 'popup', windowId: currentWin.id };
    }

    const originalWindowId =
      existing?.originalWindowId ?? (currentWin.type === 'normal' ? tab.windowId : null);
    const originalIndex = existing?.originalIndex ?? tab.index;

    const width = Math.max(280, Number(settings.width) || DEFAULT_SETTINGS.width);
    const height = Math.max(240, Number(settings.height) || DEFAULT_SETTINGS.height);
    const createOpts = {
      tabId,
      type: 'popup',
      width,
      height,
      focused: true,
    };
    if (typeof settings.left === 'number' && typeof settings.top === 'number') {
      createOpts.left = Math.max(0, settings.left);
      createOpts.top = Math.max(0, settings.top);
    }

    const popupWin = await chrome.windows.create(createOpts);

    floatingTabs[tabId] = {
      mode: 'popup',
      originalWindowId,
      originalIndex,
      popupWindowId: popupWin.id,
      floatingGroupId: null,
      lastUrl: existing?.lastUrl || tab.url,
      title: tab.title,
      favIconUrl: tab.favIconUrl || '',
      addedAt: existing?.addedAt || Date.now(),
    };
    await setFloatingTabs(floatingTabs);

    setTimeout(() => {
      sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI });
    }, 150);

    return { ok: true, mode: 'popup', windowId: popupWin.id };
  });
}

async function dockTab(tabId, { focus = true, notifyHost = true } = {}) {
  return withStateLock(async () => {
    const floatingTabs = await getFloatingTabs();
    const entry = floatingTabs[tabId];
    if (!entry) return { ok: true };

    const hostTabId = await getPipHostTabId();
    const otherPipTabs = Object.entries(floatingTabs).filter(
      ([idStr, item]) => Number(idStr) !== tabId && item.mode === 'pip'
    );

    if (entry.mode === 'pip' && notifyHost && hostTabId) {
      if (tabId === hostTabId && otherPipTabs.length === 0) {
        await setPipHostTabId(null);
        await sendMessageToTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
      } else {
        await sendMessageToTab(hostTabId, { type: MSG.REMOVE_TAB_FROM_PIP, tabId });
        if (tabId !== hostTabId && otherPipTabs.length === 0) {
          await setPipHostTabId(null);
          await sendMessageToTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
        }
      }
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

async function handlePipSessionEnded(senderTabId) {
  return withStateLock(async () => {
    const hostTabId = await getPipHostTabId();
    if (senderTabId && hostTabId && senderTabId !== hostTabId) {
      return { ok: true, ignored: true };
    }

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
      await sendMessageToTab(hostTabId, { type: MSG.REFRESH_CONTENT_UI });
    }
    return { ok: true, count: pipEntries.length };
  });
}

async function mergeAllFloatingTabs() {
  return withStateLock(async () => {
    const floatingTabs = await getFloatingTabs();
    const hostTabId = await getPipHostTabId();
    const entries = Object.entries(floatingTabs);

    if (hostTabId) {
      await setPipHostTabId(null);
      await sendMessageToTab(hostTabId, { type: MSG.CLOSE_PIP_SESSION, silent: true });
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

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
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

      case MSG.GET_STATE: {
        const floatingTabs = await getFloatingTabs();
        const settings = await getSettings();
        const hostTabId = await getPipHostTabId();
        const { tabId: controllerTabId } = await getControllerIds();

        // Pick active tab from normal browser windows (never the controller or PiP about:blank window).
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
              title: tab.title || entry.title || 'Untitled Tab',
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

      case MSG.SAVE_SETTINGS: {
        const updated = await saveSettings(msg.settings || {});
        return { ok: true, settings: updated };
      }

      case MSG.REGISTER_PIP_HOST: {
        if (!senderTabId) return { ok: false };
        return registerPipHost(senderTabId);
      }

      case MSG.REGISTER_CONTROLLER_PIP: {
        if (!senderTabId || !msg.targetTabId) return { ok: false };
        return registerControllerPip(senderTabId, Number(msg.targetTabId));
      }

      case MSG.JOIN_EXISTING_PIP: {
        const targetId = msg.tabId ?? senderTabId;
        if (!targetId) return { ok: false };
        return joinExistingPip(targetId);
      }

      case MSG.LIST_AVAILABLE_TABS: {
        const tabs = await listAvailableNormalTabs();
        return { ok: true, tabs };
      }

      case MSG.MINIMIZE_CONTROLLER: {
        const { windowId } = await getControllerIds();
        if (windowId != null) {
          try {
            await chrome.windows.update(windowId, { state: 'minimized' });
          } catch {}
        }
        return { ok: true };
      }

      case MSG.PIP_SESSION_ENDED: {
        return handlePipSessionEnded(senderTabId);
      }

      case MSG.POP_OUT_POPUP: {
        return popOutToPopup(msg.tabId, { notifyHost: msg.notifyHost !== false });
      }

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
        return popOutToPopup(targetId, { notifyHost: msg.notifyHost !== false });
      }

      case MSG.DOCK_TAB: {
        const targetId = msg.tabId ?? senderTabId;
        if (!targetId) return { ok: false };
        return dockTab(targetId, {
          focus: msg.focus !== false,
          notifyHost: msg.notifyHost !== false,
        });
      }

      case MSG.MERGE_ALL: {
        return mergeAllFloatingTabs();
      }

      case MSG.FOCUS_TAB: {
        if (!msg.tabId) return { ok: false };
        const floatingTabs = await getFloatingTabs();
        const entry = floatingTabs[msg.tabId];
        const hostTabId = await getPipHostTabId();
        if (entry?.mode === 'pip' && hostTabId) {
          await sendMessageToTab(hostTabId, { type: MSG.FOCUS_PIP_WINDOW, tabId: msg.tabId });
        } else if (entry?.mode === 'popup' && entry.popupWindowId) {
          await chrome.windows.update(entry.popupWindowId, { state: 'normal', focused: true });
        } else {
          const tab = await chrome.tabs.get(msg.tabId);
          await chrome.windows.update(tab.windowId, { focused: true });
          await chrome.tabs.update(msg.tabId, { active: true });
        }
        return { ok: true };
      }

      case MSG.HIGHLIGHT_EDGE_TRIGGER: {
        if (!msg.tabId) return { ok: false };
        await sendMessageToTab(msg.tabId, { type: MSG.HIGHLIGHT_EDGE_TRIGGER });
        return { ok: true };
      }

      case MSG.FRAME_NAVIGATED: {
        const targetId = Number(msg.openerTabId);
        if (!targetId || !isHttpUrl(msg.url)) return { ok: false };
        await withStateLock(async () => {
          const floatingTabs = await getFloatingTabs();
          if (floatingTabs[targetId]) {
            floatingTabs[targetId].lastUrl = msg.url;
            if (msg.title) floatingTabs[targetId].title = msg.title;
            await setFloatingTabs(floatingTabs);
          }
        });
        return { ok: true };
      }

      default:
        return { ok: false, error: 'Unknown message type' };
    }
  })()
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
      await joinExistingPip(activeTab.id);
    } else if (settings.defaultMode === 'pip' && isHttpUrl(activeTab.url)) {
      await sendMessageToTab(activeTab.id, { type: MSG.HIGHLIGHT_EDGE_TRIGGER });
    } else {
      await popOutToPopup(activeTab.id);
    }
  }
});

chrome.windows.onBoundsChanged.addListener((win) => {
  if (win.type !== 'popup') return;
  withStateLock(async () => {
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

chrome.tabs.onRemoved.addListener((tabId) => {
  withStateLock(async () => {
    const { tabId: controllerTabId } = await getControllerIds();
    if (tabId === controllerTabId) {
      await setControllerIds(null, null);
    }

    const hostTabId = await getPipHostTabId();
    if (tabId === hostTabId) {
      await setPipHostTabId(null);
      const floatingTabs = await getFloatingTabs();
      for (const [idStr, entry] of Object.entries(floatingTabs)) {
        if (entry.mode === 'pip') {
          delete floatingTabs[idStr];
          if (Number(idStr) !== tabId) {
            await unparkTab(Number(idStr), entry, { focus: false, moveToNormal: true });
          }
        }
      }
      await setFloatingTabs(floatingTabs);
      return;
    }

    const floatingTabs = await getFloatingTabs();
    const entry = floatingTabs[tabId];
    if (!entry) return;
    if (entry.mode === 'pip' && hostTabId) {
      await sendMessageToTab(hostTabId, { type: MSG.REMOVE_TAB_FROM_PIP, tabId });
    }
    delete floatingTabs[tabId];
    await setFloatingTabs(floatingTabs);
  });
});

chrome.windows.onRemoved.addListener((windowId) => {
  withStateLock(async () => {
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
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  sendMessageToTab(tabId, { type: MSG.REFRESH_CONTENT_UI });
});
