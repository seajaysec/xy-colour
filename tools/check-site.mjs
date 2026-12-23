import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseKit, installed } from "../src/app/kit.js";
import { probe } from "../src/engine/probe.js";

const FEWEST = 80;
const dir = process.argv[2];
const kit = await parseKit(new Uint8Array(readFileSync(join(dir, "kit.json.gz"))));
const extra = new Map(JSON.parse(readFileSync(join(dir, "extra-previews.json"), "utf8")).map((e) => [e.id, e.preview]));
let ran = 0;
const bad = [];
for (const m of kit.machines) {
  if (!m.preview?.wasm && extra.has(m.id)) m.preview = extra.get(m.id);
  try {
    if (typeof m.id !== "string" || typeof m.name !== "string") throw new Error("no id or name");
    if (m.artwork && !installed(kit, m).includes(m.artwork)) throw new Error("its screen does not compose");
    if (m.preview?.wasm && !m.preview.dot) { await probe(m); ran++; }
  } catch (e) { bad.push(m.id); console.log("bad", m.id, e.message); }
}
console.log(`${kit.machines.length} machines, ${ran} screens run, ${bad.length} bad`);
if (kit.machines.length < FEWEST || ran < FEWEST * 0.75 || bad.length > kit.machines.length / 10) {
  console.log("not fit to publish");
  process.exit(1);
}
