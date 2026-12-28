import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stub to test shared pip-shell modules without external dependencies.
class StubElement {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.className = '';
    this.id = '';
    this.style = {};
    this.dataset = {};
    this.listeners = new Map();
    this._textContent = '';
    this._innerHTML = '';
    this.attributes = new Map();
  }

  get classList() {
    const el = this;
    return {
      _set() {
        return new Set(el.className.split(/\s+/).filter(Boolean));
      },
      add(...cls) {
        const s = this._set();
        cls.forEach((c) => s.add(c));
        el.className = Array.from(s).join(' ');
      },
      remove(...cls) {
        const s = this._set();
        cls.forEach((c) => s.delete(c));
        el.className = Array.from(s).join(' ');
      },
      toggle(c, force) {
        const s = this._set();
        const shouldAdd = force !== undefined ? Boolean(force) : !s.has(c);
        if (shouldAdd) s.add(c);
        else s.delete(c);
        el.className = Array.from(s).join(' ');
      },
      contains(c) {
        return this._set().has(c);
      },
    };
  }

  set textContent(val) {
    this._textContent = String(val);
  }
  get textContent() {
    return this._textContent;
  }

  set innerHTML(val) {
    this._innerHTML = String(val);
    if (val === '') this.children = [];
  }
  get innerHTML() {
    return this._innerHTML;
  }

  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  append(...nodes) {
    for (const n of nodes) this.appendChild(n);
  }

  remove() {
    this._removed = true;
  }

  addEventListener(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, []);
    this.listeners.get(evt).push(fn);
  }

  _matchSelector(sel) {
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    const classMatch = sel.match(/^\.([a-zA-Z0-9_-]+)(?:\[data-tab-id="(\d+)"\])?$/);
    if (classMatch) {
      const hasClass = this.classList.contains(classMatch[1]);
      if (!classMatch[2]) return hasClass;
      return hasClass && this.dataset.tabId === classMatch[2];
    }
    if (sel === '[data-layout]') return 'layout' in this.dataset;
    if (sel === '[data-preset]') return 'preset' in this.dataset;
    return false;
  }

  querySelectorAll(sel) {
    const out = [];
    const walk = (node) => {
      for (const c of node.children) {
        if (c._matchSelector?.(sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }

  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }

  contains(target) {
    if (this === target) return true;
    return this.children.some((c) => c.contains?.(target));
  }
}

function createStubWindow() {
  const doc = {
    title: '',
    head: new StubElement('head'),
    body: new StubElement('body'),
    listeners: new Map(),
    createElement(tag) {
      return new StubElement(tag);
    },
    createElementNS(_ns, tag) {
      return new StubElement(tag);
    },
    addEventListener(evt, fn) {
      if (!this.listeners.has(evt)) this.listeners.set(evt, []);
      this.listeners.get(evt).push(fn);
    },
  };
  return { document: doc, resizeTo() {} };
}

globalThis.chrome = {
  runtime: {
    getURL(path) {
      return `chrome-extension://bft-test/${path}`;
    },
  },
};
globalThis.document = createStubWindow().document;
globalThis.window = globalThis;

await import('../src/shared/runtime-constants.js');
await import('../src/shared/dom-utils.js');
await import('../src/shared/pip-shell-popover.js');
await import('../src/shared/pip-shell-tabs.js');
await import('../src/shared/pip-shell.js');

test('dom-utils validates HTTP URLs and extracts hostnames safely', () => {
  const { isHttpUrl, getHostname } = globalThis.__BFT_DOM_UTILS;
  assert.equal(isHttpUrl('https://github.com/test'), true);
  assert.equal(isHttpUrl('http://localhost:3000'), true);
  assert.equal(isHttpUrl('chrome://settings'), false);
  assert.equal(getHostname('https://docs.example.com/a/b'), 'docs.example.com');
  assert.equal(getHostname('not-a-url'), '');
});

test('pip-shell manages multi-tab frames, metadata sync, layout, and opacity', () => {
  const win = createStubWindow();
  const shell = globalThis.__BFT_CREATE_PIP_SHELL(
    win,
    { pipOpacity: 1, pipTabLayout: 'horizontal' },
    {}
  );

  shell.addTab({ tabId: 1, url: 'https://one.dev', title: 'One' });
  shell.addTab({ tabId: 2, url: 'https://two.dev', title: 'Two' });
  assert.equal(shell.getTabs().length, 2);

  const stage = win.document.body.querySelector('#pip-stage');
  assert.equal(stage.children.length, 2);
  assert.equal(stage.children[1].classList.contains('active'), true);

  shell.focusTab(1);
  assert.equal(stage.children[0].classList.contains('active'), true);

  shell.syncMetadata([{ tabId: 1, title: 'One Updated', favIconUrl: 'https://one.dev/fav.ico' }]);
  assert.equal(shell.getTabs()[0].title, 'One Updated');

  shell.updateSettings({ pipTabLayout: 'vertical', pipOpacity: 0.65 });
  const rootShell = win.document.body.querySelector('#pip-shell');
  assert.equal(rootShell.classList.contains('layout-vertical'), true);
  assert.equal(stage.style.opacity, '0.65');

  const remaining = shell.removeTab(1);
  assert.equal(remaining, 1);
  assert.equal(shell.getTabs()[0].tabId, 2);
});

test('pip-shell tracks per-tab back/forward state, disabled buttons, and URL fallback', async () => {
  const win = createStubWindow();
  const historyCalls = [];
  const shell = globalThis.__BFT_CREATE_PIP_SHELL(
    win,
    { pipOpacity: 1, pipTabLayout: 'horizontal' },
    {
      async onNavigateHistory(tabId, delta) {
        historyCalls.push({ tabId, delta });
        return { ok: false, fallback: true };
      },
    }
  );

  shell.addTab({ tabId: 10, url: 'https://pub.dev/', title: 'pub.dev' });
  const btnBack = win.document.body.querySelector('#pip-btn-back');
  const btnForward = win.document.body.querySelector('#pip-btn-forward');
  assert.equal(btnBack.disabled, true);
  assert.equal(btnForward.disabled, true);

  shell.updateHistoryState({ tabId: 10, url: 'https://pub.dev/packages/http', title: 'http' });
  assert.equal(btnBack.disabled, false);
  assert.equal(btnForward.disabled, true);

  // Trigger back button click -> fallback updates iframe src and enables Forward
  for (const fn of btnBack.listeners.get('click') || []) {
    await fn();
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(historyCalls, [{ tabId: 10, delta: -1 }]);
  assert.equal(btnBack.disabled, true);
  assert.equal(btnForward.disabled, false);
  const frame = win.document.body.querySelector('.pip-frame[data-tab-id="10"]');
  assert.equal(frame.src, 'https://pub.dev/');

  // Trigger forward button click
  for (const fn of btnForward.listeners.get('click') || []) {
    await fn();
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(frame.src, 'https://pub.dev/packages/http');
  assert.equal(btnBack.disabled, false);
  assert.equal(btnForward.disabled, true);
});
