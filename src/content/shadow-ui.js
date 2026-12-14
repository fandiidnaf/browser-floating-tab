(() => {
  if (globalThis.__BFT_SHADOW_UI) return;

  let shadowHost = null;
  let shadowRoot = null;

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
    if (!shadowRoot) return;
    const mount = shadowRoot.getElementById('bft-ui-mount');
    if (mount) mount.innerHTML = '';
  }

  globalThis.__BFT_SHADOW_UI = {
    ensureShadowRoot,
    getMount,
    getShadowRoot,
    clearHostUi,
  };
})();
