import test from 'node:test';
import assert from 'node:assert/strict';
import { createChromeMock } from './helpers/chrome-mock.js';

globalThis.__BFT_SKIP_AUTO_INIT__ = true;
globalThis.chrome = createChromeMock();

const { DNR_RULE_IDS, MSG } = await import('../src/shared/constants.js');
const { syncDnrRules } = await import('../src/background/dnr.js');
const {
  getSettings,
  saveSettings,
  setFloatingTabs,
  setPipHostTabId,
  withStateLock,
} = await import('../src/background/state.js');
const { buildExtensionState } = await import('../src/background/service-worker.js');

test('withStateLock serializes concurrent mutations in order', async () => {
  const order = [];
  await Promise.all([
    withStateLock(async () => {
      await new Promise((r) => setTimeout(r, 15));
      order.push(1);
    }),
    withStateLock(async () => {
      order.push(2);
    }),
  ]);
  assert.deepEqual(order, [1, 2]);
});

test('syncDnrRules activates rule 9001 only for PiP and removes it for Popup or empty state', async () => {
  const mock = createChromeMock();
  globalThis.chrome = mock;

  await syncDnrRules({ 10: { mode: 'pip' } }, null);
  assert.equal(mock._debug.sessionRules.has(DNR_RULE_IDS.STRIP_FRAME_HEADERS), true);

  await syncDnrRules({ 10: { mode: 'popup' } }, null);
  assert.equal(mock._debug.sessionRules.has(DNR_RULE_IDS.STRIP_FRAME_HEADERS), false);

  await syncDnrRules({}, 99);
  assert.equal(mock._debug.sessionRules.has(DNR_RULE_IDS.STRIP_FRAME_HEADERS), true);
});

test('saveSettings merges partial settings and broadcasts updates', async () => {
  const mock = createChromeMock();
  const hostMessages = [];
  const tabMessages = [];
  mock._debug.setTabMessageHandler(99, (msg) => {
    hostMessages.push(msg);
    return { ok: true };
  });
  mock._debug.setTabMessageHandler(11, (msg) => {
    tabMessages.push(msg);
    return { ok: true };
  });
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 11, url: 'https://example.com', active: true }],
  });
  globalThis.chrome = mock;

  await setPipHostTabId(99);
  const updated = await saveSettings({ width: 600, pipTabLayout: 'vertical' });
  assert.equal(updated.width, 600);
  assert.equal(updated.pipTabLayout, 'vertical');

  const stored = await getSettings();
  assert.equal(stored.width, 600);
  assert.ok(hostMessages.some((m) => m.type === MSG.UPDATE_PIP_SETTINGS));
  assert.ok(tabMessages.some((m) => m.type === MSG.REFRESH_CONTENT_UI));
});

test('buildExtensionState prunes missing tabs and sorts floatingList by addedAt', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 1, url: 'https://one.dev', title: 'One', active: true },
      { id: 2, url: 'https://two.dev', title: 'Two', active: false },
    ],
  });
  globalThis.chrome = mock;

  await setFloatingTabs({
    2: { mode: 'popup', addedAt: 200, title: 'Two', lastUrl: 'https://two.dev' },
    999: { mode: 'pip', addedAt: 50, title: 'Ghost', lastUrl: 'https://ghost.dev' },
    1: { mode: 'pip', addedAt: 100, title: 'One', lastUrl: 'https://one.dev' },
  });

  const state = await buildExtensionState();
  assert.equal(state.floatingList.length, 2);
  assert.deepEqual(
    state.floatingList.map((i) => i.tabId),
    [1, 2]
  );
  assert.equal(state.activeTab.id, 1);
});
