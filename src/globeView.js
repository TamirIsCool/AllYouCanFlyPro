// 3D globe rendering for search results.
// Uses the vendored globe.gl UMD bundle (window.Globe) and the pure data
// adapter in globeData.js. app.js only calls the three exported functions.
import { buildAirportIndex, buildGlobeData, fitCameraToPoints, filterGlobeData } from "./globeData.js";

const COLLAPSE_KEY = "aycfGlobeCollapsed";

let globe = null;
let container = null;
let airportIndex = null;
let pendingResults = null; // results waiting for the user to expand a collapsed panel
let worldFeatures = null;
let resizeObserver = null;
let initPromise = null; // single-flight guard for concurrent initGlobe() callers
let fullData = null;    // last full {points, arcs, rings} pushed to the globe
let focusedCode = null; // airport code currently isolated, or null

const panelEl = () => document.getElementById("globe-panel");
const bodyEl = () => document.getElementById("globe-body");
const toggleEl = () => document.getElementById("globe-toggle");
const containerEl = () => document.getElementById("globe-container");
const focusChipEl = () => document.getElementById("globe-focus-chip");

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

async function doInitGlobe(target) {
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

  sizeToContainer();
  resizeObserver = new ResizeObserver(sizeToContainer);
  resizeObserver.observe(container);
}

// Exception-safe wrapper: any failure while loading GeoJSON or constructing
// the WebGL globe (fetch/json errors, missing WebGL, vendored lib quirks)
// is caught here, logged, and leaves `globe` null rather than propagating.
// Concurrent callers are memoized onto a single in-flight promise so two
// overlapping renderGlobeResults() calls never construct two renderers.
export async function initGlobe(target) {
  if (globe || !window.Globe || !window.WebGLRenderingContext) return;
  try {
    if (!initPromise) initPromise = doInitGlobe(target);
    await initPromise;
  } catch (error) {
    console.warn("AYCF globe:", error);
    if (globe && typeof globe._destructor === "function") {
      try {
        globe._destructor();
      } catch {
        // ignore cleanup errors from an already-broken globe instance
      }
    }
    globe = null;
  } finally {
    initPromise = null;
  }
}

async function renderData(results) {
  try {
    await initGlobe(containerEl());
    if (!globe) return;
    fullData = buildGlobeData(results, airportIndex);
    focusedCode = null; // a new search always starts unfocused
    updateFocusChip();
    setGlobeData(fullData);
    sizeToContainer();
    const pov = fitCameraToPoints(fullData.points);
    globe.pointOfView(pov, 1200);
  } catch (error) {
    console.warn("AYCF globe:", error);
  }
}

export async function renderGlobeResults(results, routes) {
  try {
    const panel = panelEl();
    if (!panel || !window.Globe || !window.WebGLRenderingContext) return;
    if ((!airportIndex || airportIndex.size === 0) && routes && routes.length > 0) {
      airportIndex = buildAirportIndex(routes);
    }
    if (!airportIndex) return;

    panel.classList.remove("hidden");
    panel.classList.remove("globe-panel-enter");
    // Force a reflow so the entrance animation replays on every new search.
    void panel.offsetWidth;
    panel.classList.add("globe-panel-enter");

    if (isCollapsed()) {
      focusedCode = null;
      updateFocusChip();
      pendingResults = results;
      applyCollapsedState();
      return;
    }
    await renderData(results);
    if (!globe) panel.classList.add("hidden");
  } catch (error) {
    // A broken globe must never break results rendering for the caller.
    console.warn("AYCF globe:", error);
  }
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
  try {
    const btn = toggleEl();
    if (!btn) return;
    btn.addEventListener("click", async () => {
      try {
        localStorage.setItem(COLLAPSE_KEY, isCollapsed() ? "0" : "1");
        applyCollapsedState();
        if (!isCollapsed() && pendingResults) {
          const results = pendingResults;
          pendingResults = null;
          await renderData(results);
        }
      } catch (error) {
        console.warn("AYCF globe:", error);
      }
    });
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
    applyCollapsedState();
  } catch (error) {
    console.warn("AYCF globe:", error);
  }
}

export function destroyGlobe() {
  try {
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
    fullData = null;
    focusedCode = null;
  } catch (error) {
    console.warn("AYCF globe:", error);
  }
}
