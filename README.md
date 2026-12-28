# GhostPrompter

A **$0, 100% local, open-source floating teleprompter** for **macOS and Windows** built with Electron.

## Key Features
- **Invisible on Screen Share (Zoom, MS Teams, Google Meet, OBS):** Uses OS-native capture exclusion (`NSWindow.sharingType = .none` on macOS and `WDA_EXCLUDEFROMCAPTURE` on Windows via Electron's `setContentProtection(true)`). Viewers see your slides right through the teleprompter—not even a black box.
- **Floats Over Fullscreen Slides:** Stays on top of PowerPoint, Keynote, and Google Slides in fullscreen (`screen-saver` level + `visibleOnFullScreen` on macOS).
- **Resizable from All 8 Sides & Corners:** Grab any edge (top, bottom, left, right) or any corner to resize cleanly without drifting.
- **iPhone YouTube-Style 4-Edge Hiding:** Drag the window past **any screen edge** (left, right, top, or bottom)—or pick an edge from the dock menu / press `⌘⇧H` (`Ctrl+Shift+H`)—to tuck it completely off-screen, leaving only a slim translucent **chevron tab** (`›`, `‹`, `⌄`, `⌃`) peeking out at that exact spot.
  - **Click** or **pull inward** on the chevron tab to pop it back out.
  - **Drag along the edge** (up/down or left/right) to reposition the chevron tab while hidden.
- **Detailed Speaker Notes & Stage Cues:** Supports multiple saved scripts, Markdown `## Slide Title` jump pills, `**bold emphasis**`, color-coded cues (`[PAUSE]`, `[CLICK]`, `[DEMO]`), smooth WPM-calibrated auto-scroll, eye-line webcam guide, elapsed timer, and `.md`/`.txt` import/export.
- **HDMI / USB-C Projector Support:** Built-in Display Switcher moves GhostPrompter directly to your laptop screen (snapped right below your webcam) while your slides run fullscreen on the external projector in **Extended Display** mode.
- **$0 Forever:** No subscriptions, no cloud accounts, no paid code-signing certificates required.

---

## Quick Start ($0 Local Run on macOS or Windows)

**Prerequisite:** Install free [Node.js LTS](https://nodejs.org/) (v20 or v22).

```bash
cd ghost-prompter
npm install
npm start
```

### Run Unit Tests
```bash
npm test
```

---

## Building Standalone Installers for $0 (No Paid Apple/Microsoft Cert Needed)

### On macOS (`.dmg` & `.zip` for Apple Silicon + Intel)
```bash
npm run build:mac
```
Output is saved in `dist/`.
> **First-launch note on unsigned macOS builds ($0):** Because this avoids Apple's $99/year Developer Program, macOS Gatekeeper may warn on first open. Right-click `GhostPrompter.app` → **Open** → **Open** (or run `xattr -cr /Applications/GhostPrompter.app` once).

### On Windows (`.exe` Installer + Portable `.exe`)
```bash
npm run build:win
```
Output is saved in `dist/`.
> **First-launch note on unsigned Windows builds ($0):** Windows SmartScreen may show "Windows protected your PC" on an unsigned `.exe`. Click **More info → Run anyway** once.

### Automatic $0 Builds via GitHub Actions
Push this folder to a **public GitHub repository** (free), open the **Actions** tab, and click **Run workflow** on `Build macOS & Windows Installers ($0)`. GitHub builds both macOS and Windows installers for free and lets you download them as artifacts.

---

## Presenting with Zoom / Teams vs. HDMI / USB-C

| Setup | How GhostPrompter Stays Hidden |
|---|---|
| **Zoom, MS Teams, Google Meet, OBS** | Automatic! Keep the green **Hidden from Share** pill enabled. Even when sharing your entire desktop, viewers only see what's underneath the teleprompter. |
| **HDMI / USB-C Projector** | Set macOS/Windows display settings to **Extended Display** (not Mirror). Play your slides on the projector display, then open the **Displays** icon in GhostPrompter and click your **laptop display** so notes stay right below your webcam and never appear on the projector. |

> **Important hardware note:** If you **mirror** your laptop screen over HDMI/USB-C, both screens receive the exact same GPU video signal, so no software on earth can hide a window from a mirrored projector. Always use **Extended Display** when presenting over a cable.

---

## Global Shortcuts (Work Even While PowerPoint / Keynote Is Focused)

| macOS | Windows | Action |
|---|---|---|
| `⌘ ⇧ Space` | `Ctrl + Shift + Space` | Play / Pause auto-scroll |
| `⌘ ⇧ H` | `Ctrl + Shift + H` | Hide to nearest edge / Reveal |
| `⌘ ⇧ ←` / `→` | `Ctrl + Shift + ←` / `→` | Hide behind Left / Right edge |
| `⌘ ⇧ G` | `Ctrl + Shift + G` | Toggle Click-Through (click slides underneath) |
| `⌘ ⇧ ↑` / `↓` | `Ctrl + Shift + ↑` / `↓` | Increase / Decrease WPM scroll speed |
| `⌘ ⇧ [` / `]` | `Ctrl + Shift + [` / `]` | Jump to Previous / Next slide section |
