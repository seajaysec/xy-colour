import { oklab, fromOklab } from "./colour.js";

const PLACES = [0, 1, 2, 3];
const PAINT = ["hue", "strength", "light"];
const mod = (n, m) => ((n % m) + m) % m;
export const rotate = (list, n = 1) => list.map((_, i) => list[mod(i + n, list.length)]);
const same = (a, b) => a.length === b.length && a.every((c, i) => c.toUpperCase() === b[i].toUpperCase());
const plain = (k) => ({ set: k, turn: 0 });
const numbers = (e) => Object.fromEntries(PAINT.filter((f) => e?.[f]).map((f) => [f, e[f]]));
const paintOf = (e) => {
  const each = e?.each?.map((x) => { const one = numbers(x); return Object.keys(one).length ? one : null; });
  return { ...numbers(e), ...(each?.some(Boolean) ? { each } : {}) };
};
const hasPaint = (e) => Object.keys(paintOf(e)).length > 0;
const samePaint = (a, b) => { const flat = (e) => JSON.stringify([e, ...(e?.each ?? Array(5).fill(null))].map((x) => PAINT.map((f) => x?.[f] ?? 0))); return flat(a) === flat(b); };

export function shown(L, C, h) {
  const at = (c) => [L, c * Math.cos(h), c * Math.sin(h)];
  const fits = (c) => { const back = oklab(fromOklab(at(c))); return Math.hypot(...back.map((v, i) => v - at(c)[i])) < 0.012; };
  if (fits(C)) return fromOklab(at(C));
  let lo = 0, hi = C;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  return fromOklab(at(lo));
}
export const isGrey = (fam) => fam.every((c) => { const [, a, b] = oklab(c); return Math.hypot(a, b) < 0.02; });
export function shift(fam, { hue = 0, strength = 0, light = 0 } = {}) {
  if (!hue && !strength && !light) return fam;
  const grey = isGrey(fam);
  return fam.map((c) => {
    const [L, a, b] = oklab(c), turn = (hue * Math.PI) / 180;
    return shown(light >= 0 ? L + (1 - L) * light : L * (1 + light), grey ? Math.max(0, strength) * 0.12 : Math.hypot(a, b) * (1 + strength), grey ? turn : Math.atan2(b, a) + turn);
  });
}
export const dress = (fam, e) => {
  if (e.each) fam = fam.map((c, i) => (e.each[i] ? shift([c], e.each[i])[0] : c));
  return shift(e.turn ? rotate(fam, e.turn) : fam, e);
};

export function difference(from, to) {
  let best = null;
  for (let turn = 0; turn < 5; turn++) {
    const A = rotate(from, turn).map(oklab), B = to.map(oklab);
    let dot = 0, cross = 0, ca = 0, cb = 0, up = 0, upn = 0, down = 0, downn = 0;
    A.forEach(([L, a, b], i) => {
      const [M, c, d] = B[i];
      dot += a * c + b * d; cross += a * d - b * c;
      ca += Math.hypot(a, b); cb += Math.hypot(c, d);
      up += (M - L) * (1 - L); upn += (1 - L) ** 2; down += (M - L) * L; downn += L * L;
    });
    const grey = ca < 0.05;
    const hue = grey || cb < 0.05 ? 0 : Math.round((Math.atan2(cross, dot) * 180) / Math.PI);
    const strength = grey ? 0 : Math.round(100 * Math.max(-1, Math.min(2, cb / ca - 1))) / 100;
    const l = up / upn >= 0 ? up / upn : down / downn;
    const light = Math.round(100 * Math.max(-1, Math.min(1, l))) / 100;
    const got = shift(rotate(from, turn), { hue, strength, light }).map(oklab);
    const off = got.reduce((s, p, i) => s + Math.hypot(...p.map((v, j) => v - B[i][j])), 0) / 5;
    if (!best || off < best.off - 1e-6) best = { turn, hue, strength, light, off };
  }
  return best;
}

const rowOf = (layout, name) => (name == null ? layout?.all : layout?.screens?.[name]) ?? null;
const exactOf = (theme, name) => (name == null ? null : theme.screens?.[name]?.knobs) ?? null;

export function placeAt(pack, theme, name, k) {
  const own = rowOf(theme.layout, name)?.[k], exact = exactOf(theme, name)?.[k];
  if (exact) return { exact, set: k, turn: own?.turn ?? 0, ...paintOf(own) };
  const all = own?.set != null ? null : rowOf(pack.layout, name)?.[k], from = own?.each || PAINT.some((f) => own?.[f] != null) ? own : all;
  return { set: own?.set ?? all?.set ?? k, turn: own?.turn ?? all?.turn ?? 0, ...paintOf(from) };
}
export function setsOn(pack, theme, name = null) {
  const whole = PLACES.map((k) => { const e = placeAt(pack, theme, null, k); return dress(theme.knobs[e.set], e); });
  if (name == null) return whole;
  return PLACES.map((k) => { const e = placeAt(pack, theme, name, k); return dress(e.exact ?? whole[e.set], e); });
}
export function themeOn(pack, theme, name = null) {
  if (!theme.knobs) return theme;
  const knobs = setsOn(pack, theme, name), here = name == null ? null : theme.screens?.[name];
  const ramp = here && "ramp" in here;
  if (!ramp && knobs.every((f, k) => f === theme.knobs[k])) return theme;
  return { ...theme, knobs, ...(ramp ? { ramp: here.ramp } : {}) };
}

export const arrangedIn = (theme, name) => (rowOf(theme.layout, name)?.some((e) => e?.set != null) ? "own" : "shared");
export function paintedIn(pack, theme, name, k) {
  const shared = rowOf(pack.layout, name)?.[k];
  if (!hasPaint(shared)) return "own";
  const mine = asChange(pack, theme, name, k);
  return samePaint(mine, shared) ? "shared" : "own";
}
export const isArranged = (pack, theme, name) => PLACES.some((k) => { const e = placeAt(pack, theme, name, k); return !e.exact && (e.set !== k || e.turn); });
export const isTouched = (pack, theme, name) => isArranged(pack, theme, name) || PLACES.some((k) => { const e = placeAt(pack, theme, name, k); return e.exact || hasPaint(e); });

function rowIn(holder, name) {
  const layout = (holder.layout ??= {});
  if (name == null) return (layout.all ??= [null, null, null, null]);
  return ((layout.screens ??= {})[name] ??= [null, null, null, null]);
}
function setRow(holder, name, row) { rowIn(holder, name); if (name == null) holder.layout.all = row; else holder.layout.screens[name] = row; }
function tidy(holder, shared) {
  const layout = holder.layout;
  if (!layout) return;
  const clean = (row) => {
    const out = row.map((e, k) => { if (!e) return null; const kept = { ...(e.set != null ? { set: e.set } : {}), ...(e.turn != null ? { turn: e.turn } : {}), ...paintOf(e) };
      if (!shared && !hasPaint(e) && e.hue === 0) kept.hue = 0;
      return !Object.keys(kept).length || (shared && (kept.set ?? k) === k && !kept.turn && !hasPaint(kept)) ? null : kept; });
    return out.some(Boolean) ? out : null;
  };
  if (layout.all && !(layout.all = clean(layout.all))) delete layout.all;
  for (const [n, row] of Object.entries(layout.screens ?? {})) { const c = clean(row); if (c) layout.screens[n] = c; else delete layout.screens[n]; }
  if (layout.screens && !Object.keys(layout.screens).length) delete layout.screens;
  if (!Object.keys(layout).length) delete holder.layout;
}
function dropExact(theme, name, k) {
  const here = theme.screens?.[name];
  if (!here?.knobs) return;
  if (k == null) delete here.knobs; else { here.knobs[k] = null; if (!here.knobs.some(Boolean)) delete here.knobs; }
  if (!Object.keys(here).length) delete theme.screens[name];
  if (!Object.keys(theme.screens).length) delete theme.screens;
}

const standing = (pack, theme, name) => {
  const now = PLACES.map((k) => placeAt(pack, theme, name, k)), had = arrangedIn(theme, name) === "own", row = rowIn(theme, name);
  if (!had) now.forEach((e, k) => { row[k] = { set: e.set, turn: e.turn, ...paintOf(e) }; });
  return row;
};

export function turnFour(pack, theme, name, n = 1) {
  if (arrangedIn(theme, name) === "own") {
    const row = standing(pack, theme, name);
    setRow(theme, name, rotate(row, n));
    if (exactOf(theme, name)) theme.screens[name].knobs = rotate(theme.screens[name].knobs, n);
    tidy(theme, false);
    return;
  }
  const row = rowIn(pack, name);
  setRow(pack, name, rotate(row.map((e, k) => ({ ...plain(k), ...e })), n));
  for (const t of new Set([...pack.themes, theme])) {
    if (arrangedIn(t, name) === "own") continue;
    if (rowOf(t.layout, name)) setRow(t, name, rotate(rowOf(t.layout, name), n));
    if (exactOf(t, name)) t.screens[name].knobs = rotate(t.screens[name].knobs, n);
  }
  tidy(pack, true);
}
export function switchTwo(pack, theme, name, a, b) {
  const swap = (list) => { [list[a], list[b]] = [list[b], list[a]]; };
  if (arrangedIn(theme, name) === "own") {
    swap(standing(pack, theme, name));
    if (exactOf(theme, name)) swap(theme.screens[name].knobs);
    return;
  }
  const row = rowIn(pack, name).map((e, k) => ({ ...plain(k), ...e }));
  swap(row); setRow(pack, name, row);
  for (const t of new Set([...pack.themes, theme])) {
    if (arrangedIn(t, name) === "own") continue;
    if (rowOf(t.layout, name)) swap(rowOf(t.layout, name));
    if (exactOf(t, name)) swap(t.screens[name].knobs);
  }
  tidy(pack, true);
}
export function turnShades(pack, theme, name, k, n = 1) {
  const own = arrangedIn(theme, name) === "own" || !!exactOf(theme, name)?.[k];
  const row = rowIn(own ? theme : pack, name), now = placeAt(pack, theme, name, k);
  row[k] = { ...row[k], ...(exactOf(theme, name)?.[k] ? {} : { set: now.set }), turn: mod(now.turn + n, 5) };
  tidy(own ? theme : pack, !own);
}
export function useSet(pack, theme, name, k, set) {
  dropExact(theme, name, k);
  const own = arrangedIn(theme, name) === "own", row = rowIn(own ? theme : pack, name);
  row[k] = { ...row[k], set: mod(set, 4), turn: placeAt(pack, theme, name, k).turn };
  tidy(theme, false); tidy(pack, true);
}
export function paint(pack, theme, name, k, change, shade = null) {
  const now = placeAt(pack, theme, name, k), was = paintedIn(pack, theme, name, k);
  const own = !!now.exact || was === "own" || arrangedIn(theme, name) === "own", row = rowIn(own ? theme : pack, name);
  const next = paintOf(now);
  if (shade == null) Object.assign(next, held({ ...next, ...change }));
  else { const i = mod(shade + now.turn, 5), each = [...(next.each ?? Array(5).fill(null))]; each[i] = held({ ...each[i], ...change }); next.each = each; }
  row[k] = { ...bare(row[k]), ...paintOf(next) };
  if (own && !hasPaint(next) && !now.exact && hasPaint(rowOf(pack.layout, name)?.[k])) row[k].hue = 0;
  if (own && was === "shared") sharePaint(pack, theme, name, k);
  tidy(theme, false); tidy(pack, true);
}
const held = (e) => ({ hue: mod(Math.round(e.hue ?? 0) + 180, 360) - 180,
  strength: Math.max(-1, Math.min(2, Math.round((e.strength ?? 0) * 100) / 100)),
  light: Math.max(-1, Math.min(1, Math.round((e.light ?? 0) * 100) / 100)) });
const bare = (e) => { const out = { ...e }; delete out.each; for (const f of PAINT) delete out[f]; return out; };
function sharePaint(pack, theme, name, k) {
  const shared = rowIn(pack, name);
  shared[k] = { ...bare(shared[k]), ...paintOf(asChange(pack, theme, name, k)) };
}

export function arrangeIn(pack, theme, name, where) {
  if (where === "own") { standing(pack, theme, name); return; }
  const now = PLACES.map((k) => placeAt(pack, theme, name, k)), shared = rowIn(pack, name);
  const sets = guessSets(now);
  now.forEach((e, k) => { shared[k] = { ...shared[k], set: sets[k], turn: e.exact ? shared[k]?.turn ?? 0 : e.turn }; });
  setRow(theme, name, now.map((e, k) => ({ ...(e.exact ? { turn: e.turn } : {}), ...(hasPaint(e) || e.exact || !hasPaint(shared[k]) ? paintOf(e) : { hue: 0 }) })));
  tidy(pack, true); tidy(theme, false);
}
export function paintIn(pack, theme, name, k, where) {
  const now = placeAt(pack, theme, name, k), shared = rowIn(pack, name), own = rowIn(theme, name);
  if (where === "own") { if (!now.exact) own[k] = { ...bare(own[k]), ...paintOf(now) }; shared[k] = bare(shared[k]); }
  else { sharePaint(pack, theme, name, k); if (!now.exact && arrangedIn(theme, name) !== "own") own[k] = bare(own[k]); }
  tidy(pack, true); tidy(theme, false);
}
function guessSets(now) {
  const others = now.filter((e) => !e.exact).map((e) => e.set);
  const missing = PLACES.filter((s) => !others.includes(s));
  return now.map((e, k) => (!e.exact ? e.set : others.length === 3 && missing.length === 1 ? missing[0] : k));
}
function asChange(pack, theme, name, k) {
  const now = PLACES.map((i) => placeAt(pack, theme, name, i));
  if (!now[k].exact) return now[k];
  return difference(setsOn(pack, theme)[guessSets(now)[k]], dress(now[k].exact, now[k]));
}

export function shareLayout(pack, theme) {
  const names = [null, ...new Set([...Object.keys(theme.screens ?? {}), ...Object.keys(theme.layout?.screens ?? {})])];
  const report = { arranged: [], coloured: [], stays: [] };
  for (const name of names) {
    if (name != null && (theme.screens?.[name]?.ramp !== undefined || theme.screens?.[name]?.tint)) report.stays.push(name);
    const now = PLACES.map((k) => placeAt(pack, theme, name, k));
    if (!rowOf(theme.layout, name) && !now.some((e) => e.exact)) continue;
    const change = now.map((_, k) => asChange(pack, theme, name, k)), sets = guessSets(now);
    const row = rowIn(pack, name), own = rowOf(theme.layout, name);
    now.forEach((e, k) => { row[k] = { set: sets[k], turn: change[k].turn, ...paintOf(change[k]) }; });
    if (own) now.forEach((e, k) => { if (own[k]) own[k] = e.exact ? { ...(own[k].turn ? { turn: own[k].turn } : {}), ...paintOf(own[k]) } : null; });
    if (name != null && row.some((e, k) => e.set !== k || e.turn)) report.arranged.push(name);
    if (name != null && row.some(hasPaint)) report.coloured.push(name);
  }
  report.stays.push(...Object.keys(theme.swaps ?? {}), ...Object.keys(theme.overrides ?? {}));
  report.stays = [...new Set(report.stays)];
  tidy(pack, true); tidy(theme, false);
  return report;
}

export function backToTheme(pack, theme, name) {
  const pinned = arrangedIn(theme, name) === "own";
  dropExact(theme, name);
  if (theme.layout?.screens) delete theme.layout.screens[name];
  tidy(theme, false);
  const shared = rowOf(pack.layout, name);
  if (!shared) return;
  if (pinned) setRow(theme, name, PLACES.map(plain));
  else { delete pack.layout.screens[name]; tidy(pack, true); }
}
export function setExact(theme, name, k, fam) {
  const own = rowOf(theme.layout, name)?.[k];
  if (own) { rowOf(theme.layout, name)[k] = own.set != null ? { set: own.set, turn: 0 } : null; tidy(theme, false); }
  if (!fam) { dropExact(theme, name, k); return; }
  const here = ((theme.screens ??= {})[name] ??= {});
  (here.knobs ??= [null, null, null, null])[k] = fam;
}
export function setWhole(pack, theme, k, fam) {
  const { set } = placeAt(pack, theme, null, k), own = theme.layout?.all?.[k];
  theme.knobs[set] = fam;
  if (own) { theme.layout.all[k] = bare(own); tidy(theme, false); }
}

export function readArrangement(pack, theme) {
  if (!theme.knobs) return theme;
  const whole = setsOn(pack, theme);
  for (const [name, here] of Object.entries(theme.screens ?? {})) {
    if (!here.knobs?.some(Boolean)) continue;
    const found = here.knobs.map((fam, k) => {
      if (!fam) return plain(k);
      for (const turn of [0, 1, 2, 3, 4]) for (const set of [k, ...PLACES.filter((s) => s !== k)]) if (same(rotate(whole[set], turn), fam)) return { set, turn };
      return null;
    });
    if (!found.some((e, k) => e && here.knobs[k])) continue;
    setRow(theme, name, found.map((e, k) => e ?? plain(k)));
    PLACES.forEach((k) => { if (found[k] && here.knobs?.[k]) dropExact(theme, name, k); });
  }
  return theme;
}
export function keepOut(pack, theme) {
  for (const name of [...(pack.layout?.all ? [null] : []), ...Object.keys(pack.layout?.screens ?? {})]) setRow(theme, name, PLACES.map(plain));
  return theme;
}
export function flattened(pack, theme) {
  const { layout, ...rest } = theme;
  const names = new Set([...Object.keys(pack.layout?.screens ?? {}), ...Object.keys(layout?.screens ?? {}), ...Object.keys(theme.screens ?? {})]);
  if (!theme.knobs || (!pack.layout && !layout)) return theme;
  const whole = setsOn(pack, theme), screens = {};
  for (const name of names) {
    const here = { ...(theme.screens?.[name] ?? {}) }, sets = setsOn(pack, theme, name);
    const knobs = sets.map((f, k) => (same(f, whole[k]) ? null : [...f]));
    delete here.knobs;
    if (knobs.some(Boolean)) here.knobs = knobs;
    if (Object.keys(here).length) screens[name] = here;
  }
  const out = { ...rest, knobs: whole.map((f) => [...f]), layers: { knobs: theme.knobs, ...(theme.screens ? { screens: theme.screens } : {}), ...(layout ? { layout } : {}) } };
  if (Object.keys(screens).length) out.screens = screens; else delete out.screens;
  return out;
}

const SCREEN = /^[\w.-]{1,120}\.svg$/, BAD = new Set(["__proto__", "constructor", "prototype"]);
export function cleanLayout(l) {
  if (l == null || typeof l !== "object") return null;
  const place = (e, deep = true) => {
      if (!e || typeof e !== "object") return null;
      const one = {}, num = (f, lo, hi) => { if (Number.isFinite(e[f]) && e[f] >= lo && e[f] <= hi && e[f]) one[f] = e[f]; };
      if (Number.isInteger(e.set) && e.set >= 0 && e.set < 4) one.set = e.set;
      if (Number.isInteger(e.turn) && e.turn >= 0 && e.turn < 5) one.turn = e.turn;
      num("hue", -180, 180); if (e.hue === 0) one.hue = 0; num("strength", -1, 2); num("light", -1, 1);
      if (deep && Array.isArray(e.each) && e.each.length === 5) { const each = e.each.map((x) => (x && typeof x === "object" ? numbers(place(x, false)) : null)); if (each.some((x) => x && Object.keys(x).length)) one.each = each.map((x) => (x && Object.keys(x).length ? x : null)); }
      return Object.keys(one).length ? one : null;
  };
  const row = (r) => {
    if (!Array.isArray(r) || r.length !== 4) return null;
    const out = r.map((e) => place(e));
    return out.some(Boolean) ? out : null;
  };
  const out = {}, all = row(l.all), screens = {};
  if (all) out.all = all;
  for (const [name, r] of Object.entries(l.screens ?? {})) { const one = !BAD.has(name) && SCREEN.test(name) && row(r); if (one) screens[name] = one; }
  if (Object.keys(screens).length) out.screens = screens;
  return Object.keys(out).length ? out : null;
}
