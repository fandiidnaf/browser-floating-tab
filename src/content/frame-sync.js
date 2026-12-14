(() => {
  // Only direct child frames of the PiP/Popup host represent the hosted tab.
  // Nested iframes inside a site (e.g. Google /_/bscframe) must never overwrite lastUrl.
  if (window === window.top || window.parent !== window.top) return;

  const STORAGE_KEY = '__bft_pip_opener_id';
  let openerTabId = null;

  const match = typeof window.name === 'string' && window.name.match(/^BFT_PIP_FRAME:(\d+)$/);
  if (match) {
    openerTabId = Number(match[1]);
    try {
      sessionStorage.setItem(STORAGE_KEY, String(openerTabId));
    } catch {
      // Ignore storage errors inside sandboxed frames.
    }
  } else {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) openerTabId = Number(saved);
    } catch {
      // Ignore storage errors.
    }
  }

  if (!openerTabId) return;

  let lastReportedUrl = '';
  let lastReportedTitle = '';

  function reportNavigation() {
    const url = window.location.href;
    const title = document.title;
    if (url === lastReportedUrl && title === lastReportedTitle) return;
    lastReportedUrl = url;
    lastReportedTitle = title;

    try {
      chrome.runtime.sendMessage({
        type: 'BFT_FRAME_NAVIGATED',
        openerTabId,
        url,
        title,
      });
    } catch {
      // Extension context may be unavailable during reload.
    }
  }

  reportNavigation();
  window.addEventListener('popstate', reportNavigation);
  window.addEventListener('hashchange', reportNavigation);
  window.addEventListener('load', reportNavigation);

  const origPushState = history.pushState;
  history.pushState = function (...args) {
    const result = origPushState.apply(this, args);
    setTimeout(reportNavigation, 0);
    return result;
  };

  const origReplaceState = history.replaceState;
  history.replaceState = function (...args) {
    const result = origReplaceState.apply(this, args);
    setTimeout(reportNavigation, 0);
    return result;
  };
})();
