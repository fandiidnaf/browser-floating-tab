import { DEFAULT_SETTINGS } from '../shared/constants.js';

const { createSvg, getHostname, isHttpUrl } = globalThis.__BFT_DOM_UTILS;

export const el = {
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

export function showNotice(message) {
  if (!message) {
    el.noticeBox.classList.add('hidden');
    el.noticeBox.textContent = '';
    return;
  }
  el.noticeBox.textContent = message;
  el.noticeBox.classList.remove('hidden');
}

export function renderSettings(settings, activeTab) {
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  el.inputWidth.value = merged.width;
  el.inputHeight.value = merged.height;
  el.sizeSummary.textContent = `${merged.width} × ${merged.height}`;
  el.inputOpacity.value = merged.pipOpacity;
  el.opacityVal.textContent = `${Math.round(merged.pipOpacity * 100)}%`;
  el.selectDefaultMode.value = merged.defaultMode;
  el.chkEdgeGlobal.checked = merged.edgeHandleEnabled !== false;

  const host = getHostname(activeTab?.url);
  if (host) {
    el.wrapEdgeSite.classList.remove('hidden');
    el.chkEdgeSite.disabled = !el.chkEdgeGlobal.checked;
    el.chkEdgeSite.checked = !(merged.disabledHosts || []).includes(host);
  } else {
    el.wrapEdgeSite.classList.add('hidden');
  }

  el.presetGrid.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === merged.presetId);
  });

  el.layoutGrid.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.layout === (merged.pipTabLayout || 'horizontal'));
  });

  return merged;
}

export function renderActiveTab(activeTab, pipSessionActive) {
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
    el.activeFaviconSlot.appendChild(
      createSvg('<rect x="2" y="3" width="12" height="10" rx="2" /><path d="M2 6h12" />', {
        strokeWidth: '1.6',
      })
    );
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

export function renderFloatingList(list, { onSwitchToPopup, onPinTab, onDockTab }) {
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
    modeText.textContent = item.mode === 'pip' ? 'Always-on-Top PiP' : 'Standalone Popup';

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
        await onSwitchToPopup(item);
      } else {
        await onPinTab(item);
      }
    });

    const dockBtn = document.createElement('button');
    dockBtn.type = 'button';
    dockBtn.className = 'mini-btn';
    dockBtn.textContent = 'Dock';
    dockBtn.title = 'Return tab to main window';
    dockBtn.addEventListener('click', async () => {
      await onDockTab(item);
    });

    actions.append(switchBtn, dockBtn);
    li.append(meta, actions);
    el.floatingList.appendChild(li);
  }
}
