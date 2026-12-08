"""The outfit pieces beyond the shirt-jacket, built on whichever body build_colonist.py is making:
the work vest, the two cosmetics a colonist can wear (content.py COSMETICS), the Wayfarer hat
and the Starlight scarf, the patched trousers' patches and the riding boots. Each is its own set
of pieces, named "Vest ...", "Hat ...", "Scarf ...", "Patch ..." and "Riding ...", so the game can
show the chosen ones.

- The vest is the shirt-jacket's body with the sleeves taken off at an armhole. The sleeves are
  their own material ("Sleeves"), which the game paints in the jacket colour, or in the shirt's
  cream under a vest (and the collar and cuffs with them). The vest's own pieces are piping
  round each armhole and down a V neck, and the cream shirt front showing in the V.
- The hat: a felt crown with a centre dent and a pinched front, a leather band, and a brim that
  turns up a little at the sides. It sits on the head with room for a layer of hair under it.
  The export gives every hairstyle a "hat" shape that tucks the hair above the band inside the
  crown (Hat.tuck), so whatever the style, only what falls below the brim shows.
- The scarf: one thick wrap round the neck over the collar, a knot at the front and two tails
  down the chest: night blue, with starlight-gold stripes near their ends. Hair that falls over it lifts clear of it
  (the export's "scarf" shape, Scarf.lift).

- The patched trousers: a stitched cloth patch on each knee ("Patch ...").
- The riding boots: a tall leather shaft over each lace-up boot's ankle, up to just below the
  knee, fullest at the calf and with a darker turned-down top ("Riding ..."). The game hides the
  laces with them, and the export gives the trousers a "riding" shape that tucks the legs into
  the shafts and gathers them over the tops (Shaft.tuck).

The hat's, scarf's and shafts' measurements are kept on the scene ("outfit_hat", "outfit_scarf",
"outfit_riding") so the export can rebuild them and fit the hair and the trousers to them.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

K = None          # build_colonist, for its materials, helpers and the body profile (set by build_all)
TAU = 2 * math.pi
N = 48            # directions round the head and neck the hat and scarf are measured in
AROUND = 40       # points round the hat and the scarf's wrap (each is a few hundred more in the game)


def smoothstep(x, a, b):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def around(a):
    """The direction at angle a round a vertical axis: 0 is straight ahead (-Y), then toward +X."""
    return Vector((math.sin(a), -math.cos(a), 0.0))


def angle_of(dx, dy):
    return math.atan2(dx, -dy) % TAU


def sample(values, a):
    """One of N values taken round an axis (from the front, toward +X), at any angle."""
    f = (a % TAU) / TAU * N
    i = int(f) % N
    t = f - math.floor(f)
    return values[i] * (1 - t) + values[(i + 1) % N] * t


def mesh_object(name, verts, faces, mat_names, face_mats=None, thickness=0.0, offset=-1.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in mat_names:
        me.materials.append(K.material(m))
    if face_mats:
        me.polygons.foreach_set("material_index", face_mats)
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    if thickness:
        mod = obj.modifiers.new("Thickness", "SOLIDIFY")
        mod.thickness = thickness
        mod.offset = offset
        mod.use_rim = True
        mod.use_even_offset = True
    return obj


def grid_faces(cols, rows, closed=True):
    """Quads over a grid stored row by row (`cols` points a row), wrapping round if closed."""
    faces = []
    for j in range(rows - 1):
        for i in range(cols if closed else cols - 1):
            i2 = (i + 1) % cols
            faces.append((j * cols + i, j * cols + i2, (j + 1) * cols + i2, (j + 1) * cols + i))
    return faces


# ------------------------------------------------------------------ the work vest

def armhole_plane(shirt, side):
    """The plane the vest's armhole lies in, on one side: through the armpit (the lowest point
    where the torso region meets the shoulder region) and a little further out at the top of the
    shoulder, so the vest keeps a strap of shoulder and the deltoid goes with the sleeve."""
    me = shirt.data
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    torso, cap = set(), set()
    for p in me.polygons:
        if sets[p.index] == 259:
            torso.update(p.vertices)
        elif sets[p.index] == 260:
            cap.update(p.vertices)
    co = np.array([me.vertices[i].co[:] for i in torso & cap])
    co = co[np.sign(co[:, 0]) == side]
    pit = Vector(co[np.argmin(co[:, 2])])
    rise = 0.17 * K.B.shoulder ** 0.5
    out = 0.014 * K.B.shoulder
    normal = Vector((side, 0.0, -out / rise)).normalized()
    return pit, normal


def mark_sleeves(shirt):
    """Paint the sleeves their own material ("Sleeves"): the upper arm and forearm regions, and
    the part of the shoulder region beyond the armhole, cut along the armhole so the line is
    clean. The game paints them in the jacket colour, or in the shirt's cream under a vest."""
    me = shirt.data
    if me.materials.find("Sleeves") < 0:
        me.materials.append(K.material("Sleeves"))
    sleeve_mat = me.materials.find("Sleeves")
    planes = {side: armhole_plane(shirt, side) for side in (-1, 1)}
    bm = bmesh.new()
    bm.from_mesh(me)
    layer = bm.faces.layers.int.get(".sculpt_face_set")
    for side, (pit, normal) in planes.items():
        faces = [f for f in bm.faces if f[layer] == 260 and math.copysign(1, f.calc_center_median().x) == side]
        geom = list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=pit, plane_no=normal)
    for f in bm.faces:
        c = f.calc_center_median()
        side = 1 if c.x > 0 else -1
        pit, normal = planes[side]
        if f[layer] in (262, 263) or (f[layer] == 260 and (c - pit).dot(normal) > 0):
            f.material_index = sleeve_mat
    bm.to_mesh(me)
    bm.free()


def edge_loops_between(obj, inside):
    """Ordered rings of the edges between faces where inside(face) is true and the rest."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    nxt = {}
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        a, b = (inside(f) for f in e.link_faces)
        if a != b:
            u, v = e.verts
            nxt.setdefault(u, []).append(v)
            nxt.setdefault(v, []).append(u)
    seen, loops = set(), []
    for start in nxt:
        if start in seen:
            continue
        loop, prev, cur = [], None, start
        while cur not in seen:
            seen.add(cur)
            loop.append((cur.co.copy(), cur.normal.copy()))
            options = [v for v in nxt[cur] if v is not prev and v not in seen]
            if not options:
                break
            prev, cur = cur, options[0]
        if len(loop) > 8:
            loops.append(loop)
    bm.free()
    return loops


def resample(points, step, closed):
    """Even spacing along a polyline of (point, normal) pairs."""
    pts = points + ([points[0]] if closed else [])
    lengths = [0.0]
    for (a, _), (b, _) in zip(pts, pts[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    total = lengths[-1]
    n = max(8, int(total / step))
    out = []
    j = 0
    for k in range(n if closed else n + 1):
        s = total * k / n
        while j < len(lengths) - 2 and lengths[j + 1] < s:
            j += 1
        t = (s - lengths[j]) / max(1e-9, lengths[j + 1] - lengths[j])
        (a, na), (b, nb) = pts[j], pts[j + 1]
        out.append((a.lerp(b, t), na.lerp(nb, t).normalized()))
    return out


def piping(name, path, closed, width=0.0045, height=0.0028, lift=0.0018, mat_name="Trim", sides=6):
    """A rounded cord laid along a path on a garment: a flat oval in section, on the surface."""
    verts = []
    n = len(path)
    for k, (p, nrm) in enumerate(path):
        a = path[(k - 1) % n][0] if closed or k else p
        b = path[(k + 1) % n][0] if closed or k < n - 1 else p
        tangent = (b - a).normalized()
        across = nrm.cross(tangent).normalized()
        up = tangent.cross(across).normalized()
        centre = p + up * lift
        for s in range(sides):
            phi = TAU * s / sides
            verts.append(centre + across * math.cos(phi) * width + up * math.sin(phi) * height)
    faces = []
    for k in range(n if closed else n - 1):
        k2 = (k + 1) % n
        for s in range(sides):
            s2 = (s + 1) % sides
            faces.append((k * sides + s, k2 * sides + s, k2 * sides + s2, k * sides + s2))
    if not closed:
        faces.append(tuple(range(sides))[::-1])
        faces.append(tuple((n - 1) * sides + s for s in range(sides)))
    return mesh_object(name, verts, faces, [mat_name])


def build_vest(shirt):
    """The vest's own pieces: piping round each armhole and down the V, and the cream shirt front
    showing in the V. (The sleeves were marked by mark_sleeves.)"""
    sleeve_mat = shirt.data.materials.find("Sleeves")
    loops = edge_loops_between(shirt, lambda f: f.material_index == sleeve_mat)
    loops.sort(key=lambda l: -len(l))
    for loop in loops[:2]:
        side = "L" if sum(p.x for p, _ in loop) > 0 else "R"
        piping(f"Vest armhole {side}", resample(loop, 0.008, closed=True), closed=True)
    # the V: from either side of the collar's front down to a point above the pockets
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(shirt, deps)
    neck = max(K.boundary_loops(shirt), key=lambda l: sum(p.z for p in l) / len(l))
    neck_z = sum(p.z for p in neck) / len(neck)
    front = [p for p in neck if p.y < sum(q.y for q in neck) / len(neck)]
    top_z = min(p.z for p in front if abs(p.x) < 0.05) - 0.002
    bottom_z = K.B.Z(1.305)
    half = 0.046 * K.B.chest ** 0.5

    def on_shirt(x, z, lift):
        hit = tree.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
        return (hit[0] + hit[1] * lift, hit[1]) if hit[0] else None

    rows, cols = 10, 6
    verts, index = [], {}
    for j in range(rows + 1):
        z = bottom_z + (top_z - bottom_z) * j / rows
        w = half * (z - bottom_z) / (top_z - bottom_z)
        for i in range(cols + 1):
            hit = on_shirt(-w + 2 * w * i / cols, z, 0.0062)
            if hit:
                index[(i, j)] = len(verts)
                verts.append(hit[0])
    faces = []
    for j in range(rows):
        for i in range(cols):
            quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if all(q in index for q in quad):
                faces.append(tuple(index[q] for q in quad))
    mesh_object("Vest shirt front", verts, faces, ["VestShirt"], thickness=0.0015)
    for side in (-1, 1):
        path = []
        for k in range(15):
            z = bottom_z + (top_z - bottom_z) * k / 14
            w = half * (z - bottom_z) / (top_z - bottom_z)
            hit = on_shirt(side * (w + 0.001), z, 0.0062)
            if hit:
                path.append(hit)
        piping(f"Vest V {'L' if side > 0 else 'R'}", path, closed=False, lift=0.0016)
    print(f"  vest: armholes {[len(l) for l in loops[:2]]}, V from {bottom_z:.3f} to {top_z:.3f} (neck {neck_z:.3f})")


# ------------------------------------------------------------------ the hat

CLEAR = 0.016        # from the skin to the crown at the band: room for a layer of hair
BAND_UP = 0.052      # the band's height above the eyes at the sides,
BAND_TILT = 0.015    #   this much higher at the front and lower at the back (the hat sits back)
BAND_H = 0.016       # the leather band's height
TOP_ROOM = 0.030     # the crown's rim above the top of the skull, before the front slopes down
FRONT_DROP = 0.014   # the crown slopes down to the front by this much
BULGE = 0.03         # the crown's sides swell this much (fraction of its radius) halfway up
TAPER = 0.12         # and it narrows to 1 - TAPER at the top
PINCH = 0.10         # two pinches either side of the front, at the top
DOME = 0.010         # the top rises this much toward the middle
DENT = 0.016         # and the centre dent runs front to back this deep
DENT_W = 0.022       # and about this wide
BRIM = 0.052         # the brim's width at the sides and back,
BRIM_FRONT = 0.008   #   this much wider in front
CURL = 0.020         # the brim turns up this much at its edge at the sides
DROOP = 0.004        # and dips this much in front


class Hat:
    """The hat's shape, from its measurements on this head: the axis (cx, cy), the crown's top
    height, and for N directions round the head the band's radius and height."""

    def __init__(self, spec):
        self.cx, self.cy, self.top_z = spec[:3]
        self.rb = list(spec[3:3 + N])
        self.zb = list(spec[3 + N:3 + 2 * N])

    @staticmethod
    def measure(tree, eye_z, skull_top):
        """Fit the hat to the head: find the head's middle at band height, then the skin's
        distance from it all round."""
        def band_z(a):
            return eye_z + BAND_UP + BAND_TILT * math.cos(a)

        def reach(c, a):
            o = Vector((c.x, c.y, band_z(a)))
            hit = tree.ray_cast(o, around(a), 0.4)
            return (hit[0] - o).length if hit[0] else None

        c = Vector((0.0, -0.035, 0.0))
        front, back = reach(c, 0.0), reach(c, math.pi)
        c.y += (back - front) / 2
        rb = [reach(c, TAU * i / N) + CLEAR for i in range(N)]
        zb = [band_z(TAU * i / N) for i in range(N)]
        return [0.0, c.y, skull_top + TOP_ROOM] + rb + zb

    def spec(self):
        return [self.cx, self.cy, self.top_z] + self.rb + self.zb

    def band(self, a):
        return sample(self.rb, a), sample(self.zb, a)

    def rim_z(self, a):
        return self.top_z - 0.004 - FRONT_DROP * max(0.0, math.cos(a))

    def side(self, a, t):
        """The crown's side, t from the band (0) to the rim (1): (radius, height)."""
        rb, zb = self.band(a)
        off = abs((a + math.pi) % TAU - math.pi)
        pinch = math.exp(-((off - 0.75) / 0.4) ** 2)
        r = rb * (1 + BULGE * math.sin(math.pi * t) - TAPER * t * t) * (1 - PINCH * t ** 1.5 * pinch)
        return r, zb + (self.rim_z(a) - zb) * t

    def top(self, a, u):
        """The crown's top, u from the middle (0) to the rim (1): (radius, height)."""
        rt, zt = self.side(a, 1.0)
        r = rt * u
        x = r * math.sin(a)
        dent = DENT * math.exp(-(x / DENT_W) ** 2) * (1 - smoothstep(u, 0.7, 1.0))
        return r, zt + DOME * (1 - u * u) - dent

    def brim(self, a, u):
        """The brim, u from the band (0) to the edge (1): (radius, height)."""
        rb, zb = self.band(a)
        width = BRIM + BRIM_FRONT * max(0.0, math.cos(a))
        z = zb + CURL * u ** 1.5 * math.sin(a) ** 2 - DROOP * u * max(0.0, math.cos(a)) ** 2
        return rb + width * u, z

    def at(self, a, r, z):
        d = around(a)
        return Vector((self.cx + d.x * r, self.cy + d.y * r, z))

    def tuck(self, p, margin=0.006, fade=0.03):
        """Where a point of hair goes under the hat: above the band, inside the crown (`margin`
        inside its outer surface); for `fade` below the band, drawn in toward the band, so the
        hair comes out from under the brim."""
        x, y, z = p
        dx, dy = x - self.cx, y - self.cy
        r = math.hypot(dx, dy)
        a = angle_of(dx, dy)
        rb, zb = self.band(a)
        if z < zb - fade:
            return Vector(p)
        zt = self.rim_z(a)
        t = min(1.0, max(0.0, (z - zb) / (zt - zb)))
        limit = self.side(a, t)[0] - margin
        if z < zb:
            if r > limit:
                r -= (r - limit) * smoothstep(z, zb - fade, zb)
            return self.at(a, r, z)
        r = min(r, limit)
        u = min(1.0, r / self.side(a, 1.0)[0])
        z = min(z, self.top(a, u)[1] - margin)
        return self.at(a, r, z)


def build_hat(body, eye_z):
    tree = K.head_bvh(body)
    hit = tree.ray_cast(Vector((0, -0.035, eye_z)), Vector((0, 0, 1)), 0.5)
    hat = Hat(Hat.measure(tree, eye_z, hit[0].z))
    angles = [TAU * i / AROUND for i in range(AROUND)]
    # the crown: up the side, then in across the top to a point in the middle (seen only from
    # outside, so a single skin)
    rows = []
    for k in range(7):
        rows.append([hat.side(a, k / 6) for a in angles])
    for k in range(1, 7):
        rows.append([hat.top(a, 1 - k / 7) for a in angles])
    verts = [hat.at(a, r, z) for row in rows for a, (r, z) in zip(angles, row)]
    faces = grid_faces(AROUND, len(rows))
    pole = len(verts)
    verts.append(hat.at(0.0, 0.0, hat.top(0.0, 0.0)[1]))
    last = (len(rows) - 1) * AROUND
    faces += [(last + i, last + (i + 1) % AROUND, pole) for i in range(AROUND)]
    mesh_object("Hat crown", verts, faces, ["Felt"])
    # the band round the bottom of the crown
    verts = []
    for k in range(3):
        for a in angles:
            rb, zb = hat.band(a)
            t = (BAND_H * k / 2) / (hat.rim_z(a) - zb)
            r, z = hat.side(a, t)
            verts.append(hat.at(a, r + 0.0022, z + (0.0004 if k == 0 else 0.0)))
    mesh_object("Hat band", verts, grid_faces(AROUND, 3), ["Hatband"])
    # the brim, from just inside the crown out to its edge
    verts = []
    for k in range(6):
        for a in angles:
            r, z = hat.brim(a, k / 5)
            verts.append(hat.at(a, r - (0.004 if k == 0 else 0.0), z))
    mesh_object("Hat brim", verts, grid_faces(AROUND, 6), ["Felt"], thickness=0.0035)
    bpy.context.scene["outfit_hat"] = hat.spec()
    print(f"  hat: band {min(hat.rb):.3f}..{max(hat.rb):.3f} from the axis, crown top {hat.top_z:.3f}")
    return hat


# ------------------------------------------------------------------ the scarf

WRAP_R = 0.013       # the wrap's half-thickness, out from the neck,
WRAP_H = 0.020       #   and its half-height
WRAP_DIP = 0.012     # it sits this much lower in front
WRAP_UP = 0.022      # its middle is this far above the shirt's neckline, near the collar's top edge,
                     #   so it covers the collar and wraps the neck above it
HUG = 0.0015         # how far the inside of the wrap stays off the collar and neck under it
PULL = 2.0           # how steeply the cloth comes in from the collar's top edge to the neck
SINK = 0.006         # how much wider than at its middle the wrap may get low down, before it rests
                     #   on the shoulders instead (and its lower edge sinks into them a little)
ROWS = 9             # heights the inside of the wrap is measured at, bottom to top
KNOT_AT = 0.42       # the knot's angle round from the front, toward +X (the figure's left)
TAIL_W = 0.042       # the tails' width
UNDER = ("Body", "Collar", "Shirt", "Undershirt", "Placket")   # what the wrap lies on


class Scarf:
    """The wrap's shape: the axis (cx, cy), the wrap's half-thickness and half-height, and for N
    directions round the neck the height of its middle and, at ROWS heights from its bottom to its
    top, how far its inside is from the axis. Its cross-section is an oval whose inner side lies
    on the neck and collar."""

    def __init__(self, spec):
        self.cx, self.cy, self.rr, self.rz = spec[:4]
        self.zc = list(spec[4:4 + N])
        self.rin = [list(spec[4 + N + k * N:4 + N + (k + 1) * N]) for k in range(ROWS)]

    def spec(self):
        return [self.cx, self.cy, self.rr, self.rz] + self.zc + [r for row in self.rin for r in row]

    def middle(self, a):
        return sample(self.zc, a)

    def inner(self, a, z):
        """How far the inside of the wrap is from the axis at height z (held at its top and bottom)."""
        s = max(-1.0, min(1.0, (z - self.middle(a)) / self.rz))
        f = (s + 1) / 2 * (ROWS - 1)
        k = min(int(f), ROWS - 2)
        u = f - k
        return sample(self.rin[k], a) * (1 - u) + sample(self.rin[k + 1], a) * u

    def at(self, a, r, z):
        d = around(a)
        return Vector((self.cx + d.x * r, self.cy + d.y * r, z))

    def ring(self, a, phi, fold=1.0):
        """The point at angle phi round the wrap's cross-section (0 outward, pi/2 up) in direction a."""
        z = self.middle(a) + self.rz * math.sin(phi)
        return self.at(a, self.inner(a, z) + self.rr * fold * (1 + math.cos(phi)), z)

    def lift(self, p, clear=0.004, reach=0.025):
        """Where a point of hair goes so it lies over the wrap, `clear` off it; the lift eases
        off over `reach` above and below it."""
        x, y, z = p
        dx, dy = x - self.cx, y - self.cy
        r = math.hypot(dx, dy)
        a = angle_of(dx, dy)
        s = (z - self.middle(a)) / (self.rz + reach)
        base = self.inner(a, z) + self.rr
        if abs(s) >= 1 or r < base - self.rr - 0.03:
            return Vector(p)
        need = base + (self.rr + clear) * math.sqrt(1 - s * s)
        return self.at(a, max(r, need), z)


def build_scarf(shirt):
    neck = max(K.boundary_loops(shirt), key=lambda l: sum(p.z for p in l) / len(l))
    centre = sum(neck, Vector()) / len(neck)
    cx, cy = centre.x, centre.y
    deps = bpy.context.evaluated_depsgraph_get()
    under = [BVHTree.FromObject(bpy.data.objects[n], deps) for n in UNDER if n in bpy.data.objects]

    def surface(a, z):
        """How far out from the axis the outermost of the neck, collar and shirt is, in direction a at height z."""
        d = around(a)
        far = Vector((cx, cy, z)) + d * 0.3
        best = 0.0
        for tree in under:
            hit = tree.ray_cast(far, -d, 0.3)
            if hit[0]:
                best = max(best, math.hypot(hit[0].x - cx, hit[0].y - cy))
        return best

    zc, rows = [], [[] for _ in range(ROWS)]
    for i in range(N):
        a = TAU * i / N
        mid = centre.z + WRAP_UP - WRAP_DIP * max(0.0, math.cos(a)) ** 1.5
        zc.append(mid)
        # what the wrap lies on, from its bottom to a little above its top
        steps = int((2 * WRAP_H + 0.010) / 0.002) + 1
        feel = [(mid - WRAP_H + 0.002 * j, surface(a, mid - WRAP_H + 0.002 * j)) for j in range(steps)]

        def inside(z):
            # the cloth can't cut into what it lies on, and comes in only so steeply above an edge
            return max(r - PULL * abs(z - zz) for zz, r in feel) + HUG

        at_mid = inside(mid)
        for k in range(ROWS):
            z = mid + WRAP_H * (2 * k / (ROWS - 1) - 1)
            r = inside(z)
            rows[k].append(min(r, at_mid + SINK) if z < mid else r)
    scarf = Scarf([cx, cy, WRAP_R, WRAP_H] + zc + [r for row in rows for r in row])
    # the wrap: a thick, soft band round the neck, a little fuller where the cloth overlaps
    sides = 12
    verts = []
    for i in range(AROUND):
        a = TAU * i / AROUND
        fold = 1 + 0.10 * math.sin(2 * a + 0.6)
        for s in range(sides):
            verts.append(scarf.ring(a, TAU * s / sides, fold))
    faces = []
    for i in range(AROUND):
        i2 = (i + 1) % AROUND
        for s in range(sides):
            s2 = (s + 1) % sides
            faces.append((i * sides + s, i * sides + s2, i2 * sides + s2, i2 * sides + s))
    mesh_object("Scarf wrap", verts, faces, ["Scarf"])
    # the knot, at the front a little to one side
    z0 = scarf.middle(KNOT_AT) - 0.006
    knot_at = scarf.at(KNOT_AT, scarf.inner(KNOT_AT, z0) + WRAP_R * 1.9, z0)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1, location=knot_at)
    knot = bpy.context.active_object
    knot.name = "Scarf knot"
    knot.scale = (0.024, 0.018, 0.025)
    knot.rotation_euler = (0.0, 0.25, -KNOT_AT)
    knot.data.materials.append(K.material("Scarf"))
    for poly in knot.data.polygons:
        poly.use_smooth = True
    # two tails from under the knot down the chest, the shorter one over the longer
    tree = BVHTree.FromObject(shirt, deps)
    for name, x0, x1, length, lift in (("Scarf tail 1", knot_at.x + 0.004, knot_at.x + 0.022, 0.20, 0.013),
                                       ("Scarf tail 2", knot_at.x - 0.010, knot_at.x - 0.024, 0.155, 0.019)):
        rows_, cols = 16, 3
        verts, index, mats = [], {}, []
        for j in range(rows_ + 1):
            t = j / rows_
            z = knot_at.z - 0.006 - length * t
            xc = x0 + (x1 - x0) * t * t
            w = TAIL_W * (0.80 + 0.20 * min(1.0, t * 3)) / 2
            for i in range(cols + 1):
                x = xc - w + 2 * w * i / cols
                hit = tree.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
                if hit[0]:
                    index[(i, j)] = len(verts)
                    verts.append(hit[0] + hit[1] * (lift + 0.004 * (1 - t)))
        faces = []
        for j in range(rows_):
            t = (j + 0.5) / rows_
            stripe = 0.80 < t < 0.85 or 0.90 < t < 0.95
            for i in range(cols):
                quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if all(q in index for q in quad):
                    faces.append(tuple(index[q] for q in quad))
                    mats.append(1 if stripe else 0)
        mesh_object(name, verts, faces, ["Scarf", "ScarfStripe"], mats, thickness=0.004)
    bpy.context.scene["outfit_scarf"] = scarf.spec()
    mids = [r for r in rows[ROWS // 2]]
    print(f"  scarf: inside of the wrap {min(mids):.3f}..{max(mids):.3f} from the neck's axis, knot at {tuple(round(v, 3) for v in knot_at)}")
    return scarf


# ------------------------------------------------------------------ patched trousers and riding boots

def sample_round(values, a):
    """One of len(values) values taken round an axis (from the front, toward +X), at any angle."""
    m = len(values)
    f = (a % TAU) / TAU * m
    i = int(f) % m
    t = f - math.floor(f)
    return values[i] * (1 - t) + values[(i + 1) % m] * t


def knee_points(trousers):
    """The middle of each trouser leg at the knee, where its thigh and shin regions meet: {side: point}."""
    me = trousers.data
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    thigh, shin = set(), set()
    for p in me.polygons:
        if sets[p.index] == 256:
            thigh.update(p.vertices)
        elif sets[p.index] == 257:
            shin.update(p.vertices)
    co = np.array([me.vertices[i].co[:] for i in thigh & shin])
    return {side: Vector(co[np.sign(co[:, 0]) == side].mean(axis=0)) for side in (-1, 1)}


# the knee patches: side (+1 is the figure's left), how far out from the leg's middle and up from
# the knee, width, height and turn; not quite a pair, as patches sewn on by hand aren't
PATCHES = (
    (1, 0.003, 0.016, 0.082, 0.098, 0.09),
    (-1, 0.006, 0.004, 0.090, 0.078, -0.06),
)
PATCH_ROUND = 5.0     # how square the patches' corners are (a superellipse)
STITCH_IN = 0.0055    # the stitching round each patch, this far in from its edge


def build_patches(trousers):
    """A cloth patch on the front of each knee, laid on the trouser leg ("Patch knee L", "R")."""
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(trousers, deps)
    knees = knee_points(trousers)
    n = 10
    for side, across, up, w, h, turn in PATCHES:
        k = knees[side]
        s_ = "L" if side > 0 else "R"

        def on_leg(u, v, lift):
            """The point (u across, v up from the patch's middle) on the trouser leg, and its normal."""
            x = k.x + side * across + u * math.cos(turn) - v * math.sin(turn)
            z = k.z + up + u * math.sin(turn) + v * math.cos(turn)
            hit = tree.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
            return (hit[0] + hit[1] * lift, hit[1]) if hit[0] else (None, None)

        index, verts = {}, []
        for j in range(n + 1):
            for i in range(n + 1):
                s, t = 2 * i / n - 1, 2 * j / n - 1
                m = max(abs(s), abs(t))
                if m > 0:
                    q = (abs(s) ** PATCH_ROUND + abs(t) ** PATCH_ROUND) ** (1 / PATCH_ROUND)
                    s, t = s * m / q, t * m / q
                p, _ = on_leg(s * w / 2, t * h / 2, 0.0015)
                if p is not None:
                    index[(i, j)] = len(verts)
                    verts.append(p)
        faces = []
        for j in range(n):
            for i in range(n):
                quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if all(q in index for q in quad):
                    faces.append(tuple(index[q] for q in quad))
        mesh_object(f"Patch knee {s_}", verts, faces, ["Patch"], thickness=0.0018)
        # running stitches round it, a little in from the edge
        path = []
        for i in range(36):
            a = TAU * i / 36
            c, s = math.cos(a), math.sin(a)
            u = math.copysign(abs(c) ** (2 / PATCH_ROUND), c) * (w / 2 - STITCH_IN)
            v = math.copysign(abs(s) ** (2 / PATCH_ROUND), s) * (h / 2 - STITCH_IN)
            p, nrm = on_leg(u, v, 0.0015)
            if p is not None:
                path.append((p, nrm))
        piping(f"Patch stitch {s_}", path, True, width=0.0022, height=0.0010, lift=0.0006, mat_name="Stitch", sides=4)
    print(f"  patches on the knees at {[round(k.z, 3) for k in knees.values()]}")


SHAFT_AROUND = 32       # points round a riding boot's shaft
SHAFT_ROWS = 14         # heights it is measured at, from its foot to its top edge
SHAFT_FROM = 0.100      # the shaft's foot, just above the boot's instep (times the boot's size, as boot())
SHAFT_BELOW_KNEE = 0.060    # its top edge is this far below the knee at the back,
SHAFT_RISE = 0.022      #   and this much higher at the front
SHAFT_CLEAR = 0.002     # its inside, off the boot's ankle and the trouser leg it's over
SHAFT_CALF = 0.97       # it's fullest at the calf, this much of the trouser leg's width,
SHAFT_GATHER = 0.93     #   and at its top this much: the trousers above blouse out over it
GATHER = 0.04           #   for this far up
LEATHER = 0.003
CUFF = 0.022            # the turned-down top, in darker leather,
CUFF_OUT = 0.0015       #   standing this much proud of the shaft
REACH = 0.12            # how far out from a leg's axis to look for it


class Shaft:
    """One riding boot's shaft. The leg's axis (x0 + ax z, y0 + ay z at height z), the height of
    the shaft's foot, and for SHAFT_AROUND directions round the leg (from the front, toward +X)
    the height of its top edge and how far its inside is from the axis at each of its rows.
    It flares from the ankle to the top, where it just clears the trouser leg; below that the
    trousers tuck in (the export's "riding" shape, Shaft.tuck)."""

    def __init__(self, spec):
        self.x0, self.y0, self.ax, self.ay, self.z0 = spec[:5]
        m = SHAFT_AROUND
        self.top = list(spec[5:5 + m])
        self.rin = [list(spec[5 + m + k * m:5 + m + (k + 1) * m]) for k in range(SHAFT_ROWS)]

    def spec(self):
        return [self.x0, self.y0, self.ax, self.ay, self.z0] + self.top + [r for row in self.rin for r in row]

    def axis(self, z):
        return self.x0 + self.ax * z, self.y0 + self.ay * z

    @staticmethod
    def row_heights(z0, top):
        """The rows' heights: evenly up the shaft, then the cuff's foot and the top edge."""
        below = top - CUFF - 0.002
        return [z0 + (below - z0) * k / (SHAFT_ROWS - 3) for k in range(SHAFT_ROWS - 2)] + [top - CUFF, top]

    def inner(self, a, z):
        zs = self.row_heights(self.z0, sample_round(self.top, a))
        z = max(zs[0], min(zs[-1], z))
        k = 0
        while k < SHAFT_ROWS - 2 and zs[k + 1] < z:
            k += 1
        u = (z - zs[k]) / max(1e-9, zs[k + 1] - zs[k])
        return sample_round(self.rin[k], a) * (1 - u) + sample_round(self.rin[k + 1], a) * u

    def at(self, a, r, z):
        cx, cy = self.axis(z)
        d = around(a)
        return Vector((cx + d.x * r, cy + d.y * r, z))

    def tuck(self, p, give=0.0015):
        """Where a point of the trouser leg goes so it is inside the shaft, `give` off it; just
        above the top edge the leg gathers in to it."""
        x, y, z = p
        cx, cy = self.axis(z)
        dx, dy = x - cx, y - cy
        r = math.hypot(dx, dy)
        a = angle_of(dx, dy)
        top = sample_round(self.top, a)
        if z > top + GATHER or r < 1e-6:
            return Vector(p)
        target = self.inner(a, min(z, top)) - give
        if z > top:                        # easing out to the leg's own width
            target += (r - target) * smoothstep(z, top, top + GATHER)
        return self.at(a, target, z) if r > target else Vector(p)


def side_tree(obj, side, deps):
    """A BVH tree of the faces of `obj` on one side of the figure (where x has the sign of side)."""
    ev = obj.evaluated_get(deps)
    me = ev.to_mesh()
    tree = BVHTree.FromPolygons([v.co.copy() for v in me.vertices],
                                [tuple(f.vertices) for f in me.polygons if side * f.center.x > 0])
    ev.to_mesh_clear()
    return tree


def build_riding_boots(trousers):
    """A tall riding boot's shaft over each lace-up boot's ankle, up to just below the knee
    ("Riding L", "R"): the game shows them, and hides the laces, for riding boots."""
    deps = bpy.context.evaluated_depsgraph_get()
    knees = knee_points(trousers)
    co = np.array([v.co[:] for v in trousers.data.vertices])
    angles = [TAU * i / SHAFT_AROUND for i in range(SHAFT_AROUND)]
    shafts = {}
    for side in (-1, 1):
        s = "L" if side > 0 else "R"
        knee = knees[side]
        feet = BVHTree.FromObject(bpy.data.objects[f"Boot {s}"], deps)
        legs = side_tree(trousers, side, deps)   # this leg only: hers are close enough together
                                                  # that a look from outside one starts in the other
        # the leg's axis: the middle of the trouser leg from above the hem to below the knee
        mine = co[np.sign(co[:, 0]) == side]
        zs, xs, ys = [], [], []
        for z in np.arange(0.17, knee.z - 0.07, 0.02):
            band = mine[np.abs(mine[:, 2] - z) < 0.008]
            if len(band) >= 8:
                zs.append(z)
                xs.append(band[:, 0].mean())
                ys.append(band[:, 1].mean())
        ax, x0 = np.polyfit(zs, xs, 1)
        ay, y0 = np.polyfit(zs, ys, 1)
        z0 = SHAFT_FROM * K.B.boot
        shaft = Shaft([float(x0), float(y0), float(ax), float(ay), z0] + [0.0] * SHAFT_AROUND * (SHAFT_ROWS + 1))

        def surface(tree, a, z):
            """How far out from the axis `tree` reaches in direction a at height z (0 if it isn't
            there). The look starts short of the other leg."""
            d = around(a)
            far = shaft.at(a, REACH, z)
            hit = tree.ray_cast(far, -d, REACH)
            if not hit[0]:
                return 0.0
            cx, cy = shaft.axis(z)
            return math.hypot(hit[0].x - cx, hit[0].y - cy)

        shaft.top = [knee.z - SHAFT_BELOW_KNEE + SHAFT_RISE * max(0.0, math.cos(a)) ** 1.5 for a in angles]
        rows = [[0.0] * SHAFT_AROUND for _ in range(SHAFT_ROWS)]
        for i, a in enumerate(angles):
            top = shaft.top[i]
            ankle = max(surface(feet, a, z0 + 0.01 * j) for j in range(6)) + SHAFT_CLEAR
            calf_z = z0 + 0.62 * (top - z0)
            calf = surface(legs, a, calf_z) * SHAFT_CALF + SHAFT_CLEAR
            rim = max(surface(legs, a, top - 0.01 * j) for j in range(3)) * SHAFT_GATHER + SHAFT_CLEAR
            for k, z in enumerate(Shaft.row_heights(z0, top)):
                # from the ankle it fills out to the calf, then comes in a little to the top
                u = (z - z0) / (top - z0)
                r = ankle + (calf - ankle) * smoothstep(u, 0.08, 0.62) + (rim - calf) * smoothstep(u, 0.62, 1.0)
                rows[k][i] = max(r, surface(feet, a, z) + SHAFT_CLEAR)
        # a little smoothing round the leg
        for k in range(SHAFT_ROWS):
            row = rows[k]
            rows[k] = [(row[i - 1] + 2 * row[i] + row[(i + 1) % SHAFT_AROUND]) / 4 for i in range(SHAFT_AROUND)]
        shaft.rin = rows
        verts, mats = [], []
        for k in range(SHAFT_ROWS):
            for i, a in enumerate(angles):
                z = Shaft.row_heights(z0, shaft.top[i])[k]
                proud = CUFF_OUT if k >= SHAFT_ROWS - 2 else 0.0
                verts.append(shaft.at(a, rows[k][i] + LEATHER + proud, z))
        faces = grid_faces(SHAFT_AROUND, SHAFT_ROWS)
        mats = [1 if f // SHAFT_AROUND >= SHAFT_ROWS - 2 else 0 for f in range(len(faces))]
        mesh_object(f"Riding {s}", verts, faces, ["Boots", "BootCuff"], mats, thickness=LEATHER)
        shafts[side] = shaft
        print(f"  riding boot {s}: ankle {min(rows[0]):.3f}..{max(rows[0]):.3f}, top {min(rows[-1]):.3f}..{max(rows[-1]):.3f}"
              f" from the leg's axis, top edge {min(shaft.top):.3f}..{max(shaft.top):.3f}")
    bpy.context.scene["outfit_riding"] = shafts[1].spec() + shafts[-1].spec()
    return shafts


def riding_shafts(spec):
    """The two shafts from the scene's "outfit_riding": {side: Shaft}."""
    half = len(spec) // 2
    return {1: Shaft(list(spec[:half])), -1: Shaft(list(spec[half:]))}


# ------------------------------------------------------------------ the work overshirt

OPEN_TOP = 0.036      # half the open front's width at the neck,
OPEN_HEM = 0.026      #   and from the chest down (it falls nearly straight there)
FACING = 0.013        # the front edges' facing, out from the opening
LONGER = 0.065        # the overshirt is this much longer than the jacket,
FLARE = 0.006         #   and stands this much further out at its hem
STAND = (0.022, 0.009)    # the collar's height up the neck at the back and at its points,
FALL = (0.012, 0.052)     #   and how far below the neckline its turned-down edge comes there
ROLL = 0.006              # the fold at its top stands this far out from the neckline
POINTS_AT = 0.030     # the collar's ends, this far either side of the middle at the neck


def surface_tree(objs, deps):
    """One BVH tree over several objects (with their modifiers), in world space."""
    verts, polys = [], []
    for o in objs:
        ev = o.evaluated_get(deps)
        me = ev.to_mesh()
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in me.vertices]
        polys += [tuple(base + i for i in f.vertices) for f in me.polygons]
        ev.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys)


def face_out(verts, faces, out_of):
    """The faces turned, if need be, so they face away from out_of(point) (a point inside)."""
    a, b, c = (Vector(verts[i]) for i in faces[len(faces) // 2][:3])
    normal = (b - a).cross(c - a)
    centre = (a + b + c) / 3
    return faces if normal.dot(centre - out_of(centre)) > 0 else [f[::-1] for f in faces]


def ring_by_angle(loop, centre):
    """A ring of points round a vertical axis through `centre`, as a function of the angle from
    the front (toward +X): the ring's point in that direction, interpolated."""
    pts = sorted(((math.atan2(p.x - centre.x, -(p.y - centre.y)) % TAU, p) for p in loop), key=lambda t: t[0])
    angles = [a for a, _ in pts]

    def at(a):
        a %= TAU
        k = next((i for i, b in enumerate(angles) if b > a), len(angles))
        a0, p0 = pts[k - 1] if k else (pts[-1][0] - TAU, pts[-1][1])
        a1, p1 = pts[k] if k < len(pts) else (pts[0][0] + TAU, pts[0][1])
        return p0.lerp(p1, (a - a0) / max(1e-9, a1 - a0))
    return at


def walk_down(tree, start, out, distance, step=0.003):
    """From `start`, along the surface of `tree` away from the neck (out and down) for `distance`:
    where the collar's fall reaches. Returns the point and the surface's normal there."""
    want = (out - Vector((0, 0, 0.7))).normalized()
    p = tree.find_nearest(start)[0]
    gone = 0.0
    while gone < distance:
        loc, nrm, _, _ = tree.find_nearest(p)
        t = want - nrm * want.dot(nrm)
        if t.length < 1e-6:
            break
        p = tree.find_nearest(loc + t.normalized() * step)[0]
        gone += step
    loc, nrm, _, _ = tree.find_nearest(p)
    return loc, nrm


def build_overshirt(shirt):
    """The work overshirt, worn open over a cream tee: the jacket's body and sleeves with its own
    front ("Overshirt ..."): the tee in the opening, a facing down each front edge, a turn-down
    collar with points, a longer hem and one patch pocket. The game hides the jacket's band
    collar, placket, buttons and pockets for it."""
    deps = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(shirt, deps)
    loops = K.boundary_loops(shirt)
    neck = max(loops, key=lambda l: sum(p.z for p in l) / len(l))
    hem = min(loops, key=lambda l: sum(p.z for p in l) / len(l))
    hem_z = sum(p.z for p in hem) / len(hem)
    chest_z = K.B.Z(1.25)
    centre = sum(neck, Vector()) / len(neck)
    neck_at = ring_by_angle(neck, centre)
    front = sorted((p for p in neck if p.y < centre.y), key=lambda p: p.x)
    top_z = min(p.z for p in front if abs(p.x) < 0.05)

    def neck_z(x):
        """The neckline's height at the front, at x."""
        return float(np.interp(x, [p.x for p in front], [p.z for p in front]))

    def half(z):
        return OPEN_HEM + (OPEN_TOP - OPEN_HEM) * smoothstep(z, chest_z, top_z)

    def axis_at(p):
        return Vector((centre.x, centre.y, p.z))

    # the longer hem: the jacket's hem carried down and a little out, open at the front
    hc = sum(hem, Vector()) / len(hem)
    ring = [p for p, _ in resample([(p, Vector((0, 0, 1))) for p in hem], 0.009, closed=True)]
    rows = 4
    verts = []
    for j in range(rows):
        t = j / (rows - 1)
        for p in ring:
            out = Vector((p.x - hc.x, p.y - hc.y, 0)).normalized()
            verts.append(p + out * FLARE * t ** 1.5 + Vector((0, 0, -LONGER * t)))
    m = len(ring)
    faces = []
    for f in grid_faces(m, rows):
        mid = sum((verts[i] for i in f), Vector()) / 4
        if mid.y < hc.y and abs(mid.x) < OPEN_HEM + FACING * 0.6:
            continue
        faces.append(f)
    faces = face_out(verts, faces, axis_at)
    longer = mesh_object("Overshirt hem", verts, faces, ["Shirt"], thickness=0.0025)
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    both = surface_tree([shirt, longer], deps)

    def on(t, x, z, lift):
        hit = t.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
        return (hit[0] + hit[1] * lift, hit[1]) if hit[0] else (None, None)

    # the tee in the opening, up to the neckline
    cols, rows = 6, 18
    index, verts = {}, []
    for j in range(rows + 1):
        for i in range(cols + 1):
            u = 2 * i / cols - 1
            z_top = neck_z(u * OPEN_TOP) - 0.001
            z = hem_z + 0.003 + (z_top - hem_z - 0.003) * j / rows
            x = u * (half(z) + 0.003)
            p, _ = on(tree, x, z, 0.0045)
            if p is not None:
                index[(i, j)] = len(verts)
                verts.append(p)
    faces = []
    for j in range(rows):
        for i in range(cols):
            quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if all(q in index for q in quad):
                faces.append(tuple(index[q] for q in quad))
    mesh_object("Overshirt tee", verts, face_out(verts, faces, axis_at), ["Tee"], thickness=0.0015)
    # the facing down each front edge, from the hem to the collar
    for side in (-1, 1):
        index, verts = {}, []
        rows, cols = 22, 3
        bottom = hem_z - LONGER + 0.002
        for j in range(rows + 1):
            for i in range(cols + 1):
                u = i / cols
                z_top = neck_z(side * (OPEN_TOP + FACING * u)) - 0.002
                z = bottom + (z_top - bottom) * j / rows
                x = side * (half(z) + FACING * u)
                p, _ = on(both, x, z, 0.0068 - 0.0043 * u)
                if p is not None:
                    index[(i, j)] = len(verts)
                    verts.append(p)
        faces = []
        for j in range(rows):
            for i in range(cols):
                quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if all(q in index for q in quad):
                    faces.append(tuple(index[q] for q in quad))
        mesh_object(f"Overshirt edge {'L' if side > 0 else 'R'}", verts, face_out(verts, faces, axis_at), ["Shirt"],
                    thickness=0.002)
    # the collar: a stand up from the neckline, rolling over into a fall that lies on the shoulders
    # and comes down the chest to a point either side of the opening
    a_end = next(a for a in np.linspace(0.05, 1.5, 300) if neck_at(a).x - centre.x > POINTS_AT)
    angles = np.linspace(a_end, TAU - a_end, 48)
    axis = Vector((centre.x, centre.y, 0))

    def reach(out, z):
        """How far out from the neck's axis the shirt is in direction `out` at height z (0 above it)."""
        o = Vector((axis.x, axis.y, z))
        hit = tree.ray_cast(o + out * 0.4, -out, 0.4)
        return (hit[0] - o).dot(out) if hit[0] else 0.0

    # each column of the collar as (out from the neck's axis, height) pairs: up the stand from the
    # neckline, over the fold, and down the fall to its edge, which lies a little way down the shirt
    cols = []
    for a in angles:
        s = smoothstep(math.cos(a), 0.0, math.cos(a_end))
        stand = STAND[0] + (STAND[1] - STAND[0]) * s
        fall = FALL[0] + (FALL[1] - FALL[0]) * s ** 1.6
        out = Vector((math.sin(a), -math.cos(a), 0))
        n = neck_at(a)
        r0, z0 = (n - axis).dot(out) + 0.0015, n.z
        edge, _ = walk_down(tree, n + out * 0.004 + Vector((0, 0, -0.004)), out, fall)
        cols.append((out, r0, z0, stand, (edge - axis).dot(out), edge.z))
    # smooth the edge round the neck, so the walk's small steps don't show
    for _ in range(4):
        cols = [(c[0], c[1], c[2], c[3],
                 (cols[max(i - 1, 0)][4] + 2 * c[4] + cols[min(i + 1, len(cols) - 1)][4]) / 4,
                 (cols[max(i - 1, 0)][5] + 2 * c[5] + cols[min(i + 1, len(cols) - 1)][5]) / 4)
                for i, c in enumerate(cols)]
    grid = []
    for out, r0, z0, stand, re, ze in cols:
        rt, zt = r0 + 0.002, z0 + stand
        rr, zr = rt + ROLL, zt + 0.002
        prof = [(r0, z0), (r0 + 0.0008, z0 + stand * 0.5), (rt, zt), (rt + ROLL * 0.5, zt + 0.0035), (rr, zr)]
        for k in range(1, 7):
            t = k / 6
            r = rr + (re - rr) * t + 0.003 * math.sin(math.pi * t)
            z = zr + (ze - zr) * t
            r = max(r, reach(out, z) + 0.003)
            prof.append((r, z))
        grid.append([(out, r, z) for r, z in prof])
    # the cloth's thickness: an inner skin a little way in, square to the profile
    outer, inner = [], []
    for col in grid:
        o_col, i_col = [], []
        for k, (out, r, z) in enumerate(col):
            (_, r1, z1), (_, r2, z2) = col[max(k - 1, 0)], col[min(k + 1, len(col) - 1)]
            dr, dz = r2 - r1, z2 - z1
            ln = math.hypot(dr, dz) or 1.0
            nr, nz = -dz / ln, dr / ln
            o_col.append(axis + out * r + Vector((0, 0, z)))
            i_col.append(axis + out * (r - nr * 0.0018) + Vector((0, 0, z - nz * 0.0018)))
        outer.append(o_col)
        inner.append(i_col)
    m, rows = len(grid), len(grid[0])
    verts = [p for col in outer for p in col] + [p for col in inner for p in col]
    at = lambda c, r, skin=0: skin * m * rows + c * rows + r
    faces = []
    for c in range(m - 1):
        for r in range(rows - 1):
            faces.append((at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r + 1)))
            faces.append((at(c, r, 1), at(c, r + 1, 1), at(c + 1, r + 1, 1), at(c + 1, r, 1)))
    for c in range(m - 1):        # along the neckline and the edge
        faces.append((at(c, 0), at(c, 0, 1), at(c + 1, 0, 1), at(c + 1, 0)))
        faces.append((at(c, rows - 1), at(c + 1, rows - 1), at(c + 1, rows - 1, 1), at(c, rows - 1, 1)))
    for c in (0, m - 1):          # the two ends
        for r in range(rows - 1):
            faces.append((at(c, r), at(c, r + 1), at(c, r + 1, 1), at(c, r, 1)))
    collar = mesh_object("Overshirt collar", verts, faces, ["Shirt"])
    bm = bmesh.new()
    bm.from_mesh(collar.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(collar.data)
    bm.free()
    # one patch pocket, on the left of the chest, with a hemmed top
    x0 = max(0.052 * K.B.chest, OPEN_HEM + FACING + 0.012)      # clear of the front edge
    x1 = x0 + 0.056 * K.B.chest ** 0.5
    K.surface_patch("Overshirt pocket", tree, x0, x1, K.B.Z(1.200), K.B.Z(1.285), 0.003, "Shirt", n=8, round_bottom=0.005)
    K.surface_patch("Overshirt pocket hem", tree, x0 - 0.0005, x1 + 0.0005, K.B.Z(1.277), K.B.Z(1.287), 0.0048, "Trim", n=8)
    print(f"  overshirt: hem {hem_z:.3f} down to {hem_z - LONGER:.3f}, open {OPEN_HEM}..{OPEN_TOP}, collar ends at "
          f"{math.degrees(a_end):.0f} degrees")


# ------------------------------------------------------------------ the trail trousers

CARGO = (0.086, 0.118)    # the cargo pockets' width and height,
CARGO_UP = 0.075          #   their bottom this far above the knee,
CARGO_FLAP = 0.030        #   and their flap this deep
TURNUP = 0.040            # the turn-ups' height at the hem


def build_trail(trousers):
    """The trail trousers' pieces: a cargo pocket with a snapped flap on the outside of each
    thigh ("Cargo ...") and a turned-up cuff at each hem ("Turnup ...", hidden in riding boots)."""
    deps = bpy.context.evaluated_depsgraph_get()
    knees = knee_points(trousers)
    co = np.array([v.co[:] for v in trousers.data.vertices])
    for side in (-1, 1):
        s_ = "L" if side > 0 else "R"
        tree = side_tree(trousers, side, deps)
        k = knees[side]
        z0 = k.z + CARGO_UP
        z1 = z0 + CARGO[1]
        band = co[(np.sign(co[:, 0]) == side) & (np.abs(co[:, 2] - (z0 + z1) / 2) < 0.01)]
        yc = float(band[:, 1].min() + band[:, 1].max()) / 2 - 0.004

        def on_side(y, z, lift):
            hit = tree.ray_cast(Vector((side * 0.6, y, z)), Vector((-side, 0, 0)))
            return (hit[0] + hit[1] * lift, hit[1]) if hit[0] else (None, None)

        def patch(name, y0, y1, za, zb, lift, mat_name, thickness, round_bottom=0.0, n=8):
            index, verts = {}, []
            for j in range(n + 1):
                for i in range(n + 1):
                    u = abs(2 * i / n - 1)
                    z = za + (zb - za) * j / n
                    if round_bottom and j == 0:
                        z = za + round_bottom * u ** 4
                    p, _ = on_side(y0 + (y1 - y0) * i / n, z, lift)
                    if p is not None:
                        index[(i, j)] = len(verts)
                        verts.append(p)
            faces = []
            for j in range(n):
                for i in range(n):
                    quad = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                    if all(q in index for q in quad):
                        faces.append(tuple(index[q] for q in quad))
            faces = face_out(verts, faces, lambda p: Vector((k.x, p.y, p.z)))
            return mesh_object(name, verts, faces, [mat_name], thickness=thickness)

        w = CARGO[0] / 2
        patch(f"Cargo pocket {s_}", yc - w, yc + w, z0, z1, 0.002, "Trousers", 0.005, round_bottom=0.006)
        patch(f"Cargo flap {s_}", yc - w - 0.003, yc + w + 0.003, z1 - CARGO_FLAP, z1 + 0.006, 0.0075, "Cargo", 0.002)
        p, nrm = on_side(yc, z1 - CARGO_FLAP + 0.009, 0.0085)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=p)
        snap = bpy.context.active_object
        snap.name = f"Cargo snap {s_}"
        snap.scale = (0.0045, 0.0045, 0.0045)
        snap.rotation_euler = nrm.to_track_quat("Z", "Y").to_euler()
        snap.scale.z = 0.0045 * 0.45
        snap.data.materials.append(K.material("Brass"))
        for poly in snap.data.polygons:
            poly.use_smooth = True
    # the turn-ups: a band of cloth up from each hem, standing a little proud of the leg
    loops = K.boundary_loops(trousers)
    for loop in sorted(loops, key=lambda l: sum(p.z for p in l) / len(l))[:2]:
        lc = sum(loop, Vector()) / len(loop)
        side = 1 if lc.x > 0 else -1
        tree = side_tree(trousers, side, deps)
        ring = [p for p, _ in resample([(p, Vector((0, 0, 1))) for p in loop], 0.008, closed=True)]
        verts = []
        rows = 3

        def reach(p, out, z):
            """How far out from the hem's middle the leg is, above p at height z (p's own if unsure)."""
            r_p = math.hypot(p.x - lc.x, p.y - lc.y)
            hit = tree.ray_cast(Vector((lc.x, lc.y, z)) + out * 0.2, -out, 0.2)
            if not hit[0]:
                return r_p
            return min(r_p + 0.01, max(r_p - 0.006, math.hypot(hit[0].x - lc.x, hit[0].y - lc.y)))

        for j in range(rows):
            t = j / (rows - 1)
            for p in ring:
                out = Vector((p.x - lc.x, p.y - lc.y, 0)).normalized()
                z = p.z + TURNUP * t
                # from round the hem (which flares a little) in to lie on the leg at the top
                hem_r = math.hypot(p.x - lc.x, p.y - lc.y)
                r = hem_r + (reach(p, out, p.z + TURNUP) - hem_r) * t
                r = max(r, reach(p, out, z) + 0.0015) if j else r
                proud = 0.0032 - 0.0012 * t + 0.0008 * math.sin(math.pi * t)
                verts.append(Vector((lc.x, lc.y, z)) + out * (r + proud))
        faces = face_out(verts, grid_faces(len(ring), rows), lambda p: Vector((lc.x, lc.y, p.z)))
        mesh_object(f"Turnup {'L' if side > 0 else 'R'}", verts, faces, ["Turnup"], thickness=0.0025)
    print(f"  trail: cargo pockets from {CARGO_UP} above the knees, turn-ups {TURNUP} high")


def build_all(body, shirt, eye_z, kit):
    global K
    K = kit
    build_vest(shirt)
    build_overshirt(shirt)
    build_hat(body, eye_z)
    build_scarf(shirt)
    trousers = bpy.data.objects["Trousers"]
    build_patches(trousers)
    build_riding_boots(trousers)
    build_trail(trousers)
