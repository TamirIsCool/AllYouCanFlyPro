import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAirportIndex,
  buildGlobeData,
  COLOR_ORIGIN,
  COLOR_DIRECT,
  COLOR_CONNECTION,
  fitCameraToPoints,
  filterGlobeData,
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
  {
    departureStation: { id: "FCO", name: "Rome Fiumicino", latitude: 41.8, longitude: 12.2 },
    arrivalStations: [],
  },
];

const index = buildAirportIndex(ROUTES_FIXTURE);

test("buildAirportIndex maps codes to coordinates from departureStation objects", () => {
  assert.equal(index.size, 5);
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
  assert.deepEqual(rings[0], { lat: 32.0, lng: 34.9, code: "TLV" });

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
