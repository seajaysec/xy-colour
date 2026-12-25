import * as store from "../app/store.js";
import * as Kit from "../app/kit.js";
import { el } from "../app/draw.js";
import { FORMAT, newId, readPack, packFile, ownLayout } from "../app/pack.js";
import { download } from "../app/zip.js";
import { cleanTheme, cleanTags } from "../engine/theme.js";
import { universal } from "../engine/stockmap.js";
import * as Layout from "../engine/layout.js";
import { PRESETS, currentId } from "../presets/index.js";
import * as Screens from "./screens.js";

const $ = (id) => document.getElementById(id);
const MAX = 0x7fffffff, SAVED = "four-knobs", ALL = 0, ONE = 1, THEMES = 2;
const mod = (n, m) => ((n % m) + m) % m;
const S = { themes: [], layout: undefined, global: "palette-tide", screen: null,
  page: null, set: 0, action: 0, naming: null, held: false, latched: false, loading: "" };
const shift = () => S.held || S.latched;

const shipped = PRESETS.filter((p) => p.base !== "field");
const themes = () => [...S.themes, ...shipped];
const theme = () => themes().find((t) => t.id === currentId(S.global)) ?? shipped.find((t) => t.id === "palette-tide");
const where = () => (S.page === ONE ? S.screen : null);
const freeName = (stem) => { const names = new Set(themes().map((t) => t.name)); let name = stem.slice(0, 56); for (let i = 2; names.has(name); i++) name = `${stem.slice(0, 56)} ${i}`; return name; };
function copyOf(t, name) {
  const c = { ...cleanTheme(structuredClone(t)), id: newId(), user: true, group: "Mine", name };
  S.themes.unshift(c); S.global = c.id;
  return c;
}
const mine = () => { const t = theme(); return t.user ? t : copyOf(t, freeName(`${t.name} (mine)`)); };

const past = [], future = [];
let run = { key: null, at: 0 };
const now = () => JSON.stringify({ themes: S.themes, layout: S.layout, global: S.global });
const back = (s) => { const d = JSON.parse(s); S.themes = d.themes; S.layout = d.layout; S.global = d.global; S.naming = null; };
function step(key = null) {
  const t = Date.now();
  if (!key || key !== run.key || t - run.at > 900) { past.push(now()); if (past.length > 100) past.shift(); }
  run = { key, at: t }; future.length = 0;
}
function undo() { if (S.naming) { S.naming = null; return; } if (past.length) { future.push(now()); back(past.pop()); run.key = null; } }
function redo() { if (future.length) { past.push(now()); back(future.pop()); run.key = null; } }

const LETTERS = " abcdefghijklmnopqrstuvwxyz0123456789()-";
const ACTIONS = ["copy", "rename", "share layout"];
const can = (a) => (a === 1 ? !!theme().user : a === 2 ? ownLayout(theme()) : !!theme().knobs);
const arrangedWhere = () => Layout.arrangedIn(theme(), where());
const paintedWhere = () => Layout.paintedIn(S, theme(), where(), S.set);
const place = (k = S.set) => Layout.placeAt(S, theme(), where(), k);
const placeName = () => (S.page === ONE ? Screens.titleOf(S.screen) : "All screens");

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
    if (k === 0) { const list = themes(), i = Math.max(0, Math.min(list.length - 1, list.indexOf(theme()) + n)); if (list[i] !== theme()) { step("theme"); S.global = list[i].id; } }
    if (k === 1) S.action = Math.max(0, Math.min(ACTIONS.length - 1, S.action + n));
    return;
  }
  if (!theme().knobs) return;
  if (k === 0) { S.set = mod(S.set + n, 4); return; }
  const key = [S.page, S.screen, S.set, k, shift()].join();
  step(key);
  if (k === 1) { Layout.turnFour(S, theme(), where(), n); say(`${placeName()}: the four turned ${whose(arrangedWhere())}. ${flip(arrangedWhere())}`); return; }
  if (k === 2 && !shift()) { Layout.turnShades(S, theme(), where(), S.set, n); say(`${placeName()}: set ${S.set + 1}'s shades rotated ${whose(place().exact ? "own" : arrangedWhere())}.`); return; }
  const t = paintedWhere() === "own" ? mine() : theme(), e = Layout.placeAt(S, t, where(), S.set);
  const change = k === 2 ? { light: (e.light ?? 0) + 0.04 * n } : shift() ? { strength: (e.strength ?? 0) + 0.05 * n } : { hue: (e.hue ?? 0) + 6 * n };
  Layout.paint(S, t, where(), S.set, change);
  say(`${placeName()}: set ${S.set + 1}'s colour changed ${whose(paintedWhere())}. ${flip(paintedWhere())}`);
}
const whose = (w) => (w === "own" ? `only in ${theme().name}` : "in every theme");
const flip = (w) => (w === "own" ? "Push it for every theme." : "Push it to keep it here only.");

function push(k) {
  if (S.page == null) return;
  if (S.naming) { if (k === 1) named(); return; }
  if (S.page === THEMES) {
    if (k !== 1 || !can(S.action)) return;
    const t = theme();
    if (S.action === 0) { step(); copyOf(t, freeName(t.name.replace(/ \d+$/, ""))); say(`Copied. You are on the copy, ${theme().name}.`); }
    if (S.action === 1) S.naming = { name: [...t.name].slice(0, 24), at: 0 };
    if (S.action === 2) { step(); const said = Layout.shareLayout(S, t); say(`${t.name}'s layout is in every theme: ${said.arranged.length} screens arranged, ${said.coloured.length} with colour changes. Turn the dark knob to see.`); }
    return;
  }
  if (!theme().knobs || k === 0) return;
  step();
  const t = mine(), name = where();
  if (k === 1 || (k === 2 && !shift())) { const to = Layout.arrangedIn(t, name) === "own" ? "shared" : "own"; Layout.arrangeIn(S, t, name, to); say(`${placeName()}: turned and rotated ${whose(to)}.`); }
  else if (!hasColour()) { past.pop(); say("Turn it first: there is no colour change here yet."); }
  else { const to = paintedWhere() === "own" ? "shared" : "own"; Layout.paintIn(S, t, name, S.set, to); say(`${placeName()}: set ${S.set + 1}'s colour ${whose(to)}.`); }
}
const hasColour = () => { const e = place(); return !!(e.exact || e.hue || e.strength || e.light); };
function named() {
  const name = S.naming.name.join("").trim(); S.naming = null;
  if (name && name !== theme().name) { step(); theme().name = name.slice(0, 60); say(`Named ${name}.`); }
}

function key(m) {
  if (S.page == null) return;
  if (m === 3) { if (shift()) redo(); else undo(); return; }
  if (S.naming) named();
  if (m !== S.page) say("");
  if (m === 1 && shift()) {
    if (S.page !== ONE) { S.page = ONE; return; }
    if (touched()) { step(); Layout.backToTheme(S, theme(), S.screen); say(`${Screens.titleOf(S.screen)} is back to the theme.`); }
    return;
  }
  S.page = m;
}
const touched = () => !!theme().knobs && Layout.isTouched(S, theme(), S.screen);
let opening = 0;
function com() {
  if (S.page != null) { if (Date.now() - opening < 350) return; if (S.naming) named(); S.page = null; S.latched = false; say(S.held ? "" : "Hold Shift and press COM twice to come back."); return; }
  if (!shift()) { opening = 0; return; }
  if (Date.now() - opening < 1500) { opening = Date.now(); S.page = S.page ?? ONE; S.latched = false; say("Turn the mid grey knob."); }
  else opening = Date.now();
}

const states = new Map();
const stateOf = (name, m = null) => { if (!states.has(name)) states.set(name, Screens.startState(m)); return states.get(name); };
const views = ["view", "view1", "view2", "view3"].map((id) => new Screens.View($(id), stateOf));
const G = { black: "#000000", g1: "#191919", g2: "#323232", g3: "#4B4B4B", g4: "#646464", g5: "#7D7D7D", g6: "#969696", g7: "#AFAFAF", g8: "#CDCDCD" };
const KNOB = [G.g2, G.g4, G.g6, G.g8], CELLS = [G.black, G.g2, G.g3, G.g4, G.g5, G.g6, G.g7, G.g8];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const rect = (x, y, w, h, fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const FACE = `'UniversNextPro-Light','Helvetica Neue',Roboto,sans-serif`;
const pen = document.createElement("canvas").getContext("2d");
const wide = (s, size) => { pen.font = `300 ${size}px ${FACE}`; return pen.measureText(s).width; };
const fit = (s, size, w) => { s = String(s); while (s.length > 1 && wide(s, size) > w) s = s.slice(0, -1); return s.trimEnd(); };
const text = (x, y, size, fill, s, anchor = "start") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" xml:space="preserve">${esc(s)}</text>`;
const signed = (n) => (n > 0 ? "+" : "") + n;

function jobs() {
  if (S.page == null) return [];
  if (S.naming) return [["place", S.naming.at + 1], ["letter", ""]];
  if (S.page === THEMES) return [["theme", themes().indexOf(theme()) + 1], ["do", ""]];
  if (!theme().knobs) return [];
  const e = place(), four = [0, 1, 2, 3].map((k) => place(k)).map((p, k) => (p.exact ? null : mod(p.set - k, 4))).filter((n) => n != null);
  const round = four.length ? (four.every((n) => n === four[0]) ? four[0] : "mix") : 0;
  const a = arrangedWhere(), p = paintedWhere();
  return [["set", S.set + 1], ["turn", round, a], shift() ? ["bright", signed(Math.round((e.light ?? 0) * 100)), p] : ["shades", e.turn, e.exact ? "own" : a],
    shift() ? ["strength", signed(Math.round((e.strength ?? 0) * 100)), p] : ["hue", signed(e.hue ?? 0), p]];
}
function header() {
  let out = CELLS.map((c, i) => rect(60 * i, 0, 60.2, 20, c)).join("");
  jobs().forEach(([title, value, who], k) => {
    const ink = k < 2 ? "#CBCBCB" : G.black, x = 120 * k;
    out += text(x + 5, 10, 10, ink, title) + text(x + 65, 17.44, 20, ink, fit(value, 20, 54));
    if (who) out += who === "own" ? rect(x + 5, 25, 6, 6, G.g8) + text(x + 15, 32, 10, G.g8, "this theme") : [0, 1, 2].map((i) => rect(x + 5 + i * 8, 25, 6, 6, G.g6)).join("") + text(x + 31, 32, 10, G.g6, "every theme");
  });
  return out;
}
const box = (x, y, w, h) => `<rect x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="2" fill="none" stroke="${G.g7}" stroke-width="2"/>`;
function strip() {
  const words = shift() ? ["", S.page === ONE ? "to theme" : "", "", "redo"] : ["all screens", "this screen", "themes", "undo"];
  const live = shift() ? [false, touched(), false, future.length] : [true, true, true, past.length || S.naming];
  return rect(0, 193, 480, 29, G.black) + words.map((w, i) => {
    const c = 60 + 120 * i, on = !shift() && i === S.page, half = wide(w, 20) / 2 + 8;
    return (on ? rect(c - half, 197, half * 2, 23, G.g7, 'rx="2"') : "") + text(c, 215, 20, on ? G.black : live[i] ? G.g7 : G.g4, w, "middle");
  }).join("");
}
function sets() {
  if (!theme().knobs) return "";
  return Layout.setsOn(S, theme(), where()).map((fam, k) => {
    const y = 41 + 37 * k;
    return `<circle cx="13" cy="${y + 17}" r="5.5" fill="${KNOB[k]}" stroke="${k ? "none" : G.g4}"/>` + `<g class="set">` + fam.map((c, i) => rect(26 + 18 * i, y + 5, 18.2, 24, c)).join("") + `</g>` + (k === S.set ? box(0, y, 122, 34) : "");
  }).join("");
}
function list() {
  const all = themes(), at = all.indexOf(theme()), rows = 7, top = Math.max(0, Math.min(all.length - rows, at - 3));
  let out = all.slice(top, top + rows).map((t, i) => text(6, 55 + 20 * i, 20, top + i === at ? G.g8 : G.g6, fit(t.name, 20, 136))).join("") + box(0, 37 + 20 * (at - top), 148, 24);
  out += rect(151, 39, 1, 140, G.g3) + rect(150, 39 + (140 * top) / all.length, 3, (140 * rows) / all.length, G.g7);
  out += ACTIONS.map((a, i) => (i === S.action ? rect(160, 39 + 20 * i, 110, 22, can(i) ? G.g7 : G.g2, 'rx="2"') : "") + text(165, 55 + 20 * i, 20, i === S.action ? (can(i) ? G.black : G.g5) : can(i) ? G.g8 : G.g4, a)).join("");
  return out;
}
function naming() {
  const { name, at } = S.naming, chars = [...name, " "]; let x = 10, out = "";
  const size = wide(name.join(""), 40) > 440 ? 24 : 40;
  for (let i = 0; i <= Math.max(at, name.length - 1); i++) { const w = Math.max(size * 0.3, wide(chars[i] ?? " ", size)); if (i === at) out += rect(x - 1, 124, w + 2, 3, G.g8); out += text(x, 115, size, i === at ? "#FFFFFF" : G.g6, chars[i] ?? " "); x += w + 1; }
  return out;
}
function others() {
  const own = [...Object.keys(S.layout?.screens ?? {}), ...Object.keys(theme().layout?.screens ?? {}), ...Object.keys(theme().screens ?? {})];
  return [...new Set([...own, "macroosc.svg", "gem.svg", "ether.svg", "barcode.svg"])].filter((n) => n !== S.screen && Screens.has(n)).slice(0, 3);
}
let sprung = 0, resting = 0, turnedAt = 0;
function show() {
  const t = theme(), on = (name) => Layout.themeOn(S, t, name);
  const main = !S.screen || S.naming ? null : S.page == null ? [0, 0, 480] : S.page === ONE ? [146, 39, 332] : S.page === ALL ? [140, 39, 244] : [280, 39, 200];
  if (main) views[0].show(S.screen, on(S.screen), main); else views[0].hide();
  const more = S.naming ? [] : S.page === ALL ? others() : S.page === THEMES ? others().slice(0, 2) : [];
  clearTimeout(resting);
  const small = () => [1, 2, 3].forEach((i) => { const n = more[i - 1]; if (n) views[i].show(n, on(n), S.page === ALL ? [392, 39 + 50 * (i - 1), 88] : [280 + 103 * (i - 1), 137, 97]); else views[i].hide(); });
  if (more.length && Date.now() - turnedAt < 60 && more.every((n, i) => views[i + 1].name === n)) resting = setTimeout(small, 140); else small();
  const face = $("face");
  face.setAttribute("font-family", FACE); face.setAttribute("font-weight", "300");
  if (S.loading) face.innerHTML = text(20, 110, 20, G.g8, S.loading);
  else if (S.page == null) face.innerHTML = "";
  else face.innerHTML = header() + strip() + (S.naming ? naming() : S.page === THEMES ? list() : sets()) + (S.page === ALL ? text(140, 181, 30, G.g8, fit(t.name, 30, 240)) : "")
    + (!t.knobs && S.page !== THEMES ? text(8, 60, 20, G.g6, "stock greys") : "");
  if (sprung) { const by = sprung; sprung = 0; for (const g of face.querySelectorAll(".set")) g.animate?.([{ transform: `translateY(${37 * by}px)` }, { transform: "none" }], { duration: 130, easing: "ease-out" }); }
  labels(); keepSoon();
}

const KNOB_COLOURS = [["#3a3a3e", "#d8d8d8"], ["#6c6c70", "#f2f2f2"], ["#a6a6aa", "#1a1a1a"], ["#ededed", "#1a1a1a"]];
const KNOB_NAMES = ["dark grey", "mid grey", "light grey", "white"];
const control = (cls, cap) => { const job = el("span", { className: "job" }), b = el("button", { type: "button", className: `key ${cls}` }, el("span", { className: "cap" }, cap), job); b.job = job; return b; };
const knobs = [0, 1, 2, 3].map((k) => {
  const b = control("knob", el("i")); b.at = 0;
  b.style.setProperty("--k", KNOB_COLOURS[k][0]); b.style.setProperty("--mark", KNOB_COLOURS[k][1]);
  let from = null, moved = false, rest = 0;
  const per = () => (S.page == null ? 5 : S.page !== THEMES && !S.naming && (k === 3 || (k === 2 && shift())) ? 8 : 20);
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
  const pages = S.page === ALL || S.page === ONE;
  turn(k, n); turnedAt = Date.now();
  if (k === 1 && pages && theme().knobs) sprung = Math.sign(n);
  soon();
}
const pressed = (b, go) => {
  const up = () => b.classList.remove("down");
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.focus({ preventScroll: true }); b.classList.add("down"); used(); go(); show(); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, up);
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); go(); show(); } });
};
const modules = [0, 1, 2, 3].map((m) => { const b = control("module", `M${m + 1}`); pressed(b, () => key(m)); return b; });
const comKey = control("com", "COM"), shiftKey = control("shift", "Shift");
pressed(comKey, com);
let alone = 0;
const used = () => { if (S.held) alone = 0; };
shiftKey.addEventListener("pointerdown", (e) => { e.preventDefault(); shiftKey.setPointerCapture(e.pointerId); S.held = true; alone = Date.now(); show(); });
const release = () => { if (!S.held) return; S.held = false; S.latched = alone && Date.now() - alone < 500 ? !S.latched : false; show(); };
shiftKey.addEventListener("pointerup", release); shiftKey.addEventListener("pointercancel", release);
shiftKey.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat) { e.preventDefault(); S.latched = !S.latched; show(); } });
$("knobs").append(...knobs); $("modules").append(...modules); $("holds").append(shiftKey, comKey);
$("unit").addEventListener("contextmenu", (e) => e.preventDefault());

const CODES = { KeyQ: [0, 1], KeyA: [0, -1], KeyW: [1, 1], KeyS: [1, -1], KeyE: [2, 1], KeyD: [2, -1], KeyR: [3, 1], KeyF: [3, -1] };
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("select, input")) return;
  if (e.key === "Shift") { if (!S.held) { S.held = true; alone = 0; show(); } return; }
  if (S.naming && e.key === "Enter" && !e.target.closest?.(".key")) { e.preventDefault(); named(); show(); return; }
  if (S.naming && !e.repeat && e.key.length === 1) {
    const w = S.naming; while (w.name.length < w.at) w.name.push(" "); if (w.at < 24) { w.name[w.at] = e.key; w.at = Math.min(23, w.at + 1); } e.preventDefault(); show(); return;
  }
  if (CODES[e.code]) { e.preventDefault(); spin(...CODES[e.code]); }
  else if (/^Digit[1-4]$/.test(e.code)) { e.preventDefault(); push(+e.code[5] - 1); show(); }
  else if (["KeyZ", "KeyX", "KeyC", "KeyV"].includes(e.code)) { if (!e.repeat) { key(["KeyZ", "KeyX", "KeyC", "KeyV"].indexOf(e.code)); show(); } }
  else if (e.code === "Space") { e.preventDefault(); if (!e.repeat) { com(); show(); } }
});
document.addEventListener("keyup", (e) => { if (e.key === "Shift") { S.held = false; show(); } });
addEventListener("blur", () => { if (S.held) { S.held = false; show(); } });

const say = (s) => { $("say").textContent = s; };
function labels() {
  const on = S.page != null, set = `set ${S.set + 1}`;
  const words = !on ? ["", "", "", ""] : S.naming ? ["place", "letter, push when done", "", ""] : S.page === THEMES ? ["pick a theme", `push: ${ACTIONS[S.action]}`, "", ""]
    : !theme().knobs ? ["", "", "", ""] : ["pick a set", "turn the four", shift() ? "brightness" : `rotate ${set}`, shift() ? "strength" : `hue of ${set}`];
  knobs.forEach((b, k) => { b.job.textContent = words[k]; b.ariaLabel = `${KNOB_NAMES[k]} knob${words[k] ? ": " + words[k] : ""}`; });
  const ms = !on ? ["", "", "", ""] : shift() ? ["", "back to the theme", "", "redo"] : ["all screens", "this screen", "themes", "undo"];
  modules.forEach((b, i) => { b.ariaLabel = `M${i + 1}${ms[i] ? ": " + ms[i] : ""}`; });
  comKey.job.textContent = on ? "leave" : "twice, with Shift"; shiftKey.job.textContent = S.latched ? "stays down" : "";
  shiftKey.classList.toggle("on", shift()); shiftKey.ariaPressed = String(shift());
  if ($("screen").value !== S.screen) $("screen").value = S.screen ?? "";
}

let waiting = false;
function soon() { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; show(); }); }
let frame = 0;
(function run() { requestAnimationFrame(run); frame++; for (const st of states.values()) st.shift = S.page == null && shift() ? 1 : 0; if (frame % 2) return; views[0].tick(); const i = 1 + (frame / 2) % 3; views[i].tick(); })();

let keeping = 0;
function keepSoon() { clearTimeout(keeping); keeping = setTimeout(() => store.put(SAVED, { themes: S.themes, layout: S.layout ?? {}, global: S.global, screen: S.screen, tags: Screens.held.tags }).catch(() => {}), 400); }
const kept = (list) => (list ?? []).flatMap((t) => { try { return [{ ...cleanTheme(t), id: t.id, user: true, group: "Mine" }]; } catch { return []; } });
function takeSaved(d) {
  S.themes = kept(d.themes); S.layout = Layout.cleanLayout(d.layout) ?? undefined;
  if (!d.layout) for (const t of S.themes) if (!t.layout) Layout.readArrangement(S, t);
  S.global = d.global ?? "palette-tide"; S.screen = d.screen ?? S.screen; Screens.held.tags = cleanTags(d.tags ?? {}).tags;
}
const fromApp = async () => ({ themes: await store.get("themes"), layout: await store.get("layout"), global: await store.get("global"), screen: await store.get("screen"), tags: await store.get("tags") });
function fillScreens() {
  $("screen").replaceChildren(...Screens.listed().map(([label, names]) => { const g = el("optgroup", { label }); g.append(...names.map((n) => el("option", { value: n, textContent: Screens.titleOf(n) }))); return g; }));
  if (!Screens.has(S.screen)) S.screen = ["eq.svg", "ohmonk.svg", "macroosc.svg"].find(Screens.has) ?? Screens.listed()[0]?.[1][0] ?? null;
}
$("screen").onchange = (e) => { S.screen = e.target.value; e.target.blur(); show(); };
$("open").onchange = async (e) => {
  const svgs = {}; let said = "";
  for (const f of e.target.files) {
    try {
      if (/\.svg$/i.test(f.name)) { svgs[f.name] = universal(await f.text()); continue; }
      const d = JSON.parse(await f.text());
      if (d?.format !== FORMAT) throw new Error("not a pack");
      step();
      const p = readPack(d), all = d.look?.all;
      S.themes = p.themes; S.layout = p.layout; Screens.held.tags = cleanTags(d.tags ?? {}).tags; S.naming = null;
      S.global = (p.themes.find(ownLayout) ?? p.themes[all])?.id ?? (typeof all === "string" && shipped.some((t) => t.id === currentId(all)) ? currentId(all) : p.themes[0]?.id ?? "palette-tide");
      if (ownLayout(theme())) { const own = [...Object.keys(theme().layout?.screens ?? {}), ...Object.keys(theme().screens ?? {})].find(Screens.has); if (own) S.screen = own; }
      said = `Opened ${p.themes.length} theme${p.themes.length === 1 ? "" : "s"}, on ${theme().name}. ${ownLayout(theme()) ? "To try its layout on the others: themes, share layout." : ""}`;
    } catch { said = `${f.name} is not a theme pack.`; }
  }
  if (Object.keys(svgs).length) { Screens.takeXY({ ...Object.fromEntries(Screens.held.xy), ...svgs }, Screens.held.painted); said ||= `${Object.keys(svgs).length} screens added.`; }
  fillScreens(); show(); say(said); e.target.value = "";
};
$("keep").onclick = () => {
  const i = S.themes.findIndex((t) => t.id === S.global);
  download(new Blob([packFile(S, { tags: Screens.held.tags, look: { all: i >= 0 ? i : S.global, screens: {} } })], { type: "application/json" }), "xy-colours.json");
  say("Saved the pack. XY Colour opens it too.");
};
$("again").onclick = async () => { step(); takeSaved(await fromApp()); fillScreens(); show(); say("Your themes as XY Colour has them."); };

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
  S.loading = ""; fillScreens(); show(); say("Hold Shift and press COM twice.");
})();
