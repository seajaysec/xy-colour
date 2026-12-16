import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { PreviewDisplay } from "../vendor/open-xy/display.mjs";
import { shownControls } from "../vendor/open-xy/controls.mjs";
import { layoutOf, kindsOf, MotionPlayer, isChoice as choiceOf, isPosition, QUARTER } from "../src/engine/fieldmotion.js";

const MAX = 0x7fffffff, SAMPLES = Number(process.env.SAMPLES ?? 5);
const [machinesPath, ...ids] = process.argv.slice(2);
const machines = JSON.parse(readFileSync(machinesPath, "utf8"));
const module = (m) => new WebAssembly.Module(Buffer.from(m.preview.wasm, "base64"));

function step(d, params, note, shift, f) {
  const shown = shift ? [4, 5, 6, 7] : [0, 1, 2, 3];
  return Int32Array.from(d.tick(shownControls(params, shown), Math.round((f * 1024) / 60) | 0, note ? 1 : 0, 0, false,
    { held_notes: note ? 1 : 0, note_off_serial: 0 }, 0, shift, [0, 0, 0, 0], null, { pan: 0, level: 0 }, 0, null));
}
function run(m, params, script, frames, d = new PreviewDisplay(module(m)), f0 = 0) {
  const out = [];
  for (let f = 0; f < frames; f++) { const [note, shift] = script(f); out.push(step(d, params, note, shift, f0 + f)); }
  return { out, d };
}

function record(m) {
  const g = m.preview.graphics, L = layoutOf(g), kinds = kindsOf(g, L);
  const defaults = Object.assign(Array(8).fill(0), m.preview.defaults ?? []);
  const q = (w, v) => (isPosition(w, L, kinds) ? Math.round(v / QUARTER) : v);
  const blockOf = (w) => (w < L.nodesAt && kinds[w] === 4 ? Math.floor(w / L.stride) : -1);
  const expand = (set) => {
    for (const w of [...set]) { const p = blockOf(w); if (p >= 0) for (let i = 1; i < L.stride; i++) set.add(p * L.stride + i); }
    return [...set].filter((w) => kinds[w] !== 3).sort((a, b) => a - b);
  };
  const A = run(m, defaults, () => [0, 0], 240).out;
  const base = A[120];
  const held = run(m, defaults, () => [1, 0], 240);
  const B = held.out;
  const C = run(m, defaults, () => [0, 0], 90, held.d, 240).out;
  const track = (frames, from, to, every) => {
    const keys = []; for (let f = from; f < to; f += every) keys.push(frames[f]);
    const vary = new Set();
    for (let w = 0; w < L.words; w++) if (keys.some((k) => k[w] !== base[w])) vary.add(w);
    const words = expand(vary);
    return { step: every, keys: keys.length, words: words.flatMap((w) => [w, ...keys.map((k) => q(w, k[w]))]) };
  };
  const tracks = { idle: track(A, 120, 240, 6), attack: track(B, 0, 60, 3), hold: track(B, 60, 240, 6), release: track(C, 0, 90, 4) };
  const settle = (params, shift, note = 0) => run(m, params, () => [note, shift], 90).out[89];
  const rest = [settle(defaults, 0), settle(defaults, 1)], restHeld = [settle(defaults, 0, 1), settle(defaults, 1, 1)];
  const knobs = (m.preview.defaults ?? []).map((v0, i) => {
    const shift = i >= 4 ? 1 : 0;
    const table = (note, resting) => {
      const samples = Array.from({ length: SAMPLES }, (_, j) => j / (SAMPLES - 1)).map((x) => settle(Object.assign([...defaults], { [i]: Math.round(x * MAX) }), shift, note));
      const vary = new Set();
      for (let w = 0; w < L.words; w++) if (samples.some((s) => s[w] !== resting[w])) vary.add(w);
      return expand(vary).flatMap((w) => [w, ...samples.map((s) => q(w, s[w]))]);
    };
    const words = table(0, rest[shift]), heldWords = table(1, restHeld[shift]);
    return words.length || heldWords.length ? { at: v0 / MAX, n: SAMPLES, words, held: heldWords } : null;
  });
  const shiftWords = [];
  for (let w = 0; w < L.words; w++) if (kinds[w] !== 3 && rest[0][w] !== rest[1][w]) shiftWords.push(w, q(w, rest[0][w]), q(w, rest[1][w]));
  return { defaults, base: [...base].map((v, w) => q(w, v)), tracks, knobs, shift: shiftWords.length ? shiftWords : null };
}

function faultOf(fr, L, g) {
  if (L.counted) {
    let active = 0;
    for (let p = 0; p < L.paths; p++) { const n = fr[p * L.stride + 1]; if (n < 2 || n > L.points) return "point count"; active += n; }
    if (active > 256) return "points in all";
  }
  if (L.quadratic) for (let p = 0; p < L.paths; p++) {
    const at = p * L.stride, n = fr[at + 1];
    if (n < 2 || n > L.commands) return "command count";
    for (let i = 0; i < n; i++) { const v = fr[at + 2 + 5 * i]; if (i === 0 ? v !== 1 : v !== 2 && v !== 3) return "command verb"; }
  }
  for (let i = 0; i < (g.glyphs ?? 0); i++) { const s = fr[L.headerAt + 8 + i]; if (s < 0 || s >= g.glyphDefinitions) return "glyph"; }
  return null;
}

function closeness(m, recipe) {
  const g = m.preview.graphics, L = layoutOf(g), kinds = kindsOf(g, L);
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const d = new PreviewDisplay(module(m)), player = new MotionPlayer(recipe, g);
  const params = Object.assign(Array(8).fill(0), m.preview.defaults ?? []);
  let note = 0, shift = 0;
  const real = [], mine = [], faults = new Set();
  for (let f = 0; f < 1200; f++) {
    if (f % 60 === 0 && f) {
      const r = rnd();
      if (r < 0.45) params[Math.floor(rnd() * (m.preview.defaults?.length ?? 4))] = Math.round(rnd() * MAX);
      else if (r < 0.85) note = note ? 0 : 1;
      else shift = shift ? 0 : 1;
    }
    real.push(step(d, params, note, shift, f)); mine.push(player.frame(params, note, shift));
    const fault = faultOf(mine[mine.length - 1], L, g);
    if (fault) faults.add(fault);
  }
  const lo = new Float64Array(L.words).fill(Infinity), hi = new Float64Array(L.words).fill(-Infinity);
  for (const fr of real) for (let w = 0; w < L.words; w++) { lo[w] = Math.min(lo[w], fr[w]); hi[w] = Math.max(hi[w], fr[w]); }
  const moving = []; for (let w = 0; w < L.words; w++) if (hi[w] > lo[w] && kinds[w] !== 3) moving.push(w);
  const isChoice = (w) => choiceOf(w, L);
  const region = (w) => w < L.nodesAt ? "paths" : w < L.textsAt ? ["a", "b", "c", "d", "x", "y", "colour", "paint"][(w - L.nodesAt) % L.nodeWords] : w < L.headerAt ? "texts" : "header";
  let by = null;
  const score = (frames, detail = false) => {
    by = detail ? {} : null;
    let sum = 0, n = 0;
    for (let f = 0; f < frames.length; f++) for (const w of moving) {
      const a = real[f][w], b = frames[f][w], kind = kinds[w];
      let s;
      const numeric = kind === 0 || (kind === 4 && !isChoice(w));
      if (numeric) s = 1 - Math.min(1, Math.abs(a - b) / (hi[w] - lo[w]));
      else if (kind === 2) { s = 0; for (let c = 0; c < 32; c += 8) s += 1 - Math.abs(((a >>> c) & 255) - ((b >>> c) & 255)) / 255; s /= 4; }
      else s = a === b ? 1 : 0;
      sum += s; n++;
      if (by) { const r = region(w); (by[r] ??= [0, 0]); by[r][0] += s; by[r][1]++; }
    }
    return n ? sum / n : 1;
  };
  const still = real.map(() => player.base);
  const recipeScore = score(mine, true), regions = Object.fromEntries(Object.entries(by).map(([r, [s, n]]) => [r, `${(100 * s / n).toFixed(0)}%/${n}`]));
  return { recipe: recipeScore, still: score(still), moving: moving.length, regions, faults: [...faults] };
}

const out = {};
for (const id of ids) {
  const m = machines.find((x) => x.id === id);
  const recipe = record(m);
  const c = closeness(m, recipe);
  out[id] = { graphics: m.preview.graphics, ...recipe };
  const bytes = JSON.stringify(out[id]).length;
  console.log(`${id.padEnd(15)} recipe ${(c.recipe * 100).toFixed(0)}% close, a still screen ${(c.still * 100).toFixed(0)}%, ${c.moving} moving words, ${(bytes / 1024).toFixed(0)} KB`, c.faults.length ? "FAULTS " + c.faults.join(",") : "", process.env.DETAIL ? JSON.stringify(c.regions) : "");
}
const packed = gzipSync(JSON.stringify(out), { level: 9 }).toString("base64");
writeFileSync("src/engine/field-motion-data.js", `export default "${packed}";\n`);
console.log(`${(packed.length / 1024).toFixed(0)} KB packed`);
