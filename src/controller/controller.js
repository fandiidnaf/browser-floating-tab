import { DEFAULT_SETTINGS, MSG, SIZE_PRESETS } from '../shared/constants.js';

const el = {
  activeState: document.getElementById('active-state'),
  activeFaviconSlot: document.getElementById('active-favicon-slot'),
  activeTitle: document.getElementById('active-title'),
  activeHost: document.getElementById('active-host'),
  btnPin: document.getElementById('btn-pin'),
  btnPinLabel: document.getElementById('btn-pin-label'),
  btnPopup: document.getElementById('btn-popup'),
  btnPopupLabel: document.getElementById('btn-popup-label'),
  btnDockCurrent: document.getElementById('btn-dock-current'),
  noticeBox: document.getElementById('notice-box'),
  presetGrid: document.getElementById('preset-grid'),
  layoutGrid: document.getElementById('layout-grid'),
  inputWidth: document.getElementById('input-width'),
  inputHeight: document.getElementById('input-height'),
  sizeSummary: document.getElementById('size-summary'),
  inputOpacity: document.getElementById('input-opacity'),
  opacityVal: document.getElementById('opacity-val'),
  selectDefaultMode: document.getElementById('select-default-mode'),
  chkEdgeGlobal: document.getElementById('chk-edge-global'),
  chkEdgeSite: document.getElementById('chk-edge-site'),
  wrapEdgeSite: document.getElementById('wrap-edge-site'),
  floatingCount: document.getElementById('floating-count'),
  floatingList: document.getElementById('floating-list'),
  btnMergeAll: document.getElementById('btn-merge-all'),
};

let currentState = null;
let cachedSettings = { ...DEFAULT_SETTINGS };
let pipWindow = null;
let pipShell = null;
let silentPipClose = false;

function isHttpUrl(url) {
  return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
}

function getHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function createTabFallbackSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = '<rect x="2" y="3" width="12" height="10" rx="2" /><path d="M2 6h12" />';
  return svg;
}

function showNotice(message) {
  if (!message) {
    el.noticeBox.classList.add('hidden');
    el.noticeBox.textContent = '';
    return;
  }
  el.noticeBox.textContent = message;
  el.noticeBox.classList.remove('hidden');
}

function renderSettings(settings, activeTab) {
  cachedSettings = { ...DEFAULT_SETTINGS, ...settings };
  el.inputWidth.value = cachedSettings.width;
  el.inputHeight.value = cachedSettings.height;
  el.sizeSummary.textContent = `${cachedSettings.width} × ${cachedSettings.height}`;
  el.inputOpacity.value = cachedSettings.pipOpacity;
  el.opacityVal.textContent = `${Math.round(cachedSettings.pipOpacity * 100)}%`;
  el.selectDefaultMode.value = cachedSettings.defaultMode;
  el.chkEdgeGlobal.checked = cachedSettings.edgeHandleEnabled !== false;

  const host = getHostname(activeTab?.url);
  if (host) {
    el.wrapEdgeSite.classList.remove('hidden');
    el.chkEdgeSite.disabled = !el.chkEdgeGlobal.checked;
    el.chkEdgeSite.checked = !(cachedSettings.disabledHosts || []).includes(host);
  } else {
    el.wrapEdgeSite.classList.add('hidden');
  }

  el.presetGrid.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === cachedSettings.presetId);
  });

  el.layoutGrid.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.layout === (cachedSettings.pipTabLayout || 'horizontal'));
  });
}

function renderActiveTab(activeTab, pipSessionActive) {
  if (!activeTab) {
    el.activeTitle.textContent = 'No active tab';
    el.activeHost.textContent = '—';
    el.btnPin.disabled = true;
    el.btnPopup.disabled = true;
    el.btnDockCurrent.classList.add('hidden');
    return;
  }

  el.activeTitle.textContent = activeTab.title || activeTab.url || 'Untitled Tab';
  const host = getHostname(activeTab.url);
  el.activeHost.textContent = host || activeTab.url || '—';

  el.activeFaviconSlot.innerHTML = '';
  if (activeTab.favIconUrl) {
    const img = document.createElement('img');
    img.src = activeTab.favIconUrl;
    img.alt = '';
    el.activeFaviconSlot.appendChild(img);
  } else {
    el.activeFaviconSlot.appendChild(createTabFallbackSvg());
  }

  const mode = activeTab.entry?.mode;
  const webTab = isHttpUrl(activeTab.url);

  el.activeState.className = 'state-badge';
  if (mode === 'pip') {
    el.activeState.textContent = 'Pinned PiP';
    el.activeState.classList.add('pip');
    el.btnPinLabel.textContent = 'Focus PiP';
    el.btnPopupLabel.textContent = 'Move to Popup';
  } else if (mode === 'popup') {
    el.activeState.textContent = 'Popup';
    el.activeState.classList.add('popup');
    el.btnPinLabel.textContent = pipSessionActive ? 'Add to PiP' : 'Pin to PiP';
    el.btnPopupLabel.textContent = 'Focus Popup';
  } else {
    el.activeState.textContent = 'Normal';
    el.btnPinLabel.textContent = pipSessionActive ? 'Add to PiP' : 'Pin to PiP';
    el.btnPopupLabel.textContent = 'Pop Out';
  }

  el.btnPin.disabled = !webTab;
  el.btnPopup.disabled = false;
  el.btnDockCurrent.classList.toggle('hidden', !mode);

  if (!webTab) {
    showNotice('Internal browser pages cannot run inside Always-on-Top PiP. Use Pop Out instead.');
  } else {
    showNotice('');
  }
}

function renderFloatingList(list) {
  el.floatingCount.textContent = String(list.length);
  el.btnMergeAll.disabled = list.length === 0;
  el.floatingList.innerHTML = '';

  if (list.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-state';
    empty.textContent = 'No floating tabs. Pin to PiP or pop out any tab above.';
    el.floatingList.appendChild(empty);
    return;
  }

  for (const item of list) {
    const li = document.createElement('li');
    li.className = 'floating-item';

    const meta = document.createElement('div');
    meta.className = 'floating-item-meta';

    if (item.favIconUrl) {
      const img = document.createElement('img');
      img.className = 'floating-item-fav';
      img.src = item.favIconUrl;
      img.alt = '';
      meta.appendChild(img);
    }

    const copy = document.createElement('div');
    copy.className = 'floating-item-copy';

    const title = document.createElement('div');
    title.className = 'floating-item-title';
    title.textContent = item.title;

    const sub = document.createElement('div');
    sub.className = 'floating-item-sub';

    const dot = document.createElement('span');
    dot.className = `mode-dot ${item.mode === 'popup' ? 'popup' : ''}`;

    const modeText = document.createElement('span');
    modeText.textContent = item.mode === 'pip' ? 'Always-on-Top PiP' : 'Unpinned Popup';

    sub.append(dot, modeText);
    copy.append(title, sub);
    meta.appendChild(copy);

    const actions = document.createElement('div');
    actions.className = 'floating-item-actions';

    const switchBtn = document.createElement('button');
    switchBtn.type = 'button';
    switchBtn.className = 'mini-btn';
    switchBtn.textContent = item.mode === 'pip' ? 'Popup' : 'Pin';
    switchBtn.title = item.mode === 'pip' ? 'Move to standalone Popup' : 'Pin to Always-on-Top PiP';
    switchBtn.addEventListener('click', async () => {
      if (item.mode === 'pip') {
        const res = await chrome.runtime.sendMessage({ type: MSG.UNPIN_TO_POPUP, tabId: item.tabId });
        if (res && !res.ok && res.error) showNotice(res.error);
        await loadState();
        return;
      }
      await pinTabFromController({ id: item.tabId, url: item.url, title: item.title, favIconUrl: item.favIconUrl });
    });

    const dockBtn = document.createElement('button');
    dockBtn.type = 'button';
    dockBtn.className = 'mini-btn';
    dockBtn.textContent = 'Dock';
    dockBtn.title = 'Return tab to main window';
    dockBtn.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: MSG.DOCK_TAB, tabId: item.tabId });
      await loadState();
    });

    actions.append(switchBtn, dockBtn);
    li.append(meta, actions);
    el.floatingList.appendChild(li);
  }
}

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

async function pinTabFromController(targetTab) {
  if (!targetTab?.id || !isHttpUrl(targetTab.url)) {
    showNotice('Only http/https web pages can be pinned inside PiP.');
    return;
  }

  // If a PiP window is already open (here or hosted on a tab), append straight into it.
  if (currentState?.pipSessionActive) {
    if (pipWindow && !pipWindow.closed && pipShell) {
      const res = await chrome.runtime.sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: targetTab.id });
      if (res?.ok && res.tab) {
        pipShell.addTab(res.tab, { focus: true });
        pipWindow.focus();
        await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER });
        await loadState();
        return;
      }
    } else {
      const res = await chrome.runtime.sendMessage({ type: MSG.JOIN_EXISTING_PIP, tabId: targetTab.id });
      if (res?.ok) {
        await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER });
        await loadState();
        return;
      }
    }
  }

  if (!('documentPictureInPicture' in window)) {
    showNotice('Document Picture-in-Picture API is not supported in this browser.');
    return;
  }

  const width = Math.max(280, Number(cachedSettings.width) || DEFAULT_SETTINGS.width);
  const height = Math.max(240, Number(cachedSettings.height) || DEFAULT_SETTINGS.height);

  let win;
  try {
    // Synchronously triggered inside controller window click handler -> works in 1 click!
    win = await window.documentPictureInPicture.requestWindow({
      width,
      height,
      disallowReturnToOpener: true,
    });
  } catch (err) {
    showNotice(`Unable to open PiP: ${err?.message || err?.name || 'Blocked by browser'}`);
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
      await loadState();
    },
    onMoveToPopup: async (tabId, lastUrl) => {
      removeLocalPipTab(tabId);
      const res = await chrome.runtime.sendMessage({
        type: MSG.UNPIN_TO_POPUP,
        tabId,
        lastUrl,
        notifyHost: false,
      });
      if (res && !res.ok && res.error) showNotice(res.error);
      await loadState();
    },
    onDockTab: async (tabId) => {
      removeLocalPipTab(tabId);
      await chrome.runtime.sendMessage({ type: MSG.DOCK_TAB, tabId, notifyHost: false });
      await loadState();
    },
    onSaveSettings: async (partial) => {
      await persistSettings(partial);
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
        persistSettings({ width: w, height: h });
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
      await loadState();
    }
  });

  const res = await chrome.runtime.sendMessage({
    type: MSG.REGISTER_CONTROLLER_PIP,
    targetTabId: targetTab.id,
  });

  if (res?.ok && res.tab) {
    pipShell.addTab(res.tab, { focus: true });
    win.focus();
    await chrome.runtime.sendMessage({ type: MSG.MINIMIZE_CONTROLLER });
  } else {
    closeLocalPip({ silent: true });
    showNotice(res?.error || 'Could not register PiP session.');
  }

  await loadState();
}

async function loadState() {
  const res = await chrome.runtime.sendMessage({ type: MSG.GET_STATE }).catch(() => null);
  if (!res?.ok) return;
  currentState = res;
  renderSettings(res.settings, res.activeTab);
  renderActiveTab(res.activeTab, res.pipSessionActive);
  renderFloatingList(res.floatingList || []);
  if (pipShell && Array.isArray(res.floatingList)) {
    pipShell.syncMetadata(res.floatingList);
  }
}

async function persistSettings(partial) {
  const res = await chrome.runtime.sendMessage({ type: MSG.SAVE_SETTINGS, settings: partial });
  if (res?.ok) {
    renderSettings(res.settings, currentState?.activeTab);
    pipShell?.updateSettings(res.settings);
  }
}

el.btnPin.addEventListener('click', async () => {
  const active = currentState?.activeTab;
  if (!active) return;

  if (active.entry?.mode === 'pip') {
    if (pipWindow && !pipWindow.closed && pipShell) {
      pipShell.focusTab(active.id);
      pipWindow.focus();
    } else {
      await chrome.runtime.sendMessage({ type: MSG.FOCUS_TAB, tabId: active.id });
    }
    return;
  }

  await pinTabFromController(active);
});

el.btnPopup.addEventListener('click', async () => {
  const active = currentState?.activeTab;
  if (!active) return;

  const res = await chrome.runtime.sendMessage({ type: MSG.POP_OUT_POPUP, tabId: active.id });
  if (!res?.ok && res?.error) {
    showNotice(res.error);
  }
  await loadState();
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
  pipShell?.updateSettings({ pipOpacity: val });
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
  closeLocalPip({ silent: true });
  await chrome.runtime.sendMessage({ type: MSG.MERGE_ALL });
  await loadState();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg?.type) {
    case MSG.STATE_CHANGED:
      loadState();
      sendResponse({ ok: true });
      break;

    case MSG.ADD_TAB_TO_PIP:
      if (pipWindow && !pipWindow.closed && pipShell && msg.tab) {
        pipShell.addTab(msg.tab, { focus: true });
        pipWindow.focus();
      }
      loadState();
      sendResponse({ ok: true });
      break;

    case MSG.REMOVE_TAB_FROM_PIP:
      if (msg.tabId) {
        removeLocalPipTab(msg.tabId);
      }
      sendResponse({ ok: true });
      break;

    case MSG.FOCUS_PIP_WINDOW:
      if (pipWindow && !pipWindow.closed) {
        if (msg.tabId && pipShell) pipShell.focusTab(msg.tabId);
        pipWindow.focus();
      }
      sendResponse({ ok: true });
      break;

    case MSG.UPDATE_PIP_SETTINGS:
      if (msg.settings) {
        pipShell?.updateSettings(msg.settings);
      }
      sendResponse({ ok: true });
      break;

    case MSG.CLOSE_PIP_SESSION:
      closeLocalPip({ silent: Boolean(msg.silent) });
      sendResponse({ ok: true });
      break;
  }
});

chrome.tabs.onActivated.addListener(() => loadState());
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.title || changeInfo.url || changeInfo.status === 'complete') {
    loadState();
  }
});

window.addEventListener('unload', () => {
  if (pipWindow && !pipWindow.closed) {
    try {
      pipWindow.close();
    } catch {}
    chrome.runtime.sendMessage({ type: MSG.PIP_SESSION_ENDED }).catch(() => {});
  }
});

loadState();
