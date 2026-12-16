export function layoutOf(g) {
  const paths = g.paths ?? 0, points = g.points ?? 0, commands = g.commands ?? 0;
  const nodes = Array.isArray(g.nodes) ? g.nodes.length : g.nodes ?? 0;
  const texts = Array.isArray(g.texts) ? g.texts.length : g.texts ?? 0;
  const quadratic = g.quadratic === 1, counted = g.countedPaths === 1, affine = g.affine === 1;
  const pathBytes = quadratic ? 8 + 20 * commands : (counted ? 8 : 4) + 8 * points;
  const nodeWords = affine ? 8 : 7;
  const nodesAt = (Math.max(paths, 1) * pathBytes) / 4;
  const textsAt = nodesAt + nodeWords * nodes;
  const headerAt = textsAt + 9 * Math.max(texts, 1);
  const words = headerAt + 8 + (g.glyphs ?? 0);
  return { paths, points, commands, nodes, quadratic, counted, affine, stride: pathBytes / 4, nodeWords, nodesAt, textsAt, headerAt, words,
           atomic: quadratic || counted };
}

export function kindsOf(g, L = layoutOf(g)) {
  const k = new Uint8Array(L.words).fill(1);
  for (let p = 0; p < L.paths; p++) {
    const at = p * L.stride;
    for (let w = 1; w < L.stride; w++) k[at + w] = L.atomic ? 4 : 0;
    k[at] = 3;
  }
  for (let n = 0; n < L.nodes; n++) {
    const at = L.nodesAt + n * L.nodeWords;
    for (let w = 0; w < L.nodeWords - 2; w++) k[at + w] = 0;
    k[at + L.nodeWords - 2] = g.rgba === 1 ? 2 : 1;
  }
  return k;
}

const lerp = (a, b, f) => a + (b - a) * f;
const mixColour = (a, b, f) => {
  let out = 0;
  for (let s = 0; s < 32; s += 8) out |= (Math.round(lerp((a >>> s) & 255, (b >>> s) & 255, f)) & 255) << s;
  return out | 0;
};
const addColour = (v, d0, d1) => {
  let out = 0;
  for (let s = 0; s < 32; s += 8) out |= Math.max(0, Math.min(255, ((v >>> s) & 255) + ((d1 >>> s) & 255) - ((d0 >>> s) & 255))) << s;
  return out | 0;
};
function sampleAt(vals, f, kind) {
  const x = Math.max(0, Math.min(1, f)) * (vals.length - 1), i = Math.min(vals.length - 2, Math.floor(x)), r = x - i;
  if (vals.length === 1) return vals[0];
  if (kind === 0) return Math.round(lerp(vals[i], vals[i + 1], r));
  if (kind === 2) return mixColour(vals[i], vals[i + 1], r);
  return vals[r < 0.5 ? i : i + 1];
}
function trackInto(frame, tr, t, kinds, loop, L) {
  const span = tr.step * (tr.keys - 1), pos = loop ? (((t % (span + tr.step)) + span + tr.step) % (span + tr.step)) / span : Math.min(1, t / span);
  wordsAt(frame, tr.words, Math.min(1, pos), kinds, L, false);
}
function wordsAt(frame, words, f, kinds, L, add, from = null) {
  const n = words.length ? words[0][1].length : 0;
  const x = Math.max(0, Math.min(1, f)) * (n - 1), i = Math.min(n - 2, Math.floor(x)), r = x - i;
  const blend = new Map();
  for (const [w, vals] of words) {
    if (kinds[w] !== 4 || n < 2) continue;
    const p = Math.floor(w / L.stride);
    if (!blend.has(p)) blend.set(p, true);
    if (isChoice(w, L) && vals[i] !== vals[i + 1]) blend.set(p, false);
  }
  for (const [w, vals] of words) {
    let v;
    if (kinds[w] === 4 && n >= 2) v = blend.get(Math.floor(w / L.stride)) && !isChoice(w, L) ? Math.round(lerp(vals[i], vals[i + 1], r)) : vals[r < 0.5 ? i : i + 1];
    else v = sampleAt(vals, f, kinds[w]);
    frame[w] = v;
  }
}
export const isChoice = (w, L) => { const r = w % L.stride; return w < L.nodesAt && (r === 1 && (L.counted || L.quadratic) || (L.quadratic && r >= 2 && (r - 2) % 5 === 0)); };

export const QUARTER = 256;
export const isPosition = (w, L, kinds) => (kinds[w] === 0 || kinds[w] === 4) && !isChoice(w, L) &&
  (w < L.nodesAt || ((w - L.nodesAt) % L.nodeWords) >= L.nodeWords - 4 && ((w - L.nodesAt) % L.nodeWords) < L.nodeWords - 2);
const unpack = (flat, n, scale) => { const out = []; for (let i = 0; i < flat.length; i += n + 1) { const w = flat[i], s = scale(w); out.push([w, flat.slice(i + 1, i + 1 + n).map((v) => v * s)]); } return out; };

export class MotionPlayer {
  constructor(recipe, graphics) {
    this.L = layoutOf(graphics); this.kinds = kindsOf(graphics, this.L);
    const scale = (w) => (isPosition(w, this.L, this.kinds) ? QUARTER : 1);
    this.base = Int32Array.from(recipe.base, (v, w) => v * scale(w));
    const track = (tr) => tr && { step: tr.step, keys: tr.keys, words: unpack(tr.words, tr.keys, scale) };
    this.tracks = Object.fromEntries(Object.entries(recipe.tracks).map(([k, v]) => [k, track(v)]));
    const knob = (k) => k && { at: k.at, words: unpack(k.words, k.n ?? 5, scale), held: k.held ? unpack(k.held, k.n ?? 5, scale) : null };
    this.knobs = recipe.knobs.map(knob);
    this.shiftWords = recipe.shift ? unpack(recipe.shift, 2, scale) : [];
    this.defaults = recipe.defaults;
    this.prev = null; this.keys = new Int32Array(this.L.paths).fill(1);
    this.phase = "idle"; this.t = 0;
  }
  frame(params, note, shift) {
    const MAX = 0x7fffffff, k = this.kinds;
    if (note && (this.phase === "idle" || this.phase === "release")) { this.phase = "attack"; this.t = 0; }
    if (!note && (this.phase === "attack" || this.phase === "hold")) { this.phase = "release"; this.t = 0; }
    const T = this.tracks, f = this.base.slice();
    if (this.phase === "attack") { const a = T.attack; if (this.t > a.step * (a.keys - 1)) { this.phase = "hold"; this.t = 0; } }
    if (this.phase === "release") { const r = T.release; if (this.t > r.step * (r.keys - 1)) { this.phase = "idle"; this.t = 0; } }
    const tr = T[this.phase];
    if (tr) trackInto(f, tr, this.t, k, this.phase === "idle" || this.phase === "hold", this.L);
    this.t++;
    const atomicFrom = new Map();
    this.knobs.forEach((knob, i) => {
      if (!knob || (i >= 4 && !shift)) return;
      const x = (params[i] ?? 0) / MAX, x0 = knob.at;
      if (Math.abs(x - x0) < 1e-3) return;
      const words = note && knob.held ? knob.held : knob.words;
      for (const [w, vals] of words) {
        const kind = k[w];
        if (kind === 0) f[w] += sampleAt(vals, x, 0) - sampleAt(vals, x0, 0);
        else if (kind === 2) f[w] = addColour(f[w], sampleAt(vals, x0, 2), sampleAt(vals, x, 2));
        else if (kind === 4) atomicFrom.set(Math.floor(w / this.L.stride), [words, x]);
        else if (kind === 1) { const v = sampleAt(vals, x, 1); if (v !== sampleAt(vals, x0, 1)) f[w] = v; }
      }
    });
    for (const [p, [words, x]] of atomicFrom) {
      const at = p * this.L.stride;
      wordsAt(f, words.filter(([w]) => w > at && w < at + this.L.stride), x, k, this.L, false);
    }
    if (shift) for (const [w, [off, on]] of this.shiftWords) {
      const kind = k[w];
      if (kind === 0) f[w] += on - off; else if (kind === 2) f[w] = addColour(f[w], off, on); else f[w] = on;
    }
    for (let p = 0; p < this.L.paths; p++) {
      const at = p * this.L.stride;
      let moved = !this.prev;
      for (let w = at + 1; !moved && w < at + this.L.stride; w++) moved = f[w] !== this.prev[w];
      if (moved) this.keys[p] = (this.keys[p] + 1) | 0;
      f[at] = this.keys[p];
    }
    this.prev = f;
    return f;
  }
}
