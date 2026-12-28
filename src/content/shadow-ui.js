(() => {
  if (globalThis.__BFT_SHADOW_UI) return;

  let shadowHost = null;
  let shadowRoot = null;
  let savedRootPaddingTop = null;
  let activeCleanup = null;

  function setPopupTopOffset(enabled) {
    const root = document.documentElement;
    if (!root) return;
    if (enabled) {
      if (savedRootPaddingTop === null) {
        savedRootPaddingTop = root.style.paddingTop || '';
      }
      root.style.paddingTop = '32px';
    } else if (savedRootPaddingTop !== null) {
      root.style.paddingTop = savedRootPaddingTop;
      savedRootPaddingTop = null;
    }
  }

  function setCleanup(fn) {
    if (typeof activeCleanup === 'function') {
      try {
        activeCleanup();
      } catch {}
    }
    activeCleanup = typeof fn === 'function' ? fn : null;
  }

  function ensureShadowRoot() {
    if (shadowRoot && document.documentElement.contains(shadowHost)) {
      return shadowRoot;
    }

    shadowHost = document.createElement('div');
    shadowHost.id = 'bft-shadow-host';
    shadowHost.style.all = 'initial';
    shadowRoot = shadowHost.attachShadow({ mode: 'open' });

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('src/content/tab-controller.css');
    shadowRoot.appendChild(link);

    const mount = document.createElement('div');
    mount.id = 'bft-ui-mount';
    shadowRoot.appendChild(mount);

    (document.body || document.documentElement).appendChild(shadowHost);
    return shadowRoot;
  }

  function getMount() {
    return ensureShadowRoot().getElementById('bft-ui-mount');
  }

  function getShadowRoot() {
    return shadowRoot;
  }

  function clearHostUi() {
    setCleanup(null);
    setPopupTopOffset(false);
    if (!shadowRoot) return;
    const mount = shadowRoot.getElementById('bft-ui-mount');
    if (mount) mount.innerHTML = '';
  }

  globalThis.__BFT_SHADOW_UI = {
    ensureShadowRoot,
    getMount,
    getShadowRoot,
    clearHostUi,
    setPopupTopOffset,
    setCleanup,
  };
})();