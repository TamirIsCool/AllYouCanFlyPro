# Globe View & Cache Surfacing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After a flight search completes, show an animated 3D globe (dots for destinations, animated arcs for routes) above the results list, and surface the existing IndexedDB cache with badges, progress counters, and stats.

**Architecture:** The extension is a plain Manifest V3 Chrome extension with no build step — `index.html` loads `src/app.js` as an ES module. We vendor the `globe.gl` UMD bundle (exposes `window.Globe`) via a classic script tag, add two new pure-logic ES modules (`src/globeData.js`, `src/cacheStats.js`) unit-tested with `node --test`, and one DOM/WebGL module (`src/globeView.js`) that `app.js` calls from the search-completion path. Cache surfacing is small targeted edits inside `src/app.js`.

**Tech Stack:** Vanilla JS ES modules, globe.gl (UMD, bundles three.js), Dexie (already vendored), Tailwind (already vendored), `node --test` for unit tests.

**Spec:** `docs/superpowers/specs/2026-07-03-globe-view-and-cache-surfacing-design.md`

## Global Constraints

- Extension CSP is `script-src 'self'; object-src 'self'` — every library must be a local file; no CDN URLs at runtime.
- No changes to `manifest.json`, search logic, throttling, or the Dexie cache schema (`cache: 'key, timestamp'`).
- Licenses: only MIT/BSD/public-domain assets (globe.gl = MIT, three.js = MIT, Natural Earth GeoJSON = public domain). No GPL.
- Brand colors: navy `#20006D`, magenta `#C90076`. Globe accent colors: cyan `#22d3ee` (direct), amber `#fbbf24` (connections).
- No build step, no bundler. Plain ES modules that Chrome loads directly.
- If WebGL/globe init fails, search results must still render normally (wrap all globe calls in try/catch).
- Station codes on flight objects: always read via `flight.departureStationCode || flight.departureStation` (the API sometimes populates only one) — same convention as `createSegmentRow` at `src/app.js:3718`.
- Unit tests run with `node --test tests/` (Node 18+; repo gets `package.json` with `"type": "module"` in Task 1).
- The repo working directory is `/Users/tamirm/AllYouCanFlyPro`. Commit after every task.

## Key codebase facts (read this before any task)

- `src/app.js` is one big module-scoped IIFE-style file (~194KB). All functions referenced below live inside it.
- Search entry point: `handleSearch()` at `src/app.js:2868`. Its `finally` block (`src/app.js:3326-3339`) is where a search *always* ends — this is the globe hook point.
- Results accumulate in `globalResults` (array of "unified flight" objects). A direct flight has no `segments` property (or 1 entry); a connecting route has `segments: [flight1, flight2, ...]` (see `buildAggregatedRoute` at `src/app.js:2467`).
- Route dataset with coordinates: `window.ROUTES` (filled by `importRoutes()` at `src/app.js:133` from `src/data/routes.js`). Each entry: `{ departureStation: { id: "ABZ", name, country, longitude, latitude }, arrivalStations: [{ id, name, country, ... (no coords) }] }`. Coordinates exist **only on `departureStation` objects** — every airport appears as a departure station somewhere, so an index built from those covers all.
- Cache functions: `getCachedResults(key)` at `src/app.js:1065`, `setCachedResults(key, results)` at `src/app.js:1056`, `handleClearCache()` at `src/app.js:1031`, `cleanupCache()` at `src/app.js:1043`. Dexie db instance: `const db = new Dexie("FlightSearchCache")` at `src/app.js:73`.
- Progress UI: `updateProgress(current, total, message)` at `src/app.js:295`.
- Result card renderer: `renderRouteBlock(unifiedFlight, label, extraInfo)` at `src/app.js:3600`; its final template is at `src/app.js:3706-3712`.
- Init sequence: `initApp()` at `src/app.js:145` (`await importRoutes(); await initAirports();`).
- `index.html`: script tags at lines 8-11 (`src/app.js` is the `type="module"` one at line 11). Results column starts at line 575 (`<div class="w-full lg:w-1/2 lg:pl-5">`), `#results-container` at 576. Clear Cache button `#clear-cache-button` at lines 473-476, inside the Options panel.
- `makefile` zips the whole tree into `extension.zip`, excluding `IGNORE_FILES`.

---

### Task 1: Vendor globe.gl + world GeoJSON, add script tag, repo scaffolding

**Files:**
- Create: `package.json`
- Create: `src/libs/globe.gl.min.js` (downloaded)
- Create: `src/data/world-geo.json` (downloaded)
- Modify: `index.html:8-11` (add script tag)
- Modify: `makefile:2` (exclude dev files from the extension zip)

**Interfaces:**
- Consumes: nothing.
- Produces: `window.Globe` global (UMD) available to all extension-page scripts; `src/data/world-geo.json` as a `FeatureCollection` with a `features` array of country polygons; ESM-by-default Node resolution for `tests/*.test.js`.

- [ ] **Step 1: Create `package.json`** (makes `.js` files ESM for `node --test`; the browser ignores this file)

```json
{
  "name": "allyoucanflypro",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test tests/"
  }
}
```

- [ ] **Step 2: Download the vendored assets** (version-pinned to major 2; unpkg resolves the latest 2.x)

```bash
cd /Users/tamirm/AllYouCanFlyPro
curl -fsSL -o src/libs/globe.gl.min.js "https://unpkg.com/globe.gl@2/dist/globe.gl.min.js"
curl -fsSL -o src/data/world-geo.json "https://raw.githubusercontent.com/vasturiano/globe.gl/master/example/datasets/ne_110m_admin_0_countries.geojson"
```

- [ ] **Step 3: Verify both downloads**

```bash
head -c 200 src/libs/globe.gl.min.js
python3 -c "import json; d = json.load(open('src/data/world-geo.json')); print(d['type'], len(d['features']))"
ls -lh src/libs/globe.gl.min.js src/data/world-geo.json
```

Expected: the JS file starts with a `// globe.gl v2.x.y` banner (or minified UMD header mentioning `Globe`); the python line prints `FeatureCollection 177` (country count may vary slightly, must be > 100); file sizes roughly 1.1MB and 800KB. If the unpkg URL 404s, retry with the exact latest version printed by `npm view globe.gl version`.

- [ ] **Step 4: Add the script tag to `index.html`.** Insert one line so the UMD bundle loads before the app module. Current lines 8-11:

```html
  <script src="./assets/css/tailwind_cdn_409.js"></script>
  <script src="./assets/emojis/twemoji.min.js"></script>
  <script src="./assets/twemoji-init.js"></script>
  <script type="module" src="src/app.js"></script>
```

becomes:

```html
  <script src="./assets/css/tailwind_cdn_409.js"></script>
  <script src="./assets/emojis/twemoji.min.js"></script>
  <script src="./assets/twemoji-init.js"></script>
  <script src="./src/libs/globe.gl.min.js"></script>
  <script type="module" src="src/app.js"></script>
```

- [ ] **Step 5: Keep dev files out of the shipped extension zip.** In `makefile`, change line 2 from:

```makefile
IGNORE_FILES=.git/\* node_modules/\* Makefile makefile
```

to:

```makefile
IGNORE_FILES=.git/\* node_modules/\* Makefile makefile tests/\* docs/\* package.json package-lock.json
```

- [ ] **Step 6: Commit**

```bash
git add package.json src/libs/globe.gl.min.js src/data/world-geo.json index.html makefile
git commit -m "feat: vendor globe.gl and world GeoJSON for 3D globe view"
```

---

### Task 2: `src/globeData.js` — pure results→globe-primitives adapter (TDD)

**Files:**
- Create: `src/globeData.js`
- Test: `tests/globeData.test.js`

**Interfaces:**
- Consumes: nothing (pure module, no imports).
- Produces:
  - `buildAirportIndex(routes: Array) -> Map<string, {lat: number, lng: number, name: string}>` — `routes` is the `window.ROUTES` / `routesData` array shape.
  - `buildGlobeData(results: Array, airportIndex: Map) -> { points: Array<{code, name, lat, lng, color, flights}>, arcs: Array<{startLat, startLng, endLat, endLng, color, label}>, rings: Array<{lat, lng}> }` — `results` is the `globalResults` unified-flight array shape.
  - Constants `COLOR_ORIGIN = "#C90076"`, `COLOR_DIRECT = "#22d3ee"`, `COLOR_CONNECTION = "#fbbf24"`.

- [ ] **Step 1: Write the failing test** — create `tests/globeData.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAirportIndex,
  buildGlobeData,
  COLOR_ORIGIN,
  COLOR_DIRECT,
  COLOR_CONNECTION,
} from "../src/globeData.js";

const ROUTES_FIXTURE = [
  {
    departureStation: { id: "TLV", name: "Tel Aviv", latitude: 32.0, longitude: 34.9 },
    arrivalStations: [{ id: "VIE", name: "Vienna" }], // no coords on arrivals — real data shape
  },
  {
    departureStation: { id: "VIE", name: "Vienna", latitude: 48.1, longitude: 16.6 },
    arrivalStations: [],
  },
  {
    departureStation: { id: "BUD", name: "Budapest", latitude: 47.4, longitude: 19.3 },
    arrivalStations: [],
  },
  {
    departureStation: { id: "LTN", name: "London Luton", latitude: 51.9, longitude: -0.4 },
    arrivalStations: [],
  },
];

const index = buildAirportIndex(ROUTES_FIXTURE);

test("buildAirportIndex maps codes to coordinates from departureStation objects", () => {
  assert.equal(index.size, 4);
  assert.deepEqual(index.get("TLV"), { lat: 32.0, lng: 34.9, name: "Tel Aviv" });
  assert.deepEqual(index.get("LTN"), { lat: 51.9, lng: -0.4, name: "London Luton" });
});

test("buildAirportIndex skips stations without numeric coordinates", () => {
  const idx = buildAirportIndex([
    { departureStation: { id: "XXX", name: "No Coords" }, arrivalStations: [] },
  ]);
  assert.equal(idx.size, 0);
});

test("direct flight produces one cyan arc, cyan destination point, origin ring + magenta origin point", () => {
  const results = [{ departureStation: "TLV", arrivalStation: "VIE" }];
  const { points, arcs, rings } = buildGlobeData(results, index);

  assert.equal(arcs.length, 1);
  assert.equal(arcs[0].color, COLOR_DIRECT);
  assert.equal(arcs[0].startLat, 32.0);
  assert.equal(arcs[0].endLng, 16.6);

  assert.equal(rings.length, 1);
  assert.deepEqual(rings[0], { lat: 32.0, lng: 34.9 });

  const origin = points.find(p => p.code === "TLV");
  const dest = points.find(p => p.code === "VIE");
  assert.equal(origin.color, COLOR_ORIGIN);
  assert.equal(dest.color, COLOR_DIRECT);
});

test("connecting flight produces two amber arcs, amber stopover point, cyan final destination", () => {
  const results = [{
    segments: [
      { departureStation: "TLV", arrivalStation: "BUD" },
      { departureStation: "BUD", arrivalStation: "LTN" },
    ],
  }];
  const { points, arcs } = buildGlobeData(results, index);

  assert.equal(arcs.length, 2);
  assert.ok(arcs.every(a => a.color === COLOR_CONNECTION));
  assert.equal(points.find(p => p.code === "BUD").color, COLOR_CONNECTION);
  assert.equal(points.find(p => p.code === "LTN").color, COLOR_DIRECT);
});

test("airports missing from the index are skipped silently", () => {
  const results = [{ departureStation: "TLV", arrivalStation: "ZZZ" }];
  const { points, arcs } = buildGlobeData(results, index);
  assert.equal(arcs.length, 0);
  assert.equal(points.find(p => p.code === "ZZZ"), undefined);
});

test("duplicate routes dedupe into one arc and increment the destination flight count", () => {
  const results = [
    { departureStation: "TLV", arrivalStation: "VIE" },
    { departureStation: "TLV", arrivalStation: "VIE" },
  ];
  const { points, arcs } = buildGlobeData(results, index);
  assert.equal(arcs.length, 1);
  assert.equal(points.find(p => p.code === "VIE").flights, 2);
});

test("an airport that is both a stopover and a direct destination ends up cyan", () => {
  const results = [
    {
      segments: [
        { departureStation: "TLV", arrivalStation: "BUD" },
        { departureStation: "BUD", arrivalStation: "LTN" },
      ],
    },
    { departureStation: "TLV", arrivalStation: "BUD" },
  ];
  const { points } = buildGlobeData(results, index);
  assert.equal(points.find(p => p.code === "BUD").color, COLOR_DIRECT);
});

test("departureStationCode is preferred over departureStation when both exist", () => {
  const results = [{
    departureStation: "Tel Aviv displayed name",
    departureStationCode: "TLV",
    arrivalStation: "Vienna displayed name",
    arrivalStationCode: "VIE",
  }];
  const { arcs } = buildGlobeData(results, index);
  assert.equal(arcs.length, 1);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` (cannot find `../src/globeData.js`).

- [ ] **Step 3: Write the implementation** — create `src/globeData.js`:

```js
// Pure data-mapping helpers for the 3D globe view.
// No DOM or WebGL dependencies, so it is unit-testable with `node --test`.

export const COLOR_ORIGIN = "#C90076";     // brand magenta — origin dot + pulsing rings
export const COLOR_DIRECT = "#22d3ee";     // cyan — direct arcs and destination dots
export const COLOR_CONNECTION = "#fbbf24"; // amber — connecting arcs and stopover dots

// Build a Map of IATA code -> {lat, lng, name} from the routes dataset
// (same array shape as window.ROUTES / routesData). Coordinates only exist on
// departureStation objects in the real data, but every airport appears as a
// departure station somewhere; arrival stations are scanned too in case the
// dataset ever grows coordinates there.
export function buildAirportIndex(routes) {
  const index = new Map();
  const add = (station) => {
    if (
      station &&
      typeof station === "object" &&
      station.id &&
      typeof station.latitude === "number" &&
      typeof station.longitude === "number" &&
      !index.has(station.id)
    ) {
      index.set(station.id, {
        lat: station.latitude,
        lng: station.longitude,
        name: station.name || station.id,
      });
    }
  };
  for (const route of routes || []) {
    add(route.departureStation);
    for (const arrival of route.arrivalStations || []) add(arrival);
  }
  return index;
}

const depCode = (flight) => flight.departureStationCode || flight.departureStation;
const arrCode = (flight) => flight.arrivalStationCode || flight.arrivalStation;

// Convert unified search results (globalResults shape) into globe primitives.
// Airports missing from the index are skipped silently.
export function buildGlobeData(results, airportIndex) {
  const points = new Map();
  const arcs = new Map();
  const rings = new Map();
  const coord = (code) => airportIndex.get(code) || null;

  const addPoint = (code, color) => {
    const c = coord(code);
    if (!c) return;
    const existing = points.get(code);
    if (existing) {
      existing.flights += 1;
      // Origin magenta wins over everything; direct cyan wins over stopover amber.
      if (color === COLOR_ORIGIN) existing.color = COLOR_ORIGIN;
      else if (existing.color === COLOR_CONNECTION && color === COLOR_DIRECT) existing.color = COLOR_DIRECT;
      return;
    }
    points.set(code, { code, name: c.name, lat: c.lat, lng: c.lng, color, flights: 1 });
  };

  const addArc = (fromCode, toCode, color, label) => {
    const a = coord(fromCode);
    const b = coord(toCode);
    if (!a || !b) return;
    const key = `${fromCode}|${toCode}|${color}`;
    if (arcs.has(key)) return;
    arcs.set(key, {
      startLat: a.lat,
      startLng: a.lng,
      endLat: b.lat,
      endLng: b.lng,
      color,
      label,
    });
  };

  const addRing = (code) => {
    const c = coord(code);
    if (!c || rings.has(code)) return;
    rings.set(code, { lat: c.lat, lng: c.lng });
  };

  for (const result of results || []) {
    const segments =
      result.segments && result.segments.length ? result.segments : [result];
    const originCode = depCode(segments[0]);
    const destCode = arrCode(segments[segments.length - 1]);

    addRing(originCode);
    addPoint(originCode, COLOR_ORIGIN);

    if (segments.length === 1) {
      addArc(originCode, destCode, COLOR_DIRECT, `${originCode} → ${destCode} · direct`);
      addPoint(destCode, COLOR_DIRECT);
    } else {
      const vias = segments.slice(0, -1).map(arrCode).join(", ");
      for (const seg of segments) {
        addArc(depCode(seg), arrCode(seg), COLOR_CONNECTION, `${originCode} → ${destCode} · via ${vias}`);
      }
      for (const seg of segments.slice(0, -1)) addPoint(arrCode(seg), COLOR_CONNECTION);
      addPoint(destCode, COLOR_DIRECT);
    }
  }

  return {
    points: [...points.values()],
    arcs: [...arcs.values()],
    rings: [...rings.values()],
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/`
Expected: all tests PASS (8 pass, 0 fail).

- [ ] **Step 5: Commit**

```bash
git add src/globeData.js tests/globeData.test.js
git commit -m "feat: add pure globe data adapter with unit tests"
```

---

### Task 3: `src/cacheStats.js` — pure cache-summary helpers (TDD)

**Files:**
- Create: `src/cacheStats.js`
- Test: `tests/cacheStats.test.js`

**Interfaces:**
- Consumes: nothing (pure module).
- Produces:
  - `formatCacheAge(msAgo: number) -> string` — "just now" | "N min ago" | "Xh Ym ago".
  - `summarizeCache(entries: Array<{key, results, timestamp}>) -> {count: number, approxBytes: number, oldestTimestamp: number|null}` — `entries` is the raw Dexie `db.cache.toArray()` shape.

- [ ] **Step 1: Write the failing test** — create `tests/cacheStats.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCacheAge, summarizeCache } from "../src/cacheStats.js";

test("formatCacheAge: under a minute is 'just now'", () => {
  assert.equal(formatCacheAge(0), "just now");
  assert.equal(formatCacheAge(59_000), "just now");
});

test("formatCacheAge: minutes", () => {
  assert.equal(formatCacheAge(5 * 60_000), "5 min ago");
  assert.equal(formatCacheAge(59 * 60_000), "59 min ago");
});

test("formatCacheAge: hours and minutes", () => {
  assert.equal(formatCacheAge(65 * 60_000), "1h 5m ago");
  assert.equal(formatCacheAge(3 * 60 * 60_000), "3h 0m ago");
});

test("formatCacheAge: negative or invalid input clamps to 'just now'", () => {
  assert.equal(formatCacheAge(-5000), "just now");
  assert.equal(formatCacheAge(NaN), "just now");
});

test("summarizeCache: empty input", () => {
  assert.deepEqual(summarizeCache([]), { count: 0, approxBytes: 0, oldestTimestamp: null });
  assert.deepEqual(summarizeCache(null), { count: 0, approxBytes: 0, oldestTimestamp: null });
});

test("summarizeCache: counts entries, sums bytes, finds oldest timestamp", () => {
  const entries = [
    { key: "TLV-VIE-2026-07-10", results: [{ flightCode: "W6 1234" }], timestamp: 2000 },
    { key: "TLV-BUD-2026-07-10", results: [], timestamp: 1000 },
  ];
  const s = summarizeCache(entries);
  assert.equal(s.count, 2);
  assert.equal(s.oldestTimestamp, 1000);
  assert.ok(s.approxBytes > 50);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --test tests/`
Expected: `tests/cacheStats.test.js` FAILS with `ERR_MODULE_NOT_FOUND`; the Task 2 globeData tests still pass.

- [ ] **Step 3: Write the implementation** — create `src/cacheStats.js`:

```js
// Pure helpers for displaying cache freshness and stats.
// No DOM or Dexie dependencies, so it is unit-testable with `node --test`.

export function formatCacheAge(msAgo) {
  if (!Number.isFinite(msAgo) || msAgo < 0) msAgo = 0;
  const minutes = Math.floor(msAgo / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m ago`;
}

// entries: raw rows from db.cache.toArray() — [{key, results, timestamp}, ...]
export function summarizeCache(entries) {
  const list = Array.isArray(entries) ? entries : [];
  let approxBytes = 0;
  let oldestTimestamp = null;
  for (const entry of list) {
    try {
      approxBytes += JSON.stringify(entry).length;
    } catch {
      // non-serializable entry — ignore its size
    }
    if (
      typeof entry.timestamp === "number" &&
      (oldestTimestamp === null || entry.timestamp < oldestTimestamp)
    ) {
      oldestTimestamp = entry.timestamp;
    }
  }
  return { count: list.length, approxBytes, oldestTimestamp };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/`
Expected: all tests PASS across both test files.

- [ ] **Step 5: Commit**

```bash
git add src/cacheStats.js tests/cacheStats.test.js
git commit -m "feat: add cache stats helpers with unit tests"
```

---

### Task 4: Globe panel UI + `src/globeView.js` + browser harness

**Files:**
- Modify: `index.html` (panel markup after line 575; styles in `<head>`)
- Create: `src/globeView.js`
- Create: `tests/globe-harness.html` (manual visual-verification page)

**Interfaces:**
- Consumes: `window.Globe` (Task 1), `buildAirportIndex` / `buildGlobeData` / `COLOR_ORIGIN` from `src/globeData.js` (Task 2), `src/data/world-geo.json` (Task 1), DOM ids `#globe-panel`, `#globe-body`, `#globe-container`, `#globe-toggle`.
- Produces (used by Task 5):
  - `renderGlobeResults(results: Array, routes: Array) -> Promise<void>` — unhides the panel, lazily initializes WebGL, renders dots/arcs/rings, aims camera at the origin. `results` = `globalResults` shape; `routes` = `window.ROUTES` shape.
  - `initGlobeToggle() -> void` — binds the collapse button and applies the persisted collapsed state (localStorage key `aycfGlobeCollapsed`).
  - `destroyGlobe() -> void` — tears down WebGL context, observers, and DOM children.

- [ ] **Step 1: Add styles to `index.html` `<head>`.** Insert this `<style>` block immediately after the `<script type="module" src="src/app.js"></script>` line (inside `<head>`):

```html
  <style>
    /* Globe panel: deep-space background with a CSS starfield */
    .globe-bg {
      background:
        radial-gradient(1px 1px at 20% 30%, rgba(255,255,255,.7) 50%, transparent 51%),
        radial-gradient(1px 1px at 70% 15%, rgba(255,255,255,.5) 50%, transparent 51%),
        radial-gradient(1.5px 1.5px at 85% 60%, rgba(255,255,255,.6) 50%, transparent 51%),
        radial-gradient(1px 1px at 40% 80%, rgba(255,255,255,.4) 50%, transparent 51%),
        radial-gradient(1px 1px at 10% 65%, rgba(255,255,255,.5) 50%, transparent 51%),
        radial-gradient(1.5px 1.5px at 55% 45%, rgba(255,255,255,.45) 50%, transparent 51%),
        radial-gradient(1px 1px at 92% 25%, rgba(255,255,255,.55) 50%, transparent 51%),
        radial-gradient(ellipse at center, #0a1738 0%, #040d21 70%);
    }
    @keyframes globe-panel-in {
      from { opacity: 0; transform: translateY(12px) scale(.98); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .globe-panel-enter { animation: globe-panel-in .6s ease-out; }
  </style>
```

- [ ] **Step 2: Add the panel markup to `index.html`.** Directly after line 575 (`<div class="w-full lg:w-1/2 lg:pl-5">`) and **before** `<div id="results-container" ...>`, insert:

```html
          <div id="globe-panel" class="hidden relative rounded-lg shadow-md mb-4 overflow-hidden globe-bg">
            <div class="flex justify-between items-center px-3 py-2">
              <p class="text-sm font-semibold text-white tracking-wide mb-0">🌍 Route Globe</p>
              <button id="globe-toggle"
                      class="text-xs font-semibold text-white/80 hover:text-white px-2 py-1 rounded cursor-pointer">
                Hide ▴
              </button>
            </div>
            <div id="globe-body">
              <div id="globe-container" class="w-full" style="height: 420px;"></div>
            </div>
          </div>
```

- [ ] **Step 3: Create `src/globeView.js`**:

```js
// 3D globe rendering for search results.
// Uses the vendored globe.gl UMD bundle (window.Globe) and the pure data
// adapter in globeData.js. app.js only calls the three exported functions.
import { buildAirportIndex, buildGlobeData } from "./globeData.js";

const COLLAPSE_KEY = "aycfGlobeCollapsed";

let globe = null;
let container = null;
let airportIndex = null;
let pendingResults = null; // results waiting for the user to expand a collapsed panel
let worldFeatures = null;
let resizeObserver = null;

const panelEl = () => document.getElementById("globe-panel");
const bodyEl = () => document.getElementById("globe-body");
const toggleEl = () => document.getElementById("globe-toggle");
const containerEl = () => document.getElementById("globe-container");

const isCollapsed = () => localStorage.getItem(COLLAPSE_KEY) === "1";

async function loadWorldFeatures() {
  if (worldFeatures) return worldFeatures;
  // Resolve relative to this module so it works from both the extension page
  // and the tests/globe-harness.html dev page.
  const response = await fetch(new URL("./data/world-geo.json", import.meta.url));
  const geo = await response.json();
  worldFeatures = geo.features;
  return worldFeatures;
}

function sizeToContainer() {
  if (!globe || !container) return;
  const w = container.clientWidth;
  const h = container.clientHeight;
  if (w > 0 && h > 0) {
    globe.width(w);
    globe.height(h);
  }
}

export async function initGlobe(target) {
  if (globe || !window.Globe || !window.WebGLRenderingContext) return;
  container = target || containerEl();
  if (!container) return;
  const features = await loadWorldFeatures();

  globe = window.Globe()(container)
    .backgroundColor("rgba(0,0,0,0)")
    .showAtmosphere(true)
    .atmosphereColor("#3a7bd5")
    .atmosphereAltitude(0.22)
    .hexPolygonsData(features)
    .hexPolygonResolution(3)
    .hexPolygonMargin(0.7)
    .hexPolygonColor(() => "rgba(255,255,255,0.25)")
    .pointAltitude(0.015)
    .pointRadius(0.35)
    .pointColor((d) => d.color)
    .pointLabel(
      (d) =>
        `<div style="text-align:center;font-family:sans-serif;">
           <b>${d.name}</b> (${d.code})<br/>
           ${d.flights} route${d.flights === 1 ? "" : "s"} found
         </div>`
    )
    .arcColor((d) => [d.color, d.color])
    .arcStroke(0.45)
    .arcDashLength(0.45)
    .arcDashGap(0.6)
    .arcDashAnimateTime(1600)
    .arcAltitudeAutoScale(0.4)
    .arcLabel((d) => `<div style="font-family:sans-serif;">${d.label}</div>`)
    .ringColor(() => (t) => `rgba(201, 0, 118, ${1 - t})`)
    .ringMaxRadius(4)
    .ringPropagationSpeed(2)
    .ringRepeatPeriod(900);

  // Render country hexes as dots when the vendored version supports it.
  if (typeof globe.hexPolygonUseDots === "function") globe.hexPolygonUseDots(true);

  globe.globeMaterial().color.set("#0b1a3a");
  const controls = globe.controls();
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.45;

  sizeToContainer();
  resizeObserver = new ResizeObserver(sizeToContainer);
  resizeObserver.observe(container);
}

async function renderData(results) {
  await initGlobe(containerEl());
  if (!globe) return;
  const { points, arcs, rings } = buildGlobeData(results, airportIndex);
  globe.pointsData(points).arcsData(arcs).ringsData(rings);
  sizeToContainer();
  if (rings.length > 0) {
    globe.pointOfView({ lat: rings[0].lat, lng: rings[0].lng, altitude: 1.9 }, 1200);
  }
}

export async function renderGlobeResults(results, routes) {
  const panel = panelEl();
  if (!panel || !window.Globe || !window.WebGLRenderingContext) return;
  if (!airportIndex && routes) airportIndex = buildAirportIndex(routes);
  if (!airportIndex) return;

  panel.classList.remove("hidden");
  panel.classList.remove("globe-panel-enter");
  // Force a reflow so the entrance animation replays on every new search.
  void panel.offsetWidth;
  panel.classList.add("globe-panel-enter");

  if (isCollapsed()) {
    pendingResults = results;
    applyCollapsedState();
    return;
  }
  await renderData(results);
}

function applyCollapsedState() {
  const body = bodyEl();
  const btn = toggleEl();
  if (!body || !btn) return;
  const collapsed = isCollapsed();
  body.style.display = collapsed ? "none" : "block";
  btn.textContent = collapsed ? "Show ▾" : "Hide ▴";
  if (!collapsed) sizeToContainer();
}

export function initGlobeToggle() {
  const btn = toggleEl();
  if (!btn) return;
  btn.addEventListener("click", async () => {
    localStorage.setItem(COLLAPSE_KEY, isCollapsed() ? "0" : "1");
    applyCollapsedState();
    if (!isCollapsed() && pendingResults) {
      const results = pendingResults;
      pendingResults = null;
      await renderData(results);
    }
  });
  applyCollapsedState();
}

export function destroyGlobe() {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (globe) {
    if (typeof globe._destructor === "function") globe._destructor();
    globe = null;
  }
  const c = containerEl();
  if (c) c.innerHTML = "";
  container = null;
  pendingResults = null;
}
```

- [ ] **Step 4: Create the visual harness** — `tests/globe-harness.html`. This page exercises the globe with fake results and the real route dataset, without needing a Wizz login or loading the extension:

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Globe view harness</title>
  <style>
    body { margin: 0; font-family: sans-serif; background: #e5e7eb; }
    .hidden { display: none; }
    #globe-panel { max-width: 760px; margin: 24px auto; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,.35); }
    #globe-panel header { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; }
    #globe-panel header p { color: #fff; font-size: 14px; font-weight: 600; margin: 0; }
    #globe-toggle { background: none; border: none; color: rgba(255,255,255,.8); font-size: 12px; font-weight: 600; cursor: pointer; }
    #globe-toggle:hover { color: #fff; }
    .globe-bg {
      background:
        radial-gradient(1px 1px at 20% 30%, rgba(255,255,255,.7) 50%, transparent 51%),
        radial-gradient(1px 1px at 70% 15%, rgba(255,255,255,.5) 50%, transparent 51%),
        radial-gradient(1.5px 1.5px at 85% 60%, rgba(255,255,255,.6) 50%, transparent 51%),
        radial-gradient(1px 1px at 40% 80%, rgba(255,255,255,.4) 50%, transparent 51%),
        radial-gradient(1px 1px at 10% 65%, rgba(255,255,255,.5) 50%, transparent 51%),
        radial-gradient(1.5px 1.5px at 55% 45%, rgba(255,255,255,.45) 50%, transparent 51%),
        radial-gradient(1px 1px at 92% 25%, rgba(255,255,255,.55) 50%, transparent 51%),
        radial-gradient(ellipse at center, #0a1738 0%, #040d21 70%);
    }
    @keyframes globe-panel-in {
      from { opacity: 0; transform: translateY(12px) scale(.98); }
      to   { opacity: 1; transform: translateY(0) scale(1); }
    }
    .globe-panel-enter { animation: globe-panel-in .6s ease-out; }
  </style>
  <script src="../src/libs/globe.gl.min.js"></script>
</head>
<body>
  <div id="globe-panel" class="hidden globe-bg">
    <header>
      <p>🌍 Route Globe</p>
      <button id="globe-toggle">Hide ▴</button>
    </header>
    <div id="globe-body">
      <div id="globe-container" style="height: 420px;"></div>
    </div>
  </div>

  <script type="module">
    import { renderGlobeResults, initGlobeToggle } from "../src/globeView.js";
    import { routesData } from "../src/data/routes.js";

    // Fake unified results: two direct flights + one 1-stop connection.
    // Codes must exist in routesData; adjust here if the dataset drops one.
    const fakeResults = [
      { departureStation: "TLV", arrivalStation: "VIE" },
      { departureStation: "TLV", arrivalStation: "FCO" },
      {
        segments: [
          { departureStation: "TLV", arrivalStation: "BUD" },
          { departureStation: "BUD", arrivalStation: "LTN" },
        ],
      },
    ];

    initGlobeToggle();
    renderGlobeResults(fakeResults, routesData);
  </script>
</body>
</html>
```

- [ ] **Step 5: Verify visually.** Serve the repo root and open the harness:

```bash
cd /Users/tamirm/AllYouCanFlyPro && python3 -m http.server 8080
```

Open `http://localhost:8080/tests/globe-harness.html` in Chrome and confirm every item:
- Panel fades/slides in; dark navy panel with visible starfield.
- Dotted-continent globe, slowly auto-rotating, blue atmosphere glow.
- Camera settles near Tel Aviv; magenta pulsing rings at TLV.
- Two cyan animated dashed arcs (TLV→VIE, TLV→FCO) with cyan dots at VIE/FCO.
- Two amber arcs TLV→BUD→LTN, amber dot at BUD, cyan dot at LTN.
- Hovering a dot shows "name (CODE), N route(s) found"; hovering an arc shows the route label.
- Drag rotates; scroll zooms.
- "Hide ▴" collapses the body; reload → still collapsed; "Show ▾" re-expands and the globe renders (pending-results path).
- Console shows no errors.

If any item fails, fix `src/globeView.js` / markup and re-check before proceeding. Stop the http server when done.

- [ ] **Step 6: Commit**

```bash
git add index.html src/globeView.js tests/globe-harness.html
git commit -m "feat: add 3D route globe panel with globe.gl and visual harness"
```

---

### Task 5: Wire the globe into the search flow in `app.js`

**Files:**
- Modify: `src/app.js:2` (imports), `src/app.js:145-148` (`initApp`), `src/app.js:3326-3339` (`handleSearch` finally block)

**Interfaces:**
- Consumes: `renderGlobeResults(results, routes)`, `initGlobeToggle()` from `src/globeView.js` (Task 4); `globalResults` and `window.ROUTES` (existing app state).
- Produces: nothing new — this is integration glue.

- [ ] **Step 1: Add the import.** After line 2 (`import Dexie from '../src/libs/dexie.mjs';`), add:

```js
import { renderGlobeResults, initGlobeToggle } from './globeView.js';
```

- [ ] **Step 2: Bind the collapse toggle at startup.** In `initApp()` (line 145), add one line:

```js
  async function initApp() {
    await importRoutes();    // Wait for routes data to be imported and stored in IndexedDB (fills window.ROUTES)
    await initAirports();    // Then load airports and initialize autocomplete (which uses window.ROUTES)
    initGlobeToggle();
  }
```

- [ ] **Step 3: Render the globe when a search finishes.** In the `finally` block of `handleSearch()` (line 3326), after `updateCSVButtonVisibility();` and before `debugLogger("Search process finished.");`, add:

```js
      if (globalResults.length > 0) {
        renderGlobeResults(globalResults, window.ROUTES || []).catch(e =>
          debugLogger("Globe render failed:", e)
        );
      }
```

(The `.catch` plus the internal guards in `globeView.js` satisfy the spec's error-handling rule: a globe failure must never break the results list.)

- [ ] **Step 4: Static sanity check** (no bundler, so a syntax error would break the whole extension page):

```bash
node --check src/app.js && node --check src/globeView.js
```

Expected: no output (both parse cleanly). Note: `node --check` validates syntax only; imports aren't resolved.

- [ ] **Step 5: Verify in the extension.** Load the unpacked extension: Chrome → `chrome://extensions` → Developer mode → Load unpacked → select `/Users/tamirm/AllYouCanFlyPro`. Click the extension icon (requires a Wizz Air multipass login for a real search). Run a small direct search (e.g., a single origin, "Non-Stop only", nearest date with flights). Confirm:
- Globe panel animates in above the results when the search completes, dots/arcs match the found routes.
- Collapse → run another search → panel header appears but stays collapsed; expand shows the new results on the globe.
- With DevTools console open: no errors from `globeView.js`.

If no Wizz login is available in this session, run the Task 4 harness again as a proxy and defer full in-extension verification to Task 8.

- [ ] **Step 6: Commit**

```bash
git add src/app.js
git commit -m "feat: render route globe when search completes"
```

---

### Task 6: Cache badges on result cards + cache counters in the progress bar

**Files:**
- Modify: `src/app.js` — imports (line 2 area), `getCachedResults` (line 1065), `setCachedResults` (line 1056), `unifyRawFlight` return object (line ~945-995), counters near `let searchActive = false;` (line 2867), reset in `handleSearch` (line 2892), `updateProgress` (line 295), `renderRouteBlock` (lines 3600-3712)

**Interfaces:**
- Consumes: `formatCacheAge` from `src/cacheStats.js` (Task 3).
- Produces: flight objects gain optional `fromCache: boolean` and `cachedAt: number|null` fields (used by `renderRouteBlock` here and preserved through `unifyRawFlight`); module-level counters `cacheHitsThisSearch` / `liveFetchesThisSearch` (read by `updateProgress` in this task; names must match exactly across the edits within this task).

- [ ] **Step 1: Add the import.** Next to the Task 5 import at the top of `src/app.js`, add:

```js
import { formatCacheAge, summarizeCache } from './cacheStats.js';
```

(`summarizeCache` is used in Task 7; importing both now avoids touching the line twice.)

- [ ] **Step 2: Declare and reset the counters.** Immediately before `let searchActive = false;` (line 2867), add:

```js
  let cacheHitsThisSearch = 0;
  let liveFetchesThisSearch = 0;
```

In `handleSearch()`, right after `globalResults = [];` and `globalDefaultResults = [];` (lines 2892-2893), add:

```js
    cacheHitsThisSearch = 0;
    liveFetchesThisSearch = 0;
```

- [ ] **Step 3: Tag cache hits.** Replace `getCachedResults` (line 1065) — current code:

```js
  async function getCachedResults(key) {
    try {
      const entry = await db.cache.get(key);
      if (entry && Array.isArray(entry.results) && Date.now() - entry.timestamp < CACHE_LIFETIME) {
        return entry.results;
      }
    } catch (e) {
      console.error("Error retrieving cached results from IndexedDB:", e);
    }
    return null;
  }
```

(If the body differs slightly, keep its structure and apply the same two changes.) New code:

```js
  async function getCachedResults(key) {
    try {
      const entry = await db.cache.get(key);
      if (entry && Array.isArray(entry.results) && Date.now() - entry.timestamp < CACHE_LIFETIME) {
        cacheHitsThisSearch++;
        return entry.results.map(f => ({ ...f, fromCache: true, cachedAt: entry.timestamp }));
      }
    } catch (e) {
      console.error("Error retrieving cached results from IndexedDB:", e);
    }
    return null;
  }
```

- [ ] **Step 4: Count live fetches.** In `setCachedResults` (line 1056), add one line at the top of the function body:

```js
  async function setCachedResults(key, results) {
    liveFetchesThisSearch++;
    const cacheData = { key, results, timestamp: Date.now() };
    ...
```

(`setCachedResults` is only ever called right after a successful live fetch — see call sites at lines 1748, 1862, 2428, 2850 — so it is an accurate live-fetch counter.)

- [ ] **Step 5: Preserve the flags through `unifyRawFlight`.** `unifyRawFlight` (line 908) returns a new object with an explicit field list, which would drop the flags when cached flights are re-unified (line 1741). Inside its returned object literal, add two fields (anywhere in the list, e.g., after `isFree: rawFlight.isFree,`):

```js
      fromCache: rawFlight.fromCache === true,
      cachedAt: rawFlight.cachedAt || null,
```

- [ ] **Step 6: Show counters in the progress bar.** Replace `updateProgress` (line 295) with:

```js
  function updateProgress(current, total, message) {
    resultsContainer.classList.remove("hidden");
      progressContainer.style.display = "block";
      const cacheNote = (cacheHitsThisSearch + liveFetchesThisSearch) > 0
        ? ` · ⚡ ${cacheHitsThisSearch} from cache, ${liveFetchesThisSearch} fetched`
        : "";
      progressText.textContent = `${message} (${current} of ${total})${cacheNote}`;
      const percentage = total > 0 ? (current / total) * 100 : 0;
      progressBar.style.width = percentage + "%";
  }
```

- [ ] **Step 7: Add the badge to result cards.** In `renderRouteBlock` (line 3600), after the `const isDirectFlight = ...` line (3603), add:

```js
    const cacheSegs = unifiedFlight.segments && unifiedFlight.segments.length
      ? unifiedFlight.segments
      : [unifiedFlight];
    const allFromCache = cacheSegs.every(s => s.fromCache);
    const cacheBadgeHtml = allFromCache
      ? `<div class="inline-block text-[10px] font-semibold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full mb-1">⚡ from cache · ${formatCacheAge(Date.now() - Math.min(...cacheSegs.map(s => s.cachedAt || Date.now())))}</div>`
      : "";
```

Then include it in the returned template (line 3706-3712) — change:

```js
    return `
      <div class="${containerClasses}">
        ${labelExtraHtml}
        ${header}
        ${bodyHtml}
      </div>
    `;
```

to:

```js
    return `
      <div class="${containerClasses}">
        ${cacheBadgeHtml}
        ${labelExtraHtml}
        ${header}
        ${bodyHtml}
      </div>
    `;
```

- [ ] **Step 8: Static sanity check + unit tests**

```bash
node --check src/app.js && node --test tests/
```

Expected: `app.js` parses; all unit tests still pass.

- [ ] **Step 9: Verify in the extension** (requires Wizz login; otherwise defer to Task 8): run the same search twice within the cache lifetime. First run: progress shows `⚡ 0 from cache, N fetched` and result cards have no badge. Second run: progress shows cache hits, completes much faster, and every result card shows `⚡ from cache · X min ago`.

- [ ] **Step 10: Commit**

```bash
git add src/app.js
git commit -m "feat: surface cache hits with result badges and progress counters"
```

---

### Task 7: Cache stats next to the Clear Cache button

**Files:**
- Modify: `index.html:472-477` (stats element), `src/app.js` (new `updateCacheStats()` near `handleClearCache` at line 1031, plus three call sites)

**Interfaces:**
- Consumes: `summarizeCache` / `formatCacheAge` (imported in Task 6), Dexie `db` (line 73), DOM id `#cache-stats`.
- Produces: `updateCacheStats() -> Promise<void>` (internal to app.js).

- [ ] **Step 1: Add the stats element.** In `index.html`, the current Clear Cache block (lines 472-477):

```html
                    <!-- Clear Cache -->
                    <button id="clear-cache-button"
                            class="w-full relative flex-shrink py-1.5 min-w-0 basis-20 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 focus:ring-[#C90076] cursor-pointer">
                      CLEAR CACHE
                    </button>
                  </div>
```

becomes:

```html
                    <!-- Clear Cache -->
                    <button id="clear-cache-button"
                            class="w-full relative flex-shrink py-1.5 min-w-0 basis-20 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 focus:ring-[#C90076] cursor-pointer">
                      CLEAR CACHE
                    </button>
                    <div id="cache-stats" class="basis-full w-full text-[11px] text-gray-500 mt-1 text-center"></div>
                  </div>
```

(If the flex row squeezes the stats onto one line awkwardly, move the div to just after that row's closing `</div>` instead — visual judgment call at implementation time.)

- [ ] **Step 2: Add `updateCacheStats()`.** In `src/app.js`, directly above `handleClearCache` (line 1031), add:

```js
  async function updateCacheStats() {
    const el = document.getElementById("cache-stats");
    if (!el) return;
    try {
      const entries = await db.cache.toArray();
      const stats = summarizeCache(entries);
      el.textContent = stats.count === 0
        ? "Cache is empty"
        : `⚡ ${stats.count} cached route-days · ~${Math.round(stats.approxBytes / 1024)} KB · oldest ${formatCacheAge(Date.now() - stats.oldestTimestamp)}`;
    } catch (e) {
      el.textContent = "";
    }
  }
```

- [ ] **Step 3: Call it from three places.**
  1. End of `handleClearCache()` (line 1031-1041): after `showNotification("✅ Cache successfully cleared!");` add `updateCacheStats();`
  2. End of `initApp()` (line 145): after the `initGlobeToggle();` line added in Task 5, add `updateCacheStats();`
  3. `handleSearch()` `finally` block: after the globe-render `if` added in Task 5, add `updateCacheStats();`

- [ ] **Step 4: Static sanity check**

```bash
node --check src/app.js
```

Expected: parses cleanly.

- [ ] **Step 5: Verify in the extension** (or defer to Task 8): open Options — stats line shows "Cache is empty" (fresh profile) or real numbers; run a search → numbers grow; click CLEAR CACHE → "Cache is empty".

- [ ] **Step 6: Commit**

```bash
git add index.html src/app.js
git commit -m "feat: show cache stats next to the Clear Cache button"
```

---

### Task 8: End-to-end verification (user-assisted) + wrap-up

**Files:** none (verification only; fixes go where the bug is).

**Interfaces:**
- Consumes: everything above.
- Produces: a verified feature branch state ready for the finishing-a-development-branch skill.

- [ ] **Step 1: Run the full automated suite one last time**

```bash
node --test tests/ && node --check src/app.js && node --check src/globeView.js && node --check src/globeData.js && node --check src/cacheStats.js
```

Expected: all pass.

- [ ] **Step 2: Manual spec checklist in the real extension** (needs the user's Wizz AYCF login — ask the user to drive or observe):
  1. Direct-only search → globe dots + single cyan arcs match the result list.
  2. 1-stop search → chained amber arcs through the correct stopover airport.
  3. Multi-destination ("ANY") search → many dots, rotation and interaction stay smooth.
  4. Repeat a search within the cache TTL → "⚡ from cache" badges on cards, progress shows cache hits, globe renders identically.
  5. CLEAR CACHE → badges gone on the next search; stats line resets.
  6. Collapse globe, reload the extension tab, search again → panel stays collapsed; expanding shows the fresh results.
  7. No console errors on the extension page throughout.

- [ ] **Step 3: Fix anything that fails** (use superpowers:systematic-debugging for non-trivial failures), re-run the relevant checks, and commit fixes individually.

- [ ] **Step 4: Hand off** — invoke superpowers:finishing-a-development-branch to decide merge/PR/cleanup with the user.
