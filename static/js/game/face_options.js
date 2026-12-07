const MAKEUP = new Map([
  ["soft-rose", { lip: "#a35b59", cheek: "#c07176", eye: "#73514d", strength: 0.53 }],
  ["copper", { lip: "#9e5138", cheek: "#bd724c", eye: "#9b5e3f", strength: 0.75 }],
  ["berry", { lip: "#84384b", cheek: "#b75b70", eye: "#6a435e", strength: 0.84 }],
  ["smoky", { lip: "#995957", cheek: "#b67c77", eye: "#493945", strength: 1 }],
]);
const BEARDS = new Map([["stubble", 1], ["mustache", 2], ["goatee", 3], ["short-beard", 4]]);

export function faceOption(look) {
  if (look?.gender === "female") {
    const makeup = MAKEUP.get(look.makeup);
    return makeup ? { ...makeup, beard: 0 } : null;
  }
  const beard = BEARDS.get(look?.facial_hair);
  return beard ? { beard, hair: look.hair || "#5a3a26" } : null;
}
