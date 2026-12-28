# Architecture Overview

**Browser Floating Tab** is a zero-build Manifest V3 extension written in pure Vanilla JavaScript (ES Modules in background and controller, ordered classic scripts for content injection), HTML, and CSS.

---

## 1. High-Level Component Map

```mermaid
flowchart LR
    Action["Toolbar Icon / Context Menu"] --> SW["Background Service Worker<br/>src/background/service-worker.js"]
    SW -->|"opens / focuses"| Ctrl["Controller Popup Window<br/>src/controller/controller.html"]
    Ctrl -->|"1-click requestWindow()"| PiP["Document PiP Window<br/>src/shared/pip-shell.js + pip.css"]
    Page["Web Tab Content Script<br/>src/content/tab-controller.js"] -->|"Right-edge Pin or Parked Actions"| PiP
    PiP -->|"direct child iframes"| Frame["Frame Sync (all_frames)<br/>src/content/frame-sync.js"]
    Frame -->|"BFT_FRAME_NAVIGATED"| SW
    SW -->|"DNR session rules + Tab Groups + Context Menus"| Browser["Brave / Chromium APIs"]
```

---

## 2. Why the Controller Uses a `type: 'popup'` Window

Chromium and Brave enforce strict constraints around `window.documentPictureInPicture.requestWindow()`:

1. **Toolbar Dropdowns (`action.default_popup`)** automatically close on focus loss; opening a Document PiP window transfers focus and destroys the popup's execution context, tearing down the PiP window.
2. **Extension Side Panels (`chrome.sidePanel`)** are not part of a browser `TabStripModel`; Brave's Document PiP window controller tears down PiP windows spawned from non-tab contexts immediately after creation.
3. **Solution — Dedicated `type: 'popup'` Controller Window (`src/controller/controller.html`):**
   - Backed by a real `TabStripModel` `WebContents`, so `requestWindow()` executes in **1 click** and stays alive even after `chrome.windows.update(controllerWinId, { state: 'minimized' })`.
   - Auto-minimizes on `Pin to PiP`, `Pop Out`, and window `blur` (with a launch guard so `requestWindow()` is never interrupted).
   - Acts as an independent PiP host so **every pinned web tab (including Tab 1)** can freely toggle between `PiP ↔ Popup` or `Dock` without taking down other tabs in the PiP container.

---

## 3. State Lifecycle

```mermaid
stateDiagram-v2
    [*] --> NormalTab
    NormalTab --> PinnedPiP : "Pin to PiP (Controller / Edge Dock)"
    NormalTab --> StandalonePopup : "Pop Out (Controller / Edge Dock / Context Menu)"
    PinnedPiP --> StandalonePopup : "Move to Popup (PiP Bar / Controller)"
    StandalonePopup --> PinnedPiP : "Pin to PiP (Controller / Join Active PiP)"
    PinnedPiP --> NormalTab : "Dock / Close PiP / Dock All Tabs"
    StandalonePopup --> NormalTab : "Dock / Close Popup / Dock All Tabs"
```

### Session Registry (`chrome.storage.session`)

- `bft_floating_tabs`: Map keyed by `tabId`:
  ```js
  {
    mode: 'pip' | 'popup',
    originalWindowId: number | null,
    originalIndex: number,
    popupWindowId: number | null,
    floatingGroupId: number | null,
    lastUrl: string,
    title: string,
    favIconUrl: string,
    addedAt: number
  }
  ```
- `bft_pip_host_tab_id`: Tab ID owning the active Document PiP window (`controllerTabId` or a webpage `tabId`).
- `bft_controller_window_id` / `bft_controller_tab_id`: Singleton Controller window tracking so clicking the toolbar icon restores/focuses instead of opening duplicates.

All background mutations run through `withStateLock()` in `src/background/state.js` to serialize concurrent `tabs` / `windows` events cleanly. `joinExistingPip()` verifies live PiP host availability via `PING_PIP_WINDOW` and rolls back parked tab state if `ADD_TAB_TO_PIP` fails or the PiP window closed prematurely.

---

## 4. Multi-Tab PiP Shell & Direct Child Frame Sync

- **Shared PiP Shell (`src/shared/pip-shell*.js` & `src/content/pip.css`):**
  - **Horizontal Layout (`.layout-horizontal`):** `36px` top bar with scrollable tab pills, `+` Tab Picker button, and right-aligned tools (`Reload`, `Layout`, `Popup`, `Settings`, `Dock`).
  - **Vertical Layout (`.layout-vertical`):** `44px` left icon rail (`position: absolute; top: 36px; left: 0; bottom: 0`) over a `padding-left: 44px` stage; expands on hover (`196px`) without iframe reflow.
  - **`+` Tab Picker (`LIST_AVAILABLE_TABS`):** Lists open `http/https` tabs in normal windows not already in PiP; clicking an entry fires `JOIN_EXISTING_PIP`.
- **Direct Child Frame Sync (`src/content/frame-sync.js`):**
  - Runs in `all_frames: true` but exits immediately unless `window !== window.top && window.parent === window.top`. This guarantees nested hidden subframes inside web apps (such as Google's `/_/bscframe`) never overwrite `lastUrl`.
  - Reports `{ url, title, navType, canGoBack, canGoForward }` on load, SPA history changes, and `currententrychange`; the service worker stores the iframe's own `frameHostTabId` + `frameId` (in Brave/Chromium, Document PiP windows have a distinct `tab.id`) and always forwards `BFT_FRAME_HISTORY_STATE` to `getPipHostTabId()`.
  - Handles `BFT_FRAME_HISTORY_GO` via `window.history.go(delta)` when native iframe history is available; inside Document PiP windows where iframe `history.length` stays `0`/`1`, it reports `navigated: false` / emits `BFT_FRAME_HISTORY_REQUEST` so `pip-shell.js` navigates its per-tab URL stack directly via `iframe.src`. Also provides scroll-aware trackpad horizontal wheel swipe, `24px` left/right edge drag swipe with chevron feedback, and `Cmd+[/]` / `Alt+ArrowLeft/Right` shortcuts.
- **Collapsible Popup Top Bar (`src/content/overlays.js`):**
  - Renders a collapsible `32px` Shadow DOM bar (`Back`, `Forward`, `Reload`, hostname, `To PiP`, `Dock`, collapse chip) inside `type: 'popup'` windows, pushing content down with `padding-top: 32px` and restoring original padding when collapsed or docked.

---

## 5. Session-Scoped Header Stripping (`declarativeNetRequest`)

While `pipHostTabId` is non-null or any entry has `mode === 'pip'`, `syncDnrRules()` in `src/background/dnr.js` activates session rule `9001` (`resourceTypes: ["sub_frame"]`) to remove:
- `x-frame-options`
- `content-security-policy`
- `content-security-policy-report-only`

When the PiP session ends or all tabs dock/move to Popup, the session rule is removed immediately so normal browsing and Popup windows remain untouched.

---

## 6. Directory Structure

```text
browser-floating-tab/
├── .github/workflows/
│   ├── ci.yml
│   └── release.yml
├── LICENSE
├── README.md
├── manifest.json
├── package.json
├── assets/icons/
├── docs/
│   ├── ARCHITECTURE.md
│   └── images/
├── src/
│   ├── background/
│   │   ├── context-menu.js
│   │   ├── dnr.js
│   │   ├── pip-manager.js
│   │   ├── popup-manager.js
│   │   ├── service-worker.js
│   │   ├── state.js
│   │   └── tab-parking.js
│   ├── content/
│   │   ├── styles/
│   │   │   ├── content-overlays.css
│   │   │   ├── edge-dock.css
│   │   │   ├── pip-bar.css
│   │   │   ├── pip-overlays.css
│   │   │   └── pip-rail.css
│   │   ├── edge-dock.js
│   │   ├── frame-sync.js
│   │   ├── overlays.js
│   │   ├── pip-host.js
│   │   ├── pip.css
│   │   ├── shadow-ui.js
│   │   ├── tab-controller.css
│   │   └── tab-controller.js
│   ├── controller/
│   │   ├── styles/
│   │   │   ├── layout.css
│   │   │   └── ledger.css
│   │   ├── controller-pip.js
│   │   ├── controller-render.js
│   │   ├── controller.css
│   │   ├── controller.html
│   │   └── controller.js
│   └── shared/
│       ├── constants.js
│       ├── dom-utils.js
│       ├── pip-shell-popover.js
│       ├── pip-shell-tabs.js
│       ├── pip-shell.js
│       ├── runtime-constants.js
│       └── tokens.css
└── tests/
    ├── helpers/chrome-mock.js
    ├── background-state.test.js
    ├── context-menu.test.js
    ├── frame-sync.test.js
    ├── pip-lifecycle.test.js
    ├── pip-shell.test.js
    └── popup-lifecycle.test.js
```
