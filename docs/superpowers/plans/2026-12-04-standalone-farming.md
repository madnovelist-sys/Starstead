# Starstead Standalone Farming Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the full seed-to-harvest loop playable at the alpha 5 homestead.

**Architecture:** Add a server farming module that stores garden squares on the shared world grid and new crop data inside existing planters and greenhouse beds. Actions advance crops using the active household clock and send current crop status to the existing 3D client.

**Tech Stack:** Python standard library, SQLite, browser JavaScript, bundled Three.js.

**Spec:** `docs/superpowers/specs/2026-12-04-standalone-farming-design.md`

## Global Constraints

- Solo play supports the whole loop.
- Keep the existing 3D diorama style and use simple crop models for this batch.
- The server owns the plot state, growth, inventory, and harvest.
- Use the existing active household clock so time away neither grows nor harms crops.
- Existing amberfruit plantings keep their original timing and yields.

## Review Focus

- Two nearby players harvest one plant. Only the first gets items.
- A player tries to use a negative bed index or till from across the map. The server rejects it.
- Active planting survives reconnect, restart, and attempted removal through build or undo.
- A wet interval overlaps a scheduled shower. Growth counts the interval once.
- A build placement or landscape edit overlaps a tilled square. The crop remains intact.

## Task 1: Authoritative farming and save compatibility

**Files:** `starstead/farming.py`, `starstead/content.py`, `starstead/world.py`, `starstead/build.py`, `starstead/web.py`, `tests/test_farming.py`.

**Interfaces:** `farming.till(st, member, cell)` reserves a homestead cell. `farming.tend(st, member, target, ident, action, seed=None, idx=None)` accepts `plot`, `planter`, or `bed` and `plant`, `water`, `compost`, `harvest`, or `clear` as appropriate. `farming.view(w)` returns `plots`, `planters`, and `beds` with `crop`, `progress`, `moisture`, `fertility`, and `pests`. `farming.occupied(data)` recognizes legacy and new crops in building containers.

- [ ] Add failing coverage for buying and planting all four crop seeds, planting and harvesting in each container, a guaranteed replacement seed, dry pauses, recovery after hand watering, rain and greenhouse protection, fertility and pest effects, two-player competing harvests, clock pause/restart, legacy amberfruit, and blocked overlap/removal and malformed targets.
- [ ] Add crop definitions, seed offers, crop sale prices, and compost. Set active growth to 150, 180, 210 and 280 seconds in crop order. Give open plots 160 seconds of stored moisture, planters 200, and greenhouse beds 240, replenished by hand or outdoor rain. Greenhouse growth takes 60% of the normal time. Start fertility at 2 on a 0–3 scale. Compost consumes two units of the selected produce and raises fertility by one. Pest damage can reduce the harvest by one, with a minimum yield of one.
- [ ] Implement lazy growth and rainfall with elapsed wet intervals. Preserve legacy amberfruit using its existing `planted` field and actions. Validate scene, play access, reach, target, permissions, and inventory before writing.
- [ ] Reserve garden squares in placement, landscape, and undo checks. Block removal of planters and greenhouses while occupied. Expose farming actions and the live farming status through the existing web dispatch.
- [ ] Run `python3 -m unittest discover -s tests -p test_farming.py -v` and the existing build and world suites. Commit the server work once green.

## Task 2: Play the whole loop in the browser

**Files:** `static/js/game/game.js`, `static/js/game/hud.js`, `static/js/game/buildmode.js`, `static/js/game/view3d.js`, `README.md`.

**Interfaces:** The live API provides `farming` state from `farming.view(w)`. The farm panels send `g_till` and `g_farm` using the server target names and use the current world state after each response.

- [ ] Put a tilling control in Build → Ground. Click or tap a valid homestead cell, walk into reach, and till it. Interact with a visible plot, planter, or greenhouse bed to select seeds and manage the crop. Keep the legacy amberfruit buttons available in unoccupied planters and beds.
- [ ] Render tilled soil and color-coded crop stages using small 3D models. Show moisture, soil and pest state, and the active harvest action. Read the crop definitions from the server.
- [ ] Explain the playable flow in the README. Verify all Python tests, JavaScript syntax, and a fresh desktop and touch-sized browser session that buys a seed, prepares soil, plants and waters. Exercise a ripe harvest in the browser using a test save or controlled world time. Record device limitations. Commit the client and documentation work once green.
