<div align="center">
  <img src="assets/icons/icon128.png" alt="Browser Floating Tab icon" width="72" height="72" />
  <h1>Browser Floating Tab</h1>
  <p>
    Float any web tab in an <strong>Always-on-Top</strong> multi-tab Document Picture-in-Picture overlay or a standalone <strong>Popup</strong> window, toggle modes directly, and merge every tab back into your main browser window in one click.
  </p>
  <p>
    <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-2563eb?style=flat-square" />
    <img alt="Zero Build" src="https://img.shields.io/badge/Build-Zero%20Build%20Step-10b981?style=flat-square" />
    <img alt="Version" src="https://img.shields.io/badge/Version-1.0.0-4b5563?style=flat-square" />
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
2. **Standalone Popup Mode (`Pop Out`)** — Moves a live tab into a clean `type: 'popup'` window with a slim `32px` top bar, ideal for multi-window layouts or sites requiring top-level cookies.
3. **One-Click Mode Switching & Merging** — Switch any tab directly between **PiP ↔ Popup**, or click **Merge All Tabs** (`Alt+Shift+M`) to return every floating tab to its original window and tab index.

---

## Features

- **1-Click Launch from Controller Window:** Click the extension toolbar icon to open the floating Controller (`372×676`). Both **Pin to PiP** and **Pop Out** run in **1 click**—when PiP opens, the Controller automatically minimizes cleanly in the background so every pinned tab (including the first tab) remains free to toggle or dock independently.
- **Multi-Tab Always-on-Top Container + `+` Tab Picker:** Chromium limits browsers to one active Document PiP window per instance. Browser Floating Tab hosts multiple pinned tabs inside a shared PiP shell—click **`+`** inside PiP to pick any open browser tab from the live tab picker.
- **Horizontal & Brave-Style Vertical Tabs in PiP:** Switch between a `36px` top **Horizontal** tab bar and a left **Vertical** icon rail. In Vertical mode, only site favicons show while idle (`44px`) and the rail expands smoothly (`196px`) on hover to reveal full titles and dock buttons without reflowing the embedded page.
- **Right-Edge Auto-Quiet Dock:** An unobtrusive `8px` edge handle on web pages expands on hover into a quick **Pin** / **Popup** bar (vertically draggable, with global and per-site toggles in the Controller).
- **Smart Tab Parking:** Tabs running inside PiP are automatically muted and grouped into a collapsed `"Floating"` Tab Group so audio never plays twice.
- **Geometry & Visual Controls:** Size presets (`Mobile 390×844`, `Compact 480×640`, `Wide 800×600`, `Custom`), remembered popup bounds, PiP stage opacity slider (`35%–100%`), and system-adaptive light/dark UI.

---

## Installation

Zero build tools or Node.js required. Works on **Brave**, **Google Chrome**, **Microsoft Edge**, **Arc**, and other Chromium browsers (`v116+` for Document Picture-in-Picture).

### Option A — Download Release Zip (Easiest)

1. Download `browser-floating-tab-v1.0.0.zip` from [GitHub Releases](https://github.com/fandiidnaf/browser-floating-tab/releases).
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
| `Alt + Shift + M` | **Merge All Tabs** — closes PiP/Popups and returns every floating tab to its original window & index |

*(Shortcuts can be customized anytime at `brave://extensions/shortcuts`.)*

---

## Browser Notes & Limitations

- **Single Document PiP Window Ceiling:** Chromium/Brave permits at most one active Document Picture-in-Picture window per browser profile. Pinning additional tabs adds them into the shared PiP tab strip (`+` Tab Picker or `Add to PiP`), while **Pop Out** supports unlimited simultaneous standalone windows.
- **Session-Scoped Frame Header Removal:** Sites like GitHub, YouTube, or Notion send `X-Frame-Options` or `CSP frame-ancestors` headers that block `<iframe>` embedding. The background service worker enables a `declarativeNetRequest` session rule for `sub_frame` requests **only while a PiP session is active**, and deletes it immediately when PiP closes.
- **Brave Shields & Cross-Origin Cookies:** Because embedded `<iframe>` pages inside PiP inherit the extension/host partition, Brave Shields' strict third-party cookie blocking may prompt a login on certain sites inside PiP. Lower Shields for that site or toggle that tab to **Popup** mode (`Popup` button) to run with full native top-level cookies.
- **Stage Opacity:** The PiP opacity slider adjusts the transparency of content inside the PiP window; browser web APIs do not expose OS-level window frame translucency.

---

## Documentation & Architecture

- See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for component architecture, state diagrams, message protocol, and Chromium/Brave design rationale.

---

## License

MIT © [fandiidnaf](LICENSE)
