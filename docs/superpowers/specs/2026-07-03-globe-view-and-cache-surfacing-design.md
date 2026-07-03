# Globe View & Cache Surfacing — Design

**Date:** 2026-07-03
**Repo:** AllYouCanFlyPro (Chrome extension, Manifest V3)
**Status:** Approved by user

## Goal

After a flight search completes, show an animated 3D globe with glowing dots for
every reachable destination and animated arcs for each found route (direct and
connecting). Additionally, surface the existing IndexedDB cache to the user with
badges and stats — no cache rebuild.

## Context

- The extension UI is `index.html` + `src/app.js` (~194KB), opened as a full
  browser tab. Styled with a bundled Tailwind build.
- Search results are already cached in IndexedDB via Dexie
  (`FlightSearchCache` DB, `cache` table keyed by `origin-destination-date`,
  TTL default 4h via `CACHE_LIFETIME`, cleanup in `cleanupCache()`).
- Route data (`src/data/routes.js`, loaded into `window.ROUTES`) already
  includes `latitude`/`longitude` for every station — no new coordinate
  dataset is needed.
- Extension CSP is `script-src 'self'` — all libraries must be bundled locally
  (as Dexie already is). No CDN loading.

## Decisions

1. **Globe library: `globe.gl`** (MIT, bundles three.js, ~1.1MB). Purpose-built
   for dots + animated arcs on a WebGL globe. Rejected alternatives:
   raw three.js + custom code (same result, more code to maintain),
   canvas fake-3D (user wants true 3D).
2. **Landmass style: hex-dotted polygons** from a bundled `world-110m`-class
   GeoJSON instead of an earth photo texture — modern dotted-globe look,
   no large texture assets.
3. **Placement: companion panel above the results list** (user chose this over
   a separate tab or a full redesign). Results list is unchanged.
4. **Cache: keep the existing system**, expose it better (user confirmed the
   existing Dexie cache is sufficient).

## Feature 1: Globe view

### Behavior
- Panel appears above the results list when a search completes, with a smooth
  entrance animation (fade/expand). Hidden before the first search.
- Dark space-themed panel: deep navy background, subtle stars, slow
  auto-rotation, atmosphere glow.
- **Dots:** origin airport(s) get a distinct pulsing marker; each destination
  found in the results gets a glowing dot.
- **Arcs:** animated dashed arcs from origin to each destination.
  - Direct flight: one arc (cyan).
  - Connecting flight: two chained arcs through the stopover (amber).
- **Interaction:** drag to rotate, scroll to zoom. Hover a dot → tooltip with
  airport name + number of flights found. Hover an arc → route + date info.
  Camera auto-centers on the origin when results load.
- **Collapse/expand toggle**; collapsed state persisted in `localStorage`.

### Module boundary
New module `src/globeView.js` with exactly three exported functions:

- `initGlobe(container)` — create the globe inside the given DOM element.
- `renderResults(routes)` — accept the search-result route objects (same shape
  app.js already holds) and derive dots/arcs from them, using lat/lng from the
  station objects.
- `destroy()` — tear down the WebGL context and listeners.

`app.js` only calls these three functions. Globe rendering logic, colors, and
tooltip markup live entirely in `globeView.js` so `app.js` does not grow.

### Assets
- `src/libs/globe.gl.min.js` (or ESM build) bundled locally.
- `src/data/world-geo.json` — low-resolution countries GeoJSON for the
  hex-dotted landmass.

## Feature 2: Cache surfacing

- **"⚡ from cache" badge** on result rows/segments whose data came from the
  Dexie cache, including age (e.g., "cached 23 min ago"). Requires
  `getCachedResults()` call sites to propagate a `fromCache` flag + timestamp
  alongside the flights they return.
- **Cache stats in the settings panel**, next to the existing Clear Cache
  button: number of cached entries, approximate size, oldest entry age.
- **Progress bar** during search shows cache hits vs live requests
  (e.g., "12 from cache, 8 fetched").

## Non-goals

- No changes to search logic, throttling, or the cache storage schema.
- No manifest/permission changes (none needed; CSP already allows bundled
  scripts).
- No replacement of the results list; the globe is a companion view.

## Error handling

- If WebGL is unavailable or globe init throws, hide the globe panel and log a
  debug message — search results must render normally regardless.
- If a station in the results lacks coordinates, skip its dot/arc silently
  (debug log) rather than failing the render.

## Testing

Manual, via unpacked extension load:
1. Direct-only search → dots + single cyan arcs match the result list.
2. 1-stop search → chained amber arcs through the correct stopover.
3. Multi-destination ("ANY") search → many dots, performance stays smooth.
4. Repeat a search within cache TTL → "from cache" badges appear, progress
   shows cache hits, globe renders identically.
5. Clear cache → badges disappear on next search; stats reset.
6. Collapse globe, reload tab → stays collapsed.
