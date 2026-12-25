import * as store from "../app/store.js";
import * as Kit from "../app/kit.js";
import { el } from "../app/draw.js";
import { FORMAT, newId, readPack, packFile, ownLayout, cleanLooks } from "../app/pack.js";
import { download } from "../app/zip.js";
import { cleanTheme, cleanTags, neutral } from "../engine/theme.js";
import { universal } from "../engine/stockmap.js";
import { oklab, rampFromBackground, GREY_FAMILY } from "../engine/colour.js";
import * as Layout from "../engine/layout.js";
import { PRESETS, currentId } from "../presets/index.js";
import * as Screens from "./screens.js";

const $ = (id) => document.getElementById(id);
const MAX = 0x7fffffff, SAVED = "four-knobs", ALL = 0, ONE = 1, THEMES = 2;
const mod = (n, m) => ((n % m) + m) % m;
const S = { themes: [], layout: undefined, looks: undefined, global: "palette-tide", screen: null,
  page: null, choosing: false, changed: false, at: 0, one: null, extra: 0, white: false, action: 0, naming: null, held: false, latched: false, loading: "" };
const shift = () => S.held || S.latched;

const shipped = PRESETS.filter((p) => p.base !== "field");
const themes = () => [...S.themes, ...shipped];
const theme = () => themes().find((t) => t.id === currentId(S.global)) ?? shipped.find((t) => t.id === "palette-tide");
const where = () => (S.page === ONE ? S.screen : null);
const freeName = (stem) => { const names = new Set(themes().map((t) => t.name)); let name = stem.slice(0, 56); for (let i = 2; names.has(name); i++) name = `${stem.slice(0, 56)} ${i}`; return name; };
function copyOf(t, name) {
  const c = { ...cleanTheme({ ramp: null, ...structuredClone(t), knobs: structuredClone(t.knobs ?? Array(4).fill(GREY_FAMILY)) }), id: newId(), user: true, group: "Mine", name };
  S.themes.unshift(c); S.global = c.id;
  return c;
}
const sets4 = (t) => (t.knobs ? t : { ...t, base: undefined, ramp: null, knobs: Array(4).fill(GREY_FAMILY) });
const mine = () => { const t = theme(); return t.user ? t : copyOf(t, freeName(`${t.name} (mine)`)); };

const past = [], future = [];
let run = { key: null, at: 0 };
const now = () => JSON.stringify({ themes: S.themes, layout: S.layout, looks: S.looks, global: S.global });
const back = (s) => { const d = JSON.parse(s); S.themes = d.themes; S.layout = d.layout; S.looks = d.looks; S.global = d.global; S.naming = null; };
function step(key = null) {
  const t = Date.now();
  if (!key || key !== run.key || t - run.at > 900) { past.push(now()); if (past.length > 100) past.shift(); }
  run = { key, at: t }; future.length = 0;
}
function undo() { if (S.naming) { S.naming = null; return; } if (past.length) { future.push(now()); back(past.pop()); run.key = null; } }
function redo() { if (future.length) { past.push(now()); back(future.pop()); run.key = null; } }

const LETTERS = " abcdefghijklmnopqrstuvwxyz0123456789()-";
const ACTIONS = ["copy", "rename", "delete", "share layout"], LOOKS = ["original", "tint", "multi"], LOOK_WORDS = { original: "original", tint: "tinted", multi: "multi", all: "as all" };
const TINT = "#3C7FA0", GROUND = ["bg", "mid", "fg"], GROUND_WORDS = ["back", "middle", "text"];
const editing = () => (S.page === ALL || S.page === ONE) && !S.choosing;
const can = (a) => (a === 1 || a === 2 ? !!theme().user : a === 3 ? ownLayout(theme()) : true);
const lookOf = (name) => { const l = (name && S.looks?.screens?.[name]) ?? S.looks?.all ?? { look: "multi" }; return l.look === "tint" ? { look: "tint", tint: l.tint ?? S.looks?.all?.tint ?? TINT } : { look: l.look }; };
const look = () => lookOf(where());
function setLook(change) {
  const name = where(), l = (S.looks ??= {});
  if (!name) l.all = { ...l.all, ...look(), ...change };
  else if (change.look === "all") { if (l.screens) delete l.screens[name]; }
  else (l.screens ??= {})[name] = { ...look(), ...change };
  S.looks = cleanLooks(l);
}
const place = (k = S.at) => Layout.placeAt(S, sets4(theme()), where(), k);
const arrangedWhere = () => Layout.arrangedIn(theme(), where());
const paintedWhere = () => Layout.paintedIn(S, sets4(theme()), where(), S.at);
const placeName = () => (S.page === ONE ? Screens.titleOf(S.screen) : "All screens");
const rampNow = () => Layout.themeOn(S, sets4(theme()), where()).ramp;
const swapsNow = () => theme().swaps?.[S.screen] ?? {};

let ownKey = "", ownList = [];
function extras() {
  if (S.page !== ONE || S.choosing || look().look !== "multi" || !theme().knobs || !Screens.has(S.screen)) return [];
  const t = Layout.themeOn(S, { ...theme(), swaps: undefined }, S.screen), text = Screens.painted(S.screen, t), swaps = Object.keys(swapsNow());
  const key = text.length + JSON.stringify([S.screen, t.knobs, t.ramp, swaps]);
  if (key === ownKey) return ownList;
  const known = new Set(t.knobs.flat().map((c) => c.toUpperCase()));
  for (let l = 0; l < 256; l++) known.add(neutral(t, l).toUpperCase());
  const count = new Map(swaps.map((c) => [c, 1e6]));
  for (const [c] of text.matchAll(/#[0-9A-Fa-f]{6}\b/g)) { const C = c.toUpperCase(); if (count.has(C) || !known.has(C)) { const [, a, b] = oklab(C); if (count.has(C) || Math.hypot(a, b) > 0.02) count.set(C, (count.get(C) ?? 0) + 1); } }
  ownKey = key; ownList = [...count].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([c]) => c);
  return ownList;
}
const rows = () => { const l = look().look; return l === "original" ? ["look"] : l === "tint" ? ["look", "tint"] : ["look", 0, 1, 2, 3, "ground", ...(extras().length ? ["own"] : [])]; };
function settle() {
  if (!editing()) return;
  const r = rows();
  if (!r.includes(S.at)) { S.at = r.length === 7 || r.length === 6 ? 0 : r.at(-1); S.one = null; }
  if (S.at === "own") S.extra = Math.min(S.extra, extras().length - 1);
}

let memo = { hex: null };
function polar(hex) {
  if (memo.hex === hex) return memo;
  const [L, a, b] = oklab(hex), C = Math.hypot(a, b);
  return { hex, h: C < 0.004 ? 0 : mod(Math.round((Math.atan2(b, a) * 180) / Math.PI), 360), c: Math.round(C / 0.003), l: Math.round(L * 100) };
}
function moved(hex, k, n) {
  const p = { ...polar(hex) };
  if (k === 1) p.h = mod(p.h + 3 * n, 360);
  if (k === 2) p.c = Math.max(0, Math.min(100, p.c + 2 * n));
  if (k === 3) p.l = Math.max(0, Math.min(100, p.l + n));
  if (k === 1 && p.c < 4) p.c = 16;
  if (k < 3 && p.c && p.l < 12) p.l = 16;
  if (k < 3 && p.c && p.l > 97) p.l = 92;
  p.hex = Layout.shown(p.l / 100, p.c * 0.003, (p.h * Math.PI) / 180);
  memo = p; return p.hex;
}
function colourNow() {
  if (S.at === "tint") return look().tint;
  if (S.at === "own") { const key = extras()[S.extra]; return swapsNow()[key] ?? key; }
  const r = rampNow() ?? { bg: "#000000", mid: null, fg: "#CDCDCD" };
  return S.one == null ? r.bg : r[GROUND[S.one]] ?? neutral({ ramp: r }, 0x66);
}
function setColour(hex) {
  if (S.at === "tint") { setLook({ look: "tint", tint: hex }); return; }
  const t = mine();
  if (S.at === "own") {
    const key = extras()[S.extra], all = (t.swaps ??= {}), map = (all[S.screen] ??= {});
    if (key === hex) delete map[key]; else map[key] = hex;
    return;
  }
  const now = Layout.themeOn(S, t, where()).ramp;
  const ramp = S.one == null ? (hex === "#000000" ? null : rampFromBackground(hex)) : { bg: "#000000", fg: "#CDCDCD", ...now, mid: now?.mid ?? null, [GROUND[S.one]]: hex };
  if (where()) ((t.screens ??= {})[S.screen] ??= {}).ramp = ramp; else t.ramp = ramp;
}

const whose = (w) => (w === "own" ? `only in ${theme().name}` : "in every theme");
const shadeWord = () => (S.one == null ? "" : `, shade ${S.one + 1}`);
const chosen = () => { const all = Screens.listed().flatMap(([, l]) => l); return S.changed ? all.filter((n) => touched(n) || n === S.screen) : all; };

function turn(k, n) {
  if (S.page == null) {
    const p = stateOf(S.screen).params, i = k + (shift() ? 4 : 0);
    p[i] = Math.max(0, Math.min(MAX, p[i] + Math.round((n * MAX) / 50)));
    return;
  }
  if (S.naming) {
    const w = S.naming;
    if (k === 0) w.at = Math.max(0, Math.min(23, w.at + n));
    if (k === 1) { while (w.name.length <= w.at) w.name.push(" "); w.name[w.at] = LETTERS[mod(LETTERS.indexOf(w.name[w.at].toLowerCase()) + n, LETTERS.length)]; }
    return;
  }
  if (S.page === THEMES) {
    if (k === 0) pickTheme(n);
    if (k === 1) S.action = Math.max(0, Math.min(ACTIONS.length - 1, S.action + n));
    return;
  }
  if (S.choosing) {
    if (k === 0) walk(n);
    if (k === 1) S.changed = n > 0;
    return;
  }
  settle();
  const r = rows(), set = typeof S.at === "number", multi = r.length > 2;
  if (k === 0 && !shift()) { const to = r[Math.max(0, Math.min(r.length - 1, r.indexOf(S.at) + n))]; if (to !== S.at) { S.at = to; S.one = null; S.extra = 0; } return; }
  if (S.at === "look" && !shift()) {
    if (k !== 1) return;
    const own = where() && S.looks?.screens?.[S.screen], options = where() ? ["all", ...LOOKS] : LOOKS, i = options.indexOf(where() && !own ? "all" : look().look);
    const to = options[Math.max(0, Math.min(options.length - 1, i + n))];
    if (to !== options[i]) { step("look" + where()); setLook({ look: to }); say(`${placeName()}: ${LOOK_WORDS[to]}.`); }
    return;
  }
  if (shift()) {
    if (!multi || k === 3 || (k && !set)) return;
    if (!theme().knobs) mine();
    step([S.page, S.screen, S.at, "shift", k].join());
    if (k === 0) { Layout.turnFour(S, theme(), where(), n); say(`${placeName()}: the four turned round ${whose(arrangedWhere())}.`); }
    if (k === 1) { const t = place().exact ? mine() : theme(), e = Layout.placeAt(S, t, where(), S.at); Layout.useSet(S, t, where(), S.at, e.set + n); say(`${placeName()}: knob ${S.at + 1} uses set ${place().set + 1} ${whose(arrangedWhere())}.`); }
    if (k === 2) { Layout.turnShades(S, theme(), where(), S.at, n); say(`${placeName()}: set ${S.at + 1}'s shades rotated ${whose(place().exact ? "own" : arrangedWhere())}.`); }
    return;
  }
  step([S.page, S.screen, S.at, S.one, S.extra, k].join());
  if (!set) { setColour(moved(colourNow(), k, n)); say(""); return; }
  const t = !theme().knobs || paintedWhere() === "own" ? mine() : theme(), e = Layout.placeAt(S, t, where(), S.at), on = S.one == null ? e : e.each?.[mod(S.one + e.turn, 5)] ?? {};
  const field = ["", "hue", "strength", "light"][k], change = { [field]: (on[field] ?? 0) + [0, 3, 0.04, 0.02][k] * n };
  if (k === 1 && !on.strength && Layout.isGrey(shadesUnder(t, e))) change.strength = 0.6;
  Layout.paint(S, t, where(), S.at, change, S.one);
  say(`${placeName()}: set ${S.at + 1}${shadeWord()} changed ${whose(paintedWhere())}.`);
}
function shadesUnder(t, e) { const fam = e.exact ?? (where() ? Layout.setsOn(S, t) : t.knobs)[e.set]; return S.one == null ? fam : [fam[mod(S.one + e.turn, 5)]]; }
function pickTheme(n) {
  const list = themes(), i = Math.max(0, Math.min(list.length - 1, list.indexOf(theme()) + n));
  if (list[i] === theme()) return;
  step("theme"); S.global = list[i].id;
  if (S.looks?.all && S.looks.all.look !== "multi") S.looks = cleanLooks({ ...S.looks, all: { ...S.looks.all, look: "multi" } });
}
function walk(n) { const list = chosen(), i = list.indexOf(S.screen); if (list.length) S.screen = list[Math.max(0, Math.min(list.length - 1, i + n))]; }

function nudge(n) {
  if (S.page == null || S.naming) return;
  if (S.page === THEMES) { pickTheme(7 * n); return; }
  if (S.choosing) { walk(12 * n); return; }
  settle();
  if (S.at === "own") { S.extra = Math.max(0, Math.min(extras().length - 1, S.extra + n)); return; }
  const last = S.at === "ground" ? 2 : typeof S.at === "number" ? 4 : -1, to = Math.max(-1, Math.min(last, (S.one ?? -1) + n));
  S.one = to < 0 ? null : to;
}

function push(k) {
  if (S.page == null) return;
  if (S.naming) { if (k === 1) named(); return; }
  if (S.page === THEMES) { if (k === 1) act(); return; }
  if (S.choosing) { S.choosing = false; settle(); say(`Now changing ${Screens.titleOf(S.screen)}, and no other screen.`); return; }
  settle();
  if (k === 0 && !shift()) { blink(); return; }
  if (rows().length < 3 || S.at === "look") return;
  const name = where();
  if (shift()) {
    if (k === 3) return;
    step(); const t = mine(), to = Layout.arrangedIn(t, name) === "own" ? "shared" : "own";
    Layout.arrangeIn(S, t, name, to); say(`${placeName()}: the sets are placed ${whose(to)}.`); return;
  }
  if (typeof S.at !== "number") { say("Backgrounds and a screen's own colours are always for this theme."); return; }
  const e = place();
  if (!(e.exact || e.hue || e.strength || e.light || e.each)) { say("Turn it first: this set has no colour change here yet."); return; }
  step(); const t = mine(), to = paintedWhere() === "own" ? "shared" : "own";
  Layout.paintIn(S, t, name, S.at, to); say(`${placeName()}: set ${S.at + 1}'s colour is ${whose(to)}.`);
}
function act() {
  if (!can(S.action)) return;
  const t = theme();
  if (S.action === 0) { step(); copyOf(t, freeName(t.name.replace(/ \d+$/, ""))); say(`Copied. You are on the copy, ${theme().name}.`); }
  if (S.action === 1) S.naming = { name: [...t.name].slice(0, 24), at: 0 };
  if (S.action === 2) { step(); const i = themes().indexOf(t); S.themes = S.themes.filter((x) => x !== t); S.global = themes()[Math.min(i, themes().length - 1)].id; say(`${t.name} deleted. M4 brings it back.`); }
  if (S.action === 3) { step(); const said = Layout.shareLayout(S, t); say(`${t.name}'s layout is in every theme: ${said.arranged.length} screens arranged, ${said.coloured.length} with colour changes.`); }
}
function named() {
  const name = S.naming.name.join("").trim(); S.naming = null;
  if (name && name !== theme().name) { step(); theme().name = name.slice(0, 60); say(`Named ${name}.`); }
}
let blinking = 0;
function blink() {
  if (S.at === "look") return;
  clearInterval(blinking); let n = 0;
  blinking = setInterval(() => { S.white = !S.white; if (++n >= 4) { clearInterval(blinking); S.white = false; } show(); }, 170);
}

function key(m) {
  if (S.page == null) return;
  if (m === 3) { if (shift()) redo(); else undo(); settle(); return; }
  if (S.naming) named();
  if (m === 1 && shift()) {
    if (S.page === ONE && !S.choosing && touched(S.screen)) { step(); clear(S.screen); settle(); say(`${Screens.titleOf(S.screen)} is back to the theme.`); }
    return;
  }
  say("");
  S.choosing = m === ONE && !(S.page === ONE && S.choosing);
  S.page = m; S.one = null; settle();
}
const touched = (n) => { const t = theme(), here = t.screens?.[n]; return !!(S.looks?.screens?.[n] || t.swaps?.[n] || (here && "ramp" in here) || (t.knobs && Layout.isTouched(S, t, n))); };
function clear(n) {
  const t = theme();
  for (const part of ["screens", "swaps"]) if (t[part]?.[n]) { delete t[part][n]; if (!Object.keys(t[part]).length) delete t[part]; }
  if (S.looks?.screens) { delete S.looks.screens[n]; S.looks = cleanLooks(S.looks); }
  if (t.knobs) Layout.backToTheme(S, t, n);
}
let opening = 0;
function com() {
  if (S.page != null) { if (Date.now() - opening < 350) return; if (S.naming) named(); S.page = null; S.choosing = false; S.latched = false; say(S.held ? "" : "Hold Shift and press COM twice to come back."); return; }
  if (!shift()) { opening = 0; return; }
  if (Date.now() - opening < 1500) { opening = Date.now(); S.page = ONE; S.choosing = false; S.latched = false; settle(); say(`You are changing ${Screens.titleOf(S.screen)}. M2 for another screen, M1 for all of them.`); }
  else opening = Date.now();
}

const states = new Map();
const stateOf = (name, m = null) => { if (!states.has(name)) states.set(name, Screens.startState(m)); return states.get(name); };
const hosts = (n) => Array.from({ length: n }, () => { const d = el("div", { className: "view" }); $("face").before(d); return d; });
const views = hosts(5).map((h) => new Screens.View(h, stateOf)), tiles = hosts(12).map((h) => new Screens.Tile(h));
const G = { black: "#000000", g1: "#191919", g2: "#323232", g3: "#4B4B4B", g4: "#646464", g5: "#7D7D7D", g6: "#969696", g7: "#AFAFAF", g8: "#CDCDCD" };
const KNOB = [G.g2, G.g4, G.g6, G.g8], CELLS = [G.black, G.g2, G.g3, G.g4, G.g5, G.g6, G.g7, G.g8];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const rect = (x, y, w, h, fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const FACE = `'UniversNextPro-Light','Helvetica Neue',Roboto,sans-serif`;
const pen = document.createElement("canvas").getContext("2d");
const wide = (s, size) => { pen.font = `300 ${size}px ${FACE}`; return pen.measureText(s).width; };
const fit = (s, size, w) => { s = String(s); while (s.length > 1 && wide(s, size) > w) s = s.slice(0, -1); return s.trimEnd(); };
const text = (x, y, size, fill, s, anchor = "start") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" xml:space="preserve">${esc(s)}</text>`;
const signed = (n) => (n > 0 ? "+" : "") + n, percent = (n) => signed(Math.round((n ?? 0) * 100));
const box = (x, y, w, h, c = G.g7) => `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="2" fill="none" stroke="${c}" stroke-width="2"/>`;

function jobs() {
  if (S.page == null) return [];
  if (S.naming) return [["place", S.naming.at + 1], ["letter", ""]];
  if (S.page === THEMES) return [["theme", themes().indexOf(theme()) + 1], ["do", ""]];
  if (S.choosing) return [["screen", chosen().indexOf(S.screen) + 1], ["show", S.changed ? "changed" : "all"]];
  const multi = rows().length > 2, set = typeof S.at === "number";
  if (shift()) {
    if (!multi) return [];
    const four = [0, 1, 2, 3].map((k) => place(k)).map((p, k) => (p.exact ? null : mod(p.set - k, 4))).filter((n) => n != null);
    const round = ["turn four", !four.length ? 0 : four.every((n) => n === four[0]) ? four[0] : "mix"], e = set && place();
    return set ? [round, ["use set", e.exact ? "own" : e.set + 1], ["rotate", e.turn]] : [round];
  }
  if (S.at === "look") return [["pick", "look"], ["look", LOOK_WORDS[where() && !S.looks?.screens?.[S.screen] ? "all" : look().look]]];
  if (!set) { const p = polar(colourNow()); return [["pick", S.at === "ground" ? "back" : S.at === "tint" ? "tint" : "extra"], ["hue", p.h], ["strength", p.c], ["bright", p.l]]; }
  const e = place(), on = S.one == null ? e : e.each?.[mod(S.one + e.turn, 5)] ?? {};
  return [["pick", `set ${S.at + 1}`], ["hue", signed(on.hue ?? 0)], ["strength", percent(on.strength)], ["bright", percent(on.light)]];
}
const pm = (x, words) => rect(x, 27.5, 7, 1.4, G.g8) + rect(x + 12, 27.5, 7, 1.4, G.g8) + rect(x + 14.8, 24.7, 1.4, 7, G.g8) + text(x + 25, 32, 10, G.g8, words);
const mark = (x, w) => (w === "own" ? rect(x, 25, 6, 6, G.g8) + text(x + 11, 32, 10, G.g8, "this theme") : [0, 1, 2].map((i) => rect(x + i * 8, 25, 6, 6, G.g8)).join("") + text(x + 27, 32, 10, G.g8, "every theme"));
const pushes = (x, words) => `<circle cx="${x + 3}" cy="28" r="3" fill="none" stroke="${G.g6}"/>` + text(x + 11, 32, 10, G.g6, words);
function under() {
  if (S.naming || S.page === THEMES) return S.page === THEMES && !S.naming ? pushes(125, "push: do it") : pushes(125, "push: done");
  if (S.choosing) return pushes(5, "push: open it") + pm(245, "more screens");
  const set = typeof S.at === "number", other = (w) => (w === "own" ? "push: every theme" : "push: this theme only");
  if (shift()) return rows().length > 2 ? mark(5, arrangedWhere()) + pushes(125, other(arrangedWhere())) : "";
  if (S.at === "look") return "";
  if (S.at === "tint") return "";
  if (S.at === "own") return pm(5, `${S.extra + 1} of ${extras().length}`) + mark(125, "own");
  if (!set) return pm(5, S.one == null ? "all of it" : GROUND_WORDS[S.one]) + mark(125, "own");
  return pm(5, S.one == null ? "all five shades" : `shade ${S.one + 1}`) + mark(125, paintedWhere()) + pushes(245, other(paintedWhere()));
}
function header() {
  return CELLS.map((c, i) => rect(60 * i, 0, 60.2, 20, c)).join("") + jobs().map(([title, value], k, all) => {
    const ink = k < 2 ? "#CBCBCB" : G.black, x = 120 * k;
    return text(x + 5, 10, 10, ink, title) + text(x + 65, 17.44, 20, ink, fit(value, 20, all[k + 1] ? 55 : 110));
  }).join("") + under();
}
function strip() {
  const single = S.page === ONE && !S.choosing;
  const words = shift() ? ["", single ? "to theme" : "", "", "redo"] : ["all screens", "one screen", "themes", "undo"];
  const live = shift() ? [false, single && touched(S.screen), false, future.length] : [true, true, true, past.length || S.naming];
  return rect(0, 193, 480, 29, G.black) + words.map((w, i) => {
    const c = 60 + 120 * i, on = !shift() && i === S.page, half = wide(w, 20) / 2 + 8;
    return (on ? rect(c - half, 197, half * 2, 23, G.g7, 'rx="2"') : "") + text(c, 215, 20, on ? G.black : live[i] ? G.g7 : G.g4, w, "middle");
  }).join("");
}
const ROW = 22;
function column() {
  const fams = Layout.setsOn(S, sets4(theme()), where()), r = rampNow();
  const bars = (colours, y, one, w) => colours.map((c, i) => { const thin = one != null && one !== i; return rect(26 + w * i, y + (thin ? 7 : 2), w + 0.2, thin ? 8 : 18, c); }).join("");
  return rows().map((row, i) => {
    const y = 38 + ROW * i, on = row === S.at, one = on ? S.one : null, w = 19;
    let out = on ? box(0, y - 1, 127, ROW + 2) : "";
    if (row === "look") out += text(9, y + 18, 20, on ? G.g8 : G.g6, LOOK_WORDS[look().look]);
    else if (row === "tint") out += rect(9, y + 2, 112, 18, look().tint);
    else if (row === "ground") { const g = r ?? { bg: "#000000", fg: "#CDCDCD" }, c = [g.bg, g.mid ?? neutral({ ramp: r }, 0x66), g.fg]; out += rect(8, y + 6, 10, 10, G.black, `stroke="${G.g6}"`) + rect(25.5, y + 1.5, 96, 19, "none", `stroke="${G.g4}"`) + bars(c, y, one, 95 / 3); }
    else if (row === "own") { const list = extras(), top = Math.max(0, Math.min(list.length - 5, S.extra - 2)); out += `<path d="M13 ${y + 5}v12M7 ${y + 11}h12" stroke="${G.g6}" stroke-width="2"/>` + bars(list.slice(top, top + 5).map((c) => swapsNow()[c] ?? c), y, on ? S.extra - top : null, w); }
    else out += `<circle cx="13" cy="${y + 11}" r="5.5" fill="${KNOB[row]}" stroke="${row ? "none" : G.g4}"/><g class="set">${bars(fams[row], y, one, w)}</g>`;
    return out;
  }).join("");
}
function list() {
  const all = themes(), at = all.indexOf(theme()), n = 7, top = Math.max(0, Math.min(all.length - n, at - 3));
  let out = all.slice(top, top + n).map((t, i) => text(6, 55 + 20 * i, 20, top + i === at ? G.g8 : G.g6, fit(t.name, 20, 136))).join("") + box(0, 37 + 20 * (at - top), 148, 24);
  out += rect(151, 39, 1, 140, G.g3) + rect(150, 39 + (140 * top) / all.length, 3, (140 * n) / all.length, G.g7);
  return out + ACTIONS.map((a, i) => (i === S.action ? rect(160, 39 + 20 * i, 110, 22, can(i) ? G.g7 : G.g2, 'rx="2"') : "") + text(165, 55 + 20 * i, 20, i === S.action ? (can(i) ? G.black : G.g5) : can(i) ? G.g8 : G.g4, a)).join("");
}
function naming() {
  const { name, at } = S.naming, chars = [...name, " "]; let x = 10, out = "";
  const size = wide(name.join(""), 40) > 440 ? 24 : 40;
  for (let i = 0; i <= Math.max(at, name.length - 1); i++) { const w = Math.max(size * 0.3, wide(chars[i] ?? " ", size)); if (i === at) out += rect(x - 1, 124, w + 2, 3, G.g8); out += text(x, 115, size, i === at ? "#FFFFFF" : G.g6, chars[i] ?? " "); x += w + 1; }
  return out;
}
const spot = (i) => [6 + 88 * (i % 3), 39 + 38.5 * Math.floor(i / 3), 80];
const shownNow = () => { const all = chosen(), top = 12 * Math.floor(Math.max(0, all.indexOf(S.screen)) / 12); return all.slice(top, top + 12); };
function choosing() {
  const names = shownNow(), all = chosen();
  let out = names.map((n, i) => { const [x, y, w] = spot(i), h = (w * 220) / 480; return (touched(n) ? rect(x + w - 7, y + 1, 6, 6, G.g8, `stroke="${G.black}"`) : "") + (n === S.screen ? box(x - 4, y - 3, w + 8, h + 6, G.g8) : ""); }).join("");
  const pages = Math.ceil(all.length / 12), at = Math.floor(all.indexOf(S.screen) / 12);
  if (pages > 1) out += rect(267, 39, 1, 150, G.g3) + rect(266, 39 + (150 * at) / pages, 3, 150 / pages, G.g7);
  return out + text(278, 160, 30, G.g8, fit(Screens.titleOf(S.screen), 30, 198)) + text(278, 183, 20, G.g6, touched(S.screen) ? "changed" : "as the theme");
}
function some(n) {
  const own = [...Object.keys(S.layout?.screens ?? {}), ...Object.keys(theme().layout?.screens ?? {}), ...Object.keys(theme().screens ?? {})];
  return [...new Set([S.screen, ...own, "macroosc.svg", "gem.svg", "ether.svg", "barcode.svg", "twist.svg"])].filter((x) => x && Screens.has(x)).slice(0, n);
}
const FIVE = [[140, 38, 166], [312, 38, 166], [140, 115, 109], [254, 115, 109], [368, 115, 110]];
function whitened(t) {
  if (!S.white || !editing()) return t;
  if (S.at === "ground") return { ...t, ramp: { ...rampFromBackground("#FFFFFF") } };
  if (S.at === "own") return { ...t, swaps: { ...t.swaps, [S.screen]: { ...swapsNow(), [extras()[S.extra]]: "#FFFFFF" } } };
  return typeof S.at === "number" ? { ...t, knobs: t.knobs.map((f, k) => (k === S.at ? f.map((c, i) => (S.one == null || S.one === i ? "#FFFFFF" : c)) : f)) } : t;
}
let sprung = 0, resting = 0, turnedAt = 0;
function show() {
  settle();
  const t = theme(), on = (name) => whitened(Layout.themeOn(S, t, name)), at = (v, name, spot) => v.show(name, on(name), S.white && S.at === "tint" ? { look: "tint", tint: "#FFFFFF" } : lookOf(name), spot);
  const all = S.naming || !S.screen ? [] : S.page == null ? [[S.screen, [0, 0, 480]]] : S.page === ALL ? some(5).map((n, i) => [n, FIVE[i]])
    : S.page === THEMES ? some(3).map((n, i) => [n, i ? [280 + 103 * (i - 1), 137, 97] : [280, 39, 200]]) : S.choosing ? [[S.screen, [278, 39, 198]]] : [[S.screen, [140, 38, 276]]];
  const draw = (from) => views.forEach((v, i) => { if (i < from) return; if (all[i]) at(v, ...all[i]); else v.hide(); });
  const small = () => { draw(1); const names = S.choosing ? shownNow() : []; tiles.forEach((v, i) => { if (names[i]) at(v, names[i], spot(i)); else v.hide(); }); };
  if (all[0]) at(views[0], ...all[0]); else views[0].hide();
  clearTimeout(resting);
  if (all.length > 1 && Date.now() - turnedAt < 60 && all.every(([n], i) => views[i].name === n)) resting = setTimeout(small, 140); else small();
  const face = $("face"), name = (s, more = "") => text(140, 189, 30, G.g8, s) + (more ? text(148 + wide(s, 30), 189, 20, G.g6, fit(more, 20, 326 - wide(s, 30))) : "");
  const ofTheme = look().look === "multi" ? t.name : "";
  face.setAttribute("font-family", FACE); face.setAttribute("font-weight", "300");
  if (S.loading) face.innerHTML = text(20, 110, 20, G.g8, S.loading);
  else if (S.page == null) face.innerHTML = "";
  else face.innerHTML = header() + strip() + (S.naming ? naming() : S.page === THEMES ? list() : S.choosing ? choosing() : column() + (S.page === ALL ? name("all screens", ofTheme) : name(fit(Screens.titleOf(S.screen), 30, 330), ofTheme)));
  if (sprung) { const by = sprung; sprung = 0; for (const g of face.querySelectorAll(".set")) g.animate?.([{ transform: `translateY(${ROW * by}px)` }, { transform: "none" }], { duration: 130, easing: "ease-out" }); }
  labels(); keepSoon();
}

const KNOB_COLOURS = [["#3a3a3e", "#d8d8d8"], ["#6c6c70", "#f2f2f2"], ["#a6a6aa", "#1a1a1a"], ["#ededed", "#1a1a1a"]];
const KNOB_NAMES = ["dark grey", "mid grey", "light grey", "white"];
const control = (cls, cap) => { const job = el("span", { className: "job" }), b = el("button", { type: "button", className: `key ${cls}` }, el("span", { className: "cap" }, cap), job); b.job = job; return b; };
const knobs = [0, 1, 2, 3].map((k) => {
  const b = control("knob", el("i")); b.at = 0;
  b.style.setProperty("--k", KNOB_COLOURS[k][0]); b.style.setProperty("--mark", KNOB_COLOURS[k][1]);
  let from = null, moved = false, rest = 0;
  const per = () => (S.page == null ? 5 : editing() && k && !shift() && S.at !== "look" ? 7 : S.choosing && !k ? 16 : 20);
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.focus({ preventScroll: true }); b.setPointerCapture(e.pointerId); from = [e.clientX, e.clientY]; moved = false; rest = 0; b.classList.add("down"); used(); });
  b.addEventListener("pointermove", (e) => {
    if (!from) return;
    rest += e.clientX - from[0] - (e.clientY - from[1]); from = [e.clientX, e.clientY];
    if (!moved && Math.abs(rest) < 7) return;
    moved = true;
    const n = Math.trunc(rest / per()); if (n) { rest -= n * per(); spin(k, n); }
  });
  const end = (pushed) => { if (!from) return; from = null; b.classList.remove("down"); if (pushed && !moved) { push(k); show(); } };
  b.addEventListener("pointerup", () => end(true)); b.addEventListener("pointercancel", () => end(false));
  let roll = 0;
  b.addEventListener("wheel", (e) => { e.preventDefault(); used(); roll -= e.deltaMode ? e.deltaY * 30 : e.deltaY; const n = Math.trunc(roll / 40); if (n) { roll -= n * 40; spin(k, n); } }, { passive: false });
  b.addEventListener("keydown", (e) => { const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (n) { e.preventDefault(); spin(k, n); } else if (e.key === "Enter") { e.preventDefault(); push(k); show(); } });
  return b;
});
function spin(k, n) {
  knobs[k].at += n * 15; knobs[k].style.setProperty("--at", `${knobs[k].at}deg`);
  const round = k === 0 && shift() && editing() && rows().length > 2;
  turn(k, n); turnedAt = Date.now();
  if (round) sprung = Math.sign(n);
  soon();
}
const pressed = (b, go) => {
  const up = () => b.classList.remove("down");
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.focus({ preventScroll: true }); b.classList.add("down"); used(); go(); show(); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, up);
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); go(); show(); } });
};
const modules = [0, 1, 2, 3].map((m) => { const b = control("module", `M${m + 1}`); pressed(b, () => key(m)); return b; });
const comKey = control("com", "COM"), shiftKey = control("shift", "Shift"), minus = control("nudge", "\u2212"), plus = control("nudge", "+");
pressed(comKey, com); pressed(minus, () => nudge(-1)); pressed(plus, () => nudge(1));
let alone = 0;
const used = () => { if (S.held) alone = 0; };
shiftKey.addEventListener("pointerdown", (e) => { e.preventDefault(); shiftKey.setPointerCapture(e.pointerId); S.held = true; alone = Date.now(); show(); });
const release = () => { if (!S.held) return; S.held = false; S.latched = alone && Date.now() - alone < 500 ? !S.latched : false; show(); };
shiftKey.addEventListener("pointerup", release); shiftKey.addEventListener("pointercancel", release);
shiftKey.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); S.latched = !S.latched; show(); } });
$("knobs").append(...knobs); $("modules").append(...modules); $("holds").append(shiftKey, minus, plus, comKey);
$("unit").addEventListener("contextmenu", (e) => e.preventDefault());

const CODES = { KeyQ: [0, 1], KeyA: [0, -1], KeyW: [1, 1], KeyS: [1, -1], KeyE: [2, 1], KeyD: [2, -1], KeyR: [3, 1], KeyF: [3, -1] };
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input")) return;
  if (e.key === "Shift") { if (!S.held) { S.held = true; alone = 0; show(); } return; }
  if (S.naming && e.key === "Enter" && !e.target.closest?.(".key")) { e.preventDefault(); named(); show(); return; }
  if (S.naming && !e.repeat && e.key.length === 1) {
    const w = S.naming; while (w.name.length < w.at) w.name.push(" "); if (w.at < 24) { w.name[w.at] = e.key; w.at = Math.min(23, w.at + 1); } e.preventDefault(); show(); return;
  }
  if (CODES[e.code]) { e.preventDefault(); spin(...CODES[e.code]); }
  else if (/^Digit[1-4]$/.test(e.code)) { e.preventDefault(); push(+e.code[5] - 1); show(); }
  else if (["KeyZ", "KeyX", "KeyC", "KeyV"].includes(e.code)) { if (!e.repeat) { key(["KeyZ", "KeyX", "KeyC", "KeyV"].indexOf(e.code)); show(); } }
  else if (e.code === "Minus" || e.code === "Equal") { e.preventDefault(); nudge(e.code === "Minus" ? -1 : 1); show(); }
  else if (e.code === "Space") { e.preventDefault(); if (!e.repeat) { com(); show(); } }
});
document.addEventListener("keyup", (e) => { if (e.key === "Shift") { S.held = false; show(); } });
addEventListener("blur", () => { if (S.held) { S.held = false; show(); } });

const say = (s) => { $("say").textContent = s; };
function labels() {
  const on = S.page != null, now = S.at === "ground" ? "background" : S.at === "own" ? "extra colour" : typeof S.at === "number" ? (S.one == null ? `set ${S.at + 1}` : `shade ${S.one + 1}`) : S.at;
  const words = !on ? ["", "", "", ""] : S.naming ? ["place", "letter, push when done", "", ""] : S.page === THEMES ? ["pick a theme", `push: ${ACTIONS[S.action]}`, "", ""]
    : S.choosing ? ["walk, push to open", S.changed ? "changed ones" : "all of them", "", ""]
    : shift() ? (rows().length < 3 ? ["", "", "", ""] : ["turn the four", ...(typeof S.at === "number" ? ["use another set", "rotate shades"] : ["", ""]), ""])
    : S.at === "look" ? ["pick", "look", "", ""] : ["pick, push to blink", `hue of ${now}`, "strength", "brightness"];
  knobs.forEach((b, k) => { b.job.textContent = words[k]; b.ariaLabel = `${KNOB_NAMES[k]} knob${words[k] ? ": " + words[k] : ""}`; });
  const ms = !on ? ["", "", "", ""] : shift() ? ["", "back to the theme", "", "redo"] : ["all screens", "one screen", "themes", "undo"];
  modules.forEach((b, i) => { b.ariaLabel = `M${i + 1}${ms[i] ? ": " + ms[i] : ""}`; });
  minus.ariaLabel = "minus"; plus.ariaLabel = "plus";
  comKey.job.textContent = on ? "leave" : "twice"; shiftKey.job.textContent = S.latched ? "stays down" : "";
  shiftKey.classList.toggle("on", shift()); shiftKey.ariaPressed = String(shift());
}

let waiting = false;
function soon() { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; show(); }); }
Screens.onReady(soon);
let frame = 0;
(function run() { requestAnimationFrame(run); frame++; for (const st of states.values()) st.shift = S.page == null && shift() ? 1 : 0; if (frame % 2) return; views[0].tick(); views[1 + (frame / 2) % 4].tick(); })();

let keeping = 0;
function keepSoon() { clearTimeout(keeping); keeping = setTimeout(() => store.put(SAVED, { themes: S.themes, layout: S.layout ?? {}, looks: S.looks, global: S.global, screen: S.screen, tags: Screens.held.tags }).catch(() => {}), 400); }
const kept = (list) => (list ?? []).flatMap((t) => { try { return [{ ...cleanTheme(t), id: t.id, user: true, group: "Mine" }]; } catch { return []; } });
function takeSaved(d) {
  S.themes = kept(d.themes); S.layout = Layout.cleanLayout(d.layout) ?? undefined; S.looks = cleanLooks(d.looks);
  if (!d.layout) for (const t of S.themes) if (!t.layout) Layout.readArrangement(S, t);
  S.global = d.global ?? "palette-tide"; S.screen = d.screen ?? S.screen; Screens.held.tags = cleanTags(d.tags ?? {}).tags;
}
const fromApp = async () => ({ themes: await store.get("themes"), layout: await store.get("layout"), looks: await store.get("looks"), global: await store.get("global"), screen: await store.get("screen"), tags: await store.get("tags") });
function startScreen() {
  if (!Screens.has(S.screen)) S.screen = ["eq.svg", "ohmonk.svg", "macroosc.svg"].find(Screens.has) ?? Screens.listed()[0]?.[1][0] ?? null;
}
$("open").onchange = async (e) => {
  const svgs = {}; let said = "";
  for (const f of e.target.files) {
    try {
      if (/\.svg$/i.test(f.name)) { svgs[f.name] = universal(await f.text()); continue; }
      const d = JSON.parse(await f.text());
      if (d?.format !== FORMAT) throw new Error("not a pack");
      step();
      const p = readPack(d), all = d.look?.all;
      S.themes = p.themes; S.layout = p.layout; S.looks = p.looks; Screens.held.tags = cleanTags(d.tags ?? {}).tags; S.naming = null;
      S.global = (p.themes.find(ownLayout) ?? p.themes[all])?.id ?? (typeof all === "string" && shipped.some((t) => t.id === currentId(all)) ? currentId(all) : p.themes[0]?.id ?? "palette-tide");
      if (ownLayout(theme())) { const own = [...Object.keys(theme().layout?.screens ?? {}), ...Object.keys(theme().screens ?? {})].find(Screens.has); if (own) S.screen = own; }
      said = `Opened ${p.themes.length} theme${p.themes.length === 1 ? "" : "s"}, on ${theme().name}. ${ownLayout(theme()) ? "To try its layout on the others: themes, share layout." : ""}`;
    } catch { said = `${f.name} is not a theme pack.`; }
  }
  if (Object.keys(svgs).length) { Screens.takeXY({ ...Object.fromEntries(Screens.held.xy), ...svgs }, Screens.held.painted); said ||= `${Object.keys(svgs).length} screens added.`; }
  startScreen(); show(); say(said); e.target.value = "";
};
$("keep").onclick = () => {
  const i = S.themes.findIndex((t) => t.id === S.global);
  download(new Blob([packFile(S, { tags: Screens.held.tags, look: { all: i >= 0 ? i : S.global, screens: {} } })], { type: "application/json" }), "xy-colours.json");
  say("Saved the pack. XY Colour opens it too.");
};
$("again").onclick = async () => { step(); takeSaved(await fromApp()); startScreen(); show(); say("Your themes as XY Colour has them."); };

(async () => {
  S.loading = "loading"; show();
  try {
    let kit = await Kit.loadKit();
    if (!kit) { kit = await Kit.fetchKit((f) => { S.loading = `loading machines  ${Math.round(f * 100)}`; show(); }); await Kit.saveKit(kit).catch(() => {}); }
    await Kit.withExtras(kit); Screens.takeKit(kit);
  } catch (e) { S.loading = ""; say(e.message); }
  for (const [n, bytes] of Object.entries((await store.get("fonts").catch(() => null)) ?? {})) if (n.startsWith("UniversNextPro")) try { document.fonts.add(await new FontFace("UniversNextPro-Light", bytes.slice().buffer).load()); } catch {}
  Screens.takeXY((await store.get("xy").catch(() => null)) ?? {}, (await store.get("painted").catch(() => null)) ?? {});
  takeSaved((await store.get(SAVED).catch(() => null)) ?? (await fromApp().catch(() => ({}))));
  S.loading = ""; startScreen(); show(); say("Hold Shift and press COM twice.");
})();
