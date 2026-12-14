import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createChromeMock } from './helpers/chrome-mock.js';

const frameSyncSource = fs.readFileSync(
  new URL('../src/content/frame-sync.js', import.meta.url),
  'utf8'
);

function runFrameSync({ isTop = false, parentIsTop = true, name = '', href, title = 'App', sharedStorage }) {
  const sentMessages = [];
  const storageMap = sharedStorage || new Map();

  const topRef = {};
  const winObj = {
    name,
    location: { href },
    addEventListener() {},
  };
  winObj.top = isTop ? winObj : topRef;
  winObj.parent = parentIsTop ? winObj.top : { parent: topRef };

  const sandbox = {
    window: winObj,
    document: { title },
    history: {
      pushState() {},
      replaceState() {},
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
        sendMessage(msg) {
          sentMessages.push(msg);
          return Promise.resolve({ ok: true });
        },
      },
    },
    setTimeout,
  };

  vm.runInNewContext(frameSyncSource, sandbox);
  return { sentMessages, storageMap };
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
