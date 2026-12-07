"""Render every hairstyle on a built colonist, for review: head and shoulders from the front
three-quarter and the back three-quarter, in the game's cel paint and ink (lookdev.py).

    Blender --background colonist.blend --python hair_sheet.py -- OUT.png

Styles are laid out in the game's order (hair_styles.STYLES), two tiles each, three styles to a row,
then bald (no hair at all).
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

TW, TH = 300, 340


def style_of(name):
    return name.split()[1] if name.startswith("Hair ") else None


def main(out):
    scene = bpy.context.scene
    meshes = [o for o in scene.objects if o.type == "MESH"]
    L.paint_cel(meshes)
    L.setup_world(scene)
    eye = bpy.data.objects["Eye.L"].matrix_world.translation
    present = [s for s in STYLES if any(style_of(o.name) == s for o in meshes)] + ["bald"]
    target = Vector((0, 0, eye.z - 0.075))
    tmp = out.rsplit(".", 1)[0]
    tiles = []
    for style in present:
        for o in meshes:
            st = style_of(o.name)
            if st is not None:                  # (other pieces keep their own: the spare brow shapes stay hidden)
                o.hide_render = st != style
        for label, yaw in (("front", math.radians(28)), ("back", math.radians(152))):
            cam = L.camera(scene, f"Hair {label}", yaw, 0.12, target, 0.56)
            L.light_from(scene, yaw)
            tiles.append(L.render(scene, cam, f"{tmp}-{style}-{label}.png", TW, TH, line=1.5))
            os.remove(f"{tmp}-{style}-{label}.png")
    cols = 6
    rows = math.ceil(len(tiles) / cols)
    sheet = np.ones((rows * (TH + 10) + 10, cols * (TW + 10) + 10 + 20, 4), dtype=np.float32)
    sheet[..., :3] = L.PAPER
    for i, tile in enumerate(tiles):
        r, c = divmod(i, cols)
        r = rows - 1 - r                    # Blender image rows run bottom-up
        x = 10 + c * (TW + 10) + (c // 2) * 10   # a wider gap between styles than between a style's two views
        y = 10 + r * (TH + 10)
        sheet[y:y + TH, x:x + TW] = tile
    img = bpy.data.images.new("hair sheet", sheet.shape[1], sheet.shape[0], alpha=True)
    img.pixels = sheet.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()
    print("HAIR SHEET", out, "styles:", ", ".join(present))


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1])
