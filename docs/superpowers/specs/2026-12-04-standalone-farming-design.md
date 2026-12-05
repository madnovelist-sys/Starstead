# Starstead standalone farming

## Intent

Give the household a complete gardening loop within the alpha 5 homestead. A player can prepare ground, obtain seeds, tend a crop, harvest it, and use the harvest to plant again or earn colony tokens. Solo play supports the whole loop. Keep the existing 3D diorama style and use simple crop models for this batch.

## Approaches

- **Selected: finish farming first.** Build the full seed-to-harvest loop and reuse the planter, greenhouse, and colony exchange. Each crop has a reason to grow on its own, and the harvest can later feed the stove and crafting recipes.
- **Deferred: build a loop through multiple systems.** Two crops, one stove recipe, and one repair would show the connections sooner, with a smaller selection and less crop care in the first update.

## What players can do

- Till an open homestead square using the existing ground grid. Plant outdoors, in a planter, or in one of the three beds in a finished greenhouse. The exchange stocks all four new seeds. Amberfruit remains available through its existing routes.
- Grow Claude's four crops. Sunroot gives its best yield in fertile soil. Glassbeans restore some fertility at harvest. Emberpepper resists outdoor pests. Moongrain takes the longest to ripen and can be sold as grain. Each successful harvest of a new crop returns at least one seed, so the player can replant without having to buy the same seed again.
- Water plants by hand. Rain waters outdoor crops. Moisture drains while the household is actively playing, and dry crops pause until watered. Fertility affects yield, and compost made from spare produce replenishes it. Outdoor pest pressure reduces yield within a forgiving range. Greenhouse beds shelter crops from pests and retain their growth advantage. Even a poorly tended crop can produce a harvest once ripe.
- Identify empty soil, growth stages, and harvest-ready crops in the 3D scene. The interaction panel explains when a plant is dry, ready, or affected by soil or pests. Planting, watering, composting, and harvesting work with a mouse or touch.

## Shared world and existing saves

The server owns the plot state, growth, inventory, and harvest. Use the existing active household clock so time away neither grows nor harms crops. Use the same rules whether one player or several are online. Authorized nearby players can tend and harvest shared crops. Tilling respects build permissions and open-ground checks. Occupied plots block landscaping and construction that would overwrite them, and planting, composting, and harvesting update inventory in the existing transaction.

Existing alpha 5 planters, greenhouse beds, planted amberfruit, inventories, and buildings continue to work. Legacy amberfruit keeps its existing growth and yield rules. Store the new crops as additive world state. Use the existing exchange, inventory, play gate, and tutorial hints where they fit.

## Checks for a playable update

- Follow the full loop with a fresh household, from getting seeds through selling or replanting the harvest. Grow each new crop outdoors and check that planters and greenhouse beds use the same crop definitions.
- Check dry soil and recovery after watering, rain, soil and pest effects, and the greenhouse benefit. Verify pause and resume with the active household clock, including across a restart.
- Check a save with growing amberfruit, overlapping build and landscape attempts, permission and distance checks, and two players trying to harvest the same plant.
- Run the full test suite, then try the interaction on desktop and a touch-sized browser viewport.

## Later batches

Cooking, tool quality and repair, crafting stations, research, seeds with inherited traits, expanded seasons, and automated irrigation follow the standalone farming update. Crop timings, prices, yield ranges, and growth-stage visuals are implementation choices to tune in a solo pass.
