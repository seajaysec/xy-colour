import { fieldRoles, makeRecolour, groupSpans, check, toClassic, expand, classicTable, OWN_ALL, registerPaintOrigins, roleColour } from "./stockmap.js";
import { PRESETS } from "../presets/index.js";
import { requireField, fieldTwinOf } from "./field.js";
import { legibleTexts, boxOf } from "./legible.js";
import { greyHex, mix, contrast, lightness, isGreyish, oklab, fromOklab, knobAt } from "./colour.js";
import { applyOverrides, elements, checkStrict } from "./svgdoc.js";
import { cleanLayout } from "./layout.js";

export const KNOB_NAMES = ["knob 1", "knob 2", "knob 3", "knob 4"];

export function neutral(theme, level) {
  const c = rampAt(theme, level);
  if (!theme.ramp || !theme.knobs || level <= 0 || level >= 0xcd) return c;
  const [L, a, b] = oklab(c);
  const h = Math.atan2(b, a);
  const near = theme.knobs.some((f) => { const [, ka, kb] = oklab(f[2]); if (Math.hypot(ka, kb) < 0.04) return false; let d = Math.abs(Math.atan2(kb, ka) - h) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d) < (35 * Math.PI) / 180; });
  if (!near) return c;
  const s = 1 - 0.5 * Math.min(1, level / 0x33, (0xcd - level) / 0x33);
  return fromOklab([L, a * s, b * s]);
}
function rampAt(theme, level) {
  const r = theme.ramp;
  if (!r) return greyHex(level);
  const anchors = [[0, r.bg]];
  if (r.mid) anchors.push([0x66, r.mid]);
  anchors.push([0xcd, r.fg]);
  if (level >= 0xcd) {
    const toward = lightness(r.fg) >= lightness(r.bg) ? "#FFFFFF" : "#000000";
    return mix(r.fg, toward, ((level - 0xcd) / (0xff - 0xcd)) * 0.5);
  }
  for (let i = 0; i < anchors.length - 1; i++) {
    const [l0, c0] = anchors[i], [l1, c1] = anchors[i + 1];
    if (level <= l1) return mix(c0, c1, (level - l0) / (l1 - l0));
  }
  return r.fg;
}

const bgOf = (theme) => (theme.ramp ? theme.ramp.bg : "#000000");

function readable(theme, k, min, from = 2) {
  const f = theme.knobs[k], bg = bgOf(theme);
  const dark = lightness(bg) < 0.5;
  const order = dark ? [from, 3, 4].filter((v, i, a) => a.indexOf(v) === i && v >= from)
                     : [from, 1, 0].filter((v, i, a) => a.indexOf(v) === i && v <= from);
  for (const i of order) if (contrast(f[i], bg) >= min) return f[i];
  return f[order[order.length - 1]];
}

function textOn(theme, cell) {
  const a = neutral(theme, 0x00), b = neutral(theme, 0xcd);
  return contrast(a, cell) >= contrast(b, cell) ? a : b;
}

export function deriveRoles(theme) {
  if (theme.base === "field") return withSwatches({ ...fieldRoles(), ...(theme.roles || {}) }, theme);
  const light = lightness(bgOf(theme)) >= 0.5;
  const F = light ? theme.knobs.map((f) => [...f].reverse()) : theme.knobs;
  const KNOBS = F.map((f) => [f[1], f[2]]);
  const KNOB_LINE = F.map((_, k) => readable(theme, k, 3));
  const BARE_TEXT = F.map((_, k) => readable(theme, k, 7, 2));
  const n = (l) => neutral(theme, l);
  const DARK_STROKES = {};
  for (let k = 0; k < 4; k++)
    for (const c of F[k]) if (contrast(c, bgOf(theme)) < 2 && c !== KNOB_LINE[k]) DARK_STROKES[c.toUpperCase()] = KNOB_LINE[k];
  return withSwatches({
    KNOBS,
    TEXT_ON: KNOBS.map(([, light]) => textOn(theme, light)),
    KNOB_ART: F.map((f) => f[2]),
    KNOB_LINE,
    BARE_TEXT,
    DARK_FILL: F[0][1],
    SWATCH: { grey1: F[0][1], grey2: F[0][2], grey3: F[1][2], grey4: F[1][3],
              grey5: F[2][1], grey6: F[2][2], grey7: F[3][2], grey8: n(0xcd) },
    SWATCH_FOR: { "xy_palette.svg": { grey7: F[3][2] } },
    FAMILIES: F,
    RAMP: [[0x00, n(0)], [0x19, F[0][0]], [0x32, F[0][1]], [0x4b, F[1][2]], [0x64, F[1][3]],
           [0x7d, F[2][1]], [0x96, F[2][2]], [0xaf, n(0xaf)], [0xcd, n(0xcd)], [0xff, n(0xff)]],
    ACCENTS: { "#E5371B": F[3][2], "#E52817": F[3][2], "#F91400": F[3][2], "#FF00FF": F[3][2],
               "#CC1F00": F[3][1], "#562F49": F[3][1], "#3C6087": F[0][2] },
    DARK_STROKES,
    DRUMLINE: { colour: n(0xcd), widen: 1.5 },
    MIDI: [BARE_TEXT[0], BARE_TEXT[1]],
    GLYPH_ON: [KNOB_LINE[0], ...[1, 2, 3].map((k) => textOn(theme, F[k][2]))],
    ...(theme.roles || {}),
  }, theme);
}

function withSwatches(roles, theme) {
  if (!theme.swatches) return roles;
  const xy = { ...(roles.SWATCH_FOR["xy_palette.svg"] ?? {}), ...theme.swatches };
  return { ...roles, SWATCH: { ...roles.SWATCH, ...theme.swatches }, SWATCH_FOR: { ...roles.SWATCH_FOR, "xy_palette.svg": xy } };
}

const FAMILY = { blue: 0, brown: 1, red: 3 };
const STOP = { off: 0, dark: 1, "": 2, light: 3, accent: 4 };
export function paletteSwatches(theme, s) {
  const roles = deriveRoles(theme);
  s = s.replace(/(<rect id="([^"]+)"[^>]*fill=")(#[0-9A-Fa-f]+)"/g, (m0, pre, id, c) => {
    const stem = id.replace(/(_0+\d+_|_\d+_)$/, "");
    const m = /^(off|dark|light|accent)?(blue|brown|red|grey|umber)\d?$/.exec(stem);
    if (!m) return m0;
    const [, p = "", fam] = m;
    const i = lightness(bgOf(theme)) >= 0.5 ? 4 - STOP[p] : STOP[p];
    if (fam in FAMILY) return pre + theme.knobs[FAMILY[fam]][i] + '"';
    return m0;
  });
  return s.replace(/((?:fill|stroke)=")(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})(")/g, (m0, a, c, z) => a + roleColour(roles, c, a.includes("stroke") ? "stroke" : "fill") + z);
}

export function recolourStock(name, text, theme, ctx = {}) {
  if (theme.ramp && theme.base !== "field" && lightness(theme.ramp.bg) >= 0.5 && name !== "palette.svg" &&
      (name === "presetbrowser.svg" || (!coversScreen(text) && lightArea(text) < 0.1)))
    theme = turnedOver(theme);
  const roles = deriveRoles(theme);
  const recolour = makeRecolour(roles, ctx.own ?? (theme.base === "field" ? undefined : OWN_ALL));
  let after;
  if (theme.base === "field") {
    const fc = requireField();
    after = recolour(name, text, fc.raw, ctx.fieldTwin ?? fieldTwinOf(name));
    if (theme.classic) after = toClassic(after, classicTable(fc));
  } else {
    after = name === "palette.svg" ? paletteSwatches(theme, text) : recolour(name, darkCard(name, text, theme), {}, null);
  }
  if (theme.ramp && theme.base !== "field" && neutral(theme, 0) !== "#000000") after = fillDefaults(after, neutral(theme, 0));
  if (name === "presetbrowser.svg" && theme.base !== "field" && theme.base !== "stock") after = dimGroup(after, "full", neutral(theme, 0), 0.6, roles);
  if (theme.base !== "field" && theme.base !== "stock" && name !== "palette.svg") after = legibleTexts(text, after, legibleCandidates(theme), { ground: coversScreen(after) ? neutral(theme, 0) : "#000000" });
  if (name === "eq.svg" && theme.base !== "field" && theme.base !== "stock") after = eqGround(after, theme);
  after = applyOverrides(after, ctx.tags?.[name], roles);
  after = applyOverrides(after, theme.overrides?.[name], roles);
  check(name, text, after);
  checkStrict(name, text, after);
  return after;
}

function eqGround(text, theme) {
  const tile = neutral(theme, 0x28);
  const line = neutral(theme, 0);
  let s = text;
  for (const id of ["backdrop", "floor", "legend"]) {
    for (const [start, end] of groupSpans(s, id).sort((a, b) => b[0] - a[0])) {
      const seg = s.slice(start, end)
        .replace(/fill="#[0-9A-Fa-f]{3,6}"/gi, `fill="${tile}"`)
        .replace(/stroke="#[0-9A-Fa-f]{3,6}"/gi, `stroke="${line}"`);
      s = s.slice(0, start) + seg + s.slice(end);
    }
  }
  return s;
}

const CARD = /<(?:path|rect)\b[^>]*?(?:d="M472,220H8|width="480"[^>]*height="220")[^>]*>/;
export function darkCard(name, text, theme) {
  if (theme.base === "stock") return text;
  const m = CARD.exec(text), f = m && /fill="#([0-9A-Fa-f]{6})"/.exec(m[0]);
  if (!f || parseInt(f[1].slice(0, 2), 16) < 0x40) return text;
  text = fillDefaults(text, "#000000");
  const at = text.indexOf(m[0]), card = m[0].replace(f[0], 'fill="#000000"');
  const owned = Object.keys(OWN_ALL[name] ?? {}).flatMap((p) => groupSpans(text, p.replace(/\/children$/, "")));
  const out = (text.slice(0, at) + card + text.slice(at + m[0].length))
    .replace(/((?:fill|stroke)=")#([0-9A-Fa-f]{6})"/g, (m0, pre, c, off) => {
      if (off < at + m[0].length || owned.some(([a, b]) => off >= a && off < b)) return m0;
      return c.toUpperCase() === f[1].toUpperCase() ? pre + '#000000"' : /^(000000|0A0A0A|191919)$/i.test(c) ? pre + '#CDCDCD"' : m0;
    });
  return out;
}

function dimGroup(s, id, toward, by, roles) {
  const els = elements(s), g = els.find((e) => e.id === id);
  if (!g) return s;
  const part = s.slice(g.start, g.end).replace(/((?:fill|stroke)=")(#[0-9A-Fa-f]{6})(")/g, (m, a, c, z) => {
    const cur = roleColour(roles, c);
    const r = parseInt(expand(c).slice(1, 3), 16), gch = parseInt(expand(c).slice(3, 5), 16), b = parseInt(expand(c).slice(5, 7), 16);
    if (Math.max(r, gch, b) - Math.min(r, gch, b) > 12 && cur.toUpperCase() === expand(c).toUpperCase()) return m;
    return a + roleColour(roles, mix(c, toward, by)) + z;
  });
  return s.slice(0, g.start) + part + s.slice(g.end);
}
export const turnedOver = (theme) => ({ ...theme, ramp: { bg: "#000000", mid: theme.ramp.mid, fg: theme.ramp.bg } });
function lightArea(s) {
  let area = 0;
  for (const m of s.matchAll(/<(rect|path|polygon|polyline|circle|ellipse)\b[^>]*>/g)) {
    if (/display="none"|visibility="hidden"/.test(m[0])) continue;
    const fill = /fill="(#[0-9A-Fa-f]{6})"/.exec(m[0])?.[1], b = boxOf(m[0], m[1]);
    if (fill && b && lightness(fill) > 0.25) area += Math.max(0, Math.min(480, b[2]) - Math.max(0, b[0])) * Math.max(0, Math.min(220, b[3]) - Math.max(0, b[1]));
  }
  return area / (480 * 220);
}
export function coversScreen(s) {
  for (const m of s.matchAll(/<(rect|path|polygon|polyline)\b[^>]*>/g)) {
    if (/fill="none"|display="none"|visibility="hidden"/.test(m[0])) continue;
    const b = boxOf(m[0], m[1]);
    if (b && b[0] <= 1 && b[1] <= 1 && b[2] >= 479 && b[3] >= 219) return true;
  }
  return false;
}

const SHAPES = new Set(["rect", "circle", "ellipse", "polygon", "polyline", "path", "text"]);
export function fillDefaults(s, colour) {
  const els = elements(s);
  const has = els.map((e) => /\sfill\s*=/.test(s.slice(e.start, e.openEnd)));
  const inherited = (e) => { for (let p = e.parent; p >= 0; p = els[p].parent) if (has[p]) return true; return false; };
  const targets = els.filter((e, i) => SHAPES.has(e.tag) && !has[i] && !inherited(e) && !inDefs(els, e));
  for (const e of targets.reverse())
    s = s.slice(0, e.start) + s.slice(e.start, e.openEnd).replace(/^<(\w+)/, `<$1 fill="${colour}"`) + s.slice(e.openEnd);
  return s;
}
const inDefs = (els, e) => { for (let p = e.parent; p >= 0; p = els[p].parent) if (/^(defs|font|clipPath|mask|symbol)$/.test(els[p].tag)) return true; return false; };

export function legibleCandidates(theme) {
  const T = theme.knobs ? theme : { ...theme };
  const knobs = T.knobs ?? [];
  return [neutral(T, 0xcd), neutral(T, 0), ...knobs.flatMap((f) => [f[0], f[f.length - 1]])];
}

export const isStock = (theme) => theme.base === "stock";

export { expand, isGreyish };

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const PALETTE_SLOTS = 16;
const KEY = /^[#@][\w.:-]{1,200}$/;
const SCREEN = /^[\w.-]{1,120}\.svg$/;
const BAD = new Set(["__proto__", "constructor", "prototype"]);
export function cleanOverride(o) {
  const out = {};
  if (o == null || typeof o !== "object") throw new Error("bad override");
  for (const [k, v] of Object.entries(o)) {
    if (k === "fill" || k === "stroke") { if (!HEX.test(v)) throw new Error("bad colour"); out[k] = v.toUpperCase(); }
    else if (k === "strokeWidth") { if (!(Number.isFinite(v) && v > 0 && v <= 16)) throw new Error("bad line width"); out[k] = v; }
    else if (k === "opacity") { if (!(Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error("bad see-through"); out[k] = v; }
    else if (k === "knob") { if (!(Number.isInteger(v) && v >= 0 && v < 4)) throw new Error("bad knob"); out[k] = v; }
  }
  return out;
}
export function cleanTheme(t) {
  if (!t || typeof t !== "object") throw new Error("not a theme");
  if (t.layers && typeof t.layers === "object" && Array.isArray(t.layers.knobs)) t = { ...t, screens: undefined, layout: undefined, ...t.layers, layers: undefined };
  if (!Array.isArray(t.knobs) || t.knobs.length !== 4 || !t.knobs.every((f) => Array.isArray(f) && f.length === 5 && f.every((c) => HEX.test(c))))
    throw new Error("a theme has four knob families of five colours");
  let ramp = null;
  if (t.ramp != null) {
    if (!HEX.test(t.ramp.bg) || !HEX.test(t.ramp.fg) || !(t.ramp.mid == null || HEX.test(t.ramp.mid))) throw new Error("bad screen colours");
    ramp = { bg: t.ramp.bg.toUpperCase(), mid: t.ramp.mid ? t.ramp.mid.toUpperCase() : null, fg: t.ramp.fg.toUpperCase() };
  }
  const overrides = {};
  for (const [screen, parts] of Object.entries(t.overrides ?? {})) {
    if (BAD.has(screen) || !SCREEN.test(screen) || !parts || typeof parts !== "object") throw new Error("bad override screen");
    overrides[screen] = {};
    for (const [key, o] of Object.entries(parts)) {
      if (BAD.has(key) || !KEY.test(key)) throw new Error("bad part name");
      overrides[screen][key] = cleanOverride(o);
    }
  }
  let swatches = null;
  if (t.swatches != null) {
    swatches = {};
    for (const [k, c] of Object.entries(t.swatches)) {
      if (!/^grey[1-8]$/.test(k) || !HEX.test(c)) throw new Error("bad moving-part colour");
      swatches[k] = c.toUpperCase();
    }
  }
  const screens = {};
  for (const [screen, s] of Object.entries(t.screens ?? {})) {
    if (BAD.has(screen) || !SCREEN.test(screen) || !s || typeof s !== "object") throw new Error("bad screen colours");
    const one = {};
    if (s.knobs != null) {
      if (!Array.isArray(s.knobs) || s.knobs.length !== 4) throw new Error("bad screen colours");
      const knobs = s.knobs.map((f) => (f == null ? null : cleanFamily(f)));
      if (knobs.some(Boolean)) one.knobs = knobs;
    }
    if ("ramp" in s) one.ramp = s.ramp == null ? null : cleanTheme({ knobs: t.knobs, ramp: s.ramp }).ramp;
    if (typeof s.tint === "string" && HEX.test(s.tint)) one.tint = s.tint.toUpperCase();
    if (Object.keys(one).length) screens[screen] = one;
  }
  const swaps = {};
  for (const [screen, map] of Object.entries(t.swaps ?? {})) {
    if (BAD.has(screen) || !SCREEN.test(screen) || !map || typeof map !== "object") continue;
    const one = {};
    for (const [from, to] of Object.entries(map)) if (HEX.test(from) && HEX.test(to)) one[from.toUpperCase()] = to.toUpperCase();
    if (Object.keys(one).length) swaps[screen] = one;
  }
  let palette = null;
  if (Array.isArray(t.palette)) {
    const slots = Array(PALETTE_SLOTS).fill(null);
    for (let i = 0; i < PALETTE_SLOTS && i < t.palette.length; i++) slots[i] = HEX.test(t.palette[i]) ? t.palette[i].toUpperCase() : null;
    if (slots.some(Boolean)) palette = slots;
  }
  const layout = cleanLayout(t.layout);
  return { name: String(t.name ?? "theme").slice(0, 60), ramp, knobs: t.knobs.map((f) => f.map((c) => c.toUpperCase())), overrides,
           ...(swatches ? { swatches } : {}), ...(Object.keys(screens).length ? { screens } : {}),
           ...(layout ? { layout } : {}), ...(Object.keys(swaps).length ? { swaps } : {}), ...(palette ? { palette } : {}) };
}
function cleanFamily(f) {
  if (!Array.isArray(f) || f.length !== 5 || !f.every((c) => HEX.test(c))) throw new Error("bad knob family");
  return f.map((c) => c.toUpperCase());
}
export function cleanTags(tags) {
  const out = {};
  let n = 0;
  for (const [screen, parts] of Object.entries(tags ?? {})) {
    if (BAD.has(screen) || !SCREEN.test(screen) || !parts || typeof parts !== "object") continue;
    for (const [key, t] of Object.entries(parts)) {
      if (BAD.has(key) || !KEY.test(key) || !(Number.isInteger(t?.knob) && t.knob >= 0 && t.knob < 4)) continue;
      (out[screen] ??= {})[key] = { knob: t.knob }; n++;
    }
  }
  return { tags: out, count: n };
}

const ANCHORS = [0x00, 0x19, 0x32, 0x4b, 0x64, 0x7d, 0x96, 0xaf, 0xcd, 0xff];
const nearestAnchor = (level) => ANCHORS.reduce((best, a) => Math.abs(a - level) < Math.abs(best - level) ? a : best);
const origins = new Map();
const near = [];
const rememberOrigin = (colour, origin) => {
  const c = String(colour).toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(c) || origins.has(c)) return;
  const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
  if (Math.max(r, g, b) - Math.min(r, g, b) <= 12) return;
  origins.set(c, origin);
  near.push({ r, g, b, origin });
};
function rememberPaints(preset) {
  if (preset.base === "stock" || (!preset.knobs && preset.base !== "field")) return;
  let roles;
  try { roles = deriveRoles(preset); } catch { return; }
  if (preset.ramp || preset.base === "field")
    for (const [level, colour] of roles.RAMP ?? []) rememberOrigin(colour, { level });
  (roles.FAMILIES ?? preset.knobs)?.forEach((family, k) => family.forEach((colour, i) => rememberOrigin(colour, { k, i })));
  if (preset.ramp || preset.base === "field")
    for (let level = 0; level < 256; level++) rememberOrigin(neutral(preset, level), { level: nearestAnchor(level) });
  (roles.FAMILIES ?? preset.knobs)?.forEach((family, k) => {
    for (let s = 0; s < 32; s++) {
      const i = Math.max(0, Math.min(family.length - 1, Math.round((s / 32) * (family.length - 1))));
      rememberOrigin(knobAt(family, s / 32), { k, i });
    }
  });
}
export function knowPaints(found = []) {
  origins.clear(); near.length = 0;
  for (const t of found) {
    if (typeof t.tint === "function") for (let level = 0; level < 256; level++) rememberOrigin(t.tint(level), { level: nearestAnchor(level) });
    else rememberPaints(t);
  }
  for (const preset of PRESETS) rememberPaints(preset);
  registerPaintOrigins(origins, near);
}
knowPaints();
