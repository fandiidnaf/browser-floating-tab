import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createChromeMock } from './helpers/chrome-mock.js';

const frameSyncSource = fs.readFileSync(
  new URL('../src/content/frame-sync.js', import.meta.url),
  'utf8'
);

function runFrameSync({
  isTop = false,
  parentIsTop = true,
  name = '',
  href,
  title = 'App',
  sharedStorage,
  innerWidth = 480,
  scrollingEl = null,
  navigation = undefined,
}) {
  const sentMessages = [];
  const storageMap = sharedStorage || new Map();
  const listeners = new Map();
  const messageListeners = [];
  const historyCalls = [];

  const topRef = {};
  const winObj = {
    name,
    innerWidth,
    location: { href },
    navigation,
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    getComputedStyle() {
      return { overflowX: 'visible' };
    },
  };
  winObj.top = isTop ? winObj : topRef;
  winObj.parent = parentIsTop ? winObj.top : { parent: topRef };

  const docObj = {
    title,
    scrollingElement: scrollingEl || { scrollWidth: 480, clientWidth: 480, scrollLeft: 0 },
    documentElement: scrollingEl || { scrollWidth: 480, clientWidth: 480, scrollLeft: 0 },
    body: null,
  };

  const sandbox = {
    window: winObj,
    document: docObj,
    history: {
      pushState() {},
      replaceState() {},
      go(delta) {
        historyCalls.push(delta);
      },
    },
    sessionStorage: {
      getItem(k) {
        return storageMap.has(k) ? storageMap.get(k) : null;
      },
      setItem(k, v) {
        storageMap.set(k, String(v));
      },
    },
    chrome: {
      runtime: {
        onMessage: {
          addListener(fn) {
            messageListeners.push(fn);
          },
        },
        sendMessage(msg) {
          sentMessages.push(msg);
          return Promise.resolve({ ok: true });
        },
      },
    },
    setTimeout,
    clearTimeout,
  };

  vm.runInNewContext(frameSyncSource, sandbox);

  function emit(evt, eventObj = {}) {
    for (const fn of listeners.get(evt) || []) {
      fn(eventObj);
    }
  }

  function sendRuntimeMessage(msg) {
    let response;
    for (const fn of messageListeners) {
      fn(msg, {}, (res) => {
        response = res;
      });
    }
    return response;
  }

  return { sentMessages, storageMap, historyCalls, emit, sendRuntimeMessage };
}

test('frame-sync reports navigation for direct child PiP frame and ignores nested child iframes like /_/bscframe', () => {
  const sharedStorage = new Map();

  // Direct child iframe of PiP host loads Gemini app
  const direct = runFrameSync({
    isTop: false,
    parentIsTop: true,
    name: 'BFT_PIP_FRAME:77',
    href: 'https://gemini.google.com/app?hl=id',
    title: 'Gemini',
    sharedStorage,
  });

  assert.equal(direct.sentMessages.length, 1);
  assert.equal(direct.sentMessages[0].openerTabId, 77);
  assert.equal(direct.sentMessages[0].url, 'https://gemini.google.com/app?hl=id');

  // Nested hidden same-origin child iframe created by Gemini (parent !== top)
  const nested = runFrameSync({
    isTop: false,
    parentIsTop: false,
    name: '',
    href: 'https://gemini.google.com/_/bscframe',
    title: '',
    sharedStorage,
  });

  assert.equal(nested.sentMessages.length, 0);
});

test('frame-sync handles FRAME_HISTORY_GO and edge/trackpad swipe gestures with scroll guard', () => {
  const scrollable = { scrollWidth: 900, clientWidth: 480, scrollLeft: 120, nodeType: 1 };
  const direct = runFrameSync({
    name: 'BFT_PIP_FRAME:42',
    href: 'https://pub.dev/packages/http',
    title: 'http package',
    innerWidth: 480,
    scrollingEl: scrollable,
  });

  // Direct history command
  const goRes = direct.sendRuntimeMessage({ type: 'BFT_FRAME_HISTORY_GO', delta: -1 });
  assert.equal(goRes.ok, true);
  assert.deepEqual(direct.historyCalls, [-1]);

  // Wheel swipe while scrollable container still has scrollLeft > 0 must NOT navigate
  direct.emit('wheel', { deltaX: -140, deltaY: 0, ctrlKey: false, target: scrollable });
  assert.deepEqual(direct.historyCalls, [-1]);

  // Once at left edge (scrollLeft === 0), wheel swipe navigates Back (-1)
  scrollable.scrollLeft = 0;
  direct.emit('wheel', { deltaX: -120, deltaY: 0, ctrlKey: false, target: scrollable });
  assert.deepEqual(direct.historyCalls, [-1, -1]);

  // Edge drag inside 24px left zone triggers Back after fresh cooldown window
  const dragFrame = runFrameSync({
    name: 'BFT_PIP_FRAME:43',
    href: 'https://pub.dev/packages/dio',
    title: 'dio package',
    innerWidth: 480,
  });
  dragFrame.emit('pointerdown', { isPrimary: true, pointerType: 'mouse', button: 0, pointerId: 1, clientX: 12, clientY: 200 });
  dragFrame.emit('pointermove', { pointerId: 1, clientX: 98, clientY: 205 });
  dragFrame.emit('pointerup', { pointerId: 1, clientX: 98, clientY: 205 });
  assert.deepEqual(dragFrame.historyCalls, [-1]);

  // Keyboard shortcut Cmd+[ triggers Back, ignored inside input elements
  const keyFrame = runFrameSync({
    name: 'BFT_PIP_FRAME:44',
    href: 'https://pub.dev/packages/riverpod',
    title: 'riverpod',
  });
  let prevented = false;
  keyFrame.emit('keydown', {
    metaKey: true,
    shiftKey: false,
    altKey: false,
    key: '[',
    target: { tagName: 'INPUT' },
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, false);
  assert.deepEqual(keyFrame.historyCalls, []);

  keyFrame.emit('keydown', {
    metaKey: true,
    shiftKey: false,
    altKey: false,
    key: '[',
    target: { tagName: 'DIV' },
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(keyFrame.historyCalls, [-1]);
});

test('service-worker FRAME_NAVIGATED ignores /_/bscframe even if sent directly', async () => {
  globalThis.__BFT_SKIP_AUTO_INIT__ = true;
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 88, url: 'https://gemini.google.com/app?hl=id', title: 'Gemini', active: true }],
  });
  globalThis.chrome = mock;

  const { MSG } = await import('../src/shared/constants.js');
  const { getFloatingTabs, setFloatingTabs } = await import('../src/background/state.js');
  const { createMessageHandler } = await import('../src/background/service-worker.js');

  await setFloatingTabs({
    88: {
      mode: 'pip',
      lastUrl: 'https://gemini.google.com/app?hl=id',
      title: 'Gemini',
    },
  });

  const handler = createMessageHandler();
  const res = await handler(
    {
      type: MSG.FRAME_NAVIGATED,
      openerTabId: 88,
      url: 'https://gemini.google.com/_/bscframe',
      title: '',
    },
    {}
  );

  assert.equal(res.ignored, true);
  assert.equal((await getFloatingTabs())[88].lastUrl, 'https://gemini.google.com/app?hl=id');
});

test('service-worker stores frameId on FRAME_NAVIGATED and routes PIP_NAVIGATE_HISTORY to exact frameId', async () => {
  globalThis.__BFT_SKIP_AUTO_INIT__ = true;
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 91, url: 'https://pub.dev/', title: 'pub.dev', active: true }],
  });

  const received = [];
  mock._debug.setTabMessageHandler(200, (payload, options) => {
    received.push({ payload, options });
    return { ok: true };
  });
  globalThis.chrome = mock;

  const { MSG } = await import('../src/shared/constants.js');
  const { getFloatingTabs, setFloatingTabs } = await import('../src/background/state.js');
  const { createMessageHandler } = await import('../src/background/service-worker.js');

  await setFloatingTabs({
    91: {
      mode: 'pip',
      lastUrl: 'https://pub.dev/',
      title: 'pub.dev',
    },
  });

  const handler = createMessageHandler();
  await handler(
    {
      type: MSG.FRAME_NAVIGATED,
      openerTabId: 91,
      url: 'https://pub.dev/packages/http',
      title: 'http',
      navType: 'load',
      canGoBack: true,
      canGoForward: false,
    },
    { tab: { id: 200 }, frameId: 17 }
  );

  const entry = (await getFloatingTabs())[91];
  assert.equal(entry.frameHostTabId, 200);
  assert.equal(entry.frameId, 17);

  const navRes = await handler({ type: MSG.PIP_NAVIGATE_HISTORY, tabId: 91, delta: -1 }, {});
  assert.equal(navRes.ok, true);
  assert.equal(navRes.delivered, true);

  const goCall = received.find((r) => r.payload.type === MSG.FRAME_HISTORY_GO);
  assert.ok(goCall);
  assert.equal(goCall.options.frameId, 17);
  assert.equal(goCall.payload.delta, -1);

  // Unreachable frame returns fallback: true
  await setFloatingTabs({
    92: { mode: 'pip', lastUrl: 'https://example.com', title: 'Example' },
  });
  const fallbackRes = await handler({ type: MSG.PIP_NAVIGATE_HISTORY, tabId: 92, delta: -1 }, {});
  assert.equal(fallbackRes.ok, false);
  assert.equal(fallbackRes.fallback, true);
});

test('service-worker routes FRAME_HISTORY_STATE to pipHostTabId when PiP window has a distinct sender tabId', async () => {
  globalThis.__BFT_SKIP_AUTO_INIT__ = true;
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 95, url: 'https://pub.dev/', title: 'pub.dev', active: true }],
  });

  const hostReceived = [];
  const pipWindowReceived = [];
  mock._debug.setTabMessageHandler(200, (payload, options) => {
    hostReceived.push({ payload, options });
    return { ok: true };
  });
  mock._debug.setTabMessageHandler(300, (payload, options) => {
    pipWindowReceived.push({ payload, options });
    return { ok: true };
  });
  globalThis.chrome = mock;

  const { MSG } = await import('../src/shared/constants.js');
  const { getFloatingTabs, setFloatingTabs, setPipHostTabId } = await import('../src/background/state.js');
  const { createMessageHandler } = await import('../src/background/service-worker.js');

  await setPipHostTabId(200);
  await setFloatingTabs({
    95: {
      mode: 'pip',
      lastUrl: 'https://pub.dev/',
      title: 'pub.dev',
    },
  });

  const handler = createMessageHandler();
  // In Brave/Chromium, Document PiP iframe reports from its own tabId (300),
  // distinct from the host tab that owns pipShell (200).
  await handler(
    {
      type: MSG.FRAME_NAVIGATED,
      openerTabId: 95,
      url: 'https://pub.dev/packages/dio',
      title: 'dio',
      navType: 'load',
      canGoBack: false,
      canGoForward: false,
    },
    { tab: { id: 300 }, frameId: 4 }
  );

  // Allow fire-and-forget sendToHostTab promise to settle.
  await new Promise((resolve) => setTimeout(resolve, 10));

  const entry = (await getFloatingTabs())[95];
  assert.equal(entry.frameHostTabId, 300);
  assert.equal(entry.frameId, 4);

  const stateMsgOnHost = hostReceived.find((r) => r.payload.type === MSG.FRAME_HISTORY_STATE);
  assert.ok(stateMsgOnHost, 'FRAME_HISTORY_STATE must be delivered to pipHostTabId (200)');
  assert.equal(stateMsgOnHost.payload.url, 'https://pub.dev/packages/dio');
  assert.equal(
    pipWindowReceived.some((r) => r.payload.type === MSG.FRAME_HISTORY_STATE),
    false,
    'FRAME_HISTORY_STATE must NOT be sent to the PiP window tabId (300)'
  );

  // History navigation command must target the iframe's actual tabId (300) and frameId (4).
  const navRes = await handler({ type: MSG.PIP_NAVIGATE_HISTORY, tabId: 95, delta: -1 }, {});
  assert.equal(navRes.ok, true);
  assert.equal(navRes.delivered, true);

  const goMsgOnPipWin = pipWindowReceived.find((r) => r.payload.type === MSG.FRAME_HISTORY_GO);
  assert.ok(goMsgOnPipWin, 'FRAME_HISTORY_GO must target sender.tab.id (300)');
  assert.equal(goMsgOnPipWin.options.frameId, 4);
  assert.equal(goMsgOnPipWin.payload.delta, -1);
});

test('frame-sync falls back to host history request when Document PiP disables native iframe history', async () => {
  const frame = runFrameSync({
    name: 'BFT_PIP_FRAME:55',
    href: 'https://pub.dev/packages/dio',
    title: 'dio',
    navigation: { canGoBack: false, canGoForward: false },
  });

  // Direct command from SW must tell pip-shell to use URL stack fallback.
  const goRes = frame.sendRuntimeMessage({ type: 'BFT_FRAME_HISTORY_GO', delta: -1 });
  assert.equal(goRes.ok, false);
  assert.equal(goRes.navigated, false);
  assert.equal(goRes.reason, 'no-native-history');
  assert.deepEqual(frame.historyCalls, []);

  // Trackpad wheel swipe must emit BFT_FRAME_HISTORY_REQUEST instead of no-op history.go(-1).
  frame.emit('wheel', { deltaX: -120, deltaY: 0, ctrlKey: false, target: { scrollWidth: 480, clientWidth: 480, scrollLeft: 0, nodeType: 1 } });
  const reqMsg = frame.sentMessages.find((m) => m.type === 'BFT_FRAME_HISTORY_REQUEST');
  assert.ok(reqMsg);
  assert.equal(reqMsg.openerTabId, 55);
  assert.equal(reqMsg.delta, -1);

  // Service worker forwards FRAME_HISTORY_REQUEST to pipHostTabId and honors navigated:false fallback.
  globalThis.__BFT_SKIP_AUTO_INIT__ = true;
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 55, url: 'https://pub.dev/packages/dio', title: 'dio', active: true }],
  });
  const hostReceived = [];
  mock._debug.setTabMessageHandler(200, (payload) => {
    hostReceived.push(payload);
    return { ok: true };
  });
  mock._debug.setTabMessageHandler(300, () => ({ ok: false, navigated: false, reason: 'no-native-history' }));
  globalThis.chrome = mock;

  const { MSG } = await import('../src/shared/constants.js');
  const { setFloatingTabs, setPipHostTabId } = await import('../src/background/state.js');
  const { createMessageHandler } = await import('../src/background/service-worker.js');

  await setPipHostTabId(200);
  await setFloatingTabs({
    55: { mode: 'pip', lastUrl: 'https://pub.dev/packages/dio', title: 'dio', frameHostTabId: 300, frameId: 4 },
  });

  const handler = createMessageHandler();
  const navRes = await handler({ type: MSG.PIP_NAVIGATE_HISTORY, tabId: 55, delta: -1 }, {});
  assert.equal(navRes.ok, false);
  assert.equal(navRes.fallback, true);

  await handler({ type: MSG.FRAME_HISTORY_REQUEST, openerTabId: 55, delta: -1 }, { tab: { id: 300 }, frameId: 4 });
  const hostNav = hostReceived.find((m) => m.type === MSG.PIP_HOST_NAVIGATE_HISTORY);
  assert.ok(hostNav);
  assert.equal(hostNav.openerTabId, 55);
  assert.equal(hostNav.delta, -1);
});
