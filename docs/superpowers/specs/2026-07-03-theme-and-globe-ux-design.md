# Theme System & Globe UX Iteration — Design

**Date:** 2026-07-03
**Repo:** AllYouCanFlyPro (Chrome extension, Manifest V3)
**Branch:** `feature/globe-ux-theme` (based on `feature/globe-view-cache-surfacing`)
**Status:** Approved by user

## Goal

Three improvements from real-device testing of the globe feature branch:
1. Modernize the whole extension page, with **both** light and dark themes and a
   toggle (default follows the OS).
2. Stop the globe's auto-rotation and frame the camera on the actual results
   (user mostly sees Israel→Europe; a spinning globe moves the routes away).
3. Fix visual clutter with many flights: click a dot to isolate that airport's
   arcs; click again (or empty space / a chip) to restore everything.

## Context

- The page is `index.html` (~36KB) + template strings generated all over
  `src/app.js` (~194KB), styled with Tailwind utility classes and hardcoded
  brand colors (navy `#20006D`, magenta `#C90076`).
- The globe stack from the previous branch: `src/globeData.js` (pure adapter,
  unit-tested), `src/globeView.js` (WebGL wrapper, exception-safe, never throws
  to callers), `tests/globe-harness.html` (dev page), vendored `globe.gl`.
- All globe entry points are wrapped in guards; that property must survive.

## Decisions

1. **Theming: override stylesheet + `data-theme` attribute** on `<html>`.
   One new `assets/theme.css` re-skins the exact utility classes already in
   use under `[data-theme="dark"]`, and modernizes both themes. `index.html`
   markup and `app.js` template strings stay untouched. Rejected: Tailwind
   `dark:` classes everywhere (thousands of edits across HTML + JS template
   strings), duplicate full stylesheets (double maintenance).
2. **Theme default: follow system** (`prefers-color-scheme`), live-updating on
   OS change while in system mode. A header toggle overrides and persists to
   localStorage (`aycfTheme` = `"light"` | `"dark"`; absent = system).
3. **Auto-rotation off, fit-to-results camera** instead of centering only on
   the origin.
4. **Focus mode is dot-click driven** with three ways out: click the same dot,
   click empty globe space, or click the header chip's ✕.

## Feature 1: Theme system + modern look

### `src/theme.js` (new module)
- `resolveTheme(stored, systemPrefersDark) -> "light" | "dark"` — pure,
  exported, unit-testable: `"light"`/`"dark"` stored wins; anything else
  falls back to system preference; no signal → `"light"`.
- `initTheme()` — reads localStorage + `matchMedia("(prefers-color-scheme: dark)")`,
  sets `document.documentElement.dataset.theme`, subscribes to matchMedia
  changes (applied only while no stored override), binds the toggle button.
- `toggleTheme()` — flips the current theme, persists to localStorage,
  updates the toggle icon.
- All DOM/localStorage access wrapped so failures degrade to light theme,
  never throw.

### `assets/theme.css` (new stylesheet)
- **Modernization (both themes):** larger border radius on cards/buttons/
  inputs, layered soft shadows, 150–200ms hover/focus transitions, refined
  focus rings (magenta), consistent badge/progress styling.
- **Dark skin:** under `[data-theme="dark"]`, override the utility classes the
  app actually uses (`bg-gray-100`, `bg-white`, `bg-gray-200`, `bg-gray-300`,
  `bg-[#F5F5F5]`, `text-gray-700/800`, `border-gray-300`, etc.) with a CSS
  custom-property palette: page `#070d1d`, cards/surfaces `#101a30`, raised
  surfaces `#16233f`, text `#e5e9f2`, muted text `#94a3b8`, borders
  `#233250`, accent magenta `#ff2d87` (brand `#C90076` brightened for dark
  contrast), cyan highlight `#22d3ee`.
- The globe panel keeps its own space background in both themes (it is
  already dark by design).

### Toggle button
- Sun/moon button in the page header area of `index.html` (id
  `theme-toggle`), styled by theme.css. `initTheme()` is called from
  `initApp()` in app.js.

## Feature 2: Globe camera

- `controls.autoRotate = false` (remove the current `true` + speed setting).
- After rendering data, compute the centroid of all rendered points
  (origin + destinations) and an altitude fitted to their angular spread
  (clamped to [1.2, 2.5]); `pointOfView({lat, lng, altitude}, 1200)`.
- Pure helper `fitCameraToPoints(points) -> {lat, lng, altitude}` lives in
  `globeData.js` (unit-testable). Longitude averaging must handle the
  anti-meridian sanely for the realistic case (Europe/Middle East spans no
  wraparound; a simple guard is enough — document the limitation).
- Drag/zoom interaction unchanged.

## Feature 3: Click-to-isolate (focus mode)

### Data layer (`src/globeData.js`)
- Arcs gain `fromCode` and `toCode` fields (adapter change + test updates).
- New pure `filterGlobeData(data, code) -> {points, arcs, rings}`:
  keeps arcs where `fromCode === code || toCode === code`, keeps only points
  whose code appears in a kept arc (plus the focused dot itself), keeps rings
  only for kept origin codes. Unit-tested.

### View layer (`src/globeView.js`)
- Keeps `fullData` + `focusedCode` state.
- `onPointClick`: if clicking a new dot → focus it (swap in filtered
  datasets; globe.gl animates); same dot → unfocus. `onGlobeClick` (empty
  space) → unfocus. Focused dot rendered slightly larger.
- Header chip in the globe panel: `Focused: <CODE> ✕` (id `globe-focus-chip`),
  hidden when not focused; clicking it unfocuses.
- New search results reset focus.
- All new handlers inside the existing exception-safe wrappers; cursor
  becomes a pointer over dots (globe.gl default hover behavior).

## Non-goals

- No layout restructuring, no new pages, no functional changes to search,
  cache, or results content.
- No third "auto" position on the toggle (system default is simply the state
  before the user ever touches the toggle).
- No manifest.json changes.

## Error handling

- theme.js: any localStorage/matchMedia error → light theme, log via
  console.warn, never throw.
- Globe changes stay inside existing guards: a failure in focus/camera code
  must not break rendering or search results.

## Testing

- Unit (`node --test tests/*.test.js`): `resolveTheme` matrix,
  `filterGlobeData` (focus origin / focus destination / focus stopover /
  unknown code), arc `fromCode`/`toCode` fields, `fitCameraToPoints`
  (single point, spread cluster, altitude clamping).
- Harness: add a theme toggle and both-theme rendering to
  `tests/globe-harness.html`; controller verifies via headless-Chrome
  screenshots (light, dark, focused, unfocused).
- Manual (user, real extension): theme toggle + persistence across reload,
  OS-follow behavior, no-spin camera framing TLV→Europe, focus/unfocus flows
  with a many-results search.
