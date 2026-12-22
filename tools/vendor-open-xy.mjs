import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readCatalog } from "./open-xy-catalog.mjs";

const root = process.argv[2];
const out = "vendor/open-xy";
mkdirSync(out, { recursive: true });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const commit = execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();
const manifest = { commit, files: {} };
const record = (src, dst, srcBytes, dstBytes) => (manifest.files[dst] = { from: src, source_sha256: sha(srcBytes), sha256: sha(dstBytes) });

const mtpSrc = readFileSync(join(root, "builder/mtp.mjs"), "utf8");
const LIST = `  // LOCAL ADDITION (xy-colour, not in open-xy): the files in an existing folder, as
  // [{name, size, folder}]. Reads only; creates nothing.
  async list(path) {
    let parent = ROOT;
    for (const name of segments(path)) {
      const entry = (await this.#children(parent)).get(name);
      if (!entry || !entry.folder) throw new Error(\`Your OP–XY does not have the folder \${path}.\`);
      parent = entry.handle;
    }
    return [...(await this.#children(parent))].map(([name, f]) => ({name, size: f.size ?? 0, folder: f.folder}));
  }
`;
const anchor = "  // Safe to call at any time.";
if (!mtpSrc.includes(anchor)) throw new Error("mtp.mjs changed: list() anchor not found");
const mtp = mtpSrc.replace(anchor, LIST + anchor);
writeFileSync(join(out, "mtp.mjs"), mtp);
record("builder/mtp.mjs", "mtp.mjs", mtpSrc, mtp);

const profSrc = readFileSync(join(root, "profiles/opxy-1.2.1.json"));
const stock = JSON.parse(profSrc).stock_content.display;
const stockOut = JSON.stringify(stock, null, 0) + "\n";
writeFileSync(join(out, "stock-display.json"), stockOut);
record("profiles/opxy-1.2.1.json", "stock-display.json", profSrc, stockOut);

const catalog = readCatalog(root);
const machines = catalog.machines.map((m) => ({ id: m.id, kind: m.kind, status: m.status, repository: m.repository }));
const catOut = JSON.stringify(machines, null, 0) + "\n";
writeFileSync(join(out, "machines.json"), catOut);
record(catalog.from, "machines.json", catalog.bytes, catOut);

for (const f of ["display.mjs", "controls.mjs", "graphics.mjs"]) {
  const src = readFileSync(join(root, "sdk/browser", f));
  writeFileSync(join(out, f), src);
  record("sdk/browser/" + f, f, src, src);
}

if (process.argv[3]) {
  const src = readFileSync(process.argv[3]);
  const engines = JSON.parse(src).machines.map((m) => ({ id: m.id, title: m.title ?? m.name, kind: m.kind }));
  const text = JSON.stringify(engines) + "\n";
  writeFileSync(join(out, "field-engines.json"), text);
  record("bundles/field.json (public listing)", "field-engines.json", src, text);
}

writeFileSync(join(out, "MANIFEST.json"), JSON.stringify(manifest, null, 1) + "\n");
console.log("vendored open-xy", commit.slice(0, 8), Object.keys(manifest.files).join(" "));
