import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const page = readFileSync(new URL("../app/world/world-stage.tsx", import.meta.url), "utf8");
const map = readFileSync(new URL("../app/world/isometric-world.tsx", import.meta.url), "utf8");

test("offline snapshots freeze movement at the cached authoritative position", () => {
  assert.match(page, /<IsometricWorld[^\n]* position=\{data\?\.position \?\? null\}/);
  assert.match(page, /journey=\{data\?\.offline \? undefined : data\?\.journey\}/);
  assert.match(map, /const frame=movementFrame\(/);
  assert.match(map, /const current=frame\.position/);
});

test("live snapshots still pass the journey for normal interpolation", () => {
  assert.match(page, /journey=\{data\?\.offline \? undefined : data\?\.journey\}/);
  assert.match(map, /const frame=movementFrame\(\{position:authoritative,journey/);
});
