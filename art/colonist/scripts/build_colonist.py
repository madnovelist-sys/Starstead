"""Build the Starstead colonist from the extracted stylized base body.

    Blender --background base-male.blend --python build_colonist.py -- OUT.blend

First pass (proportions and colour blocking): smooth the body, bring the head to the
model sheet's size, puff the clothed areas out a little so they read as garments,
paint skin, shirt, trousers and boots, and add eyes, brows and a first hair mass.
Garments, hairstyles, face sliders and the rig come in later passes.
"""
import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

# The game's default look (models3d.js makeHuman): skin, jacket, hair and work trousers.
COLOURS = {
    "Skin": "#e0b08a",
    "Shirt": "#c9764a",
    "Undershirt": "#efe3c8",
    "Trousers": "#484f55",
    "Boots": "#6b4a32",
    "Hair": "#5a3a26",
    "Brows": "#3c2a1e",
    "Sclera": "#f2ece0",
    "Iris": "#6a4a30",
    "Pupil": "#1e1712",
    "Lips": "#c28466",
    "Trim": "#a9633e",       # the jacket colour x 0.84, as the game darkens it for trim
    "Brass": "#ae9571",
    "Sole": "#372f26",
    "Laces": "#ac9374",
}
HEAD_SCALE = 0.88          # about 6.3 heads tall without hair, as on the model sheet
CHIN_Z, NECK_Z = 1.475, 1.41
SHIRT_HEM_Z, BOOT_TOP_Z, COLLAR_Z = 0.93, 0.13, 1.43
PUFF = {"Shirt": 0.009, "Undershirt": 0.004, "Trousers": 0.006, "Boots": 0.022}

HEAD_SETS = {6, 27, 28, 29, 37, 44, 45, 46, 47, 48, 49}
HAND_SETS = set(range(272, 287)) | {359}
SHIRT_SETS = {259, 260, 262, 263}
LEG_SETS = {256, 257}
FOOT_SETS = {288} | set(range(316, 323))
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
    legs &= co[:, 2] < 0.82
    bins = np.arange(0.10, 0.84, 0.02)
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
        target = np.where(z < 0.50, 0.060, 0.060 + (z - 0.50) * 0.085)
        k = 0.012
        new_r = k * np.log(np.exp(r / k) + np.exp(target / k))
        # fade the effect out at the top of the thigh
        w = 1 - smoothstep(z, 0.70, 0.82)
        new_r = r + (new_r - r) * w
        co[idx, :2] = centre + d * (new_r / np.maximum(r, 1e-6))[:, None]
    me.vertices.foreach_set("co", co.ravel())
    me.update()


def slim_torso(body, amount=0.95):
    """The base body is heroic; the reference is a slim young man. Narrow the chest and shoulders."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    w = smoothstep(co[:, 2], 0.85, 1.05) * (1 - smoothstep(co[:, 2], 1.40, 1.47))
    co[:, 0] *= 1 + (amount - 1) * w
    me.vertices.foreach_set("co", co.ravel())
    me.update()


# Each finger's segments, knuckle to tip, as base-mesh face sets; 273 is the palm, 359 the thumb's root.
FINGERS = {
    "index": (278, 283, 282), "middle": (277, 279, 272), "ring": (280, 274, 275),
    "little": (281, 286, 276), "thumb": (285, 284),
}
# a relaxed hand: each joint bends a little more toward the little finger (degrees, knuckle first)
CURL = {"index": (8, 14, 7), "middle": (10, 17, 9), "ring": (12, 20, 10), "little": (14, 23, 11), "thumb": (6, 12)}
PALM, THUMB_ROOT = 273, 359


def rotate_about(points, pivot, axis, angles):
    """Rotate each point about the line through `pivot` along `axis` by its own angle (radians)."""
    axis = axis / np.linalg.norm(axis)
    p = points - pivot
    c, s = np.cos(angles)[:, None], np.sin(angles)[:, None]
    return pivot + p * c + np.cross(axis, p) * s + axis * (p @ axis)[:, None] * (1 - c)


def relax_hands(body):
    """The base mesh holds its hands flat with the fingers spread. Curl the fingers gently and
    draw them together, so the hands hang the way a resting hand does."""
    me = body.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    verts_of = {}
    for poly in me.polygons:
        verts_of.setdefault(int(sets[poly.index]), set()).update(poly.vertices)
    edges = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", edges)
    a, b = edges[0::2], edges[1::2]
    degree = np.bincount(np.concatenate([a, b]), minlength=len(co)).astype(np.float64)
    degree[degree == 0] = 1

    def soften(w, passes=3):
        """Blend a 0/1 weight across a few rings of neighbours, so joints bend without a crease."""
        for _ in range(passes):
            total = np.zeros_like(w)
            np.add.at(total, a, w[b])
            np.add.at(total, b, w[a])
            w = 0.5 * w + 0.5 * total / degree
        return w

    for side in (-1, 1):
        mine = co[:, 0] * side > 0.2
        part = {s: np.array(sorted(i for i in verts_of[s] if mine[i])) for s in [PALM, THUMB_ROOT, *sum(FINGERS.values(), ())]}

        def joint(s1, s2):
            return co[np.intersect1d(part[s1], part[s2])].mean(axis=0)
        hand = np.concatenate([part[PALM], *(part[s] for s in sum(FINGERS.values(), ()))])
        centre = co[hand].mean(axis=0)
        normal = np.linalg.svd(co[hand] - centre)[2][2]
        if normal[0] * side > 0:          # the palm faces the leg
            normal = -normal
        mcp = {f: joint(PALM if f != "thumb" else THUMB_ROOT, segs[0]) for f, segs in FINGERS.items()}
        direction = {f: co[part[segs[-1]]].mean(axis=0) - mcp[f] for f, segs in FINGERS.items()}
        direction = {f: d / np.linalg.norm(d) for f, d in direction.items()}
        middle = direction["middle"]
        moved = co.copy()
        for f, segs in FINGERS.items():
            d = direction[f]
            curl_axis = np.cross(d, normal)
            joints = [mcp[f]] + [joint(segs[k], segs[k + 1]) for k in range(len(segs) - 1)]
            # the finger's segments beyond each joint, softened across the joint
            beyond = []
            for k in range(len(segs)):
                w = np.zeros(len(co))
                for s in segs[k:]:
                    w[part[s]] = 1.0
                beyond.append(soften(w, 4 if k == 0 else 2))
            # tip first, so each rotation carries the bends below it
            for k in reversed(range(len(segs))):
                sel = beyond[k] > 1e-3
                angles = math.radians(CURL[f][k]) * beyond[k][sel]
                moved[sel] = rotate_about(moved[sel], joints[k], curl_axis, angles)
            if f != "thumb":
                # close the fan: turn the finger in the palm's plane, partway toward the middle finger
                spread = math.atan2(np.dot(normal, np.cross(middle, d)), np.dot(middle, d))
                sel = beyond[0] > 1e-3
                moved[sel] = rotate_about(moved[sel], joints[0], normal, -0.45 * spread * beyond[0][sel])
        co[mine] = moved[mine]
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


def shrink_ears(body, amount=0.85):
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


def paint_eyes(body):
    """Sclera, a brown iris and a dark pupil, by angle from the eye's forward axis (-Y)."""
    for eye in body.children:
        me = eye.data
        me.materials.clear()
        for name in ("Sclera", "Iris", "Pupil"):
            me.materials.append(material(name))
        idx = []
        for poly in me.polygons:
            d = Vector(poly.center).normalized()
            angle = math.degrees(d.angle(Vector((0, -1, 0))))
            idx.append(2 if angle < 13 else 1 if angle < 30 else 0)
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


def add_brows(body, tree, eye_z):
    for side in (-1, 1):
        pts, widths = [], []
        for i in range(14):
            t = i / 13
            x = side * (0.012 + 0.058 * t)
            # a gentle arch, highest two-thirds of the way out, dropping at the tail
            z = eye_z + 0.040 + 0.008 * math.sin(math.pi * min(1.0, t * 1.25)) - 0.006 * t
            pts.append((x, z))
            widths.append(0.0105 * (1 - 0.55 * t) + 0.002)
        surface_strip(f"Brow.{'L' if side > 0 else 'R'}", tree, pts, widths, 0.0012, "Brows")


def add_mouth(tree, mouth_z):
    pts = [(x, mouth_z - 0.003 * (1 - (x / 0.022) ** 2)) for x in np.linspace(-0.022, 0.022, 11)]
    widths = [0.0022 + 0.0016 * (1 - abs(x) / 0.022) for x, _ in pts]
    surface_strip("Mouth", tree, pts, widths, 0.0006, "Lips", thickness=0.0006)


def hair_shell(body, eye_z):
    """Short hair over the scalp: a hairline that arches over the forehead, dips to the
    sideburns, clears the ears and tapers at the nape; thin at the sides, fuller on top."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    sets_layer = bm.faces.layers.int.get(".sculpt_face_set")
    head_centre = Vector((0, -0.005, eye_z + 0.03))
    keep = set()
    for f in bm.faces:
        if f[sets_layer] not in (44, 37, 27, 28, 46):
            continue
        c = f.calc_center_median()
        d = c - head_centre
        azim = math.atan2(d.x, -d.y)          # 0 at the face, +-pi at the back
        front = math.cos(azim)
        side = abs(math.sin(azim))
        if front > 0.35:
            # forehead: an arch, highest in the middle, a touch lower at the temples
            line = eye_z + 0.096 - 0.024 * (abs(d.x) / 0.07) ** 2
        elif front > -0.2:
            # temples and sideburns in front of the ear, short hair above it
            line = eye_z - 0.012 if d.y < -0.035 else eye_z + 0.012
        else:
            # behind the ears down to the nape
            line = eye_z - 0.075
        ear_zone = abs(d.x) > 0.055 and -0.04 < d.y < 0.05 and c.z < eye_z + 0.012
        if c.z > line and not ear_zone:
            keep.add(f)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep], context="FACES")
    bm.normal_update()
    # how many rings in from the hairline each vertex is, so the hair thins to nothing at the edge
    rings = {v: 0 for v in bm.verts if any(e.is_boundary for e in v.link_edges)}
    frontier = list(rings)
    while frontier:
        nxt = []
        for v in frontier:
            for e in v.link_edges:
                o = e.other_vert(v)
                if o not in rings:
                    rings[o] = rings[v] + 1
                    nxt.append(o)
        frontier = nxt
    top = max(v.co.z for v in bm.verts)
    moves = []
    for v in bm.verts:
        up = max(0.0, v.normal.z)
        height = max(0.0, (v.co.z - (eye_z + 0.02)) / (top - eye_z - 0.02))
        vol = 0.003 + 0.012 * up ** 1.2 * height + 0.004 * height
        taper = min(1.0, rings.get(v, 6) / 4) ** 0.7
        moves.append((v, v.normal * (vol * taper + 0.0004)))
    for v, m in moves:
        v.co += m
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=-0.0025)
    me = bpy.data.meshes.new("Hair")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material("Hair"))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new("Hair", me)
    bpy.context.scene.collection.objects.link(obj)
    sub = obj.modifiers.new("Smooth", "SUBSURF")
    sub.levels = sub.render_levels = 1
    return obj, top


def hair_lock(name, tree, centre, start_elev, end_elev, lane, drift, lift, width, flat=0.5, segments=24, sides=12):
    """One clump of hair: a flattened, tapered tube that runs in its own lane (x = lane,
    drifting sideways by `drift`) from the hairline up and back over the crown, lifted
    off the skull by lift(t)."""
    path = []
    for i in range(segments + 1):
        t = i / segments
        elev = math.radians(start_elev + (end_elev - start_elev) * t)
        d = Vector((0.0, -math.cos(elev), math.sin(elev)))
        x = lane + drift * t
        origin = centre + Vector((x, 0, 0)) + d * 0.4
        hit = tree.ray_cast(origin, -d)
        if hit[0] is None:
            continue
        path.append((hit[0] + hit[1] * lift(t), hit[1], t))
    verts, faces = [], []
    for i, (p, n, t) in enumerate(path):
        a = path[max(i - 1, 0)][0]
        b = path[min(i + 1, len(path) - 1)][0]
        along = (b - a).normalized()
        across = n.cross(along).normalized()
        up = along.cross(across).normalized()
        w = width * (math.sin(math.pi * (0.12 + 0.88 * t)) ** 0.6) + 0.001
        h = w * flat
        for k in range(sides):
            ang = 2 * math.pi * k / sides
            verts.append(p + across * math.cos(ang) * w / 2 + up * math.sin(ang) * h / 2)
    rings = len(path)
    for i in range(rings - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(range(sides))[::-1])
    faces.append(tuple((rings - 1) * sides + k for k in range(sides)))
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(material("Hair"))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    sub = obj.modifiers.new("Smooth", "SUBSURF")
    sub.levels = sub.render_levels = 1
    return obj


def add_hair(body, tree, eye_z):
    """The reference cut: short sides and back, and a quiff swept up and over to one side."""
    shell, top = hair_shell(body, eye_z)
    centre = Vector((0, 0.0, eye_z + 0.025))
    # (azimuth at the hairline, sweep across the crown, width, how high the quiff lifts)
    # (lane, sideways drift, width, rise, where it starts): five lanes across the head,
    # all swept the same way, fullest at the front
    locks = ((-0.056, 0.016, 0.050, 0.010, 60), (-0.030, 0.020, 0.056, 0.016, 54), (-0.002, 0.022, 0.058, 0.019, 52),
             (0.026, 0.020, 0.056, 0.016, 54), (0.052, 0.014, 0.048, 0.010, 60))
    for i, (az, sweep, width, rise, start) in enumerate(locks):
        # rooted in the short hair at the hairline, lifting up off the forehead into the
        # quiff within the first third, then lying back over the crown
        def lift(t, rise=rise):
            up = min(1.0, t / 0.3) ** 0.6
            return 0.006 + 0.010 * min(1.0, t * 2) + rise * up * (1 - 0.65 * max(0.0, (t - 0.3) / 0.7))
        hair_lock(f"Hair lock {i + 1}", tree, centre, start, 116, az, sweep, lift, width, flat=0.6)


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
    band_from_loop("Collar", oval, ("up", 0.024), 0.002, "Shirt", gap_front=0.014)
    cuffs = sorted(loops, key=lambda l: -abs(sum(p.x for p in l) / len(l)))[:2]
    for i, loop in enumerate(cuffs):
        centre = sum(loop, Vector()) / len(loop)
        # up the arm, toward the shoulder
        toward = (Vector((math.copysign(0.18, centre.x), 0, 1.40)) - centre).normalized()
        band_from_loop(f"Cuff {'LR'[i]}", loop, ("arm", 0.032, toward), 0.0035, "Trim")
    neck_z = sum(p.z for p in neck) / len(neck)
    hem_z = min(sum(p.z for p in l) / len(l) for l in loops)
    surface_patch("Placket", tree, -0.011, 0.011, hem_z + 0.004, neck_z - 0.004, 0.0015, "Trim", n=12)
    for k in range(6):
        z = neck_z - 0.03 - k * (neck_z - hem_z - 0.07) / 5
        stud(f"Button {k + 1}", tree, 0.0, z, 0.0045, "Brass", lift=0.003)
    for side in (-1, 1):
        x0, x1 = side * 0.032, side * 0.098
        surface_patch(f"Pocket {'L' if side > 0 else 'R'}", tree, min(x0, x1), max(x0, x1), 1.215, 1.285, 0.003, "Shirt", n=8, round_bottom=0.006)
        surface_patch(f"Pocket flap {'L' if side > 0 else 'R'}", tree, min(x0, x1) - 0.003, max(x0, x1) + 0.003, 1.262, 1.292, 0.0055, "Trim", n=8)
        stud(f"Pocket button {'L' if side > 0 else 'R'}", tree, side * 0.065, 1.27, 0.0035, "Brass", lift=0.007)
    # the cream undershirt showing in the collar's front opening
    surface_patch("Undershirt", body_tree, -0.016, 0.016, neck_z - 0.02, neck_z + 0.014, 0.004, "Undershirt", n=6)


def boot(side, ankle, toe_y, heel_y):
    """A chunky lace-up work boot: a merged ankle, heel, foot and toe box, on a thick lug sole."""
    mb = bpy.data.metaballs.new(f"Boot {side}")
    mb.resolution = 0.006
    mb.render_resolution = 0.006
    mb.threshold = 0.6
    cx, cy = ankle.x, ankle.y
    length = heel_y - toe_y
    parts = (
        # (centre y, centre z, radius, size x, size y, size z)
        (cy + 0.004, 0.115, 0.050, 1.0, 1.05, 1.5),       # ankle shaft
        (heel_y - 0.035, 0.048, 0.048, 1.0, 1.0, 0.9),     # heel
        (cy - 0.045, 0.050, 0.052, 1.0, 1.25, 0.85),       # instep
        (toe_y + 0.060, 0.040, 0.050, 1.05, 1.25, 0.70),   # toe box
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
        if v.co.z < 0.016:
            v.co.z = 0.016
    me.materials.append(material("Boots"))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(f"Boot {side}", me)
    bpy.context.scene.collection.objects.link(obj)
    # the sole: the boot's footprint, a little proud of it all round, 2 cm thick
    pts = np.array([(v.co.x, v.co.y) for v in me.vertices if v.co.z < 0.03])
    centre = pts.mean(axis=0)
    angles = np.arctan2(pts[:, 1] - centre[1], pts[:, 0] - centre[0])
    radii = np.linalg.norm(pts - centre, axis=1)
    ring = []
    for a in np.linspace(-math.pi, math.pi, 48, endpoint=False):
        near = np.abs((angles - a + math.pi) % (2 * math.pi) - math.pi) < 0.12
        r = radii[near].max() if near.any() else radii.mean()
        ring.append((centre[0] + math.cos(a) * (r + 0.006), centre[1] + math.sin(a) * (r + 0.006)))
    verts = [(x, y, 0.0) for x, y in ring] + [(x, y, 0.02) for x, y in ring]
    n = len(ring)
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    sme = bpy.data.meshes.new(f"Sole {side}")
    sme.from_pydata(verts, [], faces)
    sme.materials.append(material("Sole"))
    sole = bpy.data.objects.new(f"Sole {side}", sme)
    bpy.context.scene.collection.objects.link(sole)
    bevel = sole.modifiers.new("Rounded", "BEVEL")
    bevel.width = 0.004
    bevel.segments = 2
    # laces: four short bars across the instep
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(obj, deps)
    for k in range(4):
        y = cy - 0.020 - k * 0.019
        hit = tree.ray_cast(Vector((cx, y, 0.4)), Vector((0, 0, -1)))
        if hit[0] is None:
            continue
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=1, depth=1, location=hit[0] + hit[1] * 0.002)
        lace = bpy.context.active_object
        lace.name = f"Lace {side} {k + 1}"
        lace.rotation_euler = (0, math.pi / 2, (0.25 if k % 2 else -0.25))
        lace.scale = (0.0018, 0.0018, 0.030)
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
        ankle = f[f[:, 2] > 0.09].mean(axis=0)
        marks["L" if side > 0 else "R"] = (Vector(ankle), f[:, 1].min(), f[:, 1].max())
    return marks


def main(out):
    body = bpy.data.objects["Body"]
    for poly in body.data.polygons:
        poly.use_smooth = True
    feet = foot_landmarks(body)
    relax_hands(body)
    scale_head(body)
    shrink_ears(body)
    slim_torso(body)
    paint_and_puff(body)
    paint_eyes(body)
    tree = head_bvh(body)
    bpy.context.view_layer.update()
    eye_z = body.children[0].matrix_world.translation.z
    add_brows(body, tree, eye_z)
    add_mouth(tree, CHIN_Z + (1.535 - CHIN_Z) * HEAD_SCALE)
    add_hair(body, tree, eye_z)
    # garments: the clothed parts of the body become their own pieces, and the boots are rebuilt
    shirt = split_by_material(body, ["Shirt", "Undershirt"], "Shirt")
    trousers = split_by_material(body, ["Trousers"], "Trousers")
    split_by_material(body, ["Boots"], "Old feet")
    bpy.data.objects.remove(bpy.data.objects["Old feet"])
    tidy_garment(shirt, 60, {"bottom", "top", "sides"}, iron=25, repuff=0.004)
    tidy_garment(trousers, 20, {"bottom", "top"})
    for garment in (shirt, trousers):
        thicken(garment)
    dress_shirt(shirt, tree)
    make_boots(feet)
    bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
    print("BUILT", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0])
