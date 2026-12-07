"""Render the outfit pieces on a colonist, for review: the shirt-jacket, the work vest, the scarf
and the hat, from the front three-quarter and the back three-quarter and at the size they appear
in play, then the hat over every hairstyle. In the game's cel paint and ink (lookdev.py).

    Blender --background colonist-rigged.blend --python outfit_sheet.py -- OUT.png [JACKET]

Use the rigged file the export saves next to the .glb: it has the hairstyles' "hat" and "scarf"
shapes that fit the hair to the hat and scarf. (A built file shows the pieces without them.)
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lookdev as L  # noqa: E402
from hair_styles import STYLES  # noqa: E402

CREAM = "#d8cab0"          # the shirt under a vest (drawn_colonist.js)
TW, TH = 330, 560


def hex_linear(h):
    h = h.lstrip("#")
    return tuple(L.srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def darker(h, k):
    h = h.lstrip("#")
    return "#" + "".join(f"{round(int(h[i:i + 2], 16) * k):02x}" for i in (0, 2, 4))


def piece(name):
    """What a mesh is: ("hair", style), ("vest",), ("hat",), ("scarf",) or ("body",)."""
    if name.startswith(("Hair_", "Hair ")):
        return ("hair", name[5:].split(" ")[0] if name[4] == "_" else name.split()[1])
    for kind in ("Vest", "Hat", "Scarf"):
        if name == kind or name.startswith(kind + " "):
            return (kind.lower(),)
    return ("body",)


def set_colour(mat, colour):
    for node in mat.node_tree.nodes:
        if node.type == "MIX":
            next(i for i in node.inputs if i.name == "A" and i.type == "RGBA").default_value = colour
        if node.type == "EMISSION":
            node.inputs["Color"].default_value = colour


def main(out, jacket="#c9764a"):
    scene = bpy.context.scene
    arm = next((o for o in scene.objects if o.type == "ARMATURE"), None)
    meshes = [o for o in scene.objects if o.type == "MESH"]
    if arm:            # the export's file is in game units: bring it back to metres
        lo, hi = L.character_bounds(meshes)
        arm.scale = [1.75 / (hi.z - lo.z)] * 3
        bpy.context.view_layer.update()
    L.paint_cel(meshes)
    L.setup_world(scene)
    cels = {m.name[:-6]: m for m in bpy.data.materials if m.name.endswith(" (cel)")}
    trim = darker(jacket, 0.84)

    def dress(top="field-jacket", cosmetic="", style="short"):
        vest = top == "work-vest"
        for name, colour in (("Shirt", jacket), ("Trim", trim), ("Sleeves", CREAM if vest else jacket),
                             ("Collar", CREAM if vest else jacket), ("Cuff", darker(CREAM, 0.86) if vest else trim)):
            if name in cels:
                set_colour(cels[name], hex_linear(colour))
        for o in meshes:
            kind = piece(o.name)
            o.hide_render = {"hair": kind[-1] != style, "vest": not vest, "hat": cosmetic != "hat",
                             "scarf": cosmetic != "scarf"}.get(kind[0], False)
            keys = o.data.shape_keys
            if keys:
                for k in keys.key_blocks:
                    if k.name in ("hat", "scarf"):
                        k.value = 1.0 if k.name == cosmetic else 0.0
                    elif k.name != "Basis":
                        k.value = 0.0

    lo, hi = L.character_bounds([o for o in meshes if piece(o.name)[0] == "body"])
    height = hi.z - lo.z
    mid = (lo + hi) / 2
    body = Vector((mid.x, mid.y, lo.z + height * 0.5))
    head = Vector((mid.x, mid.y, lo.z + height * 0.88))
    tmp = out.rsplit(".", 1)[0]

    def shot(name, yaw, pitch, target, scale, w, h, line):
        cam = L.camera(scene, f"Outfit {name}", yaw, pitch, target, scale)
        L.light_from(scene, yaw)
        tile = L.render(scene, cam, f"{tmp}-{name}.png", w, h, line=line)
        os.remove(f"{tmp}-{name}.png")
        return tile

    looks = [("jacket", dict()), ("vest", dict(top="work-vest")), ("scarf", dict(cosmetic="scarf", style="long")),
             ("hat", dict(cosmetic="hat"))]
    rows = []
    for label, look in looks:
        dress(**look)
        row = [shot(f"{label}-front", math.radians(30), 0.05, body, height * 1.1, TW, TH, 1.6),
               shot(f"{label}-back", math.radians(150), 0.05, body, height * 1.1, TW, TH, 1.6)]
        game = shot(f"{label}-game", math.radians(30), L.PITCH, body, height * 1.5, 100, 150, 1.0)
        game = np.repeat(np.repeat(game, 2, axis=0), 2, axis=1)
        row.append(game)
        rows.append(row)
    # the hat over every hairstyle, head and shoulders
    hats = []
    for style in STYLES + ["bald"]:
        dress(cosmetic="hat", style=style)
        hats.append(shot(f"hat-{style}", math.radians(30), 0.25, head, height * 0.33, 220, 240, 1.4))
        hats.append(shot(f"hat-{style}-back", math.radians(160), 0.25, head, height * 0.33, 220, 240, 1.4))
    # lay out: the four looks across, two views and the game size each; the hats below, 8 a row
    gap = 10
    look_w = 2 * TW + 200 + 3 * gap
    hat_cols = 8
    hat_rows = math.ceil(len(hats) / hat_cols)
    W = max(len(rows) * (look_w + gap), hat_cols * (220 + gap) + gap)
    Hh = TH + 2 * gap + hat_rows * (240 + gap) + gap
    sheet = np.ones((Hh, W, 4), dtype=np.float32)
    sheet[..., :3] = L.PAPER
    top = Hh - gap - TH                      # Blender image rows run bottom-up
    for r, row in enumerate(rows):
        x = gap + r * (look_w + gap)
        for k, tile in enumerate(row):
            h, w = tile.shape[:2]
            sheet[top + TH - h:top + TH, x:x + w] = tile
            x += w + gap
    for i, tile in enumerate(hats):
        r, c = divmod(i, hat_cols)
        y = top - gap - (r + 1) * (240 + gap)
        x = gap + c * (220 + gap)
        sheet[y:y + 240, x:x + 220] = tile
    img = bpy.data.images.new("outfit sheet", W, Hh, alpha=True)
    img.pixels = sheet.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()
    print("OUTFIT SHEET", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0], *(argv[1:2]))
