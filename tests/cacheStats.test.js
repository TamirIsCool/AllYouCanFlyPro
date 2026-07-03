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
