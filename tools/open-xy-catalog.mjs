import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

export const readCatalog = (root) => {
  const single = join(root, "catalog/machines.json");
  if (existsSync(single)) {
    const bytes = readFileSync(single);
    return { from: "catalog/machines.json", bytes, machines: JSON.parse(bytes).machines };
  }
  const dir = join(root, "catalog/machines");
  const entries = new Map(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
    const m = JSON.parse(readFileSync(join(dir, f), "utf8"));
    return [m.id, m];
  }));
  const first = JSON.parse(readFileSync(join(root, "catalog/initial-order.json"), "utf8")).machines;
  const rest = [...entries.keys()].filter((id) => !first.includes(id)).sort();
  const machines = [...first, ...rest].map((id) => {
    if (!entries.has(id)) throw new Error(`open-xy's catalog orders ${id} but has no entry for it`);
    return entries.get(id);
  });
  return { from: "catalog/machines/*.json", bytes: Buffer.from(JSON.stringify(machines)), machines };
};
