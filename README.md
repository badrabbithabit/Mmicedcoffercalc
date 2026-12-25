# Coffee Ratio Calculator

## Overview
A **Progressive Web App (PWA)** with a minimal **Swift iOS wrapper** for calculating coffee ratios specifically for **Japanese Iced Coffee on a Moccamaster**. The PWA is the single source of truth — all calculation logic lives in the JavaScript layer. The Swift app is a bare-bones WKWebView shell.

The UI is a split-flap (Solari/departures-board) display: the recipe renders on an 11×4 board (DOSE / HOT / ICE / TOTL) with a daily rotating quote on a second 11×4 board. See [DESIGN.md](DESIGN.md) for the flipboard engine details.

## Versioning & updates

GitHub Pages caches `css` and `js` for days, and the service worker adds its
own cache layer, so a plain deploy used to reach users only after a force
refresh. Two layers fix that (no build step):

1. **Cache-busting URLs** — `index.html` loads assets as `…?v=X.Y.Z`.
   Pages serves `index.html` with `no-cache`, so every page load sees the
   new URLs and fetches fresh JS.
2. **Live update check** — on load, `app.js` fetches `version.json`
   (`cache: no-store`, always the server truth) and, if the deployed version
   differs from the running bundle, shows a "New version available — RELOAD"
   banner. The reload picks up the new `?v=` tags, so it actually delivers
   the new build.

The version lives in four synced places: `pwa/version.js` (bundled truth),
`pwa/version.json` (server truth), the `?v=` tags in `pwa/index.html`, and
the `CACHE_NAME` in `pwa/sw.js` (so clients re-install the service worker).
Bump all four at once:

```sh
node tools/bump-version.mjs       # patch bump (1.0.0 -> 1.0.1)
node tools/bump-version.mjs 2.0.0 # or set explicitly
# (or via npm: npm run bump / npm run bump 2.0.0)
```

Then commit and push — Pages deploys `pwa/` on every push to `main`.
`node tests.js` fails if the four places ever drift out of sync.

## Project Structure

```
coffee-calculator/
├── pwa/                          # PWA — the heart of the app
│   ├── index.html                # Entry point (with FLAP / BC-1 theme toggle)
│   ├── styles.css                # Styling (split-flap + Teenage Engineering EP/BC-1 theme)
│   ├── recipe.js                 # Pure logic: ratio math + board lines (UMD, shared with tests)
│   ├── themes.js                 # Theme registry & VU meter mapping (UMD, shared with tests)
│   ├── app.js                    # Split-flap / LED engine, theme persistence & UI wiring
│   ├── version.js                # APP_VERSION (bundled truth — bump via `npm run bump`)
│   ├── manifest.json             # PWA install manifest
│   ├── sw.js                     # Service Worker (offline caching)
│   ├── version.json              # PWA version marker (server truth)
│   └── icons/                    # SVG + PNG icons
├── ios/                          # Swift/iOS wrapper
│   ├── CoffeeCalculatorApp.swift # SwiftUI @main entry point
│   └── ContentView.swift         # UIViewRepresentable wrapping WKWebView
├── tools/
│   └── bump-version.mjs          # Bumps the version in all four synced places
├── package.json                  # npm scripts (test, bump)
├── tests.js                      # Node test suite (node tests.js)
└── README.md                     # This file
```

## How It Works

### Hard-Coded Recipe (Japanese Iced Coffee)
Only the **grounds** amount is adjustable (15–84g slider). Everything else is locked
to the researched Japanese iced coffee standard, so the app can never be misconfigured:

| Setting | Value | Where |
|---------|-------|-------|
| Total ratio | **1:15** (grounds : total liquid) | `BREW_RATIO` in `pwa/recipe.js` |
| Hot : Ice split | **60% : 40%** | `ICE_PERCENT` in `pwa/recipe.js` |
| Max Batch | 1250g (1.25L) | `MAX_BATCH_GRAMS` in `pwa/recipe.js` — the Moccamaster KBG (non-insulated) carafe/reservoir capacity, 1.25 L / 40 oz; warns when exceeded (slider max 84g → 1260g, so the warning is reachable at the top of the slider) |

Sources: Online Coffee Guide ("keep total ratio near 1:15, put about 40% of the
water in the server as ice"), Complete Home Barista (1:15–1:16 total), Barista At Home (1:15 total, ⅔ hot / ⅓ ice),
and r/Coffee Moccamaster flash-brew reports (1:10 hot-water concentrate diluted to 1:15 by ~40% ice —
the same 3:1 hot:ice math).

### Data Flow
```
Grounds Slider (15-84g) ──▶ calculate() ──▶ applyRecipe() ──▶ DOM + flipboard
  (the only input)            (app.js)       recipe.js math      (140ms debounce)
```

### Core Math
All math lives in `recipeFor(grounds)` in `pwa/recipe.js` — the single
implementation used by both the app and the tests:

```javascript
// 1. Total water from grounds × brew ratio (1:15)
totalWater = grounds × 15
// e.g., 30g × 15 = 450g total water

// 2. Split between hot water and ice
hotWater = totalWater × 0.60
ice      = totalWater × 0.40

// 3. Total output
totalOutput = hotWater + ice   // = totalWater

// 4. Max batch constraint
warning = totalOutput > 1250   // 1.25L max (KBG non-insulated carafe)
```

### Example Calculation (30g grounds, hard-coded recipe)
- Total water = 30 × 15 = **450g**
- Hot water = 450 × 0.60 = **270g** (brew at ~1:9 — a concentrate)
- Ice = 450 × 0.40 = **180g**
- Total = **450g** = 0.45L — ends at the classic 1:15 strength

### Board Rows
The recipe board renders 4 rows (11 cols, gap columns 5 & 7, static glyphs in
yellow, unit letter static):

| Row | Label | Glyph | Value | Unit |
|-----|-------|-------|-------|------|
| 1 | `DOSE` | 🫘 U+1FAD8 bean | grounds | G (g) |
| 2 | `HOT` | ♨ hot spring | hot water | ㎖ (U+3396, ml) |
| 3 | `ICE` | ❄ snowflake | ice | G (g) |
| 4 | `TOTL` | 🥤 U+1F964 | total | **㎖ (U+3396, ml)** |

## PWA Details

### Manifest (`manifest.json`)
- `display: standalone` — launches as an app, not in browser
- `apple-mobile-web-app-capable` meta tag in HTML header
- SVG + PNG icons
- `scope: /` — all paths under root

### Service Worker (`sw.js`)
- **Install**: Caches all static assets (`index.html`, `styles.css`, `recipe.js`, `app.js`, `version.js`, `manifest.json`)
- **Activate**: Cleans old caches, claims all clients
- **Fetch**: Network-first strategy — tries fetch, falls back to cache
- Bump `CACHE_NAME` on every deploy so clients pick up the new bundle

### Offline
The app works fully offline once loaded. The service worker caches everything on first visit.

## iOS Wrapper Details

### ContentView.swift
- `UIViewRepresentable` wrapping `WKWebView` with a `Coordinator` navigation delegate
- `webView.loadFileURL(indexURL, allowingReadAccessTo: pwaURL)` — loads `index.html` from the bundled `pwa/` folder
- `scrollView.bounces = false`, inline media playback on — pure fullscreen experience, no chrome

### To build the iOS app:
1. Create a new Xcode iOS App project
2. Add `CoffeeCalculatorApp.swift` as the `@main` entry
3. Add `ContentView.swift`
4. Add the entire `pwa/` folder as a **folder reference** (blue folder) in the Xcode project, not a group
5. `Bundle.main` finds `index.html` from the copied bundle folder at runtime

## CSS Architecture

### Color System (`styles.css` top-of-file)
Dark-only theme (split-flap board aesthetic):

```css
--bg: #000                 /* App background */
--surface / --surface-2   /* #000 — no separate card surface */
--text-primary: #f5f5f3   /* Near-white */
--text-secondary: #9b9ba3 /* Muted text */
--accent: #ffb424         /* Amber (values, slider, warning) */
--brand: #ffb424          /* Brand wordmark */
```

### CSS Classes Reference
| Class | Purpose |
|-------|---------|
| `.app` | Root flex container with safe-area padding (100dvh) |
| `.panel` / `.panel-top` / `.panel-quote` | Grey Changi-style board housing |
| `.brand` / `.brand-name` / `.brand-sub` | BRH Brewhouse wordmark |
| `.board` / `.tile-grid` | Split-flap board + CSS grid (11 cols) |
| `.tile` / `.tile-inner` / `.tile-front` / `.tile-back` | One flap (3D flip pair) |
| `.accent-bar` / `.accent-segment` | Cycling color blocks, top corners |
| `.controls` / `.slider` | Grounds slider — the only input |
| `.warning` | Max batch warning (hidden unless triggered) |

### Reduced Motion
- CSS: all transitions/animations snap to 0.01ms
- JS: tiles commit instantly with no scramble/flip (`prefers-reduced-motion` checked in `app.js`)

## JS Architecture

### `pwa/recipe.js` — pure logic (UMD)
| Export | Purpose |
|--------|---------|
| `recipeFor(grounds)` | The ratio math → `{ valid, grounds, hot, ice, total, warning }` |
| `boardLines(grounds)` | The 4 recipe board rows (`DOSE/HOT/ICE/TOTL`) |
| `wrapQuote(text)` | Fit a quote onto the 11×4 quote board, `…` truncation |
| `BREW_RATIO`, `ICE_PERCENT`, `MAX_BATCH_GRAMS`, `COLS`, `ROWS`, `GAP_COLS`, `STATIC_CHARS` | Shared constants |

Loaded as a classic script in the browser (`window.Recipe`) and as a CommonJS
module in Node — which is what lets `tests.js` assert against the exact code
that ships.

### `pwa/app.js` — flipboard engine + UI wiring
| Piece | Purpose |
|-------|---------|
| `createTile()` / `makeBoard()` | Split-flap display engine: per-tile scramble + 3D flip, stagger cascade, in-flight safety, reduced-motion |
| `calculate()` | Slider `input` — updates controls instantly, debounces the board 140ms |
| `flushBoard()` | Slider `change` — commits the board immediately |
| `applyRecipe(grounds)` | Pushes `boardLines(grounds)` to the board + warning state |
| `runResetAnimation()` | Load-time cascade reveal of recipe + quote |
| `quoteOfToday()` | `dayOfYear % 12` into the attributed quote list |

All in an IIFE — zero global pollution.

## Testing
```
node tests.js
```
`tests.js` imports `pwa/recipe.js` directly (no re-implementation) and covers:
the ratio math (all slider bounds + 1.25L warning + invalid inputs), the 4-row
board layout (label/gap/glyph/value/unit positions), and quote wrapping.

## Adding New Features
1. **Change the recipe math** → edit `recipe.js` only, then run `node tests.js` and extend the tests
2. **New board row** → bump `ROWS` in `recipe.js`, add the line in `boardLines()`, update `styles.css` grid
3. **New quote** → add to `QUOTES` in `app.js` (keep ≤ ~44 chars so it fits 11×4)
4. **New iOS feature** → modify `ContentView.swift`
