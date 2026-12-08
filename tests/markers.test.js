import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMarkers } from "../src/markers.js";

const text = [
  "a",
  "// @feature auth",
  "auth only",
  "// @end",
  "b",
  "# @feature docker",
  "docker only",
  "# @end",
  "<!-- @feature tests -->",
  "tests only",
  "<!-- @end -->",
  "c",
].join("\n");

test("keeps enabled blocks, drops disabled ones, and always drops the marker lines", () => {
  assert.equal(applyMarkers(text, new Set(["auth", "docker", "tests"])), "a\nauth only\nb\ndocker only\ntests only\nc");
  assert.equal(applyMarkers(text, new Set(["docker"])), "a\nb\ndocker only\nc");
  assert.equal(applyMarkers(text, new Set()), "a\nb\nc");
});

test("collapses the double blank lines a removed block can leave", () => {
  const input = "a\n\n// @feature auth\nx\n// @end\n\nb";
  assert.equal(applyMarkers(input, new Set()), "a\n\nb");
});

test("reports unclosed, unmatched and nested blocks with the file and line", () => {
  assert.throws(() => applyMarkers("// @feature auth\nx", new Set(), "f.js"), /f\.js: @feature auth is never closed/);
  assert.throws(() => applyMarkers("x\n// @end", new Set(), "f.js"), /f\.js:2: @end without @feature/);
  assert.throws(
    () => applyMarkers("// @feature a\n// @feature b\n// @end\n// @end", new Set(), "f.js"),
    /f\.js:2: nested/,
  );
});

test("ignores words like 'feature' or 'end' in normal code", () => {
  const code = "const end = 1; // the end\nfeature(); // @featured";
  assert.equal(applyMarkers(code, new Set()), code);
});
