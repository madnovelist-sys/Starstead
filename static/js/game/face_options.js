// Her makeup, each part chosen on its own (the Me page's four choices), and his facial hair.
const EYESHADOW = new Map([["rose", "#9c6466"], ["copper", "#8e4a26"], ["plum", "#6c4462"], ["smoky", "#4a3b44"]]);
const EYELINER = new Map([["fine", 1], ["bold", 2], ["winged", 3]]);
const BLUSH = new Map([["rose", "#c4707a"], ["peach", "#de7458"], ["berry", "#b2566e"]]);
const LIPSTICK = new Map([["rose", "#a85a5e"], ["coral", "#c2604c"], ["berry", "#84384b"], ["red", "#a52c2e"]]);
// Before alpha 38 her makeup was one choice of four looks: a look that still has one (one from an
// older server) shows it in parts, as the server now keeps it.
const LEGACY_MAKEUP = {
  "soft-rose": { eyeshadow: "rose", eyeliner: "fine", blush: "rose", lipstick: "rose" },
  copper: { eyeshadow: "copper", eyeliner: "fine", blush: "peach", lipstick: "coral" },
  berry: { eyeshadow: "plum", eyeliner: "fine", blush: "berry", lipstick: "berry" },
  smoky: { eyeshadow: "smoky", eyeliner: "bold", blush: "rose", lipstick: "rose" },
};
const BEARDS = new Map([["stubble", 1], ["mustache", 2], ["goatee", 3], ["short-beard", 4], ["full-beard", 5]]);

/** What the face paint draws for a look: her makeup ({ shadow, liner, blush, lip }: colours, and
 * the eyeliner's weight, 1 fine, 2 bold, 3 winged) or his facial hair ({ beard, hair }), or null
 * for a plain face. */
export function faceOption(look) {
  if (look?.gender === "female") {
    const parts = { ...(LEGACY_MAKEUP[look.makeup] || {}) };
    for (const key of ["eyeshadow", "eyeliner", "blush", "lipstick"]) if (look[key]) parts[key] = look[key];
    const makeup = {
      beard: 0, shadow: EYESHADOW.get(parts.eyeshadow) || null, liner: EYELINER.get(parts.eyeliner) || 0,
      blush: BLUSH.get(parts.blush) || null, lip: LIPSTICK.get(parts.lipstick) || null,
    };
    return makeup.shadow || makeup.liner || makeup.blush || makeup.lip ? makeup : null;
  }
  const beard = BEARDS.get(look?.facial_hair);
  return beard ? { beard, hair: look.hair || "#5a3a26" } : null;
}
