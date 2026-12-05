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
        target = np.where(z < 0.50, 0.064, 0.064 + (z - 0.50) * 0.09)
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
    smooth_region(body, regions, {"Trousers"}, 6)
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


def hair_lock(name, tree, centre, start_elev, end_elev, azim0, sweep, lift, width, flat=0.5, segments=24, sides=12):
    """One clump of hair: a flattened, tapered tube that follows the scalp from the hairline
    up and back over the crown, lifted off the skull by lift(t)."""
    path = []
    for i in range(segments + 1):
        t = i / segments
        elev = math.radians(start_elev + (end_elev - start_elev) * t)
        az = math.radians(azim0 + sweep * t)
        d = Vector((math.sin(az) * math.cos(elev), -math.cos(az) * math.cos(elev), math.sin(elev)))
        hit = tree.ray_cast(centre + d * 0.4, -d)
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
    locks = ((-44, 52, 0.056, 0.010, 58), (-20, 56, 0.064, 0.016, 54), (4, 52, 0.064, 0.018, 52),
             (26, 44, 0.058, 0.014, 55), (46, 32, 0.048, 0.008, 60))
    for i, (az, sweep, width, rise, start) in enumerate(locks):
        # rooted in the short hair at the hairline, lifting up off the forehead into the
        # quiff within the first third, then lying back over the crown
        def lift(t, rise=rise):
            up = min(1.0, t / 0.3) ** 0.6
            return 0.006 + 0.010 * min(1.0, t * 2) + rise * up * (1 - 0.65 * max(0.0, (t - 0.3) / 0.7))
        hair_lock(f"Hair lock {i + 1}", tree, centre, start, 132, az, sweep, lift, width, flat=0.6)


def main(out):
    body = bpy.data.objects["Body"]
    for poly in body.data.polygons:
        poly.use_smooth = True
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
    bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
    print("BUILT", out)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0])
