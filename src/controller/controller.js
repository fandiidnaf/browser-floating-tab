import { DEFAULT_SETTINGS, MSG, SIZE_PRESETS } from '../shared/constants.js';
import { el, renderActiveTab, renderFloatingList, renderSettings, showNotice } from './controller-render.js';
import { createControllerPipManager } from './controller-pip.js';

const { getHostname } = globalThis.__BFT_DOM_UTILS;

let currentState = null;
let cachedSettings = { ...DEFAULT_SETTINGS };
let myControllerTabId = null;

const pipManager = createControllerPipManager({
  onStateSync: () => loadState(),
  onSettingsPersist: (partial) => persistSettings(partial),
  onNotice: (msg) => showNotice(msg),
});

async function minimizeControllerWindow() {
  await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER }).catch(() => {});
}

async function loadState() {
  const res = await chrome.runtime.sendMessage({ type: MSG.GET_STATE }).catch(() => null);
  if (!res?.ok) return;
  currentState = res;
  cachedSettings = renderSettings(res.settings, res.activeTab);
  renderActiveTab(res.activeTab, res.pipSessionActive);
  renderFloatingList(res.floatingList || [], {
    onSwitchToPopup: async (item) => {
      const resSwitch = await chrome.runtime.sendMessage({ type: MSG.UNPIN_TO_POPUP, tabId: item.tabId });
      if (resSwitch && !resSwitch.ok && resSwitch.error) {
        showNotice(resSwitch.error);
      } else if (resSwitch?.ok) {
        await minimizeControllerWindow();
      }
      await loadState();
    },
    onPinTab: async (item) => {
      await pipManager.pinTabFromController(
        { id: item.tabId, url: item.url, title: item.title, favIconUrl: item.favIconUrl },
        currentState,
        cachedSettings
      );
    },
    onDockTab: async (item) => {
      await chrome.runtime.sendMessage({ type: MSG.DOCK_TAB, tabId: item.tabId });
      await loadState();
    },
  });

  if (Array.isArray(res.floatingList)) {
    pipManager.syncMetadata(res.floatingList);
  }
}

async function persistSettings(partial) {
  const res = await chrome.runtime.sendMessage({ type: MSG.SAVE_SETTINGS, settings: partial });
  if (res?.ok) {
    cachedSettings = renderSettings(res.settings, currentState?.activeTab);
    pipManager.updateSettings(res.settings);
  }
}

el.btnPin.addEventListener('click', async () => {
  const active = currentState?.activeTab;
  if (!active) return;

  if (active.entry?.mode === 'pip') {
    if (!pipManager.focusTabInPip(active.id)) {
      await chrome.runtime.sendMessage({ type: MSG.FOCUS_TAB, tabId: active.id });
    }
    return;
  }

  await pipManager.pinTabFromController(active, currentState, cachedSettings);
});

el.btnPopup.addEventListener('click', async () => {
  const active = currentState?.activeTab;
  if (!active) return;

  const res = await chrome.runtime.sendMessage({ type: MSG.POP_OUT_POPUP, tabId: active.id });
  if (!res?.ok && res?.error) {
    showNotice(res.error);
    await loadState();
    return;
  }

  await loadState();
  await minimizeControllerWindow();
});

el.btnDockCurrent.addEventListener('click', async () => {
  const active = currentState?.activeTab;
  if (!active) return;
  await chrome.runtime.sendMessage({ type: MSG.DOCK_TAB, tabId: active.id });
  await loadState();
});

el.presetGrid.addEventListener('click', async (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  const presetId = btn.dataset.preset;
  const preset = SIZE_PRESETS[presetId];
  if (!preset) return;

  if (presetId === 'custom') {
    await persistSettings({ presetId: 'custom' });
    el.inputWidth.focus();
    return;
  }

  await persistSettings({ presetId, width: preset.width, height: preset.height });
});

el.layoutGrid.addEventListener('click', async (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  await persistSettings({ pipTabLayout: btn.dataset.layout });
});

function handleDimChange() {
  const width = Math.min(2400, Math.max(280, Number(el.inputWidth.value) || 480));
  const height = Math.min(1600, Math.max(240, Number(el.inputHeight.value) || 640));
  persistSettings({ presetId: 'custom', width, height });
}

el.inputWidth.addEventListener('change', handleDimChange);
el.inputHeight.addEventListener('change', handleDimChange);

el.inputOpacity.addEventListener('input', () => {
  const val = Number(el.inputOpacity.value);
  el.opacityVal.textContent = `${Math.round(val * 100)}%`;
  pipManager.updateSettings({ pipOpacity: val });
});

el.inputOpacity.addEventListener('change', () => {
  persistSettings({ pipOpacity: Number(el.inputOpacity.value) });
});

el.selectDefaultMode.addEventListener('change', () => {
  persistSettings({ defaultMode: el.selectDefaultMode.value });
});

el.chkEdgeGlobal.addEventListener('change', () => {
  persistSettings({ edgeHandleEnabled: el.chkEdgeGlobal.checked });
});

el.chkEdgeSite.addEventListener('change', () => {
  const host = getHostname(currentState?.activeTab?.url);
  if (!host) return;
  const disabled = new Set(currentState?.settings?.disabledHosts || []);
  if (el.chkEdgeSite.checked) {
    disabled.delete(host);
  } else {
    disabled.add(host);
  }
  persistSettings({ disabledHosts: Array.from(disabled) });
});

el.btnMergeAll.addEventListener('click', async () => {
  pipManager.closeLocalPip({ silent: true });
  await chrome.runtime.sendMessage({ type: MSG.MERGE_ALL });
  await loadState();
});

// Auto-minimize Controller when user clicks outside the window.
let blurMinimizeTimer = null;
window.addEventListener('blur', () => {
  if (pipManager.isLaunching()) return;
  clearTimeout(blurMinimizeTimer);
  blurMinimizeTimer = setTimeout(() => {
    if (pipManager.isLaunching() || document.hasFocus()) return;
    minimizeControllerWindow();
  }, 120);
});

window.addEventListener('focus', () => {
  clearTimeout(blurMinimizeTimer);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === MSG.STATE_CHANGED) {
    loadState();
    sendResponse({ ok: true });
    return false;
  }

  const pipResponse = pipManager.handleMessage(msg, myControllerTabId);
  if (pipResponse !== null) {
    sendResponse(pipResponse);
    return false;
  }
  return false;
});

chrome.tabs.onActivated.addListener(() => loadState());
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.title || changeInfo.url || changeInfo.status === 'complete') {
    loadState();
  }
});

window.addEventListener('unload', () => {
  pipManager.cleanupOnUnload();
});

chrome.tabs?.getCurrent?.((tab) => {
  myControllerTabId = tab?.id ?? null;
});

loadState();
