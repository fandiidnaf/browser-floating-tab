import test from 'node:test';
import assert from 'node:assert/strict';
import { createChromeMock } from './helpers/chrome-mock.js';

globalThis.__BFT_SKIP_AUTO_INIT__ = true;
globalThis.chrome = createChromeMock();

const { MSG } = await import('../src/shared/constants.js');
const { getFloatingTabs, getPipHostTabId, setControllerIds } = await import('../src/background/state.js');
const {
  handlePipSessionEnded,
  joinExistingPip,
  listAvailableNormalTabs,
  registerControllerPip,
  registerPipHost,
} = await import('../src/background/pip-manager.js');
const { registerBackgroundListeners } = await import('../src/background/service-worker.js');

test('registerControllerPip + joinExistingPip parks tabs when host PiP is alive', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 10, url: 'https://a.example.com', title: 'Site A', active: true },
      { id: 11, url: 'https://b.example.com', title: 'Site B', active: false },
    ],
  });
  mock._debug.setRuntimeMessageHandler((msg) => {
    if (msg.type === MSG.PING_PIP_WINDOW) return { ok: true, alive: true };
    if (msg.type === MSG.ADD_TAB_TO_PIP) return { ok: true };
    return { ok: true };
  });
  globalThis.chrome = mock;

  await setControllerIds(900, 901);
  const reg = await registerControllerPip(901, 10);
  assert.equal(reg.ok, true);
  assert.equal(await getPipHostTabId(), 901);

  const tab10 = await mock.tabs.get(10);
  assert.equal(tab10.muted, true);
  assert.notEqual(tab10.groupId, -1);

  const availBeforeJoin = await listAvailableNormalTabs();
  assert.deepEqual(availBeforeJoin.map((t) => t.id), [11]);

  const joinRes = await joinExistingPip(11);
  assert.equal(joinRes.ok, true);

  const floating = await getFloatingTabs();
  assert.equal(floating[10].mode, 'pip');
  assert.equal(floating[11].mode, 'pip');
});

test('joinExistingPip clears stale host when PING_PIP_WINDOW reports dead PiP window', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 10, url: 'https://a.example.com', title: 'Site A', active: true },
      { id: 11, url: 'https://b.example.com', title: 'Site B', active: false },
    ],
  });
  mock._debug.setRuntimeMessageHandler((msg) => {
    if (msg.type === MSG.PING_PIP_WINDOW) return { ok: true, alive: false };
    return { ok: true };
  });
  globalThis.chrome = mock;

  await setControllerIds(900, 901);
  await registerControllerPip(901, 10);

  const joinRes = await joinExistingPip(11);
  assert.equal(joinRes.ok, false);
  assert.equal(joinRes.staleCleared, true);

  // Neither tab should remain parked in PiP when PiP window is not alive.
  assert.equal(await getPipHostTabId(), null);
  assert.deepEqual(await getFloatingTabs(), {});
  assert.equal((await mock.tabs.get(10)).muted, false);
  assert.equal((await mock.tabs.get(11)).muted, false);
});

test('joinExistingPip rolls back tab state if ADD_TAB_TO_PIP fails with no-active-pip-window', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 10, url: 'https://a.example.com', title: 'Site A', active: true },
      { id: 11, url: 'https://b.example.com', title: 'Site B', active: false },
    ],
  });
  mock._debug.setRuntimeMessageHandler((msg) => {
    if (msg.type === MSG.PING_PIP_WINDOW) return { ok: true, alive: true };
    if (msg.type === MSG.ADD_TAB_TO_PIP) return { ok: false, reason: 'no-active-pip-window' };
    return { ok: true };
  });
  globalThis.chrome = mock;

  await setControllerIds(900, 901);
  await registerControllerPip(901, 10);

  const joinRes = await joinExistingPip(11);
  assert.equal(joinRes.ok, false);
  assert.equal(joinRes.staleCleared, true);
  assert.deepEqual(await getFloatingTabs(), {});
  assert.equal((await mock.tabs.get(11)).muted, false);
});

test('handlePipSessionEnded unparks all PiP tabs and preserves Popup tabs', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 10, url: 'https://a.example.com', title: 'Site A', active: true },
    ],
  });
  globalThis.chrome = mock;

  await setControllerIds(900, 901);
  await registerControllerPip(901, 10);

  const res = await handlePipSessionEnded(901);
  assert.equal(res.ok, true);
  assert.equal(res.count, 1);
  assert.equal(await getPipHostTabId(), null);
  assert.deepEqual(await getFloatingTabs(), {});
  assert.equal((await mock.tabs.get(10)).muted, false);
  assert.equal((await mock.tabs.get(10)).groupId, -1);
});

test('tabs.onUpdated reload on web-tab PiP host cleans up stale PiP session', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 10, url: 'https://host.example.com', title: 'Host', active: true },
      { id: 11, url: 'https://guest.example.com', title: 'Guest', active: false },
    ],
  });
  mock._debug.setTabMessageHandler(10, (msg) => {
    if (msg.type === MSG.PING_PIP_WINDOW) return { ok: true, alive: true };
    if (msg.type === MSG.ADD_TAB_TO_PIP) return { ok: true };
    return { ok: true };
  });
  globalThis.chrome = mock;

  registerBackgroundListeners();
  await registerPipHost(10);
  await joinExistingPip(11);
  assert.equal(await getPipHostTabId(), 10);

  await mock.tabs.onUpdated.emit(10, { status: 'loading' });

  assert.equal(await getPipHostTabId(), null);
  assert.deepEqual(await getFloatingTabs(), {});
  assert.equal((await mock.tabs.get(11)).muted, false);
});
