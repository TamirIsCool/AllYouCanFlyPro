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
