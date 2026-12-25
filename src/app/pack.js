import { cleanTheme } from "../engine/theme.js";
import * as Layout from "../engine/layout.js";

export const FORMAT = "xy-colour-pack/1";
export const newId = (() => { let n = 0; return () => "mine-" + Date.now().toString(36) + (n++).toString(36); })();

export function readPack(d) {
  const themes = (Array.isArray(d.themes) ? d.themes : []).map((t) => ({ ...cleanTheme(t), id: newId(), user: true, group: "Mine" }));
  const pack = { themes, layout: Layout.cleanLayout(d.layout) ?? undefined, looks: cleanLooks(d.looks) };
  if (!("layout" in d)) for (const t of themes) if (!t.layout) Layout.readArrangement(pack, t);
  return pack;
}
export const packFile = (pack, rest) => JSON.stringify({ format: FORMAT, themes: pack.themes.map((t) => Layout.flattened(pack, cleanTheme(t))), layout: pack.layout ?? {}, ...(pack.looks ? { looks: pack.looks } : {}), ...rest }, null, 1);
export function cleanLooks(l) {
  const one = (x) => (x && ["original", "tint", "multi"].includes(x.look) ? { look: x.look, ...(/^#[0-9A-Fa-f]{6}$/.test(x.tint) ? { tint: x.tint.toUpperCase() } : {}) } : null);
  const out = {}, all = one(l?.all), screens = {};
  if (all && (all.look !== "multi" || all.tint)) out.all = all;
  for (const [n, x] of Object.entries(l?.screens ?? {})) if (/^[\w.-]{1,120}\.svg$/.test(n) && n !== "__proto__" && one(x)) screens[n] = one(x);
  if (Object.keys(screens).length) out.screens = screens;
  return Object.keys(out).length ? out : undefined;
}
export const ownLayout = (t) => !!(t?.user && t.knobs && (t.layout || Object.values(t.screens ?? {}).some((h) => h.knobs?.some(Boolean))));
