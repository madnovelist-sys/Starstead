import assert from "node:assert/strict";
import test from "node:test";
import { Game } from "../static/js/game/game.js";
import { Hud } from "../static/js/game/hud.js";

const content = {
  meals: { garden_stew: { needs: { sunroot: 2, glassbean: 1 }, skill: "foraging", bonus: 0.25, budget: 20 } },
  items: {
    garden_stew: { name: "Garden stew", desc: "A warm bowl." },
    sunroot: { name: "Sunroot" }, glassbean: { name: "Glassbean" },
  },
  skills: { foraging: "Foraging" },
};

const makeGame = (powered, inv) => Object.assign(Object.create(Game.prototype), {
  player: { inv }, content, world: { objects: { solar: { powered } } },
});
const makeHud = (game) => Object.assign(Object.create(Hud.prototype), { g: game });

test("the stove prompt opens recipes with the power off or on", () => {
  for (const powered of [false, true]) {
    const prompt = makeGame(powered, {}).promptFor({ kind: "object", id: "stove" });
    assert.equal(prompt.buttons[0].data.kind, "cook");
    if (!powered) assert.match(prompt.hint, /solar/);
  }
});

test("recipes advertise the required ingredients and honor the power gate", () => {
  const inv = { sunroot: 2, glassbean: 1 };
  let html = makeHud(makeGame(false, inv)).panel_cook();
  assert.match(html, /solar panels/);
  assert.match(html, /data-op="g_cook"[^>]*disabled/);
  html = makeHud(makeGame(true, inv)).panel_cook();
  assert.match(html, /2 sunroot.*1 glassbean/);
  assert.match(html, /data-op="g_cook"[^>]*garden_stew[^>]*>Cook garden stew/);
  assert.doesNotMatch(html, /data-op="g_cook"[^>]*disabled/);
  html = makeHud(makeGame(true, { sunroot: 2 })).panel_cook();
  assert.match(html, /need miss[^>]*>1 glassbean/);
  assert.match(html, /data-op="g_cook"[^>]*disabled/);
});

test("the bag reports the active meal and remaining experience allowance", () => {
  const g = makeGame(true, {});
  g.player = { inv: {}, xp: {}, meal: { item: "garden_stew", left: 12.5 } };
  const html = makeHud(g).panel_bag();
  assert.match(html, /Garden stew.*25%.*Foraging.*12\.5 XP/);
});
