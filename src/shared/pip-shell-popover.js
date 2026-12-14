(() => {
  if (globalThis.__BFT_PIP_SHELL_POPOVER) return;

  const { SIZE_PRESETS } = globalThis.__BFT_CONSTANTS;
  const { createSvg, getHostname } = globalThis.__BFT_DOM_UTILS;

  const POPOVER_PRESETS = {
    mobile: SIZE_PRESETS.mobile,
    compact: SIZE_PRESETS.compact,
    wide: SIZE_PRESETS.wide,
  };

  function createSettingsPopover(doc, win, state, { onLayoutChange, onOpacityChange, callbacks }) {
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

    popover.querySelectorAll('[data-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        onLayoutChange(btn.dataset.layout);
        callbacks.onSaveSettings?.({ pipTabLayout: btn.dataset.layout });
      });
    });

    popover.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = POPOVER_PRESETS[btn.dataset.preset];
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

    const opacityRange = popover.querySelector('#pip-opacity-range');
    const opacityLabel = popover.querySelector('#pip-opacity-val');

    opacityRange?.addEventListener('input', () => {
      const val = Number(opacityRange.value);
      onOpacityChange(val);
      callbacks.onSaveSettings?.({ pipOpacity: val });
    });

    return {
      element: popover,
      syncLayoutButtons(layout) {
        popover.querySelectorAll('[data-layout]').forEach((b) => {
          b.classList.toggle('active', b.dataset.layout === layout);
        });
      },
      syncOpacityControls(val) {
        if (opacityRange) opacityRange.value = String(val);
        if (opacityLabel) opacityLabel.textContent = `${Math.round(val * 100)}%`;
      },
      close() {
        popover.classList.remove('open');
      },
      toggle() {
        popover.classList.toggle('open');
      },
      isOpen() {
        return popover.classList.contains('open');
      },
    };
  }

  function createTabPickerPopover(doc, state, vRail, callbacks) {
    const picker = doc.createElement('div');
    picker.className = 'pip-picker';
    picker.id = 'pip-picker';

    function close() {
      picker.classList.remove('open');
      vRail.classList.remove('picker-open');
    }

    async function toggle(e, { onBeforeOpen } = {}) {
      e?.stopPropagation();
      onBeforeOpen?.();

      if (picker.classList.contains('open')) {
        close();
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
            item.appendChild(createSvg('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6h12"/>', { doc }));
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
            close();
            await callbacks.onAddTab?.(t.id);
          });

          list.appendChild(item);
        }
      }

      picker.appendChild(list);
    }

    return {
      element: picker,
      close,
      toggle,
      isOpen() {
        return picker.classList.contains('open');
      },
    };
  }

  globalThis.__BFT_PIP_SHELL_POPOVER = {
    createSettingsPopover,
    createTabPickerPopover,
  };
})();
