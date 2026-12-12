(() => {
  if (window.__BFT_CREATE_PIP_SHELL) return;

  const PRESETS = {
    mobile: { width: 390, height: 844 },
    compact: { width: 480, height: 640 },
    wide: { width: 800, height: 600 },
  };

  function createSvg(pathMarkup, viewBox = '0 0 16 16') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.75');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = pathMarkup;
    return svg;
  }

  function getHostname(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }

  function createTabIcon(tab, isActive) {
    if (tab.favIconUrl) {
      const img = document.createElement('img');
      img.className = 'pip-tab-fav';
      img.src = tab.favIconUrl;
      img.alt = '';
      return img;
    }
    const svg = createSvg('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6h12"/>');
    if (isActive) svg.style.color = 'var(--pip-accent)';
    return svg;
  }

  window.__BFT_CREATE_PIP_SHELL = function createPipShell(win, initialSettings, callbacks) {
    const doc = win.document;
    doc.head.innerHTML = '';
    doc.body.innerHTML = '';
    doc.title = 'Floating Tabs · Always on Top';

    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('src/content/pip.css');
    doc.head.appendChild(link);

    const state = {
      tabs: [],
      activeTabId: null,
      settings: {
        pipOpacity: 1,
        pipTabLayout: 'horizontal',
        ...(initialSettings || {}),
      },
    };

    const shell = doc.createElement('div');
    shell.className = `pip-shell ${state.settings.pipTabLayout === 'vertical' ? 'layout-vertical' : 'layout-horizontal'}`;
    shell.id = 'pip-shell';

    const bar = doc.createElement('div');
    bar.className = 'pip-bar';

    const barTitle = doc.createElement('div');
    barTitle.className = 'pip-bar-title';
    const barDot = doc.createElement('span');
    barDot.className = 'pip-tab-dot';
    const barTitleText = doc.createElement('span');
    barTitleText.className = 'pip-bar-title-text';
    barTitleText.textContent = 'Floating Tabs';
    barTitle.append(barDot, barTitleText);

    const hTabsWrap = doc.createElement('div');
    hTabsWrap.className = 'pip-tabs-horizontal';
    hTabsWrap.id = 'pip-tabs-horizontal';

    const tools = doc.createElement('div');
    tools.className = 'pip-tools';

    const btnReload = doc.createElement('button');
    btnReload.type = 'button';
    btnReload.className = 'tool-btn icon-only';
    btnReload.title = 'Reload active tab';
    btnReload.appendChild(createSvg('<path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65"/><path d="M13.5 2.5v2.75h-2.75"/>'));

    const btnLayout = doc.createElement('button');
    btnLayout.type = 'button';
    btnLayout.className = 'tool-btn icon-only';
    btnLayout.title = 'Switch Horizontal / Vertical tab layout';
    btnLayout.appendChild(createSvg('<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6 2.5v11"/>'));

    const btnToPopup = doc.createElement('button');
    btnToPopup.type = 'button';
    btnToPopup.className = 'tool-btn';
    btnToPopup.title = 'Move active tab to standalone Popup window';
    btnToPopup.appendChild(createSvg('<path d="M9.5 2.5h4v4"/><path d="M13.5 2.5L7.5 8.5"/><path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9"/>'));
    const toPopupLabel = doc.createElement('span');
    toPopupLabel.textContent = 'Popup';
    btnToPopup.appendChild(toPopupLabel);

    const btnSettings = doc.createElement('button');
    btnSettings.type = 'button';
    btnSettings.className = 'tool-btn icon-only';
    btnSettings.title = 'Size presets, layout & opacity';
    btnSettings.appendChild(createSvg('<circle cx="8" cy="8" r="2.2"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M12.4 3.6l-1.05 1.05M4.65 11.35L3.6 12.4"/>'));

    const btnDock = doc.createElement('button');
    btnDock.type = 'button';
    btnDock.className = 'tool-btn primary';
    btnDock.title = 'Dock active tab back to main window';
    btnDock.appendChild(createSvg('<path d="M3 12.5h10"/><path d="M8 2.5v7"/><path d="M5 6.5l3 3 3-3"/>'));
    const dockLabel = doc.createElement('span');
    dockLabel.textContent = 'Dock';
    btnDock.appendChild(dockLabel);

    tools.append(btnReload, btnLayout, btnToPopup, btnSettings, btnDock);

    const opacityPct = Math.round((state.settings.pipOpacity ?? 1) * 100);
    const popover = doc.createElement('div');
    popover.className = 'pip-popover';
    popover.id = 'pip-popover';
    popover.innerHTML = `
      <div>
        <div class="pop-label"><span>Tab Layout</span></div>
        <div class="pop-two">
          <button type="button" class="tool-btn ${state.settings.pipTabLayout !== 'vertical' ? 'active' : ''}" data-layout="horizontal">Horizontal</button>
          <button type="button" class="tool-btn ${state.settings.pipTabLayout === 'vertical' ? 'active' : ''}" data-layout="vertical">Vertical</button>
        </div>
      </div>
      <div>
        <div class="pop-label"><span>Window Size</span></div>
        <div class="pop-presets">
          <button type="button" class="tool-btn" data-preset="mobile">Mobile</button>
          <button type="button" class="tool-btn" data-preset="compact">Compact</button>
          <button type="button" class="tool-btn" data-preset="wide">Wide</button>
        </div>
      </div>
      <div>
        <div class="pop-label">
          <span>Content Opacity</span>
          <span class="pop-mono" id="pip-opacity-val">${opacityPct}%</span>
        </div>
        <input type="range" class="pop-range" id="pip-opacity-range" min="0.35" max="1" step="0.05" value="${state.settings.pipOpacity ?? 1}" />
      </div>
    `;

    const picker = doc.createElement('div');
    picker.className = 'pip-picker';
    picker.id = 'pip-picker';

    const vRail = doc.createElement('aside');
    vRail.className = 'pip-rail';
    vRail.id = 'pip-rail';

    const stage = doc.createElement('div');
    stage.className = 'pip-stage';
    stage.id = 'pip-stage';
    stage.style.opacity = String(state.settings.pipOpacity ?? 1);

    bar.append(barTitle, hTabsWrap, tools);
    shell.append(bar, vRail, stage, popover, picker);
    doc.body.appendChild(shell);

    function applyLayout(layout) {
      const next = layout === 'vertical' ? 'vertical' : 'horizontal';
      state.settings.pipTabLayout = next;
      shell.classList.toggle('layout-vertical', next === 'vertical');
      shell.classList.toggle('layout-horizontal', next !== 'vertical');
      popover.querySelectorAll('[data-layout]').forEach((b) => {
        b.classList.toggle('active', b.dataset.layout === next);
      });
    }

    function applyOpacity(val) {
      state.settings.pipOpacity = val;
      stage.style.opacity = String(val);
      const range = doc.getElementById('pip-opacity-range');
      const label = doc.getElementById('pip-opacity-val');
      if (range) range.value = String(val);
      if (label) label.textContent = `${Math.round(val * 100)}%`;
    }

    function closePicker() {
      picker.classList.remove('open');
      vRail.classList.remove('picker-open');
    }

    async function openTabPicker(e) {
      e?.stopPropagation();
      popover.classList.remove('open');

      if (picker.classList.contains('open')) {
        closePicker();
        return;
      }

      picker.innerHTML = `<div class="pip-picker-head"><span>Add Open Browser Tab</span></div><div class="pip-picker-empty">Loading tabs…</div>`;
      picker.classList.add('open');
      if (state.settings.pipTabLayout === 'vertical') {
        vRail.classList.add('picker-open');
      }

      const tabs = (await callbacks.listAvailableTabs?.()) || [];
      picker.innerHTML = '';

      const head = doc.createElement('div');
      head.className = 'pip-picker-head';
      head.innerHTML = `<span>Add Open Browser Tab</span><span>${tabs.length}</span>`;
      picker.appendChild(head);

      const list = doc.createElement('div');
      list.className = 'pip-picker-list';

      if (tabs.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'pip-picker-empty';
        empty.textContent = 'No other web tabs open. Open a website in another browser tab to add it here.';
        list.appendChild(empty);
      } else {
        for (const t of tabs) {
          const item = doc.createElement('button');
          item.type = 'button';
          item.className = 'pip-picker-item';

          if (t.favIconUrl) {
            const img = doc.createElement('img');
            img.src = t.favIconUrl;
            img.alt = '';
            item.appendChild(img);
          } else {
            item.appendChild(createSvg('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6h12"/>'));
          }

          const copy = doc.createElement('div');
          copy.className = 'pip-picker-copy';
          const title = doc.createElement('div');
          title.className = 'pip-picker-title';
          title.textContent = t.title || t.url;
          const host = doc.createElement('div');
          host.className = 'pip-picker-host';
          host.textContent = getHostname(t.url) || t.url;
          copy.append(title, host);
          item.appendChild(copy);

          item.addEventListener('click', async () => {
            closePicker();
            await callbacks.onAddTab?.(t.id);
          });

          list.appendChild(item);
        }
      }

      picker.appendChild(list);
    }

    function renderTabs() {
      hTabsWrap.innerHTML = '';
      vRail.innerHTML = '';

      if (state.tabs.length > 0 && !state.tabs.some((t) => t.tabId === state.activeTabId)) {
        state.activeTabId = state.tabs[0].tabId;
      }

      for (const tab of state.tabs) {
        const isActive = tab.tabId === state.activeTabId;
        const tabTitle = tab.title || getHostname(tab.url) || 'Tab';

        // 1. Horizontal tab pill
        const hPill = doc.createElement('div');
        hPill.className = `pip-tab ${isActive ? 'active' : ''}`;
        hPill.title = tab.title || tab.url;

        if (tab.favIconUrl) {
          const fav = doc.createElement('img');
          fav.className = 'pip-tab-fav';
          fav.src = tab.favIconUrl;
          fav.alt = '';
          hPill.appendChild(fav);
        } else {
          const dot = doc.createElement('span');
          dot.className = 'pip-tab-dot';
          hPill.appendChild(dot);
        }

        const hLabel = doc.createElement('span');
        hLabel.className = 'pip-tab-title';
        hLabel.textContent = tabTitle;

        const hClose = doc.createElement('button');
        hClose.type = 'button';
        hClose.className = 'pip-tab-close';
        hClose.title = 'Dock this tab back to browser';
        hClose.appendChild(createSvg('<path d="M4 4l8 8M12 4l-8 8"/>'));
        hClose.addEventListener('click', async (e) => {
          e.stopPropagation();
          await callbacks.onDockTab?.(tab.tabId);
        });

        hPill.addEventListener('click', () => {
          state.activeTabId = tab.tabId;
          renderTabs();
        });

        hPill.append(hLabel, hClose);
        hTabsWrap.appendChild(hPill);

        // 2. Vertical rail item (icon when collapsed, expands on hover!)
        const vItem = doc.createElement('div');
        vItem.className = `pip-vtab ${isActive ? 'active' : ''}`;
        vItem.title = tab.title || tab.url;

        const vIcon = doc.createElement('span');
        vIcon.className = 'pip-vtab-icon';
        vIcon.appendChild(createTabIcon(tab, isActive));

        const vLabel = doc.createElement('span');
        vLabel.className = 'pip-vtab-label';
        vLabel.textContent = tabTitle;

        const vClose = doc.createElement('button');
        vClose.type = 'button';
        vClose.className = 'pip-tab-close';
        vClose.title = 'Dock this tab back to browser';
        vClose.appendChild(createSvg('<path d="M4 4l8 8M12 4l-8 8"/>'));
        vClose.addEventListener('click', async (e) => {
          e.stopPropagation();
          await callbacks.onDockTab?.(tab.tabId);
        });

        vItem.addEventListener('click', () => {
          state.activeTabId = tab.tabId;
          renderTabs();
        });

        vItem.append(vIcon, vLabel, vClose);
        vRail.appendChild(vItem);

        // 3. Stage iframe
        let frame = stage.querySelector(`.pip-frame[data-tab-id="${tab.tabId}"]`);
        if (!frame) {
          frame = doc.createElement('iframe');
          frame.className = 'pip-frame';
          frame.dataset.tabId = String(tab.tabId);
          frame.name = `BFT_PIP_FRAME:${tab.tabId}`;
          frame.setAttribute('allow', 'autoplay; fullscreen; clipboard-read; clipboard-write; microphone; camera');
          frame.src = tab.url;
          stage.appendChild(frame);
        }
        frame.classList.toggle('active', isActive);
      }

      stage.querySelectorAll('.pip-frame').forEach((frame) => {
        const id = Number(frame.dataset.tabId);
        if (!state.tabs.some((t) => t.tabId === id)) {
          frame.remove();
        }
      });

      const hAddBtn = doc.createElement('button');
      hAddBtn.type = 'button';
      hAddBtn.className = 'pip-add-btn';
      hAddBtn.title = 'Add another open browser tab';
      hAddBtn.appendChild(createSvg('<path d="M8 3.5v9M3.5 8h9"/>'));
      hAddBtn.addEventListener('click', openTabPicker);
      hTabsWrap.appendChild(hAddBtn);

      const vAddBtn = doc.createElement('button');
      vAddBtn.type = 'button';
      vAddBtn.className = 'pip-vadd';
      vAddBtn.title = 'Add another open browser tab';
      vAddBtn.appendChild(createSvg('<path d="M8 3.5v9M3.5 8h9"/>'));
      const vAddLabel = doc.createElement('span');
      vAddLabel.className = 'pip-vtab-label';
      vAddLabel.textContent = 'Add tab';
      vAddBtn.appendChild(vAddLabel);
      vAddBtn.addEventListener('click', openTabPicker);
      vRail.appendChild(vAddBtn);

      const activeObj = state.tabs.find((t) => t.tabId === state.activeTabId);
      barTitleText.textContent = activeObj ? activeObj.title || getHostname(activeObj.url) : 'Floating Tabs';
      doc.title = activeObj ? `${activeObj.title} · PiP` : 'Floating Tabs · PiP';
    }

    btnReload.addEventListener('click', () => {
      if (!state.activeTabId) return;
      const frame = stage.querySelector(`.pip-frame[data-tab-id="${state.activeTabId}"]`);
      if (frame) {
        try {
          frame.src = frame.src;
        } catch {}
      }
    });

    btnLayout.addEventListener('click', () => {
      const next = state.settings.pipTabLayout === 'vertical' ? 'horizontal' : 'vertical';
      applyLayout(next);
      callbacks.onSaveSettings?.({ pipTabLayout: next });
    });

    btnToPopup.addEventListener('click', async () => {
      if (!state.activeTabId) return;
      const targetId = state.activeTabId;
      const frame = stage.querySelector(`.pip-frame[data-tab-id="${targetId}"]`);
      const entry = state.tabs.find((t) => t.tabId === targetId);
      let lastUrl = entry?.url || null;
      try {
        if (frame?.contentWindow?.location?.href) {
          lastUrl = frame.contentWindow.location.href;
        }
      } catch {}
      await callbacks.onMoveToPopup?.(targetId, lastUrl);
    });

    btnDock.addEventListener('click', async () => {
      if (!state.activeTabId) return;
      await callbacks.onDockTab?.(state.activeTabId);
    });

    btnSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      closePicker();
      popover.classList.toggle('open');
    });

    doc.addEventListener('click', (e) => {
      if (popover.classList.contains('open') && !popover.contains(e.target)) {
        popover.classList.remove('open');
      }
      if (picker.classList.contains('open') && !picker.contains(e.target)) {
        closePicker();
      }
    });

    popover.querySelectorAll('[data-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyLayout(btn.dataset.layout);
        callbacks.onSaveSettings?.({ pipTabLayout: btn.dataset.layout });
      });
    });

    popover.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = PRESETS[btn.dataset.preset];
        if (!preset) return;
        try {
          win.resizeTo(preset.width, preset.height);
        } catch {}
        callbacks.onSaveSettings?.({
          presetId: btn.dataset.preset,
          width: preset.width,
          height: preset.height,
        });
        popover.classList.remove('open');
      });
    });

    const opacityRange = doc.getElementById('pip-opacity-range');
    opacityRange?.addEventListener('input', () => {
      const val = Number(opacityRange.value);
      applyOpacity(val);
      callbacks.onSaveSettings?.({ pipOpacity: val });
    });

    return {
      addTab(tab, { focus = true } = {}) {
        if (!tab || !tab.tabId) return;
        if (!state.tabs.some((t) => t.tabId === tab.tabId)) {
          state.tabs.push(tab);
        }
        if (focus) state.activeTabId = tab.tabId;
        renderTabs();
      },
      removeTab(tabId) {
        state.tabs = state.tabs.filter((t) => t.tabId !== tabId);
        if (state.activeTabId === tabId) {
          state.activeTabId = state.tabs[0]?.tabId ?? null;
        }
        renderTabs();
        return state.tabs.length;
      },
      focusTab(tabId) {
        if (state.tabs.some((t) => t.tabId === tabId)) {
          state.activeTabId = tabId;
          renderTabs();
        }
      },
      syncMetadata(list) {
        let changed = false;
        for (const tab of state.tabs) {
          const live = list.find((item) => item.tabId === tab.tabId);
          if (live) {
            if (live.title && live.title !== tab.title) {
              tab.title = live.title;
              changed = true;
            }
            if (live.favIconUrl && live.favIconUrl !== tab.favIconUrl) {
              tab.favIconUrl = live.favIconUrl;
              changed = true;
            }
          }
        }
        if (changed) renderTabs();
      },
      updateSettings(nextSettings) {
        if (typeof nextSettings.pipOpacity === 'number') {
          applyOpacity(nextSettings.pipOpacity);
        }
        if (nextSettings.pipTabLayout) {
          applyLayout(nextSettings.pipTabLayout);
        }
      },
      getTabs() {
        return state.tabs.slice();
      },
    };
  };
})();
