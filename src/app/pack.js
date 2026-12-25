import { cleanTheme } from "../engine/theme.js";
import * as Layout from "../engine/layout.js";

export const FORMAT = "xy-colour-pack/1";
export const newId = (() => { let n = 0; return () => "mine-" + Date.now().toString(36) + (n++).toString(36); })();

export function readPack(d) {
  const themes = (Array.isArray(d.themes) ? d.themes : []).map((t) => ({ ...cleanTheme(t), id: newId(), user: true, group: "Mine" }));
  const pack = { themes, layout: Layout.cleanLayout(d.layout) ?? undefined };
  if (!("layout" in d)) for (const t of themes) if (!t.layout) Layout.readArrangement(pack, t);
  return pack;
}
export const packFile = (pack, rest) => JSON.stringify({ format: FORMAT, themes: pack.themes.map((t) => Layout.flattened(pack, cleanTheme(t))), layout: pack.layout ?? {}, ...rest }, null, 1);
export const ownLayout = (t) => !!(t?.user && t.knobs && (t.layout || Object.values(t.screens ?? {}).some((h) => h.knobs?.some(Boolean))));
