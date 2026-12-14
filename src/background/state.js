import { DEFAULT_SETTINGS, MSG, STORAGE_KEYS } from '../shared/constants.js';
import { syncDnrRules } from './dnr.js';

export const CONTENT_SCRIPT_FILES = [
  'src/shared/runtime-constants.js',
  'src/shared/dom-utils.js',
  'src/shared/pip-shell-popover.js',
  'src/shared/pip-shell-tabs.js',
  'src/shared/pip-shell.js',
  'src/content/shadow-ui.js',
  'src/content/edge-dock.js',
  'src/content/overlays.js',
  'src/content/pip-host.js',
  'src/content/tab-controller.js',
];

let stateQueue = Promise.resolve();
let onStateMutated = null;

export function setOnStateMutated(fn) {
  onStateMutated = typeof fn === 'function' ? fn : null;
}

export function withStateLock(task) {
  const next = stateQueue.then(task, task);
  stateQueue = next.catch(() => {});
  return next;
}

export function isHttpUrl(url) {
  return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
}

export async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(stored[STORAGE_KEYS.SETTINGS] || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  await broadcastSettingsUpdate(next);
  return next;
}

export async function getFloatingTabs() {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.FLOATING_TABS);
  return stored[STORAGE_KEYS.FLOATING_TABS] || {};
}

export async function getPipHostTabId() {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.PIP_HOST_TAB_ID);
  return stored[STORAGE_KEYS.PIP_HOST_TAB_ID] ?? null;
}

export async function setPipHostTabId(tabId) {
  await chrome.storage.session.set({ [STORAGE_KEYS.PIP_HOST_TAB_ID]: tabId ?? null });
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    if (t.id) {
      chrome.tabs.sendMessage(t.id, { type: MSG.REFRESH_CONTENT_UI }).catch(() => {});
    }
  }
  onStateMutated?.();
}

export async function getControllerIds() {
  const stored = await chrome.storage.session.get([
    STORAGE_KEYS.CONTROLLER_WINDOW_ID,
    STORAGE_KEYS.CONTROLLER_TAB_ID,
  ]);
  return {
    windowId: stored[STORAGE_KEYS.CONTROLLER_WINDOW_ID] ?? null,
    tabId: stored[STORAGE_KEYS.CONTROLLER_TAB_ID] ?? null,
  };
}

export async function setControllerIds(windowId, tabId) {
  await chrome.storage.session.set({
    [STORAGE_KEYS.CONTROLLER_WINDOW_ID]: windowId ?? null,
    [STORAGE_KEYS.CONTROLLER_TAB_ID]: tabId ?? null,
  });
}

export function broadcastStateChanged() {
  chrome.runtime.sendMessage({ type: MSG.STATE_CHANGED }).catch(() => {});
}

export async function setFloatingTabs(map) {
  await chrome.storage.session.set({ [STORAGE_KEYS.FLOATING_TABS]: map });
  const hostTabId = await getPipHostTabId();
  await syncDnrRules(map, hostTabId);
  broadcastStateChanged();
  onStateMutated?.();
}

export async function broadcastSettingsUpdate(settings) {
  const hostTabId = await getPipHostTabId();
  if (hostTabId) {
    await sendToHostTab(hostTabId, { type: MSG.UPDATE_PIP_SETTINGS, settings }).catch(() => null);
  }
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).catch(() => []);
  for (const t of tabs) {
    if (t.id) {
      chrome.tabs.sendMessage(t.id, { type: MSG.REFRESH_CONTENT_UI, settings }).catch(() => {});
    }
  }
}

export async function sendMessageToTab(tabId, payload) {
  try {
    return await chrome.tabs.sendMessage(tabId, payload);
  } catch {
    const { tabId: controllerTabId } = await getControllerIds();
    if (tabId === controllerTabId) {
      return null;
    }
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!isHttpUrl(tab?.url)) {
        return null;
      }
      await chrome.scripting.executeScript({
        target: { tabId },
        files: CONTENT_SCRIPT_FILES,
      });
      return await chrome.tabs.sendMessage(tabId, payload);
    } catch {
      return null;
    }
  }
}

export async function sendToHostTab(hostTabId, payload) {
  if (!hostTabId) return null;
  const { tabId: controllerTabId } = await getControllerIds();
  const taggedPayload = { ...payload, targetHostTabId: hostTabId };

  if (hostTabId === controllerTabId) {
    try {
      return await chrome.runtime.sendMessage(taggedPayload);
    } catch {
      return null;
    }
  }

  try {
    return await chrome.tabs.sendMessage(hostTabId, taggedPayload);
  } catch {
    try {
      return await chrome.runtime.sendMessage(taggedPayload);
    } catch {
      return null;
    }
  }
}
