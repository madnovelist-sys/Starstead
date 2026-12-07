import assert from "node:assert/strict";
import test from "node:test";
import { CreatureSim } from "../static/js/game/creature.js";
import { Game } from "../static/js/game/game.js";
import { Hud } from "../static/js/game/hud.js";
import { NavGrid } from "../static/js/game/nav.js";

const content = {
  commands: ["follow", "stay", "come"],
  companionCare: { reach: 140, shelterReach: 115, restReach: 90, feedBelow: 0.85, napBelow: 0.95, feederFullness: 0.45 },
};
const info = { name: "Biscuit", scene: "homestead", owner: 1, cmd: "follow", x: 600, y: 650 };
const needs = { fullness: 0.3, rest: 0.5, napping: false };
const shelter = { bp: "shelter", status: "done", scene: "homestead", x: 610, y: 650 };
const scene = { view: "iso3d", size: [1000, 800], walk: [[0, 0], [1000, 0], [1000, 800], [0, 800]], obstacles: [] };

function makeGame() {
  const world = { creatures: { gold: info }, companionCare: { gold: { ...needs } }, sites: [shelter] };
  const game = Object.assign(Object.create(Game.prototype), {
    world, content, sceneId: "homestead", me: { id: 1, settings: { simple: true } },
    meState: { x: 580, y: 645 }, player: { tools: ["hand"], inv: { amberfruit: 3 } },
    scene, nav: new NavGrid(scene),
  });
  game.creatures = new CreatureSim(game);
  game.creatures.sync(world.creatures, game.sceneId);
  return game;
}

test("the companion panel exposes both care actions and meters in simplified mode", () => {
  const game = makeGame();
  const hud = Object.assign(Object.create(Hud.prototype), { g: game });
  let panel = hud.panel_creature("gold");
  assert.match(panel, /Fullness.*>30<\/span>/);
  assert.match(panel, /Rest.*>50<\/span>/);
  assert.match(panel, /"g_companion_care"[^>]*>Feed amberfruit/);
  assert.match(panel, /"g_companion_care"[^>]*>Rest at shelter/);
  game.world.sites = [{ ...shelter, status: "building" }];
  panel = hud.panel_creature("gold");
  assert.match(panel, /disabled>Rest at shelter/);
  game.me.id = 2;
  game.nameOf = () => "Pete";
  assert.doesNotMatch(hud.panel_creature("gold"), /g_companion_care/);
});

test("a daytime shelter nap holds a companion in place until the server ends the nap", () => {
  const game = makeGame(), sim = game.creatures, c = sim.list.get("gold");
  const care = { gold: { ...needs, napping: true, position: [600, 650] } };
  const ctx = { minutes: 640, cmds: [], plants: [], feeders: [], range: [600, 650, 20, 20], shelter, care };
  const owner = { id: 1, x: 850, y: 620, vx: 60, vy: 0, moving: true };
  c.vx = 50;
  c.x = 750;
  sim.update(0.25, false, [owner], ctx);
  assert.equal(c.x, 600);
  sim.update(0.25, true, [owner], ctx);
  assert.equal(c.beh, "sleep");
  assert.equal(c.x, 600);
  assert.equal(c.drives.energy, 0.5);
  care.gold = { ...needs, rest: 1 };
  sim.update(0.5, true, [owner], ctx);
  assert.equal(c.beh, "follow");
  assert.equal(c.drives.energy, 1);
});

test("server fullness sends hungry companions to the nearest stocked feeder without their owner present", () => {
  const game = makeGame(), sim = game.creatures, c = sim.list.get("gold");
  const care = { gold: { ...needs } };
  const ctx = { minutes: 640, cmds: [], plants: [], range: [600, 650, 20, 20], shelter, care,
    feeders: [ { id: "far", x: 830, y: 650, stock: 2 }, { id: "near", x: 690, y: 650, stock: 1 } ] };
  sim.update(0.5, true, [], ctx);
  assert.equal(c.beh, "feeder");
  assert.equal(c.target.pid, "near");
  care.gold.fullness = 1;
  sim.update(0.5, true, [], ctx);
  assert.notEqual(c.beh, "feeder");
  assert.equal(c.drives.hunger, 0);
});

test("a fence-blocked feeder does not stop a hungry companion from following its owner", () => {
  const game = makeGame(), sim = game.creatures, c = sim.list.get("gold");
  game.nav = new NavGrid(scene, [{ poly: [[635, 470], [645, 470], [645, 770], [635, 770]] }]);
  const ctx = { minutes: 640, cmds: [], plants: [], range: [600, 650, 20, 20], shelter, care: { gold: needs },
    feeders: [{ id: "blocked", x: 770, y: 650, stock: 2 }] };
  const owner = { id: 1, x: 400, y: 650, vx: 0, vy: 0, moving: false };
  sim.update(0.5, true, [owner], ctx);
  assert.equal(c.beh, "follow");
  assert.equal(c.target.follow, 1);
});

test("only running can startle a wild sailback", () => {
  const { creatures: sim } = makeGame(), c = sim.list.get("gold");
  c.rec = { ...info, owner: null };
  c.drives.hunger = 0.2;
  const ctx = { minutes: 640, cmds: [], range: [600, 650, 20, 20] };
  const visitor = { id: 2, x: 590, y: 650, vx: 50, vy: 0, moving: true, slow: true };
  for (let i = 0; i < 8; i++) sim.think(c, [visitor], ctx);
  assert.equal(c.drives.fear, 0);
  assert.deepEqual(sim.events, []);
  sim.think(c, [{ ...visitor, vx: 118, slow: false }], ctx);
  assert.equal(c.beh, "flee");
  assert.deepEqual(sim.events, [{ cid: "gold", type: "startled", by: 2 }]);
});

test("running past another player's pet does not startle it", () => {
  const { creatures: sim } = makeGame(), c = sim.list.get("gold");
  c.drives.hunger = 0.2;
  const ctx = { minutes: 640, cmds: [], range: [600, 650, 20, 20] };
  const runner = { id: 2, x: 590, y: 650, vx: 118, vy: 0, moving: true, slow: false };
  for (let i = 0; i < 8; i++) sim.think(c, [runner], ctx);
  assert.equal(c.drives.fear, 0);
  assert.notEqual(c.beh, "flee");
  assert.deepEqual(sim.events, []);
});
