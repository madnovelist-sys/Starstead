"""Pull one body out of Blender Studio's Human Base Meshes bundle (CC0) into its own file.

    Blender --background human_base_meshes_bundle.blend --python extract_base.py -- OUT.blend [male|female]

Keeps the stylized body and its eyes, stands it at the origin facing -Y, and saves it.
"""
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out = argv[0]
sex = argv[1] if len(argv) > 1 else "male"
body_name = f"GEO-body_{sex}_stylized"
keep = {body_name, f"{body_name}.eye.L", f"{body_name}.eye.R"}

for obj in list(bpy.data.objects):
    if obj.name not in keep:
        bpy.data.objects.remove(obj, do_unlink=True)
for coll in list(bpy.data.collections):
    bpy.data.collections.remove(coll)
scene = bpy.context.scene
for obj in bpy.data.objects:
    if obj.name not in scene.collection.objects:
        scene.collection.objects.link(obj)

body = bpy.data.objects[body_name]
body.name = "Body"
body.location.x = 0
for eye in body.children:
    eye.name = "Eye.L" if eye.name.endswith(".L") else "Eye.R"
bpy.ops.outliner.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
print("EXTRACTED", out, len(body.data.vertices), "vertices,", tuple(round(d, 3) for d in body.dimensions))
