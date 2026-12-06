<div align="center">

<img src="icons/icon-128.png" alt="Infi-Shield AdBlocker Pro" width="96" height="96" />

# Infi-Shield AdBlocker Pro

**Next-Gen Manifest V3 AdBlocker with Network Interception, Zero-Blink Cosmetic Filtering, Anti-Adblock Defusers, Betting/Spam Redirect Shield, and YouTube Engine.**

![Manifest V3](https://img.shields.io/badge/Manifest-V3-10b981?style=for-the-badge)
![Version](https://img.shields.io/badge/Version-1.2.3-3b82f6?style=for-the-badge)
![Platform](https://img.shields.io/badge/Browser-Chromium%20%7C%20Chrome%20%7C%20Edge%20%7C%20Brave-6366f1?style=for-the-badge)

</div>

---

## Overview

**Infi-Shield AdBlocker Pro** is a multi-layered Chromium extension built on Manifest V3. Rather than relying solely on static URL blocking, it coordinates **network-level `declarativeNetRequest` rules**, **MAIN-world scriptlet surrogates**, **YouTube InnerTube payload sanitization**, and **zero-blink CSS/DOM filtering** to remove ads, trackers, pop-unders, and anti-adblock walls without breaking page layouts or video playback.

---

## Key Features

- **Layer 1 — Network & Tracking Interception (`declarativeNetRequest`)**
  - Blocks requests to major ad networks, programmatic exchanges, analytics, and telemetry domains via static MV3 rulesets ([rules.json](rules.json)).
  - Strips tracking query parameters (`fbclid`, `gclid`, `dclid`, `utm_*`, `msclkid`, `mc_eid`, `zanpid`, `_hsenc`, `_hsmi`, `igshid`) on top-level navigations.
  - Redirects third-party ad SDK scripts (`ima3.js`, `gpt.js`, `adsbygoogle.js`, `show_ads.js`, `/ads.js`, `/prebid.js`, `/adframe.js`) to a local no-op surrogate.
- **Layer 2 — Zero-Blink Cosmetic Filtering**
  - Applies `document_start` stylesheet rules ([adblock.css](adblock.css)) scoped to `html:not([data-infi-paused="true"])` so pausing or whitelisting takes effect cleanly.
  - Keeps bait-prone containers measurable (`300x250`, off-screen and transparent) so anti-adblock visibility/dimension probes pass instead of locking the page.
  - Collapses third-party ad iframes, AMP ad components, and common GDPR/cookie consent overlays, backed by a batched `MutationObserver` cleaner in [content.js](content.js).
- **Layer 3 — Anti-Adblock Defusers & Redirect Shield**
  - **SDK Surrogates ([defusers/ad-defuser.js](defusers/ad-defuser.js))**: Emulates `google.ima`, Google Publisher Tag (`googletag`), and AdSense (`adsbygoogle`) globals, plus spoofs bait dimensions and bait `fetch`/`XHR` checks.
  - **Pop-Under & Betting/Spam Shield ([defusers/popunder-defuser.js](defusers/popunder-defuser.js))**: Blocks `window.open()` pop-unders with an inert `Proxy` window, stops `history.go(1)` back-button traps, and intercepts click/navigation redirects to known betting, matka, link-shortener, and spam domains (`.cfd`, `.cyou`), surfacing a live toast notice.
- **Layer 4 — YouTube Watch & Shorts Engine**
  - **Payload Sanitizer ([yt-main-world.js](yt-main-world.js))**: Strips `adPlacements`, `playerAds`, `adSlots`, sponsored cue markers, and promoted feed/reel entries from YouTube InnerTube responses and `JSON.parse` calls while leaving signed verification fields intact.
  - **Watch & Shorts Automation ([content.js](content.js))**: Fast-skips watch-page video ads (`16x` speed, muted, auto-seek & skip-button click) while restoring your original volume and playback rate, auto-advances sponsored Shorts reels across multiple locales, dismisses anti-adblock enforcement dialogs, and includes automatic recovery for playback error `282054944`.
- **Interactive Popup & Element Zapper**
  - Dark-mode dashboard ([popup.html](popup.html), [popup.js](popup.js), [popup.css](popup.css)) with a **Master Shield** toggle, one-click per-site pause/resume (**Whitelist**), live **Network Ads**, **YT Skipped**, **Data Saved**, and **Time Saved** counters, and an interactive **Element Zapper** that saves persistent per-domain CSS selectors (`ESC` to cancel, **Reset Zaps** to clear).

---

## Architecture

```mermaid
flowchart LR
    REQ["Browser Request / Page Load"] --> L1["Layer 1: DNR Ruleset (rules.json)\nBlock Ads, Strip UTM/Click IDs, Redirect SDKs"]
    L1 --> L3A["Layer 3: MAIN World (document_start)\nad-defuser.js & popunder-defuser.js"]
    L1 --> L4A["Layer 4 (YouTube): MAIN World\nyt-main-world.js InnerTube Sanitizer"]
    L3A --> L2["Layer 2: ISOLATED World & CSS\nadblock.css + content.js Cleaner & Zapper"]
    L4A --> L4B["Layer 4: ISOLATED World\nWatch Hyper-Skipper & Shorts Scroller"]
    L2 --> BG["Background Service Worker (background.js)\nStorage, Dynamic Whitelist, Badge Telemetry"]
    L4B --> BG
    BG <--> UI["Popup Dashboard (popup.html / popup.js)"]
```

---

## Installation (Load Unpacked)

Because **Infi-Shield AdBlocker Pro** is packaged as a local Manifest V3 extension, you can install it in any Chromium-based browser in under a minute:

1. Clone or download this repository to your machine.
2. Open your browser's extensions page:
   - **Chrome**: `chrome://extensions`
   - **Edge**: `edge://extensions`
   - **Brave**: `brave://extensions`
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the project root directory (the folder containing [manifest.json](manifest.json)).
5. Pin **Infi-Shield AdBlocker Pro** to your toolbar for quick access to telemetry, whitelisting, and the Element Zapper.

---

## Usage

| Control | What It Does |
| :--- | :--- |
| **Shield Protection Toggle** | Enables or pauses the DNR static ruleset, MAIN-world scriptlets, and cosmetic filtering globally. Badge updates to `OFF` when paused. |
| **Pause / Resume on this site** | Adds or removes the active domain in `whitelistedDomains`, creates a high-priority DNR `allow` rule, updates the bypass mirror, and reloads the tab. |
| **Zap Element** | Activates crosshair highlight mode on the active page. Click any annoying overlay or widget to remove it and persist its selector for that domain (press `ESC` to cancel). |
| **Reset Zaps (N)** | Appears when the current domain has saved zap selectors; clears all custom filters for that site and reloads the page. |

---

## Project Structure

```text
INFI-ADBLOCKER/
├── manifest.json               # Extension manifest (MV3, permissions, content scripts, DNR)
├── background.js               # Service worker: DNR ruleset toggling, whitelist, badge & telemetry
├── rules.json                  # Static declarativeNetRequest rules (ads, surrogates, query strip, betting/spam)
├── adblock.css                 # Layer 2 zero-blink cosmetic rules, bait styling, zapper & toast UI
├── content.js                  # ISOLATED-world engine: YT skipper/scroller, DOM cleaner, Element Zapper
├── yt-main-world.js            # MAIN-world YouTube InnerTube & JSON.parse ad payload sanitizer
├── defusers/
│   ├── ad-defuser.js           # MAIN-world IMA3, GPT, AdSense surrogates & anti-adblock bait spoofers
│   └── popunder-defuser.js     # MAIN-world pop-under, back-trap & betting/spam redirect shield
├── popup.html                  # Extension popup markup
├── popup.css                   # Dark-theme popup styling
├── popup.js                    # Popup controller (master switch, whitelist, zapper, telemetry)
├── icons/                      # Extension icons (16x16, 48x48, 128x128)
├── package.json                # Node dev/test dependencies (playwright, jsdom, ws)
├── test-ad-detection.js        # JSDOM unit tests for YouTube Shorts sponsored-reel detection
├── test-playwright.js          # Playwright interactive YouTube Shorts verification script
├── test-extension-loaded.mjs   # Headless Playwright check for runtime injection & Shorts DOM
├── test-ext-context.mjs        # Playwright service-worker & manifest verification check
└── test-websocket-cdp.mjs      # Chrome DevTools Protocol (port 9222) YouTube Shorts inspector
```

---

## Permissions Explained

| Permission | Purpose |
| :--- | :--- |
| `declarativeNetRequest` | Enforces static ad/tracker/redirect blocking rules and dynamic per-site allowlist rules. |
| `declarativeNetRequestFeedback` | Tracks matched rule events in unpacked/debug mode to increment the live blocked counter. |
| `storage` | Persists master toggle state, `whitelistedDomains`, `customFilters` (zaps), and telemetry counts locally. |
| `tabs` & `activeTab` | Resolves the active tab's hostname for per-site whitelisting, dynamic zapper injection, and tab reloads. |
| `scripting` | Mirrors bypass flags (`__infi_ab`) to `MAIN`-world `localStorage` and injects the Element Zapper into pre-existing tabs. |
| `<all_urls>` | Enables network filtering, cosmetic hiding, and redirect protection across websites. |

---

## Development & Testing

Install the Node dependencies listed in [package.json](package.json):

```bash
npm install
```

Run the included verification scripts directly with Node:

```bash
# Unit test sponsored Shorts ad-detection logic in JSDOM
node test-ad-detection.js

# Verify extension loading & service worker context via Playwright
node test-ext-context.mjs
node test-extension-loaded.mjs

# Headed Playwright test on YouTube Shorts
node test-playwright.js
```

> [!NOTE]
> `test-websocket-cdp.mjs` connects to an already-running browser instance exposing Chrome DevTools Protocol on `127.0.0.1:9222` with a YouTube Shorts tab open.
