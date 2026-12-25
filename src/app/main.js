import { PRESETS, currentId } from "../presets/index.js";
import { recolourStock, knowPaints, deriveRoles, neutral, cleanTheme, cleanTags, cleanOverride, PALETTE_SLOTS } from "../engine/theme.js";
import { universal, SKIP, classicTable, OWN_ALL, shape, sameShape, undoThemePaints } from "../engine/stockmap.js";
import { fieldColours, fieldFamilies, readFieldColours, setFieldColours } from "../engine/field.js";
import FIELD_ENGINES from "../../vendor/open-xy/field-engines.json";
import { stockOwnership, ownerOf } from "../engine/ownership.js";
import { elements, keyOf, find, checkStrict, attr } from "../engine/svgdoc.js";
import { contrast, lightness, oklab, isGreyish, hex, mix, rampFromBackground, GREY_FAMILY } from "../engine/colour.js";
import { recolourMachine, machineOwnership } from "../engine/machine.js";
import { recolourFieldEngine, fieldEngineOwnership, withFieldColours } from "../engine/fieldengines.js";
import { meadowPort } from "../engine/related.js";
import { compile } from "../engine/probe.js";
import STOCK_NAMES from "../../vendor/open-xy/stock-display.json";
import MACHINES from "../../vendor/open-xy/machines.json";
import * as store from "./store.js";
import { el, draw, groundOf } from "./draw.js";
import { FORMAT, newId, readPack, packFile, ownLayout, cleanLooks } from "./pack.js";
import { download } from "./zip.js";
import * as device from "./device.js";
import * as Kit from "./kit.js";
import { Live, DotLive, FakeLive, RigLive, snapshot, states } from "./live.js";
import { fieldRecipes, FIELD_RIGS, FIELD_CONTROLS } from "../engine/field-motion.js";
import { MotionPlayer } from "../engine/fieldmotion.js";
import { loadPicture, themeFromPicture } from "./picture.js";
import { greyscalePaints, tintGreys, tintColor } from "../engine/grey.js";
import * as Layout from "../engine/layout.js";
import { readOnboard, repaint, sameColours, swapsBetween } from "../engine/onboard.js";

const $ = (id) => document.getElementById(id);
const STOCK = new Set(STOCK_NAMES);
const MACHINE = new Map(MACHINES.map((m) => [m.id + ".svg", m]));
const dec = new TextDecoder(), enc = new TextEncoder();
const MAX = 0x7fffffff;
const XY_GREYS = ["#191919", "#4B4B4B", "#7D7D7D", "#CDCDCD"];

const S = {
  xy: new Map(),
  device: new Map(),
  painted: {},
  themes: [],
  looks: undefined,
  layout: undefined,
  global: "palette-tide",
  picks: {},
  tags: {},
  screen: null, selected: null,
  look: "multi",
  tint: "#3C7FA0",
  sim: null,
  detail: null,
  paint: null,
  paintKey: null,
  slot: null,
  custom: Array(PALETTE_SLOTS).fill(null),
  kit: null,
  chosen: new Set(),
  scope: "all", filter: "all", search: "", show: "xy",
  collapsed: new Set(),
  mode: "simple",
};
const connected = () => S.xy.size > 0;
let kitFailed = false;
let heldUntil = 0;
const status = (t, { hold = false } = {}) => { $("status").textContent = t; if (hold) heldUntil = Date.now() + 8000; };
const save = async () => { record();  await store.put("themes", S.themes); await store.put("layout", S.layout ?? {}); await store.put("looks", S.looks); await store.put("global", S.global); await store.put("picks", S.picks); await store.put("tags", S.tags); };

const steps = { past: [], future: [], now: null, at: 0 };
const stateNow = () => JSON.stringify({ themes: S.themes, layout: S.layout, looks: S.looks, global: S.global, picks: S.picks, tags: S.tags });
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
  S.themes = d.themes; S.layout = d.layout; S.looks = d.looks; S.global = d.global; S.picks = d.picks; S.tags = d.tags;
  steps.now = s; steps.at = 0; cache.clear();
  store.put("themes", S.themes); store.put("layout", S.layout ?? {}); store.put("looks", S.looks); store.put("global", S.global); store.put("picks", S.picks); store.put("tags", S.tags);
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
const kindOf = (name) => STOCK.has(name) ? "stock" : name.startsWith("field") && !MACHINE.has(name) ? "meadow" : (MACHINE.has(name) || machineOf(name) || drawnHere(name)) ? "machine" : "other";
const drawnMemo = new Map();
function drawnHere(name) {
  const text = S.xy.get(name);
  if (!text || !name.endsWith(".svg") || SKIP.test(name)) return false;
  if (drawnMemo.get(name)?.text !== text) drawnMemo.set(name, { text, drawn: /#(?!0{6}\b|0{3}\b)([0-9A-Fa-f]{6}|[0-9A-Fa-f]{3})\b/.test(text) });
  return drawnMemo.get(name).drawn;
}
const held = (name) => S.sim ? S.sim.has(name) : S.xy.has(name);
const themeable = (name) => name.endsWith(".svg") && ((kindOf(name) === "stock" && !SKIP.test(name)) || kindOf(name) === "machine" || (kindOf(name) === "meadow" && held(name)));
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
const srcOf = (name) => {
  if (S.sim?.has(name)) return S.sim.get(name);
  const clean = cleanMachine(name);
  if (clean) return clean;
  const dev = S.xy.get(name);

  if (dev) return undoThemePaints(dev);
  return machineOf(name) ? Kit.composed(S.kit, machineOf(name)) : null;
};
const recolouredOnXY = () => new Map([...S.xy.keys()].flatMap((n) => { const c = cleanMachine(n); return c ? [[n, c]] : []; }));
const FIELD_TITLES = new Map(FIELD_ENGINES.map((e) => [e.id + ".svg", e.title]));
const fieldEngineName = (n) => FIELD_TITLES.get(n) ?? "Field " + n.replace(/^field/, "").replace(/\.svg$/, "");
const titleOf = (name) => name.startsWith("fd-") ? "Field " + name.slice(3).replace(/\.svg$/, "").replace(/_/g, " ")
  : machineOf(name)?.name ?? (kindOf(name) === "meadow" ? fieldEngineName(name) : name.replace(/\.svg$/, "").replace(/_/g, " "));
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
  const own = [...(S.sim ?? S.xy).keys()].filter(themeable);
  const other = own.filter((n) => kindOf(n) === "machine" && !known.has(n)).sort(byTitle);
  if (other.length) out.push({ key: "other", label: "Other machines on your XY", names: other });
  const stock = own.filter((n) => kindOf(n) === "stock");
  const placed = new Set();
  for (const [label, what, re] of XY_GROUPS) {
    const names = stock.filter((n) => !placed.has(n) && re.test(n)).sort(byTitle);
    names.forEach((n) => placed.add(n));
    out.push({ key: "xy-" + what, label, what, names, stub: !connected() && !S.sim && "xy" });
  }
  const field = own.filter((n) => kindOf(n) === "meadow").sort(byTitle);
  if (field.length) out.push({ key: "field", label: "OP-1 Field engines", names: field });
  if (S.sim) {
    const placed = new Set(out.flatMap((g) => g.names));
    const more = [...S.sim.keys()].filter((n) => n.endsWith(".svg") && !placed.has(n) && !SKIP.test(n)).sort(byTitle);
    if (more.length) out.push({ key: "field-files", label: "Field screens", names: more });
  }
  return onlyXY ? out.filter((g) => g.names.length) : out;
}
const listed = () => screens().flatMap((g) => g.names);
const hasFieldEngines = () => [...(S.sim ?? S.xy).keys()].some((n) => kindOf(n) === "meadow");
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
const themeFor = (name) => Layout.themeOn(S, themeById(S.global), name);
function screenTint(name) {
  const c = name && themeById(S.global)?.screens?.[name]?.tint;
  return typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c) ? c.toUpperCase() : (S.tint || "#3C7FA0");
}
function tintPack(c) {
  return { id: "tint", base: "look", ramp: { bg: tintColor(c, 0), mid: c.toUpperCase(), fg: tintColor(c, 0xcd) } };
}
function shownTheme(name) {
  if (S.mode !== "advanced" && S.look === "original") return { id: "original", base: "stock" };
  if (S.mode !== "advanced" && S.look === "grey") return { id: "grey", base: "stock" };
  if (S.mode !== "advanced" && S.look === "tint") return tintPack(screenTint(name));
  const t = themeFor(name);
  if (S.mode === "advanced" || !t.swatches) return t;
  const copy = { ...t };
  delete copy.swatches;
  return copy;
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

function editable() {
  const t = themeById(S.global);
  if (t.user && !t.port) return t;
  const copy = { id: newId(), user: true, group: "Mine", name: t.port ? `${titleOf(S.screen)} · Meadow` : t.name + "*",
                 ramp: t.knobs ? structuredClone(t.ramp) : { bg: "#000000", mid: null, fg: "#CED1C3" },
                 knobs: structuredClone(familiesOf(t)), overrides: structuredClone(t.overrides ?? {}),
                 ...(t.swatches ? { swatches: { ...t.swatches } } : {}), ...(t.screens ? { screens: structuredClone(t.screens) } : {}),
                 ...(t.swaps ? { swaps: structuredClone(t.swaps) } : {}), ...(t.layout ? { layout: structuredClone(t.layout) } : {}) };
  const slots = palette16(S.custom);
  if (slots.some(Boolean)) copy.palette = slots;
  else if (t.palette) copy.palette = palette16(t.palette);
  S.themes.unshift(copy);
  S.global = copy.id; S.picks = {};
  if (t.port) portThemes.delete(t.machine);
  askName(copy, t.name);
  return copy;
}
function editHere() {
  const e = editable(), sets = structuredClone(Layout.setsOn(S, e, S.screen));
  sets.forEach((f, k) => { if (!e.screens?.[S.screen]?.knobs?.[k] || e.layout?.screens?.[S.screen]?.[k]) Layout.setExact(e, S.screen, k, f); });
  return e.screens[S.screen];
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
    const swap = (o) => { if (o.knobs) o.knobs = o.knobs.map((f) => f?.map((c) => (c.toUpperCase() === was ? now : c)) ?? null); if (o.ramp) for (const r of ["bg", "mid", "fg"]) if (o.ramp[r]?.toUpperCase() === was) o.ramp[r] = now; };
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
    const e = editable(), h = e.screens[S.screen], sets = structuredClone(Layout.setsOn(S, e, S.screen));
    if ("ramp" in h) e.ramp = h.ramp;
    sets.forEach((f, k) => Layout.setWhole(S, e, k, f));
    delete e.screens[S.screen]; Layout.backToTheme(S, e, S.screen);
    status(`${e.name}: these colours on every screen.`); changed();
  };
  $("spread-back").onclick = () => { const e = editable(); delete e.screens[S.screen]; Layout.backToTheme(S, e, S.screen); status(`${titleOf(S.screen)} back to the pack's colours.`); changed(); };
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
const greyCache = new Map();
function asGrey(name, src) {
  const key = name + "\u0000" + src.length;
  if (!greyCache.has(key)) greyCache.set(key, greyscalePaints(src));
  return greyCache.get(key);
}
function render(name, theme, quick = false, own = false) {
  const m = machineOf(name), probed = m ? Kit.probedNow(m) : null;
  const look = own || S.mode === "advanced" ? "multi" : (S.look || "multi");
  const module = !quick && m && probed && m.preview?.wasm && !m.preview.dot ? compiled.get(m.id) : null;
  if (!quick && m && probed && m.preview?.wasm && !m.preview.dot && !module) moduleOf(m).then(() => { cache.clear(); if (S.screen === name) drawStage(); }).catch(() => {});
  const tint = look === "tint" ? screenTint(name) : "";
  const key = [name, look, tint, own ? 1 : 0, JSON.stringify(theme), own ? "" : JSON.stringify(themeById(S.global)?.swaps?.[name] ?? {}), JSON.stringify(S.tags[name] ?? {}), probed ? 1 : 0, module ? 1 : 0].join("\u0000");
  if (cache.has(key)) return cache.get(key);
  const src = srcOf(name);
  let out = src;
  try {
    if (!src) out = src;
    else if (look === "original") out = src;
    else if (look === "grey") out = asGrey(name, src);
    else if (look === "tint") out = asOnXY(name, theme, look, tint) ?? tintGreys(src, tint || "#3C7FA0");
    else if (theme.base === "stock" || !usable(theme)) out = src;
    else if (S.painted[name]?.theme && theme.knobs && kindOf(name) === "stock" && !S.sim?.has(name)) out = repaint(name, S.xy.get(name), S.painted[name].theme, theme, ctxFor(name));
    else if (kindOf(name) === "meadow") out = recolourFieldEngine(name, src, theme, ctxFor(name));
    else if (kindOf(name) === "machine") out = recolourMachine(name, src, m, probed, theme, { ...ctxFor(name), drawn: module ? (svg) => drawnStates(m, module, svg) : null });
    else out = recolourStock(name, src, theme, ctxFor(name));
    failed.delete(name + (theme?.id ?? look));
    out = applySwaps(name, out, own ? theme : themeById(S.global));
  } catch (e) { console.error(name, e); failed.add(name + (theme?.id ?? look)); }
  if (cache.size > 800) cache.clear();
  cache.set(key, out);
  return out;
}
function asOnXY(name, theme, look = S.look, tint = "") {
  const by = S.painted[name];
  if (!by || kindOf(name) !== "stock") return null;
  if (look === "tint") return by.tint === (tint || screenTint(name)) ? S.xy.get(name) : null;
  if (look !== "multi" || !by.theme || !sameColours(by.theme, theme)) return null;
  const base = themeById(S.global);
  return theme.overrides?.[name] || base?.swaps?.[name] || S.tags[name] ? null : S.xy.get(name);
}
function expandHex(m) {
  let h = m.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return /^[0-9A-Fa-f]{6}$/.test(h) ? "#" + h.toUpperCase() : null;
}
function applySwaps(name, text, theme) {
  const map = theme?.swaps?.[name];
  if (!map || !text) return text;
  return text.replace(/#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b/g, (m) => { const hex = expandHex(m); return hex && map[hex] ? map[hex] : m; });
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
  const gen = (host._gen = (host._gen || 0) + 1);
  const text = render(name, theme, true), m = machineOf(name), ground = groundOf(theme);
  if (!m?.preview?.wasm || !Kit.probedNow(m)) { if (host._gen === gen) draw(host, text, ground); return; }
  try {
    if (!snaps.has(text)) { snaps.set(text, snapshot(m, await moduleOf(m), text, template())); if (snaps.size > 300) snaps.clear(); }
    if (running.has(host) || host._gen !== gen) return;
    draw(host, snaps.get(text), ground);
  } catch { if (host._gen === gen) draw(host, text, ground); }
}
const lazy = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { lazy.unobserve(e.target); e.target._draw?.(); }
}, { rootMargin: "200px" });

const TICK_MS = 100;
const ENGINE_CAP = 32;
const BOOT_AT_ONCE = 4;
const engines = new Map();
const running = new Map();
const waiting = new Set();
let motionFrame = 0, thumbTimer = null, pumping = false;
const moving = new IntersectionObserver((entries) => {
  for (const e of entries) e.isIntersecting ? startThumb(e.target) : stopThumb(e.target);
}, { rootMargin: "0px" });
function phaseOf(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 33 + name.charCodeAt(i)) >>> 0;
  return h % 90;
}
function inView(pic) {
  if (!pic.isConnected) return false;
  const r = pic.getBoundingClientRect();
  return r.width > 0 && r.bottom > -20 && r.top < innerHeight + 20;
}
function wasmMachine(name) {
  const m = machineOf(name);
  return m?.preview?.wasm ? m : null;
}
function paintKey(name, theme, own = false) {
  return (own ? "1" : "0") + "\u0000" + JSON.stringify(theme) + "\u0000" + (own ? "" : JSON.stringify(themeById(S.global)?.swaps?.[name] ?? {}));
}
function showStill(pic) {
  const a = pic._anim; if (!a) return;
  try { draw(pic, render(a.name, a.theme, true, !!a.own), groundOf(a.theme)); } catch {  }
}
function attachPic(eng, pic) {
  const a = pic._anim; if (!eng.live || !a || !pic.isConnected) return;
  const theme = a.theme, text = render(a.name, theme, true, !!a.own);
  if (!text) return;
  if (pic._svg) eng.live.detach?.(pic._svg);
  const svg = draw(pic, text, groundOf(theme));
  if (!svg) return;
  eng.live.attach(svg, text);
  pic._svg = svg; pic._key = paintKey(a.name, theme, !!a.own);
}
function mountAll(eng) {
  for (const pic of [...eng.pics]) if (pic.isConnected) attachPic(eng, pic);
  thumbTimer ??= setInterval(tickThumbs, TICK_MS);
}
async function bootEngine(eng) {
  if (engines.get(eng.name) !== eng || eng.live) return;
  const sample = eng.pics.values().next().value;
  const theme = sample?._anim?.theme;
  if (!theme) return;
  const name = eng.name, m = machineOf(name);
  try {
    if (wasmMachine(name)) {
      const module = await moduleOf(m);
      if (engines.get(name) !== eng || eng.live) return;
      eng.live = m.preview.dot ? new DotLive(m, module, eng.st, { driven: true }) : new Live(m, module, template(), eng.st, { driven: true });
    } else if (fieldMachine(name)) {
      const fm = fieldMachine(name);
      eng.live = new Live(fm, null, template(), eng.st, { player: new MotionPlayer(fm.preview.motion, fm.preview.graphics), driven: true });
    } else if (kindOf(name) === "meadow" && FIELD_RIGS[name.replace(/\.svg$/, "")]) {
      eng.live = new RigLive(name.replace(/\.svg$/, ""), FIELD_RIGS[name.replace(/\.svg$/, "")], eng.st, { driven: true });
    } else {
      eng.live = new FakeLive(ownershipFor(name, theme), eng.st, { header: kindOf(name) !== "meadow", driven: true });
    }
    mountAll(eng);
  } catch (e) {
    console.warn("moving picture off:", name, e.message);
    for (const pic of [...eng.pics]) { stopThumb(pic); still(pic, name, pic._anim?.theme); }
  }
}
let bootsRunning = 0;
const bootQueue = [];
function pumpBoots() {
  while (bootsRunning < BOOT_AT_ONCE && bootQueue.length) {
    const run = bootQueue.shift();
    bootsRunning++;
    run().finally(() => { bootsRunning--; pumpBoots(); });
  }
}
function queueBoot(eng) {
  if (eng.live || eng.booting) return;
  eng.booting = true;
  const pending = moduleOf(machineOf(eng.name));
  bootQueue.push(async () => {
    try {
      await pending;
      await bootEngine(eng);
    } catch (e) {
      console.warn("moving picture off:", eng.name, e.message);
      for (const pic of [...eng.pics]) { const theme = pic._anim?.theme; stopThumb(pic); if (theme) still(pic, eng.name, theme); }
    } finally { eng.booting = false; }
  });
  pumpBoots();
}
function makeEngine(name) {
  const m = machineOf(name);
  const params = Object.assign(Array(8).fill(0x3fffffff), m?.preview?.defaults ?? fieldMachine(name)?.preview?.defaults ?? []);
  return { name, live: null, st: { params, shift: 0, note: 0 }, phase: phaseOf(name), pics: new Set(), started: false };
}
function startThumb(pic) {
  const a = pic._anim; if (!a || running.has(pic)) return;
  if (!srcOf(a.name)) return;
  const { name } = a;
  let eng = engines.get(name);
  if (!eng && engines.size >= ENGINE_CAP) { waiting.add(pic); showStill(pic); return; }
  if (!eng) { eng = makeEngine(name); engines.set(name, eng); }
  if (eng.idle) { cancelAnimationFrame(eng.idle); eng.idle = 0; }
  waiting.delete(pic);
  eng.pics.add(pic);
  running.set(pic, eng);
  if (eng.live) { attachPic(eng, pic); return; }
  if (!eng.started) {
    eng.started = true;
    if (wasmMachine(name)) { showStill(pic); queueBoot(eng); }
    else bootEngine(eng);
  } else showStill(pic);
}
function retintThumb(pic) {
  const eng = running.get(pic), a = pic._anim;
  if (!eng || !a) return;
  const key = paintKey(a.name, a.theme, !!a.own);
  if (pic._key === key) return;
  if (!eng.live) { showStill(pic); pic._key = key; return; }
  try { attachPic(eng, pic); }
  catch (e) { console.warn("retint:", a.name, e.message); stopThumb(pic); startThumb(pic); }
}
function stopThumb(pic) {
  waiting.delete(pic);
  const eng = running.get(pic);
  if (!eng) return;
  running.delete(pic);
  eng.pics.delete(pic);
  if (pic._svg) eng.live?.detach?.(pic._svg);
  pic._svg = null; pic._key = "";
  if (!eng.pics.size) {
    cancelAnimationFrame(eng.idle);
    eng.idle = requestAnimationFrame(() => {
      if (eng.pics.size || engines.get(eng.name) !== eng) return;
      engines.delete(eng.name);
      eng.live?.stop?.();
      eng.live = null;
      if (!engines.size && !bootQueue.length) { clearInterval(thumbTimer); thumbTimer = null; }
      pumpWaiting();
    });
  }
}
function pumpWaiting() {
  if (pumping) return;
  pumping = true;
  try {
    for (const pic of [...waiting]) {
      if (!pic.isConnected || !inView(pic)) { waiting.delete(pic); continue; }
      const name = pic._anim?.name;
      if (!name) { waiting.delete(pic); continue; }
      if (!engines.has(name) && engines.size >= ENGINE_CAP) break;
      waiting.delete(pic);
      startThumb(pic);
    }
  } finally { pumping = false; }
}
function tickThumbs() {
  motionFrame++;
  for (const eng of [...engines.values()]) {
    for (const pic of [...eng.pics]) if (!pic.isConnected) stopThumb(pic);
    if (!eng.live || !eng.pics.size) continue;
    const f = motionFrame + eng.phase;
    for (let k = 0; k < 4; k++) eng.st.params[k] = Math.round(0x7fffffff * (0.5 - 0.5 * Math.cos((f / 90 + k / 4) * 2 * Math.PI)));
    const was = eng.st.note;
    eng.st.note = f % 30 < 12 ? 1 : 0;
    if (eng.st.note && !was) eng.st.serial = ((eng.st.serial ?? 0) + 2) >>> 0;
    try { eng.live.tick(); } catch { for (const pic of [...eng.pics]) stopThumb(pic); }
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
  if (S.mode !== "advanced") {
    const pack = themeById(S.global);
    $("screen-name").textContent = pack?.name || "Theme";
    $("screen-kind").textContent = "";
    $("encoders").replaceChildren();
    $("shift").hidden = $("note").hidden = $("repeat").hidden = true;
    if (panels) { drawSimple(); if (S.screen) offerMeadowVersion(machineOf(S.screen)); }
    else repaintGallery();
    retargetThemePreviews();
    return;
  }
  const name = S.screen;
  if (!name) {
    $("screen").replaceChildren(); $("screen-name").textContent = "No screens yet"; $("screen-kind").textContent = "";
    $("encoders").replaceChildren(); $("palette-editor").replaceChildren(); $("inspect").replaceChildren(); $("simple").replaceChildren(); $("shift").hidden = $("note").hidden = true;
    return;
  }
  const theme = themeFor(name), text = render(name, theme);
  const svg = draw($("screen"), text, groundOf(theme));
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
  if (panels) {
    if (S.mode === "advanced") { drawPalette(); drawMoving(); drawInspect(); showTab(tab); }
    else drawSimple();
    offerMeadowVersion(m);
  }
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
  if (S.mode !== "advanced") { for (const n of stageEls) n.classList.remove("xyc-pulse"); return; }
  for (const n of stageEls) n.classList.remove("xyc-pulse");
  if (k == null && !ids) return;
  const want = ids && new Set(ids);
  stageOwn.forEach((e, i) => { if ((want ? want.has(e.id) : e.knob === k) && stageEls[i]) stageEls[i].classList.add("xyc-pulse"); });
}
$("screen").addEventListener("click", (ev) => {
  if (S.mode !== "advanced") return;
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
for (const id of ["palette-editor", "moving", "inspect", "simple"]) $(id).addEventListener("focusout", () => setTimeout(() => {
  if (!behind || ["palette-editor", "moving", "inspect", "simple"].some((p) => $(p).contains(document.activeElement))) return;
  behind = false;
  if (S.mode === "advanced") { drawPalette(); drawMoving(); drawInspect(); }
  else drawSimple();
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

function applyMode() {
  const simple = S.mode !== "advanced";
  document.body.classList.toggle("mode-simple", simple);
  $("mode-simple").classList.toggle("on", simple);
  $("mode-simple").setAttribute("aria-selected", String(simple));
  $("mode-advanced").classList.toggle("on", !simple);
  $("mode-advanced").setAttribute("aria-selected", String(!simple));
}
function setMode(mode) {
  S.mode = mode === "advanced" ? "advanced" : "simple";
  store.put("mode", S.mode);
  if (S.mode === "simple") { S.selected = null; for (const n of stageEls) n.classList.remove("xyc-sel", "xyc-pulse"); }
  applyMode();
  drawStage();
}
$("mode-simple").onclick = () => setMode("simple");
$("mode-advanced").onclick = () => setMode("advanced");

function editPack() {
  const t = themeById(S.global);
  if (t.base !== "stock") return editable();
  const copy = { id: newId(), user: true, group: "Mine", name: "Stock*", ramp: null,
    knobs: [0, 1, 2, 3].map(() => [...GREY_FAMILY]), overrides: {} };
  const slots = palette16(S.custom);
  if (slots.some(Boolean)) copy.palette = slots;
  S.themes.unshift(copy);
  S.global = copy.id; S.picks = {};
  askName(copy, "Stock");
  return copy;
}
let rampWells = null;
let galleryPics = [];
const GROUP = ["A", "B", "C", "D", "E"];
const LOOKS = [
  ["original", "Original", "The files as they are"],
  ["grey", "Greyscale", "Colours flattened to grey"],
  ["tint", "Tinted", "One colour over that grey"],
  ["multi", "Multicolor", "Five groups"],
];

function groupRow(letter, colour, title, apply) {
  const input = colourInput(colour, apply, title);
  const row = el("div", { className: "group-row" },
    el("label", { className: "who-line" }, el("span", { className: "who", textContent: letter }), input));
  return { input, row };
}
function setLook(look) {

  S.look = look;
  store.put("look", look);
  cache.clear();
  drawStage();
}
const wholeWells = (t) => t.knobs ? [0, 1, 2, 3].map((k) => { const e = Layout.placeAt(S, t, null, k); return Layout.dress(t.knobs[e.set], { ...e, turn: 0 })[2]; })
  : (t.base === "stock" ? [0, 1, 2, 3].map(() => GREY_FAMILY) : familiesOf(t)).map((f) => f[2]);
function paintBoard(e) {
  if (!rampWells?.rows) return;
  const stock = e.base === "stock";
  const ramp = stock ? null : e.ramp ?? null;
  const bg = ramp?.bg || "#000000";
  const values = [bg, ...wholeWells(e)];
  rampWells.rows.forEach((input, i) => { if (document.activeElement !== input) input.value = values[i].toLowerCase(); });
  if (rampWells.note) rampWells.note.hidden = lightness(bg) < 0.5;
}
function themeBoard(pack, { compact = false } = {}) {
  const sec = el("section", { className: "simple-sec theme-board" });
  const bar = el("div", { className: "looks", role: "tablist" });
  for (const [id, label, title] of LOOKS) {
    const b = el("button", { type: "button", className: "btn" + (S.look === id ? " on" : ""), textContent: label, title });
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(S.look === id));
    b.onclick = () => setLook(id);
    bar.append(b);
  }
  if (import.meta.env.DEV) bar.append(simButton());
  sec.append(bar);
  if (compact) { rampWells = null; return sec; }
  const look = S.look || "multi";
  if (look === "original" || look === "grey") {
    rampWells = null;
    sec.append(el("p", { className: "caption", textContent: look === "original"
      ? "Every screen in its own colours."
      : "One grey picture. Pick a grey later, under Tinted or for group A, when you want that." }));
    return sec;
  }
  if (look === "tint") {
    const note = el("p", { className: "caption", textContent: "Light tint: screens the XY fills black itself stay black on the device.", hidden: lightness(S.tint) < 0.5 });
    const input = colourInput(S.tint, (v) => {
      S.tint = v; store.put("tint", v); cache.clear(); note.hidden = lightness(v) < 0.5; drawStage({ panels: false });
    }, "One colour, over the grey");
    rampWells = { note };
    sec.append(el("div", { className: "tint-row" }, el("span", { className: "who", textContent: "Tint" }), input), note);
    return sec;
  }
  const stock = pack.base === "stock";
  const ramp = stock ? null : pack.ramp ?? null;
  const bg = ramp?.bg || "#000000";
  const note = el("p", { className: "caption", textContent: "Light screen: screens the XY fills black itself stay black on the device.", hidden: lightness(bg) < 0.5 });
  const rows = [];
  const groups = el("div", { className: "groups" });
  const a = groupRow("A", bg, "A. Background, from this one colour", (v) => {
    const e = editPack(); e.ramp = rampFromBackground(v); delete e.swatches; paintBoard(e);
  });
  rows.push(a.input);
  groups.append(a.row);
  wholeWells(pack).forEach((well, k) => {
    const letter = GROUP[k + 1];
    const g = groupRow(letter, well, `${letter}. Knob ${k + 1}, from this one colour`, (v) => {
      const e = editPack(); Layout.setWhole(S, e, k, shadesOf(v)); delete e.swatches; paintBoard(e);
    });
    rows.push(g.input);
    groups.append(g.row);
  });
  const turn = el("button", { type: "button", className: "btn small", innerHTML: TURN + "Rotate groups", title: "On every screen: B takes C's colours, C takes D's, D takes E's, E takes B's" });
  turn.onclick = () => arrange(null, (t) => Layout.turnFour(S, t, null));
  groups.append(turn);
  sec.append(groups, ...scopeRows(null), note);
  rampWells = { rows, note };
  return sec;
}
function simButton() {
  const b = el("button", { type: "button", className: "btn small" + (S.sim ? " on" : ""), textContent: S.sim ? "Hide local screens" : "Local screens" });
  b.title = "Dev preview: draw the XY and Field files from this machine";
  b.onclick = () => loadSim(!S.sim, b);
  return b;
}
async function loadSim(on, button) {
  if (!on) {
    S.sim = null; sessionStorage.removeItem("xyc-sim"); cache.clear(); greyCache.clear(); refresh(); return;
  }
  if (button) { button.disabled = true; button.textContent = "Loading screens…"; }
  try {
    const index = await (await fetch("/dev-display/")).json();
    const sim = new Map();
    const take = async (side, name, as) => {
      const text = await (await fetch(`/dev-display/${side}/${encodeURIComponent(name)}`)).text();
      sim.set(as || name, text);
    };
    const jobs = [];
    for (const name of index.xy || []) if (name.endsWith(".svg")) jobs.push(["xy", name, name]);
    const xyNames = new Set(index.xy || []);
    for (const name of index.field || []) {
      if (!name.endsWith(".svg")) continue;
      jobs.push(["field", name, xyNames.has(name) ? "fd-" + name : name]);
    }
    let n = 0;
    async function worker() {
      for (;;) {
        const job = jobs[n++]; if (!job) return;
        await take(job[0], job[1], job[2]);
      }
    }
    await Promise.all([0, 1, 2, 3, 4, 5].map(worker));
    try {
      const pal = sim.get("fd-palette.svg") || sim.get("palette.svg");
      const classic = await (await fetch("/dev-display/field/color-classic.svg")).text();
      if (pal) setFieldColours(readFieldColours(pal, classic));
    } catch (e) { console.warn("Field colours:", e.message); }
    S.sim = sim;
    sessionStorage.setItem("xyc-sim", "1");
    cache.clear(); greyCache.clear();
    loadFieldMotion();
    refresh();
  } catch (e) {
    status("Local screens are not available from this dev server.");
    console.warn(e);
    if (button) { button.disabled = false; button.textContent = "Local screens"; }
  }
}
function screenShot(name) {
  const pic = el("div", { className: "pic" });
  pic.dataset.screen = name;
  const b = el("button", { type: "button", className: "shot" + (name === S.screen ? " on" : ""), ariaLabel: titleOf(name) },
    pic, el("span", { className: "who", textContent: titleOf(name) }));
  pic._anim = { name, get theme() { return shownTheme(name); } };
  pic._draw = () => { pic.style.background = groundOf(themeFor(name)); startThumb(pic); };
  pic.style.background = groundOf(themeFor(name));
  b.onclick = () => openScreen(name);
  galleryPics.push(pic);
  moving.observe(pic);
  return b;
}
function groupWall(g) {
  const sec = el("section", { className: "simple-sec" }, el("h2", { textContent: g.label }));
  if (g.stub) {
    const connect = el("button", { type: "button", className: "btn", textContent: "Connect your XY" });
    connect.onclick = () => openGuide();
    sec.append(el("p", { className: "caption", textContent: `Your XY's own ${g.what}.` }), connect);
    return sec;
  }
  if (!g.names.length) return null;
  const wall = el("div", { className: "wall" });
  for (const name of g.names) wall.append(screenShot(name));
  sec.append(wall);
  return sec;
}
function paintVisible() {
  for (const pic of galleryPics) {
    if (!pic.isConnected) continue;
    const r = pic.getBoundingClientRect();
    if (r.width === 0 || r.bottom < -20 || r.top > innerHeight + 80) continue;
    pic._draw?.();
  }
}
function repaintGallery() {
  for (const [pic] of running) {
    if (!inView(pic)) continue;
    pic.style.background = groundOf(pic._anim.theme);
    retintThumb(pic);
  }
  for (const pic of galleryPics) {
    if (!pic.isConnected || running.has(pic) || !inView(pic)) continue;
    pic.style.background = groundOf(shownTheme(pic.dataset.screen));
    pic._draw?.();
  }
}
function clearScreen(name) {
  const e = themeById(S.global);
  if (e.screens) { delete e.screens[name]; if (!Object.keys(e.screens).length) delete e.screens; }
  Layout.backToTheme(S, e, name);
  if (e.swaps) { delete e.swaps[name]; if (!Object.keys(e.swaps).length) delete e.swaps; }
  S.paint = null; S.paintKey = null;
  cache.clear(); changed();
}
function screenTuned(name) {
  const pack = themeById(S.global), here = pack?.screens?.[name], swaps = pack?.swaps?.[name];
  if (swaps && Object.keys(swaps).length) return true;
  if (here && (here.tint || "ramp" in here)) return true;
  return !!pack?.knobs && Layout.isTouched(S, pack, name);
}
function ownRamp(name, here) {
  return groupRow("A", here.ramp?.bg || "#000000", `${titleOf(name)}, A, background from this one colour`, (v) => {
    const e = editPack(), slot = e.screens?.[name];
    if (!slot) return;
    slot.ramp = rampFromBackground(v);
    delete e.swatches;
  }).row;
}
function ownSection(name, here, parts) {
  const sec = el("section", { className: "simple-sec" }, el("h2", { textContent: titleOf(name) }));
  const controls = el("div", { className: "own-controls" });
  if (here && "ramp" in here) controls.append(ownRamp(name, here));
  (here?.knobs ?? []).forEach((fam, k) => {
    if (!fam) return;
    const letter = GROUP[k + 1];
    controls.append(groupRow(letter, fam[2], `${titleOf(name)}, ${letter}, from this one colour`, (v) => {
      const e = editPack(), slot = e.screens?.[name];
      if (!slot?.knobs) return;
      Layout.setExact(e, name, k, shadesOf(v));
      delete e.swatches;
    }).row);
  });
  if (parts && Object.keys(parts).length) {
    const n = Object.keys(parts).length;
    controls.append(exceptionLine(n === 1 ? "1 part" : `${n} parts`, "own colour", () => {
      const e = editPack(); delete e.overrides?.[name];
      if (e.overrides && !Object.keys(e.overrides).length) delete e.overrides;
      changed();
    }));
  }
  if (here) controls.append(Object.assign(el("button", { type: "button", className: "btn small quiet", textContent: "Shared" }), { onclick: () => clearScreen(name) }));
  sec.append(el("div", { className: "own-layout" }, controls, screenShot(name)));
  return sec;
}
function exceptionLine(name, what, clear) {
  const b = el("button", { type: "button", className: "btn small quiet", textContent: "Shared" });
  b.onclick = clear;
  return el("div", { className: "ex-line" }, el("span", { className: "who", textContent: name }), el("span", { className: "what", textContent: what }), b);
}
function openScreen(name) {
  if (!name || !srcOf(name)) return;
  switching = null;
  S.screen = name; S.detail = name; S.compare = null; S.selected = null; S.paint = null; S.paintKey = null;
  store.put("screen", name);
  drawStage();
}
function colorsOn(name) {
  const text = render(name, shownTheme(name), true);
  if (!text) return [];
  const count = new Map();
  for (const m of text.matchAll(/#([0-9A-Fa-f]{6})\b/g)) {
    const c = "#" + m[1].toUpperCase();
    count.set(c, (count.get(c) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
function colourSpread(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return Math.max(r, g, b) - Math.min(r, g, b);
}
function stopSets(name) {
  const look = S.look || "multi";
  if (look === "tint") {
    const tint = screenTint(name);
    return { Tint: new Set(TINT_LEVELS.map((level) => tintColor(tint, level).toUpperCase())) };
  }
  if (look !== "multi") return {};
  const { fams, ramp } = groupsHere(name);
  const theme = { ramp, knobs: fams };
  const sets = {};
  ["B", "C", "D", "E"].forEach((letter, k) => { sets[letter] = new Set(fams[k].map((c) => c.toUpperCase())); });
  sets.A = new Set([0, 0x32, 0x66, 0xaf, 0xcd, 0xff].map((level) => neutral(theme, level).toUpperCase()));
  for (const c of [ramp?.bg, ramp?.mid, ramp?.fg]) if (c) sets.A.add(c.toUpperCase());
  return sets;
}
function screenFamilies(name) {
  const look = S.look || "multi";
  const sets = stopSets(name);
  const groups = {};
  for (const c of colorsOn(name)) {
    let placed = null;
    for (const letter of ["B", "C", "D", "E", "A", "Tint"]) if (sets[letter]?.has(c)) { placed = letter; break; }
    if (!placed) {
      const grey = colourSpread(c) <= (look === "grey" ? 24 : 12);
      placed = look === "tint" ? "Tint" : grey ? "Greys" : "Colour";
    }
    (groups[placed] ??= []).push(c);
  }
  for (const k of Object.keys(groups)) groups[k] = acrossLight(groups[k], 10);
  return groups;
}
function acrossLight(colours, limit) {
  const sorted = [...colours].sort((a, b) => lightness(a) - lightness(b));
  if (sorted.length <= limit) return sorted;
  const out = [];
  for (let i = 0; i < limit; i++) out.push(sorted[Math.round(i * (sorted.length - 1) / (limit - 1))]);
  return [...new Set(out)];
}
function palette16(list) {
  const out = Array(PALETTE_SLOTS).fill(null);
  if (!Array.isArray(list)) return out;
  for (let i = 0; i < PALETTE_SLOTS && i < list.length; i++) {
    const c = list[i];
    out[i] = typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c) ? c.toUpperCase() : null;
  }
  return out;
}
function saveCustom() {
  S.custom = palette16(S.custom);
  try { sessionStorage.setItem("xyc-custom", JSON.stringify(S.custom)); } catch {  }
  const pack = themeById(S.global);
  if (!pack?.user) return;
  if (S.custom.some(Boolean)) pack.palette = [...S.custom];
  else delete pack.palette;
  save();
}
function screenSlot(name) {
  const e = editPack();
  e.screens ??= {};
  return (e.screens[name] ??= {});
}
function setScreenRamp(name, v) {
  screenSlot(name).ramp = rampFromBackground(v);
  cache.clear();
}
function setScreenKnob(name, k, v) {
  Layout.setExact(editPack(), name, k, shadesOf(v));
  cache.clear();
}
let switching = null;
function arrange(name, change) {
  const t = themeById(S.global), pack = t.knobs ? t : editPack();
  change(pack);
  switching = null; S.paint = null; S.paintKey = null;
  cache.clear(); changed();
}
function scopeRows(name) {
  const t = themeById(S.global), out = [];
  if (!t.knobs || (S.look || "multi") !== "multi") return out;
  const pick = (label, where, to) => {
    const row = el("div", { className: "scope", role: "group", ariaLabel: label }, el("span", { className: "who", textContent: label }));
    for (const [id, text] of [["shared", "Every theme"], ["own", `Only ${t.name}`]]) {
      const b = el("button", { type: "button", className: "btn small" + (where === id ? " on" : ""), textContent: text, ariaPressed: String(where === id) });
      b.onclick = () => { if (where === id) return; const e = editPack(); to(e, id); cache.clear(); status(id === "shared" ? `${label} in every theme.` : `${label} only in ${e.name}.`); changed(); };
      row.append(b);
    }
    out.push(row);
  };
  if (Layout.isArranged(S, t, name) || Layout.arrangedIn(t, name) === "own") pick("Layout", Layout.arrangedIn(t, name), (e, id) => Layout.arrangeIn(S, e, name, id));
  const painted = [0, 1, 2, 3].filter((k) => { const e = Layout.placeAt(S, t, name, k); return e.exact || e.hue || e.strength || e.light || e.each; });
  if (painted.length) pick("Colours", painted.every((k) => Layout.paintedIn(S, t, name, k) === "shared") ? "shared" : "own", (e, id) => painted.forEach((k) => Layout.paintIn(S, e, name, k, id)));
  if (out.length && name) {
    const see = el("button", { type: "button", className: "btn small quiet", textContent: "See it in every theme" });
    see.onclick = () => openCompare([name]);
    out.push(see);
  }
  return out;
}
function openCompare(names) { S.compare = { names }; drawStage(); }
function comparePage() {
  const cur = themeById(S.compare.of ?? S.global), sec = el("section", { className: "simple-sec compare" });
  const names = (S.compare.names ?? [...new Set([...Object.keys(S.layout?.screens ?? {}), ...Object.keys(cur.layout?.screens ?? {}), ...Object.keys(cur.screens ?? {}), ...Object.keys(cur.swaps ?? {})])]).filter((n) => srcOf(n));
  const back = el("button", { type: "button", className: "btn return", textContent: "RETURN" });
  back.onclick = () => { S.compare = null; drawStage(); };
  sec.append(el("div", { className: "screen-head" }, back, el("h2", { textContent: "In every theme" })));
  const said = S.compare.said;
  if (said) sec.append(el("p", { className: "caption", textContent: `${said.arranged.length} screens arranged, ${said.coloured.length} with colour changes worked out for each theme.`
    + (said.stays.length ? ` Only in ${cur.name}: the backgrounds and single colours changed on ${said.stays.map(titleOf).join(", ")}.` : "") }));
  if (!names.length) sec.append(el("p", { className: "caption", textContent: "No screen has a layout of its own yet. Open one and rotate its groups." }));
  const themes = [cur, ...[...S.themes, ...PRESETS].filter((t) => t !== cur && t.knobs)];
  for (const name of names.sort((a, b) => titleOf(a).localeCompare(titleOf(b)))) {
    const strip = el("div", { className: "strip" });
    for (const t of themes) {
      const pic = el("div", { className: "pic" }), b = el("button", { type: "button", className: "shot" + (t === cur ? " on" : ""), title: `Use ${t.name}` }, pic, el("span", { className: "who", textContent: t.name }));
      pic.dataset.screen = name;
      pic._anim = { name, get theme() { return Layout.themeOn(S, t, name); }, own: true };
      pic._draw = () => { pic.style.background = groundOf(pic._anim.theme); startThumb(pic); };
      pic.style.background = groundOf(pic._anim.theme);
      b.onclick = () => { S.compare = null; S.detail = name; S.screen = name; applyTheme(t.id); };
      galleryPics.push(pic); moving.observe(pic); strip.append(b);
    }
    sec.append(el("h3", { textContent: titleOf(name) }), strip);
  }
  return sec;
}
function shareLayout(t) {
  const said = Layout.shareLayout(S, t);
  cache.clear(); S.detail = null; S.compare = { of: t.id, said };
  save(); refresh();
  offerUndo(`${t.name}'s layout is in every theme now.`);
}
const TURN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v4.5h-4.5"/></svg>';
function setScreenTint(name, v) {
  screenSlot(name).tint = v.toUpperCase();
  cache.clear();
}
function groupsHere(name) {
  const pack = themeById(S.global), here = pack.screens?.[name], stock = pack.base === "stock";
  return {
    fams: stock ? [0, 1, 2, 3].map(() => [...GREY_FAMILY]) : pack.knobs ? Layout.setsOn(S, pack, name) : familiesOf(pack),
    ramp: here && "ramp" in here ? here.ramp : (stock ? null : pack.ramp ?? null),
  };
}
function retintStops(row, colours) {
  const buttons = row.querySelectorAll(".swatch-btn");
  colours.forEach((c, i) => {
    const b = buttons[i];
    if (!b) return;
    b.style.background = c;
    b.title = c;
  });
}
function rampStops(colour, fams) {
  const theme = { ramp: rampFromBackground(colour), knobs: fams };
  return [0, 0x32, 0x66, 0xaf, 0xcd, 0xff].map((level) => neutral(theme, level));
}
const TINT_LEVELS = [0x00, 0x19, 0x32, 0x4b, 0x64, 0x7d, 0x96, 0xaf, 0xcd, 0xff];
function writeSwap(name, key, to) {
  to = to.toUpperCase();
  key = key.toUpperCase();
  const e = editPack();
  e.swaps ??= {};
  const map = (e.swaps[name] ??= {});
  if (key === to) delete map[key];
  else map[key] = to;
  if (!Object.keys(map).length) delete e.swaps[name];
  if (!Object.keys(e.swaps).length) delete e.swaps;
  cache.clear();
}
function swapKeyFor(name, shown) {
  const map = themeById(S.global)?.swaps?.[name] ?? {};
  shown = shown.toUpperCase();
  return Object.entries(map).find(([, v]) => String(v).toUpperCase() === shown)?.[0] ?? shown;
}
function replaceSelected(to) {
  if (!S.detail || !S.paintKey) { status("Choose a colour on this screen first."); return; }
  to = to.toUpperCase();
  writeSwap(S.detail, S.paintKey, to);
  S.paint = to;
  save();
  drawStage();
}
function swatchBtn(c, title, click) {
  const b = el("button", { type: "button", className: "swatch-btn", title });
  b.style.background = c;
  b.onclick = click;
  return b;
}
function screenPalette(name) {
  const box = el("div", { className: "palette" });
  const look = S.look || "multi";
  if (look === "multi" || look === "tint") {
    const global = el("div", {}, el("h3", { textContent: "Global" }));
    if (look === "tint") {
      const tint = screenTint(name);
      const row = el("div", { className: "grad" }, el("span", { className: "who", textContent: "Tint" }));
      row.append(colourInput(tint, (v) => {
        setScreenTint(name, v);
        retintStops(row, TINT_LEVELS.map((level) => tintColor(v, level)));
      }, "This screen's tint, over the grey"));
      for (const c of TINT_LEVELS.map((level) => tintColor(tint, level))) row.append(swatchBtn(c, c, () => replaceSelected(c)));
      global.append(row);
    } else {
      const { fams, ramp } = groupsHere(name);
      const aRow = el("div", { className: "grad" }, el("span", { className: "who", textContent: "A" }));
      aRow.append(colourInput(ramp?.bg || "#000000", (v) => {
        setScreenRamp(name, v);
        retintStops(aRow, rampStops(v, fams));
      }, "A. This screen's background, from this one colour"));
      for (const c of [0, 0x32, 0x66, 0xaf, 0xcd, 0xff].map((level) => neutral({ ramp, knobs: fams }, level))) aRow.append(swatchBtn(c, c, () => replaceSelected(c)));
      global.append(aRow);
      fams.forEach((fam, k) => {
        const letter = GROUP[k + 1], from = switching?.name === name ? switching.k : null;
        const pick = el("button", { type: "button", className: "who switch" + (from === k ? " on" : ""), textContent: letter,
          title: from == null ? `Switch group ${letter} with another` : from === k ? "Leave it where it is" : `Switch ${GROUP[from + 1]} and ${letter}` });
        pick.ariaLabel = pick.title; pick.ariaPressed = String(from === k);
        pick.onclick = () => {
          if (from == null || from === k) { switching = from === k ? null : { name, k }; drawStage(); return; }
          arrange(name, (t) => Layout.switchTwo(S, t, name, from, k));
          status(`${GROUP[from + 1]} and ${letter} switched on this screen.`);
        };
        const row = el("div", { className: "grad" }, pick);
        row.append(colourInput(fam[2], (v) => {
          setScreenKnob(name, k, v);
          retintStops(row, shadesOf(v));
        }, `${GROUP[k + 1]}. This screen only, from this one colour`));
        for (const c of fam) row.append(swatchBtn(c, c, () => replaceSelected(c)));
        const turn = el("button", { type: "button", className: "turn", innerHTML: TURN, title: `Rotate ${letter}'s shades`, ariaLabel: `Rotate ${letter}'s shades` });
        turn.onclick = () => arrange(name, (t) => Layout.turnShades(S, t, name, k));
        row.append(turn);
        global.append(row);
      });
      const all = el("button", { type: "button", className: "btn small", innerHTML: TURN + "Rotate groups", title: "B takes C's colours, C takes D's, D takes E's, E takes B's" });
      all.onclick = () => arrange(name, (t) => Layout.turnFour(S, t, name));
      global.append(el("div", { className: "arrange" }, all, el("span", { className: "caption",
        textContent: switching?.name === name ? `Now tap the group to switch with ${GROUP[switching.k + 1]}.` : "Or tap two letters to switch them." })), ...scopeRows(name));
    }
    global.append(el("p", { className: "caption", textContent: "Rotating and switching change this screen in every theme, each in its own colours. A colour you pick changes it in this theme only. A step replaces the colour you last chose below." }));
    box.append(global);
  }
  const families = screenFamilies(name);
  const here = el("div", {}, el("h3", { textContent: "This screen" }));
  const order = ["A", "B", "C", "D", "E", "Tint", "Greys", "Colour"];
  if (!order.some((letter) => families[letter]?.length)) here.append(el("p", { className: "caption", textContent: "No colours in this picture." }));
  for (const letter of order) {
    const used = families[letter];
    if (!used?.length) continue;
    const row = el("div", { className: "grad" }, el("span", { className: "who", textContent: letter }));
    for (const c of used) {
      const key = swapKeyFor(name, c);
      const input = colourInput(c, (v) => { writeSwap(name, key, v); S.paint = v; S.paintKey = key; }, `${letter}, ${c}`);
      if (S.paintKey === key) input.classList.add("on");
      input.addEventListener("pointerdown", () => {
        S.paint = c; S.paintKey = key;
        for (const n of here.querySelectorAll("input, .well")) n.classList.remove("on");
        input.classList.add("on");
      });
      row.append(input);
    }
    here.append(row);
  }
  here.append(el("p", { className: "caption", textContent: "Each colour sits with the group it comes from, dark to light. Greys that are still grey stay listed. A colour used more than once changes in each place." }));
  const mine = el("div", {}, el("h3", { textContent: "Custom palette" }));
  const mineRow = el("div", { className: "swatch-row" });
  let chosen = null;
  for (let i = 0; i < PALETTE_SLOTS; i++) {
    const c = S.custom[i], on = S.slot === i;
    const b = el("button", {
      type: "button",
      className: "swatch-btn" + (on ? " on" : "") + (c ? "" : " empty"),
      title: c ? `Custom ${i + 1}, ${c}` : `Custom ${i + 1}, empty`,
      ariaLabel: c ? `Custom palette ${i + 1}, ${c}` : `Custom palette ${i + 1}, empty`,
      ariaPressed: String(on),
    });
    if (c) b.style.background = c;
    b.onclick = () => {
      if (S.slot == null || S.slot === i) { S.slot = S.slot === i ? null : i; drawStage(); return; }
      if (!c) { S.slot = i; drawStage(); return; }
      S.custom[S.slot] = c;
      saveCustom();
      drawStage();
    };
    if (on) chosen = b;
    mineRow.append(b);
  }
  if (S.slot != null) {
    const i = S.slot, start = (S.custom[i] || "#7A7A7A").toUpperCase();
    const well = colourInput(start, (v) => {
      if (!S.custom[i] && v === start) return;
      S.custom[i] = v;
      if (chosen) { chosen.style.background = v; chosen.classList.remove("empty"); chosen.title = `Custom ${i + 1}, ${v}`; }
      saveCustom();
    }, "Set the chosen custom colour");
    well.classList.add("slot-well", "on");
    mineRow.prepend(well);
  }
  const customNote = S.slot == null
    ? "Sixteen slots. Choose one, then a filled slot to copy that colour onto it. The well sets the chosen slot."
    : `Slot ${S.slot + 1} is chosen. Click a filled slot to copy it here, or set this slot with the well. Click the chosen slot again to let go.`;
  mine.append(mineRow, el("p", { className: "caption", textContent: customNote }));
  box.append(here, mine);
  return box;
}
function screenPage(name) {
  const sec = el("section", { className: "simple-sec screen-page" });
  const back = el("button", { type: "button", className: "btn return", textContent: "RETURN" });
  back.onclick = () => { S.detail = null; S.paint = null; S.paintKey = null; drawStage(); };
  const follow = el("button", {
    type: "button", className: "btn small follow", textContent: "Follow theme",
    disabled: !screenTuned(name), title: "Use the theme's colours on this screen again",
  });
  follow.onclick = () => { if (screenTuned(name)) clearScreen(name); };
  const pic = el("div", { className: "pic" });
  pic.dataset.screen = name;
  pic._anim = { name, get theme() { return shownTheme(name); } };
  pic._draw = () => { pic.style.background = groundOf(shownTheme(name)); startThumb(pic); };
  pic.style.background = groundOf(shownTheme(name));
  galleryPics.push(pic);
  moving.observe(pic);
  const colours = el("div", { className: "screen-colours" });
  const fixed = fieldFixedNote(name);
  if (fixed) colours.append(fixed);
  colours.append(screenPalette(name));
  sec.append(el("div", { className: "screen-stage" }, el("div", { className: "screen-head" }, back, el("h2", { textContent: titleOf(name) }), follow), el("div", { className: "screen-hero" }, pic)), colours);
  return sec;
}
let wallScroll = 0;
function drawSimple() {
  const host = $("simple");
  const pane = host.closest(".pane-body");
  const wasEditing = !!pane?.querySelector(".screen-page");
  const colourScroll = pane?.querySelector(".screen-colours")?.scrollTop ?? 0;
  if (pane && !wasEditing) wallScroll = pane.scrollTop;
  host.replaceChildren();
  galleryPics = [];
  rampWells = null;
  if (S.mode === "advanced") return;
  const pack = themeById(S.global);
  $("screen-name").textContent = pack?.name || "Theme";
  $("screen-kind").textContent = "";
  if (S.compare) {
    host.append(comparePage());
    if (pane) pane.scrollTop = 0;
    hookGalleryScroll();
    requestAnimationFrame(paintVisible);
    return;
  }
  const open = S.detail && srcOf(S.detail);
  host.append(themeBoard(pack, { compact: !!open }));
  if (open) {
    host.append(screenPage(S.detail));
    const sc = host.querySelector(".screen-colours");
    if (sc) sc.scrollTop = colourScroll;
    if (pane) pane.scrollTop = 0;
    hookGalleryScroll();
    requestAnimationFrame(paintVisible);
    return;
  }
  for (const g of screens()) { const sec = groupWall(g); if (sec) host.append(sec); }
  const names = [...new Set([...Object.keys(pack.screens ?? {}), ...Object.keys(pack.overrides ?? {})])];
  for (const name of names) host.append(ownSection(name, pack.screens?.[name], pack.overrides?.[name]));
  if (pane) pane.scrollTop = wallScroll;
  hookGalleryScroll();
  requestAnimationFrame(paintVisible);
}
let galleryScroll = false;
function hookGalleryScroll() {
  const pane = $("simple").closest(".pane-body");
  if (!pane || pane.dataset.gallery) return;
  pane.dataset.gallery = "1";
  pane.addEventListener("scroll", () => {
    if (galleryScroll || S.mode === "advanced") return;
    galleryScroll = true;
    requestAnimationFrame(() => { galleryScroll = false; if (S.mode !== "advanced") repaintGallery(); });
  }, { passive: true });
}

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
    const sec = el("section", { className: "lib-group" }, el("h3", { textContent: label }));
    if (label === "Presets" && hasFieldEngines())
      sec.append(el("p", { className: "caption field-fixed", textContent: "Field colours and Field classic are fixed. Parts a Field engine paints in its own code, and its accent colours, stay as they are in every theme." }));
    sec.append(grid);
    if (label === "Your themes" && !list.length)
      sec.append(el("div", { className: "caption", textContent: "None yet." }));
    host.append(sec);
  }
  host.scrollTop = top;
}
const THEME_PREVIEW = "ether.svg";
function themePreviewName() {
  return S.screen && srcOf(S.screen) ? S.screen : THEME_PREVIEW;
}
function retargetThemePreviews() {
  for (const pic of cardPics) {
    if (!pic._anim) continue;
    const name = pic._anim.name;
    const eng = running.get(pic);
    pic.dataset.screen = name;
    if (eng?.name === name) continue;
    if (eng) stopThumb(pic);
    pic.style.background = groundOf(pic._anim.theme);
    if (inView(pic)) startThumb(pic);
  }
}
function themeCard(t, on) {
  const pic = el("div", { className: "pic" });
  const card = el("div", { className: "card" + (on ? " on" : ""), tabIndex: 0, role: "button", title: t.note ? `${t.name}. ${t.note}` : `Use ${t.name}` });
  const more = el("button", { className: "more", textContent: "⋯", title: "More", ariaLabel: `More for ${t.name}` });
  more.onclick = (e) => { e.stopPropagation(); cardMenu(card, t); };
  const fixed = t.base === "field";
  const sw = el("div", { className: "swatches", title: "Drag a colour onto a knob row under the screen to use it there" });
  (usable(t) ? knobColours(t) : ["#3a3143", "#3a3143", "#3a3143", "#3a3143"]).forEach((c, k) => {
    const s = el("span", { draggable: true });
    s.style.background = c;
    s.ondragstart = (e) => { e.stopPropagation(); e.dataTransfer.setData("text/x-xy-knob", JSON.stringify({ id: t.id, k })); };
    sw.append(s);
  });
  if (fixed) card.classList.add("locked");
  card.append(pic, el("div", { className: "name" }, el("span", { textContent: t.name }), (t.user || (t.base !== "stock" && !fixed)) ? more : null), sw);
  if (fixed) card.append(el("p", { className: "lock", textContent: t.classic ? "Fixed. Each Field colour is swapped for its classic pair." : "Fixed. The Field's own colours, as installed." }));
  if (t.note) card.append(el("p", { className: "note", textContent: t.note }));
  if (t.inset) card.append(el("img", { className: "inset", src: t.inset, alt: "", title: "As it looks on the OP-1 Field" }));
  card.onclick = () => applyTheme(t.id);
  card.onkeydown = (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); applyTheme(t.id); } };
  pic.dataset.screen = themePreviewName();
  pic._anim = { get name() { return themePreviewName(); }, get theme() { return Layout.themeOn(S, t, themePreviewName()); }, own: true };
  pic._draw = () => { pic.style.background = groundOf(t); startThumb(pic); };
  pic.style.background = groundOf(t);
  cardPics.push(pic);
  moving.observe(pic);
  return card;
}
function redrawCardPreviews() { for (const pic of cardPics) if (running.has(pic)) retintThumb(pic); }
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
  if (t.user) {
    item("Rename", () => renameCard(card, t));
    if (ownLayout(t)) item("Share its layout with every theme", () => shareLayout(t));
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
      open.onclick = () => { openScreen(name); if (phone.matches) showPane("screen"); };
      pic._draw = () => still(pic, name, theme);
      pic._anim = { name, get theme() { return shownTheme(name); } };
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
}
function openGuide() { if (!$("guide").open) $("guide").showModal();  }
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

const paintsKnown = () => {
  const by = new Map(Object.values(S.painted).map((p) => [JSON.stringify(p), p]));
  knowPaints([...by.values()].map((p) => p.theme ?? { tint: (level) => tintColor(p.tint, level) }));
};
async function bringUpOnboard(asRead) {
  const onXY = (n) => (S.device.has(n) ? dec.decode(S.device.get(n)) : "");
  const got = readOnboard(onXY("xy_palette.svg"), onXY("palette.svg"), { presets: PRESETS, shades: shadesOf, ramps: rampFromBackground });
  const by = got?.theme ? { theme: structuredClone({ knobs: got.theme.knobs, ramp: got.theme.ramp }) } : got?.tint ? { tint: got.tint } : null;
  for (const n of Object.keys(S.painted)) if (!S.xy.has(n)) delete S.painted[n];
  for (const n of asRead) { if (by) S.painted[n] = by; else delete S.painted[n]; }
  paintsKnown(); await store.put("painted", S.painted);
  cache.clear(); greyCache.clear(); cleanCache.clear();
  if (!got) return null;
  let says;
  if (got.look === "original") { S.look = "multi"; S.global = "stock"; says = "Your XY is in its own stock colours"; }
  else if (got.look === "grey") { S.look = "grey"; says = "Your XY is in greyscale"; }
  else if (got.look === "tint") { S.look = "tint"; S.tint = got.tint; store.put("tint", S.tint); says = "Showing the tint on your XY"; }
  else {
    S.look = "multi";
    let t = [themeById(S.global), ...S.themes, ...PRESETS].find((x) => sameColours(Layout.themeOn(S, x), got.theme));
    const swaps = {};
    if (S.kit && !t?.user) {
      const plain = t ?? Layout.keepOut(S, { ...got.theme, id: "onboard" }), was = S.global, names = asRead.filter((n) => cleanMachine(n));
      if (!t) S.themes.unshift(plain);
      S.global = plain.id;
      for (const [i, n] of names.entries()) {
        progress(i / names.length, "Reading the theme on your XY…"); await yieldPaint();
        const m = machineOf(n);
        try {
          if (S.xy.get(n) === Kit.composed(S.kit, m) || onXY(n) === Kit.installed(S.kit, m)) continue;
          if (m.preview?.wasm && !m.preview.dot && Kit.probedNow(m)) await moduleOf(m);
          const map = swapsBetween(asInstalled(m, render(n, Layout.themeOn(S, plain, n))), onXY(n));
          if (map && Object.keys(map).length) swaps[n] = map;
        } catch (e) { console.warn("onboard:", n, e.message); }
      }
      progress(null);
      if (!t) S.themes.shift();
      S.global = was; cache.clear();
    }
    if (!t || Object.keys(swaps).length) {
      const names = new Set(S.themes.map((x) => x.name)), stem = t ? `${t.name} (on your XY)` : "From your XY";
      let name = stem; for (let i = 2; names.has(name); i++) name = `${stem} ${i}`;
      t = { ...(t?.knobs ? { ...got.theme, knobs: structuredClone(t.knobs), ramp: structuredClone(t.ramp ?? null) } : Layout.keepOut(S, { ...got.theme })), id: newId(), user: true, group: "Mine", name, ...(Object.keys(swaps).length ? { swaps } : {}) };
      S.themes.unshift(t);
    }
    S.global = t.id; S.picks = {};
    says = `Showing what's on your XY: ${t.name}`;
  }
  S.detail = null; store.put("look", S.look);
  await save();
  return says;
}

let opened;
const ready = new Promise((r) => { opened = r; });
async function takeXY(files) {
  await ready;
  const originals = (await store.get("originals2")) ?? {};
  S.xy.clear(); S.device = new Map(); fontBytes = new Map();
  const refused = [], suspect = [], stale = [], asRead = [];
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
    if (src === bytes) asRead.push(name);
  }
  const found = await bringUpOnboard(asRead);
  if (found) suspect.length = 0;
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
  if (found) notes.unshift(found);
  loadFieldMotion();
  status(notes.join(". ") + ".", { hold: !!found });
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
  if (todo.length) { if (Date.now() > heldUntil) status(`Ready: ${ok} machines measured.` + (bad.length ? ` Could not run: ${bad.join(", ")}.` : "")); refresh(); }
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

function installPack(d) {
  const { themes: added, layout, looks } = readPack(d);
  S.themes = added; S.layout = layout; S.looks = looks; S.compare = null;
  const ids = added.map((t) => t.id);
  const ref = (r) => (Number.isInteger(r) && ids[r] ? ids[r] : typeof r === "string" && PRESETS.some((p) => p.id === currentId(r)) ? currentId(r) : null);
  S.picks = {};
  let all = null;
  if (d.look && typeof d.look === "object") {
    all = ref(d.look.all);
    if (d.look.screens && typeof d.look.screens === "object") {
      for (const [s, r] of Object.entries(d.look.screens)) {
        const id = ref(r);
        if (id && /^[\w.-]+\.svg$/.test(s)) S.picks[s] = id;
      }
    }
  }
  S.global = all && allThemes().some((t) => t.id === all) ? all : "palette-tide";
  S.tags = cleanTags(d.tags ?? {}).tags;
  const from = themeById(S.global)?.palette ?? added.find((t) => t.palette)?.palette;
  if (from) {
    S.custom = palette16(from);
    try { sessionStorage.setItem("xyc-custom", JSON.stringify(S.custom)); } catch {  }
  }
}
async function openFiles(files) {
  let pack = null;
  const refused = [];
  for (const [path, bytes] of files) {
    const name = path.split("/").pop();
    try {
      if ((bytes[0] === 0x1f && bytes[1] === 0x8b) || /^kit\.json(\.gz)?$/i.test(name)) { const kit = await Kit.parseKit(bytes); await Kit.saveKit(kit); takeKit(kit); continue; }
      const d = JSON.parse(dec.decode(bytes));
      if (d?.format !== FORMAT) { refused.push(name); continue; }
      if (pack) { refused.push(name); continue; }
      pack = d;
    } catch { refused.push(name); }
  }
  if (pack) {
    try { installPack(pack); changed(); }
    catch (e) { status(e.message || "That pack could not be read.", { hold: true }); return; }
  }
  const said = [pack && `Opened the theme pack (${S.themes.length} theme${S.themes.length === 1 ? "" : "s"}).`,
    refused.length && `Not a theme pack: ${refused.join(", ")}.`].filter(Boolean).join(" ");
  if (said) status(said, { hold: true });
  const t = pack && [themeById(S.global), ...S.themes].find(ownLayout);
  if (t) {
    const b = el("button", { className: "btn small", textContent: "Share it with every theme" });
    b.onclick = () => shareLayout(t);
    $("status").append(` ${t.name} has its own layout. `, b);
  }
}
$("open-files").onchange = async (e) => { await openFiles(await readPicked(e.target.files)); e.target.value = ""; };
$("save-pack").onclick = () => {
  const ref = (id) => { const i = S.themes.findIndex((t) => t.id === id); return i >= 0 ? i : PRESETS.some((p) => p.id === id) ? id : null; };
  const screens = Object.fromEntries(Object.entries(S.picks).map(([s, id]) => [s, ref(id)]).filter(([, r]) => r != null));
  const look = { all: ref(S.global), screens };
  download(new Blob([packFile(S, { tags: S.tags, look })], { type: "application/json" }), "xy-colours.json");
  status("Saved the theme pack.", { hold: true });
};
function fieldFixedNote(name) {
  if (!hasFieldEngines() || kindOf(name) !== "meadow") return null;
  const t = themeFor(name);
  const text = t.base === "field" && t.classic
    ? "Field classic is fixed: each Field colour is swapped for its classic pair. Parts this engine paints itself, and its accents, stay as they are."
    : t.base === "field"
      ? "Field colours are fixed: this engine keeps the palette it was installed with. Parts it paints itself, and its accents, stay those colours in every theme."
      : "Parts this engine paints in its own code, and its accent colours, stay fixed. The groups colour the rest.";
  return el("p", { className: "caption field-fixed", textContent: text });
}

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
const yieldPaint = () => new Promise((r) => setTimeout(r, 0));
async function wantedMachines() {
  const out = new Map(); lastFailures = [];
  const names = [...S.kit.byFile.keys()];
  for (const [i, name] of names.entries()) {
    await yieldPaint();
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
  const names = [...S.xy.keys()].filter(themeable);
  for (const [i, name] of names.entries()) {
    await yieldPaint();
    progress(names.length ? i / names.length : 1, `Preparing ${titleOf(name)} (${i + 1} of ${names.length})`);
    const t = themeFor(name);
    let bytes;
    if (t.base === "stock" && S.look === "multi" && !S.painted[name] || asOnXY(name, t)) bytes = originals[name]?.bytes ?? S.device.get(name);
    else {
      const m = machineOf(name);
      if (m?.preview?.wasm && !m.preview.dot && Kit.probedNow(m)) await moduleOf(m).catch(() => {});
      const text = render(name, t); if (failed.has(name + t.id)) { lastFailures.push(titleOf(name)); continue; } bytes = enc.encode(text); }
    const now = S.device.get(name);
    if (!now || bytes.length !== now.length || bytes.some((v, i) => v !== now[i])) out.set(name, bytes);
  }
  progress(null);
  return out;
}
const failedNote = () => (lastFailures.length ? ` Left out, could not recolour: ${lastFailures.join(", ")}.` : "");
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
    }
  }
}
$("send").onclick = async (e) => {
  if (!device.supported()) { status("Sending needs Chrome or Edge on a Mac" + "."); return; }
  if (!connected()) { status("Connect your XY first."); return; }
  const button = e.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  status("Preparing the screens…");
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  let files;
  try { files = await wanted(); }
  finally { progress(null); }
  if (!files?.size) { button.disabled = false;  status("Nothing to send. The XY already has every screen as shown." + failedNote()); return; }
  status("Sending the screens…");
  try {
    const { sent, error } = await sendFiles(files, "Sending");
    status(error ? `Stopped after ${sent} of ${files.size}: ${error.message} Restore originals puts back what was replaced.`
                 : "Restart XY to see it in action." + failedNote(), { hold: true });

  } finally { button.disabled = false; progress(null); }
};
$("restore").onclick = async (e) => {
  const button = e.currentTarget, originals = (await store.get("originals2")) ?? {};
  const files = new Map(Object.entries(originals).map(([n, r]) => [n, r.bytes]));
  for (const [n, own] of recolouredOnXY()) if (!files.has(n)) files.set(n, new TextEncoder().encode(own));
  const names = [...files.keys()];
  if (!names.length) { status("Nothing to restore: every screen on the XY is as it came."); return; }
  arm(button, `Restore ${names.length}?`, async () => {
    const { sent, error } = await sendFiles(files, "Restoring", { restoring: true });
    status(error ? `Stopped after ${sent} of ${names.length}: ${error.message}` : "Restart XY to see it in action.");
  });
};

(async () => {
  S.themes = ((await store.get("themes")) ?? []).flatMap((t) => { try { return [{ ...cleanTheme(t), id: t.id, user: true, group: "Mine", ...(t.from ? { from: t.from } : {}), ...(typeof t.spreadFrom === "string" ? { spreadFrom: t.spreadFrom } : {}) }]; } catch { return []; } });
  const layout = await store.get("layout");
  S.layout = Layout.cleanLayout(layout) ?? undefined;
  S.looks = cleanLooks(await store.get("looks"));
  if (!layout) for (const t of S.themes) if (!t.layout) Layout.readArrangement(S, t);
  S.global = currentId((await store.get("global")) ?? "palette-tide");
  S.picks = {};
  S.tags = cleanTags((await store.get("tags")) ?? {}).tags;
  S.screen = (await store.get("screen")) ?? null;
  for (const [n, t] of Object.entries((await store.get("xy")) ?? {})) S.xy.set(n, t);
  for (const [n, b] of Object.entries((await store.get("device")) ?? {})) S.device.set(n, b);
  fontBytes = new Map(Object.entries((await store.get("fonts")) ?? {}));
  S.painted = (await store.get("painted")) ?? {}; paintsKnown();
  await loadFonts();
  const kit = await Kit.loadKit();
  if (kit) { await Kit.withExtras(kit); kit.byFile = new Map(kit.machines.filter((m) => m.artwork).map((m) => [m.id + ".svg", m])); S.kit = kit; }
  S.collapsed = new Set((await store.get("collapsed")) ?? []);
  const shown = (id) => { const th = allThemes().find((x) => x.id === currentId(id)); return th && (!th.needsField || hasFieldEngines()); };
  if (!shown(S.global)) S.global = "palette-tide";
  for (const [k, v] of Object.entries(S.picks)) if (!shown(v)) delete S.picks[k];
  if (!S.screen || !srcOf(S.screen)) S.screen = listed()[0] ?? null;
  if (S.kit || connected()) status(`${listed().length} screens. Pick a theme ${"on the right"}.`);
  loadFieldMotion();
  ensureKit();
  steps.now = stateNow(); drawUndo();
  S.mode = "simple";
  const savedLook = await store.get("look");
  if (["original", "grey", "tint", "multi"].includes(savedLook)) S.look = savedLook;
  const savedTint = await store.get("tint");
  if (typeof savedTint === "string" && /^#[0-9A-Fa-f]{6}$/.test(savedTint)) S.tint = savedTint.toUpperCase();
  if (connected() && !(await store.get("painted"))) {
    const said = await bringUpOnboard([...S.xy.keys()].filter((n) => S.device.has(n) && universal(dec.decode(S.device.get(n))) === S.xy.get(n)));
    if (said) status(said + ".", { hold: true });
  }
  applyMode();
  Object.assign(mine, (await store.get("mycolours")) ?? {}); drawMine();
  refresh();
  probeAll();
  try {
    const raw = sessionStorage.getItem("xyc-custom");
    S.custom = palette16(raw != null ? JSON.parse(raw) : themeById(S.global)?.palette);
  } catch { S.custom = palette16(themeById(S.global)?.palette); }
  if (import.meta.env.DEV && sessionStorage.getItem("xyc-sim") === "1") loadSim(true);
})().finally(() => opened());
