# Hand-drawn pass

Alpha 12 started the illustrated look with painted plant cards and a drawn colonist, but the buildings, props, furniture and sailbacks were still smooth 3D models and read as toys beside them. Alpha 13 carries one hand-drawn animation look (Banner Saga, Avatar: The Last Airbender, Scavengers Reign) across everything without redrawing every asset or giving up the turnable isometric view, the cutaway cottage and the 3D grime decals.

## Approach

- **Cel colour.** Every lit model uses a toon material with a three-step light ramp (core shadow, half-tone, light) and hard steps between them. It's a drop-in for the standard material, so paint, glows, fading and restoration code keep working.
- **Ink.** After the colour pass, a second pass renders the inked models' surface directions and depth. The finishing shader draws plum-brown lines where a model stands in front of what's behind it (silhouettes: the heaviest line) and where its surface turns sharply (folds and corners: a lighter line). Lines swell and thin along their length and wobble slightly. The noise is pinned to the world, so lines don't swim when the camera moves. A line "boil" is built in but off, because it reads as flicker during play.
- **What isn't inked.** Painted cards (Codex's plants, the colonist, drawn grass) carry their own ink. Glass, grime decals, ghosts, markers, cut-away walls and faded occluders are also left alone. Where one of these sits in front of a model, the model's lines stop at it instead of showing through.
- **Distance.** Lines fade with the haze, so the far hills read as a painted backdrop.
- **Finish.** A gentle tone curve, a warm/cool split, gouache mottling and paper tooth, pinned to the world.
- **Ground cover.** Drawn grass tufts are scattered as camera-facing cards that are lit like the ground and take its shadows. A gouache wash covers the ground, and the homestead paths are brushed onto the ground layer with worn, inked edges. Landscaping and garden squares still clear the grass.
- **Light.** Cel light steps hard, so the cottage sconces, stove and lanterns run at about half their former strength and the cottage no longer blows out at night.

## Compatibility

No server or save changes. All existing Python and browser tests pass, plus new checks for the cel materials and for which meshes get ink.
