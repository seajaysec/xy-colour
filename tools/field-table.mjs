import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { shape, universal, shapeHash } from "../src/engine/stockmap.js";
import { nudge } from "../src/engine/colour.js";

const [field, stock, engines] = process.argv.slice(2);
const nudgeAll = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, nudge(v)]));
const rects = (text) => Object.fromEntries([...text.matchAll(/<rect id="([^"]+)"[^>]*fill="(#[0-9A-Fa-f]+)"/g)].map((m) => [m[1], m[2]]));
const colours = (text) => [...text.matchAll(/(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})"/g)].map((m) => m[1]);
const twins = {};
for (const f of readdirSync(stock).filter((f) => f.endsWith(".svg") && f !== "palette.svg")) {
  if (!existsSync(join(field, f))) continue;
  const mine = universal(readFileSync(join(stock, f), "utf8")), theirs = universal(readFileSync(join(field, f), "utf8"));
  const a = shape(mine), b = shape(theirs);
  if (colours(mine).length !== colours(theirs).length || shapeHash(a) !== shapeHash(b)) continue;
  twins[f] = { shape: shapeHash(b), colours: colours(theirs).map(nudge) };
}
const engineTwins = {};
if (engines) for (const f of readdirSync(engines).filter((f) => /^field.*\.svg$/.test(f))) {
  const text = universal(readFileSync(join(engines, f), "utf8"));
  engineTwins[f] = { shape: shapeHash(shape(text)), colours: colours(text).map(nudge) };
}
const table = { palette: nudgeAll(rects(readFileSync(join(field, "palette.svg"), "utf8"))), classic: nudgeAll(rects(readFileSync(join(field, "color-classic.svg"), "utf8"))), twins, engines: engineTwins };
writeFileSync("src/engine/field-table.json", JSON.stringify(table) + "\n");
console.log(`palette ${Object.keys(table.palette).length}, classic ${Object.keys(table.classic).length}, screens ${Object.keys(twins).join(" ")}, engines ${Object.keys(engineTwins).join(" ")}`);
