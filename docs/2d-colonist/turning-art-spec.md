# Turning art for the 2D colonist: spec for Gemini

Written December 2026, after alpha 63. The picture `turning-art-reference.png` (same folder) goes with it: section 1 shows the turnaround and the gaps, section 2 shows how each piece is marked.

## What's wrong now

Only two views of the colonist are painted: front three-quarter (the `_SE` pieces) and back three-quarter (the `_NW` pieces). Both face the viewer's left. The game mirrors them to face right, which gives four views. That causes three problems:

- **A turn is a jump.** Turning from facing left to facing right swaps one drawing for its mirror image in a single frame. The head, the hair parting and the light all jump.
- **Walking straight up or down the screen** is drawn as a three-quarter view, because there's no straight-on drawing. Alpha 63 holds whichever three-quarter view the colonist was already in, which stops the flicker, but the colonist still walks down the screen looking off to one side.
- **Head turns** can only jump to a mirrored view. There's no drawing for a head looking straight at the viewer or to the side.

## What to paint

Paint three new views. Each new view has a full set of the pieces listed below. With the two views we already have, this makes a turnaround of eight directions. The game mirrors the profile and the two three-quarter views for facing right.

| View | Suffix | Facing | Mirrored by the game? |
|---|---|---|---|
| Front (new) | `_S` | straight at the viewer | never (symmetrical) |
| Front three-quarter (have) | `_SE` | toward the viewer and to the viewer's left | yes, for facing right |
| Profile (new) | `_E` | to the viewer's left, side on | yes, for facing right |
| Back three-quarter (have) | `_NW` | away from the viewer and to the viewer's left | yes, for facing right |
| Back (new) | `_N` | straight away from the viewer | never (symmetrical) |

The suffixes are only names. The existing back pieces are called `_NW`, but the game draws them without mirroring when the colonist faces away to the left. **Every painted picture faces the viewer's left or faces straight on.** Facing right always comes from mirroring, so keep the pieces mirror-safe: no lettering, and nothing that only makes sense on one side.

Once the new views are in, a turn will step through them in order, one drawing at a time. For example, turning from walking down the screen to walking up it will go front, front three-quarter, profile, back three-quarter, back. While the colonist walks the legs keep their stride and the pelvis and boots change view with the torso. The head will turn one view ahead of the body, so the head leads the turn. No extra in-between drawings are needed for this. The five views are the in-betweens.

### Priorities

1. **Front (`_S`) and back (`_N`)**, every piece. This fixes walking up and down the screen and turns that pass through front or back.
2. **Profile (`_E`)**, every piece. This fixes walking across the screen and turns through the side.
3. **Later, only if asked:** extra head-only views halfway between the five, for smoother glances while standing.

The game will fall back to the three-quarter views for any look whose pieces aren't all there yet. A partial delivery won't break anything, but a view will only be used when it's complete for that look.

## Pieces in each new view

Look options (same as today): two body types; four face shapes (classic, angular, soft, broad); twelve hairstyles plus shaved (bald has no piece); three ear shapes; six eyebrow shapes; five kinds of facial hair; three kinds of glasses; three tops (field jacket, work vest, overshirt); the Wayfarer hat; the scarf; lace-up and riding boots.

| Piece | Front `_S` | Profile `_E` | Back `_N` | Notes |
|---|---|---|---|---|
| Head `head_<body>_<face>_<view>` | 8 | 8 | 2 (`head_<body>_N`) | Bald, with no ears, no eyebrows and no hair painted on. Neck painted down to where the collar covers it, with a soft end and no outline across it. |
| Ears `ear_<shape>_<view>` | 3 | 3 | 3 | Front and back show two ears. Paint the colonist's own left ear; the game mirrors it for the other. |
| Eyebrows `browL_<shape>_<view>`, `browR_…` | 6 + 6 | 6 (near brow only, as `browR_`) | none | Hair colour is applied by the game. Paint them in a mid hair tone. |
| Hair, front layer `hair_<style>_front_<view>` | 13 | 13 | n/a | Everything in front of the face and head. |
| Hair, rear layer `hair_<style>_rear_<view>` | 13 | 13 | n/a | Everything behind the head and shoulders. |
| Hair, back view `hair_<style>_N` | n/a | n/a | 13 | One piece, like today's `_NW`. |
| Facial hair `beard_<kind>_<view>` | 5 | 5 | none | full-beard, short-beard, goatee, stubble, mustache. Stubble should read as stubble, not a flat smear. |
| Glasses `glasses_<kind>_<view>` | 3 | 3 | none | round, horn, halfrim. See "Glasses" below. |
| Torso `torso_<body>_<top>_<view>` | 6 | 6 | 6 | Each with a `_mask` twin. See "Torsos and masks". |
| Collar `collar_<body>_<top>_<view>` | 6 | 6 | none | Each with a `_mask` twin. The collar is drawn over the head's neck. |
| Pelvis `pelvis_<view>` | 1 | 1 | 1 | |
| Scarf `scarf_<view>` | 1 | 1 | 1 | Night blue, wrapped snug over the collar. |
| Hat `hat_wayfarer_<view>` | 1 | 1 | 1 | |
| Riding boot `boot_riding_<view>` | 1 | 1 | 1 | The lace-up boot already has front and side pieces. |

The arms, hands, thighs and shins are shared by every view and drawn as bones between joints. They need no new pieces for priorities 1 and 2. If a sleeve or trouser leg reads wrong against the new torsos, say so and paint a variant with the same marks.

## How each piece is marked

Every picture comes with a manifest entry. All marks are in the picture's own pixels. `p` is measured from the picture's top-left corner, and every other mark is measured from `p` (x to the right, y down). Section 2 of the reference picture shows each mark on a real piece.

- **Every piece:** `p`, the point the piece hangs from.
- **Heads:** `p` is at the base of the neck, where the head sits on the torso's `neck` socket.
  - `irisL` and `irisR` are `[x, y, radius, lid top, lid bottom]`.
  - `eyeL` and `eyeR` are on the upper lash line.
  - `mouthLine` is 3 points along the parting of the lips.
  - Front and back heads have `earL` and `earR`, named by the colonist's own sides. The profile and three-quarter heads have one `ear`. Each ear point is where an ear piece's `p` goes.
  - The profile head has one eye (`irisR`, `eyeR`) and a two-point `mouthLine`.
  - The back head has only its ear points.
- **Torsos:** `p` is at the waist.
  - `neck` is where the head's `p` goes.
  - `shNear` and `shFar` are the shoulder joints, where each upper arm's `p` goes. `shNear` is always the colonist's own left shoulder: that's the arm that holds tools, and in the existing views it's the shoulder nearer the viewer. In the front view it's on the viewer's right; in the back view it's on the viewer's left.
  - In the profile, give `shFar` where the hidden arm would join.
- **Glasses:** `p` is the same point as the head's `p`, because glasses are drawn at the head's anchor. Give `lensL` and `lensR` at the middle of each lens. The profile has `lensR` only.
- **Bones (only if you add limb variants):**
  - `p` and `end` are at the middles of the two joints: shoulder to elbow, elbow to wrist, hip to knee, knee to ankle.
  - A hand's `p` is the middle of its wrist, on the top edge of the picture.

Face marks (eyes, irises, lenses, brows) are named by the viewer's left and right, as they are today.

## Scale and alignment

Paint at the same pixel scale as the existing pieces, so a figure is the same size in every view. Keep these heights the same in every view:

| Measurement | Him | Her |
|---|---|---|
| Iris above the head's `p` | about 84 px | about 84 px |
| Torso's `neck` socket above its `p` | 144 px | 136 px |
| Shoulder joints above the torso's `p` | about 121 px | about 116 px |

The eye line, shoulder line and waist must stay level through a turn. The quickest way to check is a turnaround strip: one full figure in all five painted views, side by side at the same scale. Please send one strip each for him and her.

Light comes from the upper left, as in the existing pieces, with the same cel bands, ink line weight and plum-brown line colour.

## Lessons from the current pieces

Each of these was fixed in code or by repainting during alphas 60–63. Please get them right in the new art.

- **Clean edges.** No pale fringe or white halo round any piece. Edge pixels should be the colour of the paint next to them, only more transparent. Pale fringes show as light outlines on the forearms, hips and knees.
- **Open joints.** Where two pieces meet (forearm to hand, sleeve to forearm, neck to collar, thigh to shin), the end of the piece underneath has no outline across it, and it fades or narrows so it never shows past the piece on top. A painted end cap on a forearm shows as a pale notch at the wrist.
- **Matching widths at joints.** A forearm's end is as wide as the wrist of the hand that hangs from it. A trouser leg's end is as wide as the top of the boot.
- **Pivots at joint centres.** The marks go at the middle of a joint, not at its edge. A hand pinned at the side of its wrist hangs off the arm.
- **Real openings.** A vest's armholes and a jacket's cuffs are open. The arm is drawn underneath and shows through. Paint armhole trim on the torso, not on the sleeve.
- **Glasses fitted to the faces.** Paint the lenses as far apart as the painted eyes, and level with them in that view. Today's three-quarter glasses have their lenses about 6 px closer together than the eyes, with the near lens painted 6 px lower than the far one. The game now moves each lens onto its eye, but a pair painted to fit needs no stretching. The temple arm ends just above the ear.
- **Nothing extra painted on the heads.** No ears, brows, hair, stubble or makeup on a head. They are separate pieces, and the sliders and colours depend on that.
- **Masks match their piece exactly.** A mask is white where the chosen garment colour goes and transparent everywhere else. It has the same size and `p` as its piece. It covers the cloth only, not the cream tee, the belt, buttons, buckles or skin.
- **Dark skins.** Eye whites and lower lids must not glare pale on the darkest skin tones. Keep the whites a mid value, not paper white.

## What to send

- One PNG per piece, trimmed to the paint with 2–4 px of transparent margin, named as above, in a folder per view (`S/`, `E/`, `N/`).
- `pieces.json`: one entry per piece with its marks, as described above.
- The turnaround strips, him and her.

Please don't send atlases, game code, the manifest file, saves or launcher scripts. Claude packs the pieces into the atlases, adds the manifest entries and wires up the turning in the game, then reviews the result in the game against this list.
