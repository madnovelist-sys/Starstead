"""Give the built colonist a skeleton and export it for the game.

    Blender --background colonist.blend --python rig_export.py -- OUT.glb

The joints are placed from the base mesh's body-part regions (elbow where the forearm
region meets the upper arm, and so on). Skin, shirt and trousers are weighted to the
bones by Blender's bone-heat method; the pieces sewn onto the shirt take the weights of
the shirt under them; boots follow the feet and everything on the head follows the head.
The figure is exported in game units (SCALE per metre) in the pose it was modelled in, arms
out a little; the game lowers the arms and does all the animation itself.

Either body (male or female) exports the same way: the build notes which body it is and its
landmarks on the scene, and heights tuned on the male go through body_profile's Z() and
built(). Every hairstyle is its own mesh (Hair_<style>); the game shows the chosen one.
Shape keys carry the Me page's face sliders and the body sliders (build, shoulders, hips).
The work vest's pieces, the hat and the scarf are their own meshes too (Vest, Hat, Scarf), and
every hairstyle has a "hat" shape (the hair above the band tucked into the crown) and a "scarf"
shape (hair lifted clear of the scarf), which the game turns on with them (outfits.py).
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from body_profile import BROW_DROP, MALE_MARKS, Profile  # noqa: E402
from hair_styles import STYLES  # noqa: E402
from hands import GRIP, GRIP_THUMB_IN, curl_fingers  # noqa: E402
from outfits import GATHER, Hat, Scarf, riding_shafts  # noqa: E402

B = Profile("male", MALE_MARKS)      # the body being exported; main() sets it from the build
SCALE = 41.0       # game units per metre: puts the eyes where the classic figure's are (him)
HAIR_POINTS = 3000                   # each hairstyle is thinned to about this many vertices,
HAIR_POINTS_FOR = {"Hair_curly": 6000, "Hair_long-curly": 6000, "Hair_coils": 6000}    # but curls lose their shape at that
SHOULDER_SHIFT = 0.028               # metres each shoulder moves out at the slider's top
HIP_SHIFT = 0.024                    # metres each hip moves out at the slider's top

# pieces joined into one object each, by what they are
ROLES = {
    "Body": ["Body"],
    "Eyes": ["Eye.L", "Eye.R"],
    "Brows": ["Brow.L", "Brow.R"],
    "Mouth": ["Mouth"],
    **{f"Hair_{style}": [f"Hair {style} "] for style in STYLES},
    "Shirt": ["Shirt", "Cuff"],
    # the shirt-jacket's front: its band collar, placket, buttons and pockets (hidden under the overshirt)
    "Front": ["Collar", "Placket", "Button", "Pocket", "Undershirt"],
    "Trousers": ["Trousers"],
    "Boots": ["Boot", "Sole"],
    "Laces": ["Lace"],
    "Vest": ["Vest "],
    "Hat": ["Hat "],
    "Scarf": ["Scarf "],
    "Patches": ["Patch "],
    "Riding": ["Riding "],
    "Overshirt": ["Overshirt "],
    "Cargo": ["Cargo "],
    "Turnups": ["Turnup "],
}
HAIR_ROLES = tuple(f"Hair_{style}" for style in STYLES)
HEAD_PIECES = ("Eye.", "Brow.", "Mouth", "Hat ")
SHIRT_PIECES = ("Collar", "Cuff", "Placket", "Button", "Pocket", "Undershirt", "Vest ", "Scarf ", "Overshirt ")
FOOT_PIECES = ("Boot", "Sole", "Lace")
TROUSER_PIECES = ("Patch ", "Cargo ", "Turnup ")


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
    wrists = [c for c in open_rings(body) if c.z < B.Z(1.2)]
    marks = {}
    for side in (-1, 1):
        s = "L" if side > 0 else "R"
        wrist = next(c for c in wrists if math.copysign(1, c.x) == side)
        hand = co[(np.sign(co[:, 0]) == side) & (co[:, 2] < B.Z(1.0))]
        along = (wrist - elbow[side]).normalized()
        tip = Vector(hand[np.argmax((hand - np.array(wrist)) @ np.array(along))])
        # the ball of the shoulder sits a little above and inside where the deltoid region ends
        shoulder = deltoid[side] + Vector((-side * 0.016, 0.0, 0.026))
        boot = np.array([v.co[:] for v in bpy.data.objects[f"Boot {s}"].data.vertices])
        ankle = Vector(boot[np.abs(boot[:, 2] - B.Z(0.10)) < 0.012].mean(axis=0))
        ankle.z = B.Z(0.085)
        toe = Vector((ankle.x, boot[:, 1].min() + 0.03, 0.03))
        marks[s] = dict(shoulder=shoulder, elbow=elbow[side], wrist=wrist, tip=tip,
                        hip=Vector((side * 0.085, -0.005, B.Z(0.87))), knee=knee[side] + Vector((0, -0.004, 0)),
                        ankle=ankle, toe=toe)
    sco = np.array([v.co[:] for o in (shirt, trousers) for v in o.data.vertices])

    def spine_y(z):
        band = sco[(np.abs(sco[:, 2] - z) < 0.03) & (np.abs(sco[:, 0]) < 0.1)]
        return float(band[:, 1].mean()) + 0.012
    marks["spine"] = [Vector((0, spine_y(z), z)) for z in (B.Z(h) for h in (0.87, 1.0, 1.17, 1.40))]
    marks["neck_top"] = Vector((0, marks["spine"][-1].y - 0.012, B.built(1.49)))
    marks["head_top"] = Vector((0, marks["neck_top"].y, B.built(1.78)))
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


def foot_weights(obj, arm):
    """A boot piece's weights: the foot's at the sole, easing to the shin's above the ankle, so
    a boot's shaft stays inside the trouser leg when the foot stays flat and the shin leans."""
    # These pieces are named for the leg they belong to, even if a vertex crosses the centre.
    side = obj.name.split()[1]
    ankle = arm.data.bones[f"Foot_{side}"].head_local.z
    ws = []
    for v in obj.data.vertices:
        up = float(smoothstep((obj.matrix_world @ v.co).z, ankle + 0.015, ankle + 0.085))
        ws.append({f"Foot_{side}": 1.0 - up, f"Shin_{side}": up} if up > 0 else {f"Foot_{side}": 1.0})
    return ws


def leg_sides(obj, co, below):
    """Which leg each vertex of `obj` is on, 1 (the left, +X) or -1, given its positions `co`:
    below the height `below`, where the legs are apart, the leg it's joined to (her trouser hems
    flare in past the middle), and above that the side it's on."""
    n = len(co)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    low = co[:, 2] < below
    for e in obj.data.edges:
        a, b = e.vertices
        if low[a] and low[b]:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[ra] = rb
    roots = np.array([find(i) for i in range(n)])
    side = np.where(co[:, 0] >= 0, 1, -1)
    for r in np.unique(roots[low]):
        members = (roots == r) & low
        side[members] = 1 if co[members, 0].mean() >= 0 else -1
    return side


def legs_apart(shafts):
    """A height (metres) below which the legs are apart: just above the riding boots' reach."""
    return max(max(s.top) for s in shafts.values()) + GATHER + 0.02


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


FACE_ROLES = ("Body", "Eyes", "Brows", "Mouth", "Hat", *HAIR_ROLES)
FACE_SLIDERS = ("face_width", "face_length", "jaw", "nose", "nose_width", "eyes", "brow_height")
MOUTH_SLIDERS = ("mouth_shape", "lip_thickness")
EAR_SLIDERS = ("ear_position", "ear_shape", "ear_size")
BODY_SLIDERS = ("build", "shoulders", "hips")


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
    mouth = co(joined["Mouth"])
    mouth_width = np.abs(mouth[:, 0]).max()
    mouth_y = (mouth[:, 1].min() + mouth[:, 1].max()) / 2
    mouth_z = mouth[np.abs(mouth[:, 0]) < mouth_width * 0.25, 2].mean()
    ear_indices = sorted({v for p in body.data.polygons if sets[p.index] == 29 for v in p.vertices})
    ear = bco[ear_indices]
    ear = ear[ear[:, 0] > 0]
    ear_min, ear_max = ear.min(axis=0), ear.max(axis=0)
    _, ear_y, ear_z = (ear_min + ear_max) * 0.5
    ear_root = np.quantile(ear[:, 0], 0.10)
    ear_depth, ear_height = (ear_max - ear_min)[1:] * 0.5
    print(f"  face landmarks: eyes at z {eye_z:.3f}, nose tip {tip.round(3)}")

    def gauss(p, centre, sx, sy, sz):
        d = p - centre
        return np.exp(-(d[:, 0] ** 2 / (2 * sx * sx) + d[:, 1] ** 2 / (2 * sy * sy) + d[:, 2] ** 2 / (2 * sz * sz)))

    # tuned on his head: heights through built(), sizes by how big this head is next to his
    h, k = B.built, B.head_ratio()

    def field(name, p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        d = np.zeros_like(p)
        above_neck = smoothstep(z, h(1.44), h(1.50))
        if name == "face_width":                # the whole head 12% wider
            d[:, 0] = 0.12 * x * smoothstep(z, h(1.47), h(1.53))
        elif name == "face_length":             # 7% taller, from the chin up
            d[:, 2] = 0.07 * (z - h(1.48)) * above_neck
        elif name == "jaw":                     # the lower face widens or narrows
            d[:, 0] = 0.16 * x * smoothstep(eye_z - z, 0.017 * k, 0.115 * k) * above_neck
        elif name == "nose":                    # a bigger, prouder nose
            g = gauss(p, tip, 0.014 * k, 0.014 * k, 0.016 * k)
            d[:, 0] = 0.12 * (x - tip[0]) * g
            d[:, 1] = -0.006 * k * g
        elif name == "nose_width":              # the nostrils and the sides of the nose wider
            c = tip + np.array([0, 0.012 * k, -0.003 * k])
            d[:, 0] = 0.45 * (x - c[0]) * gauss(p, c, 0.017 * k, 0.016 * k, 0.013 * k)
        elif name == "eyes":                    # eyes set wider apart, the lids with them
            side = np.sign(x)
            g = sum(gauss(p, front[s], 0.024 * k, 0.03 * k, 0.024 * k) * (side == s) for s in (-1, 1))
            d[:, 0] = side * 0.006 * k * g * smoothstep(np.abs(x), 0.0, 0.02 * k)
        elif name == "brow_height":             # the brow ridge and brows lift
            g = np.exp(-((z - (eye_z + (0.042 - BROW_DROP) * k)) ** 2) / (2 * (0.014 * k) ** 2))
            d[:, 2] = 0.005 * k * g * (1 - smoothstep(np.abs(x), 0.06 * k, 0.085 * k)) * smoothstep(-y, 0.03 * k, 0.07 * k)
        elif name in MOUTH_SLIDERS:
            # Apply the same local deformation to the lip line and the skin under it.
            # Fade toward the cheek and through the depth of the head.
            across = np.abs(x) / mouth_width
            height = z - mouth_z
            near_mouth = 1 - smoothstep(across, 1.0, 1.65)
            near_mouth *= smoothstep(mouth_y - y, -0.035 * k, -0.010 * k)
            if name == "mouth_shape":
                corners = smoothstep(across, 0.22, 1.0)
                d[:, 2] = 0.0065 * k * corners * near_mouth * (1 - smoothstep(np.abs(height), 0.006 * k, 0.023 * k))
            else:
                lips = np.exp(-(height / (0.012 * k)) ** 2) * near_mouth * (1 - smoothstep(across, 0.58, 1.05))
                d[:, 2] = 0.62 * height * lips
                d[:, 1] = -0.0036 * k * lips
        elif name in EAR_SLIDERS:
            across = np.abs(x)
            # Fade into the temple and behind the ear so the pinna stays attached.
            weight = smoothstep(across, ear_root - 0.014 * k, ear_root + 0.013 * k)
            weight *= 1 - smoothstep(np.abs(y - ear_y), ear_depth, ear_depth + 0.018 * k)
            weight *= 1 - smoothstep(np.abs(z - ear_z), ear_height, ear_height + 0.018 * k)
            if name == "ear_position":
                d[:, 2] = 0.014 * k * weight
            elif name == "ear_shape":
                rim = weight * smoothstep(z, ear_z, ear_max[2])
                d[:, 0] = np.sign(x) * 0.006 * k * rim
                d[:, 1] = 0.005 * k * rim
                d[:, 2] = 0.009 * k * rim
            else:
                d[:, 0] = 0.26 * np.sign(x) * (across - ear_root) * weight
                d[:, 1] = 0.26 * (y - ear_y) * weight
                d[:, 2] = 0.26 * (z - ear_z) * weight
        return d

    for role in FACE_ROLES:
        if role not in joined:
            continue
        obj = joined[role]
        p = co(obj)
        sliders = FACE_SLIDERS
        if role in ("Body", "Mouth"):
            sliders += MOUTH_SLIDERS
        if role == "Body" or role in HAIR_ROLES:
            sliders += EAR_SLIDERS
        add_keys(obj, {name: field(name, p) for name in sliders})
    return eye_z


def add_outfit_shapes(joined, hat, scarf, shafts=None):
    """Each hairstyle's "hat" and "scarf" shapes: under the hat, the hair above the band tucks
    inside the crown and what's just below comes in toward it; with the scarf, hair that falls
    over the wrap lifts clear of it (outfits.Hat.tuck, outfits.Scarf.lift). And the trousers'
    (and their patches') "riding" shape: the legs tuck into the riding boots (outfits.Shaft.tuck)."""
    for role in ("Trousers", "Patches"):
        if shafts and role in joined:
            obj = joined[role]
            p = np.array([v.co[:] for v in obj.data.vertices]) / SCALE
            side = leg_sides(obj, p, legs_apart(shafts))
            d = np.array([shafts[s].tuck(q)[:] for q, s in zip(p, side)]) - p
            d[np.linalg.norm(d, axis=1) < 3e-4] = 0
            add_keys(obj, {"riding": d})
    for role in HAIR_ROLES:
        if role not in joined:
            continue
        obj = joined[role]
        p = np.array([v.co[:] for v in obj.data.vertices]) / SCALE        # metres
        fields = {}
        if hat:
            fields["hat"] = np.array([hat.tuck(q)[:] for q in p]) - p
        if scarf:
            fields["scarf"] = np.array([scarf.lift(q)[:] for q in p]) - p
        for d in fields.values():          # the file keeps only the points that move: leave the
            d[np.linalg.norm(d, axis=1) < 3e-4] = 0      # ones that would move a hair's breadth
        add_keys(obj, fields)


def add_keys(obj, fields):
    """Shape keys on `obj`, one per displacement field (metres per vertex). A key that moves
    nothing by more than a tenth of a millimetre (a millimetre and a half on hair: it's a
    centimetre thick, it's many vertices, and each key costs a copy of them in the file) is
    left out."""
    if not obj.data.shape_keys:
        obj.shape_key_add(name="Basis", from_mix=False)
    p = np.array([v.co[:] for v in obj.data.vertices])
    least = 1.5e-3 if obj.name.startswith("Hair") else 1e-4
    added = []
    for name, d in fields.items():
        if np.abs(d).max() < least:
            continue
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set("co", (p + d * SCALE).ravel())
        added.append(name)
    print(f"  {obj.name}: shapes {added}")


def add_brow_shapes():
    """Each eyebrow shape the build made ("BrowShape <shape>.L" and ".R") becomes a shape key,
    "brows_<shape>", on the usual brow of that side, which it matches point for point; the
    game turns on the chosen one. The usual shape has no key."""
    for o in [o for o in bpy.data.objects if o.name.startswith("BrowShape ")]:
        shape, side = o.name[len("BrowShape "):].rsplit(".", 1)
        brow = bpy.data.objects[f"Brow.{side}"]
        assert len(o.data.vertices) == len(brow.data.vertices), (o.name, brow.name)
        if not brow.data.shape_keys:
            brow.shape_key_add(name="Basis", from_mix=False)
        key = brow.shape_key_add(name=f"brows_{shape}", from_mix=False)
        to_brow = brow.matrix_world.inverted() @ o.matrix_world
        key.data.foreach_set("co", np.array([(to_brow @ v.co)[:] for v in o.data.vertices]).ravel())
        bpy.data.objects.remove(o)
    keys = bpy.data.objects["Brow.L"].data.shape_keys
    print("  brow shapes", [k.name for k in keys.key_blocks[1:]] if keys else [])


def add_body_shapes(joined, arm):
    """The body sliders. Each is a displacement of every vertex by where it is, so the skin,
    the clothes and hair over them all move alike and stay in their layers. Where a point is
    on the body is read from the skin's own bone weights (the nearest few skin vertices).
      build      the trunk and limbs fuller (each part swells out from its bone), +-24% at most
      shoulders  the shoulders broader: the chest's top widens here and the game moves the arms
                 out by the same SHOULDER_SHIFT, so they stay on
      hips       the hips and upper legs wider, easing off to nothing at the waist and ankles
    The skin left after the build is only what shows (head, neck, hands), so the weights are
    read from it and the shirt and trousers together: the figure's outer surface."""
    bones = [b.name for b in arm.data.bones]
    col = {name: i for i, name in enumerate(bones)}
    rows, bco = [], []
    for obj in (joined["Body"], joined["Shirt"], joined["Trousers"]):
        names = {g.index: g.name for g in obj.vertex_groups}
        for v in obj.data.vertices:
            row = np.zeros(len(bones))
            for g in v.groups:
                if names[g.group] in col:
                    row[col[names[g.group]]] = g.weight
            rows.append(row)
            bco.append(v.co[:])
    W, bco = np.array(rows), np.array(bco) / SCALE
    W /= np.maximum(W.sum(axis=1, keepdims=True), 1e-6)
    tree = KDTree(len(bco))
    for i, c in enumerate(bco):
        tree.insert(c, i)
    tree.balance()
    axis = {b.name: (np.array(b.head_local[:]) / SCALE, np.array(b.tail_local[:]) / SCALE) for b in arm.data.bones}
    swell = {"Hips": 0.24, "Spine": 0.24, "Chest": 0.18, "Neck": 0.08, "Shoulder_L": 0.10, "Shoulder_R": 0.10,
             "UpperArm_L": 0.18, "UpperArm_R": 0.18, "Forearm_L": 0.14, "Forearm_R": 0.14,
             "Thigh_L": 0.15, "Thigh_R": 0.15, "Shin_L": 0.10, "Shin_R": 0.10}
    trunk = ("Hips", "Spine", "Chest")
    shoulder = np.array(arm.data.bones["UpperArm_L"].head_local[:]) / SCALE
    hip_knots = ([B.Z(z) for z in (0.11, 0.49, 0.78, 0.93, 1.10)], [0.0, 0.12, 1.0, 1.0, 0.0])

    def weights(p):
        out = np.zeros((len(p), len(bones)))
        for i, c in enumerate(p):
            near = tree.find_n(c, 4)
            ws = np.array([1.0 / (d + 1e-4) for _, _, d in near])
            out[i] = (W[[j for _, j, _ in near]] * ws[:, None]).sum(axis=0) / ws.sum()
        return out

    for role, obj in joined.items():
        if role in ("Eyes", "Brows", "Mouth"):
            continue
        p = np.array([v.co[:] for v in obj.data.vertices]) / SCALE
        w = weights(p)
        x, z = p[:, 0], p[:, 2]
        side = np.where(x >= 0, "L", "R")
        arm_w = sum(np.where(side == s, w[:, col[f"{part}_{s}"]], 0) for s in "LR" for part in ("UpperArm", "Forearm", "Hand"))
        build = np.zeros_like(p)
        for name, amount in swell.items():
            head, tail = axis[name]
            u = (tail - head) / np.linalg.norm(tail - head)
            r = p - head
            r -= (r @ u)[:, None] * u                 # out from the bone, square to it
            if name in trunk:                         # the belly fills out a little more than the back
                r[:, 1] *= np.where(r[:, 1] < 0, 1.3, 1.0)
            build += w[:, col[name], None] * amount * r
        shoulders = np.zeros_like(p)
        shoulders[:, 0] = (np.sign(x) * SHOULDER_SHIFT * (1 - arm_w) * smoothstep(np.abs(x), 0.03, shoulder[0])
                           * smoothstep(z, shoulder[2] - 0.16, shoulder[2] - 0.03)
                           * (1 - smoothstep(z, shoulder[2] + 0.03, B.chin)))     # not the neck and head
        hips = np.zeros_like(p)
        hips[:, 0] = (np.sign(x) * HIP_SHIFT * smoothstep(np.interp(z, *hip_knots), 0, 1)
                      * smoothstep(np.abs(x), 0.0, 0.07) * (1 - arm_w))
        add_keys(obj, {"build": build, "shoulders": shoulders, "hips": hips})
    arm["shoulder_shift"] = SHOULDER_SHIFT * SCALE


def grip_fields(body):
    """Each hand's "grip" shape (metres per vertex): its fingers closed round a handle, its thumb
    in over them (hands.py). The game turns grip_L on while that hand holds a tool."""
    me = body.data
    co = np.array([(body.matrix_world @ v.co)[:] for v in me.vertices])
    fields = {}
    for side, s in ((1, "L"), (-1, "R")):
        fields[f"grip_{s}"] = curl_fingers(me, co, GRIP, thumb_in=GRIP_THUMB_IN, sides=(side,)) - co
        print(f"  grip {s}: fingertips move up to {np.linalg.norm(fields[f'grip_{s}'], axis=1).max() * 100:.1f} cm")
    return fields


def thin_hair(obj):
    """Fewer vertices: the modelled hair is far denser than the game needs."""
    n, most = len(obj.data.vertices), HAIR_POINTS_FOR.get(obj.name, HAIR_POINTS)
    if n <= most:
        return
    dec = obj.modifiers.new("Lighter", "DECIMATE")
    dec.ratio = most / n
    apply_modifiers(obj)
    print(f"  {obj.name}: {n} -> {len(obj.data.vertices)} vertices")


def weight_hair(obj, arm):
    """Hair on the head turns with the head; what hangs below the chin (a long fall, a braid,
    a ponytail) passes to the neck and then the chest, so it stays on the back."""
    chin = B.chin
    ws = []
    for v in obj.data.vertices:
        z = (obj.matrix_world @ v.co).z
        t1 = float(smoothstep(z, chin - 0.05, chin + 0.01))       # head over neck
        t2 = float(smoothstep(z, chin - 0.13, chin - 0.05))       # neck over chest
        w = {"Head": t1, "Neck": (1 - t1) * t2, "Chest": (1 - t1) * (1 - t2)}
        ws.append({k: x for k, x in w.items() if x > 1e-3})
    assign(obj, ws)


def face_far(eye_z):
    """The egg the game rounds the face's shading to at a distance (drawn_colonist.js), from
    his numbers, onto this head: y up and z forward, in game units."""
    k, h = B.head_ratio(), lambda y: B.built(y / 41.0) * SCALE
    size = lambda v: v / 41.0 * k * SCALE
    return [h(65.5), size(0.8), size(4.0), size(7.0), size(5.0),          # centre y, z; radii x, y, z
            size(3.3), size(3.9), size(1.4), size(2.2),                     # the ears: across, forward
            h(59.5), h(61.5), size(-1.5), size(1.5)]                         # below the chin, behind the face


def apply_modifiers(obj):
    for m in list(obj.modifiers):
        with bpy.context.temp_override(object=obj, active_object=obj):
            bpy.ops.object.modifier_apply(modifier=m.name)


def main(out):
    global B, SCALE
    scene = bpy.context.scene
    B = Profile(scene.get("colonist_body", "male"), list(scene.get("colonist_marks", MALE_MARKS)))
    SCALE = B.game_scale
    hat = Hat(list(scene["outfit_hat"])) if "outfit_hat" in scene else None
    scarf = Scarf(list(scene["outfit_scarf"])) if "outfit_scarf" in scene else None
    shafts = riding_shafts(list(scene["outfit_riding"])) if "outfit_riding" in scene else None
    print(f"  body {B.kind}, {SCALE} game units per metre")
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
    trousers = bpy.data.objects["Trousers"]
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        if o.name not in ("Shirt", "Trousers", "Body"):
            apply_modifiers(o)
        if o.name.startswith(SHIRT_PIECES):
            copy_nearest(shirt, o)
        elif o.name.startswith(HEAD_PIECES):
            assign(o, [{"Head": 1.0}] * len(o.data.vertices))
        elif o.name.startswith(TROUSER_PIECES):
            copy_nearest(trousers, o)
        elif o.name.startswith(FOOT_PIECES):
            assign(o, foot_weights(o, arm))
        elif o.name.startswith("Riding "):
            # with the trouser leg it's over, so the two bend alike at the knee; below the trouser
            # hem, with the boot's ankle it's round
            hem = min(v.co.z for v in trousers.data.vertices)
            side = 1 if o.data.vertices[0].co.x > 0 else -1       # and only that leg's
            tco = np.array([v.co[:] for v in trousers.data.vertices])
            sides = leg_sides(trousers, tco, legs_apart(shafts)) if shafts else np.sign(tco[:, 0])
            mine = [v for v in trousers.data.vertices if sides[v.index] == side]
            near = KDTree(len(mine))
            for v in mine:
                near.insert(v.co, v.index)
            near.balance()
            leg, foot = weights_of(trousers), foot_weights(o, arm)
            ws = []
            for v, low in zip(o.data.vertices, foot):
                up = float(smoothstep(v.co.z, hem, hem + 0.04))
                high = leg[near.find(v.co)[1]]
                mix = {}
                for name, w in low.items():
                    mix[name] = mix.get(name, 0.0) + (1 - up) * w
                for name, w in high.items():
                    mix[name] = mix.get(name, 0.0) + up * w
                ws.append(mix)
            assign(o, ws)
    for name in ("Shirt", "Trousers", "Body"):
        apply_modifiers(bpy.data.objects[name])
    grip = grip_fields(bpy.data.objects["Body"])
    add_brow_shapes()
    # one object per role
    joined = {}
    for role in ROLES:
        parts = [o for o in bpy.data.objects if o.type == "MESH" and role_of(o.name) == role]
        if not parts:
            print(f"  (no {role})")
            continue
        main_part = next((o for o in parts if o.name == role), parts[0])
        select_only(*parts, active=main_part)
        if len(parts) > 1:
            bpy.ops.object.join()
        main_part.name = role
        main_part.data.name = role
        joined[role] = main_part
    leftovers = [o.name for o in bpy.data.objects if o.type == "MESH" and o.name not in ROLES]
    assert not leftovers, leftovers
    for role in HAIR_ROLES:
        if role in joined:
            thin_hair(joined[role])
            weight_hair(joined[role], arm)
    # into game units
    for o in [*joined.values(), arm]:
        o.location = o.location * SCALE
        o.scale = o.scale * SCALE          # the eyes carry the head's 0.88 in their own scale
        select_only(o)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    eye_z = add_face_shapes(joined)
    add_body_shapes(joined, arm)
    add_outfit_shapes(joined, hat, scarf, shafts)
    add_keys(joined["Body"], grip)
    arm["eye_y"] = eye_z * SCALE
    arm["face_far"] = face_far(eye_z)
    print("  eye height", round(arm["eye_y"], 2), "face egg", [round(v, 2) for v in arm["face_far"]])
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
    # every shape off in the file: the game turns on the ones a look or a moment needs
    for o in bpy.data.objects:
        if o.type == "MESH" and o.data.shape_keys:
            for k in o.data.shape_keys.key_blocks:
                k.value = 0.0
    tris = 0
    for o in joined.values():
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
        print(f"  {o.name:10s} {len(o.data.vertices):6d} verts {len(o.data.loop_triangles):6d} tris  materials {[m.name for m in o.data.materials]}")
    print("  total tris", tris)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=False, export_apply=False,
        export_skins=True, export_animations=False, export_morph=True, export_morph_normal=False, export_try_sparse_sk=True,
        export_texcoords=False, export_normals=True, export_materials="EXPORT",
        export_yup=True, export_cameras=False, export_lights=False, export_extras=True,
    )
    bpy.ops.wm.save_as_mainfile(filepath=out.replace(".glb", "-rigged.blend"), compress=True)
    print("EXPORTED", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0])
