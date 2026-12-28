(() => {
  // Only direct child frames of the PiP/Popup host represent the hosted tab.
  // Nested iframes inside a site (e.g. Google /_/bscframe) must never overwrite lastUrl.
  if (window === window.top || window.parent !== window.top) return;

  const STORAGE_KEY = '__bft_pip_opener_id';
  const EDGE_ZONE_PX = 24;
  const EDGE_SWIPE_THRESHOLD_PX = 72;
  const WHEEL_SWIPE_THRESHOLD_PX = 90;
  const SWIPE_COOLDOWN_MS = 700;
  const WHEEL_RESET_MS = 220;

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
  let lastReportedBack = null;
  let lastReportedForward = null;

  function getNavigationFlags() {
    try {
      const nav = window.navigation;
      if (nav && typeof nav.canGoBack === 'boolean' && typeof nav.canGoForward === 'boolean') {
        return { canGoBack: nav.canGoBack, canGoForward: nav.canGoForward };
      }
    } catch {}
    return { canGoBack: null, canGoForward: null };
  }

  function reportNavigation(navType = 'load') {
    const url = window.location.href;
    const title = document.title;
    const { canGoBack, canGoForward } = getNavigationFlags();

    if (
      url === lastReportedUrl &&
      title === lastReportedTitle &&
      canGoBack === lastReportedBack &&
      canGoForward === lastReportedForward
    ) {
      return;
    }

    lastReportedUrl = url;
    lastReportedTitle = title;
    lastReportedBack = canGoBack;
    lastReportedForward = canGoForward;

    try {
      chrome.runtime.sendMessage({
        type: 'BFT_FRAME_NAVIGATED',
        openerTabId,
        url,
        title,
        navType,
        canGoBack,
        canGoForward,
      });
    } catch {
      // Extension context may be unavailable during reload.
    }
  }

  function canUseNativeHistory(delta) {
    const flags = getNavigationFlags();
    if (delta === -1 && typeof flags.canGoBack === 'boolean') {
      return flags.canGoBack;
    }
    if (delta === 1 && typeof flags.canGoForward === 'boolean') {
      return flags.canGoForward;
    }
    // When Navigation API is unavailable, let history.go run as best effort.
    return true;
  }

  function requestHostHistory(delta) {
    try {
      chrome.runtime.sendMessage({
        type: 'BFT_FRAME_HISTORY_REQUEST',
        openerTabId,
        delta,
      });
      return true;
    } catch {
      return false;
    }
  }

  function goHistory(delta, { allowHostFallback = true } = {}) {
    if (delta !== -1 && delta !== 1) return false;
    try {
      if (!canUseNativeHistory(delta)) {
        if (allowHostFallback) {
          return requestHostHistory(delta);
        }
        return false;
      }

      const hist = window.history || (typeof history !== 'undefined' ? history : null);
      if (!hist || typeof hist.go !== 'function') {
        return allowHostFallback ? requestHostHistory(delta) : false;
      }
      hist.go(delta);
      setTimeout(() => reportNavigation('history'), 80);
      return true;
    } catch {
      return allowHostFallback ? requestHostHistory(delta) : false;
    }
  }

  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(target.isContentEditable);
  }

  function canScrollHorizontally(target, deltaX) {
    const scrollingEl = document.scrollingElement || document.documentElement;
    let node = target && target.nodeType === 1 ? target : scrollingEl;

    while (node) {
      const scrollWidth = Number(node.scrollWidth) || 0;
      const clientWidth = Number(node.clientWidth) || 0;
      const scrollLeft = Number(node.scrollLeft) || 0;

      if (scrollWidth > clientWidth + 1) {
        let isScrollable = node === scrollingEl;
        if (!isScrollable && typeof window.getComputedStyle === 'function') {
          try {
            const ox = window.getComputedStyle(node).overflowX;
            isScrollable = ox === 'auto' || ox === 'scroll' || ox === 'overlay';
          } catch {}
        }

        if (isScrollable) {
          if (deltaX < 0 && scrollLeft > 0) return true;
          if (deltaX > 0 && scrollLeft + clientWidth < scrollWidth - 1) return true;
        }
      }

      if (node === scrollingEl) break;
      node = node.parentElement || (node === document.body ? scrollingEl : null);
    }

    return false;
  }

  // Lazy visual chevron indicator rendered only while swiping.
  let indicatorEl = null;
  let indicatorHideTimer = null;

  function ensureIndicator() {
    if (indicatorEl || typeof document.createElement !== 'function') return indicatorEl;
    const root = document.body || document.documentElement;
    if (!root || typeof root.appendChild !== 'function') return null;

    const el = document.createElement('div');
    el.id = 'bft-swipe-indicator';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = [
      'position:fixed',
      'top:50%',
      'width:36px',
      'height:36px',
      'border-radius:999px',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'pointer-events:none',
      'z-index:2147483647',
      'opacity:0',
      'transition:opacity 0.14s ease, background 0.14s ease, border-color 0.14s ease',
      'box-shadow:0 6px 18px rgba(0,0,0,0.22)',
      'border:1px solid rgba(17,24,39,0.18)',
      'background:rgba(255,255,255,0.92)',
      'color:#111318',
    ].join(';');

    root.appendChild(el);
    indicatorEl = el;
    return el;
  }

  function updateIndicator(direction, progress, ready) {
    const el = ensureIndicator();
    if (!el) return;

    clearTimeout(indicatorHideTimer);
    const clamped = Math.max(0, Math.min(1, progress));
    const offset = Math.round(-44 + clamped * 58);
    const isDark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (direction === 'back') {
      el.style.left = '0px';
      el.style.right = '';
      el.style.transform = `translate(${offset}px, -50%)`;
      el.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5L5.5 8l4.5 4.5"/></svg>';
    } else {
      el.style.right = '0px';
      el.style.left = '';
      el.style.transform = `translate(${-offset}px, -50%)`;
      el.innerHTML =
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>';
    }

    el.style.opacity = clamped > 0.08 ? '1' : '0';
    if (ready) {
      el.style.background = isDark ? '#3b82f6' : '#2563eb';
      el.style.borderColor = 'transparent';
      el.style.color = '#ffffff';
    } else {
      el.style.background = isDark ? 'rgba(24,27,34,0.92)' : 'rgba(255,255,255,0.92)';
      el.style.borderColor = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(17,24,39,0.18)';
      el.style.color = isDark ? '#f1f3f5' : '#111318';
    }
  }

  function hideIndicator() {
    if (!indicatorEl) return;
    indicatorEl.style.opacity = '0';
    clearTimeout(indicatorHideTimer);
    indicatorHideTimer = setTimeout(() => {
      if (indicatorEl) {
        indicatorEl.style.transform = 'translate(-60px, -50%)';
      }
    }, 160);
  }

  // Listen for direct history commands sent to this exact frameId.
  try {
    chrome.runtime.onMessage?.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'BFT_FRAME_HISTORY_GO') {
        const navigated = goHistory(msg.delta === 1 ? 1 : -1, { allowHostFallback: false });
        sendResponse(
          navigated
            ? { ok: true, navigated: true }
            : { ok: false, navigated: false, reason: 'no-native-history' }
        );
        return false;
      }
      return false;
    });
  } catch {}

  // Initial report + navigation listeners.
  reportNavigation('load');
  window.addEventListener('popstate', () => reportNavigation('popstate'));
  window.addEventListener('hashchange', () => reportNavigation('hashchange'));
  window.addEventListener('load', () => reportNavigation('load'));

  try {
    window.navigation?.addEventListener?.('currententrychange', () => {
      reportNavigation('history');
    });
  } catch {}

  if (typeof history !== 'undefined') {
    const origPushState = history.pushState;
    if (typeof origPushState === 'function') {
      history.pushState = function (...args) {
        const result = origPushState.apply(this, args);
        setTimeout(() => reportNavigation('pushState'), 0);
        return result;
      };
    }

    const origReplaceState = history.replaceState;
    if (typeof origReplaceState === 'function') {
      history.replaceState = function (...args) {
        const result = origReplaceState.apply(this, args);
        setTimeout(() => reportNavigation('replaceState'), 0);
        return result;
      };
    }
  }

  // Keyboard shortcuts inside PiP iframe.
  window.addEventListener('keydown', (e) => {
    if (isEditableTarget(e.target)) return;

    const cmdBack = e.metaKey && !e.shiftKey && !e.altKey && e.key === '[';
    const cmdFwd = e.metaKey && !e.shiftKey && !e.altKey && e.key === ']';
    const altBack = e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowLeft';
    const altFwd = e.altKey && !e.metaKey && !e.ctrlKey && e.key === 'ArrowRight';

    if (cmdBack || altBack) {
      e.preventDefault();
      goHistory(-1);
    } else if (cmdFwd || altFwd) {
      e.preventDefault();
      goHistory(1);
    }
  });

  // Two-finger trackpad horizontal wheel swipe at scroll edge.
  let wheelAccumX = 0;
  let wheelDirection = null;
  let wheelResetTimer = null;
  let swipeCooldownUntil = 0;

  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return;
      if (Date.now() < swipeCooldownUntil) {
        wheelAccumX = 0;
        wheelDirection = null;
        return;
      }

      const absX = Math.abs(e.deltaX || 0);
      const absY = Math.abs(e.deltaY || 0);
      if (absX < 2 || absX <= absY * 1.4) return;

      if (canScrollHorizontally(e.target, e.deltaX)) {
        wheelAccumX = 0;
        wheelDirection = null;
        hideIndicator();
        return;
      }

      const dir = e.deltaX < 0 ? 'back' : 'forward';
      if (wheelDirection && wheelDirection !== dir) {
        wheelAccumX = 0;
      }
      wheelDirection = dir;
      wheelAccumX += absX;

      const progress = wheelAccumX / WHEEL_SWIPE_THRESHOLD_PX;
      const ready = wheelAccumX >= WHEEL_SWIPE_THRESHOLD_PX;
      updateIndicator(dir, progress, ready);

      clearTimeout(wheelResetTimer);
      wheelResetTimer = setTimeout(() => {
        wheelAccumX = 0;
        wheelDirection = null;
        hideIndicator();
      }, WHEEL_RESET_MS);

      if (ready) {
        swipeCooldownUntil = Date.now() + SWIPE_COOLDOWN_MS;
        wheelAccumX = 0;
        wheelDirection = null;
        hideIndicator();
        goHistory(dir === 'back' ? -1 : 1);
      }
    },
    { passive: true }
  );

  // 24px left/right edge drag swipe (pointer events cover mouse + touch + stylus).
  let edgeDrag = null;

  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (Date.now() < swipeCooldownUntil) return;

      const width = Number(window.innerWidth) || 0;
      if (!width) return;

      let direction = null;
      if (e.clientX <= EDGE_ZONE_PX) {
        direction = 'back';
      } else if (e.clientX >= width - EDGE_ZONE_PX) {
        direction = 'forward';
      }
      if (!direction) return;

      const scrollDeltaDir = direction === 'back' ? -1 : 1;
      if (canScrollHorizontally(e.target, scrollDeltaDir)) return;

      edgeDrag = {
        pointerId: e.pointerId,
        direction,
        startX: e.clientX,
        startY: e.clientY,
        distance: 0,
      };
    },
    { passive: true }
  );

  window.addEventListener(
    'pointermove',
    (e) => {
      if (!edgeDrag || e.pointerId !== edgeDrag.pointerId) return;
      const dx = e.clientX - edgeDrag.startX;
      const dy = e.clientY - edgeDrag.startY;

      if (Math.abs(dy) > Math.abs(dx) * 1.1 && Math.abs(dy) > 12) {
        edgeDrag = null;
        hideIndicator();
        return;
      }

      const directed = edgeDrag.direction === 'back' ? dx : -dx;
      if (directed <= 0) {
        edgeDrag.distance = 0;
        hideIndicator();
        return;
      }

      edgeDrag.distance = directed;
      const progress = directed / EDGE_SWIPE_THRESHOLD_PX;
      updateIndicator(edgeDrag.direction, progress, directed >= EDGE_SWIPE_THRESHOLD_PX);
    },
    { passive: true }
  );

  function finishEdgeDrag(e) {
    if (!edgeDrag || e.pointerId !== edgeDrag.pointerId) return;
    const { direction, distance } = edgeDrag;
    edgeDrag = null;
    hideIndicator();

    if (distance >= EDGE_SWIPE_THRESHOLD_PX) {
      swipeCooldownUntil = Date.now() + SWIPE_COOLDOWN_MS;
      goHistory(direction === 'back' ? -1 : 1);
    }
  }

  window.addEventListener('pointerup', finishEdgeDrag, { passive: true });
  window.addEventListener('pointercancel', finishEdgeDrag, { passive: true });
})();