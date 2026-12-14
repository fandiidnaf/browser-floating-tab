import test from 'node:test';
import assert from 'node:assert/strict';
import { createChromeMock } from './helpers/chrome-mock.js';

globalThis.__BFT_SKIP_AUTO_INIT__ = true;
globalThis.chrome = createChromeMock();

const { MSG } = await import('../src/shared/constants.js');
const { getControllerIds, getFloatingTabs, setControllerIds } = await import('../src/background/state.js');
const { registerControllerPip } = await import('../src/background/pip-manager.js');
const {
  MENU_IDS,
  ensureContextMenusRegistered,
  handleContextMenuClick,
  registerContextMenus,
  syncContextMenuLabels,
} = await import('../src/background/context-menu.js');

test('registerContextMenus registers tab+page+action when supported and falls back when tab context fails', async () => {
  const mockSupported = createChromeMock({ failOnTabContext: false });
  globalThis.chrome = mockSupported;
  const res1 = await registerContextMenus();
  assert.equal(res1.ok, true);
  assert.deepEqual(res1.contexts, ['tab', 'page', 'action']);
  assert.equal(mockSupported._debug.menus.size, 5);

  const mockLegacy = createChromeMock({ failOnTabContext: true });
  globalThis.chrome = mockLegacy;
  const res2 = await registerContextMenus();
  assert.equal(res2.ok, true);
  assert.deepEqual(res2.contexts, ['page', 'action']);
  assert.equal(mockLegacy._debug.menus.size, 5);
});

test('syncContextMenuLabels updates To/Back labels and Dock All enabled state dynamically', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 60, url: 'https://tab-a.test', title: 'A', active: true },
      { id: 61, url: 'https://tab-b.test', title: 'B', active: false },
    ],
  });
  mock._debug.setRuntimeMessageHandler(() => ({ ok: true, alive: true }));
  globalThis.chrome = mock;

  await registerContextMenus();

  // Normal state
  await syncContextMenuLabels(60);
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_POPUP).title, 'To Popup Overlay');
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_PIP).title, 'To PiP');
  assert.equal(mock._debug.menus.get(MENU_IDS.DOCK_ALL).enabled, false);

  // Popup state on tab 60
  await handleContextMenuClick({ menuItemId: MENU_IDS.TOGGLE_POPUP }, { id: 60, url: 'https://tab-a.test' });
  await syncContextMenuLabels(60);
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_POPUP).title, 'Back from Popup Overlay');
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_PIP).title, 'To PiP');
  assert.equal(mock._debug.menus.get(MENU_IDS.DOCK_ALL).enabled, true);

  // PiP state on tab 61
  await setControllerIds(900, 901);
  await registerControllerPip(901, 61);
  await syncContextMenuLabels(61);
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_POPUP).title, 'To Popup Overlay');
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_PIP).title, 'Back from PiP');
  assert.equal(mock._debug.menus.get(MENU_IDS.DOCK_ALL).enabled, true);
});

test('handleContextMenuClick toggles To/Back Popup, To/Back PiP, Open Controller, and Dock All', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 50, url: 'https://tab1.test', title: 'Tab 1', active: true },
      { id: 51, url: 'https://tab2.test', title: 'Tab 2', active: false },
    ],
  });
  mock._debug.setRuntimeMessageHandler((msg) => {
    if (msg.type === MSG.PING_PIP_WINDOW) return { ok: true, alive: true };
    if (msg.type === MSG.ADD_TAB_TO_PIP) return { ok: true };
    return { ok: true };
  });
  globalThis.chrome = mock;

  await registerContextMenus();

  // Open Controller
  const openRes = await handleContextMenuClick({ menuItemId: MENU_IDS.OPEN_CONTROLLER }, { id: 50 });
  assert.equal(openRes.ok, true);
  const { windowId: ctrlWinId, tabId: ctrlTabId } = await getControllerIds();
  assert.ok(ctrlWinId != null);

  // To PiP on non-HTTP page when none active -> focuses/opens Controller
  const pipNonHttp = await handleContextMenuClick(
    { menuItemId: MENU_IDS.TOGGLE_PIP },
    { id: 50, url: 'chrome://settings' }
  );
  assert.equal(pipNonHttp.action, 'open-controller');

  // To PiP on HTTP page when none active -> focuses target tab and opens Controller
  const pipFirstTime = await handleContextMenuClick(
    { menuItemId: MENU_IDS.TOGGLE_PIP },
    { id: 50, windowId: 1, url: 'https://tab1.test' }
  );
  assert.equal(pipFirstTime.action, 'open-controller');
  assert.equal((await mock.tabs.get(50)).active, true);

  // To Popup Overlay -> Back from Popup Overlay
  const toPopup = await handleContextMenuClick({ menuItemId: MENU_IDS.TOGGLE_POPUP }, { id: 50 });
  assert.equal(toPopup.ok, true);
  assert.equal((await getFloatingTabs())[50].mode, 'popup');

  const backPopup = await handleContextMenuClick({ menuItemId: MENU_IDS.TOGGLE_POPUP }, { id: 50 });
  assert.equal(backPopup.ok, true);
  assert.equal((await getFloatingTabs())[50], undefined);

  // Start PiP -> To PiP joins Tab 51 -> Back from PiP docks Tab 51
  await setControllerIds(ctrlWinId, ctrlTabId);
  await registerControllerPip(ctrlTabId, 50);
  const joinPip = await handleContextMenuClick(
    { menuItemId: MENU_IDS.TOGGLE_PIP },
    { id: 51, url: 'https://tab2.test' }
  );
  assert.equal(joinPip.ok, true);
  assert.equal((await getFloatingTabs())[51].mode, 'pip');

  const backPip = await handleContextMenuClick(
    { menuItemId: MENU_IDS.TOGGLE_PIP },
    { id: 51, url: 'https://tab2.test' }
  );
  assert.equal(backPip.ok, true);
  assert.equal((await getFloatingTabs())[51], undefined);

  // Dock All
  const dockAllRes = await handleContextMenuClick({ menuItemId: MENU_IDS.DOCK_ALL }, { id: 50 });
  assert.equal(dockAllRes.ok, true);
  assert.deepEqual(await getFloatingTabs(), {});
});

test('TOGGLE_PIP focuses target tab and opens Controller when no PiP session is active', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    initialTabs: [
      { id: 70, url: 'https://first.test', title: 'First', active: true },
      { id: 71, url: 'https://second.test', title: 'Second', active: false },
    ],
  });
  globalThis.chrome = mock;

  await registerContextMenus();
  const res = await handleContextMenuClick(
    { menuItemId: MENU_IDS.TOGGLE_PIP },
    { id: 71, windowId: 1, url: 'https://second.test' }
  );

  assert.equal(res.action, 'open-controller');
  assert.equal((await mock.tabs.get(71)).active, true);
  assert.notEqual((await getControllerIds()).windowId, null);
});

test('ensureContextMenusRegistered preserves dynamic labels and detects focused native popup window', async () => {
  const mock = createChromeMock();
  mock._debug.seedNormalWindow({
    windowId: 1,
    focused: false,
    initialTabs: [{ id: 80, url: 'https://popup-focus.test', title: 'Focus', active: true }],
  });
  globalThis.chrome = mock;

  await registerContextMenus();
  const popRes = await handleContextMenuClick(
    { menuItemId: MENU_IDS.TOGGLE_POPUP },
    { id: 80, windowId: 1, url: 'https://popup-focus.test' }
  );
  // Simulate native popup window being focused while normal window is unfocused
  mock._debug.windows.get(popRes.windowId).focused = true;

  await ensureContextMenusRegistered();
  assert.equal(mock._debug.menus.get(MENU_IDS.TOGGLE_POPUP).title, 'Back from Popup Overlay');
});
