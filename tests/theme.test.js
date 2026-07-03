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
