import { deriveRoles, cleanTheme, neutral, legibleCandidates, coversScreen } from "./theme.js";
import { lightness, spread } from "./colour.js";
import { legibleTexts } from "./legible.js";
import { attr, applyOverrides, checkStrict } from "./svgdoc.js";
import { tintColor } from "./grey.js";
import { expand } from "./stockmap.js";

const GREYS = [0x19, 0x32, 0x4b, 0x64, 0x7d, 0x96, 0xaf, 0xcd];
const hex2 = (n) => "#" + n.toString(16).padStart(2, "0").toUpperCase().repeat(3);

function named(svg) {
  const out = {};
  for (const m of (svg ?? "").matchAll(/<rect\b[^>]*>/g)) {
    const id = attr(m[0], "id")?.replace(/(_0+\d+_|_\d+_)$/, ""), fill = attr(m[0], "fill");
    if (id && !(id in out)) out[id] = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(fill ?? "") ? expand(fill) : null;
  }
  return out;
}

export function readOnboard(xyPalette, palette, { presets, shades, ramps }) {
  const x = named(xyPalette), p = named(palette), g = GREYS.map((_, i) => x["grey" + (i + 1)]);
  if (g.some((c) => !c)) return null;
  if (g.every((c, i) => c === hex2(GREYS[i]))) {
    const [r, gr, b] = [1, 3, 5].map((i) => parseInt((x.red ?? "#E5371B").slice(i, i + 2), 16));
    return { look: Math.max(r, gr, b) - Math.min(r, gr, b) > 12 ? "original" : "grey" };
  }
  if (GREYS.every((level, i) => tintColor(g[3], level).toUpperCase() === g[i])) return { look: "tint", tint: g[3] };

  const bg = x.bg ?? "#000000", fg = g[7], light = lightness(bg) >= 0.5;
  const known = [
    [p.offblue, g[0], g[1], p.lightblue, null],
    [p.offbrown, null, g[2], g[3], null],
    [null, g[4], g[5], null, null],
    [p.offred, p.darkred, g[6], p.lightred, null],
  ].map((f) => (light ? [...f].reverse() : f));
  const shipped = presets.filter((t) => t.knobs).flatMap((t) => t.knobs);
  const fits = (f, k) => f.every((c, i) => !known[k][i] || known[k][i] === c.toUpperCase());
  const knobs = known.map((f, k) => {
    const own = shades(f[2]);
    const family = [own, ...shipped, spread(f[2])].find((c) => fits(c, k));
    return (family ?? own.map((c, i) => f[i] ?? c)).map((c) => c.toUpperCase());
  });
  let ramp = null;
  if (bg !== "#000000" || fg !== "#CDCDCD") {
    const near = [null, ramps(bg).mid, ...presets.map((t) => t.ramp).filter((r) => r?.mid && r.bg.toUpperCase() === bg).map((r) => r.mid)];
    const at = (mid) => deriveRoles({ knobs, ramp: { bg, mid, fg } }).RAMP.find(([l]) => l === 0xaf)[1].toUpperCase();
    ramp = { bg, mid: (p.grey && near.find((mid) => at(mid) === p.grey)) ?? null, fg };
  }
  return { look: "multi", theme: cleanTheme({ name: "From your XY", knobs, ramp }) };
}

export const sameColours = (a, b) => !!a?.knobs && !!b?.knobs && JSON.stringify([a.knobs, a.ramp ?? null]).toUpperCase() === JSON.stringify([b.knobs, b.ramp ?? null]).toUpperCase();

export function repaint(name, text, from, to, { tags } = {}) {
  let out = text;
  if (!sameColours(from, to)) {
    const A = deriveRoles(from), B = deriveRoles(to), map = new Map();
    const put = (a, b) => { a = a.toUpperCase(); if (!map.has(a)) map.set(a, b.toUpperCase()); };
    A.FAMILIES.forEach((f, k) => f.forEach((c, i) => put(c, B.FAMILIES[k][i])));
    for (const level of [0, 0xcd, 0xff, 0xaf]) put(neutral(from, level), neutral(to, level));
    for (let level = 0; level < 256; level++) put(neutral(from, level), neutral(to, level));
    out = text.replace(/((?:fill|stroke|stop-color)=")(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})"/g, (m, a, c) => { const n = map.get(expand(c)); return n && n !== expand(c) ? `${a}${n}"` : m; });
    if (out !== text && name !== "palette.svg" && name !== "xy_palette.svg")
      out = legibleTexts(text, out, legibleCandidates(to), { ground: coversScreen(out) ? neutral(to, 0) : "#000000" });
  }
  out = applyOverrides(out, tags?.[name], deriveRoles(to));
  out = applyOverrides(out, to.overrides?.[name], deriveRoles(to));
  checkStrict(name, text, out);
  return out;
}

export function swapsBetween(drawn, onboard) {
  const RE = /#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b/g;
  if (drawn.replace(RE, "#") !== onboard.replace(RE, "#")) return null;
  const a = drawn.match(RE) ?? [], b = onboard.match(RE) ?? [], map = new Map();
  for (let i = 0; i < a.length; i++) {
    const from = expand(a[i]), to = expand(b[i]);
    if (map.has(from) && map.get(from) !== to) return null;
    map.set(from, to);
  }
  return Object.fromEntries([...map].filter(([f, t]) => f !== t));
}
