import { mix, oklab } from "./colour.js";
import { nearKey } from "./stockmap.js";
import TABLE from "./field-table.json" with { type: "json" };

const strip = (n) => n.replace(/(_0+\d+_|_\d+_)$/, "");
const rects = (text) => [...text.matchAll(/<rect id="([^"]+)"[^>]*fill="(#[0-9A-Fa-f]+)"/g)].map((m) => [m[1], m[2].toUpperCase()]);

export function readFieldColours(paletteText, classicText) {
  return fieldFrom(rects(paletteText), rects(classicText));
}
function fieldFrom(paletteRects, classicRects) {
  const raw = {}, pal = {}, cf = {}, classic = {};
  for (const [id, c] of paletteRects) { raw[id] = c; pal[strip(id)] = c; }
  for (const [id, c] of classicRects) {
    const n = strip(id);
    if (n.endsWith(".")) classic[n.slice(0, -1)] = c; else cf[n] = c;
  }
  const need = ["offblue", "darkblue", "blue", "lightblue", "offbrown", "brown", "lightbrown", "offred", "darkred", "red", "lightred",
                "offgrey", "darkgrey1", "darkgrey2", "grey", "lightgrey"];
  const missing = need.filter((n) => !pal[n]);
  if (missing.length) throw new Error("That palette.svg is not an OP-1 Field's (no " + missing.join(", ") + ").");
  if (!cf.darkgrey1 || !classic.blue || !classic.offblue || !classic.lightred) throw new Error("That color-classic.svg is not an OP-1 Field's.");
  return { raw, pal, cf, classic };
}

const up = (o) => Object.entries(o).map(([id, c]) => [id, c.toUpperCase()]);
export const listedField = () => fieldFrom(up(TABLE.palette), up(TABLE.classic));
export const fieldTwinOf = (name) => TABLE.twins[name] ?? null;
export const fieldEngineTwinOf = (name) => TABLE.engines?.[name] ?? null;

let current = listedField();
export const setFieldColours = (fc) => { current = fc; };
export const fieldColours = () => current;
export function requireField() {
  if (!current) throw new Error("No OP-1 Field colours.");
  return current;
}

export function fieldFamilies(fc = requireField()) {
  const p = fc.pal, up = (c) => mix(c, "#FFFFFF", 0.45);
  return [[p.offblue, p.darkblue, p.blue, p.lightblue, up(p.lightblue)],
          [p.offbrown, mix(p.offbrown, p.brown, 0.5), p.brown, p.lightbrown, up(p.lightbrown)],
          [p.offgrey, p.darkgrey2, p.grey, p.lightgrey, up(p.lightgrey)],
          [p.offred, p.darkred, p.red, p.lightred, up(p.lightred)]];
}

export function fieldFamilyOf(c, fc = requireField()) {
  const named = (o) => { const inv = Object.fromEntries(Object.entries(o).map(([n, v]) => [v, n])), k = nearKey(inv, c); return k ? inv[k] : undefined; };
  const n = named(fc.pal) ?? named(fc.cf);
  if (n) {
    if (/blue/.test(n)) return 0;
    if (/brown/.test(n)) return 1;
    if (/red/.test(n)) return 3;
    return "neutral";
  }
  const [L, a, b] = oklab(c), chroma = Math.hypot(a, b);
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (L < 0.1) return "neutral";
  if (h >= 225 && h < 285 && chroma >= 0.025) return 0;
  if (h >= 160 && h < 225) return "neutral";
  if (h >= 45 && h < 80 && chroma < 0.12 && (chroma >= 0.03 || (chroma >= 0.012 && L < 0.3))) return 1;
  if ((h >= 330 || h < 45) && chroma >= 0.035) return 3;
  if (chroma < 0.045) return "neutral";
  return "accent";
}
export const fieldIdentity = (fc = requireField()) => ({ 0: fc.pal.blue, 1: fc.pal.brown, 3: fc.pal.red });
