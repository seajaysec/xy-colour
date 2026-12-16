import { pictureUrl } from "../engine/related.js";
import { oklab, fromOklab, spread, lightness, toHex } from "../engine/colour.js";

const hexOf = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function loadPicture(pack) {
  const url = pictureUrl(pack);
  if (!url) return null;
  const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error("Could not download the Field port's picture.");
  const bytes = await r.arrayBuffer();
  if (pack.picture.sha256 && hexOf(await crypto.subtle.digest("SHA-256", bytes)) !== pack.picture.sha256)
    throw new Error("The Field port's picture does not match the catalog.");
  return URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
}

export async function themeFromPicture(src, name) {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const bins = new Map(), greys = [];
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 200) continue;
    const hex = toHex([px[i], px[i + 1], px[i + 2]]);
    const [L, a, b] = oklab(hex), chroma = Math.hypot(a, b);
    if (chroma < 0.04) { greys.push([L, hex]); continue; }
    const hue = Math.round(((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 / 30);
    const bin = bins.get(hue) ?? { n: 0, lab: [0, 0, 0] };
    bin.n++; bin.lab = bin.lab.map((v, j) => v + [L, a, b][j]);
    bins.set(hue, bin);
  }
  const hues = [...bins.values()].sort((x, y) => y.n - x.n).slice(0, 6).map((b) => fromOklab(b.lab.map((v) => v / b.n)));
  const FIELD = ["#3A5E85", "#8C673E", "#A0A2A4", "#E72A19"];
  const angle = (h) => { const [, a, b] = oklab(h); return Math.atan2(b, a); };
  const apart = (x, y) => { const d = Math.abs(angle(x) - angle(y)) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
  const knobs = [null, null, null, null];
  const chromatic = [0, 1, 3];
  let best = null, bestCost = Infinity;
  const pick = (i, used, chosen, cost) => {
    if (i === chromatic.length) { if (cost < bestCost) { bestCost = cost; best = [...chosen]; } return; }
    const k = chromatic[i];
    pick(i + 1, used, [...chosen, null], cost + 1.2);
    hues.forEach((h, j) => { if (!used.has(j)) pick(i + 1, new Set([...used, j]), [...chosen, h], cost + apart(h, FIELD[k])); });
  };
  pick(0, new Set(), [], 0);
  chromatic.forEach((k, i) => { knobs[k] = best[i]; });
  const gl = lightness(FIELD[2]);
  const mid = greys.length ? greys.reduce((a, b) => (Math.abs(b[0] - gl) < Math.abs(a[0] - gl) ? b : a))[1] : null;
  knobs[2] = mid && Math.abs(oklab(mid)[0] - gl) < 0.25 ? mid : null;
  greys.sort((x, y) => x[0] - y[0]);
  const bg = greys.length ? greys[0][1] : "#000000", fg = greys.length ? greys[greys.length - 1][1] : "#CED1C3";
  return {
    id: "user-" + Date.now().toString(36), user: true, group: "mine", name: name + " on the Field",

    ramp: lightness(fg) - lightness(bg) > 0.4 ? { bg, mid: null, fg } : null,
    knobs: knobs.map((h, k) => spread(h ?? FIELD[k])), overrides: {},
  };
}
