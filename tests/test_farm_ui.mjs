import assert from "node:assert/strict";
import test from "node:test";
import { Hud } from "../static/js/game/hud.js";
import { BuildMode } from "../static/js/game/buildmode.js";
import { checkSpot, rect } from "../static/js/game/buildgeo.js";

const status = { crop: null, ready: false, progress: 0, moisture: 0, fertility: 2, pests: false, legacy: false };
const makeHud = (plot, inv = { seed_sunroot: 1 }) => Object.assign(Object.create(Hud.prototype), { g: {
  world: { farming: { plots: { "1630": plot }, planters: {}, beds: {} } },
  content: { crops: { sunroot: { seed: "seed_sunroot" } },
    items: { sunroot: { name: "Sunroot" }, seed_sunroot: { name: "Sunroot seed" } } },
  player: { inv }, me: { role: "admin" },
} });

test("an empty garden offers the player's seed for that square", () => {
  const html = makeHud(status).panel_farm("plot:1630");
  assert.match(html, /Plant Sunroot/);
  assert.match(html, /data-op="g_farm"[^>]*&quot;id&quot;:&quot;1630&quot;[^>]*&quot;seed_sunroot&quot;/);
  assert.doesNotMatch(html, />Harvest</);
});

test("a dry unripe crop offers water while a ripe crop offers harvest", () => {
  let html = makeHud({ ...status, crop: "sunroot", progress: 0.6, pests: true }).panel_farm("plot:1630");
  assert.match(html, /Dry.*growth paused/);
  assert.match(html, /Pests/);
  assert.match(html, />Water</);
  assert.doesNotMatch(html, />Harvest</);
  html = makeHud({ ...status, crop: "sunroot", progress: 1, ready: true }).panel_farm("plot:1630");
  assert.match(html, />Harvest</);
});

test("Build mode maps a click to the same garden cell as the server", () => {
  const game = { content: { groundCell: 20 }, scene: { size: [1000, 800] }, cellAt: BuildMode.cellAt };
  assert.deepEqual(BuildMode.gardenCell.call(game, { x: 616, y: 646 }), { id: 1630, x: 610, y: 650 });
  assert.equal(BuildMode.gardenCell.call(game, { x: 1080, y: 100 }), null);
});

test("building previews reserve a garden square without blocking the adjacent cell", () => {
  const content = { groundCell: 20, scenes: { homestead: { walk: [[0, 0], [100, 0], [100, 100], [0, 100]], obstacles: [] } },
    exits: [], objects: {}, nodes: {} };
  const world = { farming: { plots: { "12": { x: 50, y: 50 } } } };
  assert.match(checkSpot(content, world, "homestead", rect(50, 50, 20, 20)), /garden/);
  assert.equal(checkSpot(content, world, "homestead", rect(70, 50, 20, 20)), null);
});
