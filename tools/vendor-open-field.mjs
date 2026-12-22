import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readCatalog } from "./open-xy-catalog.mjs";
const root = process.argv[2], out = "vendor/open-field";
mkdirSync(out, { recursive: true });
const commit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();
const dir = join(root, "catalog/packs");
const xyIds = new Set(readCatalog(process.argv[3]).machines.map((m) => m.id));
const packs = readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => {
  const p = JSON.parse(readFileSync(join(dir, f), "utf8"));
  return { id: p.id, author: p.author, status: p.status, repository: p.repository ?? null, commit: p.commit ?? null,
           follow: p.follow ?? null, picture: p.picture ?? null, description: p.description };
}).filter((p) => xyIds.has(p.id));
const text = JSON.stringify(packs) + "\n";
writeFileSync(join(out, "packs.json"), text);
writeFileSync(join(out, "MANIFEST.json"), JSON.stringify({ commit, files: { "packs.json": { from: "catalog/packs/*.json",
  sha256: createHash("sha256").update(text).digest("hex") } } }, null, 1) + "\n");
console.log("vendored open-field", commit.slice(0, 8), packs.length, "packs");
