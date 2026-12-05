# Workshop Depth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect material processing and placeable crafting to the restoration tool loop.

**Architecture:** Keep recipes in the authored catalog. Reuse the existing crafting and chest transaction with explicit station reach validation. Persist per-tool dirt removed and quality in player saves. Send the calculated condition and client cleaning multiplier through `player_view`.

**Tech Stack:** Python standard library, SQLite, browser JavaScript, bundled Three.js.

**Spec:** `docs/superpowers/specs/2026-12-04-workshop-depth-design.md`

## Review focus

- Invalid station or tool IDs, missing materials, and concurrent research or upgrades must preserve inventory.
- Actual dirt reduction, including the sideboard, is the only source of tool wear. A worn tool stays useful for the earliest workbench restoration.
- The existing catalog and amberfruit, crops, meals, and saved equipment remain playable.
- At the loom, recipe gating and the indicator for available family-chest stock must agree with server permissions.

## Task 1: Material recipes and tool service

**Files:** `starstead/content.py`, `starstead/workshop.py`, `starstead/world.py`, `starstead/web.py`, `tests/test_workshop.py`.

**Interfaces:** Extend `g_craft(recipe, station)` with an optional placed station ID. Add `g_tool_research` and `g_tool_service(tool, action)` with `repair` and `reinforce`. Expose `toolCondition` keyed by owned tool with `quality`, `percent`, and `power`. Expose the research flag as `reinforcedTools` and service costs on `content.toolService`.

- [ ] Add failing tests for planks from 1 wood, cord from 1 fiber, handloom from 2 planks and 1 cord, woven cloth at the loom from 2 cord, chest permissions, service preconditions, wear and no-op strokes, the worn floor, and durability after repair and restart.
- [ ] Craft 2 planks or 2 cords per source. Configure standard and reinforced capacities at 300,000 and 480,000 dirt units. Scale efficiency from 60% of a quality's full cleaning rate at zero condition to full efficiency. Implement bench and loom reach, one-time research, repair, and reinforcement using the spec's costs.
- [ ] Run workshop and existing world tests. Record the server changes in Git.

## Task 2: Placeable loom and tool-care UI

**Files:** `static/js/game/{game,hud,models3d}.js`, `README.md`, `starstead/__init__.py`, `tests/test_workshop_ui.mjs`.

- [ ] Add failing UI checks for station recipe list, condition text, and action availability.
- [ ] Add a pickable 3D handloom model. Filter the workshop recipes by station. Add a tool-care tab and matching recipe costs, a condition hint, and use the server multiplier on cleaning and close-up strokes.
- [ ] Test a browser run with a scratch household. Review the cumulative branch, run the full suite, and archive the clean alpha 8 build from Git.
