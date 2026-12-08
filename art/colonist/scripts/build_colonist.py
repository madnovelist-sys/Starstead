"""Build the Starstead colonist from the extracted stylized base body.

    Blender --background base-male.blend --python build_colonist.py -- OUT.blend [male|female]

Both base bodies build the same way. The numbers below were tuned on the male body; heights
on any other body go through Z() (body_profile.py), which maps them onto the same landmarks.

First pass (proportions and colour blocking): smooth the body, bring the head to the
model sheet's size, puff the clothed areas out a little so they read as garments,
paint skin, shirt, trousers and boots, and add eyes, brows and a first hair mass.
Garments, hairstyles, face sliders and the rig come in later passes. The hairstyles are in
hair_styles.py; the work vest, the hat and the scarf in outfits.py.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from body_profile import BROW_DROP, FOOT_SETS as _FOOT_SETS, MALE_MARKS, Profile, marks as base_marks, which_body  # noqa: E402
import hair_styles  # noqa: E402
import hands  # noqa: E402
import outfits  # noqa: E402

# The game's default look (models3d.js makeHuman): skin, jacket, hair and work trousers.
COLOURS = {
    "Skin": "#e0b08a",
    "Shirt": "#c9764a",
    "Undershirt": "#efe3c8",
    "Trousers": "#484f55",
    "Boots": "#6b4a32",
    "Hair": "#5a3a26",
    "Stubble": "#896349",    # buzzed hair: the skin and hair colours mixed (the game mixes the chosen ones)
    "Brows": "#3c2a1e",
    "Sclera": "#f2ece0",
    "Iris": "#6a4a30",
    "Pupil": "#1e1712",
    "Lips": "#c28466",
    "Trim": "#a9633e",       # the jacket colour x 0.84, as the game darkens it for trim
    "Brass": "#ae9571",
    "Sole": "#46382b",
    "Laces": "#ac9374",
    # the shirt-jacket's sleeves, collar and cuffs: in the jacket's colours, or the shirt's cream
    # under the work vest (the game paints them; outfits.py)
    "Sleeves": "#c9764a",
    "Collar": "#c9764a",
    "Cuff": "#a9633e",
    "VestShirt": "#d8cab0",
    "Felt": "#7a624b",       # the Wayfarer hat
    "Hatband": "#4c3a2d",
    "Scarf": "#36426c",      # the Starlight scarf: night blue, with starlight-gold stripes
    "ScarfStripe": "#e5cc88",
    "Patch": "#657270",      # the patched trousers' knee patches
    "Stitch": "#c9b791",     #   and the stitching round them
    "BootCuff": "#4f3a29",   # the riding boots' turned-down tops (the game darkens the boot colour)
    "Tee": "#ddd2bd",        # the cream tee under the open overshirt
    "Cargo": "#655543",      # the trail trousers' pocket flaps and turn-ups (the trousers' colour, darker)
    "Turnup": "#655543",
}
HEAD_SCALE = 0.88          # about 6.3 heads tall without hair, as on the model sheet
CHIN_Z, NECK_Z = 1.475, 1.41
SHIRT_HEM_Z, BOOT_TOP_Z, COLLAR_Z = 0.93, 0.13, 1.43
B = Profile("male", MALE_MARKS)    # the body being built; main() sets it


def configure(kind, body_marks):
    """Set the heights above for the body being built."""
    global B, HEAD_SCALE, CHIN_Z, NECK_Z, SHIRT_HEM_Z, BOOT_TOP_Z, COLLAR_Z
    B = Profile(kind, body_marks)
    HEAD_SCALE = B.head_scale
    CHIN_Z, NECK_Z = B.Z(1.475), B.Z(1.41)
    SHIRT_HEM_Z, BOOT_TOP_Z, COLLAR_Z = B.Z(0.93), B.Z(0.13), B.Z(1.43)


PUFF = {"Shirt": 0.009, "Undershirt": 0.004, "Trousers": 0.006, "Boots": 0.022}

HEAD_SETS = {6, 27, 28, 29, 37, 44, 45, 46, 47, 48, 49}
HAND_SETS = set(range(272, 287)) | {359}
SHIRT_SETS = {259, 260, 262, 263}
LEG_SETS = {256, 257}
FOOT_SETS = set(_FOOT_SETS)
PELVIS = 258


def hex_rgba(h):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, 1.0)


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = hex_rgba(COLOURS[name])
    bsdf.inputs["Roughness"].default_value = 0.9
    m.diffuse_color = hex_rgba(COLOURS[name])
    return m


def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def region_of(face_set, z, x, y):
    if face_set == 6 and z < COLLAR_Z:
        return "Shirt"
    if face_set in HEAD_SETS or face_set in HAND_SETS or face_set == 273:
        return "Skin"
    if face_set in SHIRT_SETS:
        return "Shirt"
    if face_set == PELVIS:
        return "Shirt" if z > SHIRT_HEM_Z else "Trousers"
    if face_set in LEG_SETS:
        return "Trousers" if z > BOOT_TOP_Z else "Boots"
    if face_set in FOOT_SETS:
        return "Boots"
    return "Skin"


def smooth_region(body, regions, wanted, passes, factor=0.5, taubin=True):
    """Taubin-smooth the vertices of the given regions: it irons out muscle detail without
    shrinking the shape. Vertices on the edge of the region stay put, so hems stay crisp."""
    me = body.data
    n = len(me.vertices)
    co = np.zeros(n * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    inside = np.zeros(n, dtype=bool)
    outside = np.zeros(n, dtype=bool)
    for poly, region in zip(me.polygons, regions):
        (inside if region in wanted else outside)[list(poly.vertices)] = True
    movable = inside & ~outside
    edges = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", edges)
    a, b = edges[0::2], edges[1::2]
    degree = np.bincount(np.concatenate([a, b]), minlength=n).astype(np.float64)
    degree[degree == 0] = 1
    for _ in range(passes):
        for step in ((factor, -factor * 1.06) if taubin else (factor,)):
            total = np.zeros_like(co)
            np.add.at(total, a, co[b])
            np.add.at(total, b, co[a])
            delta = total / degree[:, None] - co
            co[movable] += step * delta[movable]
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def straighten_trousers(body, regions):
    """Hang each trouser leg straight from the knee, like work trousers, instead of hugging the calf."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    legs = np.zeros(len(me.vertices), dtype=bool)
    for poly, region in zip(me.polygons, regions):
        if region == "Trousers":
            legs[list(poly.vertices)] = True
    legs &= co[:, 2] < B.Z(0.82)
    bins = np.arange(B.Z(0.10), B.Z(0.84), 0.02)
    for side in (-1, 1):
        idx = np.where(legs & (np.sign(co[:, 0]) == side))[0]
        cx, cy, zs = [], [], []
        for z0 in bins:
            ring = idx[np.abs(co[idx, 2] - z0) < 0.015]
            if len(ring) >= 6:
                zs.append(z0)
                cx.append(co[ring, 0].mean())
                cy.append(co[ring, 1].mean())
        z = co[idx, 2]
        centre = np.stack([np.interp(z, zs, cx), np.interp(z, zs, cy)], axis=1)
        d = co[idx, :2] - centre
        r = np.linalg.norm(d, axis=1)
        # straight from knee to hem, widening into the thigh; a soft maximum, not a hard edge
        knee = B.Z(0.50)
        target = np.where(z < knee, B.trouser_r, B.trouser_r + (z - knee) * 0.085)
        k = 0.012
        new_r = k * np.log(np.exp(r / k) + np.exp(target / k))
        # fade the effect out at the top of the thigh
        w = 1 - smoothstep(z, B.Z(0.70), B.Z(0.82))
        new_r = r + (new_r - r) * w
        co[idx, :2] = centre + d * (new_r / np.maximum(r, 1e-6))[:, None]
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def slim_torso(body, amount):
    """The base body is heroic; the reference is a slim young man. Narrow the chest and shoulders."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    w = smoothstep(co[:, 2], B.Z(0.85), B.Z(1.05)) * (1 - smoothstep(co[:, 2], B.Z(1.40), B.Z(1.47)))
    co[:, 0] *= 1 + (amount - 1) * w
    me.vertices.foreach_set("co", co.ravel())
    me.update()


THIGH_SLIM = 0.24      # how much of the outer half of his thighs comes in at mid-thigh


def slim_male_thighs(body):
    """His trouser legs bulged out at mid-thigh, past a straight line from the hip to the knee.
    Bring the outer half of each thigh in toward the leg's middle, most at mid-thigh; the inside
    of the leg, the knee and the hip stay where they are."""
    me = body.data
    co = np.empty((len(me.vertices), 3))
    me.vertices.foreach_get("co", co.ravel())
    x, z = co[:, 0], co[:, 2]
    w = smoothstep(z, B.Z(0.50), B.Z(0.61)) * (1 - smoothstep(z, B.Z(0.71), B.Z(0.86)))
    for side in (-1, 1):
        leg = (np.sign(x) == side) & (np.abs(x) < 0.25) & (w > 0)        # not the hanging hands
        idx = np.where(leg)[0]
        bins = np.arange(B.Z(0.46), B.Z(0.90), 0.02)
        zs, cx = [], []
        for z0 in bins:
            ring = idx[np.abs(z[idx] - z0) < 0.012]
            if len(ring) >= 6:
                zs.append(z0)
                cx.append(0.5 * (x[ring].min() + x[ring].max()))
        centre = np.interp(z[idx], zs, cx)
        out = (x[idx] - centre) * side                                     # outward from the middle
        squeeze = THIGH_SLIM * w[idx] * smoothstep(out, 0.0, 0.035)
        x[idx] = centre + side * out * (1 - squeeze)
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def relax_male_torso(body):
    """Soften the lower-back hollow and bring the front of the rib cage over the waist."""
    me = body.data
    co = np.empty((len(me.vertices), 3))
    me.vertices.foreach_get("co", co.ravel())
    x, y, z = co.T
    # The model faces -Y. Blend toward the sides so the arm joints and sleeves
    # keep their original fit. Both height masks fade out before the collar.
    torso = 1 - smoothstep(np.abs(x), 0.125, 0.21)
    lumbar = smoothstep(z, 0.82, 1.04) * (1 - smoothstep(z, 1.08, 1.29))
    ribs = smoothstep(z, 0.88, 1.17) * (1 - smoothstep(z, 1.30, 1.43))
    back = smoothstep(y, -0.012, 0.062)
    front = 1 - smoothstep(y, -0.085, -0.005)
    y += torso * (0.036 * lumbar * back + 0.033 * ribs * front)
    me.vertices.foreach_set("co", co.ravel())
    me.update()


# Each finger's segments, knuckle to tip, as base-mesh face sets; 273 is the palm, 359 the thumb's root.
def relax_hands(body):
    """Curl the fingers gently and draw them together, so the hands hang the way a resting hand
    does (hands.py)."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = hands.curl_fingers(me, co.reshape(-1, 3), hands.RELAXED, close=0.45)
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def paint_and_puff(body):
    me = body.data
    n_faces, n_verts = len(me.polygons), len(me.vertices)
    sets = np.zeros(n_faces, dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    names = list(COLOURS)
    me.materials.clear()
    for name in names:
        me.materials.append(material(name))
    centres = np.zeros(n_faces * 3)
    me.polygons.foreach_get("center", centres)
    centres = centres.reshape(-1, 3)
    regions = [region_of(int(sets[i]), *centres[i][[2, 0, 1]]) for i in range(n_faces)]
    me.polygons.foreach_set("material_index", [names.index(r) for r in regions])
    me.update()
    smooth_region(body, regions, {"Shirt"}, 60)
    smooth_region(body, regions, {"Trousers"}, 20)
    smooth_region(body, regions, {"Boots"}, 160, taubin=False)
    straighten_trousers(body, regions)
    # iron out the ripples straightening leaves, or they shade as wavy streaks down the legs
    smooth_region(body, regions, {"Trousers"}, 30)
    # each vertex moves out by the largest puff of the faces around it, along its normal
    puff = np.zeros(n_verts)
    for poly, region in zip(me.polygons, regions):
        amount = PUFF.get(region, 0.0)
        if amount:
            for v in poly.vertices:
                puff[v] = max(puff[v], amount)
    normals = np.zeros(n_verts * 3)
    me.vertices.foreach_get("normal", normals)
    co = np.zeros(n_verts * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) + normals.reshape(-1, 3) * puff[:, None]
    # chunkier boots: widen the feet a little around the ankle
    boots = puff >= PUFF["Boots"] - 1e-6
    for side in (-1, 1):
        sel = boots & (np.sign(co[:, 0]) == side)
        centre = co[sel].mean(axis=0)
        co[sel, 0] = centre[0] + (co[sel, 0] - centre[0]) * 1.1
        co[sel, 1] = centre[1] + (co[sel, 1] - centre[1]) * 1.06
    me.vertices.foreach_set("co", co.ravel())
    me.update()
    return regions


def scale_head(body):
    """Shrink the head about the chin, blending through the neck so there's no seam."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    pivot = np.array([0.0, -0.03, CHIN_Z])
    w = smoothstep(co[:, 2], NECK_Z, CHIN_Z)[:, None]
    s = 1 + (HEAD_SCALE - 1) * w
    co = pivot + (co - pivot) * s
    me.vertices.foreach_set("co", co.ravel())
    me.update()
    for eye in body.children:
        world = eye.matrix_world.copy()
        loc = np.array(world.translation)
        new = pivot + (loc - pivot) * HEAD_SCALE
        eye.matrix_world = Matrix.Translation(Vector(new)) @ Matrix.Scale(HEAD_SCALE, 4) @ world.to_3x3().normalized().to_4x4()


def shrink_ears(body, amount):
    me = body.data
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    ear = np.zeros(len(me.vertices), dtype=bool)
    for poly in me.polygons:
        if sets[poly.index] == 29:
            ear[list(poly.vertices)] = True
    for side in (-1, 1):
        sel = ear & (np.sign(co[:, 0]) == side)
        # pivot where the ear meets the head
        root = co[sel].mean(axis=0)
        root[0] = side * (abs(root[0]) - 0.012)
        co[sel] = root + (co[sel] - root) * amount
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def shape_face(body):
    """Bring the lids and eyeballs together and give the lower face a clearer jaw plane."""
    bpy.context.view_layer.update()
    eyes = [(eye, eye.matrix_world.copy()) for eye in body.children]
    head = body.matrix_world.copy()
    k = B.head_ratio()

    def deform(points):
        x, y, z = points.T.copy()
        for _, transform in eyes:
            cx, cy, cz = transform.translation
            radius = np.hypot((x - cx) / 1.12, z - cz)
            socket = (1 - smoothstep(radius, 0.027 * k, 0.051 * k))
            socket *= smoothstep(cy - y, -0.028 * k, -0.012 * k)
            socket *= smoothstep(x * np.sign(cx), 0.004 * k, 0.019 * k)
            points[:, 2] -= (z - cz) * socket * 0.34
            points[:, 1] += 0.0016 * k * socket
        # The widening stops above the jaw and blends back through the sides of the head.
        jaw = smoothstep(z, B.built(1.465), B.built(1.502)) * (1 - smoothstep(z, B.built(1.524), B.built(1.565)))
        points[:, 0] += x * 0.075 * jaw * smoothstep(-y, 0.005, 0.061)
        return points

    for obj, transform in [(body, head), *eyes]:
        mesh = obj.data
        local = np.array([v.co[:] for v in mesh.vertices])
        axes = np.array(transform.to_3x3())
        origin = np.array(transform.translation)
        shaped = (deform(local @ axes.T + origin) - origin) @ np.linalg.inv(axes).T
        mesh.vertices.foreach_set("co", shaped.ravel())
        mesh.update()


# The base body's lips are full and the lower one heavy: each lip's height from the mouth line
# shrinks by these fractions (upper, lower), and the lower lip sits this much further back (metres).
LIP_THIN = (0.18, 0.30)
LIP_BACK = 0.0012


def shape_lips(body, mouth_z):
    """Thinner lips: every point of the lips moves toward the mouth line, the lower lip's most, the
    change fading out past the corners, toward the nose and into the fold above the chin; and the
    lower lip's fullest part draws back a little."""
    bpy.context.view_layer.update()
    k = B.head_ratio()
    m = np.array(body.matrix_world)
    axes, origin = m[:3, :3], m[:3, 3]
    me = body.data
    local = np.array([v.co[:] for v in me.vertices])
    p = local @ axes.T + origin
    x, y, z = p.T
    h = z - mouth_z
    middle = (np.abs(x) < 0.003 * k) & (np.abs(h) < 0.004 * k)
    front = y[middle].min()
    across = np.abs(x) / (0.026 * k)
    w = (1 - smoothstep(across, 0.85, 1.35)) * (1 - smoothstep(y - front, 0.018 * k, 0.032 * k))
    upper = (h > 0) * (1 - smoothstep(h, 0.010 * k, 0.018 * k))
    lower = (h <= 0) * (1 - smoothstep(-h, 0.016 * k, 0.027 * k))
    p[:, 2] -= h * w * (LIP_THIN[0] * upper + LIP_THIN[1] * lower)
    p[:, 1] += LIP_BACK * k * w * (h <= 0) * np.exp(-((h + 0.008 * k) / (0.006 * k)) ** 2)
    me.vertices.foreach_set("co", ((p - origin) @ np.linalg.inv(axes).T).ravel())
    me.update()


def paint_eyes(body):
    """Paint the iris and pupil slightly outward from the forward axis (-Y)."""
    outward = math.radians(5.5)
    for eye in body.children:
        side = math.copysign(1, eye.matrix_world.translation.x)
        gaze = eye.matrix_world.to_quaternion().inverted() @ Vector((side * math.sin(outward), -math.cos(outward), 0))
        me = eye.data
        me.materials.clear()
        for name in ("Sclera", "Iris", "Pupil"):
            me.materials.append(material(name))
        idx = []
        for poly in me.polygons:
            d = Vector(poly.center).normalized()
            angle = math.degrees(d.angle(gaze))
            # Leave some sclera around the iris and give the pupil a broader,
            # round center instead of a small point in a wide field of color.
            idx.append(2 if angle < 12.2 else 1 if angle < 22.2 else 0)
        me.polygons.foreach_set("material_index", idx)
        for poly in me.polygons:
            poly.use_smooth = True


def surface_strip(name, head_tree, points, widths, lift, mat_name, thickness=0.0015):
    """A ribbon laid on the skin along `points` (seen from the front), `widths` wide, raised by `lift`."""
    verts, faces = [], []
    samples = []
    for p in points:
        hit = head_tree.ray_cast(Vector((p[0], -0.5, p[1])), Vector((0, 1, 0)))
        if hit[0] is not None:
            samples.append((hit[0], hit[1]))
    for i, (loc, nor) in enumerate(samples):
        a = samples[max(i - 1, 0)][0]
        b = samples[min(i + 1, len(samples) - 1)][0]
        along = (b - a).normalized()
        across = nor.cross(along).normalized()
        w = widths[i] / 2
        base = loc + nor * lift
        verts += [base + across * w, base - across * w, base + across * w + nor * thickness, base - across * w + nor * thickness]
    for i in range(len(samples) - 1):
        a, b = i * 4, (i + 1) * 4
        faces += [(a + 2, b + 2, b + 3, a + 3), (a, a + 1, b + 1, b), (a, b, b + 2, a + 2), (a + 1, a + 3, b + 3, b + 1)]
    n = len(samples) - 1
    faces += [(0, 2, 3, 1), (n * 4, n * 4 + 1, n * 4 + 3, n * 4 + 2)]
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(material(mat_name))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def head_bvh(body):
    deps = bpy.context.evaluated_depsgraph_get()
    return BVHTree.FromObject(body, deps)


MALE_EYE_X = 0.0407 * 0.88     # where his eyes sit across, once the head is scaled


# The eyebrow shapes on the Me page (content.py APPEARANCE_OPTIONS "brows"). For t from the
# inner end (0) to the tail (1): the height above the eye and the width, in metres.
def _soft(t):
    return 0.037 + 0.006 * math.sin(math.pi * min(1.0, t * 1.20)) - 0.005 * t


BROW_SHAPES = {
    # a gentle arch, highest a third of the way out, dropping at the tail
    "soft": lambda t: (_soft(t), 0.0105 * (1 - 0.55 * t) + 0.002),
    # nearly level, and a little heavier
    "straight": lambda t: (0.0405 + 0.0025 * math.sin(math.pi * t) - 0.003 * t, 0.0112 * (1 - 0.4 * t) + 0.002),
    # a high, rounded arch, highest past the middle
    "arched": lambda t: (0.038 + 0.015 * math.sin(math.pi * t / 1.2) - 0.010 * t, 0.0095 * (1 - 0.6 * t) + 0.0018),
    # rising straight to a corner, then falling straight to the tail
    "angled": lambda t: (0.038 + (0.012 * t / 0.62 if t < 0.62 else 0.012 - 0.014 * (t - 0.62) / 0.38),
                         0.0105 * (1 - 0.5 * t) + 0.002),
    # thick and full most of the way along
    "bushy": lambda t: (_soft(t) - 0.0006, 0.0145 * (1 - 0.3 * t) + 0.003),
    # thin, with the soft arch
    "fine": lambda t: (_soft(t) + 0.0004, 0.0058 * (1 - 0.5 * t) + 0.0014),
}


def add_brows(body, tree, eye_z):
    """The eyebrows, in every shape: "Brow.L" and "Brow.R" in the usual (soft) one, and each of
    the others as "BrowShape <shape>.L" and ".R", built the same way, point for point, so the
    rig script can make them shape keys of the first."""
    eye_x = abs(body.children[0].matrix_world.translation.x)
    dx = 0.0 if B.kind == "male" else eye_x - MALE_EYE_X
    for shape, line in BROW_SHAPES.items():
        for side in (-1, 1):
            pts, widths = [], []
            for i in range(14):
                t = i / 13
                rise, width = line(t)
                pts.append((side * (0.012 + dx + 0.058 * t), eye_z + rise - 0.004 - BROW_DROP))
                widths.append(width * B.brow)
            name = "Brow" if shape == "soft" else f"BrowShape {shape}"
            obj = surface_strip(f"{name}.{'L' if side > 0 else 'R'}", tree, pts, widths, 0.0012, "Brows")
            obj.hide_render = obj.hide_viewport = shape != "soft"      # only the usual brows show in renders


def groove(tree, near_z, x, reach):
    """How high the line between the lips is at `x`, within `reach` (metres) of `near_z`: the most
    marked dip in the face's profile there, the lips standing out on both sides of it (the deepest
    point alone can be the slope under the lower lip)."""
    zs = np.arange(near_z - reach - 0.0016, near_z + reach + 0.0016 + 1e-9, 0.0002)
    ys = []
    for z in zs:
        hit = tree.ray_cast(Vector((x, -0.5, z)), Vector((0, 1, 0)))
        ys.append(hit[0].y if hit[0] is not None else -np.inf)
    ys = np.array(ys)
    best, best_z = 0.0, near_z
    for i in range(8, len(zs) - 8):
        if abs(zs[i] - near_z) > reach:
            continue
        # how far it sits back from the most forward point of the lip below and of the lip above
        dip = min(ys[i] - ys[i - 8:i].min(), ys[i] - ys[i + 1:i + 9].min())
        if dip > best:
            best, best_z = dip, float(zs[i])
    return best_z


def add_mouth(tree, mouth_z):
    """The line between the lips, laid in the groove between them: at each point across the mouth
    the deepest point of the profile near the line, followed out from the middle and smoothed."""
    xs = np.linspace(0.0, 0.024, 9)
    zs, z = [], groove(tree, mouth_z, 0.0, 0.002)
    for x in xs:
        z = groove(tree, z, x, 0.0015)
        zs.append(z)
    zs = np.convolve(np.pad(zs, 1, mode="edge"), [0.25, 0.5, 0.25], mode="valid")
    pts = [(x, float(np.interp(abs(x), xs, zs))) for x in np.linspace(-0.024, 0.024, 17)]
    widths = [0.0005 + 0.0032 * (1 - abs(x) / 0.024) for x, _ in pts]
    surface_strip("Mouth", tree, pts, widths, 0.0011, "Lips", thickness=0.0004)


# ------------------------------------------------------------------ garments

def split_by_material(body, names, new_name):
    """Move the body faces painted with `names` into their own object, keeping their materials."""
    me = body.data
    wanted = {me.materials.find(n) for n in names}
    bm = bmesh.new()
    bm.from_mesh(me)
    part = bm.copy()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in wanted], context="FACES")
    bmesh.ops.delete(part, geom=[f for f in part.faces if f.material_index not in wanted], context="FACES")
    bm.to_mesh(me)
    bm.free()
    new_me = bpy.data.meshes.new(new_name)
    part.to_mesh(new_me)
    part.free()
    for m in me.materials:
        new_me.materials.append(m)
    obj = bpy.data.objects.new(new_name, new_me)
    bpy.context.scene.collection.objects.link(obj)
    for poly in new_me.polygons:
        poly.use_smooth = True
    return obj


def tidy_garment(obj, passes, hems, iron=0, repuff=0.0):
    """Iron a garment (Taubin smoothing, open edges held) and level its hems.
    `hems` picks open edges by where they are: "bottom", "top" or "sides"."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    edge_verts = {v.index for e in bm.edges if e.is_boundary for v in e.verts}
    bm.free()
    for loop in boundary_loop_indices(obj):
        zs = np.array([me.vertices[i].co.z for i in loop])
        xs = np.array([me.vertices[i].co.x for i in loop])
        where = "sides" if abs(xs.mean()) > 0.2 else "top" if zs.mean() > 1.0 else "bottom"
        if where in hems:
            for i in loop:
                me.vertices[i].co.z = zs.mean()
    n = len(me.vertices)
    co = np.zeros(n * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    edges = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", edges)
    a, b = edges[0::2], edges[1::2]
    degree = np.bincount(np.concatenate([a, b]), minlength=n).astype(np.float64)
    degree[degree == 0] = 1
    movable = np.ones(n, dtype=bool)
    movable[list(edge_verts)] = False
    for k in range(passes + iron):
        for step in ((0.5, -0.53) if k < passes else (0.5,)):
            total = np.zeros_like(co)
            np.add.at(total, a, co[b])
            np.add.at(total, b, co[a])
            delta = total / degree[:, None] - co
            co[movable] += step * delta[movable]
    me.vertices.foreach_set("co", co.ravel())
    me.update()
    if repuff:
        normals = np.zeros(n * 3)
        me.vertices.foreach_get("normal", normals)
        co += normals.reshape(-1, 3) * repuff * movable[:, None]
        me.vertices.foreach_set("co", co.ravel())
        me.update()


def straight_legs(trousers):
    """Hang each trouser leg straight below the knee, round and one width all the way down a straight
    line, so the hem falls level just over the boot top. (Ironed and puffed, the cloth kept the base
    body's widening where its ankle meets the foot, and the hems flared.) The legs are told apart by
    which tube a point is on, not which side of the middle: her hems reach past it."""
    me = trousers.data
    n = len(me.vertices)
    co = np.zeros(n * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    knee = B.Z(0.50)
    low = co[:, 2] < knee + 0.06
    edges = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", edges)
    a, b = edges[0::2], edges[1::2]
    keep = low[a] & low[b]
    # the lower legs' connected pieces: one tube each
    parent = np.arange(n)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for i, j in zip(a[keep], b[keep]):
        ri, rj = find(i), find(j)
        if ri != rj:
            parent[ri] = rj
    roots = np.array([find(i) for i in range(n)])
    pieces = [np.where(low & (roots == r))[0] for r in np.unique(roots[low])]
    legs = []
    for idx in sorted(pieces, key=len)[-2:]:
        z = co[idx, 2]
        hem = z.min()
        # the leg's line: through the middle of its rings between the hem and the knee
        zs, cs = [], []
        for z0 in np.arange(hem + 0.04, knee - 0.02, 0.02):
            ring = idx[np.abs(z - z0) < 0.01]
            if len(ring) >= 6:
                zs.append(z0)
                cs.append(co[ring, :2].mean(axis=0))
        zs, cs = np.array(zs), np.array(cs)
        fit = [np.polyfit(zs, cs[:, k], 1) for k in (0, 1)]
        axis = np.stack([np.polyval(fit[0], z), np.polyval(fit[1], z)], axis=1)
        d = co[idx, :2] - axis
        r = np.linalg.norm(d, axis=1)
        # its width: the shin's, where the leg already hangs straight
        shin = (z > B.Z(0.20)) & (z < B.Z(0.40))
        width = np.median(r[shin])
        w = 1 - smoothstep(z, knee - 0.06, knee + 0.05)
        new_r = r + (width - r) * w
        co[idx, :2] = axis + d * (new_r / np.maximum(r, 1e-6))[:, None]
        legs.append((idx[z < knee - 0.06], fit, width))
        print(f"  trouser leg at x {axis[:, 0].mean():+.3f}: {width * 100:.1f} cm round below the knee, hem at {hem:.3f}")
    # even out the points round each leg: where her hem curled in past the middle, pulling it onto
    # the circle stacked points together, and the rig's weighting can't solve a mesh like that
    rim = np.zeros(n, dtype=bool)
    faces_of = {}
    for poly in me.polygons:
        for e in poly.edge_keys:
            faces_of[e] = faces_of.get(e, 0) + 1
    for (i, j), count in faces_of.items():
        if count == 1:
            rim[i] = rim[j] = True
    along_rim = rim[a] & rim[b]
    for _ in range(12):
        total, count = np.zeros_like(co), np.zeros(n)
        for x, y, use in ((a, b, ~rim[a] | along_rim), (b, a, ~rim[b] | along_rim)):
            np.add.at(total, x[use], co[y[use]])
            np.add.at(count, x[use], 1)
        mean = total / np.maximum(count, 1)[:, None]
        for idx, fit, width in legs:
            moved = co[idx] + 0.5 * (mean[idx] - co[idx])
            moved[rim[idx], 2] = co[idx[rim[idx]], 2]           # the hem stays level
            axis = np.stack([np.polyval(fit[0], moved[:, 2]), np.polyval(fit[1], moved[:, 2])], axis=1)
            d = moved[:, :2] - axis
            moved[:, :2] = axis + d * (width / np.maximum(np.linalg.norm(d, axis=1), 1e-6))[:, None]
            co[idx] = moved
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def shape_bust(shirt):
    """A feminine chest under the shirt-jacket. The base body is nearly flat in front, and the
    shirt's ironing would flatten it further, so the shape goes onto the ironed shirt: gently
    rounded, full around the apex (not a point), easing up to the collarbone and rounding off
    below where the cloth drapes, with the cloth bridging across the front between them as a
    shirt does."""
    if not B.bust:
        return
    bx, bz, depth = B.bust
    me = shirt.data
    n = len(me.vertices)
    co = np.zeros(n * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    nor = np.zeros(n * 3)
    me.vertices.foreach_get("normal", nor)
    nor = nor.reshape(-1, 3)
    ax = np.abs(co[:, 0])
    # a rounded bump, `reach` from its middle to where it meets the chest: broad and round at
    # the front (a bell curve, or a slope either side, comes to a point) and easing in at its edge
    bump = lambda d, reach, ease=2.0: np.clip(1 - (d / reach) ** 2, 0, 1) ** ease
    # across: level-ish between the two, rounding away beyond each
    across = np.where(ax < bx, 1 - 0.22 * (1 - ax / bx) ** 2, bump(ax - bx, 0.07))
    # up and down: a full curve easing up into the collarbone above (so the chest above isn't a
    # straight slope), and a rounder, shorter fall below
    dz = co[:, 2] - bz
    updown = np.where(dz > 0, bump(dz, 0.16), bump(dz, 0.07, 1.3))
    front = smoothstep(-nor[:, 1], 0.15, 0.6)
    amount = depth * across * updown * front
    co[:, 1] -= amount
    co[:, 0] += np.sign(co[:, 0]) * 0.18 * amount * smoothstep(ax, 0.5 * bx, bx)
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def boundary_loop_indices(obj):
    """Open edges of a mesh as rings of vertex indices."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    nxt = {}
    for e in bm.edges:
        if e.is_boundary:
            a, b = (v.index for v in e.verts)
            nxt.setdefault(a, []).append(b)
            nxt.setdefault(b, []).append(a)
    bm.free()
    seen, loops = set(), []
    for start in nxt:
        if start in seen:
            continue
        loop, prev, cur = [], None, start
        while cur not in seen:
            seen.add(cur)
            loop.append(cur)
            options = [v for v in nxt[cur] if v != prev and v not in seen]
            if not options:
                break
            prev, cur = cur, options[0]
        if len(loop) > 8:
            loops.append(loop)
    return loops


def thicken(obj, thickness=0.0025):
    """Give a garment a little cloth thickness, so hems, cuffs and the neckline have an edge."""
    mod = obj.modifiers.new("Cloth thickness", "SOLIDIFY")
    mod.thickness = thickness
    mod.offset = -1
    mod.use_rim = True
    mod.use_even_offset = True


def boundary_loops(obj):
    """The open edges of a garment, as ordered rings of world positions."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    edges = [e for e in bm.edges if e.is_boundary]
    nxt = {}
    for e in edges:
        a, b = e.verts
        nxt.setdefault(a, []).append(b)
        nxt.setdefault(b, []).append(a)
    seen, loops = set(), []
    for start in nxt:
        if start in seen:
            continue
        loop, prev, cur = [], None, start
        while cur not in seen:
            seen.add(cur)
            loop.append(cur.co.copy())
            options = [v for v in nxt[cur] if v is not prev and v not in seen]
            if not options:
                break
            prev, cur = cur, options[0]
        if len(loop) > 8:
            loops.append(loop)
    bm.free()
    return loops


def band_from_loop(name, loop, height, out, mat_name, gap_front=0.0, thickness=0.003):
    """A band of cloth standing on a ring of points: a collar or a cuff."""
    centre = sum(loop, Vector()) / len(loop)
    axis = Vector((0, 0, 1)) if height[0] == "up" else height[2]
    rise = height[1]
    verts, faces = [], []
    for p in loop:
        radial = (p - centre)
        radial -= axis * radial.dot(axis)
        radial.normalize()
        verts.append(p + radial * out)
        verts.append(p + radial * (out - 0.002) + axis * rise)
    n = len(loop)
    for i in range(n):
        j = (i + 1) % n
        mid = (loop[i] + loop[j]) / 2 - centre
        if gap_front and mid.y < 0 and abs(mid.x) < gap_front:
            continue
        faces.append((i * 2, j * 2, j * 2 + 1, i * 2 + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(material(mat_name))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    thicken(obj, thickness)
    return obj


def surface_patch(name, tree, x0, x1, z0, z1, lift, mat_name, thickness=0.002, n=8, round_bottom=0.0):
    """A flat piece laid on a garment's front: a pocket, a flap, a placket."""
    rows = []
    for j in range(n + 1):
        z = z0 + (z1 - z0) * j / n
        row = []
        for i in range(n + 1):
            x = x0 + (x1 - x0) * i / n
            # round off the bottom corners
            if round_bottom and j == 0:
                u = abs(2 * i / n - 1)
                z = z0 + round_bottom * u ** 4
            hit = tree.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
            row.append((hit[0] + hit[1] * lift, hit[1]) if hit[0] else None)
        rows.append(row)
    verts, faces = [], []
    index = {}
    for j, row in enumerate(rows):
        for i, cell in enumerate(row):
            if cell:
                index[(i, j)] = len(verts)
                verts.append(cell[0])
    for j in range(n):
        for i in range(n):
            quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if all(q in index for q in quad):
                faces.append(tuple(index[q] for q in quad))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(material(mat_name))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    thicken(obj, -thickness)
    return obj


def stud(name, tree, x, z, radius, mat_name, lift=0.002):
    hit = tree.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=hit[0] + hit[1] * lift)
    b = bpy.context.active_object
    b.name = name
    b.scale = (radius, radius, radius)
    b.rotation_euler = hit[1].to_track_quat("Z", "Y").to_euler()
    b.scale.z = radius * 0.45
    b.data.materials.append(material(mat_name))
    for poly in b.data.polygons:
        poly.use_smooth = True
    return b


def dress_shirt(shirt, body_tree):
    """Band collar, front placket with brass buttons, two flapped chest pockets and cuffs."""
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(shirt, deps)
    loops = boundary_loops(shirt)
    neck = max(loops, key=lambda l: sum(p.z for p in l) / len(l))
    centre = sum(neck, Vector()) / len(neck)
    rx = max(abs(p.x - centre.x) for p in neck)
    ry_front = max(centre.y - p.y for p in neck)
    ry_back = max(p.y - centre.y for p in neck)
    oval = []
    for k in range(48):
        a = 2 * math.pi * k / 48
        ry = ry_front if math.cos(a) > 0 else ry_back
        # a little lower at the front, as a collar sits
        oval.append(Vector((centre.x + math.sin(a) * rx, centre.y - math.cos(a) * ry, centre.z - 0.006 * max(0.0, math.cos(a)))))
    band_from_loop("Collar", oval, ("up", 0.024), 0.002, "Collar", gap_front=0.014)
    cuffs = sorted(loops, key=lambda l: -abs(sum(p.x for p in l) / len(l)))[:2]
    for i, loop in enumerate(cuffs):
        centre = sum(loop, Vector()) / len(loop)
        # up the arm, toward the shoulder
        toward = (Vector((math.copysign(0.18 * B.shoulder, centre.x), 0, B.Z(1.40))) - centre).normalized()
        band_from_loop(f"Cuff {'LR'[i]}", loop, ("arm", 0.032, toward), 0.0035, "Cuff")
    neck_z = sum(p.z for p in neck) / len(neck)
    hem_z = min(sum(p.z for p in l) / len(l) for l in loops)
    surface_patch("Placket", tree, -0.011, 0.011, hem_z + 0.004, neck_z - 0.004, 0.0015, "Trim", n=12)
    for k in range(6):
        z = neck_z - 0.03 - k * (neck_z - hem_z - 0.07) / 5
        stud(f"Button {k + 1}", tree, 0.0, z, 0.0045, "Brass", lift=0.003)
    for side in (-1, 1):
        x0, x1 = side * 0.032 * B.chest, side * 0.098 * B.chest
        surface_patch(f"Pocket {'L' if side > 0 else 'R'}", tree, min(x0, x1), max(x0, x1), B.Z(1.215), B.Z(1.285), 0.003, "Shirt", n=8, round_bottom=0.006)
        surface_patch(f"Pocket flap {'L' if side > 0 else 'R'}", tree, min(x0, x1) - 0.003, max(x0, x1) + 0.003, B.Z(1.262), B.Z(1.292), 0.0055, "Trim", n=8)
        stud(f"Pocket button {'L' if side > 0 else 'R'}", tree, side * 0.065 * B.chest, B.Z(1.27), 0.0035, "Brass", lift=0.007)
    # the cream undershirt showing in the collar's front opening
    surface_patch("Undershirt", body_tree, -0.016, 0.016, neck_z - 0.02, neck_z + 0.014, 0.004, "Undershirt", n=6)


SOLE = 0.008         # the sole's thickness (Pete found a 2 cm slab, then 1.2 cm, too heavy)
SOLE_OUT = 0.0008    # how far it stands out past the boot: just enough to read as a sole


def boot(side, ankle, toe_y, heel_y):
    """A chunky lace-up work boot: a merged ankle, heel, foot and toe box, on a thick lug sole."""
    mb = bpy.data.metaballs.new(f"Boot {side}")
    mb.resolution = 0.006
    mb.render_resolution = 0.006
    mb.threshold = 0.6
    cx, cy = ankle.x, ankle.y
    kb = B.boot
    parts = (
        # (centre y, centre z, radius, size x, size y, size z)
        (cy + 0.004 * kb, 0.115 * kb, 0.050 * kb, 1.0, 1.05, 1.5),       # ankle shaft
        (heel_y - 0.035 * kb, 0.048 * kb, 0.048 * kb, 1.0, 1.0, 0.9),     # heel
        (cy - 0.045 * kb, 0.050 * kb, 0.052 * kb, 1.0, 1.25, 0.85),       # instep
        (toe_y + 0.060 * kb, 0.040 * kb, 0.050 * kb, 1.05, 1.25, 0.70),   # toe box
    )
    for y, z, r, sx, sy, sz in parts:
        el = mb.elements.new(type="ELLIPSOID")
        el.co = (cx, y, z)
        # at this threshold a metaball's surface sits at about 0.58 of its radius
        el.radius = r / 0.58
        el.size_x, el.size_y, el.size_z = sx, sy, sz
    tmp = bpy.data.objects.new(f"Boot {side} source", mb)
    bpy.context.scene.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(deps))
    bpy.data.objects.remove(tmp)
    bpy.data.metaballs.remove(mb)
    me.name = f"Boot {side}"
    # flatten the bottom onto the sole
    for v in me.vertices:
        if v.co.z < SOLE - 0.002:
            v.co.z = SOLE - 0.002
    # the sides come straight down to the sole from the boot's widest, as a boot's upper meets its
    # welt, rather than rounding in under it like a ball's: below the widest, the sides move out to
    # its outline, and the flat underside grows with them, all of a piece
    co = np.array([v.co[:] for v in me.vertices])
    foot = co[co[:, 2] < 0.05, :2].mean(axis=0)
    d = co[:, :2] - foot
    r, ang = np.linalg.norm(d, axis=1), np.arctan2(d[:, 1], d[:, 0])
    bins = np.linspace(-math.pi, math.pi, 49)
    centres = (bins[:-1] + bins[1:]) / 2
    which = np.clip(np.digitize(ang, bins) - 1, 0, 47)

    def outline(sel):
        # a part's reach round the foot, smoothed round it, at each point's own direction
        reach = np.array([r[sel & (which == k)].max(initial=0.0) for k in range(48)])
        reach = np.where(reach > 0, reach, reach[reach > 0].mean())
        reach = np.convolve(np.concatenate([reach[-2:], reach, reach[:2]]), [0.1, 0.2, 0.4, 0.2, 0.1], mode="valid")
        return np.interp(ang, centres, reach, period=2 * math.pi)
    widest = outline((co[:, 2] > 0.012) & (co[:, 2] < 0.05))
    under = co[:, 2] < SOLE - 0.0019
    rim = outline(under)
    w = 1 - smoothstep(co[:, 2], 0.022, 0.04)
    new_r = np.where(under, r * np.maximum(1.0, widest / np.maximum(rim, 1e-6)),
                     np.where(r < widest, r + (widest - r) * w, r))
    co[:, :2] = foot + d * (new_r / np.maximum(r, 1e-6))[:, None]
    me.vertices.foreach_set("co", co.ravel())
    me.update()
    me.materials.append(material("Boots"))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(f"Boot {side}", me)
    bpy.context.scene.collection.objects.link(obj)
    # the sole: the boot's outline where they meet, just proud of it all round, and thin (traced
    # from the boot's widest point lower down, it stood out as a ledge under the rounded toe)
    pts = np.array([(v.co.x, v.co.y) for v in me.vertices if v.co.z < SOLE + 0.004])
    centre = pts.mean(axis=0)
    angles = np.arctan2(pts[:, 1] - centre[1], pts[:, 0] - centre[0])
    radii = np.linalg.norm(pts - centre, axis=1)
    ring = []
    for a in np.linspace(-math.pi, math.pi, 48, endpoint=False):
        near = np.abs((angles - a + math.pi) % (2 * math.pi) - math.pi) < 0.12
        r = radii[near].max() if near.any() else radii.mean()
        ring.append((centre[0] + math.cos(a) * (r + SOLE_OUT), centre[1] + math.sin(a) * (r + SOLE_OUT)))
    verts = [(x, y, 0.0) for x, y in ring] + [(x, y, SOLE) for x, y in ring]
    n = len(ring)
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    sme = bpy.data.meshes.new(f"Sole {side}")
    sme.from_pydata(verts, [], faces)
    sme.materials.append(material("Sole"))
    sole = bpy.data.objects.new(f"Sole {side}", sme)
    bpy.context.scene.collection.objects.link(sole)
    bevel = sole.modifiers.new("Rounded", "BEVEL")
    bevel.width = 0.002
    bevel.segments = 2
    # laces: four short bars across the instep
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(obj, deps)
    for k in range(4):
        y = cy - (0.020 + k * 0.019) * B.boot
        hit = tree.ray_cast(Vector((cx, y, 0.4)), Vector((0, 0, -1)))
        if hit[0] is None:
            continue
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=1, depth=1, location=hit[0] + hit[1] * 0.002)
        lace = bpy.context.active_object
        lace.name = f"Lace {side} {k + 1}"
        lace.rotation_euler = (0, math.pi / 2, (0.25 if k % 2 else -0.25))
        lace.scale = (0.0018, 0.0018, 0.030 * B.boot)
        lace.data.materials.append(material("Laces"))
    return obj


def make_boots(foot_landmarks):
    for side, (ankle, toe_y, heel_y) in foot_landmarks.items():
        boot(side, ankle, toe_y, heel_y)


def foot_landmarks(body):
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    foot = set()
    for poly in me.polygons:
        if sets[poly.index] in FOOT_SETS:
            foot.update(poly.vertices)
    foot = np.array(sorted(foot))
    marks = {}
    for side in (-1, 1):
        f = co[foot[np.sign(co[foot, 0]) == side]]
        ankle = f[f[:, 2] > B.Z(0.09)].mean(axis=0)
        marks["L" if side > 0 else "R"] = (Vector(ankle), f[:, 1].min(), f[:, 1].max())
    return marks


def mouth_height(body):
    """Where the mouth line goes on the base body: 1.535 on his; on another body, as far up the
    lower-lip region (face set 48) as his is."""
    if B.kind == "male":
        return 1.535
    me = body.data
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    z = np.array([p.center.z for p in me.polygons])[sets == 48]
    return float(z.min() + 0.684 * (z.max() - z.min()))


STYLES_ONLY = None      # a list of hairstyle names to build just those (for quick review)


def main(out, kind=None):
    body = bpy.data.objects["Body"]
    kind = kind or which_body(body)
    configure(kind, base_marks(body))
    print("BODY", kind, B.marks)
    mouth_z = mouth_height(body)
    for poly in body.data.polygons:
        poly.use_smooth = True
    feet = foot_landmarks(body)
    relax_hands(body)
    scale_head(body)
    shrink_ears(body, B.ears)
    shape_face(body)
    # the lips thin toward the groove between them, where the base body has it
    mouth_z = groove(head_bvh(body), CHIN_Z + (mouth_z - CHIN_Z) * HEAD_SCALE, 0.0, 0.006)
    shape_lips(body, mouth_z)
    slim_torso(body, B.slim)
    if B.kind == "male":
        relax_male_torso(body)
    paint_and_puff(body)
    if B.kind == "male":
        slim_male_thighs(body)
    paint_eyes(body)
    tree = head_bvh(body)
    bpy.context.view_layer.update()
    eye_z = body.children[0].matrix_world.translation.z
    add_brows(body, tree, eye_z)
    add_mouth(tree, mouth_z)
    # garments: the clothed parts of the body become their own pieces, and the boots are rebuilt
    shirt = split_by_material(body, ["Shirt", "Undershirt"], "Shirt")
    trousers = split_by_material(body, ["Trousers"], "Trousers")
    split_by_material(body, ["Boots"], "Old feet")
    bpy.data.objects.remove(bpy.data.objects["Old feet"])
    tidy_garment(shirt, 60, {"bottom", "top", "sides"}, iron=25, repuff=0.004)
    tidy_garment(trousers, 20, {"bottom", "top"})
    straight_legs(trousers)
    shape_bust(shirt)
    outfits.K = sys.modules[__name__]
    outfits.mark_sleeves(shirt)
    for garment in (shirt, trousers):
        thicken(garment)
    dress_shirt(shirt, tree)
    make_boots(feet)
    # the hairstyles, laid on the finished figure so long hair rests on the shirt and collar
    deps = bpy.context.evaluated_depsgraph_get()
    clothes = [BVHTree.FromObject(bpy.data.objects[n], deps) for n in ("Shirt", "Collar", "Trousers")]
    hair_styles.build_all(body, shirt, head_bvh(body), clothes, eye_z, sys.modules[__name__], only=STYLES_ONLY)
    # the work vest's pieces, the hat and the scarf (the game shows the chosen ones)
    outfits.build_all(body, shirt, eye_z, sys.modules[__name__])
    # the rig script reads these to place the joints on this body
    bpy.context.scene["colonist_body"] = kind
    bpy.context.scene["colonist_marks"] = list(B.marks)
    bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
    print("BUILT", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    if "--styles" in argv:
        STYLES_ONLY = argv[argv.index("--styles") + 1].split(",")
        argv = argv[:argv.index("--styles")]
    main(argv[0], argv[1] if len(argv) > 1 else None)
