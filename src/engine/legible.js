import { elements } from "./svgdoc.js";
import { contrast, oklab, fromOklab } from "./colour.js";
import { expand } from "./stockmap.js";

const attr = (tag, a) => new RegExp(`\\s${a}="([^"]*)"`).exec(tag)?.[1] ?? null;
const hex = (c) => (c && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? expand(c) : null);

export function pathBox(d) {
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const per = { M: 2, L: 2, T: 2, H: 1, V: 1, C: 6, S: 4, Q: 4 };
  let cmd = "", x = 0, y = 0, sx = 0, sy = 0, i = 0;
  const xs = [], ys = [];
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) {
      cmd = toks[i++];
      if (/[Aa]/.test(cmd)) return null;
      if (/[Zz]/.test(cmd)) { x = sx; y = sy; continue; }
    }
    const up = cmd.toUpperCase(), rel = cmd !== up, n = per[up];
    if (!n) return null;
    const v = toks.slice(i, (i += n)).map(Number);
    if (v.length < n || v.some(Number.isNaN)) break;
    if (up === "H") x = rel ? x + v[0] : v[0];
    else if (up === "V") y = rel ? y + v[0] : v[0];
    else {
      let px = x, py = y;
      for (let k = 0; k < n; k += 2) { px = rel ? x + v[k] : v[k]; py = rel ? y + v[k + 1] : v[k + 1]; xs.push(px); ys.push(py); }
      x = px; y = py;
    }
    xs.push(x); ys.push(y);
    if (up === "M") { sx = x; sy = y; cmd = rel ? "l" : "L"; }
  }
  return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null;
}

export function boxOf(tag, name) {
  const n = (a) => Number(attr(tag, a) ?? 0);
  if (name === "circle") return [n("cx") - n("r"), n("cy") - n("r"), n("cx") + n("r"), n("cy") + n("r")];
  if (name === "ellipse") return [n("cx") - n("rx"), n("cy") - n("ry"), n("cx") + n("rx"), n("cy") + n("ry")];
  if (name === "line") return [Math.min(n("x1"), n("x2")), Math.min(n("y1"), n("y2")), Math.max(n("x1"), n("x2")), Math.max(n("y1"), n("y2"))];
  if (name === "polyline") return pathBox("M" + (attr(tag, "points") ?? ""));
  if (name === "rect") {
    const n = (a) => Number(attr(tag, a) ?? 0);
    return [n("x"), n("y"), n("x") + n("width"), n("y") + n("height")];
  }
  if (name === "path" || name === "polygon") return pathBox(name === "path" ? attr(tag, "d") ?? "" : "M" + (attr(tag, "points") ?? ""));
  return null;
}
const ID = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
function parseTransform(s) {
  let m = ID;
  for (const [, op, args] of (s ?? "").matchAll(/(matrix|translate|scale|rotate)\(([^)]*)\)/g)) {
    const v = args.trim().split(/[\s,]+/).map(Number);
    let n = ID;
    if (op === "matrix" && v.length === 6) n = v;
    else if (op === "translate") n = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    else if (op === "scale") n = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
    else if (op === "rotate") {
      const r = (v[0] * Math.PI) / 180, c = Math.cos(r), s2 = Math.sin(r), cx = v[1] || 0, cy = v[2] || 0;
      n = mul(mul([1, 0, 0, 1, cx, cy], [c, s2, -s2, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    }
    m = mul(m, n);
  }
  return m;
}
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

const SHAPE = new Set(["rect", "circle", "ellipse", "polygon", "polyline", "path"]);
export function pairs(text, ground) {
  const els = elements(text), tags = els.map((e) => text.slice(e.start, e.openEnd));
  const fillOf = (i) => { for (let p = i; p >= 0; p = els[p].parent) { const c = attr(tags[p], "fill"); if (c === "none") return null; if (c) return hex(c); } return "#000000"; };
  const ctm = [];
  els.forEach((e, i) => { ctm[i] = mul(e.parent >= 0 ? ctm[e.parent] : ID, parseTransform(attr(tags[i], "transform"))); });
  const place = (i, b) => {
    const cs = [apply(ctm[i], b[0], b[1]), apply(ctm[i], b[2], b[1]), apply(ctm[i], b[0], b[3]), apply(ctm[i], b[2], b[3])];
    return [Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[0])), Math.max(...cs.map((c) => c[1]))];
  };
  const placedAll = (i) => {
    if (els[i].tag === "path") {
      const d = attr(tags[i], "d") ?? "";
      if (!/m/.test(d) && (d.match(/M/g) ?? []).length > 1) return d.split(/(?=M)/).map((s) => pathBox(s)).filter(Boolean).map((b) => place(i, b));
    }
    const b = boxOf(tags[i], els[i].tag);
    return b ? [place(i, b)] : [];
  };
  const sizeOf = (i) => { for (let p = i; p >= 0; p = els[p].parent) { const s = parseFloat(attr(tags[p], "font-size") ?? ""); if (s) return s; } return 16; };
  const anchorOf = (i) => { for (let p = i; p >= 0; p = els[p].parent) { const a = attr(tags[p], "text-anchor"); if (a) return a; } return "start"; };
  const hidden = (j) => { for (let p = j; p >= 0; p = els[p].parent) { if (/^(defs|clipPath|mask|symbol|pattern|marker)$/.test(els[p].tag) || attr(tags[p], "display") === "none" || attr(tags[p], "visibility") === "hidden") return true; } return false; };
  const out = new Map();
  els.forEach((e, i) => {
    if (e.tag !== "text") return;
    const fill = fillOf(i);
    if (!fill) return;
    const size = sizeOf(i), body = text.slice(e.openEnd, e.end).replace(/<[^>]*>/g, ""), w = Math.max(1, body.trim().length) * size * 0.55;
    const x0 = Number(attr(tags[i], "x") ?? 0), y0 = Number(attr(tags[i], "y") ?? 0), anchor = anchorOf(i);
    const left = anchor === "middle" ? x0 - w / 2 : anchor === "end" ? x0 - w : x0;
    const points = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => apply(ctm[i], left + f * w, y0 - size * 0.35));
    const found = new Map();
    for (const [x, y] of points) {
      let here = ground;
      for (let j = i - 1; j >= 0; j--) {
        if (els[j].tag === "text" || !SHAPE.has(els[j].tag) || hidden(j)) continue;
        const c = fillOf(j);
        if (c && placedAll(j).some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && (b[2] - b[0]) * (b[3] - b[1]) > 40)) { here = c; break; }
      }
      found.set(here, (found.get(here) ?? 0) + 1);
    }
    const ranked = [...found].sort((p, q) => q[1] - p[1] || (q[0] === ground) - (p[0] === ground));
    const many = ranked.filter(([, n]) => n >= 2).map(([c]) => c);
    out.set(i, [fill, ranked[0][0], size, many.length > 1 ? many : [ranked[0][0]]]);
  });
  return { out, els, tags };
}

const needs = (size) => (size <= 12 ? 7 : 4.5);

export function reach(c, under, want = 4.5) {
  const [L, a, b] = oklab(c);
  const at = (l) => { const f = Math.max(0, 1 - Math.abs(l - 0.6) * 0.8); return fromOklab([l, a * f, b * f]); };
  let best = null;
  for (const goal of [Math.max(want, 9), want]) {
    for (const dir of [1, -1]) {
      for (let step = 1; step <= 50; step++) {
        const l = L + dir * step * 0.02;
        if (l < 0 || l > 1) break;
        const x = at(l);
        if (contrast(x, under) >= goal) { if (!best || step < best[1]) best = [x, step]; break; }
      }
    }
    if (best) return best[0];
  }
  return null;
}

export function legibleTexts(before, after, candidates, { ground = "#000000", groundBefore = "#000000", keep = null, underOf = null, hints = false } = {}) {
  const was = pairs(before, groundBefore).out;
  const { out, els } = pairs(after, ground);
  const fixes = [];
  for (let [i, [fill, under, size, unders]] of out) {
    if (keep?.has(i)) continue;
    if (underOf?.has(i)) { under = underOf.get(i); unders = [under]; }
    const score = (c) => Math.min(...unders.map((u) => contrast(c, u)));
    under = unders.reduce((w, u) => (contrast(fill, u) < contrast(fill, w) ? u : w), under);
    const old = was.get(i), want = needs(size);
    if (!old || contrast(old[0], old[1]) < (hints ? 1.6 : 3) || score(fill) >= want) continue;
    const grey = (() => { const [, a, b] = oklab(old[0]); return Math.hypot(a, b) < 0.02; })();
    if (grey) { const c = candidates.find((x) => score(x) >= Math.max(want, 7)); if (c) { fixes.push([i, c]); continue; } }
    const own = reach(fill, under, want);
    if (own && score(own) >= want) { fixes.push([i, own]); continue; }
    let best = null, bestC = 0;
    for (const c of candidates) { const k = score(c); if (k >= want) { best = c; bestC = k; break; } if (k > bestC) { best = c; bestC = k; } }
    if (bestC < want) for (const c of ["#000000", "#FFFFFF"]) { const k = score(c); if (k > bestC) { best = c; bestC = k; } }
    if (best && bestC > score(fill)) fixes.push([i, best]);
  }
  if (!fixes.length) return after;
  let s = after;
  for (const [i, c] of fixes.sort((a, b) => els[b[0]].start - els[a[0]].start)) {
    const e = els[i], tag = s.slice(e.start, e.openEnd);
    const next = /\sfill="[^"]*"/.test(tag) ? tag.replace(/(\sfill=")[^"]*(")/, `$1${c}$2`) : tag.replace(/^<text/, `<text fill="${c}"`);
    s = s.slice(0, e.start) + next + s.slice(e.openEnd);
  }
  return s;
}

export function legibleAcross(source, out, drawn, candidates, ground = "#000000") {
  let was, now;
  try { was = drawn(source); now = drawn(out); } catch { return out; }
  const byId = (svgs) => { const m = new Map(); for (const s of svgs) { const { out: o, els } = pairs(s, ground); for (const [i, v] of o) if (els[i].id) (m.get(els[i].id) ?? m.set(els[i].id, []).get(els[i].id)).push(v); } return m; };
  const before = byId(was), after = byId(now);
  const els = elements(out), fills = new Map();
  for (const e of els) if (e.tag === "text" && e.id) { const f = /\sfill="(#[0-9A-Fa-f]{6})"/.exec(out.slice(e.start, e.openEnd)); if (f) fills.set(e.id, f[1].toUpperCase()); }
  const picks = new Map();
  for (const [id, seen] of after) {
    const fileFill = fills.get(id); if (!fileFill) continue;
    if (seen.some(([f]) => f.toUpperCase() !== fileFill)) continue;
    const old = before.get(id) ?? [];
    if (!old.length || old.filter(([f, u]) => contrast(f, u) >= 3).length < old.length / 2) continue;
    const unders = [...new Set(seen.map(([, u]) => u))], want = needs(seen[0][2]);
    const score = (c) => Math.min(...unders.map((u) => contrast(c, u)));
    if (score(fileFill) >= want) continue;
    const worst = unders.reduce((w, u) => (contrast(fileFill, u) < contrast(fileFill, w) ? u : w), unders[0]);
    let c = reach(fileFill, worst, want);
    if (!c || score(c) < want) { c = null; let best = score(fileFill); for (const x of [...candidates, "#000000", "#FFFFFF"]) { const k = score(x); if (k > best) { best = k; c = x; } } }
    if (c) picks.set(id, c);
  }
  if (!picks.size) return out;
  let s = out;
  for (const e of [...els].reverse()) {
    if (e.tag !== "text" || !picks.has(e.id)) continue;
    const tag = s.slice(e.start, e.openEnd), c = picks.get(e.id);
    s = s.slice(0, e.start) + tag.replace(/(\sfill=")[^"]*(")/, `$1${c}$2`) + s.slice(e.openEnd);
  }
  return s;
}
