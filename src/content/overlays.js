(() => {
  if (globalThis.__BFT_CONTENT_OVERLAYS) return;

  const { getMount } = globalThis.__BFT_SHADOW_UI;

  function showParkedOverlay({ errorMessage = '', onDock, onSwitchMode }) {
    const mount = getMount();

    mount.innerHTML = `
      <div class="bft-parked-backdrop">
        <div class="bft-parked-panel" role="dialog" aria-label="Pinned tab status">
          <div class="bft-status-row">
            <span class="bft-status-dot" aria-hidden="true"></span>
            <span>Pinned in Always-on-Top PiP</span>
          </div>
          <h2>This tab is floating</h2>
          <p>The page is active inside the Always-on-Top PiP container. Audio on this tab is muted to avoid duplicate playback.</p>
          <div class="bft-actions">
            <button type="button" class="bft-btn bft-btn-primary" id="bft-dock-btn">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 12.5h10" />
                <path d="M8 2.5v7" />
                <path d="M5 6.5l3 3 3-3" />
              </svg>
              <span>Dock to Tab</span>
            </button>
            <button type="button" class="bft-btn" id="bft-switch-btn">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9.5 2.5h4v4" />
                <path d="M13.5 2.5L7.5 8.5" />
                <path d="M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7A1.5 1.5 0 0 0 12.5 12V9" />
              </svg>
              <span>Move to Popup</span>
            </button>
          </div>
          <div class="bft-error-note" id="bft-parked-err" style="display:none;"></div>
        </div>
      </div>
    `;

    const errEl = mount.querySelector('#bft-parked-err');
    if (errorMessage && errEl) {
      errEl.textContent = errorMessage;
      errEl.style.display = 'block';
    }

    mount.querySelector('#bft-dock-btn')?.addEventListener('click', () => onDock?.());
    mount.querySelector('#bft-switch-btn')?.addEventListener('click', () => onSwitchMode?.());
  }

  globalThis.__BFT_CONTENT_OVERLAYS = {
    showParkedOverlay,
  };
})();
