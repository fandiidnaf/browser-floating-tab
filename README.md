<div align="center">
  <img src="assets/icons/icon128.png" alt="Browser Floating Tab icon" width="72" height="72" />
  <h1>Browser Floating Tab</h1>
  <p>
    Float any web tab in an <strong>Always-on-Top</strong> multi-tab Document Picture-in-Picture overlay or a standalone <strong>Popup</strong> window, toggle modes directly, and merge every tab back into your main browser window in one click.
  </p>
  <p>
    <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-2563eb?style=flat-square" />
    <img alt="Zero Build" src="https://img.shields.io/badge/Build-Zero%20Build%20Step-10b981?style=flat-square" />
    <img alt="Version" src="https://img.shields.io/badge/Version-1.2.0-4b5563?style=flat-square" />
    <img alt="License MIT" src="https://img.shields.io/badge/License-MIT-6b7280?style=flat-square" />
  </p>
</div>

---

## Preview

<table>
  <tr>
    <td align="center" width="44%">
      <img src="docs/images/controller-dark.png" alt="Controller Window (Dark Mode)" width="300" />
      <br />
      <sub><b>Controller Window</b> — 1-click Pin to PiP, Pop Out, Geometry, &amp; Merge All</sub>
    </td>
    <td align="center" width="56%">
      <img src="docs/images/pip-vertical.png" alt="Multi-Tab Always-on-Top PiP with Vertical Tabs" width="380" />
      <br />
      <sub><b>Multi-Tab PiP (Vertical Mode)</b> — Icon rail expands on hover like Brave Vertical Tabs</sub>
    </td>
  </tr>
</table>

---

## Floating Modes

**Browser Floating Tab** provides three complementary ways to manage active tabs without losing your place:

1. **Always-on-Top Mode (`Pin to PiP`)** — Uses the Chromium **Document Picture-in-Picture API** so selected tabs stay visible above other desktop windows while you work in an editor, terminal, or presentation.
2. **Standalone Popup Mode (`Pop Out`)** — Moves a live tab into a native `type: 'popup'` window with a collapsible `32px` top bar (`Back`, `Forward`, `Reload`, hostname, `To PiP`, `Dock`, collapse chip) for multi-window layouts or sites requiring full first-party cookies.
3. **One-Click Mode Switching & Docking** — Switch any tab between **PiP ↔ Popup** or return all floating tabs to their original windows and indices via **Dock All Tabs** (`Alt+Shift+M`).

---

## Features

- **1-Click Launch & Auto-Minimize Controller:** Click the extension toolbar icon or right-click menu to open the floating Controller (`372×676`). Both **Pin to PiP** and **Pop Out** minimize the Controller automatically, and clicking outside the Controller minimizes it safely without tearing down an active PiP session.
- **Context-Aware Right-Click Menu:** Right-click a tab (Chromium 150+) or anywhere on a page / extension icon for quick **Browser Floating Tab** actions: **To / Back from Popup Overlay**, **To / Back from PiP**, **Open Controller**, and **Dock All Floating Tabs**.
- **Multi-Tab Always-on-Top Container + `+` Tab Picker:** Chromium limits browsers to one active Document PiP window per instance. Browser Floating Tab hosts multiple pinned tabs inside a shared PiP shell—click **`+`** inside PiP to pick any open browser tab from the live tab picker.
- **Back / Forward History & Swipe Navigation:** Navigate cleanly inside both **PiP** (`[‹]` / `[›]` on the far-left of the PiP bar) and **Popup** (`[‹]` / `[›]` on the collapsible `32px` top bar). Buttons disable automatically when no history is available. Supports **two-finger trackpad horizontal swipe** at scroll edges, **`24px` left/right edge drag swipe** with chevron indicator inside PiP, and **`Cmd+[` / `Cmd+]`** (`Alt+ArrowLeft` / `Alt+ArrowRight`) shortcuts.
- **Horizontal & Brave-Style Vertical Tabs in PiP:** Switch between a `36px` top **Horizontal** tab bar and a left **Vertical** icon rail. In Vertical mode, only site favicons show while idle (`44px`) and the rail expands smoothly (`196px`) on hover to reveal full titles and dock buttons without reflowing the embedded page.
- **Right-Edge Auto-Quiet Dock:** An unobtrusive `8px` edge handle on web pages expands on hover into a quick **Pin** / **Popup** bar (vertically draggable, with global and per-site toggles in the Controller).
- **Smart Tab Parking:** Tabs running inside PiP are automatically muted and grouped into a collapsed `"Floating"` Tab Group so audio never plays twice.
- **Geometry & Visual Controls:** Size presets (`Mobile 390×844`, `Compact 480×640`, `Wide 800×600`, `Custom`), remembered popup bounds, PiP stage opacity slider (`35%–100%`), and system-adaptive light/dark UI.

---

## Installation

Zero build tools or Node.js required. Works on **Brave**, **Google Chrome**, **Microsoft Edge**, **Arc**, and other Chromium browsers (`v116+` for Document Picture-in-Picture).

### Option A — Download Release Zip (Easiest)

1. Download `browser-floating-tab-v1.2.0.zip` from [GitHub Releases](https://github.com/fandiidnaf/browser-floating-tab/releases).
2. Extract the zip file to a folder on your computer.
3. Open `brave://extensions` (or `chrome://extensions`).
4. Enable **Developer mode** (top-right toggle).
5. Click **Load unpacked** and select the extracted folder.

### Option B — Clone via Git

```bash
git clone https://github.com/fandiidnaf/browser-floating-tab.git
```

Then open `brave://extensions` → enable **Developer mode** → **Load unpacked** → select the `browser-floating-tab` folder.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + P` | Float or dock the active tab (joins PiP if open, highlights edge trigger, or pops out based on default mode) |
| `Alt + Shift + M` | **Dock All Tabs** — closes PiP and returns every floating tab to its original window & index |
| `Cmd + [` / `Alt + Left` | Navigate **Back** inside PiP or Popup |
| `Cmd + ]` / `Alt + Right` | Navigate **Forward** inside PiP or Popup |

*(Shortcuts can be customized anytime at `brave://extensions/shortcuts`.)*

---

## Browser Notes & Limitations

- **Single Document PiP Window Ceiling:** Chromium/Brave permits at most one active Document Picture-in-Picture window per browser profile. Pinning additional tabs adds them into the shared PiP tab strip (`+` Tab Picker or `Add to PiP`), while **Pop Out** supports unlimited simultaneous standalone windows.
- **Session-Scoped Frame Header Removal:** Sites like GitHub, YouTube, or Notion send `X-Frame-Options` or `CSP frame-ancestors` headers that block `<iframe>` embedding. The background service worker enables a `declarativeNetRequest` session rule for `sub_frame` requests **only while a PiP session is active**, and deletes it immediately when PiP closes.
- **Cross-Origin Cookies & `SameSite=Lax` in PiP:** Embedded `<iframe>` tabs inside PiP are subject to browser `SameSite=Lax` rules, storage partitioning, and Brave Shields' third-party cookie blocking. Sites that require first-party top-level cookies or block `Sec-Fetch-Dest: iframe` (such as Firebase Console or ChatGPT inside a cross-site PiP) should be launched directly from their own tab's edge handle or moved to **Popup** mode (`Popup` button), which runs natively as a top-level tab window.
- **Stage Opacity:** The PiP opacity slider adjusts the transparency of content inside the PiP window; browser web APIs do not expose OS-level window frame translucency.

---

## Development & Testing

Zero external npm dependencies are required. With Node.js (`v26+` LTS):

```bash
npm test
```

## Documentation & Architecture

- See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for component architecture, state diagrams, message protocol, and Chromium/Brave design rationale.

---

## License

MIT © [fandiidnaf](LICENSE)
