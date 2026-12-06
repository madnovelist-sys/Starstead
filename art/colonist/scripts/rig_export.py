"""Give the built colonist a skeleton and export it for the game.

    Blender --background colonist.blend --python rig_export.py -- OUT.glb

The joints are placed from the base mesh's body-part regions (elbow where the forearm
region meets the upper arm, and so on). Skin, shirt and trousers are weighted to the
bones by Blender's bone-heat method; the pieces sewn onto the shirt take the weights of
the shirt under them; boots follow the feet and everything on the head follows the head.
The figure is exported in game units (SCALE per metre) in the pose it was modelled in, arms
out a little; the game lowers the arms and does all the animation itself.
"""
import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

SCALE = 41.0       # game units per metre: puts the eyes where the classic figure's are

# pieces joined into one object each, by what they are
ROLES = {
    "Body": ["Body"],
    "Eyes": ["Eye.L", "Eye.R"],
    "Brows": ["Brow.L", "Brow.R"],
    "Mouth": ["Mouth"],
    "Hair": ["Hair", "Hair lock"],
    "Shirt": ["Shirt", "Collar", "Cuff", "Placket", "Button", "Pocket", "Undershirt"],
    "Trousers": ["Trousers"],
    "Boots": ["Boot", "Sole", "Lace"],
}
HEAD_PIECES = ("Eye.", "Brow.", "Mouth", "Hair")
SHIRT_PIECES = ("Collar", "Cuff", "Placket", "Button", "Pocket", "Undershirt")
FOOT_PIECES = ("Boot", "Sole", "Lace")


def role_of(name):
    for role, prefixes in ROLES.items():
        if any(name == p or name.startswith(p) for p in prefixes):
            return role
    return None


def face_set_ring(obj, a, b):
    """Vertices where face set `a` meets face set `b`, split by side: {side: centre}."""
    me = obj.data
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    va, vb = set(), set()
    for p in me.polygons:
        if sets[p.index] in a:
            va.update(p.vertices)
        if sets[p.index] in b:
            vb.update(p.vertices)
    co = np.array([me.vertices[i].co[:] for i in va & vb])
    return {side: Vector(co[np.sign(co[:, 0]) == side].mean(axis=0)) for side in (-1, 1)}


def open_rings(obj):
    """Centres of a mesh's open edges, as rings."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    nxt = {}
    for e in bm.edges:
        if e.is_boundary:
            a, b = e.verts
            nxt.setdefault(a, []).append(b)
            nxt.setdefault(b, []).append(a)
    seen, rings = set(), []
    for start in nxt:
        if start in seen:
            continue
        stack, ring = [start], []
        while stack:
            v = stack.pop()
            if v in seen:
                continue
            seen.add(v)
            ring.append(v.co.copy())
            stack += [o for o in nxt[v] if o not in seen]
        if len(ring) > 8:
            rings.append(sum(ring, Vector()) / len(ring))
    bm.free()
    return rings


def landmarks():
    """Joint positions in metres, in Blender space (Z up, the figure facing -Y)."""
    shirt, trousers, body = (bpy.data.objects[n] for n in ("Shirt", "Trousers", "Body"))
    elbow = face_set_ring(shirt, {262}, {263})
    deltoid = face_set_ring(shirt, {260}, {263})
    knee = face_set_ring(trousers, {256}, {257})
    co = np.array([v.co[:] for v in body.data.vertices])
    wrists = [c for c in open_rings(body) if c.z < 1.2]
    marks = {}
    for side in (-1, 1):
        s = "L" if side > 0 else "R"
        wrist = next(c for c in wrists if math.copysign(1, c.x) == side)
        hand = co[(np.sign(co[:, 0]) == side) & (co[:, 2] < 1.0)]
        along = (wrist - elbow[side]).normalized()
        tip = Vector(hand[np.argmax((hand - np.array(wrist)) @ np.array(along))])
        # the ball of the shoulder sits a little above and inside where the deltoid region ends
        shoulder = deltoid[side] + Vector((-side * 0.016, 0.0, 0.026))
        boot = np.array([v.co[:] for v in bpy.data.objects[f"Boot {s}"].data.vertices])
        ankle = Vector(boot[np.abs(boot[:, 2] - 0.10) < 0.012].mean(axis=0))
        ankle.z = 0.085
        toe = Vector((ankle.x, boot[:, 1].min() + 0.03, 0.03))
        marks[s] = dict(shoulder=shoulder, elbow=elbow[side], wrist=wrist, tip=tip,
                        hip=Vector((side * 0.085, -0.005, 0.87)), knee=knee[side] + Vector((0, -0.004, 0)),
                        ankle=ankle, toe=toe)
    sco = np.array([v.co[:] for o in (shirt, trousers) for v in o.data.vertices])

    def spine_y(z):
        band = sco[(np.abs(sco[:, 2] - z) < 0.03) & (np.abs(sco[:, 0]) < 0.1)]
        return float(band[:, 1].mean()) + 0.012
    marks["spine"] = [Vector((0, spine_y(z), z)) for z in (0.87, 1.0, 1.17, 1.40)]
    marks["neck_top"] = Vector((0, marks["spine"][-1].y - 0.012, 1.49))
    marks["head_top"] = Vector((0, marks["neck_top"].y, 1.78))
    return marks


def build_armature(marks):
    arm_data = bpy.data.armatures.new("Colonist rig")
    arm = bpy.data.objects.new("Colonist rig", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def bone(name, head, tail, parent=None):
        b = eb.new(name)
        b.head, b.tail = head, tail
        if parent:
            b.parent = eb[parent]
        return b

    hips, spine, chest, neck_base = marks["spine"]
    bone("Hips", hips, spine)
    bone("Spine", spine, chest, "Hips")
    bone("Chest", chest, neck_base, "Spine")
    bone("Neck", neck_base, marks["neck_top"], "Chest")
    bone("Head", marks["neck_top"], marks["head_top"], "Neck")
    for s in ("L", "R"):
        m = marks[s]
        side = 1 if s == "L" else -1
        bone(f"Shoulder_{s}", neck_base + Vector((side * 0.03, 0, -0.02)), m["shoulder"], "Chest")
        bone(f"UpperArm_{s}", m["shoulder"], m["elbow"], f"Shoulder_{s}")
        bone(f"Forearm_{s}", m["elbow"], m["wrist"], f"UpperArm_{s}")
        bone(f"Hand_{s}", m["wrist"], m["tip"], f"Forearm_{s}")
        bone(f"Thigh_{s}", m["hip"], m["knee"], "Hips")
        bone(f"Shin_{s}", m["knee"], m["ankle"], f"Thigh_{s}")
        bone(f"Foot_{s}", m["ankle"], m["toe"], f"Shin_{s}")
    for b in eb:
        b.roll = 0
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def select_only(*objs, active=None):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def bone_heat(obj, arm):
    select_only(obj, arm, active=arm)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    # keep the weights, drop the parenting for now: the garments get their thickness first
    for m in [m for m in obj.modifiers if m.type == "ARMATURE"]:
        obj.modifiers.remove(m)
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world
    unweighted = sum(1 for v in obj.data.vertices if not any(g.weight > 0 for g in v.groups))
    print(f"  bone heat {obj.name}: {len(obj.vertex_groups)} groups, {unweighted} unweighted vertices")
    return unweighted


def weights_of(obj):
    names = {g.index: g.name for g in obj.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups if g.weight > 0} for v in obj.data.vertices]


def assign(obj, per_vertex):
    groups = {}
    for i, ws in enumerate(per_vertex):
        for name, w in ws.items():
            if name not in groups:
                groups[name] = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
            groups[name].add([i], w, "REPLACE")


def copy_nearest(src, dst):
    """Give every vertex of `dst` the weights of the nearest vertex of `src` (world space)."""
    tree = KDTree(len(src.data.vertices))
    for v in src.data.vertices:
        tree.insert(src.matrix_world @ v.co, v.index)
    tree.balance()
    ws = weights_of(src)
    assign(dst, [ws[tree.find(dst.matrix_world @ v.co)[1]] for v in dst.data.vertices])


def fix_unweighted(obj):
    """Any vertex bone heat missed takes the weights of its nearest weighted neighbour."""
    ws = weights_of(obj)
    missing = [i for i, w in enumerate(ws) if not w]
    if not missing:
        return
    good = [i for i, w in enumerate(ws) if w]
    tree = KDTree(len(good))
    for i in good:
        tree.insert(obj.data.vertices[i].co, i)
    tree.balance()
    assign(obj, [ws[tree.find(obj.data.vertices[i].co)[1]] if i in set(missing) else {} for i in range(len(ws))])
    print(f"  filled {len(missing)} vertices of {obj.name}")


def gltf_dir(v):
    """A Blender direction in glTF's axes (Y up, the figure facing +Z)."""
    v = Vector(v).normalized()
    return [round(v.x, 5), round(v.z, 5), round(-v.y, 5)]


def record_hands(body, arm):
    """Note on the rig which way each hand points and the normal of its flat, so the game can
    let the hands hang straight with the palms to the legs."""
    for s in ("L", "R"):
        group = body.vertex_groups[f"Hand_{s}"].index
        pts = np.array([v.co[:] for v in body.data.vertices
                        if any(g.group == group and g.weight > 0.6 for g in v.groups)])
        centre = pts.mean(axis=0)
        wrist = arm.data.bones[f"Hand_{s}"].head_local
        normal = np.linalg.svd(pts - centre)[2][2]
        arm[f"hand_{s}"] = gltf_dir(Vector(centre) - wrist) + gltf_dir(normal)
        print(f"  hand {s}: points {len(pts)}, axis and normal {arm[f'hand_{s}'][:]}")


def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


FACE_ROLES = ("Body", "Eyes", "Brows", "Mouth", "Hair")


def add_face_shapes(joined):
    """One shape key per face slider on the Me page, at the slider's top (100). The game sets
    each key between -1 (slider at 0) and +1, so 50 is the face as modelled. Every piece of the
    head follows the same displacement, so the brows, mouth and hair stay on the skin and the
    eyeballs stay in their lids."""
    body = joined["Body"]
    co = lambda o: np.array([v.co[:] for v in o.data.vertices]) / SCALE        # metres
    eyes = co(joined["Eyes"])
    eye = {side: eyes[np.sign(eyes[:, 0]) == side].mean(axis=0) for side in (-1, 1)}
    eye_z = eye[1][2]
    front = {side: np.array([c[0], eyes[:, 1].min() + 0.006, c[2]]) for side, c in eye.items()}
    sets = np.zeros(len(body.data.polygons), dtype=np.int32)
    body.data.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    bco = co(body)
    nose = sorted({v for p in body.data.polygons if sets[p.index] == 45 for v in p.vertices})
    tip = bco[nose][np.argmin(bco[nose][:, 1])]
    print(f"  face landmarks: eyes at z {eye_z:.3f}, nose tip {tip.round(3)}")

    def gauss(p, centre, sx, sy, sz):
        d = p - centre
        return np.exp(-(d[:, 0] ** 2 / (2 * sx * sx) + d[:, 1] ** 2 / (2 * sy * sy) + d[:, 2] ** 2 / (2 * sz * sz)))

    def field(name, p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = np.zeros_like(p)
        above_neck = smoothstep(z, 1.44, 1.50)
        if name == "face_width":                # the whole head 12% wider
            d[:, 0] = 0.12 * x * smoothstep(z, 1.47, 1.53)
        elif name == "face_length":             # 7% taller, from the chin up
            d[:, 2] = 0.07 * (z - 1.48) * above_neck
        elif name == "jaw":                     # the lower face widens or narrows
            d[:, 0] = 0.16 * x * smoothstep(eye_z - z, 0.017, 0.115) * above_neck
        elif name == "nose":                    # a bigger, prouder nose
            g = gauss(p, tip, 0.014, 0.014, 0.016)
            d[:, 0] = 0.12 * (x - tip[0]) * g
            d[:, 1] = -0.006 * g
        elif name == "eyes":                    # eyes set wider apart, the lids with them
            side = np.sign(x)
            g = sum(gauss(p, front[s], 0.024, 0.03, 0.024) * (side == s) for s in (-1, 1))
            d[:, 0] = side * 0.006 * g * smoothstep(np.abs(x), 0.0, 0.02)
        elif name == "brow_height":             # the brow ridge and brows lift
            g = np.exp(-((z - (eye_z + 0.042)) ** 2) / (2 * 0.014 ** 2))
            d[:, 2] = 0.005 * g * (1 - smoothstep(np.abs(x), 0.06, 0.085)) * smoothstep(-y, 0.03, 0.07)
        return d

    for role in FACE_ROLES:
        obj = joined[role]
        p = co(obj)
        obj.shape_key_add(name="Basis", from_mix=False)
        for name in ("face_width", "face_length", "jaw", "nose", "eyes", "brow_height"):
            d = field(name, p)
            if np.abs(d).max() < 1e-4:          # under a tenth of a millimetre: not worth a key
                continue
            key = obj.shape_key_add(name=name, from_mix=False)
            key.data.foreach_set("co", ((p + d) * SCALE).ravel())
        print(f"  {role}: face shapes {[k.name for k in obj.data.shape_keys.key_blocks][1:]}")


def apply_modifiers(obj):
    for m in list(obj.modifiers):
        with bpy.context.temp_override(object=obj, active_object=obj):
            bpy.ops.object.modifier_apply(modifier=m.name)


def main(out):
    for o in bpy.data.objects:
        o.animation_data_clear()
    for eye in [o for o in bpy.data.objects if o.parent]:
        world = eye.matrix_world.copy()
        eye.parent = None
        eye.matrix_world = world
    marks = landmarks()
    for k, v in marks.items():
        print(" ", k, v)
    arm = build_armature(marks)
    # thinner boots: the metaball surface is far denser than the game needs
    for s in ("L", "R"):
        dec = bpy.data.objects[f"Boot {s}"].modifiers.new("Lighter", "DECIMATE")
        dec.ratio = 0.3
    for name in ("Body", "Shirt", "Trousers"):
        bone_heat(bpy.data.objects[name], arm)
        fix_unweighted(bpy.data.objects[name])
    record_hands(bpy.data.objects["Body"], arm)
    shirt = bpy.data.objects["Shirt"]
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        if o.name not in ("Shirt", "Trousers", "Body"):
            apply_modifiers(o)
        if o.name.startswith(SHIRT_PIECES):
            copy_nearest(shirt, o)
        elif o.name.startswith(HEAD_PIECES):
            assign(o, [{"Head": 1.0}] * len(o.data.vertices))
        elif o.name.startswith(FOOT_PIECES):
            side = "L" if (o.matrix_world @ o.data.vertices[0].co).x > 0 else "R"
            # the boot's shaft bends with the shin above the ankle, so it stays inside the trouser leg
            # when the foot stays flat and the shin leans
            ankle = arm.data.bones[f"Foot_{side}"].head_local.z
            ws = []
            for v in o.data.vertices:
                up = float(smoothstep((o.matrix_world @ v.co).z, ankle + 0.015, ankle + 0.085))
                ws.append({f"Foot_{side}": 1.0 - up, f"Shin_{side}": up} if up > 0 else {f"Foot_{side}": 1.0})
            assign(o, ws)
    for name in ("Shirt", "Trousers", "Body"):
        apply_modifiers(bpy.data.objects[name])
    # one object per role
    joined = {}
    for role in ROLES:
        parts = [o for o in bpy.data.objects if o.type == "MESH" and role_of(o.name) == role]
        main_part = next((o for o in parts if o.name == role), parts[0])
        select_only(*parts, active=main_part)
        if len(parts) > 1:
            bpy.ops.object.join()
        main_part.name = role
        main_part.data.name = role
        joined[role] = main_part
    leftovers = [o.name for o in bpy.data.objects if o.type == "MESH" and o.name not in ROLES]
    assert not leftovers, leftovers
    # into game units
    for o in [*joined.values(), arm]:
        o.location = o.location * SCALE
        o.scale = o.scale * SCALE          # the eyes carry the head's 0.88 in their own scale
        select_only(o)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    add_face_shapes(joined)
    for o in joined.values():
        o.parent = arm
        mod = o.modifiers.new("Skeleton", "ARMATURE")
        mod.object = arm
        for poly in o.data.polygons:
            poly.use_smooth = True
    for o in [o for o in bpy.data.objects if o.type not in ("MESH", "ARMATURE")]:
        bpy.data.objects.remove(o)
    # the base mesh's own production notes ride along as custom properties: leave them behind
    for block in [*joined.values(), *(o.data for o in joined.values()), *bpy.data.materials, *bpy.data.scenes]:
        for k in list(block.keys()):
            del block[k]
        system = block.bl_system_properties_get() if hasattr(block, "bl_system_properties_get") else None
        for k in list(system.keys()) if system else []:
            del system[k]
    tris = 0
    for o in joined.values():
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
        print(f"  {o.name:10s} {len(o.data.vertices):6d} verts {len(o.data.loop_triangles):6d} tris  materials {[m.name for m in o.data.materials]}")
    print("  total tris", tris)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=False, export_apply=False,
        export_skins=True, export_animations=False, export_morph=True, export_morph_normal=True,
        export_texcoords=False, export_normals=True, export_materials="EXPORT",
        export_yup=True, export_cameras=False, export_lights=False, export_extras=True,
    )
    bpy.ops.wm.save_as_mainfile(filepath=out.replace(".glb", "-rigged.blend"), compress=True)
    print("EXPORTED", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0])
