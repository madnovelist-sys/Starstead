"""Which base body a colonist is built from, and how to carry measurements across bodies.

The build and rig scripts were tuned on the male stylized base body, so their heights are
given in metres on that body. Both base bodies come from the same mesh (the same vertices
and body-part regions), so matching landmarks can be found on each: the ankle, knee, crotch,
waist, armpit, neck, chin, eyes and crown. Z() maps a height on the male body to the same
place on the body being built, piece by piece between landmarks. On the male body it changes
nothing, so the male colonist builds exactly as before.
"""
import numpy as np

# Measured on the male base body by marks() below; kept fixed so Z() is exact for him.
MALE_MARKS = (0.0, 0.1058, 0.4859, 0.7968, 1.0444, 1.2725, 1.404, 1.4695, 1.63, 1.7942)

# What differs between the bodies beyond heights.
BODIES = {
    "male": dict(
        head_scale=0.715,  # grounded ~7.1-head adult male proportions        # about 6.3 heads tall without hair, as on the model sheet
        slim=0.95,              # the base body is heroic; narrow the chest and shoulders
        trouser_r=0.060,        # trouser legs hang straight at this radius below the knee
        boot=1.0,               # boot size
        chest=1.0,              # chest pocket spacing and size, across
        shoulder=1.0,           # how far out the shoulders are
        ears=0.67,              # ear size against the base body's
        brow=1.0,               # brow thickness
        bust=None,              # (apex across, apex height, depth) in metres on this body, or None
        game_scale=41.0,        # game units per metre: puts the eyes where the classic figure's are
    ),
    "female": dict(
        head_scale=0.720,  # grounded ~7.1-head adult female proportions
        slim=1.0,
        trouser_r=0.055,
        boot=0.9,
        chest=0.78,
        shoulder=0.79,  # natural adult female shoulders
        ears=0.60,
        brow=0.7,
        bust=(0.050, 1.150, 0.039),
        game_scale=42.6,        # a little under his height in play: about 6% shorter
    ),
}

FOOT_SETS = [288, 316, 317, 318, 319, 320, 321, 322]

# the eyebrows sit this much lower than first modelled, just above the eye: Pete found them too
# high, even with Brow height at its lowest (build_colonist.add_brows, and the export's
# brow_height shape follows them)
BROW_DROP = 0.013


def marks(body):
    """The landmarks of a base body, before any of the build's changes."""
    me = body.data
    sets = np.zeros(len(me.polygons), dtype=np.int32)
    me.attributes[".sculpt_face_set"].data.foreach_get("value", sets)
    centres = np.zeros(len(me.polygons) * 3)
    me.polygons.foreach_get("center", centres)
    centres = centres.reshape(-1, 3)
    co = np.zeros(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)

    def z(s):
        return centres[sets == s][:, 2]
    eye = body.children[0].matrix_world.translation
    return tuple(round(float(v), 4) for v in (
        0.0, z(288).max(), (z(256).min() + z(257).max()) / 2, z(258).min(), z(258).max(),
        z(260).min(), z(6).min(), z(46).min(), eye.z, co[:, 2].max()))


def which_body(body):
    """male or female, from the base body's height (1.80 m and 1.61 m)."""
    return "male" if body.dimensions.z > 1.7 else "female"


class Profile:
    """Measurements for one body. `marks` are its base landmarks."""

    def __init__(self, kind, body_marks):
        self.kind = kind
        self.marks = tuple(body_marks) if kind != "male" else MALE_MARKS
        self.__dict__.update(BODIES[kind])
        self.chin_m, self.chin = MALE_MARKS[7], self.marks[7]

    def Z(self, z):
        """A height on the male base body, on this body."""
        if self.kind == "male":
            return z
        m, b = np.array(MALE_MARKS), np.array(self.marks)
        if z > m[-1]:
            return float(b[-1] + (z - m[-1]) * (b[-1] - b[-2]) / (m[-1] - m[-2]))
        return float(np.interp(z, m, b))

    def built(self, z):
        """A height on the built male colonist (head already scaled about the chin), on this
        built colonist. Below the chin it's Z(); above it, the head's own scaling comes in."""
        if self.kind == "male":
            return z
        if z <= self.chin_m:
            return self.Z(z)
        male_base = self.chin_m + (z - self.chin_m) / BODIES["male"]["head_scale"]
        return self.chin + (self.Z(male_base) - self.chin) * self.head_scale

    def head_ratio(self):
        """How tall this built head is next to the built male head (chin to crown)."""
        m = (MALE_MARKS[-1] - MALE_MARKS[7]) * BODIES["male"]["head_scale"]
        return (self.marks[-1] - self.marks[7]) * self.head_scale / m
