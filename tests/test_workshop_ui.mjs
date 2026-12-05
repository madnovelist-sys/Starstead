import assert from "node:assert/strict";
import test from "node:test";
import { Game } from "../static/js/game/game.js";
import { Hud } from "../static/js/game/hud.js";

const content = {
  items: { planks: { name: "Spindlewood plank" }, cord: { name: "Silverleaf cord" },
    woven_cloth: { name: "Woven cloth" }, alloy: { name: "Salvaged alloy" }, fiber: { name: "Silverleaf fiber" } },
  recipes: { planks: { needs: { wood: 1 } }, woven_cloth: { needs: { cord: 2 }, station: "loom" } },
  tools: { broom: { name: "Broom" } },
  toolService: { research: { planks: 1, cord: 1 }, repair: { fiber: 1 }, reinforce: { planks: 1, woven_cloth: 1, alloy: 1 } },
};

function makeGame(reinforcedTools = false, mayTake = true) {
  return Object.assign(Object.create(Game.prototype), {
    content, me: { id: 1, settings: { chest_take: mayTake } },
    player: { inv: { planks: 1, cord: 1, woven_cloth: 1, alloy: 1 }, reinforcedTools,
      toolCondition: { broom: { quality: "standard", percent: 40, power: 0.76 } } },
    world: { chest: { fiber: 1 }, placed: [], objects: {} },
  });
}

const hud = (g) => Object.assign(Object.create(Hud.prototype), { g });

test("the bench and loom list only their own recipes", () => {
  const H = hud(makeGame());
  assert.deepEqual(H.stationRecipes("workbench").map(([k]) => k), ["planks"]);
  assert.deepEqual(H.stationRecipes("loom").map(([k]) => k), ["woven_cloth"]);
});

test("the workbench displays condition and unlocks reinforcement after research", () => {
  const before = hud(makeGame()).panel_craft("tools");
  assert.match(before, /Standard.*40% condition/);
  assert.match(before, /Research reinforced tools/);
  assert.doesNotMatch(before, />Reinforce broom/);
  const after = hud(makeGame(true)).panel_craft("tools");
  assert.match(after, />Reinforce broom/);
});

test("repair uses chest stock only when the player can take it", () => {
  const may = hud(makeGame(false, true)).panel_craft("tools");
  assert.doesNotMatch(may, /disabled>Repair broom/);
  const blocked = hud(makeGame(false, false)).panel_craft("tools");
  assert.match(blocked, /disabled>Repair broom/);
});

test("a permission change from the live player state overrides the launch permission", () => {
  const game = makeGame(false, false);
  game.player.canTakeChest = true;
  assert.doesNotMatch(hud(game).panel_craft("tools"), /disabled>Repair broom/);
  game.me.settings.chest_take = true;
  game.player.canTakeChest = false;
  assert.match(hud(game).panel_craft("tools"), /disabled>Repair broom/);
});

test("the handloom interaction opens its own panel and cleaning gets the current power", () => {
  const game = makeGame();
  const loom = { id: "p7", kind: "loom", owner: 2, data: {} };
  const prompt = game.promptFor({ kind: "placed", id: loom.id, placed: loom, label: "Handloom" });
  assert.deepEqual(prompt.buttons[0].data, { kind: "loom", arg: "p7" });
  assert.equal(game.toolEfficiency("broom"), 0.76);
  assert.equal(game.toolEfficiency("finish"), 1);
});

test("switching tools credits every waiting cleaning surface to the tool that scrubbed it", async () => {
  const game = makeGame();
  game.player.tools = ["broom", "scrub"];
  game.meState = { tool: "broom" };
  game.audio = { click() {} };
  game.hud = { notice() {} };
  const makeSurface = (id) => {
    let pending = [[0, 100]];
    return { id, spec: { scene: "homestead" }, flush() { const cells = pending; pending = []; return cells; } };
  };
  game.surfaces = new Map([["one", makeSurface("one")], ["two", makeSurface("two")]]);
  const sent = [];
  game.send = async (op, data) => { sent.push([op, data.sid, data.tool]); };
  game.setTool("scrub");
  await game.flushCleaning();
  assert.deepEqual(sent, [["g_clean", "one", "broom"], ["g_clean", "two", "broom"]]);
});

test("a final cleaning flush waits for strokes already on the send queue", async () => {
  const game = makeGame();
  let complete, flushed = false;
  game.queue = new Promise((resolve) => { complete = resolve; });
  const flush = game.flushCleaning().then(() => { flushed = true; });
  await new Promise(setImmediate);
  try { assert.equal(flushed, false); } finally { complete(); }
  await flush;
  assert.equal(flushed, true);
});

test("the sideboard points to salvage and disables varnish strokes without a scraper", () => {
  const game = makeGame();
  game.player.tools = ["cloth"];
  assert.equal(game.sideboardPass(2, null).allowed, false);
  assert.match(game.sideboardPass(2, null).hint, /salvage pile/);
  game.player.tools.push("scraper");
  assert.equal(game.sideboardPass(2, null).allowed, true);
  assert.equal(game.sideboardPass(3, null).allowed, false);
  assert.equal(game.sideboardPass(3, "sage").allowed, true);
});

test("selecting a usable tool shows its quality and condition without a hover", () => {
  const game = makeGame();
  game.player.tools = ["hand", "broom"];
  game.meState = { tool: "hand" };
  game.audio = { click() {} };
  let notice;
  game.hud = { notice(t) { notice = t; } };
  game.setTool("broom");
  assert.match(notice, /Broom.*Standard.*40% condition/);
});
