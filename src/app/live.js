import { PreviewDisplay, SvgDisplay } from "../../vendor/open-xy/display.mjs";
import { shownControls } from "../../vendor/open-xy/controls.mjs";
import { elements } from "../engine/svgdoc.js";
import { fillSample } from "../engine/sample.js";

const MAX = 0x7fffffff;
const ALLOWED = new Set(["g", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text"]);

function headerCount(text, template) {
  const tops = elements(text).filter((e) => e.parent === 0);
  const first = tops[0] && text.slice(tops[0].start, tops[0].openEnd);
  return first && /\sid="bg"/.test(first) ? new DOMParser().parseFromString(template, "image/svg+xml").documentElement.children.length : 0;
}
function mount(machine, svg, text, template) {
  const top = headerCount(text, template);
  const tops = elements(text).filter((e) => e.parent === 0);
  if (tops.length <= top) throw new Error("not a composed machine screen");
  const fragment = text.slice(tops[top].start, text.lastIndexOf("</svg>"));
  const renderer = new SvgDisplay(fragment, machine.preview.graphics);
  const copyOf = new Map();
  const pair = (orig, copy) => {
    let c = 0;
    for (const child of orig.children) {
      if (!ALLOWED.has(child.localName)) continue;
      const twin = copy.children[c++];
      if (!twin) return;
      copyOf.set(child, twin);
      if (child.localName !== "text") pair(child, twin);
    }
  };
  const panel = [...svg.children].filter((n) => n.localName !== "style").slice(top);
  pair({ children: panel }, renderer.root);
  for (const n of panel) n.remove();
  svg.append(renderer.root);
  return { renderer, copyOf, values: [...(svg.querySelector("#values")?.querySelectorAll("text") ?? [])],
           titles: [...(svg.querySelector("#titles")?.querySelectorAll("text") ?? [])] };
}

export class Live {
  constructor(machine, module, template, state, { player = null } = {}) {
    this.machine = machine; this.template = template; this.state = state; this.module = module; this.player = player;
    this.display = player ? null : new PreviewDisplay(module);
    if (!player && machine.preview.sample) fillSample(this.display);
    this.views = new Map();
    this.f = 0; this.running = true; this.frame = null;
    const loop = () => { if (!this.running) return; this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  attach(svg, text, preview = false) {
    const view = mount(this.machine, svg, text, this.template);
    view.preview = preview;
    this.views.set(svg, view);
    if (this.frame) this.draw(view);
    return view.copyOf;
  }
  detach(svg) { this.views.delete(svg); }
  draw(view) {
    view.renderer.apply(this.frame);
    const st = this.state, shown = st.shift ? [4, 5, 6, 7] : [0, 1, 2, 3];
    shown.forEach((slot, i) => {
      if (view.values[i]) view.values[i].textContent = view.renderer.header[i] || String(Math.round((st.params[slot] / MAX) * 100));
      if (view.titles[i]) view.titles[i].textContent = (this.machine.controls?.[slot] ?? "").toLowerCase();
    });
  }
  tick() {
    const st = this.state, m = this.machine;
    const shown = st.shift ? [4, 5, 6, 7] : [0, 1, 2, 3];
    const row = m.preview.shift ? { held: st.shift, line: 0, values: m.preview.shift } : null;
    try {
      if (this.player) this.frame = this.player.frame(st.params, st.note, st.shift);
      else {
        const serial = st.serial ?? (st.note ? 1 : 0);
        const trigger = m.preview.kit && st.note && st.pitch >= 53 && st.pitch <= 76
          ? { key: st.pitch, model: 0, controls: st.params.slice(0, 8).map((v) => v | 0) } : null;
        this.frame = this.display.tick(shownControls(st.params, shown), Math.round((this.f++ * 1024) / 60) | 0, serial >>> 0, 0, false,
          { held_notes: st.note ? 1 : 0, note_off_serial: st.note ? Math.max(0, serial - 1) >>> 0 : serial >>> 0 }, 0, st.shift, [0, 0, 0, 0], null, { pan: 0, level: 0 }, 0, row, null, trigger);
      }
    } catch (e) {
      if ((this.restarts = (this.restarts ?? 0) + 1) > 20 || this.player) { if (this.restarts > 20) this.stop(); return; }
      this.display = new PreviewDisplay(this.module); if (this.machine.preview.sample) fillSample(this.display); return;
    }
    for (const [svg, view] of this.views) {
      if (!svg.isConnected) { this.views.delete(svg); continue; }
      if (view.preview && this.f % 2) continue;
      try { this.draw(view); } catch { this.views.delete(svg); }
    }
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); this.views.clear(); }
}

export function snapshot(machine, module, text, template, frames = 12, at = null, note = 0) {
  const top = headerCount(text, template);
  const tops = elements(text).filter((e) => e.parent === 0);
  if (tops.length <= top) return text;
  const head = text.slice(0, tops[top].start), fragment = text.slice(tops[top].start, text.lastIndexOf("</svg>"));
  const display = new PreviewDisplay(module);
  if (machine.preview.sample) fillSample(display);
  const renderer = new SvgDisplay(fragment, machine.preview.graphics);
  const params = at ?? Object.assign(Array(8).fill(0), machine.preview.defaults ?? []);
  const row = machine.preview.shift ? { held: 0, line: 0, values: machine.preview.shift } : null;
  for (let f = 0; f < frames; f++)
    renderer.apply(display.tick(shownControls(params, [0, 1, 2, 3]), Math.round((f * 1024) / 60), note ? 1 : 0, 0, false,
      { held_notes: note ? 1 : 0, note_off_serial: 0 }, 0, 0, [0, 0, 0, 0], null, { pan: 0, level: 0 }, 0, row));
  const values = [0, 1, 2, 3].map((i) => renderer.header[i] || String(Math.round((params[i] / MAX) * 100)));
  let v = 0;
  const headed = head.replace(/(<g id="values">[\s\S]*?<\/g>\s*<\/g>)/, (blk) => blk.replace(/>([^<]*)<\/text>/g, () => `>${values[v++] ?? ""}</text>`));
  return headed + renderer.svg() + "</svg>";
}

export class DotLive {
  constructor(machine, module, state) {
    this.machine = machine; this.state = state; this.views = new Map(); this.running = true;
    this.x = new WebAssembly.Instance(module, {}).exports;
    this.x.opxy_dot_reset();
    this.down = 0;
    const loop = () => { if (!this.running) return; this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  attach(svg, _text, preview = false) {
    const p = this.machine.prefix ?? this.machine.id;
    const q = (id) => svg.querySelector(`[id="${id}"]`);
    this.views.set(svg, { preview, dots: Array.from({ length: 24 }, (_, i) => q(`${p}_dot_${i}`)), text: q(`${p}_text`),
                          values: [...(svg.querySelector("#values")?.querySelectorAll("text") ?? [])],
                          titles: [...(svg.querySelector("#titles")?.querySelectorAll("text") ?? [])] });
    return new Map();
  }
  detach(svg) { this.views.delete(svg); }
  read() {
    const at = this.x.opxy_dot_display(), mem = this.x.memory.buffer, dec = new TextDecoder();
    const str = (o, n) => { const b = new Uint8Array(mem, at + o, n), z = b.indexOf(0); return dec.decode(b.subarray(0, z < 0 ? n : z)); };
    return { lit: new DataView(mem).getUint32(at, true), text: str(4, 32), values: [0, 1, 2, 3].map((i) => str(36 + 8 * i, 8)) };
  }
  tick() {
    const st = this.state, x = this.x;
    for (let i = 0; i < 8; i++) x.opxy_dot_control(i, st.params[i] | 0);
    if (st.note && !this.down) { x.opxy_player_press(69, 100); this.down = 1; }
    if (!st.note && this.down) { x.opxy_player_release(69); this.down = 0; }
    x.opxy_player_step();
    const shown = this.read();
    for (const [svg, v] of this.views) {
      if (!svg.isConnected) { this.views.delete(svg); continue; }
      v.dots.forEach((d, i) => d && d.setAttribute("visibility", (shown.lit >> i) & 1 ? "visible" : "hidden"));
      if (v.text) v.text.textContent = shown.text;
      shown.values.forEach((t, i) => { if (v.values[i]) v.values[i].textContent = t; });
      v.titles.forEach((n, i) => { n.textContent = (this.machine.controls?.[i] ?? "").toLowerCase(); });
    }
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); this.views.clear(); }
}

export class FakeLive {
  constructor(owners, state, { header = true } = {}) {
    this.owners = owners; this.state = state; this.header = header; this.views = new Map(); this.running = true; this.t0 = performance.now();
    const loop = () => { if (!this.running) return; this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  attach(svg) {
    const els = [svg, ...svg.querySelectorAll("*")];
    const LEAF = /^(path|rect|circle|ellipse|polygon|polyline|line|text)$/;
    const parts = [[], [], [], []], glow = [[], [], [], []], values = [null, null, null, null];
    this.owners.forEach((o, i) => {
      const el = els[i];
      if (!el || !LEAF.test(el.localName)) return;
      let box; try { box = el.getBBox(); } catch { return; }
      if (this.header && box.y + box.height <= 24) {
        if (el.localName === "text" && /^\s*-?\d/.test(el.textContent) && box.width > 0) values[Math.min(3, Math.floor((box.x + box.width / 2) / 120))] ??= el;
        return;
      }
      if (o.knob == null || o.locked) return;
      if (box.width * box.height > 480 * 220 * 0.08 || box.width > 150 || box.height > 150) { glow[o.knob].push(el); return; }
      el.style.transformBox = "fill-box"; el.style.transformOrigin = "center";
      parts[o.knob].push(el);
    });
    this.views.set(svg, { parts, glow, values });
    return new Map();
  }
  detach(svg) { this.views.delete(svg); }
  tick() {
    const st = this.state, t = (performance.now() - this.t0) / 1000, base = st.shift ? 4 : 0;
    for (const [svg, v] of this.views) {
      if (!svg.isConnected) { this.views.delete(svg); continue; }
      for (let k = 0; k < 4; k++) {
        const x = (st.params[base + k] ?? 0) / 0x7fffffff;
        const shiver = st.note ? Math.sin(t * 18 + k) * 0.04 : 0;
        const s = 0.88 + 0.24 * x + shiver, dx = (x - 0.5) * 6;
        for (const el of v.parts[k]) el.style.transform = `translateX(${dx.toFixed(2)}px) scale(${s.toFixed(3)})`;
        for (const el of v.glow[k]) el.style.opacity = (0.55 + 0.45 * x + (st.note ? 0.05 : 0)).toFixed(3);
        if (v.values[k]) v.values[k].textContent = String(Math.round(x * 100));
      }
    }
  }
  stop() {
    this.running = false; cancelAnimationFrame(this.raf);
    for (const [, v] of this.views) for (const p of v.parts) for (const el of p) el.style.transform = "";
    for (const [, v] of this.views) for (const p of v.glow) for (const el of p) el.style.opacity = "";
    this.views.clear();
  }
}

export class RigLive {
  constructor(engine, rigs, state) {
    this.engine = engine; this.rigs = rigs; this.state = state; this.views = new Map(); this.running = true;
    this.t0 = performance.now(); this.level = 0.05; this.lastNote = 0; this.jabAt = -10;
    const loop = () => { if (!this.running) return; this.tick(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  attach(svg) {
    const parts = this.rigs.map((rig) => rig.ids.map((i) => svg.querySelector(`#${this.engine}_node_${i}`)).filter(Boolean).map((el) => {
      const m = el.transform?.baseVal?.consolidate?.()?.matrix;
      el.style.transformBox = "view-box"; el.style.transformOrigin = "0 0";
      let box = null; try { box = el.getBBox(); } catch {}
      const M = m ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, at = (x, y) => [M.a * x + M.c * y + M.e, M.b * x + M.d * y + M.f];
      const corners = box ? [at(box.x, box.y), at(box.x + box.width, box.y), at(box.x, box.y + box.height), at(box.x + box.width, box.y + box.height)] : [[0, 0]];
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
      const drawn = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      return { el, own: m ? `matrix(${m.a},${m.b},${m.c},${m.d},${m.e},${m.f})` : "", drawn, x: (drawn.x0 + drawn.x1) / 2, y: (drawn.y0 + drawn.y1) / 2 };
    }));
    this.pivots = parts.map((list, r) => {
      const [fx, fy] = this.rigs[r].pivot ?? [0.5, 0.5];
      if (!list.length) return [0, 0];
      const x0 = Math.min(...list.map((p) => p.drawn.x0)), y0 = Math.min(...list.map((p) => p.drawn.y0));
      const x1 = Math.max(...list.map((p) => p.drawn.x1)), y1 = Math.max(...list.map((p) => p.drawn.y1));
      return [x0 + fx * (x1 - x0), y0 + fy * (y1 - y0)];
    });
    this.views.set(svg, parts);
    return new Map();
  }
  detach(svg) { this.views.delete(svg); }
  tick() {
    const st = this.state, t = (performance.now() - this.t0) / 1000, knob = (k) => (st.params[k] ?? 0) / 0x7fffffff;
    if (st.note && !this.lastNote) this.jabAt = t;
    this.lastNote = st.note;
    this.level += ((st.note ? 0.7 + 0.25 * Math.abs(Math.sin(t * 7.3)) : 0.05) - this.level) * (st.note ? 0.25 : 0.06);
    for (const [svg, parts] of this.views) {
      if (!svg.isConnected) { this.views.delete(svg); continue; }
      this.rigs.forEach((rig, r) => {
        const list = parts[r];
        if (!list.length) return;
        const x = rig.knob != null ? knob(rig.knob) : 0;
        const about = (px, py, inner) => `translate(${px}px,${py}px) ${inner} translate(${-px}px,${-py}px)`;
        if (rig.kind === "fill" || rig.kind === "meter") {
          const order = rig.kind === "meter" ? [...list].sort((a, b) => (rig.across ? a.x - b.x : b.y - a.y)) : list;
          const share = rig.kind === "fill" ? x : Math.min(1, this.level * (0.45 + 0.75 * x));
          const lit = Math.round(share * order.length);
          order.forEach((p, i) => { p.el.style.visibility = i < lit ? "" : "hidden"; });
          return;
        }
        if (rig.kind === "flicker") { list.forEach((p, i) => { p.el.style.visibility = st.note && Math.sin(t * 23 + i * 2.1) < -0.2 ? "hidden" : ""; }); return; }
        let inner = "";
        const [px, py] = this.pivots[r], more = st.note ? 1.8 : 1;
        if (rig.kind === "sway") inner = about(px, py, `rotate(${(rig.deg * more * Math.sin(t * 2 * Math.PI * rig.hz)).toFixed(3)}deg)`);
        else if (rig.kind === "bob") inner = `translate(0px,${(rig.dy * more * Math.sin(t * 2 * Math.PI * rig.hz)).toFixed(2)}px)`;
        else if (rig.kind === "grow") {
          const s = rig.from + (rig.to - rig.from) * x;
          inner = about(px, py, rig.axis === "x" ? `scale(${s.toFixed(3)},1)` : `scale(${s.toFixed(3)})`);
        } else if (rig.kind === "scroll") inner = `translate(${(-((t * (8 + 40 * x)) % rig.span)).toFixed(2)}px,0px)`;
        else if (rig.kind === "jab") {
          const since = t - this.jabAt, push = since < 0.35 ? Math.sin((since / 0.35) * Math.PI) * (0.6 + 0.8 * x) : 0;
          inner = `translate(${(rig.dx * push).toFixed(2)}px,${(-1.5 * push).toFixed(2)}px)`;
        }
        if (rig.kind === "ripple") {
          list.forEach((p, i) => {
            const f = ((t * (0.15 + 0.6 * x) + i / list.length) % 1);
            p.el.style.transform = `${about(p.x, p.y, `scale(${(0.85 + 0.3 * f).toFixed(3)})`)} ${p.own}`;
          });
          return;
        }
        for (const p of list) p.el.style.transform = `${inner} ${p.own}`;
      });
    }
  }
  stop() {
    this.running = false; cancelAnimationFrame(this.raf);
    for (const [, parts] of this.views) for (const list of parts) for (const p of list) { p.el.style.transform = ""; p.el.style.visibility = ""; }
    this.views.clear();
  }
}

export function states(machine, module, text, template) {
  const MAX = 0x7fffffff, base = Object.assign(Array(8).fill(0x3fffffff), machine.preview.defaults ?? []);
  const sets = [[base, 0], [base, 1]];
  for (let k = 0; k < 4; k++) for (const v of [0, MAX]) { const p = [...base]; p[k] = v; sets.push([p, 0]); }
  return sets.map(([p, n]) => snapshot(machine, module, text, template, 6, p, n));
}
