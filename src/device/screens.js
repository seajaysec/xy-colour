import * as Kit from "../app/kit.js";
import { draw, groundOf } from "../app/draw.js";
import { Live, DotLive, FakeLive } from "../app/live.js";
import { recolourMachine } from "../engine/machine.js";
import { recolourFieldEngine } from "../engine/fieldengines.js";
import { recolourStock, knowPaints } from "../engine/theme.js";
import { undoThemePaints, SKIP, OWN_ALL, shape, sameShape } from "../engine/stockmap.js";
import { stockOwnership } from "../engine/ownership.js";
import { repaint } from "../engine/onboard.js";
import { tintColor } from "../engine/grey.js";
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
export function painted(name, theme) {
  const key = name + "\u0000" + JSON.stringify([theme.id, theme.knobs, theme.ramp, theme.overrides, theme.swaps?.[name], theme.swatches]);
  if (painted_.has(key)) return painted_.get(key);
  const src = sourceOf(name), m = machineOf(name), ctx = { tags: held.tags };
  let out = src;
  try {
    if (theme.base === "stock") out = src;
    else if (m) out = recolourMachine(name, src, m, Kit.probedNow(m), theme, ctx);
    else if (isField(name)) out = recolourFieldEngine(name, src, theme, ctx);
    else if (held.painted[name]?.theme && theme.knobs) out = repaint(name, held.xy.get(name), held.painted[name].theme, theme, ctx);
    else out = recolourStock(name, src, theme, ctx);
    const swaps = theme.swaps?.[name];
    if (swaps) out = out.replace(/#[0-9A-Fa-f]{6}\b/g, (c) => swaps[c.toUpperCase()] ?? c);
  } catch (e) { console.warn(name, e.message); }
  if (painted_.size > 200) painted_.clear();
  painted_.set(key, out);
  return out;
}
export async function ready(name) {
  const m = machineOf(name);
  if (!m?.preview?.wasm) return;
  if (!m.preview.dot) await Kit.probed(m);
  if (!modules.has(name)) modules.set(name, await compile(m));
}

export class View {
  constructor(host, state) { this.host = host; this.stateOf = state; host.hidden = true; }
  hide() { if (this.host.hidden) return; this.host.hidden = true; this.live?.stop(); this.live = null; this.name = this.text = null; }
  show(name, theme, [x, y, w]) {
    const st = this.host.style;
    Object.assign(st, { left: `${x / 4.8}%`, top: `${y / 2.22}%`, width: `${w / 4.8}%`, height: `${(w * 220) / 480 / 2.22}%` });
    this.host.hidden = false;
    this.want = [name, theme];
    if (this.name === name) { this.paint(name, theme); return; }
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
  paint(name, theme) {
    if (!this.live && !this.text && machineOf(name)?.preview?.wasm && !modules.has(name)) return;
    const text = painted(name, theme);
    if (text === this.text) return;
    if (this.svg) this.live?.detach(this.svg);
    this.text = text; this.svg = draw(this.host, text, groundOf(theme)); this.host.style.background = groundOf(theme);
    try { this.live?.attach(this.svg, text); this.live?.tick(); } catch (e) { console.warn(name, e.message); this.live = null; }
  }
  tick() { try { this.live?.tick(); } catch { this.live = null; } }
}
export const startState = (m) => ({ params: Object.assign(Array(8).fill(HALF), m?.preview?.defaults ?? []), shift: 0, note: 0 });
