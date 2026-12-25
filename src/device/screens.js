import * as Kit from "../app/kit.js";
import { draw, groundOf } from "../app/draw.js";
import { Live, DotLive, FakeLive, snapshot } from "../app/live.js";
import { recolourMachine } from "../engine/machine.js";
import { recolourFieldEngine } from "../engine/fieldengines.js";
import { recolourStock, knowPaints } from "../engine/theme.js";
import { undoThemePaints, SKIP, OWN_ALL, shape, sameShape } from "../engine/stockmap.js";
import { stockOwnership } from "../engine/ownership.js";
import { repaint } from "../engine/onboard.js";
import { tintColor, tintGreys } from "../engine/grey.js";
import { compile } from "../engine/probe.js";
import STOCK_NAMES from "../../vendor/open-xy/stock-display.json";

const STOCK = new Set(STOCK_NAMES), HALF = 0x3fffffff;
export const held = { kit: null, xy: new Map(), painted: {}, tags: {} };

export function takeKit(kit) { kit.byFile = new Map(kit.machines.filter((m) => m.artwork).map((m) => [m.id + ".svg", m])); held.kit = kit; }
export function takeXY(files, painted = {}) {
  held.xy = new Map(Object.entries(files)); held.painted = painted; painted_.clear(); sources.clear();
  knowPaints([...new Map(Object.values(painted).map((p) => [JSON.stringify(p), p])).values()].map((p) => p.theme ?? { tint: (level) => tintColor(p.tint, level) }));
}
const machineOf = (name) => held.kit?.byFile.get(name) ?? null;
export const titleOf = (name) => machineOf(name)?.name ?? name.replace(/\.svg$/, "").replace(/^field(?=.)/, "field ").replace(/_/g, " ");
export const has = (name) => !!name && (!!machineOf(name) || held.xy.has(name));
const isStock = (n) => STOCK.has(n) && !SKIP.test(n);
const isField = (n) => n.startsWith("field") && n.endsWith(".svg") && !STOCK.has(n) && !machineOf(n);
export function listed() {
  const by = (a, b) => titleOf(a).localeCompare(titleOf(b));
  const own = [...held.xy.keys()].filter((n) => isStock(n) || isField(n)).sort(by);
  return [["From your XY", own], ["Machines", [...(held.kit?.byFile.keys() ?? [])].sort(by)]].filter(([, l]) => l.length);
}

const sources = new Map(), painted_ = new Map(), modules = new Map();
function sourceOf(name) {
  if (!sources.has(name)) {
    const m = machineOf(name), dev = held.xy.get(name);
    const own = m && Kit.composed(held.kit, m);
    sources.set(name, dev && !(own && sameShape(shape(own), shape(dev))) ? undoThemePaints(dev) : own);
  }
  return sources.get(name);
}
const MULTI = { look: "multi" };
export function painted(name, theme, look = MULTI) {
  const key = name + "\u0000" + JSON.stringify([look, theme.id, !!Kit.probedNow(machineOf(name)), theme.knobs, theme.ramp, theme.overrides, theme.swaps?.[name], theme.swatches]);
  if (painted_.has(key)) return painted_.get(key);
  const src = sourceOf(name), m = machineOf(name), ctx = { tags: held.tags };
  let out = src;
  try {
    if (look.look === "tint") out = tintGreys(src, look.tint);
    else if (look.look === "original" || theme.base === "stock") out = src;
    else if (m) out = recolourMachine(name, src, m, Kit.probedNow(m), theme, ctx);
    else if (isField(name)) out = recolourFieldEngine(name, src, theme, ctx);
    else if (held.painted[name]?.theme && theme.knobs) out = repaint(name, held.xy.get(name), held.painted[name].theme, theme, ctx);
    else out = recolourStock(name, src, theme, ctx);
    const swaps = look.look === "multi" ? theme.swaps?.[name] : null;
    if (swaps) out = out.replace(/#[0-9A-Fa-f]{6}\b/g, (c) => swaps[c.toUpperCase()] ?? c);
  } catch (e) { console.warn(name, e.message); }
  if (painted_.size > 200) painted_.clear();
  painted_.set(key, out);
  return out;
}
let told = () => {};
export const onReady = (fn) => { told = fn; };
export async function ready(name) {
  const m = machineOf(name);
  if (!m?.preview?.wasm) return;
  if (!m.preview.dot) await Kit.probed(m);
  if (!modules.has(name)) { modules.set(name, await compile(m)); told(); }
}

const behind = (theme, look) => (look.look === "tint" ? tintColor(look.tint, 0) : look.look === "original" ? "#000000" : groundOf(theme));
const place = (host, [x, y, w]) => { Object.assign(host.style, { left: `${x / 4.8}%`, top: `${y / 2.22}%`, width: `${w / 4.8}%`, height: `${(w * 220) / 480 / 2.22}%` }); host.hidden = false; };

const asked = []; let busy = false;
async function makeReady() {
  if (busy) return;
  busy = true;
  while (asked.length) { const { name, then } = asked.pop(); if (!modules.has(name)) await ready(name).catch(() => {}); then(); await new Promise((r) => setTimeout(r)); }
  busy = false;
}
const stills = new Map();
export class Tile {
  constructor(host) { this.host = host; host.hidden = true; }
  hide() { this.host.hidden = true; this.text = this.name = null; }
  show(name, theme, look, at) {
    place(this.host, at); this.want = [name, theme, look];
    if (this.name !== name) { this.name = name; this.host.shadowRoot?.replaceChildren(); this.text = null;
      if (machineOf(name)?.preview?.wasm && !modules.has(name)) { asked.push({ name, then: () => { if (this.name === name && !this.host.hidden) this.paint(...this.want); } }); makeReady(); } }
    this.paint(name, theme, look);
  }
  paint(name, theme, look) {
    const m = machineOf(name), module = modules.get(name);
    if (m?.preview?.wasm && !module) return;
    let text = painted(name, theme, look);
    if (text === this.text) return;
    this.text = text;
    if (module && !m.preview.dot) {
      if (!stills.has(text)) { if (stills.size > 150) stills.clear(); try { stills.set(text, snapshot(m, module, text, held.kit.screenTemplate)); } catch { stills.set(text, text); } }
      text = stills.get(text);
    }
    draw(this.host, text, behind(theme, look)); this.host.style.background = behind(theme, look);
  }
}

export class View {
  constructor(host, state) { this.host = host; this.stateOf = state; host.hidden = true; }
  hide() { if (this.host.hidden) return; this.host.hidden = true; this.live?.stop(); this.live = null; this.name = this.text = null; }
  show(name, theme, look, at) {
    place(this.host, at);
    this.want = [name, theme, look];
    if (this.name === name) { this.paint(name, theme, look); return; }
    this.host.shadowRoot?.replaceChildren();
    this.live?.stop(); this.live = null; this.name = name; this.text = null;
    ready(name).catch((e) => console.warn(name, e.message)).then(() => {
      if (this.name !== name || this.text) return;
      const m = machineOf(name), module = modules.get(name), state = this.stateOf(name, m);
      try {
        if (module) this.live = m.preview.dot ? new DotLive(m, module, state, { driven: true }) : new Live(m, module, held.kit.screenTemplate, state, { driven: true });
        else if (isStock(name)) this.live = new FakeLive(stockOwnership(name, sourceOf(name), OWN_ALL).map((e) => ({ ...e, knob: e.fill ?? e.stroke })), state, { driven: true });
      } catch (e) { console.warn(name, e.message); }
      this.paint(...this.want);
    });
  }
  paint(name, theme, look) {
    if (!this.live && !this.text && machineOf(name)?.preview?.wasm && !modules.has(name)) return;
    const text = painted(name, theme, look);
    if (text === this.text) return;
    if (this.svg) this.live?.detach(this.svg);
    this.text = text; this.svg = draw(this.host, text, behind(theme, look)); this.host.style.background = behind(theme, look);
    try { this.live?.attach(this.svg, text); this.live?.tick(); } catch (e) { console.warn(name, e.message); this.live = null; }
  }
  tick() { try { this.live?.tick(); } catch { this.live = null; } }
}
export const startState = (m) => ({ params: Object.assign(Array(8).fill(HALF), m?.preview?.defaults ?? []), shift: 0, note: 0 });
