# Architecture Overview

**Browser Floating Tab** is a zero-build Manifest V3 extension written in pure Vanilla JavaScript (ES Modules in background/controller, classic isolated scripts for content injection), HTML, and CSS.

---

## 1. High-Level Component Map

```mermaid
flowchart LR
    Action["Toolbar Icon (chrome.action.onClicked)"] --> SW["Background Service Worker<br/>src/background/service-worker.js"]
    SW -->|"opens / focuses"| Ctrl["Controller Popup Window<br/>src/controller/controller.html"]
    Ctrl -->|"1-click requestWindow()"| PiP["Document PiP Window<br/>src/shared/pip-shell.js + pip.css"]
    Page["Web Tab Content Script<br/>src/content/tab-controller.js"] -->|"Right-edge Pin or Popup Top Bar"| PiP
    PiP -->|"embedded iframes"| Frame["Frame Sync (all_frames)<br/>src/content/frame-sync.js"]
    Frame -->|"BFT_FRAME_NAVIGATED"| SW
    SW -->|"DNR session rules + Tab Groups"| Browser["Brave / Chromium APIs"]
```

---

## 2. Why the Controller Uses a `type: 'popup'` Window

Chromium and Brave enforce strict constraints around `window.documentPictureInPicture.requestWindow()`:

1. **Toolbar Dropdowns (`action.default_popup`)** automatically close on focus loss; opening a Document PiP window transfers focus and destroys the popup's execution context, tearing down the PiP window.
2. **Extension Side Panels (`chrome.sidePanel`)** are not part of a browser `TabStripModel`; Brave's Document PiP window controller tears down PiP windows spawned from non-tab contexts immediately after creation.
3. **Solution — Dedicated `type: 'popup'` Controller Window (`src/controller/controller.html`):**
   - Backed by a real `TabStripModel` `WebContents`, so `requestWindow()` executes in **1 click** and stays alive even after `chrome.windows.update(controllerWinId, { state: 'minimized' })`.
   - Acts as an independent PiP host so **every pinned web tab (including Tab 1)** can freely toggle between `PiP ↔ Popup` or `Dock` without taking down other tabs in the PiP container.

*(Web pages also keep the right-edge dock in `tab-controller.js` as a secondary 1-click launcher; if a user launches PiP from a page tab instead of the Controller, that tab acts as `pipHostTabId`.)*

---

## 3. State Lifecycle

```mermaid
stateDiagram-v2
    [*] --> NormalTab
    NormalTab --> PinnedPiP : "Pin to PiP (Controller / Edge Dock)"
    NormalTab --> StandalonePopup : "Pop Out (Controller / Edge Dock)"
    PinnedPiP --> StandalonePopup : "Move to Popup (PiP Bar / Controller)"
    StandalonePopup --> PinnedPiP : "Pin to PiP (32px Popup Top Bar / Controller)"
    PinnedPiP --> NormalTab : "Dock / Close PiP / Merge All"
    StandalonePopup --> NormalTab : "Dock / Close Popup / Merge All"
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

All background mutations run through `withStateLock()` to serialize concurrent `tabs` / `windows` events cleanly.

---

## 4. Multi-Tab PiP Shell (`src/shared/pip-shell.js` & `src/content/pip.css`)

Both `controller.js` and `tab-controller.js` share the same PiP shell factory (`window.__BFT_CREATE_PIP_SHELL`):

- **Horizontal Layout (`.layout-horizontal`):** `36px` top bar with scrollable tab pills, `+` Tab Picker button, and right-aligned tools (`Reload`, `Layout`, `Popup`, `Settings`, `Dock`).
- **Vertical Layout (`.layout-vertical`):** `44px` left icon rail positioned `position: absolute; top: 36px; left: 0; bottom: 0` over a `padding-left: 44px` stage. Hovering the rail expands it to `196px` smoothly (`z-index: 25`) without causing iframe reflow.
- **`+` Tab Picker (`LIST_AVAILABLE_TABS`):** Lists all open `http/https` tabs in normal windows not already in PiP; clicking an entry fires `JOIN_EXISTING_PIP` and appends its `<iframe>` (`name="BFT_PIP_FRAME:<tabId>"`).
- **Iframe Navigation Sync (`src/content/frame-sync.js`):** Runs in `all_frames: true`. Subframes matching `window.name` (`BFT_PIP_FRAME:<tabId>`) or stored `sessionStorage` key report `popstate`, `hashchange`, `pushState`, `replaceState`, and `load` URLs back via `BFT_FRAME_NAVIGATED` so `Dock` and `Move to Popup` open the latest navigated page.

---

## 5. Session-Scoped Header Stripping (`declarativeNetRequest`)

While `pipHostTabId` is non-null or any entry has `mode === 'pip'`, `syncDnrRules()` activates session rule `9001` (`resourceTypes: ["sub_frame"]`) to remove:
- `x-frame-options`
- `content-security-policy`
- `content-security-policy-report-only`

When the PiP session ends or all tabs dock, the session rule is removed immediately so normal browsing remains untouched.

---

## 6. Directory Structure

```text
browser-floating-tab/
├── LICENSE
├── README.md
├── manifest.json
├── assets/
│   └── icons/
│       ├── icon16.png
│       ├── icon48.png
│       └── icon128.png
├── docs/
│   ├── ARCHITECTURE.md
│   └── images/
│       ├── controller-dark.png
│       ├── controller-light.png
│       └── pip-vertical.png
└── src/
    ├── background/
    │   └── service-worker.js
    ├── content/
    │   ├── frame-sync.js
    │   ├── pip.css
    │   ├── tab-controller.css
    │   └── tab-controller.js
    ├── controller/
    │   ├── controller.css
    │   ├── controller.html
    │   └── controller.js
    └── shared/
        ├── constants.js
        └── pip-shell.js
```
