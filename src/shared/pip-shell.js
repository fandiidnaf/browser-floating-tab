(() => {
  if (window.__BFT_CREATE_PIP_SHELL) return;

  const { createSvg } = globalThis.__BFT_DOM_UTILS;
  const { createSettingsPopover, createTabPickerPopover } = globalThis.__BFT_PIP_SHELL_POPOVER;
  const { renderPipTabs } = globalThis.__BFT_PIP_SHELL_TABS;

  function createToolButton(doc, { className = 'tool-btn', title, svgMarkup, label }) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.title = title;
    btn.appendChild(createSvg(svgMarkup, { doc }));
    if (label) {
      const span = doc.createElement('span');
      span.textContent = label;
      btn.appendChild(span);
    }
    return btn;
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

    const btnReload = createToolButton(doc, {
      className: 'tool-btn icon-only',
      title: 'Reload active tab',
      svgMarkup: '<path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65"/><path d="M13.5 2.5v2.75h-2.75"/>',
    });

    const btnLayout = createToolButton(doc, {
      className: 'tool-btn icon-only',
      title: 'Switch Horizontal / Vertical tab layout',
      svgMarkup: '<rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6 2.5v11"/>',
    });

    const btnToPopup = createToolButton(doc, {
      title: 'Move to native Popup (keeps full login/cookies if a site logs out in PiP)',
      svgMarkup: '<path d="M9.5 2.5h4v4"/><path d="M13.5 2.5L7.5 8.5"/><path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9"/>',
      label: 'Popup',
    });

    const btnSettings = createToolButton(doc, {
      className: 'tool-btn icon-only',
      title: 'Size presets, layout & opacity',
      svgMarkup: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M12.4 3.6l-1.05 1.05M4.65 11.35L3.6 12.4"/>',
    });

    const btnDock = createToolButton(doc, {
      className: 'tool-btn primary',
      title: 'Dock active tab back to main window',
      svgMarkup: '<path d="M3 12.5h10"/><path d="M8 2.5v7"/><path d="M5 6.5l3 3 3-3"/>',
      label: 'Dock',
    });

    tools.append(btnReload, btnLayout, btnToPopup, btnSettings, btnDock);

    const vRail = doc.createElement('aside');
    vRail.className = 'pip-rail';
    vRail.id = 'pip-rail';

    const stage = doc.createElement('div');
    stage.className = 'pip-stage';
    stage.id = 'pip-stage';
    stage.style.opacity = String(state.settings.pipOpacity ?? 1);

    let settingsPopover;
    function applyLayout(layout) {
      const next = layout === 'vertical' ? 'vertical' : 'horizontal';
      state.settings.pipTabLayout = next;
      shell.classList.toggle('layout-vertical', next === 'vertical');
      shell.classList.toggle('layout-horizontal', next !== 'vertical');
      settingsPopover?.syncLayoutButtons(next);
    }

    function applyOpacity(val) {
      state.settings.pipOpacity = val;
      stage.style.opacity = String(val);
      settingsPopover?.syncOpacityControls(val);
    }

    settingsPopover = createSettingsPopover(doc, win, state, {
      onLayoutChange: applyLayout,
      onOpacityChange: applyOpacity,
      callbacks,
    });

    const tabPicker = createTabPickerPopover(doc, state, vRail, callbacks);

    bar.append(barTitle, hTabsWrap, tools);
    shell.append(bar, vRail, stage, settingsPopover.element, tabPicker.element);
    doc.body.appendChild(shell);

    function render() {
      renderPipTabs({
        doc,
        state,
        hTabsWrap,
        vRail,
        stage,
        barTitleText,
        onOpenPicker: (e) => tabPicker.toggle(e, { onBeforeOpen: () => settingsPopover.close() }),
        onSelectTab: (tabId) => {
          state.activeTabId = tabId;
          render();
        },
        callbacks,
      });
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
      tabPicker.close();
      settingsPopover.toggle();
    });

    doc.addEventListener('click', (e) => {
      if (settingsPopover.isOpen() && !settingsPopover.element.contains(e.target)) {
        settingsPopover.close();
      }
      if (tabPicker.isOpen() && !tabPicker.element.contains(e.target)) {
        tabPicker.close();
      }
    });

    return {
      addTab(tab, { focus = true } = {}) {
        if (!tab || !tab.tabId) return;
        if (!state.tabs.some((t) => t.tabId === tab.tabId)) {
          state.tabs.push(tab);
        }
        if (focus) state.activeTabId = tab.tabId;
        render();
      },
      removeTab(tabId) {
        state.tabs = state.tabs.filter((t) => t.tabId !== tabId);
        if (state.activeTabId === tabId) {
          state.activeTabId = state.tabs[0]?.tabId ?? null;
        }
        render();
        return state.tabs.length;
      },
      focusTab(tabId) {
        if (state.tabs.some((t) => t.tabId === tabId)) {
          state.activeTabId = tabId;
          render();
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
        if (changed) render();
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
