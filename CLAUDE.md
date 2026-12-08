# Starstead: notes for Claude Code

Starstead is a family game. Real household chores, set and approved in the app, gate play time in a shared sci-fi homestead. Everyone in the house plays in the same world from their own device on the home Wi-Fi.

## Working with Pete

- Pete designs the game and directs the work. He doesn't write code, so explain changes in plain language: what he'll see, how to try it, and what's still rough. Skip code walkthroughs unless he asks for one.
- He tests by playing (double-click `Start Starstead.command`, which opens http://localhost:8766). When a change is visual, take screenshots and check them yourself before you say it's done.
- His design doc and visual-direction notes are outside this repo, in `~/Downloads/starstead_mvp/design/` (`Starstead_Game_Design.md`, `Visual_Direction_v0.9.md`). Read them before any big feature or art change.
- This GitHub repo is public. Keep family names, saves and private notes out of commits.

## The save file is sacred

- `starstead.sqlite3` in the project folder is the family's real save: accounts, PINs, chore history and the world. Never delete it, overwrite it, reset it or commit it (it's in `.gitignore`).
- For testing, use a throwaway save: `python3 server.py --port 8830 --db /tmp/test.sqlite3`. Add `STARSTEAD_DEBUG=1` only when a playtest script needs the `g_debug` action.
- Before a change that touches the save format, copy the save to a dated backup first. New code must load old saves.

## Run and test

```
python3 server.py                                  # the real game, real save, port 8766
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests   # server tests
node --test tests/*.mjs                            # browser-side checks
```

Both suites must pass before anything is committed. The server is stdlib-only Python 3. The client is plain ES modules with three.js r187 vendored in `static/js/vendor`. There's no build step and no npm install.

For screenshots, headless Chrome through Playwright works, with `--use-angle=swiftshader` where there's no GPU. Software rendering is slow (a few frames a second), so give timed actions long waits.

## Versions

- The version string is `VERSION` in `starstead/__init__.py` (currently `1.0-alpha.38`). Bump it for each release Pete will play, and add a short "New in alpha N" paragraph at the top of `README.md`, written for the family, not for developers.
- Releases used to be copied into numbered `Starstead-1.0-alpha.N` folders. Now git is the history: commit on a branch, push, and merge to `main` when Pete is happy with it.
- Keep `Start Starstead.command` executable.

## Code map

`README.md` → "For development" has the full file map. The short version:

- `starstead/`: the server owns everything durable (balances, items, dirt, trust, bonds). All writes go through one lock and one transaction, and rewards credit once through an append-only ledger. `web.py` has the single `/api/act` endpoint. `content.py` holds all authored content.
- `static/js/app.js`: the household app (Today, Family, Chronicle, Me, Manage).
- `static/js/game/`: the game. `game.js` is the engine, `view3d.js` the 3D scenes and camera, `models3d.js` the models, including the colonist (`makeHuman`).

## Art direction: hand-drawn animation

Since December 2026 the look is hand-drawn animation, inspired by The Banner Saga, Avatar: The Last Airbender and Scavengers Reign: flat cel colour, hard-edged shadow shapes, and brushy plum-brown ink lines on a paper and gouache finish. It used to be an isometric miniature diorama, so some older code and docs still say "diorama" or "miniature".

How the look is made (`static/js/game/ink.js`):
- `CelMaterial` is a three-step toon ramp used for every model.
- `InkPass` renders a second normal-and-depth pass and draws silhouettes, creases and folds in screen space. The noise is pinned to the world so lines don't crawl. Lines fade with distance, and there's a paper and gouache finish on top.
- A mesh gets ink only if it's inkable. Set `userData.noInk = true` to skip one. `depthScale` adjusts line thresholds for views at a different scale, such as the avatar preview.
- `drawn.js` has the billboard grass tufts and the painted ground wash.

The colonist (alphas 16 and 17, then 34–38, modelled in Blender):
- The colonist is modelled in Blender from Blender Studio's CC0 stylized base bodies, male and female. `art/colonist/scripts/build_colonist.py` builds either body (`body_profile.py` holds what differs between them), `hair_styles.py` models the twelve hairstyles on it (bald is the thirteenth choice: no hair at all), and `rig_export.py` adds the skeleton and the face and body shape keys, then exports `static/art/colonist/colonist.glb` and `colonist-female.glb` in game units (41 per metre for him, eyes where the classic figure's are). `lookdev.py` and `hair_sheet.py` render review sheets. The `.blend` working files are in `art/colonist/work/`, which git ignores.
- Hairstyles follow Pete's reference sheets: strand locks with pointed tips laid over a thin cap, long hair as a sheet with locks over it, curls as clusters. Each style is a node `Hair_<style>`; a style with brass (bands, clips) or stubble is a group of meshes under that node, and stubble is coloured from the player's skin and hair. Hair closer than about 3.5 mm to the scalp flickers in play. Pete found the hair too wide around the ears, so at the sides of the head it lies closer and flatter (`Head.hug`, `SIDE_HUG`) and long hair falls just outside the ears (`EAR_ROOM`); fringes end in one even line, not a row of points.
- Outfits (`outfits.py`): the work vest, the Wayfarer hat and the Starlight scarf are pieces in the model (`Vest`, `Hat`, `Scarf`) that the game shows when chosen. The shirt-jacket's sleeves, collar and cuffs are their own materials, painted the shirt's cream under the vest. Every hairstyle has a `hat` shape (hair above the band tucked inside the crown), and a style whose hair reaches the scarf has a `scarf` shape (hair lifted over the wrap), made by the export from `Hat.tuck` and `Scarf.lift`. The scarf wraps snug: it covers the collar and the neck above it, with its inside measured from the neck and collar at each height (`HUG`, `PULL`, `WRAP_UP`); Pete found the first one, a ring round the collar, too loose. `outfit_sheet.py` renders the review sheet from the export's `-rigged.blend`. The patched trousers' knee patches (`Patches`, stitched) and the riding boots' tall shafts (`Riding`, over the lace-up boot's foot, whose `Laces` hide) are pieces too; with riding boots the trousers' `riding` shape (from `Shaft.tuck`) tucks the legs in and gathers them over the boot tops. Her legs are close together and her trouser hems flare in past the middle, so anything per leg goes by the leg a point is joined to, not the side it's on (`side_tree`, `leg_sides`). She is exported at 42.6 game units per metre, not 41: checks on her `-rigged.blend` must divide by that. The overshirt (`Overshirt`) is worn open over a cream tee, and hides the jacket's own collar, placket, buttons and pockets (`Front`). The trail trousers have cargo pockets (`Cargo`) and turned-up cuffs (`Turnup`, hidden in riding boots). Every trouser leg hangs straight below the knee to a level hem just over the boot (`straight_legs`; Pete disliked flared hems), his thighs are slimmed (`THIGH_SLIM`), and the boot soles are thin and flush with the boot (`SOLE`, `SOLE_OUT`; Pete found thicker soles exaggerated). `outfit_sheet.py` has close frames (chest, legs, head, feet, mouth); the modelled arms are out to the sides there, so look at hands in the game or the Me page preview.
- Hands (`hands.py`): the build curls the fingers gently so the hands hang the way resting hands do, and the export adds `grip_L` and `grip_R` shape keys. The game turns on `grip_L` while the left hand holds a tool (the tool slot is on the left arm) and leaves `grip_R` off. The export sets every shape key to 0 in the file and the game zeroes them all when it clones the model: a key left on in the file once curled one hand and not the other.
- Body sliders: Height scales the whole figure; Build, Shoulders and Hips are shape keys, and Shoulders also moves the upper-arm joints.
- Face: the face sliders (Nose width among them) are shape keys made in `rig_export.py`. The build makes every eyebrow shape as its own pair of strips (`BROW_SHAPES`); the export turns each into a `brows_<shape>` shape key on the brows (soft is the brows as modelled), and the game turns on the chosen one; the brows sit `BROW_DROP` lower than first modelled, just above the eye. Eye colour paints the Iris material. Her lips are thinned in the build (`shape_lips`), and the mouth line is laid in the groove between the lips (`groove`, `add_mouth`); Pete asked for thinner, more natural lips.
- Makeup (`colonist_paint.js`, her four choices, each on its own; old saves' single makeup choice is split into parts by `LEGACY_MAKEUP`): on the Blender figure the paint follows features measured from the model (`faceFeatures` in `drawn_colonist.js`): the eyeball and the lids' edges round it, the cheekbone, and the lips column by column from the mouth line (`lipShape`). The eyeliner reaches down over the lid's rim to the eyeball; stopped at the measured lid edge, a band of bare rim showed under it and it read as a crease. The classic figure keeps its painted ovals.
- `drawn_colonist.js` loads the model for the look's gender, clones it per person, colours it from the look and poses it with the same moves as `makeHuman`, joint for joint (it lowers the modelled arms to hang straight first). `makeColonist()` is what `view3d.js` and `avatar_preview.js` call: it shows the classic figure until the model loads, and for a look the model has no pieces for (see `drawnFits`). `?colonist=classic` or `?colonist=drawn` in the address overrides that.

The classic colonist (alpha 14):
- One 3D figure (`makeHuman` in `models3d.js`) is used in the game (`COLONIST_3D = true` in `view3d.js`), on the Me page and in portraits (`avatar_preview.js`).
- Hair is an offset shell that follows the skull (`scalp`, `HAIR` table), plus per-style locks, masses and sweeps (`styleHair`).
- Face shading uses smoothed normals (`smoothFaceNormals`) so the shadow is one clean shape.
- In the game, `setInkDetail(false)` drops ink on the small face features so they don't turn into scribbles at that distance.
- Codex's earlier 2D colonist (`colonist.js`, `IllustratedColonist`) is no longer used in the game. Its tests still pass. Remove it only if Pete agrees.

## History

The project is a rebuild of Pete's earlier MVP. It went through alphas 1–5 (Claude), 8–12 (Codex: farming, cooking, workshop, companion care, illustrated cards) and 13–17 (Claude: the hand-drawn pass, the redrawn colonist, smoother movement for other players and creatures, and the colonist modelled in Blender, then given a female body, twelve hairstyles and bald, body sliders, eye colours, eyebrow shapes and nose width). Codex then made alphas 18–33: painted shading on the colonists, makeup for her and facial hair for him, mouth, lip and ear sliders, a new heel-to-toe walk (`colonist_stride.js`), and running with Shift (the ordinary walk is now the quiet one near wild creatures). Claude made alphas 34–38: the hat, the scarf and the work vest modelled on the Blender colonist, trying on a locked hat or scarf in the Me page preview, a snugger scarf, patched trousers and riding boots, then the overshirt, trail trousers, resting and gripping hands, straight trouser legs, and her makeup as four separate choices that follow the face (alpha 38 also has a small eye-placement change made outside Claude: the irises sit a little farther out). Feature specs and plans are in `docs/superpowers/`. The README's "Not yet" list and the design doc's later phases say what's still to come.
