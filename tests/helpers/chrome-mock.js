function createEventSource() {
  const listeners = [];
  return {
    addListener(fn) {
      listeners.push(fn);
    },
    async emit(...args) {
      const results = [];
      for (const fn of listeners) {
        results.push(await fn(...args));
      }
      return results;
    },
    listeners,
  };
}

export function createChromeMock(options = {}) {
  const localStore = new Map();
  const sessionStore = new Map();
  const windows = new Map();
  const tabs = new Map();
  const tabGroups = new Map();
  const sessionRules = new Map();
  const menus = new Map();

  let nextWindowId = 100;
  let nextTabId = 10;
  let nextGroupId = 500;

  const failOnTabContext = Boolean(options.failOnTabContext);
  const tabMessageHandlers = new Map();
  let runtimeMessageHandler = options.runtimeMessageHandler || null;

  const action = { onClicked: createEventSource() };
  const commands = { onCommand: createEventSource() };
  const runtime = {
    lastError: null,
    onInstalled: createEventSource(),
    onMessage: createEventSource(),
    getURL(path) {
      return `chrome-extension://bft-test/${path.replace(/^\//, '')}`;
    },
    async sendMessage(payload) {
      if (runtimeMessageHandler) {
        return runtimeMessageHandler(payload);
      }
      return { ok: true };
    },
  };

  function seedNormalWindow({ windowId = 1, focused = true, initialTabs = [] } = {}) {
    const win = { id: windowId, type: 'normal', state: 'normal', focused, tabs: [] };
    windows.set(windowId, win);
    initialTabs.forEach((t, idx) => {
      const id = t.id ?? nextTabId++;
      const tab = {
        id,
        windowId,
        index: t.index ?? idx,
        url: t.url ?? 'https://example.com/',
        title: t.title ?? 'Example',
        favIconUrl: t.favIconUrl ?? '',
        active: Boolean(t.active),
        muted: false,
        groupId: -1,
      };
      tabs.set(id, tab);
    });
    return win;
  }

  function getWindowTabs(windowId) {
    return Array.from(tabs.values())
      .filter((t) => t.windowId === windowId)
      .sort((a, b) => a.index - b.index);
  }

  const chromeMock = {
    action,
    commands,
    runtime,
    storage: {
      local: {
        async get(keys) {
          const out = {};
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) {
            if (localStore.has(k)) out[k] = structuredClone(localStore.get(k));
          }
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) {
            localStore.set(k, structuredClone(v));
          }
        },
      },
      session: {
        async get(keys) {
          const out = {};
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) {
            if (sessionStore.has(k)) out[k] = structuredClone(sessionStore.get(k));
          }
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) {
            sessionStore.set(k, structuredClone(v));
          }
        },
      },
    },
    windows: {
      onBoundsChanged: createEventSource(),
      onFocusChanged: createEventSource(),
      onRemoved: createEventSource(),
      async get(id) {
        const win = windows.get(id);
        if (!win) throw new Error(`No window with id ${id}`);
        return { ...win, tabs: getWindowTabs(id) };
      },
      async getAll({ windowTypes, populate } = {}) {
        const list = [];
        for (const win of windows.values()) {
          if (windowTypes && !windowTypes.includes(win.type)) continue;
          list.push(populate ? { ...win, tabs: getWindowTabs(win.id) } : { ...win });
        }
        return list;
      },
      async create(opts = {}) {
        const winId = nextWindowId++;
        const win = {
          id: winId,
          type: opts.type || 'normal',
          state: 'normal',
          focused: opts.focused !== false,
          width: opts.width,
          height: opts.height,
          left: opts.left,
          top: opts.top,
        };
        windows.set(winId, win);

        if (opts.tabId != null) {
          const tab = tabs.get(opts.tabId);
          if (!tab) throw new Error(`No tab ${opts.tabId}`);
          tab.windowId = winId;
          tab.index = 0;
          tab.active = true;
        } else {
          const tabId = nextTabId++;
          tabs.set(tabId, {
            id: tabId,
            windowId: winId,
            index: 0,
            url: opts.url || 'about:blank',
            title: opts.url || 'New Tab',
            favIconUrl: '',
            active: true,
            muted: false,
            groupId: -1,
          });
        }
        return { ...win, tabs: getWindowTabs(winId) };
      },
      async update(id, props) {
        const win = windows.get(id);
        if (!win) throw new Error(`No window ${id}`);
        Object.assign(win, props);
        return { ...win };
      },
      async remove(id) {
        if (!windows.has(id)) throw new Error(`No window ${id}`);
        windows.delete(id);
        for (const [tabId, tab] of tabs.entries()) {
          if (tab.windowId === id) {
            tabs.delete(tabId);
          }
        }
        await chromeMock.windows.onRemoved.emit(id);
      },
    },
    tabs: {
      onActivated: createEventSource(),
      onRemoved: createEventSource(),
      onUpdated: createEventSource(),
      async get(id) {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab ${id}`);
        return { ...tab };
      },
      async query(queryInfo = {}) {
        return Array.from(tabs.values())
          .filter((t) => {
            if (queryInfo.active != null && t.active !== queryInfo.active) return false;
            if (queryInfo.url) {
              if (!t.url.startsWith('http://') && !t.url.startsWith('https://')) return false;
            }
            return true;
          })
          .map((t) => ({ ...t }));
      },
      async update(id, props) {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab ${id}`);
        Object.assign(tab, props);
        return { ...tab };
      },
      async move(id, { windowId, index }) {
        const tab = tabs.get(id);
        if (!tab) throw new Error(`No tab ${id}`);
        tab.windowId = windowId;
        if (typeof index === 'number' && index >= 0) tab.index = index;
        return { ...tab };
      },
      async group({ tabIds, groupId, createProperties }) {
        let targetGroupId = groupId;
        if (targetGroupId == null) {
          targetGroupId = nextGroupId++;
          tabGroups.set(targetGroupId, {
            id: targetGroupId,
            windowId: createProperties?.windowId,
            title: '',
            color: 'grey',
            collapsed: false,
          });
        }
        for (const id of tabIds) {
          const t = tabs.get(id);
          if (t) t.groupId = targetGroupId;
        }
        return targetGroupId;
      },
      async ungroup(tabId) {
        const t = tabs.get(tabId);
        if (t) t.groupId = -1;
      },
      async sendMessage(tabId, payload, options) {
        if (tabMessageHandlers.has(tabId)) {
          return tabMessageHandlers.get(tabId)(payload, options);
        }
        return { ok: true };
      },
    },
    tabGroups: {
      async query({ windowId, title } = {}) {
        return Array.from(tabGroups.values()).filter((g) => {
          if (windowId != null && g.windowId !== windowId) return false;
          if (title != null && g.title !== title) return false;
          return true;
        });
      },
      async update(groupId, props) {
        const g = tabGroups.get(groupId);
        if (!g) throw new Error(`No group ${groupId}`);
        Object.assign(g, props);
        return { ...g };
      },
    },
    declarativeNetRequest: {
      async updateSessionRules({ removeRuleIds = [], addRules = [] }) {
        for (const id of removeRuleIds) sessionRules.delete(id);
        for (const r of addRules) sessionRules.set(r.id, r);
      },
    },
    scripting: {
      async executeScript() {
        return [];
      },
    },
    contextMenus: {
      onClicked: createEventSource(),
      create(props, cb) {
        if (failOnTabContext && Array.isArray(props.contexts) && props.contexts.includes('tab')) {
          runtime.lastError = { message: 'Invalid context: tab' };
          cb?.();
          runtime.lastError = null;
          return;
        }
        menus.set(props.id, props);
        runtime.lastError = null;
        cb?.();
      },
      removeAll(cb) {
        menus.clear();
        cb?.();
      },
      update(id, props, cb) {
        const existing = menus.get(id);
        if (!existing) {
          runtime.lastError = { message: `No menu item ${id}` };
          cb?.();
          runtime.lastError = null;
          return;
        }
        Object.assign(existing, props);
        runtime.lastError = null;
        cb?.();
      },
    },
    _debug: {
      seedNormalWindow,
      tabs,
      windows,
      tabGroups,
      sessionRules,
      menus,
      localStore,
      sessionStore,
      setTabMessageHandler(tabId, fn) {
        tabMessageHandlers.set(tabId, fn);
      },
      setRuntimeMessageHandler(fn) {
        runtimeMessageHandler = fn;
      },
    },
  };

  return chromeMock;
}
