(() => {
  if (globalThis.__BFT_DOM_UTILS) return;

  function isHttpUrl(url) {
    return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
  }

  function getHostname(url) {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  }

  function createSvg(pathMarkup, { viewBox = '0 0 16 16', strokeWidth = '1.75', doc = document } = {}) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', strokeWidth);
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = pathMarkup;
    return svg;
  }

  function createTabIcon(tab, isActive, doc = document) {
    if (tab?.favIconUrl) {
      const img = doc.createElement('img');
      img.className = 'pip-tab-fav';
      img.src = tab.favIconUrl;
      img.alt = '';
      return img;
    }
    const svg = createSvg('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6h12"/>', { doc });
    if (isActive) svg.style.color = 'var(--pip-accent)';
    return svg;
  }

  globalThis.__BFT_DOM_UTILS = {
    isHttpUrl,
    getHostname,
    createSvg,
    createTabIcon,
  };
})();
