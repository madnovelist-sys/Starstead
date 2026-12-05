# Cottage Cooking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn garden produce into useful, giftable meals at the cottage stove.

**Architecture:** Define meals in shared game content. Validate cooking and eating through the existing server action transaction, and apply bonus XP in the existing skill award helper. Use the current contextual stove prompt and bag UI.

**Tech Stack:** Python standard library, SQLite, browser JavaScript, bundled Three.js.

**Spec:** `docs/superpowers/specs/2026-12-04-cottage-cooking-design.md`

## Global constraints

- A playable household lease, local stove proximity, solar power, and ingredients in the player's bag are required to cook.
- Store the optional meal allowance in the player save. Preserve existing skills, rest bonuses, and household play rules.

## Review focus

- Missing ingredients and retried or overlapping requests must never produce a free meal.
- The last fractional allowance must be applied exactly once. Other skills and a player's rest bonus must behave independently.
- Keep the powered and unpowered UI and server in agreement. Expose independent stove access and ability to eat via the bag.

## Task 1: Stovetop recipes and skill allowances

**Files:** `starstead/content.py`, `starstead/cooking.py`, `starstead/world.py`, `starstead/web.py`, `tests/test_cooking.py`.

**Interfaces:** `g_cook(recipe)` returns `item` and `leveled`. `g_eat(item)` returns `meal` with `item` and `left` and consumes one serving. Publish `meals` with `needs`, `skill`, `bonus`, and `budget` via client content.

- [ ] Write failing tests for play gate, proximity, power, invalid recipes, atomic cooking, bag and chest isolation, gifting, no stacking, restart persistence, and the fractional final bonus.
- [ ] Add three meals with needs `2 sunroot + 1 glassbean`, `1 sunroot + 1 emberpepper`, and `2 moongrain + 1 amberfruit`. The skills are Foraging, Restoration, and Crafting respectively. Cooking awards four base Crafting XP and logs first cook. Eating records a 20-XP allowance at 25%. The existing XP helper applies the meal after considering diminishing returns and computes the rest bonus separately.
- [ ] Run the cooking tests and the relevant world suite. Commit the server feature locally.

## Task 2: Cottage stove interaction and bag

**Files:** `static/js/game/{game,hud,view3d}.js`, `tests/test_cooking_ui.mjs`, `README.md`, `starstead/__init__.py`.

- [ ] Add failing UI checks for powered and unpowered recipes, ingredient quantities, and meal status.
- [ ] Make the existing 3D stove pickable and use its walkable anchor for the interaction. Show a recipe list with Cook buttons, and add Eat controls and the current bonus to the bag.
- [ ] Verify the full suite, JS syntax, and browser use with a scratch household, including the meal effect display. Commit locally and package the tested build as alpha 7.
