import { PRESETS, currentId } from "../presets/index.js";
import { recolourStock, deriveRoles, neutral, cleanTheme, cleanTags, cleanOverride } from "../engine/theme.js";
import { universal, SKIP, classicTable, OWN_ALL, shape, sameShape } from "../engine/stockmap.js";
import { fieldColours, fieldFamilies } from "../engine/field.js";
import FIELD_ENGINES from "../../vendor/open-xy/field-engines.json";
import { stockOwnership, ownerOf } from "../engine/ownership.js";
import { elements, keyOf, find, checkStrict, attr } from "../engine/svgdoc.js";
import { contrast, lightness, oklab, isGreyish, hex, mix } from "../engine/colour.js";
import { recolourMachine, machineOwnership } from "../engine/machine.js";
import { recolourFieldEngine, fieldEngineOwnership, withFieldColours } from "../engine/fieldengines.js";
import { meadowPort } from "../engine/related.js";
import { compile } from "../engine/probe.js";
import STOCK_NAMES from "../../vendor/open-xy/stock-display.json";
import MACHINES from "../../vendor/open-xy/machines.json";
import * as store from "./store.js";
import { zip, download } from "./zip.js";
import * as device from "./device.js";
import * as Kit from "./kit.js";
import { Live, DotLive, FakeLive, RigLive, snapshot, states } from "./live.js";
import { fieldRecipes, FIELD_RIGS, FIELD_CONTROLS } from "../engine/field-motion.js";
import { MotionPlayer } from "../engine/fieldmotion.js";
import { loadPicture, themeFromPicture } from "./picture.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const STOCK = new Set(STOCK_NAMES);
const MACHINE = new Map(MACHINES.map((m) => [m.id + ".svg", m]));
const dec = new TextDecoder(), enc = new TextEncoder();
const MAX = 0x7fffffff;
const XY_GREYS = ["#191919", "#4B4B4B", "#7D7D7D", "#CDCDCD"];

const S = {
  xy: new Map(),
  device: new Map(),
  themes: [],
  global: "palette-tide",
  picks: {},
  tags: {},
  screen: null, selected: null,
  kit: null,
  chosen: new Set(),
  scope: "all", filter: "all", search: "", show: "xy",
  collapsed: new Set(),
};
const connected = () => S.xy.size > 0;
let kitFailed = false;
let heldUntil = 0;
const status = (t, { hold = false } = {}) => { $("status").textContent = t; if (hold) heldUntil = Date.now() + 8000; };
const save = async () => { record(); await store.put("themes", S.themes); await store.put("global", S.global); await store.put("picks", S.picks); await store.put("tags", S.tags); };

const steps = { past: [], future: [], now: null, at: 0 };
const stateNow = () => JSON.stringify({ themes: S.themes, global: S.global, picks: S.picks, tags: S.tags });
function record() {
  const s = stateNow();
  if (steps.now === null) { steps.now = s; return; }
  if (s === steps.now) return;
  const merge = Date.now() - steps.at < 500 && steps.past.length;
  if (!merge) { steps.past.push(steps.now); if (steps.past.length > 100) steps.past.shift(); }
  steps.now = s; steps.at = Date.now(); steps.future = [];
  drawUndo();
}
function stepTo(s) {
  const d = JSON.parse(s);
  S.themes = d.themes; S.global = d.global; S.picks = d.picks; S.tags = d.tags;
  steps.now = s; steps.at = 0; cache.clear();
  store.put("themes", S.themes); store.put("global", S.global); store.put("picks", S.picks); store.put("tags", S.tags);
  refresh(); drawUndo();
}
function undo() { if (!steps.past.length) return; steps.future.push(steps.now); stepTo(steps.past.pop()); status("Undone."); }
function redo() { if (!steps.future.length) return; steps.past.push(steps.now); stepTo(steps.future.pop()); status("Redone."); }
function drawUndo() { $("undo").disabled = !steps.past.length; $("redo").disabled = !steps.future.length; }
$("undo").onclick = undo; $("redo").onclick = redo;
document.addEventListener("keydown", (e) => {
  if (e.target.closest?.("input[type=text], input:not([type]), textarea, [contenteditable]")) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
});

const machineOf = (name) => S.kit?.byFile.get(name) ?? null;
const template = () => S.kit?.screenTemplate ?? '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const kindOf = (name) => STOCK.has(name) ? "stock" : name.startsWith("field") && !MACHINE.has(name) ? "meadow" : (MACHINE.has(name) || machineOf(name)) ? "machine" : "other";
const themeable = (name) => name.endsWith(".svg") && ((kindOf(name) === "stock" && !SKIP.test(name)) || kindOf(name) === "machine" || (kindOf(name) === "meadow" && S.xy.has(name)));
const cleanCache = new Map();
function cleanMachine(name) {
  const m = machineOf(name), dev = S.xy.get(name);
  if (!m || !dev) return null;
  const key = name + "\u0000" + dev.length;
  if (!cleanCache.has(key)) {
    const own = Kit.composed(S.kit, m);
    cleanCache.set(key, own === dev ? null : sameShape(shape(own), shape(dev)) ? own : null);
  }
  return cleanCache.get(key);
}
const srcOf = (name) => cleanMachine(name) ?? S.xy.get(name) ?? (machineOf(name) ? Kit.composed(S.kit, machineOf(name)) : null);
const recolouredOnXY = () => new Map([...S.xy.keys()].flatMap((n) => { const c = cleanMachine(n); return c ? [[n, c]] : []; }));
const FIELD_TITLES = new Map(FIELD_ENGINES.map((e) => [e.id + ".svg", e.title]));
const fieldEngineName = (n) => FIELD_TITLES.get(n) ?? "Field " + n.replace(/^field/, "").replace(/\.svg$/, "");
const titleOf = (name) => machineOf(name)?.name ?? (kindOf(name) === "meadow" ? fieldEngineName(name) : name.replace(/\.svg$/, "").replace(/_/g, " "));
const kindLabel = (name) => {
  const k = kindOf(name), m = machineOf(name);
  if (k === "stock") return "XY screen";
  if (k === "meadow") return "OP-1 Field engine";
  return (m?.kind ?? "machine") + (connected() ? (S.xy.has(name) ? " · on your XY" : " · not on your XY") : "");
};
const XY_GROUPS = [
  ["XY instruments", "instruments", /^(dbox|dbox_t2|dissolve|drum2|ep|fmstrings2?|hardsync|organ|prism|sampler|sample_editor|sample_slicer|wavetable|generic_synth|filter)\.svg$/],
  ["XY effects", "effects", /^(delay|eq|fx_filter|fx_send|generic_fx2?|master_dist|reverb|magic)\.svg$/],
  ["XY envelopes and LFOs", "envelopes and LFOs", /^(adsr|auxlfo|duallfo|dynaenv|rndlfo|reroutelfo|sidechainlfo|singlelfo|lfo_popup)\.svg$/],
  ["XY sequencing and play", "sequencing and play screens", /^(arpeggio|chord|hold|octave|pattern|pitchbend|playmode|songmode|tempo|tape|punch_popup|step_popup|seq_popup|tbuttons|tuning_editor|clock|slinky)\.svg$/],
  ["XY menus and system", "menus and system screens", /./],
];
function screens() {
  const byTitle = (a, b) => titleOf(a).localeCompare(titleOf(b));
  const onlyXY = connected() && S.show !== "all";
  const kit = S.kit ? [...S.kit.byFile.entries()].filter(([f]) => !onlyXY || S.xy.has(f)) : [];
  const of = (test) => kit.filter(([, m]) => test(m)).map(([f]) => f).sort(byTitle);
  const out = [
    { key: "base", label: "open-xy base", names: of((m) => m.origin === "official") },
    { key: "instruments", label: "Community instruments", names: of((m) => m.origin !== "official" && ["synth", "drum", "sample"].includes(m.kind)) },
    { key: "effects", label: "Community effects", names: of((m) => m.origin !== "official" && m.kind === "effect") },
    { key: "players", label: "Community players", names: of((m) => m.origin !== "official" && m.kind === "player") },
  ];
  const known = new Set(kit.map(([f]) => f));
  const own = [...S.xy.keys()].filter(themeable);
  const other = own.filter((n) => kindOf(n) === "machine" && !known.has(n)).sort(byTitle);
  if (other.length) out.push({ key: "other", label: "Other machines on your XY", names: other });
  const stock = own.filter((n) => kindOf(n) === "stock");
  const placed = new Set();
  for (const [label, what, re] of XY_GROUPS) {
    const names = stock.filter((n) => !placed.has(n) && re.test(n)).sort(byTitle);
    names.forEach((n) => placed.add(n));
    out.push({ key: "xy-" + what, label, what, names, stub: !connected() && "xy" });
  }
  const field = own.filter((n) => kindOf(n) === "meadow").sort(byTitle);
  if (field.length) out.push({ key: "field", label: "OP-1 Field engines", names: field });
  return onlyXY ? out.filter((g) => g.names.length) : out;
}
const listed = () => screens().flatMap((g) => g.names);
const hasFieldEngines = () => [...S.xy.keys()].some((n) => kindOf(n) === "meadow");
let recipesNow = null;
function fieldMachine(name) {
  const id = name.replace(/\.svg$/, ""), r = kindOf(name) === "meadow" && recipesNow?.[id];
  return r ? { id, name: titleOf(name), preview: { graphics: r.graphics, defaults: r.defaults, motion: r } } : null;
}
function loadFieldMotion() {
  if (recipesNow || !hasFieldEngines()) return;
  fieldRecipes().then((r) => { recipesNow = r; if (S.screen && kindOf(S.screen) === "meadow") drawStage(); }).catch((e) => console.warn("Field motion:", e.message));
}

const portThemes = new Map();
const allThemes = () => [...portThemes.values(), ...S.themes, ...PRESETS];
const themeById = (id) => allThemes().find((t) => t.id === currentId(id)) ?? PRESETS[0];
function codeDrawnOf(name) {
  const g = kindOf(name) === "meadow" && fieldMachine(name)?.preview?.graphics;
  return g?.rgba ? new Set(g.nodes) : null;
}
function themeFor(name) {
  const base = themeById(S.global), here = base.screens?.[name];
  if (!here) return base;
  return { ...base, knobs: here.knobs ?? base.knobs, ...("ramp" in here ? { ramp: here.ramp } : {}) };
}
const MEADOW_FAMILIES = () => [["#0D1B25", "#2A4160", "#3A5E85", "#4B7CA7", "#CFE0F2"], ["#2B241F", "#5A4127", "#8C673E", "#AF8B5B", "#F0DFC4"], ["#1D242A", "#363C41", "#8A8E82", "#CED1C3", "#F4F5EE"], ["#321B28", "#9D160F", "#E72A19", "#FF5A3A", "#FFD6C8"]];
function familiesOf(t) {
  if (t.knobs) return t.knobs;
  if (t.base !== "field") return MEADOW_FAMILIES();
  const fams = fieldFamilies();
  if (!t.classic) return fams;
  const twin = classicTable();
  return fams.map((f) => f.map((c) => twin[c.toUpperCase()] ?? c));
}
const newId = (() => { let n = 0; return () => "mine-" + Date.now().toString(36) + (n++).toString(36); })();

function editable() {
  const t = themeById(S.global);
  if (t.user && !t.port) return t;
  const copy = { id: newId(), user: true, group: "Mine", name: t.port ? `${titleOf(S.screen)} · Meadow` : t.name + "*",
                 ramp: t.knobs ? structuredClone(t.ramp) : { bg: "#000000", mid: null, fg: "#CED1C3" },
                 knobs: structuredClone(familiesOf(t)), overrides: structuredClone(t.overrides ?? {}),
                 ...(t.swatches ? { swatches: { ...t.swatches } } : {}), ...(t.screens ? { screens: structuredClone(t.screens) } : {}) };
  S.themes.unshift(copy);
  S.global = copy.id; S.picks = {};
  if (t.port) portThemes.delete(t.machine);
  askName(copy, t.name);
  return copy;
}
function editHere() {
  const e = editable(); e.screens ??= {};
  return (e.screens[S.screen] ??= { knobs: structuredClone(familiesOf(e)) });
}
const rampHere = () => { const h = editHere(), base = editable(); if (!("ramp" in h)) h.ramp = structuredClone(base.ramp ?? { bg: "#000000", mid: null, fg: "#CED1C3" }); h.ramp ??= { bg: "#000000", mid: null, fg: "#CED1C3" }; return h.ramp; };
function offerSwap(was, now) {
  was = was.toUpperCase(); now = now.toUpperCase();
  const e = themeById(S.global);
  const where = (o) => [...(o.knobs ?? []).flat(), ...(o.ramp ? [o.ramp.bg, o.ramp.mid, o.ramp.fg] : [])].filter((c) => c?.toUpperCase() === was).length;
  const n = where(e) + Object.values(e.screens ?? {}).reduce((s, h) => s + where(h), 0);
  const bar = $("swap-bar");
  if (was === now || !n) { bar.hidden = true; return; }
  bar.hidden = false;
  $("swap-text").replaceChildren(el("span", { className: "chipc", style: `background:${was}` }), ` ${was} is in ${n} more place${n > 1 ? "s" : ""}. `);
  $("swap-go").textContent = `Change those to ${now} too`;
  $("swap-go").onclick = () => {
    const ed = editable();
    const swap = (o) => { if (o.knobs) o.knobs = o.knobs.map((f) => f.map((c) => (c.toUpperCase() === was ? now : c))); if (o.ramp) for (const r of ["bg", "mid", "fg"]) if (o.ramp[r]?.toUpperCase() === was) o.ramp[r] = now; };
    swap(ed); for (const h of Object.values(ed.screens ?? {})) swap(h);
    bar.hidden = true; status(`${was} is now ${now} everywhere in ${ed.name}.`); changed();
  };
}

function drawSpread() {
  const base = S.screen && themeById(S.global), here = base?.screens?.[S.screen];
  if (!here) { $("spread-bar").hidden = true; return; }
  $("spread-bar").hidden = false;
  $("spread-text").textContent = `${titleOf(S.screen)} has its own colours.`;
  $("spread-go").textContent = "Use on every screen";
  $("spread-go").onclick = () => {
    const e = editable(), h = e.screens[S.screen];
    if (h.knobs) e.knobs = h.knobs; if ("ramp" in h) e.ramp = h.ramp;
    delete e.screens[S.screen];
    status(`${e.name}: these colours on every screen.`); changed();
  };
  $("spread-back").onclick = () => { const e = editable(); delete e.screens[S.screen]; status(`${titleOf(S.screen)} back to the pack's colours.`); changed(); };
}
let naming = null;
function askName(t, from) {
  naming = t.id;
  const bar = $("name-bar"); bar.hidden = false;
  const input = $("name-input"); input.value = t.name.replace(/\*$/, "") + " (mine)";
  const done = (keep) => {
    const mine = S.themes.find((x) => x.id === naming);
    if (mine && keep && input.value.trim()) mine.name = input.value.trim().slice(0, 60);
    naming = null; bar.hidden = true; changed();
  };
  $("name-keep").onclick = () => done(true);
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
}
function focusName() { if (naming && !$("name-bar").hidden) { const i = $("name-input"); i.focus(); i.select(); } }
function keepPort(t) {
  const kept = { ...cleanTheme(t), id: newId(), user: true, group: "Mine", name: `${titleOf(S.screen)} · Meadow`, from: t.machine };
  S.themes.unshift(kept); portThemes.delete(t.machine);
  return kept.id;
}
function applyTheme(id) {
  const t = themeById(id);
  if (t.port) id = keepPort(t);
  const before = { global: S.global };
  S.global = id; S.picks = {};
  offerUndo(`${themeById(id).name} on every screen.`);
  changed();
}
const changed = () => { save(); refresh(); };
function offerUndo(text) {
  const b = el("button", { className: "btn small", textContent: "Undo" });
  b.onclick = () => undo();
  $("status").replaceChildren(text + " ", b);
  heldUntil = Date.now() + 8000;
}

const cache = new Map(), failed = new Set();
const fieldFamiliesNow = () => fieldColours();
const ctxFor = (name) => ({ tags: S.tags });
const usable = () => true;
function render(name, theme, quick = false) {
  const m = machineOf(name), probed = m ? Kit.probedNow(m) : null;
  const module = !quick && m && probed && m.preview?.wasm && !m.preview.dot ? compiled.get(m.id) : null;
  if (!quick && m && probed && m.preview?.wasm && !m.preview.dot && !module) moduleOf(m).then(() => { cache.clear(); if (S.screen === name) drawStage(); }).catch(() => {});
  const key = [name, JSON.stringify(theme), JSON.stringify(S.tags[name] ?? {}), probed ? 1 : 0, module ? 1 : 0].join("\u0000");
  if (cache.has(key)) return cache.get(key);
  const src = srcOf(name);
  let out = src;
  try {
    if (theme.base === "stock" || !usable(theme)) out = src;
    else if (kindOf(name) === "meadow") out = recolourFieldEngine(name, src, theme, ctxFor(name));
    else if (kindOf(name) === "machine") out = recolourMachine(name, src, m, probed, theme, { ...ctxFor(name), drawn: module ? (svg) => drawnStates(m, module, svg) : null });
    else out = recolourStock(name, src, theme, ctxFor(name));
    failed.delete(name + theme.id);
  } catch (e) { console.error(name, e); failed.add(name + theme.id); }
  if (cache.size > 800) cache.clear();
  cache.set(key, out);
  return out;
}

const SHADOW = `:host{display:block} svg{display:block;width:100%;height:auto;background:#000}
.xyc-pulse{animation:xyc .7s ease-in-out infinite alternate} @keyframes xyc{to{opacity:.12}}
.xyc-sel{outline:2px solid #d4ff3a;outline-offset:1px}`;
function draw(host, text) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement;
  for (const bad of svg.querySelectorAll("script, foreignObject, a, animate, animateTransform, animateMotion, set, image, style"))
    bad.replaceWith(doc.createElementNS("http://www.w3.org/2000/svg", "g"));
  for (const n of [svg, ...svg.querySelectorAll("*")])
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /script\s*:/i.test(a.value.replace(/[\s\0&#;]/g, "")) || (/href$/i.test(a.name) && !a.value.startsWith("#"))) n.removeAttribute(a.name);
  root.replaceChildren(el("style", { textContent: SHADOW }), document.importNode(svg, true));
  return root.querySelector("svg");
}
const modules = new Map(), snaps = new Map(), compiled = new Map();
const drawnCache = new Map();
function drawnStates(m, module, svg) {
  const key = m.id + "\u0000" + svg;
  if (!drawnCache.has(key)) { if (drawnCache.size > 60) drawnCache.clear(); drawnCache.set(key, states(m, module, svg, template())); }
  return drawnCache.get(key);
}
const moduleOf = (m) => { if (!modules.has(m.id)) modules.set(m.id, compile(m).then((x) => { compiled.set(m.id, x); return x; })); return modules.get(m.id); };
async function still(host, name, theme) {
  if (running.has(host)) return;
  const text = render(name, theme, true), m = machineOf(name);
  if (!m?.preview?.wasm || !Kit.probedNow(m)) return draw(host, text);
  try {
    if (!snaps.has(text)) { snaps.set(text, snapshot(m, await moduleOf(m), text, template())); if (snaps.size > 300) snaps.clear(); }
    if (running.has(host)) return;
    draw(host, snaps.get(text));
  } catch { draw(host, text); }
}
const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { lazy.unobserve(e.target); e.target._draw?.(); }
}, { rootMargin: "200px" });

const running = new Map();
const moving = new IntersectionObserver((entries) => {
  for (const e of entries) e.isIntersecting ? startThumb(e.target) : stopThumb(e.target);
}, { rootMargin: "0px" });
async function startThumb(pic) {
  const a = pic._anim; if (!a || running.has(pic) || running.size >= 40) return;
  const { name, theme } = a, m = machineOf(name), text = render(name, theme, true);
  const st = { params: Object.assign(Array(8).fill(0x3fffffff), m?.preview?.defaults ?? fieldMachine(name)?.preview?.defaults ?? []), shift: 0, note: 0 };
  const slot = { live: null, st, base: [...st.params], f: Math.floor(Math.random() * 400) };
  running.set(pic, slot);
  try {
    let live;
    const svg = draw(pic, text);
    if (m?.preview?.wasm && (m.preview.dot || Kit.probedNow(m))) {
      const module = await moduleOf(m);
      if (running.get(pic) !== slot) return;
      live = m.preview.dot ? new DotLive(m, module, st) : new Live(m, module, template(), st);
      live.attach(svg, text);
    } else if (fieldMachine(name)) {
      const fm = fieldMachine(name);
      live = new Live(fm, null, template(), st, { player: new MotionPlayer(fm.preview.motion, fm.preview.graphics) });
      live.attach(svg, text);
    } else if (kindOf(name) === "meadow" && FIELD_RIGS[name.replace(/\.svg$/, "")]) {
      live = new RigLive(name.replace(/\.svg$/, ""), FIELD_RIGS[name.replace(/\.svg$/, "")], st); live.attach(svg);
    } else {
      live = new FakeLive(ownershipFor(name, theme), st, { header: kindOf(name) !== "meadow" }); live.attach(svg);
    }
    live.running = false; cancelAnimationFrame(live.raf);
    slot.live = live;
    thumbTimer ??= setInterval(tickThumbs, 66);
  } catch (e) { console.warn("moving picture off:", name, e.message); running.delete(pic); still(pic, name, theme); }
}
function stopThumb(pic) { const s = running.get(pic); if (!s) return; running.delete(pic); s.live?.stop?.(); if (!running.size) { clearInterval(thumbTimer); thumbTimer = null; } }
let thumbTimer = null;
function tickThumbs() {
  for (const [pic, s] of running) {
    if (!pic.isConnected) { stopThumb(pic); continue; }
    if (!s.live) continue;
    s.f++;
    s.st.params = [...s.base];
    for (let k = 0; k < 4; k++) s.st.params[k] = Math.round(0x7fffffff * (0.5 - 0.5 * Math.cos((s.f / 90 + k / 4) * 2 * Math.PI)));
    const was = s.st.note; s.st.note = s.f % 30 < 12 ? 1 : 0;
    if (s.st.note && !was) s.st.serial = ((s.st.serial ?? 0) + 2) >>> 0;
    try { s.live.tick(); if (s.live.tick && s.live.views) s.live.tick(); } catch { stopThumb(pic); }
  }
}

let live = null, stageEls = [], stageOwn = [];
const knobState = new Map();
function ownershipFor(name, theme = themeFor(name)) {
  const src = srcOf(name);
  let own;
  if (kindOf(name) === "meadow") {
    const coloured = withFieldColours(name, src);
    own = fieldEngineOwnership(elements(coloured), coloured, fieldFamiliesNow(), codeDrawnOf(name));
  }
  else if (kindOf(name) === "machine") own = machineOwnership(src, machineOf(name), Kit.probedNow(machineOf(name)));
  else own = stockOwnership(name, src, theme.base === "field" ? undefined : OWN_ALL).map((e) => ({ ...e, knob: e.fill ?? e.stroke, kind: "stock" }));
  const tags = S.tags[name];
  if (tags) {
    const els = elements(src);
    for (const [key, t] of Object.entries(tags)) for (const tagged of find(els, key))
      for (const e of own) {
        let inside = e.index === tagged.index;
        for (let p = e.parent; !inside && p >= 0; p = own[p].parent) inside = p === tagged.index;
        if (inside) Object.assign(e, { knob: t.knob, tagged: true, fill: t.knob, stroke: null });
      }
  }
  return own;
}
function stateFor(name) {
  const m = machineOf(name) ?? fieldMachine(name);
  if (!knobState.has(name)) knobState.set(name, { params: Object.assign(Array(8).fill(0x3fffffff), m?.preview?.defaults ?? []), shift: 0, note: 0 });
  return knobState.get(name);
}
function drawStage({ panels = true } = {}) {
  live?.stop(); live = null;
  drawSpread();
  const name = S.screen;
  if (!name) {
    $("screen").replaceChildren(); $("screen-name").textContent = "No screens yet"; $("screen-kind").textContent = "";
    $("encoders").replaceChildren(); $("palette-editor").replaceChildren(); $("inspect").replaceChildren(); $("shift").hidden = $("note").hidden = true;
    return;
  }
  const theme = themeFor(name), text = render(name, theme);
  const svg = draw($("screen"), text);
  stageEls = [svg, ...svg.querySelectorAll("*")];
  stageOwn = ownershipFor(name, theme);
  $("screen-name").textContent = titleOf(name);
  $("screen-kind").textContent = kindLabel(name) + (failed.has(name + theme.id) ? " · could not recolour: shown as it is" : "");
  const m = machineOf(name);
  if (m?.preview?.wasm && !m.preview.dot && !Kit.probedNow(m)) Kit.probed(m).then(() => { if (S.screen === name) { cache.clear(); drawStage(); } }).catch(() => {});
  if (m?.preview?.wasm && (m.preview.dot || Kit.probedNow(m))) {
    moduleOf(m).then((module) => {
      if (S.screen !== name || stageEls[0] !== svg) return;
      try {
        live = m.preview.dot ? new DotLive(m, module, stateFor(name)) : new Live(m, module, template(), stateFor(name));
        const copyOf = live.attach(svg, text);
        stageEls = stageEls.map((n) => copyOf.get(n) ?? n);
        if (S.selected != null) stageEls[S.selected]?.classList.add("xyc-sel");
        drawEncoders(); redrawCardPreviews();
      } catch (e) { console.warn("live preview off:", e.message); }
    });
  }
  const fm = !m && fieldMachine(name), rigs = !m && kindOf(name) === "meadow" && FIELD_RIGS[name.replace(/\.svg$/, "")];
  if (fm) {
    try {
      live = new Live(fm, null, template(), stateFor(name), { player: new MotionPlayer(fm.preview.motion, fm.preview.graphics) });
      const copyOf = live.attach(svg, text);
      stageEls = stageEls.map((n) => copyOf.get(n) ?? n);
      live.approximate = true;
    } catch (e) { console.warn("Field motion off:", e.message); live = null; }
  } else if (rigs) { live = new RigLive(name.replace(/\.svg$/, ""), rigs, stateFor(name)); live.attach(svg); live.approximate = true; }
  if (!m?.preview?.wasm && !live) { live = new FakeLive(stageOwn, stateFor(name), { header: kindOf(name) !== "meadow" }); live.attach(svg); live.simulated = true; }
  if (S.selected != null) stageEls[S.selected]?.classList.add("xyc-sel");
  document.querySelector('.tab[data-tab="moving"]').hidden = kindOf(name) !== "stock";
  $("guess").hidden = !GUESSES[name];
  $("guess").classList.toggle("on", showGuess); $("guess").setAttribute("aria-pressed", String(showGuess));
  if (showGuess && GUESSES[name] && usable(theme) && theme.base !== "stock") drawGuess(svg, name, theme);
  drawEncoders();
  if (panels) { drawPalette(); drawMoving(); drawInspect(); showTab(tab); offerMeadowVersion(m); }
}
const GUESSES = { "sampler.svg": [28, 212], "sample_editor.svg": [40, 190], "sample_slicer.svg": [40, 190] };
let showGuess = false;
function drawGuess(svg, name, theme) {
  const [top, bottom] = GUESSES[name], mid = (top + bottom) / 2, amp = (bottom - top) * 0.42;
  const roles = deriveRoles(theme), sw = { ...roles.SWATCH, ...(roles.SWATCH_FOR["xy_palette.svg"] ?? {}) };
  let seed = 7, d = "";
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let x = 12; x <= 468; x += 2) {
    const env = Math.exp(-(((x - 60) / 140) ** 2)) * 0.9 + 0.25 * Math.exp(-(((x - 300) / 60) ** 2));
    const h = Math.max(1, amp * env * (0.35 + 0.65 * rnd()));
    d += `M${x} ${(mid - h).toFixed(1)}V${(mid + h).toFixed(1)}`;
  }
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  g.setAttribute("pointer-events", "none");
  g.innerHTML = `<path d="${d}" stroke="${sw.grey8}" stroke-width="1.2"/>` +
    `<rect x="12" y="${top}" width="2" height="${bottom - top}" fill="${sw.grey7}"><animate attributeName="x" from="12" to="466" dur="3s" repeatCount="indefinite"/></rect>` +
    `<text x="468" y="${bottom - 4}" text-anchor="end" font-size="9" fill="${sw.grey8}" opacity=".7">a guess</text>`;
  svg.append(g);
}
$("guess").onclick = () => { showGuess = !showGuess; drawStage(); };

function pulse(k, ids = null) {
  for (const n of stageEls) n.classList.remove("xyc-pulse");
  if (k == null && !ids) return;
  const want = ids && new Set(ids);
  stageOwn.forEach((e, i) => { if ((want ? want.has(e.id) : e.knob === k) && stageEls[i]) stageEls[i].classList.add("xyc-pulse"); });
}
$("screen").addEventListener("click", (ev) => {
  let i = -1;
  for (const n of ev.composedPath()) { i = stageEls.indexOf(n); if (i > 0) break; }
  S.selected = i > 0 ? i : null;
  for (const n of stageEls) n.classList.remove("xyc-sel");
  if (S.selected != null) stageEls[S.selected].classList.add("xyc-sel");
  drawInspect(); if (S.selected != null) showTab("part");
});

const phone = matchMedia("(max-width: 900px)");
const fitScreen = () => {
  const wrap = $("screen-wrap");
  const room = innerHeight - wrap.getBoundingClientRect().top - 8;
  const w = phone.matches ? Math.min(wrap.clientWidth, (Math.max(150, room) * 480) / 220) : Math.min(wrap.clientWidth, (wrap.clientHeight * 480) / 220, 960);
  $("screen").style.width = Math.max(phone.matches ? 0 : 240, Math.floor(w)) + "px";
};
new ResizeObserver(fitScreen).observe($("screen-wrap"));
function showPane(name) {
  document.body.dataset.pane = name;
  for (const b of document.querySelectorAll(".pane-tab")) b.classList.toggle("on", b.dataset.pane === name);
  if (name === "screen") requestAnimationFrame(fitScreen);
}
for (const b of document.querySelectorAll(".pane-tab")) b.onclick = () => showPane(b.dataset.pane);

function knobColours(t) {
  if (t.base === "stock") return XY_GREYS;
  return deriveRoles(t.knobs ? t : { ...t }).KNOB_ART;
}
function dialFace(colour, v) {
  const a = (-135 + v * 270) * Math.PI / 180, ink = contrast(colour, "#000") > 6 ? "#000" : "#fff";
  return `<circle cx="22" cy="22" r="19" fill="${colour}"/><circle cx="22" cy="22" r="19" fill="none" stroke="#0005" stroke-width="2"/>` +
    `<line x1="22" y1="22" x2="${(22 + 14 * Math.sin(a)).toFixed(2)}" y2="${(22 - 14 * Math.cos(a)).toFixed(2)}" stroke="${ink}" stroke-width="3.5" stroke-linecap="round"/>`;
}
function drawEncoders() {
  const host = $("encoders"), name = S.screen;
  host.replaceChildren();
  if (!name) return;
  const m = machineOf(name), st = live ? stateFor(name) : null, colours = knobColours(themeFor(name));
  $("shift").hidden = $("note").hidden = $("repeat").hidden = !st;
  if (st) { $("repeat").classList.toggle("on", arpOn); $("repeat").setAttribute("aria-pressed", String(arpOn));
            $("note").textContent = st.pitch ? `Play Note · ${NOTE_NAMES[st.pitch]}` : "Play Note"; }
  const k = kindOf(name), still = $("still-note");
  still.hidden = !!st && !live?.simulated && !live?.approximate;
  still.textContent = live?.simulated ? "Simulated." : live?.approximate ? "Approximate motion."
    : k === "stock" ? "Moves only on the XY."
    : k === "meadow" ? "Moves only on the XY."
    : !S.kit ? "Needs machine previews to play."
    : m && !m.preview?.wasm ? "Moves only on the XY."
    : "Loading…";
  if (st) { $("shift").classList.toggle("on", !!st.shift); $("shift").setAttribute("aria-pressed", String(!!st.shift)); }
  for (let k = 0; k < 4; k++) {
    const slot = (st?.shift ? 4 : 0) + k;
    const named = m?.controls ?? FIELD_CONTROLS[name.replace(/\.svg$/, "")];
    const word = named?.[slot] ? named[slot].toLowerCase() : `knob ${k + 1}`;
    const dial = el("div", { className: "dial" + (st ? "" : " off"), tabIndex: 0,
      title: st ? "Drag up or down, scroll, or use the arrow keys" : "Hover to see what this knob colours" });
    if (st) { dial.setAttribute("role", "slider"); dial.setAttribute("aria-label", word); dial.setAttribute("aria-valuemin", "0"); dial.setAttribute("aria-valuemax", "100"); }
    dial.style.setProperty("--k", colours[k]);
    const face = document.createElementNS("http://www.w3.org/2000/svg", "svg"); face.setAttribute("viewBox", "0 0 44 44");
    const value = () => (st ? st.params[slot] / MAX : 0.5);
    face.innerHTML = st ? dialFace(colours[k], value()) : `<circle cx="22" cy="22" r="17.5" fill="none" stroke="${colours[k]}" stroke-width="4"/>`;
    const val = st ? el("div", { className: "val", textContent: Math.round(value() * 100) }) : null;
    if (st) dial.setAttribute("aria-valuenow", String(Math.round(value() * 100)));
    dial.append(face, el("div", {}, el("div", { className: "word", textContent: word }), val));
    dial.addEventListener("pointerenter", () => pulse(k));
    dial.addEventListener("pointerleave", () => pulse(null));
    if (st) {
      const set = (x) => { st.params[slot] = Math.round(Math.max(0, Math.min(1, x)) * MAX); face.innerHTML = dialFace(colours[k], value()); val.textContent = Math.round(value() * 100); dial.setAttribute("aria-valuenow", val.textContent); };
      let y0 = null, v0 = 0;
      dial.addEventListener("pointerdown", (e) => { y0 = e.clientY; v0 = value(); dial.setPointerCapture(e.pointerId); });
      dial.addEventListener("pointermove", (e) => { if (y0 != null) set(v0 + (y0 - e.clientY) / 160); });
      dial.addEventListener("pointerup", () => { y0 = null; });
      dial.addEventListener("wheel", (e) => { e.preventDefault(); set(value() - Math.sign(e.deltaY) * 0.02); }, { passive: false });
      dial.addEventListener("keydown", (e) => { const d = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02 }[e.key]; if (d) { e.preventDefault(); set(value() + d); } });
    }
    host.append(dial);
  }
}
$("shift").addEventListener("click", () => { const st = stateFor(S.screen); st.shift = st.shift ? 0 : 1; drawEncoders(); });
const NOTES = [57, 60, 64, 60, 57, 60, 64, 67];
const NOTE_NAMES = { 57: "A3", 60: "C4", 64: "E4", 67: "G4" };
function noteOn(st, at = null) {
  st.step = at ?? ((st.step ?? -1) + 1) % NOTES.length;
  st.pitch = NOTES[st.step]; st.serial = ((st.serial ?? 0) + 2) >>> 0; st.note = 1;
  $("note").textContent = `Play Note · ${NOTE_NAMES[st.pitch]}`;
  sound.on(st.pitch);
}
function noteOff(st) { st.note = 0; sound.off(); }
const sound = (() => {
  let ctx = null, voice = null;
  const stop = (v, at) => { v.gain.gain.cancelScheduledValues(at); v.gain.gain.setTargetAtTime(0, at, 0.08); v.oscs.forEach((o) => o.stop(at + 0.6)); };
  return {
    on(midi) {
      ctx ??= new AudioContext();
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime, f = 440 * 2 ** ((midi - 69) / 12);
      if (voice) stop(voice, now);
      const gain = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(f * 6, now); lp.frequency.exponentialRampToValueAtTime(f * 2, now + 0.4);
      gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(0.18, now + 0.008); gain.gain.setTargetAtTime(0.1, now + 0.01, 0.15);
      const oscs = [["triangle", 0], ["square", 7]].map(([type, cents]) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents; const g = ctx.createGain(); g.gain.value = type === "square" ? 0.25 : 1; o.connect(g).connect(lp); o.start(now); return o; });
      lp.connect(gain).connect(ctx.destination);
      voice = { gain, oscs };
    },
    off() { if (ctx && voice) { stop(voice, ctx.currentTime); voice = null; } },
  };
})();
const press = (v) => {
  if (!S.screen) return;
  const st = stateFor(S.screen);
  if (v) noteOn(st); else noteOff(st);
  $("note").classList.toggle("on", !!v); $("note").setAttribute("aria-pressed", String(!!v));
};
$("note").addEventListener("pointerdown", (e) => { $("note").setPointerCapture?.(e.pointerId); press(1); });
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) $("note").addEventListener(ev, () => { if (S.screen && stateFor(S.screen).note && !arpOn) press(0); });
$("note").addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(1); } });
$("note").addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") press(0); });
$("note").addEventListener("contextmenu", (e) => e.preventDefault());
let arpTimer = null, arpOn = false, arpLast = null;
$("repeat").addEventListener("click", () => {
  arpOn = !arpOn;
  clearInterval(arpTimer); arpTimer = null;
  if (arpLast) { noteOff(arpLast); arpLast = null; }
  if (arpOn) {
    let n = 0;
    const beat = () => {
      if (!arpOn || !S.screen) return;
      const st = stateFor(S.screen);
      if (arpLast && arpLast !== st) noteOff(arpLast);
      arpLast = st; noteOn(st, n++ % NOTES.length);
      setTimeout(() => { if (arpOn && arpLast === st) noteOff(st); }, 280);
    };
    beat(); arpTimer = setInterval(beat, 375);
  }
  drawEncoders();
});

let behind = false;
function commitInPlace() {
  save(); drawScreens(); drawStage({ panels: false }); drawLibrary();
  const h = $("palette-editor").querySelector("h2"); if (h && S.screen) h.textContent = `Colours · ${themeFor(S.screen).name}`;
  behind = true;
}
for (const id of ["palette-editor", "moving", "inspect"]) $(id).addEventListener("focusout", () => setTimeout(() => {
  if (!behind || ["palette-editor", "moving", "inspect"].some((p) => $(p).contains(document.activeElement))) return;
  behind = false; drawPalette(); drawMoving(); drawInspect();
  if (!$("name-bar").contains(document.activeElement)) focusName();
}, 0));
function colourInput(value, apply, title) {
  const i = el("input", { type: "color", value: value.toLowerCase(), title: title ?? value });
  let timer;
  i.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { apply(i.value.toUpperCase()); drawStage({ panels: false }); }, 50); });
  i.addEventListener("change", () => { clearTimeout(timer); apply(i.value.toUpperCase()); remember(i.value); commitInPlace(); });
  i.addEventListener("click", (e) => {
    if (!pickedColour) return;
    e.preventDefault(); i.value = pickedColour.toLowerCase();
    i.dispatchEvent(new Event("change", { bubbles: true })); disarm();
  });
  i.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("text/x-xy-colour")) e.preventDefault(); });
  i.addEventListener("drop", (e) => { const c = e.dataTransfer.getData("text/x-xy-colour"); if (!c) return; e.preventDefault(); i.value = c.toLowerCase(); i.dispatchEvent(new Event("change", { bubbles: true })); });
  return i;
}

let pickedColour = null;
const mine = { pinned: [], recent: [] };
function remember(c) {
  c = c.toUpperCase();
  mine.recent = [c, ...mine.recent.filter((x) => x !== c)].slice(0, 8);
  store.put("mycolours", mine); drawMine();
}
function disarm() { pickedColour = null; document.body.classList.remove("arming"); drawMine(); status(""); }
function drawMine() {
  const host = $("my-colours"); if (!host) return;
  const chip = (c, pinned) => {
    const b = el("button", { className: "swatch" + (pickedColour === c ? " on" : ""), title: `${c}${pinned ? " (yours; right-click to remove)" : ""}: click, then a colour square` });
    b.style.background = c; b.draggable = true;
    b.onclick = () => { if (pickedColour === c) return disarm(); pickedColour = c; document.body.classList.add("arming"); drawMine(); status(`Click a colour square to make it ${c}. Esc to stop.`); };
    b.ondragstart = (e) => e.dataTransfer.setData("text/x-xy-colour", c);
    if (pinned) b.oncontextmenu = (e) => { e.preventDefault(); mine.pinned = mine.pinned.filter((x) => x !== c); store.put("mycolours", mine); drawMine(); };
    return b;
  };
  const add = colourInput(mine.recent[0] ?? "#FF8800", () => {}, "Add a colour of yours");
  add.classList.add("add");
  add.addEventListener("change", () => { const c = add.value.toUpperCase(); if (!mine.pinned.includes(c)) mine.pinned.push(c); store.put("mycolours", mine); drawMine(); });
  host.replaceChildren(el("span", { className: "label", textContent: "Your colours" }),
    ...mine.pinned.map((c) => chip(c, true)), add,
    ...(mine.recent.length ? [el("span", { className: "caption", textContent: "recent" }), ...mine.recent.filter((c) => !mine.pinned.includes(c)).map((c) => chip(c, false))] : []));
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pickedColour) disarm(); });
function slider(props, apply) {
  const r = el("input", { type: "range", ...props });
  let timer;
  r.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { apply(+r.value); drawStage({ panels: false }); }, 30); });
  r.addEventListener("change", () => { clearTimeout(timer); apply(+r.value); commitInPlace(); });
  return r;
}
function drawPalette() {
  const host = $("palette-editor"), t = themeFor(S.screen);
  host.replaceChildren(el("h2", { textContent: `Colours · ${t.name}` }));
  if (t.base === "stock") { host.append(el("div", { className: "caption", textContent: "The XY's own greys. Pick a theme on the right to colour this screen." })); return; }
  const colours = knobColours(t), fams = familiesOf(t), used = usedStops(S.screen, t, fams);
  fams.forEach((fam, k) => {
    const row = el("div", { className: "fam" + (used[k].size ? "" : " absent") }, el("span", { className: "who", textContent: `knob ${k + 1}` }));
    if (!used[k].size) row.title = "Nothing on this screen uses knob " + (k + 1) + "'s colours";
    row.style.setProperty("--k", colours[k]);
    fam.forEach((c, i) => {
      const input = colourInput(c, (v) => { editHere().knobs[k][i] = v; },
        (i === 2 ? `knob ${k + 1}'s own colour` : `knob ${k + 1}, ${["darkest", "dark", "", "light", "lightest"][i]}`) + (used[k].has(i) ? "" : " · not on this screen"));
      if (!used[k].has(i)) input.classList.add("unused");
      input.addEventListener("change", () => offerSwap(c, input.value.toUpperCase()));
      row.append(input);
    });
    const one = colourInput(fams[k][2], (v) => { editHere().knobs[k] = shadesOf(v); }, `knob ${k + 1}: all five shades from one colour`);
    row.append(el("label", { className: "one", title: `Make all of knob ${k + 1}'s shades from one colour` }, el("span", { textContent: "from one" }), one));
    row.addEventListener("pointerenter", () => pulse(k)); row.addEventListener("pointerleave", () => pulse(null));
    row.ondragover = (e) => { if (e.dataTransfer.types.includes("text/x-xy-knob")) { e.preventDefault(); row.classList.add("drop"); } };
    row.ondragleave = () => row.classList.remove("drop");
    row.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); row.classList.remove("drop");
      const d = JSON.parse(e.dataTransfer.getData("text/x-xy-knob") || "null"); if (d) borrowInto(themeById(d.id), d.k, k); };
    host.append(row);
  });
  const r = t.knobs ? t.ramp : { bg: "#000000", mid: null, fg: "#CED1C3" };
  const ramp = el("div", { className: "row" }, el("span", { className: "label", textContent: "Screen" }));
  if (!r) {
    ramp.append(el("span", { className: "caption", textContent: "greys kept" }),
      Object.assign(el("button", { className: "btn small", textContent: "Tint them" }), { onclick: () => { editHere().ramp = { bg: "#000000", mid: null, fg: "#CDCDCD" }; changed(); } }));
  } else {
    for (const [k, label] of [["bg", "back"], ["mid", "middle"], ["fg", "text"]]) {
      if (k === "mid" && !r.mid) { ramp.append(Object.assign(el("button", { className: "btn small", textContent: "+ middle" }), { onclick: () => { const r = rampHere(); r.mid = neutral({ ...editable(), ramp: r }, 0x66); changed(); } })); continue; }
      ramp.append(colourInput(r[k], (v) => { rampHere()[k] = v; }, label));
    }
    ramp.append(Object.assign(el("button", { className: "btn small quiet", textContent: "Keep greys" }), { onclick: () => { editHere().ramp = null; changed(); } }));
  }
  host.append(ramp);
  if (r && lightness(r.bg) >= 0.5) host.append(el("div", { className: "caption", textContent: "Light screen: screens the XY fills black itself stay black on the device." }));
}

function drawMoving() {
  const host = $("moving"), t = themeFor(S.screen);
  host.replaceChildren();
  if (t.base === "stock" || !usable(t)) { host.append(el("div", { className: "caption", textContent: "Pick a theme to colour the moving parts." })); return; }
  const roles = deriveRoles(t), colours = knobColours(t);
  const sw = { ...roles.SWATCH, ...(roles.SWATCH_FOR["xy_palette.svg"] ?? {}) };
  const grid = el("div", { className: "moving" });
  for (let k = 0; k < 4; k++) {
    const col = el("div", { className: "mcol" }, el("div", { className: "who", textContent: `knob ${k + 1}` }));
    col.style.setProperty("--k", colours[k]);
    for (const [g, label] of [[2 * k + 1, "dark"], [2 * k + 2, k === 3 ? "light (also the XY's white)" : "light"]]) {
      col.append(el("label", { className: "mswatch" }, colourInput(sw["grey" + g], (v) => { const e = editable(); e.swatches = { ...(e.swatches ?? {}), ["grey" + g]: v }; },
        `knob ${k + 1}, ${label}`), el("span", { textContent: label })));
    }
    grid.append(col);
  }
  host.append(grid);
}

let tab = "colours";
function showTab(name) {
  if (name === "moving" && kindOf(S.screen) !== "stock") name = "colours";
  tab = name;
  for (const b of document.querySelectorAll(".tab")) { const on = b.dataset.tab === name; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
  for (const p of document.querySelectorAll(".tabpanel")) p.hidden = p.dataset.panel !== name;
}
for (const b of document.querySelectorAll(".tab")) {
  b.onclick = () => showTab(b.dataset.tab);
  b.onkeydown = (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return;
    const tabs = [...document.querySelectorAll(".tab")].filter((x) => !x.hidden), i = tabs.indexOf(b);
    const next = tabs[(i + d + tabs.length) % tabs.length]; e.preventDefault(); showTab(next.dataset.tab); next.focus();
  };
}

const usedCache = new Map();
function usedStops(name, t, fams) {
  const key = name + "\u0000" + JSON.stringify(t);
  if (usedCache.has(key)) return usedCache.get(key);
  const used = [0, 1, 2, 3].map(() => new Set());
  const fixed = codeDrawnOf(name);
  const shown = (svg) => (fixed ? svg.replace(/<[a-z]+\b[^>]*\sid="([^"]+)"[^>]*>/g, (m, id) => (fixed.has(id) ? "" : m)) : svg);
  if (t.knobs) {
    const base = shown(render(name, t, true));
    for (let k = 0; k < 4; k++) for (let i = 0; i < 5; i++) {
      const probe = { ...t, knobs: t.knobs.map((f, kk) => f.map((c, ii) => (kk === k && ii === i ? (c.toUpperCase() === "#FF00FE" ? "#00FF01" : "#FF00FE") : c))) };
      if (shown(render(name, probe, true)) !== base) used[k].add(i);
    }
  } else {
    const text = render(name, t), labs = fams.map((f) => f.map(oklab));
    for (const c of new Set([...text.matchAll(/(?:fill|stroke|stop-color)="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1].toUpperCase()))) {
      const u = oklab(c); let best = null, d = Infinity;
      labs.forEach((f, k) => f.forEach((s, i) => { const e = Math.hypot(u[0] - s[0], u[1] - s[1], u[2] - s[2]); if (e < d) { d = e; best = [k, i]; } }));
      if (best && d < 0.09) used[best[0]].add(best[1]);
    }
  }
  if (usedCache.size > 200) usedCache.clear();
  usedCache.set(key, used);
  return used;
}

function drawInspect() {
  const host = $("inspect"), t = themeFor(S.screen);
  host.replaceChildren();
  const pm = machineOf(S.screen), pal = pm?.preview?.graphics?.palette;
  if (pal?.length && t.base !== "stock") host.append(paintsRow(pm, pal, t));
  if (S.selected == null) { host.append(el("div", { className: "big dim", textContent: "No part chosen" })); return; }
  const src = srcOf(S.screen), part = elements(src)[S.selected];
  if (!part) return;
  const info = stageOwn[S.selected] ?? {};
  const k = info.kind === "stock" ? ownerOf(stageOwn, S.selected) : info.knob ?? null;
  const colours = knobColours(t);
  const big = el("div", { className: "big" }, k == null ? null : el("span", { className: "knobdot" }), k == null ? "no knob" : `knob ${k + 1}`);
  if (k != null) big.style.setProperty("--k", colours[k]);
  host.append(big, el("div", { className: "caption", textContent: `${part.tag}${part.id ? " · " + part.id.replace(/_x5F_/g, "_") : ""}` }));
  const note = (s, c = "caption") => host.append(el("div", { className: c, textContent: s }));
  if (info.tagged) note("You set this part's knob.");
  if (info.shift) note("Moved with Shift held.");
  if (info.joined) note("Grouped with this knob's moving parts.");
  if (info.locked) { note(kindOf(S.screen) === "meadow" ? "Coloured by the engine's own code on the XY: no theme reaches it." : "Coloured by the machine itself: can't be changed.", "caption warn"); return; }
  if (info.accent) note("A Field accent, not a knob colour.");
  if (info.kind === "palette") {
    note(info.shared ? `Shared paint: parts of different knobs use it (${info.users.length} in all).`
      : k != null ? `Paint for ${info.moving} parts knob ${k + 1} moves${info.still ? ` and ${info.still} still ones drawn the same way` : ""}.`
      : `Paint for ${info.users.length} parts no knob moves.`);
    pulse(null, info.users);
  }
  if (info.group?.length) host.append(Object.assign(el("button", { className: "btn small", textContent: "Select its shared paint" }),
    { onclick: () => { const i = stageOwn.findIndex((e) => e.id === info.group[0]); if (i >= 0) { S.selected = i; drawStage(); } } }));
  const key = keyOf(part);
  const tagRow = el("div", { className: "row" }, el("span", { className: "label", textContent: "Belongs to" }));
  const cur = S.tags[S.screen]?.[key]?.knob;
  for (const v of [0, 1, 2, 3, null]) {
    const b = el("button", { className: "knobchip" + (cur === v ? " on" : ""), textContent: v == null ? "auto" : v + 1 });
    if (v != null) b.style.setProperty("--k", colours[v]);
    b.onclick = () => { S.tags[S.screen] ??= {}; if (v == null) delete S.tags[S.screen][key]; else S.tags[S.screen][key] = { knob: v }; changed(); };
    tagRow.append(b);
  }
  host.append(tagRow);
  if (t.base === "stock") return;
  let paint = info.kind === "node" && info.group?.length ? info.group[0] : null;
  const m = machineOf(S.screen), palIds = m?.preview?.graphics?.palette ?? [];
  if (!paint && palIds.length && info.kind === "node") {
    const now = stageEls[S.selected] && getComputedStyle(stageEls[S.selected]).fill;
    const rgb = now?.match(/\d+/g)?.slice(0, 3).map(Number);
    if (rgb) {
      const want = "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
      const doc = new DOMParser().parseFromString(render(S.screen, t), "image/svg+xml");
      paint = palIds.find((id) => (doc.getElementById(id)?.getAttribute("fill") ?? "").toUpperCase() === want) ?? null;
    }
  }
  const srcEls = elements(src), tagOf = (e) => src.slice(e.start, e.openEnd);
  const look = (e) => `${e.tag}|${attr(tagOf(e), "fill") ?? ""}|${attr(tagOf(e), "stroke") ?? ""}`;
  const mine = look(part), myKnob = k;
  const alike = paint ? [] : srcEls.filter((e) => e.index !== part.index && look(e) === mine && e.tag !== "g" && e.tag !== "svg" &&
    ((stageOwn[e.index]?.kind === "stock" ? ownerOf(stageOwn, e.index) : stageOwn[e.index]?.knob ?? null) === myKnob) && !stageOwn[e.index]?.locked);
  const targets = paint ? ["#" + paint] : [key, ...(S.onlyThis ? [] : alike.map(keyOf))];
  const target = targets[0];
  const o = t.overrides?.[S.screen]?.[target] ?? {};
  if (alike.length) host.append(el("label", { className: "row caption" },
    Object.assign(el("input", { type: "checkbox", checked: !!S.onlyThis }), { onchange: (ev) => { S.onlyThis = ev.target.checked; drawInspect(); } }),
    ` Only this part (${alike.length} more like it change with it otherwise)`));
  const shown = new DOMParser().parseFromString(render(S.screen, t), "image/svg+xml");
  const node = paint ? shown.getElementById(paint) : [shown.documentElement, ...shown.documentElement.querySelectorAll("*")][S.selected];
  if (paint) {
    const sharing = stageOwn.find((e) => e.id === paint)?.users?.length ?? 1;
    if (sharing > 1) note(`Shares its colour with ${sharing - 1} other part${sharing > 2 ? "s" : ""}.`);
  }
  const firstPaint = (a) => { for (const n of [node, ...(node?.querySelectorAll("*") ?? [])]) { const c = n?.getAttribute?.(a); if (c?.startsWith("#")) return c; } return null; };
  const set = (patch, commit = true) => {
    const e = editable(); e.overrides ??= {}; e.overrides[S.screen] ??= {};
    for (const tg of targets) {
      const merged = { ...(e.overrides[S.screen][tg] ?? {}), ...patch };
      for (const p of Object.keys(merged)) if (merged[p] == null) delete merged[p];
      let next; try { next = cleanOverride(merged); } catch (err) { status(err.message); return; }
      if (Object.keys(next).length) e.overrides[S.screen][tg] = next; else delete e.overrides[S.screen][tg];
    }
    if (commit) changed();
  };
  const reset = (fn, label = "Reset") => Object.assign(el("button", { className: "btn small quiet", textContent: label }), { onclick: fn });
  const own = src.slice(part.start, part.openEnd);
  const draws = (a) => !paint || new RegExp("\\s" + a + '="(?!none)').test(own);
  for (const [a, label] of [["fill", "Fill"], ["stroke", "Line"]]) {
    if (!draws(a)) continue;
    const c = firstPaint(a); if (!c) continue;
    const full = c.length === 4 ? "#" + [...c.slice(1)].map((x) => x + x).join("") : c;
    const row = el("div", { className: "row" }, el("span", { className: "label", textContent: label }), colourInput(full, (v) => set({ [a]: v }, false)));
    if (o[a]) row.append(reset(() => set({ [a]: null })));
    host.append(row);
    if (o[a]) {
      const role = roleOf(own, a, full, k, t);
      if (role) host.append(el("div", { className: "row everywhere" },
        Object.assign(el("button", { className: "btn small hot", textContent: `Use for ${role.label} on every screen` }),
          { onclick: () => { const e = editable(); role.apply(e, o[a]); set({ [a]: null }, false); changed();
            status(`${e.name}: ${role.label} is now ${o[a]} on every screen.`); } })));
    }
  }
  if (firstPaint("stroke")) {
    const w = slider({ min: 0.25, max: 6, step: 0.25, value: o.strokeWidth ?? node?.getAttribute?.("stroke-width") ?? 1 }, (v) => set({ strokeWidth: v }, false));
    host.append(el("div", { className: "row" }, el("span", { className: "label", textContent: "Line width" }), w, o.strokeWidth != null ? reset(() => set({ strokeWidth: null })) : null));
  }
  const op = slider({ min: 0, max: 1, step: 0.05, value: o.opacity ?? 1 }, (v) => set({ opacity: v === 1 ? null : v }, false));
  host.append(el("div", { className: "row" }, el("span", { className: "label", textContent: "See-through" }), op, o.opacity != null ? reset(() => set({ opacity: null })) : null));
  if (o.opacity != null) note("Not yet confirmed to draw on the XY.", "caption warn");
  if (Object.keys(o).length > 1) host.append(el("div", { className: "row" }, reset(() => set({ fill: null, stroke: null, strokeWidth: null, opacity: null }), "Reset this part")));
}

function paintsRow(m, pal, t) {
  const shown = new DOMParser().parseFromString(render(S.screen, t), "image/svg+xml");
  const row = el("div", { className: "paints" }, el("div", { className: "label", textContent: "Paints its code draws with" }));
  const wells = el("div", { className: "wells" });
  for (const id of pal) {
    const node = shown.getElementById(id), c = node?.getAttribute("fill") ?? node?.getAttribute("stroke");
    if (!c?.startsWith("#")) continue;
    const full = c.length === 4 ? "#" + [...c.slice(1)].map((x) => x + x).join("") : c;
    wells.append(colourInput(full, (v) => {
      const e = editable(); e.overrides ??= {}; e.overrides[S.screen] ??= {};
      e.overrides[S.screen]["#" + id] = cleanOverride({ ...(e.overrides[S.screen]["#" + id] ?? {}), fill: v, stroke: v });
    }, `${id.replace(/^.*_palette_/, "paint ")}`));
  }
  row.append(wells);
  return row;
}

function roleOf(tag, attrName, shownColour, knob, t) {
  const orig = (attr(tag, attrName) ?? "#000000").toUpperCase(), lvl = isGreyish(orig) ? hex(orig)[0] : null;
  const ramp = (e) => (e.ramp ??= { bg: "#000000", mid: null, fg: "#CED1C3" });
  const full = /\swidth="4[78]\d/.test(tag) && /\sheight="2[12]\d/.test(tag);
  if (full || lvl === 0) return { label: "the background", apply: (e, c) => { ramp(e).bg = c; for (const h of Object.values(e.screens ?? {})) if (h.ramp) h.ramp.bg = c; } };
  if (knob != null) {
    const fam = familiesOf(t)[knob], i = fam.findIndex((x) => x.toUpperCase() === shownColour.toUpperCase());
    if (i >= 0) return { label: `knob ${knob + 1}'s ${["darkest", "dark", "own", "light", "lightest"][i]} shade`, apply: (e, c) => { e.knobs[knob][i] = c; for (const h of Object.values(e.screens ?? {})) if (h.knobs) h.knobs[knob][i] = c; } };
  }
  if (lvl != null && lvl >= 0xcd) return { label: "the text and light greys", apply: (e, c) => { ramp(e).fg = c; for (const h of Object.values(e.screens ?? {})) if (h.ramp) h.ramp.fg = c; } };
  if (lvl != null) return { label: "the middle greys", apply: (e, c) => { ramp(e).mid = c; for (const h of Object.values(e.screens ?? {})) if (h.ramp) h.ramp.mid = c; } };
  return null;
}

const shadesOf = (c) => [mix(c, "#000000", 0.72), mix(c, "#000000", 0.38), c.toUpperCase(), mix(c, "#FFFFFF", 0.38), mix(c, "#FFFFFF", 0.75)].map((x) => x.toUpperCase());

let cardPics = [];
function drawLibrary() {
  const host = $("library"), cur = S.screen ? themeFor(S.screen) : null;
  const top = host.scrollTop;
  host.replaceChildren(); cardPics = [];
  const sections = [["Meadow version", [...portThemes.values()].filter((t) => t.machine === machineOf(S.screen)?.id)],
                    ["Your themes", S.themes], ["Presets", PRESETS.filter((p) => !p.needsField || hasFieldEngines())]];
  for (const [label, list] of sections) {
    if (!list.length && label !== "Your themes") continue;
    const grid = el("div", { className: "cards" });
    for (const t of list) grid.append(themeCard(t, t.id === cur?.id));
    const sec = el("section", { className: "lib-group" }, el("h3", { textContent: label }), grid);
    if (label === "Your themes" && !list.length)
      sec.append(el("div", { className: "caption", textContent: "None yet." }));
    host.append(sec);
  }
  host.scrollTop = top;
}
function themeCard(t, on) {
  const pic = el("div", { className: "pic" });
  const card = el("div", { className: "card" + (on ? " on" : ""), tabIndex: 0, role: "button", title: `Use ${t.name}` });
  const more = el("button", { className: "more", textContent: "⋯", title: "More", ariaLabel: `More for ${t.name}` });
  more.onclick = (e) => { e.stopPropagation(); cardMenu(card, t); };
  const sw = el("div", { className: "swatches", title: "Drag a colour onto a knob row under the screen to use it there" });
  (usable(t) ? knobColours(t) : ["#3a3143", "#3a3143", "#3a3143", "#3a3143"]).forEach((c, k) => {
    const s = el("span", { draggable: true });
    s.style.background = c;
    s.ondragstart = (e) => { e.stopPropagation(); e.dataTransfer.setData("text/x-xy-knob", JSON.stringify({ id: t.id, k })); };
    sw.append(s);
  });
  card.append(pic, el("div", { className: "name" }, el("span", { textContent: t.name }), more), sw);
  if (t.inset) card.append(el("img", { className: "inset", src: t.inset, alt: "", title: "As it looks on the OP-1 Field" }));
  card.onclick = () => applyTheme(t.id);
  card.onkeydown = (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); applyTheme(t.id); } };
  pic._draw = () => cardPreview(pic, t);
  cardPics.push(pic);
  lazy.observe(pic);
  return card;
}
function cardPreview(pic, t) {
  const name = S.screen; if (!name) return;
  const text = render(name, t, true);
  if (live) { const svg = draw(pic, text); try { live.attach(svg, text, true); return; } catch {} }
  still(pic, name, t);
}
function redrawCardPreviews() { for (const pic of cardPics) { lazy.unobserve(pic); lazy.observe(pic); } }
function borrowInto(from, k, into) {
  const e = editable(); editHere().knobs[into] = structuredClone(familiesOf(from)[k]);
  status(`Knob ${into + 1} now uses ${from.name}'s knob ${k + 1} colours.`);
  changed();
}
function cardMenu(card, t) {
  document.querySelector(".menu")?.remove();
  const menu = el("div", { className: "menu" });
  const item = (label, fn) => menu.append(Object.assign(el("button", { textContent: label }), { onclick: (e) => { e.stopPropagation(); menu.remove(); fn(); } }));
  const portable = () => cleanTheme({ ...t, knobs: familiesOf(t), ramp: t.knobs ? t.ramp : { bg: "#000000", mid: null, fg: "#CED1C3" } });
  item("Save as a file", () => download(new Blob([JSON.stringify({ format: "xy-colour-theme/1", theme: portable() }, null, 1)], { type: "application/json" }), `${slug(t.name)}.xy-theme.json`));
  if (t.user) {
    item("Rename", () => renameCard(card, t));
    item("Delete", () => {
      S.themes = S.themes.filter((x) => x.id !== t.id);
      if (S.global === t.id) S.global = "palette-tide";
      for (const [k, v] of Object.entries(S.picks)) if (v === t.id) delete S.picks[k];
      status(`Deleted ${t.name}.`); changed();
    });
  } else if (t.base !== "stock") item("Copy to your themes", () => { S.themes.unshift({ ...portable(), id: newId(), user: true, group: "Mine", name: t.port ? `${titleOf(S.screen)} · Meadow` : t.name + "*" }); changed(); });
  card.append(menu);
  menu.querySelector("button")?.focus();
  menu.onkeydown = (e) => { if (e.key === "Escape") { menu.remove(); card.focus(); } };
  setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
}
function renameCard(card, t) {
  const input = el("input", { className: "rename", value: t.name });
  card.querySelector(".name").replaceChildren(input); input.focus(); input.select();
  let done = false;
  const finish = (keep) => { if (done) return; done = true; const v = input.value.trim().slice(0, 60); if (keep && v) t.name = v; changed(); };
  input.onclick = (e) => e.stopPropagation();
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); };
  input.onblur = () => finish(true);
}
const slug = (s) => s.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "theme";

async function offerMeadowVersion(m) {
  const pack = m ? meadowPort(m) : null;
  if (!pack || portThemes.has(m.id) || S.themes.some((t) => t.from === m.id)) return;
  try {
    const src = await loadPicture(pack);
    if (!src) return;
    const t = await themeFromPicture(src, m.name);
    portThemes.set(m.id, { ...t, id: "port-" + m.id, port: true, user: false, machine: m.id, group: "Meadow version", name: `${m.name} · Meadow`, inset: src });
    if (machineOf(S.screen) === m) drawLibrary();
  } catch (e) { console.warn("Meadow version:", e.message); }
}

const wantScreen = (n) => { const q = S.search.toLowerCase(); return !q || titleOf(n).toLowerCase().includes(q) || n.includes(q); };
function drawScreens() {
  const host = $("screen-list"), top = host.scrollTop;
  host.replaceChildren();
  if (!S.kit && kitFailed) host.append(kitManual());
  for (const g of screens()) {
    const list = g.names.filter(wantScreen);
    if (S.search && !list.length) continue;
    const shut = S.collapsed.has(g.key);
    const onXY = connected() && !g.stub && !g.key.startsWith("xy-") && g.key !== "field" ? list.filter((n) => S.xy.has(n)).length : 0;
    const head = el("button", { className: "group-head" },
      el("span", { className: "chev", textContent: shut ? "▸" : "▾", ariaHidden: "true" }),
      el("span", { textContent: g.label }),
      el("span", { className: "count", textContent: g.stub ? "" : String(list.length) + (onXY ? ` · ★ ${onXY}` : "") }));
    head.setAttribute("aria-expanded", String(!shut));
    head.onclick = () => { shut ? S.collapsed.delete(g.key) : S.collapsed.add(g.key); store.put("collapsed", [...S.collapsed]); drawScreens(); };
    host.append(head);
    if (shut) continue;
    if (g.stub) {
      const connect = el("button", { className: "btn small", textContent: "Connect your XY" });
      connect.onclick = () => openGuide();
      host.append(el("div", { className: "stub" },
        el("span", { textContent: `Your XY's own ${g.what}.` }), connect));
      continue;
    }
    if (!list.length) { host.append(el("div", { className: "stub", textContent: S.kit || g.key.startsWith("xy-") || g.key === "field" ? "None." : "Getting open-xy's machines…" })); continue; }
    for (const name of list) {
      const pic = el("div", { className: "pic" });
      const theme = themeFor(name);
      const star = connected() && kindOf(name) === "machine" && S.xy.has(name);
      const open = el("button", { className: "open" }, pic, el("span", { className: "name" },
        el("span", { textContent: (star ? "★ " : "") + titleOf(name) }),
        el("small", { textContent: themeById(S.global).screens?.[name] ? "own colours" : "" })));
      const row = el("div", { className: "row-screen" + (name === S.screen ? " on" : "") }, open);
      open.onclick = () => {
        S.screen = name; S.selected = null; store.put("screen", name); refresh();
        if (phone.matches) showPane("screen");
      };
      pic._draw = () => still(pic, name, theme);
      pic._anim = { name, theme };
      lazy.observe(pic); moving.observe(pic);
      host.append(row);
    }
  }
  host.scrollTop = top;
}
$("screen-search").oninput = (e) => { S.search = e.target.value; drawScreens(); };
for (const b of document.querySelectorAll("[data-show]")) b.onclick = () => {
  S.show = b.dataset.show;
  for (const x of document.querySelectorAll("[data-show]")) { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", String(x === b)); }
  drawScreens();
};

function refresh() { drawScreens(); drawStage(); drawLibrary(); drawHeader(); }

function drawHeader() {
  const on = connected();
  $("connect-open").textContent = on ? "Your XY" : "Connect your XY"; $("connect-open").classList.toggle("on", on); $("show-tabs").hidden = !on; $("send").hidden = !on; $("restore").hidden = !on; $("forget").hidden = !on;
  $("save-zip").classList.toggle("hot", !on);
}
function openGuide() { if (!$("guide").open) $("guide").showModal(); }
$("connect-open").onclick = () => openGuide();
$("forget").onclick = async () => {
  S.xy.clear(); S.device = new Map();
  await store.put("xy", {}); await store.put("device", {});
  $("guide").close(); cache.clear();
  if (!srcOf(S.screen)) S.screen = listed()[0] ?? null;
  refresh(); status("This browser no longer holds your XY's screens. Backups of anything sent are kept for Restore originals.");
};
function progress(fraction, label) {
  $("progress").hidden = fraction == null;
  if (fraction != null) { $("progress-fill").style.width = `${Math.round(Math.min(1, fraction) * 100)}%`; if (label && Date.now() > heldUntil) status(label); }
}

let fontBytes = new Map();
async function loadFonts() {
  for (const [name, bytes] of fontBytes) {
    const families = name.startsWith("UniversNextPro") ? ["UniversNextPro-Light", "UniversNextPro-Regular", "UniversNextPro-LightItalic"] : [name.replace(/\.\w+$/, "")];
    for (const f of families) { try { const ff = new FontFace(f, bytes.slice().buffer); await ff.load(); document.fonts.add(ff); } catch {} }
  }
}
const UNSAFE = /<(script|foreignObject|a|animate[a-z]*|set|iframe|image|style)\b|\son[a-z]+\s*=|javascript:|href\s*=\s*["'](?!#)/i;
const sha = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
const STOCK_ACCENTS = new Set(["#3C6087", "#562F49", "#CC1F00", "#E52817", "#E5371B", "#F91400", "#FF00FF"]);
const looksRecoloured = (text) => [...text.matchAll(/(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].some((m) => {
  const c = m[1].toUpperCase(), [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) > 24 && !STOCK_ACCENTS.has(c);
});

async function takeXY(files) {
  const originals = (await store.get("originals2")) ?? {};
  S.xy.clear(); S.device = new Map(); fontBytes = new Map();
  const refused = [], suspect = [], stale = [];
  for (const [path, bytes] of files) {
    const name = path.split("/").pop();
    if (/\.(otf|ttf)$/i.test(name)) { fontBytes.set(name, bytes); continue; }
    if (!name.endsWith(".svg")) continue;
    const text = dec.decode(bytes);
    if (UNSAFE.test(text)) { refused.push(name); continue; }
    S.device.set(name, bytes);
    let src = bytes;
    const rec = originals[name];
    if (rec && rec.written && (await sha(bytes)) === rec.written) src = rec.bytes;
    else if (rec) { delete originals[name]; stale.push(name); }
    if (src === bytes && STOCK.has(name) && looksRecoloured(text)) suspect.push(name);
    S.xy.set(name, universal(dec.decode(src)));
  }
  await store.put("originals2", originals);
  await store.put("xy", Object.fromEntries(S.xy)); await store.put("device", Object.fromEntries(S.device));
  await store.put("fonts", Object.fromEntries(fontBytes));
  await loadFonts();
  cache.clear();
  if (!S.screen || !srcOf(S.screen)) S.screen = listed()[0] ?? null;
  refresh();
  const notes = [`${S.xy.size} screens`];
  if (suspect.length) notes.push(`${suspect.length} XY screens look recoloured already (themes would stack on them; open a stock copy to start clean)`);
  if (stale.length) notes.push(`${stale.length} changed on the XY since this page wrote them: taken as they are now`);
  if (refused.length) notes.push(`not opened, unusual content: ${refused.join(", ")}`);
  status(notes.join(". ") + ".");
  const onboard = S.kit ? [...S.kit.byFile.keys()].filter((f) => S.xy.has(f)).length : 0;
  if (onboard) notes.push(`${onboard} open-xy machines on it, starred`);
  loadFieldMotion();
  status(notes.join(". ") + ".");
  if (!S.kit) ensureKit(); else probeAll();
}
let kitPending = null;
function ensureKit() {
  kitPending ??= (async () => {
    try {
      const k = await Kit.fetchKit(S.kit ? null : (f) => progress(f, "Getting open-xy's machines…"));
      progress(null);
      if (k.sourceSha !== S.kit?.sourceSha) { await Kit.saveKit(k); await takeKit(k); }
    } catch {
      progress(null);
      if (!S.kit) { kitFailed = true; drawScreens(); }
    }
    return S.kit;
  })();
  return kitPending;
}
function kitManual() {
  const input = el("input", { type: "file", accept: ".json,.gz", hidden: true });
  input.onchange = (e) => takeKitFile(e.target.files[0]);
  return el("div", { className: "kit-manual" },
    el("a", { className: "btn", href: "https://open-xy.com/kit.json.gz", download: "", target: "_blank", rel: "noopener noreferrer", textContent: "Download open-xy's machines" }),
    el("label", { className: "btn" }, input, "Load the downloaded file"));
}
async function takeKitFile(file) {
  try { const kit = await Kit.parseKit(new Uint8Array(await file.arrayBuffer())); await Kit.saveKit(kit); kitFailed = false; await takeKit(kit); } catch (err) { status(err.message); }
}
async function takeKit(kit) {
  await Kit.withExtras(kit);
  kit.byFile = new Map(kit.machines.filter((m) => m.artwork).map((m) => [m.id + ".svg", m]));
  S.kit = kit; cache.clear();
  if (!S.screen || !srcOf(S.screen)) S.screen = listed()[0] ?? null;
  refresh(); probeAll();
}
async function probeAll() {
  const todo = [...(S.kit?.byFile.values() ?? [])].filter((m) => m.preview?.wasm && !m.preview.dot && !Kit.probedNow(m))
    .sort((a, b) => S.xy.has(b.id + ".svg") - S.xy.has(a.id + ".svg"));
  let ok = 0; const bad = [];
  for (const [i, m] of todo.entries()) {
    progress(i / todo.length, `Learning which knob moves what: ${m.name} (${i + 1} of ${todo.length})`);
    try { await Kit.probed(m); ok++; } catch (e) { bad.push(m.name); console.warn(m.id, e.message); }
    await new Promise((r) => setTimeout(r, 0));
  }
  progress(null);
  cache.clear();
  if (todo.length) { status(`Ready: ${ok} machines measured.` + (bad.length ? ` Could not run: ${bad.join(", ")}.` : "")); refresh(); }
}
async function readPicked(fileList, keep = () => true) {
  const out = new Map();
  for (const f of fileList) { const p = f.webkitRelativePath || f.name; if (keep(p)) out.set(p, new Uint8Array(await f.arrayBuffer())); }
  return out;
}
$("open-xy").onchange = async (e) => { $("guide").close(); await takeXY(await readPicked(e.target.files)); e.target.value = ""; };
function pullSay(text, { tone = "", fill = null } = {}) {
  $("pull-status").hidden = false; $("pull-status").className = "pull-status " + tone;
  $("pull-text").textContent = text;
  $("pull-bar").hidden = fill == null; if (fill != null) $("pull-fill").style.width = Math.round(fill * 100) + "%";
}
$("pull").onclick = async () => {
  if (!device.supported()) { pullSay("Reading the XY needs Chrome or Edge on a computer with USB.", { tone: "bad" }); return; }
  let last = Date.now(), step = "Choose your OP–XY in the list Chrome shows.", fill = null, chosen = false;
  const say = (text, f = null) => { step = text; fill = f; last = Date.now(); pullSay(text, { fill: f }); };
  say(step);
  const watch = setInterval(() => {
    if (!chosen) return;
    const quiet = (Date.now() - last) / 1000;
    if (quiet > 20) pullSay(`${step} No answer from the XY for ${Math.round(quiet)} s. Unplug it, check its screen says "mtp file transfer", plug it back in and read again.`, { tone: "bad", fill });
    else if (quiet > 5) pullSay(`${step} Waiting on the XY (it can be slow to answer)…`, { tone: "slow", fill });
  }, 1000);
  $("pull").disabled = true;
  try {
    const files = await device.pull(
      (p, n) => say(n ? `Reading ${n}` : "Read.", p),
      (stage, n) => {
        if (stage === "chosen") { chosen = true; say("Connected to your OP–XY. Opening it…"); }
        if (stage === "open") say("Open. Finding its screens…");
        if (stage === "listed") say(`Found ${n} files. Reading them…`, 0);
      });
    clearInterval(watch);
    pullSay(`Read ${files.size} files from your XY.`, { tone: "good", fill: 1 });
    await takeXY(files);
    $("guide").close(); $("pull-status").hidden = true;
  } catch (e) {
    clearInterval(watch);
    pullSay(e.name === "NotFoundError" || /No device selected/i.test(e.message) ? "No XY chosen. Press Read from the XY and pick it in Chrome's list." : e.message, { tone: "bad", fill });
  } finally { $("pull").disabled = false; }
};

async function openFiles(files) {
  let themes = 0, tags = 0, look = null;
  const refused = [];
  for (const [path, bytes] of files) {
    const name = path.split("/").pop();
    try {
      if ((bytes[0] === 0x1f && bytes[1] === 0x8b) || /kit/i.test(name)) { const kit = await Kit.parseKit(bytes); await Kit.saveKit(kit); takeKit(kit); continue; }
      const d = JSON.parse(dec.decode(bytes));
      const list = d?.format === "xy-colour-theme/1" ? [d.theme] : d?.format === "xy-colour-pack/1" ? d.themes ?? [] : null;
      const ids = [];
      if (list) { const added = list.map((t) => ({ ...cleanTheme(t), id: newId(), user: true, group: "Mine" })); S.themes.unshift(...added); ids.push(...added.map((t) => t.id)); themes += added.length; }
      if (d?.format === "xy-colour-pack/1" && d.look && typeof d.look === "object") {
        const ref = (r) => (Number.isInteger(r) ? ids[r] : typeof r === "string" && PRESETS.some((p) => p.id === currentId(r)) ? currentId(r) : null);
        const before = { global: S.global, picks: { ...S.picks } };
        const all = ref(d.look.all);
        if (all) { S.global = all; S.picks = {}; }
        let n = 0;
        if (d.look.screens && typeof d.look.screens === "object") for (const [s, r] of Object.entries(d.look.screens)) { const id = ref(r); if (id && /^[\w.-]+\.svg$/.test(s)) { S.picks[s] = id; n++; } }
        if (all || n) look = { before, all: !!all, n };
      }
      if (d?.tags && (d.format === "xy-colour-tags/1" || d.format === "xy-colour-pack/1")) { const r = cleanTags(d.tags); for (const [s, p] of Object.entries(r.tags)) S.tags[s] = { ...(S.tags[s] ?? {}), ...p }; tags += r.count; }
      if (!list && d?.format !== "xy-colour-tags/1") throw new Error();
    } catch { refused.push(name); }
  }
  const said = [themes && `Opened ${themes} theme${themes > 1 ? "s" : ""}.`, tags && `Merged ${tags} knob tags.`,
    look && `Its look on ${look.all ? "every screen" : ""}${look.all && look.n ? ", " : ""}${look.n ? `${look.n} screen${look.n > 1 ? "s" : ""} of their own` : ""}.`,
    refused.length && `Not usable: ${refused.join(", ")}.`].filter(Boolean).join(" ");
  if (themes || tags || look) changed();
  if (look) offerUndo(said, () => { S.global = look.before.global; S.picks = look.before.picks; changed(); });
  else status(said, { hold: true });
}
$("open-files").onchange = async (e) => { await openFiles(await readPicked(e.target.files)); e.target.value = ""; };
$("save-pack").onclick = () => {
  if (!S.themes.length && !Object.keys(S.tags).length && !Object.keys(S.picks).length && S.global === "palette-tide") { status("Nothing of yours to save yet: change a colour, pick a theme, or set a part's knob."); return; }
  const ref = (id) => { const i = S.themes.findIndex((t) => t.id === id); return i >= 0 ? i : PRESETS.some((p) => p.id === id) ? id : null; };
  const screens = Object.fromEntries(Object.entries(S.picks).map(([s, id]) => [s, ref(id)]).filter(([, r]) => r != null));
  const look = { all: ref(S.global), screens };
  download(new Blob([JSON.stringify({ format: "xy-colour-pack/1", themes: S.themes.map((t) => cleanTheme(t)), tags: S.tags, look }, null, 1)], { type: "application/json" }), "my-xy-colours.xy-pack.json");
  status(`Saved ${S.themes.length} theme${S.themes.length === 1 ? "" : "s"} and the look of every screen.`, { hold: true });
};

async function collect(items) {
  const out = new Map();
  const walk = async (entry) => {
    if (entry.isFile) { const f = await new Promise((r, j) => entry.file(r, j)); out.set(entry.fullPath.replace(/^\//, ""), new Uint8Array(await f.arrayBuffer())); }
    else if (entry.isDirectory && !/^(audio|user|tape\w*)$/i.test(entry.name)) { const r = entry.createReader(); let batch; do { batch = await new Promise((res, rej) => r.readEntries(res, rej)); for (const e of batch) await walk(e); } while (batch.length); }
  };
  for (const it of items) { const e = it.webkitGetAsEntry?.(); if (e) await walk(e); }
  return out;
}
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  let files = await collect([...e.dataTransfer.items]);
  if (!files.size && e.dataTransfer.files?.length) files = await readPicked(e.dataTransfer.files);
  if ([...files.keys()].some((n) => n.endsWith(".svg"))) { if ($("guide").open) $("guide").close(); takeXY(files); }
  else openFiles(files);
});

let lastFailures = [];
function asInstalled(m, text) {
  if (!m.fullCanvas) return text;
  const lead = m.artwork.length - m.artwork.trimStart().length;
  const start = elements(text)[elements(S.kit.screenTemplate).length].start - lead;
  return Kit.installed(S.kit, m, { template: text.slice(0, start) + "</svg>", artwork: text.slice(start, text.lastIndexOf("</svg>")) });
}
async function wantedMachines() {
  const out = new Map(); lastFailures = [];
  const names = [...S.kit.byFile.keys()];
  for (const [i, name] of names.entries()) {
    const m = machineOf(name);
    if (m.preview?.wasm && !m.preview.dot && !Kit.probedNow(m)) { progress(i / names.length, `Learning which knob moves what: ${m.name} (${i + 1} of ${names.length})`); await Kit.probed(m).catch(() => {}); }
    const t = themeFor(name), was = Kit.installed(S.kit, m);
    if (t.base === "stock") continue;
    if (m.preview?.wasm && !m.preview.dot && Kit.probedNow(m)) await moduleOf(m).catch(() => {});
    const text = render(name, t);
    if (failed.has(name + t.id)) { lastFailures.push(titleOf(name)); continue; }
    try {
      const file = asInstalled(m, text);
      checkStrict(name, was, file);
      if (file !== was) out.set(name, enc.encode(file));
    } catch { lastFailures.push(titleOf(name)); }
  }
  progress(null);
  return out;
}
async function wanted() {
  if (!connected()) return wantedMachines();
  const originals = (await store.get("originals2")) ?? {};
  const out = new Map(); lastFailures = [];
  for (const name of [...S.xy.keys()].filter(themeable)) {
    const t = themeFor(name);
    let bytes;
    if (t.base === "stock") bytes = originals[name]?.bytes ?? S.device.get(name);
    else {
      const m = machineOf(name);
      if (m?.preview?.wasm && !m.preview.dot && Kit.probedNow(m)) await moduleOf(m).catch(() => {});
      const text = render(name, t); if (failed.has(name + t.id)) { lastFailures.push(titleOf(name)); continue; } bytes = enc.encode(text); }
    const now = S.device.get(name);
    if (!now || bytes.length !== now.length || bytes.some((v, i) => v !== now[i])) out.set(name, bytes);
  }
  return out;
}
const failedNote = () => (lastFailures.length ? ` Left out, could not recolour: ${lastFailures.join(", ")}.` : "");
const ZIP_NOTE = (onXY) => `XY Colour, ${new Date().toISOString().slice(0, 10)}

${onXY ? "Your XY's screens in your colours." : "open-xy machines' screens in your colours, as open-xy installs them."}
Copy the files in content/display into content/display on your XY${onXY ? "" : ", for the machines you have installed"},
replacing the ones there, then restart it. Keep a copy of the files you replace to put them back.

For personal use on hardware you physically own. Provided as is, without warranty of any kind:
changing your XY's files may affect how it works.
`;
$("save-zip").onclick = async () => {
  if (!connected() && !S.kit) { status("open-xy's machines are still on their way."); return; }
  const files = await wanted();
  if (!files.size) { status((connected() ? "Nothing to save: every screen is already as the XY has it." : "Nothing to save: every machine is in its own colours.") + failedNote()); return; }
  download(zip([["README.txt", enc.encode(ZIP_NOTE(connected()))], ...[...files].map(([n, b]) => ["content/display/" + n, b])]), connected() ? "xy-colours.zip" : "xy-colour-machines.zip");
  status(`Saved ${files.size} ${connected() ? "screens" : "machine screens"}.` + failedNote());
};
let armed = null;
function arm(button, what, fn) {
  if (armed !== button) {
    armed = button; button.dataset.label ??= button.textContent;
    button.classList.add("armed"); button.textContent = what;
    setTimeout(() => { if (armed === button) { armed = null; button.classList.remove("armed"); button.textContent = button.dataset.label; } }, 4000);
    return;
  }
  armed = null; button.classList.remove("armed"); button.textContent = button.dataset.label; fn();
}
async function sendFiles(files, label, { restoring = false } = {}) {
  const originals = (await store.get("originals2")) ?? {};
  const backup = new Map();
  let sent = 0;
  try {
    await device.send(files, {
      onProgress: (p, n) => status(`${label} ${n} ${Math.round(p * 100)}%`),
      keep: async (name, bytes) => { backup.set(name, bytes); if (!restoring && !originals[name]) { const clean = cleanMachine(name); originals[name] = { bytes: clean ? new TextEncoder().encode(clean) : bytes, written: null }; await store.put("originals2", originals); } },
      wrote: async (name, bytes) => {
        sent++; S.device.set(name, bytes);
        if (restoring) { S.xy.set(name, universal(dec.decode(bytes))); await store.put("xy", Object.fromEntries(S.xy)); }
        if (restoring) delete originals[name]; else if (originals[name]) originals[name].written = await sha(bytes);
        await store.put("originals2", originals); await store.put("device", Object.fromEntries(S.device));
      },
    });
    return { sent, error: null };
  } catch (err) { return { sent, error: err }; }
  finally {
    if (backup.size) {
      await store.put(new Date().toISOString(), Object.fromEntries(backup), "backups").catch(() => {});
      const keys = (await store.keys("backups")).sort();
      for (const k of keys.slice(0, Math.max(0, keys.length - 10))) await store.del(k, "backups");
      download(zip([...backup].map(([n, b]) => ["content/display/" + n, b])), `xy-backup-${Date.now()}.zip`);
    }
  }
}
$("send").onclick = async (e) => {
  if (!device.supported()) { status("Sending needs Chrome or Edge on a Mac."); return; }
  const button = e.currentTarget, files = await wanted();
  if (!files.size) { status("Nothing to send: the XY already has every screen as shown." + failedNote()); return; }
  arm(button, `Send ${files.size} screens?`, async () => {
    const { sent, error } = await sendFiles(files, "Sending");
    status(error ? `Stopped after ${sent} of ${files.size}: ${error.message} Every replaced screen is in the backup zip.`
                 : `Sent ${sent} screens. Press track 2 ("exit") on the XY to restart and see them.` + failedNote());
  });
};
$("restore").onclick = async (e) => {
  const button = e.currentTarget, originals = (await store.get("originals2")) ?? {};
  const files = new Map(Object.entries(originals).map(([n, r]) => [n, r.bytes]));
  for (const [n, own] of recolouredOnXY()) if (!files.has(n)) files.set(n, new TextEncoder().encode(own));
  const names = [...files.keys()];
  if (!names.length) { status("Nothing to restore: every screen on the XY is as it came."); return; }
  arm(button, `Restore ${names.length}?`, async () => {
    const { sent, error } = await sendFiles(files, "Restoring", { restoring: true });
    status(error ? `Stopped after ${sent} of ${names.length}: ${error.message}` : `Restored ${sent} screens. Press track 2 on the XY to restart.`);
  });
};

(async () => {
  S.themes = ((await store.get("themes")) ?? []).flatMap((t) => { try { return [{ ...cleanTheme(t), id: t.id, user: true, group: "Mine", ...(t.from ? { from: t.from } : {}), ...(typeof t.spreadFrom === "string" ? { spreadFrom: t.spreadFrom } : {}) }]; } catch { return []; } });
  S.global = currentId((await store.get("global")) ?? "palette-tide");
  S.picks = {};
  S.tags = cleanTags((await store.get("tags")) ?? {}).tags;
  S.screen = (await store.get("screen")) ?? null;
  for (const [n, t] of Object.entries((await store.get("xy")) ?? {})) S.xy.set(n, t);
  for (const [n, b] of Object.entries((await store.get("device")) ?? {})) S.device.set(n, b);
  fontBytes = new Map(Object.entries((await store.get("fonts")) ?? {}));
  await loadFonts();
  const kit = await Kit.loadKit();
  if (kit) { await Kit.withExtras(kit); kit.byFile = new Map(kit.machines.filter((m) => m.artwork).map((m) => [m.id + ".svg", m])); S.kit = kit; }
  S.collapsed = new Set((await store.get("collapsed")) ?? []);
  const shown = (id) => { const th = allThemes().find((x) => x.id === currentId(id)); return th && (!th.needsField || hasFieldEngines()); };
  if (!shown(S.global)) S.global = "palette-tide";
  for (const [k, v] of Object.entries(S.picks)) if (!shown(v)) delete S.picks[k];
  if (!S.screen || !srcOf(S.screen)) S.screen = listed()[0] ?? null;
  if (S.kit || connected()) status(`${listed().length} screens. Pick a theme on the right.`);
  loadFieldMotion();
  ensureKit();
  steps.now = stateNow(); drawUndo();
  Object.assign(mine, (await store.get("mycolours")) ?? {}); drawMine();
  refresh();
  probeAll();
})();
