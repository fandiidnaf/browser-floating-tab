import { FLOATING_GROUP_COLOR, FLOATING_GROUP_TITLE, MSG } from '../shared/constants.js';
import { isHttpUrl, sendMessageToTab } from './state.js';

export async function resolveTargetNormalWindow(preferredWindowId) {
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

export async function parkTabInFloatingGroup(tabId, windowId) {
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

export async function unparkTab(tabId, entry, { focus = false, moveToNormal = true } = {}) {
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
