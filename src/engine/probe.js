import { PreviewDisplay, SvgDisplay } from "../../vendor/open-xy/display.mjs";
import { shownControls } from "../../vendor/open-xy/controls.mjs";
import { fillSample } from "./sample.js";

const FRAMES = 240, PERIOD = 60, HELD = 36, MAX = 0x7fffffff;

function layout(g) {
  const ext = ["affine", "fullCanvas", "rgba", "cubic", "openPaths", "segmentPaths", "quadratic", "commands",
               "countedPaths", "glyphs", "glyphDefinitions", "glyphStart"].some((k) => k in g) || g.paths > 4 || g.points > 64;
  const affine = ext && g.affine === 1, quadratic = ext && g.quadratic === 1, counted = ext && g.countedPaths === 1;
  const stride = quadratic ? 2 + 5 * (g.commands ?? 0) : (counted ? 2 : 1) + 2 * g.points;
  const nodeWords = affine ? 8 : 7;
  const nodesAt = Math.max(g.paths, 1) * stride;
  const textsAt = nodesAt + nodeWords * g.nodes.length;
  return { affine, rgba: ext && g.rgba === 1, stride, nodeWords, nodesAt, textsAt, paths: g.paths };
}

const b64 = (s) => (typeof Buffer !== "undefined" ? new Uint8Array(Buffer.from(s, "base64")) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

export async function compile(machine) {
  return WebAssembly.compile(b64(machine.preview.wasm));
}

function run(module, machine, params, shift) {
  const display = new PreviewDisplay(module);
  if (machine.preview.sample) fillSample(display);
  const L = layout(machine.preview.graphics);
  const g = machine.preview.graphics;
  const shown = shift ? [4, 5, 6, 7] : [0, 1, 2, 3];
  const row = machine.preview.shift ? { held: shift, line: 0, values: machine.preview.shift } : null;
  const frames = [];
  for (let f = 0; f < FRAMES; f++) {
    const cycle = Math.floor(f / PERIOD), note = f % PERIOD < HELD;
    let frame;
    try { frame = display.tick(shownControls(params, shown), Math.round((f * 1024) / 60), cycle + 1, 0, false,
      { held_notes: note ? 1 : 0, note_off_serial: note ? cycle : cycle + 1 }, 0, shift, [0, 0, 0, 0], null, { pan: 0, level: 0 }, 0, row); }
    catch { break; }
    const nodes = [];
    for (let i = 0; i < g.nodes.length; i++) {
      const at = L.nodesAt + i * L.nodeWords;
      const words = Array.from(frame.subarray(at, at + L.nodeWords));
      const path = i < L.paths ? Array.from(frame.subarray(i * L.stride, (i + 1) * L.stride)) : null;
      nodes.push({ words, path });
    }
    const texts = [];
    for (let i = 0; i < g.texts.length; i++) texts.push(Array.from(frame.subarray(L.textsAt + i * 9, L.textsAt + i * 9 + 9)).join());
    frames.push({ nodes, texts });
  }
  return { frames, L };
}

function moved(a, b, L) {
  let score = 0;
  const [pa, pb] = [a.words, b.words];
  const geo = L.affine ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4];
  for (const i of geo) {
    const d = Math.abs(pa[i] - pb[i]);
    score += L.affine ? (i < 4 ? (64 * d) / 1024 : d / 1024) : i < 2 ? d / 1024 : (64 * d) / 1024;
  }
  const s = L.affine ? 6 : 5;
  if (pa[s] !== pb[s] || pa[s + 1] !== pb[s + 1]) score += 50000;
  if (a.path && b.path) for (let i = 0; i < a.path.length; i++) score += Math.abs(a.path[i] - b.path[i]) / 1024;
  return score;
}

export async function probe(machine, module = null) {
  module ??= await compile(machine);
  const g = machine.preview.graphics;
  const positions = machine.positions ?? [0, 1, 2, 3, 0, 1, 2, 3];
  const base = Object.assign(Array(8).fill(0), machine.preview.defaults ?? []);
  const runs = { 0: run(module, machine, base, 0), 1: run(module, machine, base, 1) };
  const L = runs[0].L;
  const again = { 0: run(module, machine, base, 0), 1: run(module, machine, base, 1) };
  const noisy = g.nodes.map((_, i) => [0, 1].some((sh) => runs[sh].frames.some((fr, f) => again[sh].frames[f] && moved(fr.nodes[i], again[sh].frames[f].nodes[i], L) > 0)));
  const noisyText = g.texts.map((_, i) => [0, 1].some((sh) => runs[sh].frames.some((fr, f) => again[sh].frames[f] && fr.texts[i] !== again[sh].frames[f].texts[i])));
  const score = g.nodes.map(() => Array(8).fill(0));
  const textScore = g.texts.map(() => Array(8).fill(0));
  for (let w = 0; w < Math.min(8, positions.length); w++) {
    const shift = w >= 4 ? 1 : 0;
    const ref = runs[shift];
    for (const v of [0, MAX]) {
      if (base[w] === v) continue;
      const params = base.slice(); params[w] = v;
      const r = run(module, machine, params, shift);
      for (let f = 0; f < Math.min(r.frames.length, ref.frames.length); f++) {
        g.nodes.forEach((_, i) => { score[i][w] += moved(r.frames[f].nodes[i], ref.frames[f].nodes[i], L); });
        g.texts.forEach((_, i) => { if (r.frames[f].texts[i] !== ref.frames[f].texts[i]) textScore[i][w] += 1; });
      }
    }
  }
  const shades = g.nodes.map(() => new Set()), direct = g.nodes.map(() => false);
  for (const r of Object.values(runs)) for (const fr of r.frames) fr.nodes.forEach((n, i) => {
    const s = n.words[L.affine ? 6 : 5], paint = n.words[L.affine ? 7 : 6];
    if (L.rgba && paint >= 3 && paint !== 6) direct[i] = true;
    else if (paint === 1 || paint === 2) shades[i].add(s);
  });
  const owner = (sc) => {
    const mask = sc.reduce((m, x, w) => (x > 0 ? m | (1 << w) : m), 0);
    if (!mask) return { mask, word: -1, knob: null, shift: false, knobs: [] };
    const word = sc.indexOf(Math.max(...sc));
    const plain = new Set(), shifted = new Set();
    sc.forEach((x, w) => { if (x > 0) (w >= 4 ? shifted : plain).add(positions[w]); });
    const knobs = [...new Set([...plain, ...shifted])];
    const byKnob = new Map();
    sc.forEach((x, w) => { if (x > 0) byKnob.set(positions[w], (byKnob.get(positions[w]) ?? 0) + x); });
    const total = [...byKnob.values()].reduce((a, b) => a + b, 0);
    const [top, part] = [...byKnob.entries()].sort((a, b) => b[1] - a[1])[0];
    const single = knobs.length === 1 || part * 2 >= total ? top : null;
    return { mask, word, knob: single, shift: single != null && !plain.has(single), knobs };
  };
  const quiet = (sc, noisy) => (noisy ? sc.map(() => 0) : sc);
  const nodes = g.nodes.map((id, i) => ({ id, ...owner(quiet(score[i], noisy[i])), animated: noisy[i],
    shades: [...shades[i]].sort((a, b) => a - b), direct: direct[i] }));
  const texts = g.texts.map((id, i) => ({ id, ...owner(quiet(textScore[i], noisyText[i])), animated: noisyText[i] }));
  const palette = g.palette.map((id, p) => ({ id, users: nodes.flatMap((n, i) => (n.shades.includes(p) ? [i] : [])) }));
  return { nodes, texts, palette, positions, cells: headerCells(module, machine) };
}

function headerCells(module, machine) {
  if (typeof DOMParser === "undefined" || !machine.artwork) return {};
  try {
    const display = new PreviewDisplay(module);
    if (machine.preview.sample) fillSample(display);
    const renderer = new SvgDisplay(machine.artwork, machine.preview.graphics);
    const params = Object.assign(Array(8).fill(0), machine.preview.defaults ?? []);
    const row = machine.preview.shift ? { held: 0, line: 0, values: machine.preview.shift } : null;
    for (let f = 0; f < 12; f++)
      renderer.apply(display.tick(shownControls(params, [0, 1, 2, 3]), Math.round((f * 1024) / 60), 0, 0, false,
        { held_notes: 0, note_off_serial: 0 }, 0, 0, [0, 0, 0, 0], null, { pan: 0, level: 0 }, 0, row));
    const out = {};
    for (const m of renderer.svg().matchAll(/<path\b[^>]*>/g)) {
      const tag = m[0], id = /\sid="([^"]*)"/.exec(tag)?.[1];
      const cell = /\sd="M0,0 L(\d+(?:\.\d+)?),0 L\1,20 L0,20 ?Z"/.exec(tag), at = /transform="matrix\(1 0 0 1 (-?[\d.]+) (-?[\d.]+)\)"/.exec(tag);
      if (!id || !cell || !at || +cell[1] < 40 || +cell[1] > 70 || Math.abs(+at[2]) > 0.5 || +at[1] % 60 || +at[1] < 0 || +at[1] >= 480) continue;
      out[id] = { knob: Math.floor(+at[1] / 120), half: Math.floor(+at[1] / 60) % 2 };
    }
    return out;
  } catch { return {}; }
}
