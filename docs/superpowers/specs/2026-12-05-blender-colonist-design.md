# The colonist, rebuilt in Blender (draft model sheet)

## Why

Every colonist so far has been drawn from numbers typed into code: the flat 2D figure in alphas 10–12 and the 3D figure in alpha 14. Both read as mannequins. The face is the weakest part, and at game distance the thin, small-headed figure reads as a stick figure next to the buildings.

The new colonist is a real 3D model built in Blender. It starts from Blender Studio's free Human Base Meshes (CC0), is shaped to the target below, and is drawn in the game by the existing cel paint and ink. It's built by script and reviewed from rendered contact sheets (`art/colonist/scripts/lookdev.py`), so every change can be checked from the front, three-quarter, side and back, in two face close-ups, and at the size it appears in play.

## Target

The working target is the "Approved Reference" workwear illustration and its four-view turnaround from December 2026, which aren't in this repo. It gets confirmed at the first check-in.

**Proportions.** About 6.5 heads tall: a slightly larger head than real life, so the figure still reads at about 100 pixels tall in play. Shoulders about two heads wide. Hands a little large, with fingertips reaching mid-thigh. Legs a little under half the height. Natural, not chibi.

**Face.** Large, clear eyes: a white sclera, a brown iris with a dark pupil, and one catchlight. Strong dark brows. A simple nose that's mostly one shadow shape. A small mouth with a soft upper lip line. Ears visible. A rounded, soft jaw. Under the cel ramp, the face shadow has to be one clean shape that follows the cheekbone, not a diagonal slab.

**Hair.** Three to five big clumped masses (the reference has a swept quiff) with a clear silhouette from every side. It is never a cap or a helmet.

**Clothes.** A work shirt-jacket with a band collar, a cream undershirt at the neck, two flapped chest pockets, brass buttons, turned cuffs and a small hem tab. Slim, straight charcoal trousers. Chunky brown lace-up boots with lug soles.

**At game distance.** Colour blocks have to read on their own: skin, hair, jacket, trousers, boots. The outline is the heaviest ink line, and the face features simplify (as `setInkDetail(false)` does today).

## What has to keep working

- Every appearance option a saved colonist can have: gender, skin tone, hair colour, the 12 hairstyles, the six face sliders, top, trousers, boots and the hat and scarf cosmetics. Options the new model doesn't have yet fall back to the nearest one it does, and old saves load unchanged.
- The game's actions: walk, idle, scrub (reaching toward a target), gather, offer, wave and pump. The tool sits in the right hand.
- The Me page preview, the portraits and in-game rendering all use the same model.
- The current figure stays available behind a switch until the new one is approved.

## Build order and check-ins

1. Body and head shaped to the target. Contact sheet for review.
2. Face: eyes, brows, mouth and shadow shapes, then the six face sliders as shape keys. Contact sheet for review.
3. Hair (four styles first) and clothes as separate, swappable pieces.
4. Skeleton, skinning and animations for the game's actions.
5. Export to glTF, load it in the game with the cel and ink materials, test both suites, screenshots at game distance. Release as alpha 15.
