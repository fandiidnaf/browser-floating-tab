(() => {
  if (globalThis.__BFT_EDGE_DOCK) return;

  const { MSG } = globalThis.__BFT_CONSTANTS;
  const { getHostname } = globalThis.__BFT_DOM_UTILS;
  const { clearHostUi, getMount, getShadowRoot, setCleanup, setPopupTopOffset } = globalThis.__BFT_SHADOW_UI;

  function showEdgeError(tabState, message, callbacks) {
    showEdgeDock(tabState, { expanded: true }, callbacks);
    const root = getShadowRoot();
    const panel = root?.querySelector('.bft-edge-panel');
    if (!panel) return;
    let errEl = root.getElementById('bft-edge-err');
    if (!errEl) {
      errEl = document.createElement('span');
      errEl.id = 'bft-edge-err';
      errEl.className = 'bft-edge-err';
      panel.appendChild(errEl);
    }
    errEl.textContent = message;
  }

  function showEdgeDock(tabState, { expanded = false } = {}, callbacks = {}) {
    setCleanup(null);
    setPopupTopOffset(false);
    const host = getHostname(window.location.href);
    const disabledHosts = tabState.settings.disabledHosts || [];
    const isHostingOtherTabs = tabState.isPipHost && tabState.pipTabCount > 0;

    if (!isHostingOtherTabs && (!tabState.settings.edgeHandleEnabled || disabledHosts.includes(host))) {
      clearHostUi();
      return;
    }

    const mount = getMount();
    const yPct = Math.min(85, Math.max(10, Number(tabState.settings.edgeHandleY) || 42));
    const pinLabel = tabState.pipSessionActive ? 'Add to PiP' : 'Pin';

    mount.innerHTML = `
      <div class="bft-edge-dock ${expanded ? 'expanded' : ''} ${isHostingOtherTabs ? 'hosting' : ''}" id="bft-edge-dock" style="top: ${yPct}%;">
        <div class="bft-edge-handle" title="Browser Floating Tab — Hover for 1-click Pin / Pop Out"></div>
        <div class="bft-edge-panel">
          <span class="bft-drag-grip" id="bft-drag-grip" title="Drag vertically to reposition">
            <svg viewBox="0 0 16 16" fill="currentColor" stroke="none" aria-hidden="true">
              <circle cx="5.5" cy="4" r="1.1"/><circle cx="10.5" cy="4" r="1.1"/>
              <circle cx="5.5" cy="8" r="1.1"/><circle cx="10.5" cy="8" r="1.1"/>
              <circle cx="5.5" cy="12" r="1.1"/><circle cx="10.5" cy="12" r="1.1"/>
            </svg>
          </span>
          ${isHostingOtherTabs ? `<span class="bft-host-tag">Hosting ${tabState.pipTabCount} PiP</span>` : ''}
          <button type="button" class="bft-btn bft-btn-primary" id="bft-edge-pin" title="${tabState.pipSessionActive ? 'Add this tab to active Always-on-Top PiP' : 'Open 1-click Always-on-Top PiP'}">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <rect x="7.5" y="7" width="5" height="4.5" rx="1" fill="currentColor" stroke="none" />
            </svg>
            <span>${pinLabel}</span>
          </button>
          <button type="button" class="bft-btn" id="bft-edge-popup" title="Pop out as standalone Popup window">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9.5 2.5h4v4" />
              <path d="M13.5 2.5L7.5 8.5" />
              <path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9" />
            </svg>
            <span>Popup</span>
          </button>
          <button type="button" class="bft-pill-close" id="bft-edge-disable" title="Hide handle on ${host || 'this site'}" aria-label="Hide handle on this site">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
      </div>
    `;

    const dockEl = mount.querySelector('#bft-edge-dock');
    const handleEl = mount.querySelector('.bft-edge-handle');
    const gripEl = mount.querySelector('#bft-drag-grip');

    handleEl?.addEventListener('click', () => {
      dockEl?.classList.toggle('expanded');
    });

    gripEl?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      gripEl.setPointerCapture(e.pointerId);
      dockEl.classList.add('expanded');

      const onMove = (ev) => {
        const pct = Math.min(85, Math.max(10, Math.round((ev.clientY / window.innerHeight) * 100)));
        dockEl.style.top = `${pct}%`;
        tabState.settings.edgeHandleY = pct;
      };

      const onUp = () => {
        gripEl.removeEventListener('pointermove', onMove);
        gripEl.removeEventListener('pointerup', onUp);
        dockEl.classList.remove('expanded');
        callbacks.sendMessage?.({
          type: MSG.SAVE_SETTINGS,
          settings: { edgeHandleY: tabState.settings.edgeHandleY },
        });
      };

      gripEl.addEventListener('pointermove', onMove);
      gripEl.addEventListener('pointerup', onUp);
    });

    mount.querySelector('#bft-edge-pin')?.addEventListener('click', () => {
      callbacks.onPinClick?.();
    });

    mount.querySelector('#bft-edge-popup')?.addEventListener('click', () => {
      callbacks.onPopupClick?.();
    });

    mount.querySelector('#bft-edge-disable')?.addEventListener('click', async () => {
      if (!host) {
        clearHostUi();
        return;
      }
      const updated = Array.from(new Set([...(tabState.settings.disabledHosts || []), host]));
      tabState.settings.disabledHosts = updated;
      await callbacks.sendMessage?.({ type: MSG.SAVE_SETTINGS, settings: { disabledHosts: updated } });
      clearHostUi();
    });
  }

  globalThis.__BFT_EDGE_DOCK = {
    showEdgeDock,
    showEdgeError,
  };
})();
