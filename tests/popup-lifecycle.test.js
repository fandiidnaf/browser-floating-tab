import test from 'node:test';
import assert from 'node:assert/strict';
import { createChromeMock } from './helpers/chrome-mock.js';

globalThis.__BFT_SKIP_AUTO_INIT__ = true;
globalThis.chrome = createChromeMock();

const { DNR_RULE_IDS, MSG } = await import('../src/shared/constants.js');
const { getFloatingTabs, getPipHostTabId, setControllerIds } = await import('../src/background/state.js');
const {
  cleanupClosedPopupWindow,
  dockTab,
  mergeAllFloatingTabs,
  popOutToPopup,
} = await import('../src/background/popup-manager.js');
const { joinExistingPip, registerControllerPip } = await import('../src/background/pip-manager.js');

test('popOutToPopup moves live tab into native popup window without iframe DNR stripping', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 20, url: 'https://console.firebase.google.com/', title: 'Firebase', active: true }],
  });
  globalThis.chrome = mock;

  const res = await popOutToPopup(20);
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'popup');

  const popupWin = await mock.windows.get(res.windowId);
  assert.equal(popupWin.type, 'popup');
  assert.equal((await mock.tabs.get(20)).windowId, res.windowId);
  assert.equal((await mock.tabs.get(20)).muted, false);
  assert.equal(mock._debug.sessionRules.has(DNR_RULE_IDS.STRIP_FRAME_HEADERS), false);
});

test('closing native popup window cleans up floating state', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 22, url: 'https://example.org', title: 'Org', active: true }],
  });
  globalThis.chrome = mock;

  const res = await popOutToPopup(22);
  await cleanupClosedPopupWindow(res.windowId);
  assert.deepEqual(await getFloatingTabs(), {});
});

test('dockTab and mergeAllFloatingTabs return native popup tabs to original normal window', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    windowId: 1,
    initialTabs: [
      { id: 30, url: 'https://one.test', title: 'One', index: 0, active: true },
      { id: 31, url: 'https://two.test', title: 'Two', index: 1, active: false },
    ],
  });
  globalThis.chrome = mock;

  await popOutToPopup(30);
  await popOutToPopup(31);

  await dockTab(30);
  assert.equal((await mock.tabs.get(30)).windowId, 1);
  assert.equal(Boolean((await getFloatingTabs())[31]), true);

  const merged = await mergeAllFloatingTabs();
  assert.equal(merged.count, 1);
  assert.equal((await mock.tabs.get(31)).windowId, 1);
  assert.deepEqual(await getFloatingTabs(), {});
});

test('joinExistingPip moves a native popup tab back to normal window and parks it in PiP', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    windowId: 1,
    initialTabs: [
      { id: 40, url: 'https://app.test', title: 'App', active: true },
      { id: 41, url: 'https://other.test', title: 'Other', active: false },
    ],
  });
  mock._debug.setRuntimeMessageHandler((msg) => {
    if (msg.type === MSG.PING_PIP_WINDOW) return { ok: true, alive: true };
    if (msg.type === MSG.ADD_TAB_TO_PIP) return { ok: true };
    return { ok: true };
  });
  globalThis.chrome = mock;

  await setControllerIds(900, 901);
  await registerControllerPip(901, 41);

  await popOutToPopup(40);
  assert.notEqual((await mock.tabs.get(40)).windowId, 1);

  const joinRes = await joinExistingPip(40);
  assert.equal(joinRes.ok, true);
  assert.equal((await mock.tabs.get(40)).windowId, 1);
  assert.equal((await mock.tabs.get(40)).muted, true);
  assert.equal((await getFloatingTabs())[40].mode, 'pip');
});

test('popOutToPopup and dockTab with notifyHost: false clear pipHostTabId when last PiP tab moves', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [{ id: 45, url: 'https://race.test', title: 'Race', active: true }],
  });
  globalThis.chrome = mock;

  await setControllerIds(900, 901);
  await registerControllerPip(901, 45);
  assert.equal(await getPipHostTabId(), 901);

  const popRes = await popOutToPopup(45, { notifyHost: false });
  assert.equal(popRes.ok, true);
  assert.equal(await getPipHostTabId(), null);
  assert.equal((await getFloatingTabs())[45].mode, 'popup');

  await registerControllerPip(901, 45);
  assert.equal(await getPipHostTabId(), 901);
  await dockTab(45, { notifyHost: false });
  assert.equal(await getPipHostTabId(), null);
  assert.deepEqual(await getFloatingTabs(), {});
});
