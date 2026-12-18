import { applyOverrides, checkStrict } from "./svgdoc.js";
import { check, toClassic, expand, classicTable, shape, shapeHash, roleColour, knownRole } from "./stockmap.js";
import { deriveRoles, neutral, fillDefaults, legibleCandidates, coversScreen, turnedOver } from "./theme.js";
import { legibleTexts } from "./legible.js";
import { lightness, hex } from "./colour.js";
import { machineTheme } from "./machine.js";
import { requireField, fieldColours, fieldFamilyOf, fieldIdentity, fieldEngineTwinOf } from "./field.js";

const roles = new WeakMap();
function placesFor(fc) {
  if (fc.places) return fc.places;
  if (roles.has(fc)) return roles.get(fc);
  const members = { 0: [], 1: [], 3: [] };
  for (const c of [...Object.values(fc.pal), ...Object.values(fc.cf)]) { const k = fieldFamilyOf(c, fc); if (k in members) members[k].push(c); }
  const id = fieldIdentity(fc), out = {};
  for (const k of [0, 1, 3]) { const L = members[k].map(lightness); out[k] = { lo: Math.min(...L), hi: Math.max(...L), id: lightness(id[k]) }; }
  roles.set(fc, out);
  return out;
}

export function derivedField(texts) {
  const count = new Map();
  for (const text of texts) for (const m of text.matchAll(/(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})"/g)) {
    const c = expand(m[1]).toUpperCase(); count.set(c, (count.get(c) ?? 0) + 1);
  }
  const fc = { pal: {}, cf: {} }, members = { 0: [], 1: [], 3: [] };
  for (const [c, n] of count) { const k = fieldFamilyOf(c, fc); if (k in members) members[k].push([c, n]); }
  fc.places = {};
  for (const k of [0, 1, 3]) {
    if (!members[k].length) { fc.places[k] = { lo: 0, hi: 1, id: 0.5 }; continue; }
    const L = members[k].map(([c]) => lightness(c)), id = members[k].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    fc.places[k] = { lo: Math.min(...L), hi: Math.max(...L), id: lightness(id) };
  }
  return fc;
}

export function fieldEngineRole(c, fc = fieldColours()) {
  if (!fc) return "neutral";
  c = expand(c);
  const k = fieldFamilyOf(c, fc);
  if (k === "accent" || k === "neutral") return k;
  const { lo, hi, id } = placesFor(fc)[k], L = lightness(c);
  const p = L <= id ? (id > lo ? 0.5 * Math.max(0, L - lo) / (id - lo) : 0.5) : 0.5 + (hi > id ? 0.5 * Math.min(1, (L - id) / (hi - id)) : 0);
  return { knob: k, p };
}

const PAINT = /((?:fill|stroke|stop-color)=")(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})(")/g;
export function withFieldColours(name, text) {
  const twin = fieldEngineTwinOf(name);
  if (!twin) return text;
  const found = [...text.matchAll(PAINT)].map((m) => expand(m[2]));
  if (found.some((c) => { const [r, g, b] = hex(c); return Math.max(r, g, b) - Math.min(r, g, b) > 24; })) return text;
  if (found.length !== twin.colours.length || shapeHash(shape(text)) !== twin.shape) return text;
  let i = 0;
  return text.replace(PAINT, (m0, a, c, z) => a + twin.colours[i++] + z);
}

export function recolourFieldEngine(name, text, theme, ctx = {}) {
  if (theme.base !== "stock") text = withFieldColours(name, text);
  const fc = ctx.fieldFamilies ?? fieldColours();
  if (theme.base === "stock" || (theme.base === "field" && !theme.classic)) return text;
  if (theme.base === "field" && theme.classic) {
    const out = applyOverrides(applyOverrides(toClassic(text, classicTable()), ctx.tags?.[name], null), theme.overrides?.[name], null);
    check(name, text, out);
  checkStrict(name, text, out);
    return out;
  }
  let T = machineTheme(theme);
  if (T.ramp && lightness(T.ramp.bg) >= 0.5 && !coversScreen(text)) T = turnedOver(T);
  const roles = deriveRoles(T);
  const light = lightness(T.ramp ? T.ramp.bg : "#000000") >= 0.5;
  let out = text.replace(/((?:fill|stroke|stop-color)=")(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})(")/g, (m0, a, c, z) => {
    const attr = a.includes("stroke") ? "stroke" : "fill";
    let next;
    if (knownRole(roles, c)) next = roleColour(roles, c, attr);
    else {
      const r = fieldEngineRole(c, fc);
      if (r === "accent" || r === "neutral" || !T.knobs) next = expand(c);
      else {
        const stops = T.knobs[r.knob];
        const p = Math.max(0, Math.min(1, light ? 1 - r.p : r.p));
        const i = Math.max(0, Math.min(stops.length - 1, Math.round(p * (stops.length - 1))));
        next = stops[i];
      }
      if (attr === "stroke") next = roleColour(roles, next, "stroke");
    }
    return next.toUpperCase() === expand(c).toUpperCase() ? m0 : a + next + z;
  });
  if (T.ramp && neutral(T, 0) !== "#000000") out = fillDefaults(out, neutral(T, 0));
  out = legibleTexts(text, out, legibleCandidates(T), { ground: neutral(T, 0) });
  out = applyOverrides(out, ctx.tags?.[name], roles);
  out = applyOverrides(out, theme.overrides?.[name], roles);
  check(name, text, out);
  checkStrict(name, text, out);
  return out;
}

export function fieldEngineOwnership(els, text, fc = fieldColours(), codeDrawn = null) {
  return els.map((el) => {
    if (codeDrawn?.has(el.id)) return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, kind: "fieldengine", knob: null, accent: false, locked: true };
    const tag = text.slice(el.start, el.openEnd);
    let knob = null, accent = false;
    for (const a of ["fill", "stroke"]) {
      const m = new RegExp("\\s" + a + '="(#[0-9A-Fa-f]{3,6})"').exec(tag);
      if (!m) continue;
      const r = fieldEngineRole(m[1], fc);
      if (r === "accent") accent = true;
      else if (r !== "neutral" && knob == null) knob = r.knob;
    }
    return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, kind: "fieldengine", knob, accent };
  });
}
