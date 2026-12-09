"""The colonist's fingers. The base mesh holds its hands flat with the fingers spread: the build
curls them gently and draws them together into a resting hand (RELAXED, build_colonist.py), and
the export adds a "grip" shape on each hand that closes them round a tool's handle (GRIP,
rig_export.py), which the game turns on while a tool is in that hand."""
import math

import numpy as np

# each finger's face sets on the base body, knuckle first
FINGERS = {
    "index": (278, 283, 282), "middle": (277, 279, 272), "ring": (280, 274, 275),
    "little": (281, 286, 276), "thumb": (285, 284),
}
PALM, THUMB_ROOT = 273, 359
# a relaxed hand: each joint bends a little more toward the little finger (degrees, knuckle first)
RELAXED = {"index": (16, 26, 14), "middle": (19, 30, 16), "ring": (22, 34, 17), "little": (25, 38, 18), "thumb": (14, 20)}
RELAXED_THUMB_IN = 18  # natural resting thumb adduction alongside the index finger
# from there, a hand closed round a handle: the fingers wrap it, the thumb comes in over them
GRIP = {"index": (44, 58, 33), "middle": (49, 63, 37), "ring": (54, 66, 37), "little": (59, 69, 37), "thumb": (20, 30)}
GRIP_THUMB_IN = 30      # degrees the thumb turns in across the palm


def rotate_about(points, pivot, axis, angles):
    """Rotate each point about the line through `pivot` along `axis` by its own angle (radians)."""
    axis = axis / np.linalg.norm(axis)
    p = points - pivot
    c, s = np.cos(angles)[:, None], np.sin(angles)[:, None]
    return pivot + p * c + np.cross(axis, p) * s + axis * (p @ axis)[:, None] * (1 - c)


def curl_fingers(me, co, curl, close=0.0, thumb_in=0.0, sides=(-1, 1)):
    """New positions for `co` (the vertices of mesh `me`, in metres, whose face sets name the
    hand's parts) with each finger joint bent toward the palm by curl[finger][k] degrees. `close`
    turns each finger partway toward the middle one, closing the fan; `thumb_in` turns the thumb
    in across the palm (degrees). Only the hands on `sides` (+1 is the figure's left) move."""
    co = co.copy()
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

    for side in sides:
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
                angles = math.radians(curl[f][k]) * beyond[k][sel]
                moved[sel] = rotate_about(moved[sel], joints[k], curl_axis, angles)
            if f != "thumb" and close:
                # close the fan: turn the finger in the palm's plane, partway toward the middle finger
                spread = math.atan2(np.dot(normal, np.cross(middle, d)), np.dot(middle, d))
                sel = beyond[0] > 1e-3
                moved[sel] = rotate_about(moved[sel], joints[0], normal, -close * spread * beyond[0][sel])
        if thumb_in:
            # the whole thumb, from its root, turns about the hand's length toward the palm's side
            w = np.zeros(len(co))
            for s in (THUMB_ROOT, *FINGERS["thumb"]):
                w[part[s]] = 1.0
            w = soften(w, 3)
            sel = w > 1e-3
            pivot = joint(PALM, THUMB_ROOT)
            tip = moved[part[FINGERS["thumb"][-1]]].mean(axis=0) - pivot
            toward = 1.0 if np.dot(np.cross(middle, tip), normal) > 0 else -1.0
            moved[sel] = rotate_about(moved[sel], pivot, middle, toward * math.radians(thumb_in) * w[sel])
        co[mine] = moved[mine]
    return co
