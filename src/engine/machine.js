import { deriveRoles, neutral, fillDefaults, legibleCandidates } from "./theme.js";
import { legibleTexts, legibleAcross, boxOf } from "./legible.js";
import { elements, attr, applyOverrides, checkStrict } from "./svgdoc.js";
import { check, toClassic, expand, classicTable, roleColour } from "./stockmap.js";
import { fieldFamilies } from "./field.js";
import { lightness, isGreyish, contrast } from "./colour.js";
import { PRESETS } from "../presets/index.js";

export function machineTheme(theme) {
  if (theme.knobs) return theme;
  return { ...theme, ramp: { bg: "#000000", mid: null, fg: fieldFamilies()[2][3] }, knobs: fieldFamilies() };
}

export function machineOwnership(text, machine, probed) {
  const els = elements(text);
  const byId = new Map();
  if (probed) {
    probed.nodes.forEach((n) => byId.set(n.id, { kind: "node", knob: n.knob, shift: n.shift, locked: n.direct, animated: n.animated,
      group: n.shades.length ? n.shades.map((s) => probed.palette[s]?.id).filter(Boolean) : null }));
    probed.texts.forEach((t) => byId.set(t.id, { kind: "text", knob: t.knob, shift: t.shift }));
    probed.palette.forEach((p) => {
      const moving = p.users.filter((u) => probed.nodes[u].knob != null);
      const count = new Map();
      for (const u of moving) count.set(probed.nodes[u].knob, (count.get(probed.nodes[u].knob) ?? 0) + 1);
      const [top, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
      const knob = moving.length && n * 3 >= moving.length * 2 ? top : null;
      byId.set(p.id, { kind: "palette", knob, users: p.users.map((u) => probed.nodes[u].id),
        shift: knob != null && moving.filter((u) => probed.nodes[u].knob === knob).every((u) => probed.nodes[u].shift),
        moving: moving.length, still: p.users.length - moving.length, shared: knob == null && count.size > 1 });
    });
  }
  if (probed) {
    const own = (id) => { const el = els.find((e) => e.id === id); if (!el) return []; const t = text.slice(el.start, el.openEnd);
      return ["fill", "stroke"].map((a) => attr(t, a)).filter((c) => c && /^#[0-9a-f]{3,6}$/i.test(c) && isGreyish(c)).map(expand); };
    const byGrey = new Map();
    for (const n of probed.nodes) if (n.knob != null) for (const c of own(n.id)) {
      const m = byGrey.get(c) ?? new Map(); m.set(n.knob, (m.get(n.knob) ?? 0) + 1); byGrey.set(c, m);
    }
    for (const n of probed.nodes) {
      if (n.knob != null || n.animated || n.direct) continue;
      for (const c of own(n.id)) {
        const m = byGrey.get(c); if (!m) continue;
        const total = [...m.values()].reduce((a, b) => a + b, 0), [k, v] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
        if (v * 3 >= total * 2) { Object.assign(byId.get(n.id), { knob: k, joined: true }); break; }
      }
    }
  }
  const headerKnob = (el) => {
    const t = text.slice(el.start, el.openEnd);
    const x = el.tag === "rect" ? parseFloat(attr(t, "x") ?? 0) : parseFloat((/matrix\(1 0 0 1 ([\d.]+)/.exec(t) || [0, 0])[1]);
    return Math.min(3, Math.floor(x / 120));
  };
  const inHeader = (el) => { for (let p = el.parent; p >= 0; p = els[p].parent) if (["bar", "values", "titles"].includes(els[p].id)) return true; return false; };
  const placed = (t) => { const m = /transform="matrix\(1 0 0 1 (-?[\d.]+) (-?[\d.]+)\)"/.exec(t); return m ? [+m[1], +m[2]] : null; };
  const ownHeader = (el) => {
    const t = text.slice(el.start, el.openEnd), at = placed(t);
    if (!at || at[1] < -1 || at[1] > 20 || at[0] < 0 || at[0] >= 480) return null;
    const cell = /\sd="M0,0 L(\d+(?:\.\d+)?),0 L\1,20 L0,20 ?Z"/.exec(t);
    if (el.tag === "path" && cell && +cell[1] >= 40 && +cell[1] <= 70 && at[0] % 60 === 0) return { kind: "header", cell: true, knob: Math.floor(at[0] / 120), half: Math.floor(at[0] / 60) % 2 };
    if (el.tag === "text" && at[1] <= 20) return { kind: "header", cell: false, knob: Math.floor(at[0] / 120) };
    return null;
  };
  const paletteGroup = els.findIndex((e) => e.id === `${machine?.id}_palette`);
  const swatchCell = (el) => {
    if (paletteGroup < 0 || el.tag !== "rect" || el.parent !== paletteGroup) return null;
    const t = text.slice(el.start, el.openEnd), n = (a) => parseFloat(attr(t, a) ?? "0");
    if (n("width") !== 60 || n("height") !== 20 || n("y") !== 0 || n("x") % 60 || n("x") < 0 || n("x") >= 480) return null;
    return { kind: "header", cell: true, knob: Math.floor(n("x") / 120), half: Math.floor(n("x") / 60) % 2 };
  };
  const drawnCell = (el) => {
    const c = el.id && probed?.cells?.[el.id];
    return c ? (c.text ? { kind: "header", cell: false, knob: c.knob, half: c.half } : { kind: "header", cell: true, knob: c.knob, half: c.half }) : null;
  };
  return els.map((el) => {
    const sc = swatchCell(el) ?? drawnCell(el);
    if (sc) return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, shift: false, ...sc };
    const h = ownHeader(el);
    if (h) return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, shift: false, ...(el.id && byId.get(el.id)), ...h };
    if (el.id && byId.has(el.id)) return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, ...byId.get(el.id) };
    if (inHeader(el) && (el.tag === "rect" || el.tag === "text")) return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, kind: "header", knob: headerKnob(el), shift: false };
    return { index: el.index, id: el.id, tag: el.tag, parent: el.parent, kind: "art", knob: null };
  });
}

export function recolourMachine(name, text, machine, probed, theme, ctx = {}) {
  if (theme.base === "stock") return text;
  const T = machineTheme(theme);
  const roles = deriveRoles(T);
  const light = lightness(T.ramp ? T.ramp.bg : "#000000") >= 0.5;
  const own = machineOwnership(text, machine, probed);
  const els = elements(text);

  const greys = new Set();
  for (const el of els) {
    if (own[el.index].kind === "header") continue;
    const t = text.slice(el.start, el.openEnd);
    for (const a of ["fill", "stroke"]) { const c = attr(t, a); if (c && /^#[0-9a-f]{3,6}$/i.test(c) && isGreyish(c)) greys.add(expand(c)); }
  }
  const levels = [...greys].sort((a, b) => lightness(a) - lightness(b));
  const lo = levels.length ? lightness(levels[0]) : 0, hi = levels.length ? lightness(levels[levels.length - 1]) : 1;
  const place = (c) => (hi <= lo ? 1 : Math.max(0, Math.min(1, (lightness(c) - lo) / (hi - lo))));
  const familyColour = (k, c, shift, lift = false) => {
    const t = Math.max(0, Math.min(1, place(c) - (shift ? 0.3 : 0)));
    const u = lift ? 0.35 + 0.65 * t : t;
    const along = Math.max(0, Math.min(1, light ? 1 - u * 0.5 : u * 0.5));
    const stops = T.knobs[k];
    const i = Math.max(0, Math.min(stops.length - 1, Math.round(along * (stops.length - 1))));
    return stops[i];
  };
  const big = (tag, name) => { const b = boxOf(tag, name); return b && (b[2] - b[0]) * (b[3] - b[1]) > 1200; };

  let out = text;
  for (const el of [...els].reverse()) {
    const o = own[el.index];
    let tag = out.slice(el.start, el.openEnd);
    const before = tag;
    tag = tag.replace(/\s(fill|stroke)="(#[0-9A-Fa-f]{3,6})"/g, (m0, a, c) => {
      const C = expand(c);
      let next = C;
      if (o.kind === "header") {
        if (o.cell) next = roles.KNOBS[o.knob][o.half];
        else if (el.tag === "rect") next = roles.KNOBS[o.knob][Math.floor(parseFloat(attr(tag, "x") ?? 0) / 60) % 2];
        else {
          const m = /matrix\(1 0 0 1 (-?[\d.]+)/.exec(tag);
          const cell = roles.KNOBS[o.knob][o.half ?? (m && (+m[1] % 120) >= 60 ? 1 : 0)];
          const a = neutral(T, 0x00), b = neutral(T, 0xcd);
          next = contrast(a, cell) >= contrast(b, cell) ? a : b;
        }
      } else if (o.locked) {
        next = C;
      } else if (o.kind === "palette" || o.knob == null) {
        next = roleColour(roles, C, a);
      } else if (isGreyish(C)) {
        next = o.kind === "text" ? roles.BARE_TEXT[o.knob] : familyColour(o.knob, C, o.shift, a === "fill" && !light && big(tag, el.tag));
      } else {
        next = roleColour(roles, C, a);
      }
      return ` ${a}="${next}"`;
    });
    if (tag !== before) out = out.slice(0, el.start) + tag + out.slice(el.openEnd);
  }
  if (T.ramp && neutral(T, 0) !== "#000000") out = fillDefaults(out, neutral(T, 0));
  const underOf = new Map(own.filter((o) => o.kind === "header" && o.half != null && !o.cell).map((o) => [o.index, roles.KNOBS[o.knob][o.half]]));
  if (theme.base !== "field") out = legibleTexts(text, out, legibleCandidates(T), { ground: neutral(T, 0), underOf, hints: true });
  if (theme.base !== "field" && ctx.drawn) out = legibleAcross(text, out, ctx.drawn, legibleCandidates(T), neutral(T, 0));
  out = applyOverrides(out, ctx.tags?.[name], roles);
  out = applyOverrides(out, theme.overrides?.[name], roles);
  if (theme.classic) out = toClassic(out, classicTable());
  check(name, text, out);
  checkStrict(name, text, out);
  return out;
}
