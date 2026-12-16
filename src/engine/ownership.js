import { deriveRoles, paletteSwatches } from "./theme.js";
import { makeRecolour } from "./stockmap.js";
import { elements, attr } from "./svgdoc.js";

const SENTINEL = {
  id: "sentinel", ramp: null,
  knobs: [0, 1, 2, 3].map((k) => [0, 1, 2, 3, 4].map((i) => "#" + [0x11 + k * 0x22, 0x07 + i * 0x0b, 0xe3].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase())),
};

const sentinelTable = (() => {
  const roles = deriveRoles(SENTINEL);
  const t = new Map();
  SENTINEL.knobs.forEach((f, k) => f.forEach((c) => t.set(c, k)));
  for (const k of [0, 1, 2, 3]) {
    for (const c of roles.KNOBS[k]) t.set(c.toUpperCase(), k);
    for (const r of ["KNOB_ART", "KNOB_LINE", "BARE_TEXT"]) t.set(roles[r][k].toUpperCase(), k);
  }
  t.set(roles.DARK_FILL.toUpperCase(), 0);
  return { roles, t };
})();

export function stockOwnership(name, text, own) {
  const { roles, t } = sentinelTable;
  const out = name === "palette.svg" ? paletteSwatches(SENTINEL, text) : makeRecolour(roles, own)(name, text, {}, null);
  const knobOf = (c) => (c && c.startsWith("#") ? t.get(c.toUpperCase()) ?? null : null);
  return elements(out).map((el) => {
    const tag = out.slice(el.start, el.openEnd);
    return { index: el.index, id: el.id, tag: el.tag, parent: el.parent,
             fill: knobOf(attr(tag, "fill")), stroke: knobOf(attr(tag, "stroke")) };
  });
}

export function ownerOf(map, index) {
  const e = map[index];
  if (e.fill != null) return e.fill;
  if (e.stroke != null) return e.stroke;
  const kids = new Set();
  let painted = false;
  for (const d of map) {
    let p = d.parent, inside = false;
    while (p >= 0) { if (p === index) { inside = true; break; } p = map[p].parent; }
    if (!inside) continue;
    const k = d.fill ?? d.stroke;
    if (k != null) kids.add(k);
    if (k != null || d.fill === null) painted = true;
  }
  return kids.size === 1 ? [...kids][0] : null;
}
