"""The twelve hairstyles, built on whichever body build_colonist.py is making.

Each style is its own set of pieces named "Hair <style> ...", so the game can show the one a
colonist has chosen. The look follows Pete's model sheets: hair made of big strand locks, each
a tapered ribbon with a pointed tip, laid over one another so the ink finds the grooves between
them. The pieces:

- a cap: the scalp above a hairline, lifted off the skull, thinning to nothing at the edge, so
  no skin shows between the locks (buzzed hair is only this, in the stubble colour);
- locks: tapered, flattened ribbons laid along the skull through a few key points (quiffs,
  parts, combed-back tops, the sides and nape);
- sheets: a continuous fall of hair for long and wavy cuts, with locks laid down over it;
- masses: curl clusters, buns, braids, and the brass bands and clips.

At the sides of the head, above and behind the ears, every piece lies closer and flatter than
on top (Head.hug): standing out there, hair looked like a helmet. Long hair falls just outside
the ears. Fringes end in one even, soft line.

The style names are the game's (content.py APPEARANCE_OPTIONS), so saved looks keep theirs.
Bald, the thirteenth choice there, is no hair at all, so it has nothing here.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

STYLES = ["short", "long", "curly", "long-curly", "bun", "cropped", "braid", "side-part", "tied-back", "coils", "wavy", "undercut", "shaved"]

K = None          # build_colonist, for its materials, helpers and the body profile (set by build_all)
SIDE_HUG = 0.54   # at the sides of the head, hair stands this much less far off it than on top
EAR_ROOM = 0.004  # how far outside the ear long hair falls


def smoothstep(x, a, b):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ pieces

def _finish(name, verts, faces, subsurf=1, material="Hair"):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.materials.append(K.material(material))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    if subsurf:
        sub = obj.modifiers.new("Smooth", "SUBSURF")
        sub.levels = sub.render_levels = subsurf
    return obj


def cap(name, body, eye_z, front=0.078, arch=-0.008, temple=-0.016, above_ear=0.014, nape=-0.075,
        base=0.003, top=0.012, rise=0.004, thick=0.0025, ears=True, volume=None, taper=4, samples=None,
        material="Hair", subsurf=1, keep=None):
    """The scalp above a hairline, lifted by `base` everywhere, up to `top` more on the crown.
    volume(co, normal), if given, sets the lift instead. The lift thins to nothing over `taper`
    rings in from the hairline. If `samples` is a list, the outer surface's points go into it as
    (point, normal, lift). keep(point), if given, picks a part of the scalp."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    sets_layer = bm.faces.layers.int.get(".sculpt_face_set")
    head_centre = Vector((0, -0.005, eye_z + 0.03))
    kept = set()
    for f in bm.faces:
        if f[sets_layer] not in (44, 37, 27, 28, 46):
            continue
        c = f.calc_center_median()
        d = c - head_centre
        azim = math.atan2(d.x, -d.y)
        fr = math.cos(azim)
        if fr > 0.35:
            line = eye_z + front - arch * (abs(d.x) / 0.07) ** 2
        elif fr > -0.2:
            line = eye_z + temple if d.y < -0.035 else eye_z + above_ear
        else:
            line = eye_z + nape
        ear_zone = ears and abs(d.x) > 0.055 and -0.04 < d.y < 0.05 and c.z < eye_z + 0.012
        if c.z > line and not ear_zone and (keep is None or keep(c)):
            kept.add(f)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in kept], context="FACES")
    bm.normal_update()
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
    crown = max(v.co.z for v in bm.verts)
    moves = []
    for v in bm.verts:
        up = max(0.0, v.normal.z)
        height = max(0.0, (v.co.z - (eye_z + 0.02)) / (crown - eye_z - 0.02))
        vol = volume(v.co, v.normal) if volume else base + top * up ** 1.2 * height + rise * height
        edge = min(1.0, rings.get(v, taper + 2) / taper)
        edge = edge * edge * (3 - 2 * edge) if volume else edge ** 0.7
        moves.append((v, v.normal * (vol * edge + 0.0004), vol * edge))
    for v, m, lift in moves:
        v.co += m
        if samples is not None and lift > 0:
            samples.append((v.co.copy(), v.normal.copy(), lift))
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=-thick)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(K.material(material))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    if subsurf:
        sub = obj.modifiers.new("Smooth", "SUBSURF")
        sub.levels = sub.render_levels = subsurf
    return obj


def spline(points, n):
    """n points along a Catmull-Rom curve through `points`."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    out = []
    segs = len(p) - 3
    for i in range(n):
        u = i / (n - 1) * segs
        k = min(int(u), segs - 1)
        t = u - k
        a, b, c, d = p[k], p[k + 1], p[k + 2], p[k + 3]
        out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3))
    return out


def tube(name, path, width, flat, centre, sides=8, subsurf=1, material="Hair", root=0.26):
    """A clump along `path` (a list of points), `width(t)` across and `flat` as deep (a number,
    or a function of the point on the path), its flat side facing away from `centre` (a point,
    or a function of the point). Over the first `root` of its length it thickens from a quarter
    of that, growing out of the scalp."""
    verts, faces = [], []
    prev_out = None
    for i, p in enumerate(path):
        t = i / (len(path) - 1)
        a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        along = (b - a).normalized()
        c = centre(p) if callable(centre) else centre
        out = p - c
        out -= along * out.dot(along)
        if out.length < 1e-6:
            out = prev_out or Vector((0, 1, 0))
        out.normalize()
        prev_out = out
        across = along.cross(out).normalized()
        w = width(t)
        deep = w * (flat(p) if callable(flat) else flat) * (0.25 + 0.75 * min(1.0, t / root) ** 0.7 if root else 1.0)
        for k in range(sides):
            ang = 2 * math.pi * k / sides
            s_ang = math.sin(ang)
            y_prof = 0.68 * (max(0.0, s_ang) ** 0.85) if s_ang >= 0 else 0.24 * s_ang
            verts.append(p + across * math.cos(ang) * w / 2 + out * y_prof * deep)
    rings = len(path)
    for i in range(rings - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(range(sides))[::-1])
    faces.append(tuple((rings - 1) * sides + k for k in range(sides)))
    return _finish(name, verts, faces, subsurf, material)


def frame(normal, spin=0.0):
    """A rotation whose z axis is `normal`, turned `spin` radians about it."""
    return normal.to_track_quat("Z", "Y").to_matrix() @ Matrix.Rotation(spin, 3, "Z")


def balls(name, specs, material="Hair", segments=12, rings=8, subsurf=0):
    """Ellipsoids as one mesh: specs are (centre, radii, rotation), the rotation a 3x3 matrix
    whose columns are the ellipsoid's axes."""
    bm = bmesh.new()
    for c, radii, rot in specs:
        m = Matrix.Translation(c) @ rot.to_4x4() @ Matrix.Diagonal((*radii, 1.0))
        bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=1.0, matrix=m)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(K.material(material))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    if subsurf:
        sub = obj.modifiers.new("Smooth", "SUBSURF")
        sub.levels = sub.render_levels = subsurf
    return obj


def taper(w0, root=0.7, peak=0.22, tip=0.0012, power=1.6):
    """A lock's width along it: `root` of the full width where it grows, full by `peak`, then
    narrowing to a point."""
    return lambda t: w0 * (root + (1 - root) * min(1.0, t / peak)) * (1 - t ** power) + tip


# ------------------------------------------------------------------ placing things on the head

def _coords(obj):
    me = obj.data
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


class Head:
    """Where things are on this head. `tree` is the body's (for the skull); `others` are the
    clothes', so hair that falls to the shoulders rests on the shirt and clears the collar."""

    def __init__(self, body, shirt, tree, others, eye_z):
        self.tree, self.trees, self.eye_z = tree, [tree, *others], eye_z
        self.centre = Vector((0, -0.005, eye_z + 0.03))
        co = _coords(body)
        head = co[co[:, 2] > eye_z - 0.02]
        self.top = float(head[:, 2].max())
        self.back = float(head[:, 1].max())
        self.half = float(np.abs(head[np.abs(head[:, 1]) < 0.04][:, 0]).max())
        # the shoulders: the highest point of the shirt well out to the side
        sc = _coords(shirt)
        self.shoulder_z = float(sc[(np.abs(sc[:, 0]) > 0.12) & (np.abs(sc[:, 0]) < 0.17), 2].max())
        top = sc[(np.abs(sc[:, 0]) > 0.06) & (np.abs(sc[:, 0]) < 0.16) & (sc[:, 2] > self.shoulder_z - 0.06)]
        self.back_of_shoulders = float(top[:, 1].max()) + 0.012

    def on_skull(self, d, lift=0.0):
        """Where the ray from outside along -d meets the head, lifted off it along its normal."""
        d = Vector(d).normalized()
        hit = self.tree.ray_cast(self.centre + d * 0.4, -d)
        if hit[0] is None:
            return None, None
        return hit[0] + hit[1] * lift, hit[1]

    def axis(self, p):
        """What a lock's flat side faces away from: the head's centre on the head, the body's
        upright axis below it."""
        return self.centre if p.z > self.centre.z else Vector((0, self.centre.y, p.z))

    def hug(self, d):
        """How far hair stands off the head in direction `d` (from the head's centre), next to
        how far it stands on top: at the sides, above and behind the ears, it lies close, as hair
        does there (it was standing out like a helmet), and it rises to full over the top."""
        d = Vector(d).normalized()
        side = smoothstep(abs(d.x), 0.2, 0.7)
        low = 1 - smoothstep(d.z, 0.45, 0.8)
        return 1 - SIDE_HUG * side * low

    def clear(self, p, clearance):
        """Push `p` out of the body and clothes to at least `clearance` off their surface."""
        best = None
        for tree in self.trees:
            loc, nor, _, dist = tree.find_nearest(p)
            if loc is not None and (best is None or dist < best[2]):
                best = (loc, nor, dist)
        if best is None:
            return p
        loc, nor, _ = best
        off = (p - loc).dot(nor)
        return p + nor * (clearance - off) if off < clearance else p

    def drape(self, points, clearance=0.012, passes=3):
        """Settle a path so it rests on the body instead of running through it."""
        pts = [Vector(p) for p in points]
        for _ in range(passes):
            pts = [self.clear(p, clearance) for p in pts]
            # a little smoothing so pushed points don't kink
            pts = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, len(pts) - 1)] + [pts[-1]]
        return [self.clear(p, clearance) for p in pts]


def D(azimuth, elevation):
    """A direction from the head's centre: azimuth 0 at the face, +90 to the figure's left (+x),
    elevation 0 level, 90 straight up (degrees)."""
    a, e = math.radians(azimuth), math.radians(elevation)
    return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))


def M(u, v):
    """A direction by lane: `u` degrees to the figure's left (+x) of the middle, `v` degrees
    round from the face (0) over the top (90) to the back (180) and down it. A lane of one u
    runs front to back on its own side of the head."""
    u, v = math.radians(u), math.radians(v)
    return Vector((math.sin(u), -math.cos(u) * math.cos(v), math.cos(u) * math.sin(v)))


def above_line(H, p, front=0.078, arch=-0.008, temple=-0.016, above_ear=0.014, nape=-0.075):
    """Whether `p` is above the hairline (the same rule as cap())."""
    d = p - H.centre
    fr = math.cos(math.atan2(d.x, -d.y))
    if fr > 0.35:
        line = H.eye_z + front - arch * (abs(d.x) / 0.07) ** 2
    elif fr > -0.2:
        line = H.eye_z + (temple if d.y < -0.035 else above_ear)
    else:
        line = H.eye_z + nape
    return p.z > line


def hairline_v(H, u, **rule):
    """How far round from the face lane `u` meets the hairline."""
    for v in range(0, 140):
        p, _ = H.on_skull(M(u, v))
        if p is not None and above_line(H, p, **rule):
            return v
    return 60


def hairline_el(H, az, **rule):
    """The elevation at which azimuth `az` meets the hairline (looking no lower than the nape:
    further down, the ray in finds the neck and the underside of the jaw)."""
    for el in range(-50, 90):
        d = D(az, el)
        p, _ = H.on_skull(d)
        if p is not None and (p - H.centre).dot(d) > 0.05 and above_line(H, p, **rule):
            return el
    return 0


def lock(name, H, keys, width, flat=0.45, n=24, sides=8, floor=0.003, material="Hair", subsurf=1, root=0.18,
         hug=True):
    """A lock of hair through `keys`: (direction, lift) pairs, a point that far off the skull
    along that direction from the head's centre, or plain points (for hair off the head). With
    `hug`, it lies closer and flatter at the sides of the head (Head.hug)."""
    ctrl = []
    for k in keys:
        if isinstance(k, Vector):
            ctrl.append(k.copy())
            continue
        p, _ = H.on_skull(k[0], k[1] * (H.hug(k[0]) if hug else 1.0))
        if p is not None:
            ctrl.append(p)
    path = [H.clear(p, floor) for p in spline(ctrl, n)]
    depth = (lambda p: flat * H.hug(p - H.centre)) if hug else flat
    return tube(name, path, width if callable(width) else taper(width), depth, H.axis, sides, subsurf, material, root)


def arc(a, b, lifts):
    """Keys along the great circle from direction a to b, one per lift."""
    n = len(lifts)
    return [(a.slerp(b, i / (n - 1)), lift) for i, lift in enumerate(lifts)]


# ------------------------------------------------------------------ shared parts of styles

def is_female():
    return K.B.kind == "female"


def side_locks(style, H, lift=0.005, width=0.032, length=1.0, rows=((84, 150, 12), (72, 156, 28), (62, 162, 44))):
    """Short hair at the sides, combed back above the ears: (start azimuth, end azimuth,
    elevation) for each row, on both sides."""
    for side in (1, -1):
        for j, (az0, az1, el) in enumerate(rows):
            el0 = max(el, hairline_el(H, az0) + 3)
            az1 = az0 + (az1 - az0) * length
            keys = [(D(side * az0, el0), lift * 0.7), (D(side * (az0 * 0.6 + az1 * 0.4), el0 + 3), lift * 1.15),
                    (D(side * (az0 * 0.25 + az1 * 0.75), el0 + 1), lift), (D(side * az1, el0 - 4), lift * 0.75)]
            lock(f"Hair {style} side {'LR'[side < 0]}{j + 1}", H, keys, taper(width, root=0.5, peak=0.3), flat=0.4)


def back_locks(style, H, lift=0.007, width=0.042, spread=(-56, -30, -6, 18, 44), top=62, bottom=-44, seed=3):
    """The back: locks from the crown down to the nape, drawing together to a tapered point."""
    rng = np.random.default_rng(seed)
    for i, a in enumerate(spread):
        keys = [(D(180 + a, top), lift * 1.3), (D(180 + a * 0.92, top * 0.62 + bottom * 0.38), lift * 1.1),
                (D(180 + a * 0.7, top * 0.28 + bottom * 0.72), lift * 0.85), (D(180 + a * 0.4, bottom), lift * 0.6)]
        lock(f"Hair {style} back {i + 1}", H, keys, taper(width * rng.uniform(0.9, 1.1), root=0.65, peak=0.25), flat=0.4)


def part_locks(style, H, part, n=6, lift=0.012, width=0.05, end_el=24, seed=8):
    """Hair combed from a part (lane `part`) over the top and down each side."""
    rng = np.random.default_rng(seed)
    v_first = hairline_v(H, part) + 3
    for side in (1, -1):
        for i, v in enumerate(np.linspace(v_first, 146, n)):
            f = (v - v_first) / (146 - v_first)
            end = D(side * (66 + 96 * f), end_el + 6 * f)
            start = M(part, v)
            far = abs(side * 90 - part) / 90             # the wide side has further to go
            keys = [(start, 0.005), (start.slerp(end, 0.3), lift + 0.004 * far), (start.slerp(end, 0.65), lift + 0.003),
                    (end, lift + 0.002)]
            lock(f"Hair {style} part {'LR'[side < 0]}{i + 1}", H, keys,
                 taper(width * rng.uniform(0.9, 1.1), root=0.4, peak=0.3, power=2.4, tip=0.004), flat=0.42)


def fringe_edge(style, H, span=50, lift=0.0065, width=0.017, **rule):
    """A soft roll of hair along the front hairline, under a fringe's ends, so the fringe reads
    as one even edge and not a row of points."""
    keys = [(M(u, hairline_v(H, u, **rule) + 3), lift) for u in np.linspace(-span, span, 13)]
    lock(f"Hair {style} fringe edge", H, keys, lambda t: width * min(1.0, math.sin(math.pi * t) * 2.5) + 0.002,
         flat=0.5, n=40, root=0)


def combed(style, body, H, tie, tie_lift, low):
    """Hair combed smooth from the hairline to `tie` (a direction from the head's centre) in
    locks drawing together on it. `low`: the tie is behind and below the crown, so the locks
    from the front go over the top and down to it."""
    cap(f"Hair {style} cap", body, H.eye_z, base=0.003, top=0.004, rise=0.002)
    rng = np.random.default_rng(len(style))
    count = [0]

    def go(keys, w0):
        count[0] += 1
        lock(f"Hair {style} comb {count[0]}", H, keys, lambda t: w0 * (1 - 0.55 * t) + 0.004, flat=0.42)

    for u in (-44, -31, -18, -6, 6, 18, 31, 44):
        v0 = hairline_v(H, u)
        keys = [(M(u, v0 + 1), 0.0035), (M(u, v0 + 22), 0.007), (M(u * 0.8, 100), 0.008)]
        if low:
            keys.append((M(u * 0.5, 140), 0.008))
        go(keys + [(tie, tie_lift)], 0.046 * rng.uniform(0.92, 1.08))
    # the sides go under the top's locks and narrow into the tie
    for side in (1, -1):
        for az, least in ((68, -90), (96, 14), (124, 6)):        # above the ears, which stand out from the head
            start = D(side * az, max(hairline_el(H, az) + 3, least))
            w0 = 0.042 * rng.uniform(0.92, 1.08)
            count[0] += 1
            lock(f"Hair {style} comb {count[0]}", H, arc(start, tie, (0.0035, 0.005, 0.006, tie_lift * 0.55)),
                 lambda t, w0=w0: w0 * (1 - 0.75 * t) + 0.003, flat=0.4)
    for a in (-40, -14, 14, 40):
        start = D(180 + a, max(hairline_el(H, 180 + a) + 3, -30))
        w0 = 0.04 * rng.uniform(0.92, 1.08)
        count[0] += 1
        lock(f"Hair {style} comb {count[0]}", H, arc(start, tie, (0.0035, 0.005, tie_lift * 0.55)),
             lambda t, w0=w0: w0 * (0.4 + 0.6 * min(1.0, t / 0.4)) * (1 - 0.6 * t) + 0.003, flat=0.4)


def to_sphere(centre, radius, least, most=0.10, across=1.0):
    """volume() for cap(): out along the normal to a sphere (squeezed to `across` of its size
    from side to side), so the hair's outline is round."""
    sx = Vector((1 / across, 1, 1))
    def volume(co, nor):
        o = (co - centre) * sx
        n = nor * sx
        a, b, c = n.dot(n), 2 * n.dot(o), o.dot(o) - radius * radius
        disc = b * b - 4 * a * c
        t = (-b + math.sqrt(disc)) / (2 * a) if disc > 0 else least
        return max(least, min(most, t))
    return volume


def curls(style, body, H, centre, radius, r, spacing=1.3, nape=-0.06, taper_rings=4, least=0.012, seed=1, across=0.86):
    """A round mass of distinct curl clusters: a cap shaped to a sphere (and at least `least`
    deep everywhere, so the curls reach the hairline), with a ball of curls at each of its
    points that has room."""
    samples = []
    shape = cap(f"Hair {style} shape", body, H.eye_z, nape=nape, thick=0.003, taper=taper_rings, samples=samples,
                volume=to_sphere(centre, radius, least, across=across))
    bpy.data.objects.remove(shape)
    # under the curls: kept 6 mm off the scalp right to its edge (closer, and the skin flickers
    # through in play), and left unsmoothed, as the curls hide its facets
    cap(f"Hair {style} cap", body, H.eye_z, nape=nape, thick=0.003, taper=1, subsurf=0,
        volume=to_sphere(centre, radius - r * 0.9, 0.006, across=across))
    rng = np.random.default_rng(seed)
    placed, specs = [], []
    for i in rng.permutation(len(samples)):
        p, nor, lift = samples[i]
        if lift < 0.0015:
            continue
        rr = r * min(1.0, max(0.45, lift / 0.022)) * rng.uniform(0.85, 1.15)
        c = p + nor * (max(lift - rr * 0.55, 0.0045) - lift)     # sunk into the mass, but never under the cap
        if any((c - q).length < spacing * (rr + rq) / 2 for q, rq in placed):
            continue
        placed.append((c, rr))
        spin = rng.uniform(0, 2 * math.pi)
        specs.append((c, (rr, rr * 0.92, rr * 0.78), frame(nor, spin)))
        # a smaller turn of the curl, so each cluster reads as a swirl and not a bead
        side = frame(nor, spin) @ Vector((0.45, 0.25, 0.35))
        specs.append((c + side * rr, (rr * 0.55, rr * 0.5, rr * 0.45), frame(nor, spin + 1.2)))
    print(f"  {style}: {len(specs) // 2} curls")
    balls(f"Hair {style} curls", specs, segments=10, rings=7)


def hang(H, start, sway, length, clearance=0.014, n=24):
    """A path falling from `start` down the back, swaying out by `sway`, settled on the body."""
    pts = []
    for i in range(n):
        t = i / (n - 1)
        pts.append(start + Vector((sway[0] * t, sway[1] * math.sin(math.pi * min(1.0, t * 1.2)) + 0.03 * t, -length * t)))
    return H.drape(pts, clearance)


def band(name, H, at, along, radius, height):
    """A brass hair band around `along` at `at`."""
    balls(name, [(at, (radius, radius, height), frame(along.normalized()))], material="Brass", segments=16, rings=8)


def clip(name, H, start, end, lift=0.011):
    """A brass hair clip lying on the hair from direction `start` to `end`."""
    lock(name, H, arc(start, end, (lift, lift + 0.001, lift)), lambda t: 0.009, flat=0.45, n=8, sides=8,
         material="Brass", root=0, hug=False)


def wrap(az):
    return (az + 180) % 360 - 180


def sheet(name, H, columns, bottom, rows=34, wave=0.0, behind=False, root_el=70, thick=0.011, lift=0.0,
          spread=0.0, forward=0.0):
    """A continuous fall of hair: one column per azimuth (degrees, through the back), each from
    under the cap down past the ear to bottom(az), lofted into one sheet with some thickness.
    `behind` sweeps the front of it back behind the shoulders; `spread` fans what falls below
    them out across the back; `forward` (metres) brings the ends forward, in front of the
    shoulders and down the chest. Returns the columns, as lists of points."""
    grid = []
    for az in columns:
        a = wrap(az)
        # close to the head above the ear (the drape below carries it out over the ear itself)
        root, _ = H.on_skull(D(az, root_el), 0.008)
        upper, _ = H.on_skull(D(az, 34), (0.015 + lift) * H.hug(D(az, 34)))
        level, _ = H.on_skull(D(az, 0), (0.022 + lift * 1.4) * H.hug(D(az, 0)))
        out = Vector((level.x, level.y - H.centre.y, 0)).normalized()
        front = math.cos(math.radians(a))
        if front > -0.2:
            out.y = max(out.y, 0.25)              # the front of it falls behind the cheek, not over the face
            out.normalize()
        low = level + out * 0.004
        # where the ear stands out below, the hair falls just outside it
        reach = 0.0
        for el in range(-44, 1, 4):
            q, _ = H.on_skull(D(az, el))
            if q is not None:
                reach = max(reach, Vector((q.x, q.y - H.centre.y, 0)).length)
        short_of = reach + EAR_ROOM - Vector((low.x, low.y - H.centre.y, 0)).length
        if short_of > 0:
            low += out * short_of
        b = bottom(a)
        drop = low.z - b
        back = Vector((0, 0, 0))
        if behind and front > -0.5:
            back.y = max(0.0, H.back_of_shoulders - low.y) * min(1.0, (front + 0.5) / 0.9)
        ahead = Vector((-out.x * forward * 0.3, -forward, 0))     # forward, and in a little toward the chest
        ctrl = [root, upper, low,
                low + out * 0.006 + back * 0.6 + ahead * 0.55 + Vector((0, 0, -drop * 0.45)),
                low + out * 0.009 + back + ahead + Vector((0, 0.006, -drop))]
        path = spline(ctrl, rows)
        if spread:
            for p in path:
                p.x *= 1 + spread * min(1.0, max(0.0, (H.shoulder_z + 0.03 - p.z) / 0.18))
        if wave:
            calm = 0.25 + 0.75 * min(1.0, max(0.0, (abs(a) - 70) / 40))    # gentler at the face
            for k, p in enumerate(path):
                t = k / (rows - 1)
                if t > 0.3:
                    p += out * wave * calm * math.sin((t - 0.3) * 18 + a * 0.05) * min(1.0, (t - 0.3) * 5)
        if front > 0.2:
            for k, p in enumerate(path):          # the ends curve in a little toward the jaw
                p -= out * 0.008 * max(0.0, k / (rows - 1) - 0.5) * 2
        grid.append(H.drape(path, 0.011))
    # smooth across the columns, so where the hair turns behind a shoulder it folds softly
    for _ in range(4):
        n = len(grid)
        grid = [[(grid[max(c - 1, 0)][r] + grid[c][r] * 2 + grid[min(c + 1, n - 1)][r]) / 4 for r in range(rows)]
                for c in range(n)]
        grid = [[H.clear(p, 0.011) if r > 2 else p for r, p in enumerate(col)] for col in grid]
    n = len(grid)
    at = lambda c, r: c * rows + r
    quads = [(at(c, r), at(c, r + 1), at(c + 1, r + 1), at(c + 1, r)) for c in range(n - 1) for r in range(rows - 1)]
    # which way is out: away from the head's vertical axis
    probe = grid[n // 2][rows // 2]
    ab = grid[n // 2 + 1][rows // 2] - grid[n // 2][rows // 2]
    ad = grid[n // 2][rows // 2 + 1] - grid[n // 2][rows // 2]
    if ab.cross(ad).dot(probe - Vector((0, H.centre.y, probe.z))) > 0:
        quads = [q[::-1] for q in quads]
    bm = bmesh.new()
    outer = [bm.verts.new(p) for col in grid for p in col]
    for q in quads:
        bm.faces.new([outer[i] for i in q])
    bm.normal_update()
    # thickness: an inner skin a fixed distance in along the (averaged) normals; Blender's own
    # solidify scales the offset at folds and threw spikes out of the sheet
    inner = [bm.verts.new(v.co - v.normal * thick) for v in outer]
    for q in quads:
        bm.faces.new([inner[i] for i in q[::-1]])
    rim = ([(at(0, r), at(0, r + 1)) for r in range(rows - 1)] +
           [(at(n - 1, r + 1), at(n - 1, r)) for r in range(rows - 1)] +
           [(at(c + 1, 0), at(c, 0)) for c in range(n - 1)] +
           [(at(c, rows - 1), at(c + 1, rows - 1)) for c in range(n - 1)])
    for a, b in rim:
        try:
            bm.faces.new((outer[a], outer[b], inner[b], inner[a]))
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(K.material("Hair"))
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    sub = obj.modifiers.new("Smooth", "SUBSURF")
    sub.levels = sub.render_levels = 1
    return grid


def ribbons(style, H, grid, start=4, width=0.06, lift=0.007, tip=0.07, curl=0.0, sway=0.006, waves=0.9, flat=0.32,
            seed=4, every=2):
    """Locks over a sheet, one down each of its columns, every other one a little further out,
    flowing in a loose S and ending in a point below the sheet's edge."""
    rng = np.random.default_rng(seed)
    out = lambda p: (p - Vector((0, H.centre.y, p.z))).normalized()
    for i, col in enumerate(grid[::every]):
        up = lift * (1.0 if i % 2 else 0.55)
        pts = [p + out(p) * up * H.hug(p - H.centre) for p in col[start:]]
        d = ((pts[-1] - pts[-4]).normalized() + Vector((0, 0, -1.5))).normalized()
        ext = tip * rng.uniform(0.55, 1.3)
        pts += [pts[-1] + d * ext * f for f in (0.4, 0.75, 1.0)]
        m = len(pts)
        phase = rng.uniform(0, 2 * math.pi)
        for k, p in enumerate(pts):
            t = k / (m - 1)
            across = out(p).cross(Vector((0, 0, 1))).normalized()
            p += across * sway * math.sin(2 * math.pi * waves * t + phase) * min(1.0, t * 3)
            if curl:
                s = max(0.0, (t - 0.7) / 0.3)
                p += out(p) * curl * s * s - Vector((0, 0, curl * 0.6 * s * s))
        lock(f"Hair {style} lock {i + 1}", H, pts,
             taper(width * rng.uniform(0.85, 1.15), root=0.55, peak=0.2, power=3.5, tip=0.0015),
             flat=flat, n=34, floor=0.009)


# ------------------------------------------------------------------ the styles

def short(body, H):
    """A quiff swept up off the forehead and back over the crown; the sides combed back; the
    back drawn to a point at the nape. Hers is a pixie, swept up and over a little more."""
    fem = is_female()
    rng = np.random.default_rng(5)
    cap("Hair short cap", body, H.eye_z, base=0.003, top=0.004, rise=0.002)
    lean = -29 if fem else -34
    rise = 0.020 if fem else 0.023
    for i, u in enumerate((-42, -30, -18, -6, 6, 18, 30, 42)):
        v0 = hairline_v(H, u)
        r = rise * (1 - 0.72 * ((u - 5) / 51) ** 2) * rng.uniform(0.86, 1.12)
        keys = [(M(u, v0 + 1), 0.004), (M(u + lean * 0.53, v0 + 10), 0.008 + r * 0.75),
                (M(u + lean * 0.83, v0 + 31), 0.010 + r), (M(u + lean * 0.75, 112), 0.010 + r * 0.55),
                (M((u + lean) * 1.05, 140), 0.010), (M((u + lean) * 0.9, 160), 0.008)]
        lock(f"Hair short top {i + 1}", H, keys, taper(0.046 * rng.uniform(0.92, 1.08), root=0.8), flat=0.5)
    side_locks("short", H)
    back_locks("short", H)


def cropped(body, H):
    """Short all over, longer on top, the top combed forward into a short lifted fringe."""
    rng = np.random.default_rng(9)
    cap("Hair cropped cap", body, H.eye_z, front=0.092, base=0.0035, top=0.004, rise=0.002)
    # Small staggered tips give the crop a broken, brushed-forward edge.
    for i, u in enumerate(np.linspace(-46, 46, 11)):
        v0 = hairline_v(H, u, front=0.092)
        keys = [(M(u * 0.6, 150), 0.006), (M(u * 0.85, 118), 0.009), (M(u * 0.98, 84), 0.011),
                (M(u + 5, v0 + 12), rng.uniform(0.011, 0.016)), (M(u + 9, v0 + rng.uniform(0, 7)), 0.006)]
        lock(f"Hair cropped top {i + 1}", H, keys,
             taper(0.044 * rng.uniform(0.95, 1.05), root=0.6, peak=0.3, power=4.0, tip=0.008), flat=0.42)
    fringe_edge("cropped", H, front=0.092)
    side_locks("cropped", H, lift=0.0045, width=0.028, length=0.85)
    back_locks("cropped", H, lift=0.006, width=0.036)


def side_part(body, H):
    """Parted on the figure's left; the hair swept across the top with some lift and down over
    the right temple; the sides short. Hers has a clip."""
    fem = is_female()
    rng = np.random.default_rng(12)
    cap("Hair side-part cap", body, H.eye_z, base=0.003, top=0.004, rise=0.002)
    part = 26
    v_first = hairline_v(H, part) + 2
    for i, v in enumerate(np.linspace(v_first, 136, 6)):
        vol = 0.024 * (1 - i / 6) ** 1.5
        keys = [(M(part, v), 0.005), (M(part - 18, v + 2), 0.008 + vol * 0.55), (M(part - 46, v + 5), 0.010 + vol),
                (M(part - 76, v + 9), 0.008 + vol * 0.5), (M(-76, v + 14), 0.006)]
        lock(f"Hair side-part sweep {i + 1}", H, keys,
             taper(0.056 * rng.uniform(0.95, 1.05), root=0.5, peak=0.3, power=2.6, tip=0.004), flat=0.45)
    for i, v in enumerate(np.linspace(v_first + 4, 132, 5)):
        keys = [(M(part, v), 0.005), (M(part + 20, v + 3), 0.007), (M(part + 44, v + 7), 0.0065), (M(74, v + 12), 0.005)]
        lock(f"Hair side-part small side {i + 1}", H, keys, taper(0.040 * rng.uniform(0.92, 1.08), root=0.45, peak=0.3), flat=0.42)
    side_locks("side-part", H, rows=((84, 150, 12), (72, 156, 28)))
    back_locks("side-part", H)
    if fem:
        clip("Hair side-part clip", H, M(part + 16, v_first + 8), M(part + 20, v_first + 30))


def undercut(body, H):
    """Sides and back clipped to stubble; the long top swept up into a pompadour and back."""
    rng = np.random.default_rng(14)
    cap("Hair undercut stubble", body, H.eye_z, front=0.094, base=0.0035, top=0.0, rise=0.0, thick=0.002,
        material="Stubble")
    cap("Hair undercut top", body, H.eye_z, front=0.094, base=0.006, top=0.004, rise=0.0,
        keep=lambda c: abs(c.x) < 0.05 and c.z > H.eye_z + 0.04)
    for i, u in enumerate((-26, -17, -8, 1, 10, 19, 27)):
        v0 = hairline_v(H, u, front=0.094)
        r = 0.032 * (1 - 0.4 * (u / 30) ** 2) * rng.uniform(0.9, 1.1)
        keys = [(M(u, v0 + 1), 0.005), (M(u - 2, v0 + 12), 0.010 + r * 0.8), (M(u - 3, v0 + 30), 0.012 + r),
                (M(u * 0.9 - 4, 108), 0.012 + r * 0.6), (M(u * 0.75 - 4, 140), 0.010), (M(u * 0.6 - 3, 168), 0.007)]
        lock(f"Hair undercut top {i + 1}", H, keys, taper(0.040 * rng.uniform(0.9, 1.1), root=0.75), flat=0.5)


def shaved(body, H):
    # 3.5 mm off the scalp: any closer and the skin flickers through it in play
    cap("Hair shaved stubble", body, H.eye_z, front=0.090, base=0.0035, top=0.0, rise=0.0, thick=0.002,
        material="Stubble")


def bun(body, H):
    """Combed back to a loose twisted knot near the nape."""
    T = D(168, -5)
    combed("bun", body, H, T, 0.012, low=True)
    p, nor = H.on_skull(T, 0.0)
    R = 0.043 if is_female() else 0.046
    c = p + nor * R * 0.35
    balls("Hair bun knot", [(c, (R * 0.8, R * 0.8, R * 0.62), frame(nor))], segments=16, rings=10, subsurf=1)
    e1 = nor.orthogonal().normalized()
    e2 = nor.cross(e1)
    path = []
    for s in np.linspace(0, 1, 60):
        th = 2 * math.pi * 1.6 * s
        phi = math.radians(-25 + 100 * s)          # from round its base up over the top
        path.append(c + nor * R * 0.7 * math.sin(phi) + (e1 * math.cos(th) + e2 * math.sin(th)) * R * 0.86 * math.cos(phi))
    tube("Hair bun twist", path, lambda t: R * (0.62 - 0.3 * t) + 0.002, 0.6, c, sides=10)


def braid(body, H):
    """Combed back to the nape and plaited: a three-strand braid to the middle of the back, a
    brass band near its end and a little tuft below it."""
    fem = is_female()
    T = D(180, -16)
    combed("braid", body, H, T, 0.010, low=True)
    p, _ = H.on_skull(T, 0.012)
    length = p.z - (H.shoulder_z - (0.23 if fem else 0.21))
    path = hang(H, p + Vector((0, 0.004, 0)), (0.0, 0.0), length, clearance=0.016, n=60)
    lobes = 15
    specs = []
    for i in range(lobes):
        t = (i + 0.5) / lobes * 0.86
        k = int(t * (len(path) - 1))
        q = path[k]
        along = (path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)]).normalized()
        out = q - H.axis(q)
        out = out - along * out.dot(along)
        out.normalize()
        across = along.cross(out).normalized()
        side = 1 if i % 2 else -1
        r = (0.018 if fem else 0.019) * (1 - 0.3 * t)
        ang = math.radians(40) * side
        major = (along * math.cos(ang) + across * math.sin(ang)).normalized()
        minor = out.cross(major).normalized()
        rot = Matrix((major, minor, out)).transposed()
        specs.append((q + across * side * r * 0.4 + out * r * 0.1, (r * 1.6, r * 0.95, r * 0.65), rot))
    balls("Hair braid plait", specs, segments=12, rings=8, subsurf=1)
    k = int(0.9 * (len(path) - 1))
    q = path[k]
    along = (path[k + 1] - path[k - 1]).normalized()
    band("Hair braid band", H, q, along, 0.0115, 0.006)
    for j, dx in enumerate((-0.006, 0.0, 0.006)):
        tuft = [q + Vector((dx * f * 1.5, 0.002 * f, -0.042 * f)) for f in np.linspace(0, 1, 5)]
        lock(f"Hair braid tuft {j + 1}", H, tuft, taper(0.016, root=0.7, peak=0.3, power=1.5), flat=0.6, n=10, floor=0.012, root=0)


def tied_back(body, H):
    """Combed back to a low ponytail at the nape, held by a brass band; the tail falls to the
    upper back in a loose S and ends in a point."""
    fem = is_female()
    T = D(180, -8)
    combed("tied-back", body, H, T, 0.012, low=True)
    p, nor = H.on_skull(T, 0.014)
    band("Hair tied-back band", H, p + nor * 0.008, Vector((0, 0.45, -1)), 0.021, 0.012)
    end_z = H.shoulder_z - (0.15 if fem else 0.13)
    rng = np.random.default_rng(21)
    for k, (dx, w0, ph) in enumerate(((0.0, 0.052, 0.0), (-0.011, 0.040, 0.5), (0.011, 0.038, -0.4), (0.002, 0.032, 0.25))):
        pts = []
        n = 30
        for i in range(n):
            t = i / (n - 1)
            z = p.z + 0.004 - (p.z - end_z) * t * rng.uniform(0.97, 1.0)
            y = p.y + 0.014 + 0.028 * math.sin(math.pi * min(1.0, t * 1.25))
            x = dx * (1 - t) + 0.022 * math.sin(2.1 * math.pi * t + ph) * min(1.0, t * 2.5)
            pts.append(Vector((x, y, z)))
        path = H.drape(pts, 0.016)
        tube(f"Hair tied-back tail {k + 1}", path, taper(w0 * 1.5, root=0.7, peak=0.2, power=2.2), 0.6, H.axis)


def curly(body, H):
    """A compact cap of round curl clusters, close at the sides, tapered at the nape."""
    curls("curly", body, H, H.centre + Vector((0, 0.006, 0.010)), (H.top - H.centre.z) + 0.006, 0.0175,
          spacing=1.24, seed=7)


def long_curly(body, H):
    """Bouncy curly crown cascading in 3D spiral ringlet clusters over the shoulders and down the back."""
    fem = is_female()
    curls("long-curly", body, H, H.centre + Vector((0, 0.006, 0.011)), (H.top - H.centre.z) + 0.008, 0.0185,
          spacing=1.22, seed=19)
    back_end = H.shoulder_z - (0.18 if fem else 0.16)
    bottom = lambda a: back_end + 0.045 * max(0.0, math.cos(math.radians(a)) + 0.35)
    grid = sheet("Hair long-curly sheet", H, np.linspace(64, 296, 27), bottom, rows=38, wave=0.022,
                 lift=0.008, behind=True, spread=0.28)
    ribbons("long-curly", H, grid, start=2, width=0.056, lift=0.008, tip=0.018, curl=0.018, sway=0.016, waves=2.8, seed=23)


def coils(body, H):
    """A big rounded puff of coils, widest above the ears and on top."""
    curls("coils", body, H, H.centre + Vector((0, 0.014, 0.036)), (H.top - H.centre.z) + 0.024, 0.026,
          spacing=1.25, taper_rings=6, least=0.014, seed=11, across=0.8)


def wavy(body, H):
    """A side-parted bob in loose waves, to the chin; hers to the shoulders, with a clip."""
    fem = is_female()
    cap("Hair wavy cap", body, H.eye_z, base=0.004, top=0.005, rise=0.003)
    part = 18
    part_locks("wavy", H, part, lift=0.013, width=0.052)
    end = (H.shoulder_z + 0.02) if fem else (K.B.chin + 0.005)
    # hers reaches the shoulders: it falls behind them, not in front
    grid = sheet("Hair wavy sheet", H, np.linspace(58, 302, 23), lambda a: end - 0.012 * (1 - math.cos(math.radians(a))) / 2,
                 rows=36, wave=0.017, lift=0.006, behind=fem)
    ribbons("wavy", H, grid, start=3, width=0.06, lift=0.006, tip=0.016, curl=0.010, sway=0.011, waves=1.6)
    if fem:
        clip("Hair wavy clip", H, M(part + 16, hairline_v(H, part) + 10), M(part + 20, hairline_v(H, part) + 32), lift=0.016)


def long(body, H):
    """Parted near the middle, falling past the jaw and down the back to the shoulder blades,
    all of it behind the shoulders (Pete: none of it in front), ending in pointed locks. Hers
    is fuller."""
    fem = is_female()
    cap("Hair long cap", body, H.eye_z, base=0.004, top=0.006, rise=0.003)
    part = 12 if fem else 4
    part_locks("long", H, part, lift=0.009, width=0.056, end_el=22)
    fuller = 0.004 if fem else 0.0
    back_end = H.shoulder_z - (0.21 if fem else 0.20)
    # a little shorter at the sides, where it sweeps back past the shoulders, than down the back
    bottom = lambda a: back_end + 0.05 + 0.035 * max(0.0, math.cos(math.radians(a)) + 0.35)
    grid = sheet("Hair long sheet", H, np.linspace(56, 304, 31), bottom, rows=44, lift=0.003 + fuller,
                 behind=True, spread=0.3)
    sway, waves = (0.011, 1.4) if fem else (0.006, 0.9)
    ribbons("long", H, grid, width=0.062, tip=0.022, sway=sway, waves=waves, seed=6)


BUILDERS = {
    "short": short, "cropped": cropped, "shaved": shaved, "side-part": side_part, "undercut": undercut,
    "curly": curly, "long-curly": long_curly, "coils": coils, "bun": bun, "tied-back": tied_back, "braid": braid, "wavy": wavy, "long": long,
}


def build_all(body, shirt, tree, others, eye_z, kit, only=None):
    """Make every style (or only those named)."""
    global K
    K = kit
    H = Head(body, shirt, tree, others, eye_z)
    print(f"  head: top {H.top:.3f}, back {H.back:.3f}, half width {H.half:.3f}, shoulders {H.shoulder_z:.3f}")
    for style in STYLES:
        if only and style not in only:
            continue
        BUILDERS[style](body, H)
        print("  hairstyle", style)
