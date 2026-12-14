(() => {
  if (globalThis.__BFT_PIP_SHELL_TABS) return;

  const { createSvg, createTabIcon, getHostname } = globalThis.__BFT_DOM_UTILS;

  function createDockButton(doc, onDock) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'pip-tab-close';
    btn.title = 'Dock this tab back to browser';
    btn.appendChild(createSvg('<path d="M4 4l8 8M12 4l-8 8"/>', { doc }));
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await onDock();
    });
    return btn;
  }

  function renderPipTabs({ doc, state, hTabsWrap, vRail, stage, barTitleText, onOpenPicker, onSelectTab, callbacks }) {
    hTabsWrap.innerHTML = '';
    vRail.innerHTML = '';

    if (state.tabs.length > 0 && !state.tabs.some((t) => t.tabId === state.activeTabId)) {
      state.activeTabId = state.tabs[0].tabId;
    }

    for (const tab of state.tabs) {
      const isActive = tab.tabId === state.activeTabId;
      const tabTitle = tab.title || getHostname(tab.url) || 'Tab';

      // Horizontal tab pill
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

      const hClose = createDockButton(doc, () => callbacks.onDockTab?.(tab.tabId));
      hPill.addEventListener('click', () => onSelectTab(tab.tabId));
      hPill.append(hLabel, hClose);
      hTabsWrap.appendChild(hPill);

      // Vertical rail item
      const vItem = doc.createElement('div');
      vItem.className = `pip-vtab ${isActive ? 'active' : ''}`;
      vItem.title = tab.title || tab.url;

      const vIcon = doc.createElement('span');
      vIcon.className = 'pip-vtab-icon';
      vIcon.appendChild(createTabIcon(tab, isActive, doc));

      const vLabel = doc.createElement('span');
      vLabel.className = 'pip-vtab-label';
      vLabel.textContent = tabTitle;

      const vClose = createDockButton(doc, () => callbacks.onDockTab?.(tab.tabId));
      vItem.addEventListener('click', () => onSelectTab(tab.tabId));
      vItem.append(vIcon, vLabel, vClose);
      vRail.appendChild(vItem);

      // Stage iframe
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
    hAddBtn.appendChild(createSvg('<path d="M8 3.5v9M3.5 8h9"/>', { doc }));
    hAddBtn.addEventListener('click', onOpenPicker);
    hTabsWrap.appendChild(hAddBtn);

    const vAddBtn = doc.createElement('button');
    vAddBtn.type = 'button';
    vAddBtn.className = 'pip-vadd';
    vAddBtn.title = 'Add another open browser tab';
    vAddBtn.appendChild(createSvg('<path d="M8 3.5v9M3.5 8h9"/>', { doc }));
    const vAddLabel = doc.createElement('span');
    vAddLabel.className = 'pip-vtab-label';
    vAddLabel.textContent = 'Add tab';
    vAddBtn.appendChild(vAddLabel);
    vAddBtn.addEventListener('click', onOpenPicker);
    vRail.appendChild(vAddBtn);

    const activeObj = state.tabs.find((t) => t.tabId === state.activeTabId);
    barTitleText.textContent = activeObj ? activeObj.title || getHostname(activeObj.url) : 'Floating Tabs';
    doc.title = activeObj ? `${activeObj.title} · PiP` : 'Floating Tabs · PiP';
  }

  globalThis.__BFT_PIP_SHELL_TABS = {
    renderPipTabs,
  };
})();
