# Companion Care Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give bonded sailbacks persistent needs, nearby feeding, and naps at a finished shelter.

**Architecture:** Project care from sparse, durable events anchored on the active household clock. The browser receives the current meters alongside world and live state and uses those values for owned sailbacks.

**Tech Stack:** Python, SQLite, JavaScript modules, unittest, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-04-companion-care-design.md`.

## Global Constraints

- Use the active household clock and existing play lease, scene, ownership, and world transaction checks.
- Use Starstead's existing amberfruit, feeder, and sailback shelter. Keep existing bonds, trust, and training intact.

## Review Focus

- Existing saves and pauses preserve need values and relationships.
- A repeated feeder event or action cannot spend fruit while full or from a distance.
- Waking, travelling, and removing a shelter preserve rest already earned.
- Simplified mode leaves the care actions and meters visible.

### Task 1. Persist and validate care

**Files:** `starstead/creature_care.py`, `starstead/{content,world,web,build}.py`, `tests/test_companion_care.py`.

**Interfaces:** Expose `companionCare[cid]` as `{fullness, rest, napping}` on live and world views, with a `position` pair during a nap. `g_companion_care` accepts `cid` and `action` (`feed` or `nap`) and returns `{care}`.

- [ ] Test restored saves, offline time, direct feeding, feeder distance and repeats, completed and interrupted naps, and cross-member guards through the action endpoint.
- [ ] Run `python3 -m unittest discover -s tests -p test_companion_care.py`. Expect missing actions or care fields.
- [ ] Implement `Care.start(c, t)`, `Care.view(st, w)`, `Care.feed(w, c, amount)`, `Care.wake(w, c)`, and `Care.act(st, member, cid, action)`. Integrate feeder events, migration, and nap interruption in the normal world actions. Save the nap position when it starts and project the active clock between checkpoints.
- [ ] Run the companion and existing world tests. Expect all to pass. Commit the server changes.

### Task 2. Make care playable

**Files:** `static/js/game/{creature,game,hud}.js`, `tests/test_companion_ui.mjs`, `README.md`, `starstead/__init__.py`.

**Interfaces:** Render and apply the server's `companionCare[cid]` view. Use content reach values and the simulated positions for action availability.

- [ ] Test care controls in simplified mode, a companion napping under a host, and feeder behavior with server-supplied fullness.
- [ ] Run the new tests. Expect failures for missing care interactions and behavior.
- [ ] Add care controls to the companion panel and apply the care data in the simulation. Document the alpha 9 changes and set the release version.
- [ ] Run all Python and JavaScript tests, play through care in a disposable household, and package the exact committed tree. Commit the release changes.
