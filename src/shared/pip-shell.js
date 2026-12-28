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

  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(target.isContentEditable);
  }

  window.__BFT_CREATE_PIP_SHELL = function createPipShell(win, initialSettings, callbacks = {}) {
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

    const historyByTabId = new Map();

    function ensureHistory(tabId, initialUrl) {
      if (!historyByTabId.has(tabId)) {
        historyByTabId.set(tabId, {
          stack: initialUrl ? [initialUrl] : [],
          index: initialUrl ? 0 : -1,
          navCanGoBack: null,
          navCanGoForward: null,
        });
      }
      return historyByTabId.get(tabId);
    }

    function getHistoryFlags(tabId) {
      const hist = historyByTabId.get(tabId);
      if (!hist) return { canGoBack: false, canGoForward: false };
      return {
        canGoBack: hist.index > 0 || Boolean(hist.navCanGoBack),
        canGoForward: (hist.index >= 0 && hist.index < hist.stack.length - 1) || Boolean(hist.navCanGoForward),
      };
    }

    const shell = doc.createElement('div');
    shell.className = `pip-shell ${state.settings.pipTabLayout === 'vertical' ? 'layout-vertical' : 'layout-horizontal'}`;
    shell.id = 'pip-shell';

    const bar = doc.createElement('div');
    bar.className = 'pip-bar';

    const nav = doc.createElement('div');
    nav.className = 'pip-nav';

    const btnBack = createToolButton(doc, {
      className: 'tool-btn icon-only',
      title: 'Back (Cmd+[ or Alt+Left)',
      svgMarkup: '<path d="M10 3.5L5.5 8l4.5 4.5"/>',
    });
    btnBack.id = 'pip-btn-back';
    btnBack.disabled = true;
    btnBack.setAttribute('aria-label', 'Go back');

    const btnForward = createToolButton(doc, {
      className: 'tool-btn icon-only',
      title: 'Forward (Cmd+] or Alt+Right)',
      svgMarkup: '<path d="M6 3.5L10.5 8 6 12.5"/>',
    });
    btnForward.id = 'pip-btn-forward';
    btnForward.disabled = true;
    btnForward.setAttribute('aria-label', 'Go forward');

    nav.append(btnBack, btnForward);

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

    function syncNavButtons() {
      const { canGoBack, canGoForward } = state.activeTabId
        ? getHistoryFlags(state.activeTabId)
        : { canGoBack: false, canGoForward: false };
      btnBack.disabled = !canGoBack;
      btnForward.disabled = !canGoForward;
    }

    async function navigateHistory(delta, targetTabId = state.activeTabId, { skipRemote = false } = {}) {
      const tabId = targetTabId || state.activeTabId;
      if (!tabId) return;
      const flags = getHistoryFlags(tabId);
      if (delta === -1 && !flags.canGoBack) return;
      if (delta === 1 && !flags.canGoForward) return;

      const hist = historyByTabId.get(tabId);
      const res = skipRemote
        ? { ok: false, fallback: true }
        : await callbacks.onNavigateHistory?.(tabId, delta);

      // Fallback to direct iframe.src navigation when frame-sync cannot use native history
      // (for example inside Document PiP windows where history.length stays 0/1).
      if ((!res || res.fallback) && hist) {
        const nextIndex = hist.index + delta;
        if (nextIndex >= 0 && nextIndex < hist.stack.length) {
          const targetUrl = hist.stack[nextIndex];
          const frame = stage.querySelector(`.pip-frame[data-tab-id="${tabId}"]`);
          if (frame && targetUrl) {
            hist.index = nextIndex;
            const tab = state.tabs.find((t) => t.tabId === tabId);
            if (tab) tab.url = targetUrl;
            frame.src = targetUrl;
            syncNavButtons();
          }
        }
      }
    }

    settingsPopover = createSettingsPopover(doc, win, state, {
      onLayoutChange: applyLayout,
      onOpacityChange: applyOpacity,
      callbacks,
    });

    const tabPicker = createTabPickerPopover(doc, state, vRail, callbacks);

    bar.append(nav, barTitle, hTabsWrap, tools);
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
      syncNavButtons();
    }

    btnBack.addEventListener('click', () => {
      navigateHistory(-1);
    });

    btnForward.addEventListener('click', () => {
      navigateHistory(1);
    });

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

    doc.addEventListener('keydown', (e) => {
      if (isEditableTarget(e.target)) return;
      const cmdBack = e.metaKey && !e.shiftKey && !e.altKey && e.key === '[';
      const cmdFwd = e.metaKey && !e.shiftKey && !e.altKey && e.key === ']';
      const altBack = e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowLeft';
      const altFwd = e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowRight';

      if (cmdBack || altBack) {
        e.preventDefault();
        navigateHistory(-1);
      } else if (cmdFwd || altFwd) {
        e.preventDefault();
        navigateHistory(1);
      }
    });

    return {
      addTab(tab, { focus = true } = {}) {
        if (!tab || !tab.tabId) return;
        if (!state.tabs.some((t) => t.tabId === tab.tabId)) {
          state.tabs.push(tab);
          ensureHistory(tab.tabId, tab.url);
        }
        if (focus) state.activeTabId = tab.tabId;
        render();
      },
      removeTab(tabId) {
        state.tabs = state.tabs.filter((t) => t.tabId !== tabId);
        historyByTabId.delete(tabId);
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
      updateHistoryState({ tabId, url, title, navType, canGoBack, canGoForward } = {}) {
        if (!tabId) return;
        const tab = state.tabs.find((t) => t.tabId === tabId);
        if (!tab) return;

        const hist = ensureHistory(tabId, tab.url);
        if (typeof canGoBack === 'boolean') hist.navCanGoBack = canGoBack;
        if (typeof canGoForward === 'boolean') hist.navCanGoForward = canGoForward;

        if (url) {
          tab.url = url;
          if (hist.stack.length === 0) {
            hist.stack.push(url);
            hist.index = 0;
          } else if (navType === 'replaceState') {
            hist.stack[hist.index] = url;
          } else if (url === hist.stack[hist.index]) {
            // No stack position change.
          } else if (hist.index > 0 && url === hist.stack[hist.index - 1]) {
            hist.index -= 1;
          } else if (hist.index < hist.stack.length - 1 && url === hist.stack[hist.index + 1]) {
            hist.index += 1;
          } else {
            hist.stack = hist.stack.slice(0, hist.index + 1);
            hist.stack.push(url);
            hist.index = hist.stack.length - 1;
          }
        }

        if (title) {
          tab.title = title;
        }

        if (tabId === state.activeTabId) {
          syncNavButtons();
          if (title) {
            barTitleText.textContent = title;
            doc.title = `${title} · PiP`;
          }
        }
      },
      getHistoryState(tabId = state.activeTabId) {
        return getHistoryFlags(tabId);
      },
      navigateHistory(delta, tabId = state.activeTabId, options = {}) {
        return navigateHistory(delta, tabId, options);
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