# Theme System & Globe UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Light/dark theme system with OS-following default and a toggle, a non-spinning globe camera that frames the actual results, and a click-a-dot focus mode that isolates one airport's routes.

**Architecture:** Theming is one override stylesheet (`assets/theme.css`) keyed off `data-theme` on `<html>`, driven by a small `src/theme.js` module — the 36KB `index.html` and the template strings in `src/app.js` are NOT restyled inline. Globe changes extend the existing pure adapter (`src/globeData.js`, unit-tested) with camera-fit and filter helpers, and `src/globeView.js` wires click handlers inside its existing never-throw guards.

**Tech Stack:** Vanilla JS ES modules, CSS custom properties, globe.gl (already vendored), `node --test` for unit tests.

**Spec:** `docs/superpowers/specs/2026-07-03-theme-and-globe-ux-design.md`
**Branch:** `feature/globe-ux-theme` (already checked out, based on `feature/globe-view-cache-surfacing`)

## Global Constraints

- Extension CSP `script-src 'self'` — no CDN/remote loads; all assets local.
- No changes to `manifest.json`, search logic, cache behavior, or the results-list content.
- `index.html` markup edits limited to: one `<link>` tag, one theme-toggle button, one focus chip. `app.js` edits limited to: one import + one `initTheme()` call. Everything visual comes from `assets/theme.css`.
- globeView.js exported functions must remain exception-safe (never throw/reject to callers) — all new handlers go inside the existing try/catch pattern with `console.warn("AYCF globe:", error)`.
- localStorage keys: theme `"aycfTheme"` (values `"light"`/`"dark"`, absent = follow system); collapse key `"aycfGlobeCollapsed"` unchanged.
- Dark palette (exact values): page `#070d1d`, surface `#101a30`, raised `#16233f`, text `#e5e9f2`, muted `#94a3b8`, border `#233250`, accent `#ff2d87`, cyan `#22d3ee`. Light theme keeps brand navy `#20006D` / magenta `#C90076`.
- Unit tests: `node --test tests/*.test.js` (NEVER the `tests/` directory form — broken on this Node). All existing tests must stay green except the one ring-shape assertion Task 2 explicitly updates.
- Commit after every task. Repo: `/Users/tamirm/AllYouCanFlyPro`.

## Key codebase facts

- `src/globeView.js` (211 lines) — read it fully before editing; every export wraps its body in try/catch. Auto-rotate is set at lines 83-85 (`controls.autoRotate = true; controls.autoRotateSpeed = 0.45;`). Camera is set in `renderData()` at lines 124-126 (pointOfView on `rings[0]`). `renderData` is the single place datasets are pushed to the globe.
- `src/globeData.js` (113 lines) — pure module. `buildGlobeData` returns `{points, arcs, rings}`; arcs currently have `{startLat, startLng, endLat, endLng, color, label}` and are deduped by `` `${fromCode}|${toCode}|${color}` ``; rings currently `{lat, lng}`.
- `tests/globeData.test.js` — has `assert.deepEqual(rings[0], { lat: 32.0, lng: 34.9 })` in the direct-flight test; Task 2 adds `code` to rings so this assertion must be updated in the same commit.
- `index.html`: `<body class="bg-gray-50">` at line 145. Header button row (About / AYCF website / GitHub buttons) is the `div.flex.justify-center.gap-2.items-center` at lines 154-170 — the theme toggle goes there. Globe panel header row (`🌍 Route Globe` + `#globe-toggle`) is at lines ~597-604 — the focus chip goes between title and Hide button. The globe `<style>` block ends at line ~30; add the theme.css `<link>` right after it.
- `src/app.js`: imports at lines 2-4 (dexie, globeView, cacheStats). `initApp()` at ~line 147 currently: `importRoutes()`, `initAirports()`, `initGlobeToggle()`, `updateCacheStats()`.
- Tailwind runs as a runtime script (Play-CDN style, vendored) that injects utilities into `<head>` — override specificity matters: `[data-theme="dark"] .bg-gray-100` (0-2-0) beats `.bg-gray-100` (0-1-0) regardless of order; both-theme modernization rules use `body .rounded-md`-style bumps (0-1-1).
- Utility-class inventory that the dark skin must cover (from grep over index.html + app.js templates): `bg-gray-50` (body), `bg-gray-100` ×25, `bg-white` ×13, `bg-gray-200` ×13, `bg-gray-300` ×12, `bg-gray-400`, `bg-gray-600`, `bg-gray-800` ×3, `bg-[#F5F5F5]` ×2, `text-gray-500/600/700/800`, `text-[#20006D]` ×7, `text-[#C90076]` ×4, `border-gray-300` ×25, `border-gray-400`, `border-[#20006D]`, `placeholder-gray-400`, `bg-emerald-100 text-emerald-700` (cache badge), plus default `border-b` and result-card `border` (default gray-200).

---

### Task 1: Theme system — `src/theme.js`, `assets/theme.css`, toggle button, wiring

**Files:**
- Create: `src/theme.js`
- Create: `assets/theme.css`
- Test: `tests/theme.test.js`
- Modify: `index.html` (link tag after the globe style block ~line 30; toggle button in header row ~line 169)
- Modify: `src/app.js` (import ~line 4; `initTheme()` first line of `initApp()` ~line 147)

**Interfaces:**
- Consumes: DOM id `theme-toggle` (created here), localStorage key `"aycfTheme"`.
- Produces: `resolveTheme(stored, systemPrefersDark) -> "light"|"dark"` (pure); `initTheme() -> void`; `toggleTheme() -> void`; `data-theme` attribute on `<html>` that `assets/theme.css` keys off. Dev override: `?theme=dark|light` URL param (used by the controller's headless screenshots; harmless in the extension).

- [ ] **Step 1: Write the failing test** — create `tests/theme.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveTheme } from "../src/theme.js";

test("stored 'light' or 'dark' always wins over system", () => {
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("light", true), "light");
});

test("no stored value follows the system preference", () => {
  assert.equal(resolveTheme(null, true), "dark");
  assert.equal(resolveTheme(null, false), "light");
});

test("garbage stored values fall back to system", () => {
  assert.equal(resolveTheme("blue", true), "dark");
  assert.equal(resolveTheme(undefined, false), "light");
  assert.equal(resolveTheme("", true), "dark");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/*.test.js`
Expected: theme.test.js FAILS with `ERR_MODULE_NOT_FOUND`; the other 14 tests pass.

- [ ] **Step 3: Create `src/theme.js`**:

```js
// Light/dark theme controller. Pure decision logic (resolveTheme) is exported
// for unit tests; everything DOM-touching degrades to light theme on error.

export function resolveTheme(stored, systemPrefersDark) {
  if (stored === "light" || stored === "dark") return stored;
  return systemPrefersDark ? "dark" : "light";
}

const THEME_KEY = "aycfTheme";
let media = null;

function readStored() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function systemPrefersDark() {
  try {
    media = media || window.matchMedia("(prefers-color-scheme: dark)");
    return media.matches;
  } catch {
    return false;
  }
}

function applyTheme(theme) {
  try {
    document.documentElement.dataset.theme = theme;
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.textContent = theme === "dark" ? "☀️" : "🌙";
      btn.title = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    }
  } catch (error) {
    console.warn("AYCF theme:", error);
  }
}

export function toggleTheme() {
  try {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  } catch (error) {
    console.warn("AYCF theme:", error);
  }
}

export function initTheme() {
  try {
    let devOverride = null;
    try {
      devOverride = new URLSearchParams(location.search).get("theme");
    } catch {
      // location unavailable — ignore
    }
    const initial =
      devOverride === "dark" || devOverride === "light"
        ? devOverride
        : resolveTheme(readStored(), systemPrefersDark());
    applyTheme(initial);

    // Follow live OS changes only while the user has no explicit override.
    try {
      media = media || window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", (e) => {
        if (!readStored()) applyTheme(e.matches ? "dark" : "light");
      });
    } catch {
      // matchMedia unsupported — static theme is fine
    }

    const btn = document.getElementById("theme-toggle");
    if (btn) btn.addEventListener("click", toggleTheme);
  } catch (error) {
    console.warn("AYCF theme:", error);
    applyTheme("light");
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/*.test.js`
Expected: 17 pass, 0 fail.

- [ ] **Step 5: Create `assets/theme.css`** (modernization for both themes + full dark skin):

```css
/* ==========================================================================
   AYCF theme layer.
   1) Modernization applied to BOTH themes (radius, shadows, transitions).
   2) Dark skin under [data-theme="dark"], overriding the Tailwind utility
      classes the app actually uses. Specificity: [data-theme] .class (0-2-0)
      beats runtime-generated .class (0-1-0); both-theme rules use body-
      prefixed selectors (0-1-1) for the same reason.
   ========================================================================== */

/* ---------- 1. Modern polish (both themes) ---------- */

body button,
body a,
body input,
body select,
body textarea {
  transition:
    background-color 0.18s ease,
    color 0.18s ease,
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    transform 0.12s ease;
}

body button:active {
  transform: scale(0.98);
}

body .rounded-md {
  border-radius: 10px;
}

body .rounded-lg {
  border-radius: 14px;
}

body .shadow-md {
  box-shadow:
    0 1px 2px rgba(2, 8, 30, 0.08),
    0 4px 16px rgba(2, 8, 30, 0.1);
}

body .shadow-xl {
  box-shadow:
    0 2px 6px rgba(2, 8, 30, 0.14),
    0 16px 48px rgba(2, 8, 30, 0.22);
}

body :focus-visible {
  outline: 2px solid #c90076;
  outline-offset: 2px;
}

/* ---------- 2. Dark palette ---------- */

[data-theme="dark"] {
  --bg: #070d1d;
  --surface: #101a30;
  --raised: #16233f;
  --text: #e5e9f2;
  --muted: #94a3b8;
  --border: #233250;
  --accent: #ff2d87;
  color-scheme: dark;
}

[data-theme="dark"] body,
[data-theme="dark"] .bg-gray-50 {
  background-color: var(--bg);
  color: var(--text);
}

/* Surfaces */
[data-theme="dark"] .bg-gray-100,
[data-theme="dark"] .bg-\[\#F5F5F5\] {
  background-color: var(--surface);
}
[data-theme="dark"] .bg-white {
  background-color: var(--raised);
}
[data-theme="dark"] .bg-gray-200 {
  background-color: var(--raised);
}
[data-theme="dark"] .bg-gray-300 {
  background-color: #1d2c4d;
}
[data-theme="dark"] .bg-gray-400 {
  background-color: #2a3b5f;
}
[data-theme="dark"] .bg-gray-600 {
  background-color: #33415e;
}
[data-theme="dark"] .bg-gray-800 {
  background-color: #1e293b;
}
[data-theme="dark"] .hover\:bg-gray-300:hover {
  background-color: #26375c;
}

/* Text */
[data-theme="dark"] .text-gray-500,
[data-theme="dark"] .text-gray-600 {
  color: var(--muted);
}
[data-theme="dark"] .text-gray-700,
[data-theme="dark"] .text-gray-800 {
  color: var(--text);
}
[data-theme="dark"] .text-\[\#20006D\] {
  color: #c7d2fe;
}
[data-theme="dark"] .text-\[\#C90076\] {
  color: var(--accent);
}
[data-theme="dark"] .placeholder-gray-400::placeholder {
  color: #64748b;
}

/* Borders */
[data-theme="dark"] .border,
[data-theme="dark"] .border-b,
[data-theme="dark"] .border-gray-300,
[data-theme="dark"] .border-gray-400 {
  border-color: var(--border);
}
[data-theme="dark"] .border-\[\#20006D\] {
  border-color: #4f46a8;
}

/* Inputs & selects sit on surfaces */
[data-theme="dark"] input,
[data-theme="dark"] select,
[data-theme="dark"] textarea {
  background-color: var(--raised);
  color: var(--text);
  border-color: var(--border);
}

/* Cache badge */
[data-theme="dark"] .bg-emerald-100 {
  background-color: rgba(16, 185, 129, 0.16);
}
[data-theme="dark"] .text-emerald-700 {
  color: #34d399;
}

/* Focus ring accent */
[data-theme="dark"] body :focus-visible {
  outline-color: var(--accent);
}

/* Scrollbars */
[data-theme="dark"] ::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}
[data-theme="dark"] ::-webkit-scrollbar-thumb {
  background: #2a3b5f;
  border-radius: 8px;
}
[data-theme="dark"] ::-webkit-scrollbar-track {
  background: var(--bg);
}
```

- [ ] **Step 6: Wire into `index.html`.** (a) Add the stylesheet link immediately after the closing `</style>` of the globe style block (~line 30):

```html
  <link rel="stylesheet" href="./assets/theme.css">
```

(b) Add the toggle button inside the header button row — after the GitHub `</a>` (line ~169), before that row's closing `</div>`:

```html
            <button id="theme-toggle" title="Toggle theme"
                    class="inline-flex items-center justify-center flex-nowrap min-w-0 whitespace-nowrap bg-gray-200 text-gray-700 px-3 py-2 rounded-md font-bold shadow-md hover:bg-gray-300 transition cursor-pointer">
              🌙
            </button>
```

- [ ] **Step 7: Wire into `src/app.js`.** Add the import next to the existing globeView/cacheStats imports (~line 4):

```js
import { initTheme } from './theme.js';
```

Make `initTheme();` the FIRST line inside `initApp()` (before `await importRoutes();`) so the theme applies before any async work:

```js
  async function initApp() {
    initTheme();
    await importRoutes();    // Wait for routes data to be imported and stored in IndexedDB (fills window.ROUTES)
    await initAirports();    // Then load airports and initialize autocomplete (which uses window.ROUTES)
    initGlobeToggle();
    updateCacheStats();
  }
```

- [ ] **Step 8: Static checks**

Run: `node --check src/app.js && node --check src/theme.js && node --test tests/*.test.js`
Expected: clean, 17 pass.

- [ ] **Step 9: Commit**

```bash
git add src/theme.js assets/theme.css tests/theme.test.js index.html src/app.js
git commit -m "feat: light/dark theme system with OS-follow default and toggle"
```

---

### Task 2: `src/globeData.js` — arc codes, ring codes, camera fit, focus filter (TDD)

**Files:**
- Modify: `src/globeData.js`
- Test: `tests/globeData.test.js` (append new tests; update ONE existing assertion)

**Interfaces:**
- Consumes: existing `buildGlobeData` internals.
- Produces (Task 3 depends on exact names):
  - Arcs gain `fromCode: string, toCode: string`.
  - Rings gain `code: string` (BREAKS the existing `deepEqual(rings[0], {lat, lng})` test — update it here).
  - `fitCameraToPoints(points) -> {lat: number, lng: number, altitude: number}` — bounding-box midpoint, altitude `clamp(spread/40 + 0.9, 1.2, 2.5)`; empty input → `{lat: 30, lng: 20, altitude: 2}`. (Anti-meridian wraparound not handled — fine for the Wizz Europe/Middle-East network; documented in a comment.)
  - `filterGlobeData(data, code) -> {points, arcs, rings}` — arcs touching `code`; points whose code is `code` or an endpoint of a kept arc; rings whose code is kept.

- [ ] **Step 1: Update the one breaking assertion.** In `tests/globeData.test.js`, in the test `"direct flight produces one cyan arc, cyan destination point, origin ring + magenta origin point"`, change:

```js
  assert.deepEqual(rings[0], { lat: 32.0, lng: 34.9 });
```

to:

```js
  assert.deepEqual(rings[0], { lat: 32.0, lng: 34.9, code: "TLV" });
```

- [ ] **Step 2: Append the new failing tests** to `tests/globeData.test.js`:

```js
import { fitCameraToPoints, filterGlobeData } from "../src/globeData.js";

test("arcs carry fromCode and toCode", () => {
  const { arcs } = buildGlobeData([{ departureStation: "TLV", arrivalStation: "VIE" }], index);
  assert.equal(arcs[0].fromCode, "TLV");
  assert.equal(arcs[0].toCode, "VIE");
});

test("fitCameraToPoints centers on the bounding-box midpoint with fitted altitude", () => {
  const points = [
    { lat: 32.0, lng: 34.9 },  // TLV
    { lat: 51.9, lng: -0.4 },  // LTN
  ];
  const pov = fitCameraToPoints(points);
  assert.equal(pov.lat, (32.0 + 51.9) / 2);
  assert.equal(pov.lng, (34.9 + -0.4) / 2);
  // spread = max(19.9, 35.3) = 35.3 -> 35.3/40 + 0.9 = 1.7825
  assert.ok(Math.abs(pov.altitude - 1.7825) < 1e-9);
});

test("fitCameraToPoints clamps altitude to [1.2, 2.5]", () => {
  const single = fitCameraToPoints([{ lat: 32, lng: 34.9 }]);
  assert.equal(single.altitude, 1.2); // spread 0 -> 0.9 -> clamped up
  const wide = fitCameraToPoints([
    { lat: -50, lng: -120 },
    { lat: 60, lng: 120 },
  ]);
  assert.equal(wide.altitude, 2.5); // spread 240 -> 6.9 -> clamped down
});

test("fitCameraToPoints handles empty input with a sane default", () => {
  assert.deepEqual(fitCameraToPoints([]), { lat: 30, lng: 20, altitude: 2 });
  assert.deepEqual(fitCameraToPoints(null), { lat: 30, lng: 20, altitude: 2 });
});

test("filterGlobeData keeps only arcs touching the code plus their endpoint dots and rings", () => {
  const data = buildGlobeData(
    [
      { departureStation: "TLV", arrivalStation: "VIE" },
      { departureStation: "TLV", arrivalStation: "FCO" },
      {
        segments: [
          { departureStation: "TLV", arrivalStation: "BUD" },
          { departureStation: "BUD", arrivalStation: "LTN" },
        ],
      },
    ],
    index
  );
  const focused = filterGlobeData(data, "VIE");
  assert.equal(focused.arcs.length, 1);
  assert.equal(focused.arcs[0].toCode, "VIE");
  assert.deepEqual(focused.points.map(p => p.code).sort(), ["TLV", "VIE"]);
  assert.deepEqual(focused.rings.map(r => r.code), ["TLV"]);
});

test("filterGlobeData on a stopover keeps both connecting legs", () => {
  const data = buildGlobeData(
    [{
      segments: [
        { departureStation: "TLV", arrivalStation: "BUD" },
        { departureStation: "BUD", arrivalStation: "LTN" },
      ],
    }],
    index
  );
  const focused = filterGlobeData(data, "BUD");
  assert.equal(focused.arcs.length, 2);
  assert.deepEqual(focused.points.map(p => p.code).sort(), ["BUD", "LTN", "TLV"]);
});

test("filterGlobeData with an unknown code returns empty arcs and only rings/points that match nothing", () => {
  const data = buildGlobeData([{ departureStation: "TLV", arrivalStation: "VIE" }], index);
  const focused = filterGlobeData(data, "ZZZ");
  assert.equal(focused.arcs.length, 0);
  assert.equal(focused.rings.length, 0);
  assert.deepEqual(focused.points.map(p => p.code), []);
});
```

Note the `fitCameraToPoints` fixture for FCO is not needed — tests only use codes already in the fixture (TLV, VIE, FCO, BUD, LTN are all in `ROUTES_FIXTURE`? FCO is NOT — add it):

Also add to `ROUTES_FIXTURE` (top of the file, after the LTN entry):

```js
  {
    departureStation: { id: "FCO", name: "Rome Fiumicino", latitude: 41.8, longitude: 12.2 },
    arrivalStations: [],
  },
```

- [ ] **Step 3: Run tests to verify the new ones fail**

Run: `node --test tests/*.test.js`
Expected: new tests FAIL (`fitCameraToPoints`/`filterGlobeData` not exported; `fromCode` undefined; ring `deepEqual` fails until implementation). Pre-existing theme/cacheStats tests still pass.

- [ ] **Step 4: Implement in `src/globeData.js`.**
(a) In `addArc`, include the codes in the stored object:

```js
    arcs.set(key, {
      startLat: a.lat,
      startLng: a.lng,
      endLat: b.lat,
      endLng: b.lng,
      fromCode,
      toCode,
      color,
      label,
    });
```

(b) In `addRing`, include the code:

```js
    rings.set(code, { lat: c.lat, lng: c.lng, code });
```

(c) Append the two new pure functions at the end of the file:

```js
// Camera position that frames all rendered points: bounding-box midpoint,
// altitude scaled to the larger angular spread and clamped to [1.2, 2.5].
// Anti-meridian wraparound is not handled — the Wizz network (Europe /
// Middle East / Central Asia) never spans it.
export function fitCameraToPoints(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return { lat: 30, lng: 20, altitude: 2 };
  }
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spread = Math.max(maxLat - minLat, maxLng - minLng);
  const altitude = Math.min(2.5, Math.max(1.2, spread / 40 + 0.9));
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2, altitude };
}

// Focus mode: keep only arcs touching `code`, the dots those arcs connect
// (plus the focused dot itself), and rings for kept codes.
export function filterGlobeData(data, code) {
  const arcs = (data.arcs || []).filter(
    (a) => a.fromCode === code || a.toCode === code
  );
  const kept = new Set();
  for (const a of arcs) {
    kept.add(a.fromCode);
    kept.add(a.toCode);
  }
  if (arcs.length > 0) kept.add(code);
  const points = (data.points || []).filter((p) => kept.has(p.code));
  const rings = (data.rings || []).filter((r) => kept.has(r.code));
  return { points, arcs, rings };
}
```

(Note: when no arcs touch `code` — unknown airport — `kept` stays empty, so points/rings filter to empty, matching the unknown-code test.)

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test tests/*.test.js`
Expected: all pass (17 prior + 7 new = 24; count may differ by one if the runner groups differently — zero failures is the criterion).

- [ ] **Step 6: Commit**

```bash
git add src/globeData.js tests/globeData.test.js
git commit -m "feat: arc/ring codes, camera-fit and focus-filter helpers in globe adapter"
```

---

### Task 3: `src/globeView.js` — no spin, fitted camera, click-to-isolate; chip; harness update

**Files:**
- Modify: `src/globeView.js`
- Modify: `index.html` (focus chip in the globe panel header, ~line 599)
- Modify: `tests/globe-harness.html` (more fake routes + theme attribute demo)

**Interfaces:**
- Consumes: `fitCameraToPoints`, `filterGlobeData` from `./globeData.js` (Task 2); DOM id `globe-focus-chip` (created here).
- Produces: no new exports — focus mode is internal. Behavior contract: click dot → isolate; click same dot / empty globe / chip → restore; new search resets focus; auto-rotation off.

- [ ] **Step 1: Update the import** at the top of `src/globeView.js`:

```js
import { buildAirportIndex, buildGlobeData, fitCameraToPoints, filterGlobeData } from "./globeData.js";
```

- [ ] **Step 2: Add focus state** next to the other module-level state (after `let initPromise = null;`):

```js
let fullData = null;    // last full {points, arcs, rings} pushed to the globe
let focusedCode = null; // airport code currently isolated, or null
```

And a chip accessor next to the other element accessors:

```js
const focusChipEl = () => document.getElementById("globe-focus-chip");
```

- [ ] **Step 3: Turn off auto-rotation and make dots clickable.** In `doInitGlobe`, replace:

```js
  const controls = globe.controls();
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.45;
```

with:

```js
  const controls = globe.controls();
  controls.autoRotate = false;

  globe
    .pointRadius((d) => (d.code === focusedCode ? 0.6 : 0.35))
    .onPointClick((d) => {
      try {
        if (!d) return;
        if (focusedCode === d.code) clearFocus();
        else focusAirport(d.code);
      } catch (error) {
        console.warn("AYCF globe:", error);
      }
    })
    .onGlobeClick(() => {
      try {
        clearFocus();
      } catch (error) {
        console.warn("AYCF globe:", error);
      }
    });
```

Also DELETE the now-duplicated static `.pointRadius(0.35)` from the builder chain higher up (line ~58), since the dynamic accessor replaces it.

- [ ] **Step 4: Add the focus helpers** (place after `sizeToContainer`):

```js
function setGlobeData(data) {
  globe.pointsData(data.points).arcsData(data.arcs).ringsData(data.rings);
}

function updateFocusChip() {
  const chip = focusChipEl();
  if (!chip) return;
  if (focusedCode) {
    chip.textContent = `Focused: ${focusedCode} ✕`;
    chip.classList.remove("hidden");
  } else {
    chip.classList.add("hidden");
  }
}

function focusAirport(code) {
  if (!globe || !fullData) return;
  focusedCode = code;
  setGlobeData(filterGlobeData(fullData, code));
  updateFocusChip();
}

function clearFocus() {
  if (!globe || !fullData || focusedCode === null) return;
  focusedCode = null;
  setGlobeData(fullData);
  updateFocusChip();
}
```

- [ ] **Step 5: Rewrite `renderData`'s data/camera section.** Replace the current body of the `try` in `renderData`:

```js
    await initGlobe(containerEl());
    if (!globe) return;
    const { points, arcs, rings } = buildGlobeData(results, airportIndex);
    globe.pointsData(points).arcsData(arcs).ringsData(rings);
    sizeToContainer();
    if (rings.length > 0) {
      globe.pointOfView({ lat: rings[0].lat, lng: rings[0].lng, altitude: 1.9 }, 1200);
    }
```

with:

```js
    await initGlobe(containerEl());
    if (!globe) return;
    fullData = buildGlobeData(results, airportIndex);
    focusedCode = null; // a new search always starts unfocused
    updateFocusChip();
    setGlobeData(fullData);
    sizeToContainer();
    const pov = fitCameraToPoints(fullData.points);
    globe.pointOfView(pov, 1200);
```

- [ ] **Step 6: Bind the chip.** In `initGlobeToggle` (it already runs once at startup and is exception-wrapped), after the existing `btn.addEventListener(...)` block and before `applyCollapsedState();`, add:

```js
    const chip = focusChipEl();
    if (chip) {
      chip.addEventListener("click", () => {
        try {
          clearFocus();
        } catch (error) {
          console.warn("AYCF globe:", error);
        }
      });
    }
```

Also in `destroyGlobe`, add state cleanup alongside `pendingResults = null;`:

```js
    fullData = null;
    focusedCode = null;
```

- [ ] **Step 7: Add the chip to `index.html`.** In the globe panel header row, between the `🌍 Route Globe` `<p>` and the `#globe-toggle` button:

```html
              <button id="globe-focus-chip"
                      class="hidden text-xs font-semibold text-white bg-white/10 hover:bg-white/20 px-2 py-1 rounded-full cursor-pointer">
              </button>
```

- [ ] **Step 8: Update the harness** (`tests/globe-harness.html`): replace the `fakeResults` array with a cluttered set that makes focus mode worth demoing, and note the click affordances in a comment:

```js
    // Cluttered result set: many destinations from TLV — click a dot to
    // isolate its routes, click it again / empty space / the chip to restore.
    const fakeResults = [
      { departureStation: "TLV", arrivalStation: "VIE" },
      { departureStation: "TLV", arrivalStation: "FCO" },
      { departureStation: "TLV", arrivalStation: "BUD" },
      { departureStation: "TLV", arrivalStation: "ATH" },
      { departureStation: "TLV", arrivalStation: "LCA" },
      { departureStation: "TLV", arrivalStation: "OTP" },
      { departureStation: "TLV", arrivalStation: "SOF" },
      { departureStation: "TLV", arrivalStation: "WAW" },
      {
        segments: [
          { departureStation: "TLV", arrivalStation: "BUD" },
          { departureStation: "BUD", arrivalStation: "LTN" },
        ],
      },
      {
        segments: [
          { departureStation: "TLV", arrivalStation: "VIE" },
          { departureStation: "VIE", arrivalStation: "CRL" },
        ],
      },
    ];
```

And add the focus chip to the harness panel header (same markup as index.html Step 7, minus Tailwind — add a matching style rule to the harness `<style>`):

```html
      <button id="globe-focus-chip" class="hidden"></button>
```

```css
    #globe-focus-chip { background: rgba(255,255,255,.12); border: none; color: #fff; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; cursor: pointer; }
    #globe-focus-chip:hover { background: rgba(255,255,255,.22); }
    #globe-focus-chip.hidden { display: none; }
```

(If any airport code above is missing from `routesData`, swap it for one that exists — verify with `grep '"id": "ATH"' src/data/routes.js` etc.; adapter silently skips unknowns, so the demo just loses a dot rather than breaking.)

- [ ] **Step 9: Checks**

Run: `node --check src/globeView.js && node --test tests/*.test.js`
Expected: clean; all tests pass.

- [ ] **Step 10: Commit**

```bash
git add src/globeView.js index.html tests/globe-harness.html
git commit -m "feat: static fitted camera and click-to-isolate focus mode on globe"
```

---

### Task 4: Verification round — suite, screenshots, whole-branch review

**Files:** none (verification; fixes go where the bug is).

**Interfaces:**
- Consumes: everything above.
- Produces: verified branch ready for user testing + merge decision.

- [ ] **Step 1: Full automated suite**

```bash
node --test tests/*.test.js && node --check src/app.js && node --check src/theme.js && node --check src/globeView.js && node --check src/globeData.js
```

Expected: all pass.

- [ ] **Step 2: Controller visual verification** (headless Chrome against `python3 -m http.server 8080`):
  - `tests/globe-harness.html` — globe renders with the cluttered dataset, camera framed on the TLV↔Europe corridor (not spinning: two screenshots ~5s apart must be identical in globe orientation).
  - `index.html?theme=dark` and `index.html?theme=light` — page renders in each theme; dark shows navy surfaces/light text; light matches the modernized current look. (Chrome APIs missing over http may log console errors from app.js init — styling is what's being judged.)
  - Focus mode: screenshot before/after simulated dot click if feasible; otherwise verify the chip + filter logic via the unit tests and defer interaction to the user.
- [ ] **Step 3: Final whole-branch review** (subagent, most capable model) over `git merge-base feature/globe-view-cache-surfacing HEAD`..HEAD with the spec + this plan; fix Critical/Important findings; re-verify.
- [ ] **Step 4: Push the branch** (TamirIsCool gh account, same flow as before) and hand the user the manual checklist: theme toggle + persistence + OS-follow, no-spin framing on a real search, focus/unfocus flows with many results, all previous features still working (badges, stats, collapse).
