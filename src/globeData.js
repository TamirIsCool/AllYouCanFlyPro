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
      fromCode,
      toCode,
      color,
      label,
    });
  };

  const addRing = (code) => {
    const c = coord(code);
    if (!c || rings.has(code)) return;
    rings.set(code, { lat: c.lat, lng: c.lng, code });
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
  // Relies on a buildGlobeData invariant: every point is an endpoint of at
  // least one arc (or an origin, which always has arcs), so the focused
  // point survives via arc endpoints. Hand-built data violating this drops
  // the focused point.
  const points = (data.points || []).filter((p) => kept.has(p.code));
  const rings = (data.rings || []).filter((r) => kept.has(r.code));
  return { points, arcs, rings };
}
