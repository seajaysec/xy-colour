import PACKS from "../../vendor/open-field/packs.json" with { type: "json" };

const repo = (url) => {
  const m = /github\.com\/([^/]+)\/([^/#?]+)/i.exec(url ?? "");
  return m ? { owner: m[1].toLowerCase(), name: m[2].toLowerCase().replace(/\.git$/, ""),
               path: `${m[1]}/${m[2].replace(/\.git$/, "")}` } : null;
};
const stem = (name) => name.replace(/^op-?(xy|1f|1-?field)-?/, "");

export function meadowPort(machine) {
  const xy = repo(machine.source?.repository ?? machine.repository);
  for (const p of PACKS) {
    if (!p.repository || !["listed", "bundled"].includes(p.status) || p.id !== machine.id) continue;
    const f = repo(p.repository);
    const sameRepo = xy && f && xy.owner === f.owner && stem(xy.name) === stem(f.name) && /^op-?1f/.test(f.name);
    const names = /OP-XY/i.test(p.description ?? "");
    if (sameRepo || names) return p;
  }
  return null;
}

export function pictureUrl(pack) {
  const r = repo(pack.repository), ref = pack.commit ?? pack.follow;
  if (!r || !ref || !pack.picture?.path) return null;
  return `https://raw.githubusercontent.com/${r.path}/${ref}/${pack.picture.path.replace(/^\/+/, "")}`;
}
