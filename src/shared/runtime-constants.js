(() => {
  if (globalThis.__BFT_CONSTANTS) return;

  const STORAGE_KEYS = {
    SETTINGS: 'bft_settings',
    FLOATING_TABS: 'bft_floating_tabs',
    PIP_HOST_TAB_ID: 'bft_pip_host_tab_id',
    CONTROLLER_WINDOW_ID: 'bft_controller_window_id',
    CONTROLLER_TAB_ID: 'bft_controller_tab_id',
  };

  const SIZE_PRESETS = {
    mobile: { id: 'mobile', label: 'Mobile', width: 390, height: 844 },
    compact: { id: 'compact', label: 'Compact', width: 480, height: 640 },
    wide: { id: 'wide', label: 'Wide', width: 800, height: 600 },
    custom: { id: 'custom', label: 'Custom', width: 480, height: 640 },
  };

  const DEFAULT_SETTINGS = {
    presetId: 'compact',
    width: 480,
    height: 640,
    left: null,
    top: null,
    pipOpacity: 1,
    pipTabLayout: 'horizontal', // 'horizontal' | 'vertical'
    defaultMode: 'pip', // 'pip' | 'popup'
    edgeHandleEnabled: true,
    edgeHandleY: 42,
    disabledHosts: [],
  };

  const DNR_RULE_IDS = {
    STRIP_FRAME_HEADERS: 9001,
  };

  const FLOATING_GROUP_TITLE = 'Floating';
  const FLOATING_GROUP_COLOR = 'blue';

  const MSG = {
    // Controller / Content / Popup -> Background
    GET_STATE: 'BFT_GET_STATE',
    SAVE_SETTINGS: 'BFT_SAVE_SETTINGS',
    POP_OUT_POPUP: 'BFT_POP_OUT_POPUP',
    REGISTER_PIP_HOST: 'BFT_REGISTER_PIP_HOST',
    REGISTER_CONTROLLER_PIP: 'BFT_REGISTER_CONTROLLER_PIP',
    JOIN_EXISTING_PIP: 'BFT_JOIN_EXISTING_PIP',
    LIST_AVAILABLE_TABS: 'BFT_LIST_AVAILABLE_TABS',
    PIP_SESSION_ENDED: 'BFT_PIP_SESSION_ENDED',
    UNPIN_TO_POPUP: 'BFT_UNPIN_TO_POPUP',
    DOCK_TAB: 'BFT_DOCK_TAB',
    MERGE_ALL: 'BFT_MERGE_ALL',
    FOCUS_TAB: 'BFT_FOCUS_TAB',
    MINIMIZE_CONTROLLER: 'BFT_MINIMIZE_CONTROLLER',
    HIGHLIGHT_EDGE_TRIGGER: 'BFT_HIGHLIGHT_EDGE_TRIGGER',
    GET_MY_TAB_INFO: 'BFT_GET_MY_TAB_INFO',
    FRAME_NAVIGATED: 'BFT_FRAME_NAVIGATED',
    FRAME_HISTORY_REQUEST: 'BFT_FRAME_HISTORY_REQUEST',
    PIP_NAVIGATE_HISTORY: 'BFT_PIP_NAVIGATE_HISTORY',

    // Background -> Content / Controller / Popup
    STATE_CHANGED: 'BFT_STATE_CHANGED',
    ADD_TAB_TO_PIP: 'BFT_ADD_TAB_TO_PIP',
    REMOVE_TAB_FROM_PIP: 'BFT_REMOVE_TAB_FROM_PIP',
    CLOSE_PIP_SESSION: 'BFT_CLOSE_PIP_SESSION',
    FOCUS_PIP_WINDOW: 'BFT_FOCUS_PIP_WINDOW',
    PING_PIP_WINDOW: 'BFT_PING_PIP_WINDOW',
    UPDATE_PIP_SETTINGS: 'BFT_UPDATE_PIP_SETTINGS',
    REFRESH_CONTENT_UI: 'BFT_REFRESH_CONTENT_UI',
    FRAME_HISTORY_GO: 'BFT_FRAME_HISTORY_GO',
    FRAME_HISTORY_STATE: 'BFT_FRAME_HISTORY_STATE',
    PIP_HOST_NAVIGATE_HISTORY: 'BFT_PIP_HOST_NAVIGATE_HISTORY',
  };

  globalThis.__BFT_CONSTANTS = {
    STORAGE_KEYS,
    SIZE_PRESETS,
    DEFAULT_SETTINGS,
    DNR_RULE_IDS,
    FLOATING_GROUP_TITLE,
    FLOATING_GROUP_COLOR,
    MSG,
  };
})();
