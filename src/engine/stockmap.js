import { requireField } from "./field.js";
import { nudge } from "./colour.js";

const NAVY_LINE = "#6993C3", DEEP = "#1C1F3F";

export function fieldRoles(fc = requireField()) {
  const p = fc.pal;
  const NAVY = p.blue, TAN = p.brown, TAN_LIGHT = p.lightbrown, GREY = p.grey, OFF_WHITE = p.lightgrey, ORANGE = p.red;
  return {
    KNOBS: [[p.darkblue, NAVY], [TAN, TAN_LIGHT], [fc.cf.darkgrey1, GREY], [ORANGE, p.lightred]],
    TEXT_ON: [OFF_WHITE, "#000000", "#000000", "#000000"],
    KNOB_ART: [NAVY, TAN, GREY, ORANGE],
    KNOB_LINE: [NAVY_LINE, TAN, GREY, ORANGE],
    BARE_TEXT: [NAVY_LINE, TAN_LIGHT, GREY, ORANGE],
    DARK_FILL: p.offgrey,
    SWATCH: { grey1: p.darkblue, grey2: NAVY, grey3: TAN, grey4: TAN_LIGHT,
              grey5: fc.cf.darkgrey1, grey6: GREY, grey7: ORANGE, grey8: OFF_WHITE },
    SWATCH_FOR: { "xy_palette.svg": { grey7: GREY } },
    RAMP: [
      [0x00, "#000000"], [0x19, DEEP], [0x32, p.darkblue], [0x4B, TAN], [0x64, TAN_LIGHT],
      [0x7D, fc.cf.darkgrey1], [0x96, GREY], [0xAF, GREY], [0xCD, OFF_WHITE], [0xFF, "#FFFFFF"],
    ],
    ACCENTS: { "#E5371B": ORANGE, "#CC1F00": "#CC1F00", "#3C6087": NAVY },
    DARK_STROKES: { [NAVY]: NAVY_LINE, [DEEP]: NAVY_LINE },
    DRUMLINE: { colour: OFF_WHITE, widen: 1.5 },
    MIDI: [NAVY_LINE, TAN_LIGHT],
    GLYPH_ON: [NAVY_LINE, "#000000", "#000000", "#000000"],
  };
}

const COLOUR = () => /((fill|stroke|stop-color)=")(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})(")/g;

export function expand(c) {
  c = c.toUpperCase();
  return c.length === 4 ? "#" + [...c.slice(1)].map((ch) => ch + ch).join("") : c;
}

function pyG(x) {
  if (x === 0) return "0";
  let s = Number(x.toPrecision(6)).toString();
  return s;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

let paintOrigins = new Map();
let paintNear = [];
export function registerPaintOrigins(map, near = []) { paintOrigins = map; paintNear = near; }
const STOCK_GREY = new Map([[0x00, "#000000"], [0x19, "#191919"], [0x32, "#323232"], [0x4b, "#4B4B4B"], [0x64, "#646464"], [0x7d, "#7D7D7D"], [0x96, "#969696"], [0xaf, "#AFAFAF"], [0xcd, "#CDCDCD"], [0xff, "#FFFFFF"]]);
const STOCK_STOP = ["#191919", "#323232", "#646464", "#969696", "#CDCDCD"];
export function stockGrey(c) {
  c = expand(c);
  const origin = paintOrigins.get(c) ?? nearOrigin(c);
  if (!origin) return null;
  if (origin.level != null) return STOCK_GREY.get(origin.level) ?? null;
  if (origin.i != null) return STOCK_STOP[origin.i] ?? null;
  return null;
}
export function undoThemePaints(svg) {
  if (!svg) return svg;
  return svg.replace(/#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b/g, (m) => stockGrey(m) ?? m);
}
function rampAtLevel(R, level) {
  let best = R.RAMP[0];
  for (const e of R.RAMP) if (Math.abs(e[0] - level) < Math.abs(best[0] - level)) best = e;
  return best[1];
}
function fromOrigin(R, origin) {
  if (origin?.k != null && R.FAMILIES?.[origin.k]?.[origin.i] != null) return R.FAMILIES[origin.k][origin.i];
  if (origin?.level != null) return rampAtLevel(R, origin.level);
  return null;
}
function ownColour(R, c) {
  for (const [, col] of R.RAMP ?? []) if (String(col).toUpperCase() === c) return col;
  for (const family of R.FAMILIES ?? []) for (const col of family) if (String(col).toUpperCase() === c) return col;
  return null;
}
function nearOrigin(c) {
  const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
  let best = null, bestD = 13, second = 13;
  for (const e of paintNear) {
    const d = (e.r - r) ** 2 + (e.g - g) ** 2 + (e.b - b) ** 2;
    if (d < bestD) { second = bestD; bestD = d; best = e.origin; }
    else if (d < second) second = d;
  }
  if (!best || bestD > 12 || second <= 12) return null;
  return best;
}
export function knownRole(R, c) {
  c = expand(c);
  if (Object.hasOwn(R.ACCENTS, c) || ownColour(R, c)) return true;
  const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
  if (Math.max(r, g, b) - Math.min(r, g, b) <= 12) return true;
  return paintOrigins.has(c) || nearOrigin(c) != null;
}
export function roleColour(R, c, attr = "fill") {
  c = expand(c);
  let out;
  if (Object.hasOwn(R.ACCENTS, c)) {
    out = R.ACCENTS[c];
  } else {
    const own = ownColour(R, c);
    if (own) out = own;
    else {
      const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
      const wide = Math.max(r, g, b) - Math.min(r, g, b) > 12;
      const origin = wide ? (paintOrigins.get(c) ?? nearOrigin(c)) : null;
      if (wide && !origin) return c;
      out = (origin && fromOrigin(R, origin)) || rampAtLevel(R, Math.floor((r + g + b) / 3));
    }
  }
  if (attr === "stroke" && Object.hasOwn(R.DARK_STROKES, out)) return R.DARK_STROKES[out];
  return out;
}
function makeMapColour(R) {
  return (c, attr = "fill") => roleColour(R, c, attr);
}

export function groupSpans(s, pattern) {
  const spans = [];
  const re = new RegExp('<(\\w+)\\b[^>]*\\bid="(' + pattern + ')"[^>]*?(/?)>', "g");
  let m;
  while ((m = re.exec(s))) {
    const tag = m[1], closed = m[3] === "/";
    const mEnd = m.index + m[0].length;
    if (closed) { spans.push([m.index, mEnd, m[2]]); continue; }
    let depth = 1, i = mEnd;
    const tr = new RegExp("<(/?)" + tag + "\\b[^>]*?(/?)>", "g");
    const rest = s.slice(mEnd);
    let t;
    while ((t = tr.exec(rest))) {
      if (t[2] === "/") continue;
      depth += t[1] ? -1 : 1;
      if (depth === 0) { i = mEnd + t.index + t[0].length; break; }
    }
    spans.push([m.index, i, m[2]]);
  }
  return spans;
}

export function setFill(tag, colour, attr = "fill") {
  tag = tag.replace(new RegExp("\\s" + attr + '="[^"]*"', "g"), "");
  const name = /<(\w+)/.exec(tag)[1];
  return tag.replace("<" + name, () => "<" + name + " " + attr + '="@' + colour.slice(1) + '"');
}

function textColours(seg, colours) {
  return seg.replace(/<text[^>]*>/g, (m0) => {
    const x = parseFloat(/matrix\(1 0 0 1 ([\d.]+)/.exec(m0)[1]);
    return setFill(m0, colours[Math.min(3, Math.floor(x / 120))]);
  });
}

export function protect(seg) {
  return seg.replaceAll('fill="#', 'fill="@').replaceAll('stroke="#', 'stroke="@');
}

const cmpSpan = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);

export function childSpans(seg) {
  const out = [];
  let depth = 0, start = null;
  const re = /<(\/?)g\b[^>]*?(\/?)>/g;
  let t;
  while ((t = re.exec(seg))) {
    if (t[2] === "/") continue;
    if (t[1]) {
      depth -= 1;
      if (depth === 1 && start !== null) { out.push([start, t.index + t[0].length]); start = null; }
    } else {
      depth += 1;
      if (depth === 2) start = t.index;
    }
  }
  return out;
}

export const OWN = {
  "prism.svg": { "prism": 1, 'convex_x5F_l[^"]*': 2, "convex": 2, "concave": 3,
                 'eye_x5F_open[^"]*': 4, "eyewhite": 4, "eye_x5F_squint": 4, "pupil": 4 },
  "hardsync.svg": { "beam": 1, "sub_x5F_lower": 2, "sub_x5F_upper": 2, "curve": 4 },
  "filter.svg": { "hp": 1, "lp": 1, "cutoff_x5F_box": 1, "q_x5F_box": 2, "key_x5F_follow": 4 },
  "duallfo.svg": { "speed_x5F_a": 1, "speed_x5F_b": 1, "speed_x5F_a_x5F_text": 1, "rate_x5F_label": 1,
                   "pitch_x5F_amount": 2, "vib_x5F_label": 2, "amp_x5F_amount": 3, "vol_x5F_label": 3,
                   "env_1_": 4, "env_x5F_label": 4 },
  "eq.svg": { "low_x5F_flaps": 1, "mid_x5F_flaps": 2, "high_x5F_flaps": 3, "clean_x5F_knob": 4 },
  "delay.svg": { "length": 1, "fine_x5F_lines": 2 },
  "reverb.svg": { "length": 1, "size": 2 },
  "fmstrings2.svg": { "dot1": 1, "dot2": 2, "dot3": 3, "dot4": 4 },
  "drum2.svg": { 'pitch[^"]*': 1, "reverse": 4, "playmode": 4 },
  "slinky.svg": { "slinky": 4 },
  "sampler.svg": { 'pitch[^"]*': 1, "reverse": 4, "loop_x5F_release": 4, "loop_off": 4 },
};

const LFO = { 'speed_x5F_[ab][^"]*': 1, "bluebase": 1, "blue": 1, 'speed_x5F_label[^"]*': 1,
              'amount_x5F_arrow[^"]*': 2, 'level_x5F_label[^"]*': 2, "ticks": 2,
              'targets[^"]*': 3, 'dest_x5F_label[^"]*': 3, "params": 4, 'param_x5F_label[^"]*': 4 };
export const OWN_MORE = {
  "singlelfo.svg": LFO, "auxlfo.svg": LFO, "rndlfo.svg": LFO,
  "reroutelfo.svg": { "sources": 1, "source": 1, "input": 1, "otherin": 1,
                      'amount_x5F_arrow[^"]*': 2, 'targets[^"]*': 3, "params": 4 },
  "mixer.svg": { "pan": 3, "faders": 4, "mute[1-8]": 4 },
  "arpeggio.svg": { 'note_x5F_length_x5F_bg[^"]*': 1, 'patterns[^"]*': 2, 'octaveval[^"]*': 3, "glide_x5F_bg2": 3,
                    'hold_x5F_(on|off)[^"]*': 4, 'stereo_x5F_(left|right)[^"]*': 4 },
  "sample_editor.svg": { "inputs": 1, "channel[12]": 1, "gain": 2, 'inputlevel[^"]*': 2, 'slowinputlevel[^"]*': 2, 'meter[^"]*': 2, "triglevel": 3 },
  "sampler.svg": { 'fade[^"]*': 3, 'vol[^"]*': 4 },
  "tempo.svg": { 'tempo_x5F_val[^"]*': 1, 'groove_x5F_name[^"]*': 2, 'swing_[^"]*': 3, 'swing_x5F_tics[^"]*': 3,
                 "metro": 4, 'metronome_x5F_level[^"]*': 4 },
};
export const OWN_ALL = Object.fromEntries([...new Set([...Object.keys(OWN), ...Object.keys(OWN_MORE)])].map((f) => [f, { ...(OWN_MORE[f] ?? {}), ...(OWN[f] ?? {}) }]));

const EP_LAYERS = [0, 1, 2, 3];
const CAP_GREYS = new Set(["#AFAFAF", "#4B4B4B", "#7D7D7D", "#141514"]);

export function makeRecolour(R, own = OWN) {
  const mapColour = makeMapColour(R);

  function recolourHeader(s) {
    const out = []; let pos = 0;
    for (const [start, end] of groupSpans(s, 'param_x5F_bar[^"]*')) {
      let seg = s.slice(start, end);
      seg = seg.replace(/<rect\b[^>]*width="60" height="20"[^>]*\/>/g, (m0) => {
        const n = Math.trunc(parseFloat((/\sx="([\d.]+)"/.exec(m0) || [])[1] || 0));
        const q = Math.floor(n / 60), k = Math.floor(q / 2), half = q % 2;
        return setFill(m0, R.KNOBS[k][half]);
      });
      out.push(s.slice(pos, start), textColours(seg, R.TEXT_ON));
      pos = end;
    }
    out.push(s.slice(pos));
    return out.join("");
  }

  function recolourParamsHeader(s) {
    const out = []; let pos = 0;
    for (const [start, end] of groupSpans(s, "params")) {
      let seg = s.slice(start, end);
      seg = seg.replace(/<rect id="bg[^"]*"[^>]*\/>/, (m0) => setFill(m0, R.KNOBS[0][1]));
      seg = seg.replace(/<polygon[^>]*points="[^"]*"[^>]*\/>/g, (m0) => {
        const xs = [...m0.matchAll(/(-?[\d.]+),/g)].map((x) => parseFloat(x[1]));
        return setFill(m0, R.KNOBS[Math.min(3, Math.floor(Math.min(...xs) / 120))][1]);
      });
      out.push(s.slice(pos, start), textColours(seg, R.TEXT_ON));
      pos = end;
    }
    out.push(s.slice(pos));
    return out.join("");
  }

  function paintKnob(seg, k, fillUnfilled = false) {
    seg = seg.replace(COLOUR(), (m0, g1, g2, g3, g4) => {
      const c = expand(g3);
      if (c === "#000000") return g1 + "@000000" + g4;
      const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
      if (Math.max(r, g, b) - Math.min(r, g, b) > 12 && knownRole(R, c)) return m0;
      return g1 + "@" + R.KNOB_LINE[k].slice(1) + g4;
    });
    if (!fillUnfilled) return seg;
    return seg.replace(/<(polygon|rect|circle|ellipse|path)\b[^>]*>/g,
      (m0) => (m0.includes('fill="') ? m0 : setFill(m0, R.KNOB_LINE[k])));
  }

  function recolourKnobs(s) {
    const out = []; let pos = 0;
    for (const [start, end, name] of groupSpans(s, 'knob[1-4][^"]*').sort(cmpSpan)) {
      if (start < pos) continue;
      out.push(s.slice(pos, start), paintKnob(s.slice(start, end), parseInt(name[4]) - 1, true));
      pos = end;
    }
    out.push(s.slice(pos));
    return out.join("");
  }

  function recolourSwatches(s, name) {
    if (name !== "xy_palette.svg") return s;
    const table = { ...R.SWATCH, ...(R.SWATCH_FOR[name] || {}) };
    return s.replace(/<rect id="(grey[1-8])"[^>]*\/>/g, (m0, g1) => setFill(m0, table[g1]));
  }

  function recolourOwned(name, s) {
    const spans = [];
    for (const [pattern, k] of Object.entries(own[name] || {})) {
      if (pattern.endsWith("/children")) {
        for (const [start, end] of groupSpans(s, pattern.slice(0, -9)))
          childSpans(s.slice(start, end)).slice(0, 4).forEach(([a, b], i) => spans.push([start + a, start + b, i]));
      } else {
        for (const [a, b] of groupSpans(s, pattern)) spans.push([a, b, k - 1]);
      }
    }
    const out = []; let pos = 0;
    for (const [start, end, k] of spans.sort(cmpSpan)) {
      if (start < pos) continue;
      out.push(s.slice(pos, start), paintKnob(s.slice(start, end), k));
      pos = end;
    }
    out.push(s.slice(pos));
    return out.join("");
  }

  function recolourEpLayers(name, s) {
    if (name !== "ep.svg") return s;
    const out = []; let pos = 0;
    for (const [start, end] of groupSpans(s, 'layers[^"]*')) {
      const seg = s.slice(start, end);
      const parts = []; let p = 0;
      childSpans(seg).slice(0, 4).forEach(([a, b], i) => {
        const k = EP_LAYERS[i];
        const layer = i < 3
          ? seg.slice(a, b).replace(/<polygon\b(?![^>]*\sid=)[^>]*>/,
              (t) => setFill(setFill(t, R.DARK_FILL), R.KNOB_LINE[k], "stroke"))
          : seg.slice(a, b);
        parts.push(seg.slice(p, a), i < 3 ? paintKnob(layer, k, true) : layer);
        p = b;
      });
      parts.push(seg.slice(p));
      out.push(s.slice(pos, start), parts.join(""));
      pos = end;
    }
    out.push(s.slice(pos));
    return out.join("");
  }

  function bareTitles(s) {
    for (const [start, end] of groupSpans(s, '(?:values|titles)[^"]*').sort(cmpSpan).reverse())
      s = s.slice(0, start) + textColours(s.slice(start, end), R.BARE_TEXT) + s.slice(end);
    return s;
  }

  function recolourBareHeader(name, s) {
    return name === "slinky.svg" ? bareTitles(s) : s;
  }

  function recolourAxis(name, s) {
    if (name !== "fmstrings2.svg") return s;
    for (let k = 0; k < 4; k++) {
      for (const [start, end] of groupSpans(s, "valbox" + (k + 1))) {
        let seg = s.slice(start, end).replace(/<path\b[^>]*>/, (m0) => setFill(m0, R.KNOBS[k][1]));
        seg = seg.replace(/<text\b[^>]*>/g, (m0) => setFill(m0, R.TEXT_ON[k]));
        s = s.slice(0, start) + seg + s.slice(end);
      }
    }
    return bareTitles(s);
  }

  function recolourDrumline(name, s) {
    if (name !== "dbox.svg") return s;
    return s.replace(/<(?:path|line|polyline|polygon|ellipse|circle)\b[^>]*stroke="#(?:969696|7D7D7D|AFAFAF)"[^>]*>/gi, (tag) => {
      const w = /stroke-width="([\d.]+)"/.exec(tag);
      const width = w ? round3(parseFloat(w[1]) * R.DRUMLINE.widen) : R.DRUMLINE.widen;
      tag = tag.replace(/\sstroke-width="[^"]*"/g, "");
      tag = setFill(tag, R.DRUMLINE.colour, "stroke");
      return tag.replace(/^<(\w+)/, (m0, n) => "<" + n + ' stroke-width="' + pyG(width) + '"');
    });
  }

  function recolourMidi(name, s) {
    if (name !== "external_midi.svg") return s;
    for (const [start, end] of groupSpans(s, 'page1[^"]*')) {
      const seg = s.slice(start, end).replace(/<text[^>]*>/g, (m0) => {
        const x = parseFloat(/matrix\(1 0 0 1 ([\d.]+)/.exec(m0)[1]);
        if (x >= 175 && x < 240) return setFill(m0, R.MIDI[0]);
        if (x >= 240 && x < 300) return setFill(m0, R.MIDI[1]);
        return m0;
      });
      s = s.slice(0, start) + seg + s.slice(end);
    }
    return s;
  }

  function recolourOrgan(name, s) {
    if (name !== "organ.svg") return s;
    for (const [start, end] of groupSpans(s, "faders")) {
      const seg = s.slice(start, end);
      const parts = []; let p = 0;
      childSpans(seg).slice(0, 4).forEach(([a, b], k) => {
        let bar = seg.slice(a, b);
        let cap = null;
        for (const m of bar.matchAll(/<path\b[^>]*(?:fill|stroke)="(#[0-9A-Fa-f]{6})"[^>]*>/g))
          if (CAP_GREYS.has(m[1].toUpperCase())) { cap = m; break; }
        if (cap && cap[1].toUpperCase() === "#141514") {
          const before = [...bar.slice(0, cap.index).matchAll(/<path\b[^>]*fill="(#[0-9A-Fa-f]{6})"[^>]*>/g)];
          if (before.length) cap = before[before.length - 1];
        }
        if (cap) {
          let tag = cap[0];
          if (k === 0) {
            tag = setFill(setFill(tag, R.DARK_FILL), R.KNOB_LINE[0], "stroke");
            tag = tag.replace(/\sstroke-width="[^"]*"/g, "").replace(/^<path/, '<path stroke-width="1"');
          } else {
            tag = setFill(tag, R.KNOB_ART[k]);
          }
          const capEnd = cap.index + cap[0].length;
          const glyph = bar.slice(capEnd).replace(COLOUR(), (m0, g1, g2, g3, g4) => g1 + "@" + R.GLYPH_ON[k].slice(1) + g4);
          bar = bar.slice(0, cap.index) + tag + glyph;
        }
        parts.push(seg.slice(p, a), bar);
        p = b;
      });
      parts.push(seg.slice(p));
      s = s.slice(0, start) + parts.join("") + s.slice(end);
    }
    return s;
  }

  function copyField(s, field) {
    const mine = [...s.matchAll(COLOUR())];
    const theirs = typeof field === "string" ? [...field.matchAll(COLOUR())].map((m) => m[3]) : field.colours;
    const same = typeof field === "string" ? sameShape(shape(s), shape(field)) : shapeHash(shape(s)) === field.shape;
    if (mine.length !== theirs.length || !same) return null;
    let i = 0;
    return s.replace(COLOUR(), (m0, g1, g2, g3, g4) => g1 + theirs[i++] + g4);
  }

  return function recolour(name, s, palette, field = null) {
    if (field !== null) {
      const same = copyField(s, field);
      if (same !== null) return same;
    }
    if (name === "palette.svg")
      return s.replace(/(<rect id="([^"]+)"[^>]*fill=")(#[0-9A-Fa-f]+)"/g,
        (m0, g1, g2, g3) => g1 + (Object.hasOwn(palette, g2) ? palette[g2] : g3) + '"');
    s = recolourHeader(s);
    if (name === "fmstrings.svg") s = recolourParamsHeader(s);
    s = recolourSwatches(s, name);
    s = recolourEpLayers(name, s);
    s = recolourAxis(name, s);
    s = recolourBareHeader(name, s);
    s = recolourMidi(name, s);
    s = recolourOrgan(name, s);
    s = recolourKnobs(s);
    s = recolourOwned(name, s);
    s = recolourDrumline(name, s);
    s = s.replace(COLOUR(), (m0, g1, g2, g3, g4) => g1 + mapColour(g3, g2) + g4);
    return s.replaceAll('fill="@', 'fill="#').replaceAll('stroke="@', 'stroke="#');
  };
}

export function meadowPalette(text) {
  const out = {};
  for (const m of text.matchAll(/<rect id="([^"]+)"[^>]*fill="(#[0-9A-Fa-f]+)"/g)) out[m[1]] = m[2];
  return out;
}

export function classicTable(fc = requireField()) {
  const t = {};
  for (const [n, c] of Object.entries(fc.cf)) if (fc.classic[n]) t[c] = fc.classic[n];
  return Object.assign(t, {
    [NAVY_LINE]: fc.classic.blue, [DEEP]: fc.classic.offblue, [fc.pal.darkblue]: fc.classic.offblue, [fc.pal.red]: fc.classic.lightred,
    "#555F6A": "#5C5A6E", [fc.pal.darkgrey1]: "#5C5A6E", "#010106": "#000000",
  });
}

export const nearKey = (table, c) => (Object.hasOwn(table, c) ? c : Object.hasOwn(table, nudge(c)) ? nudge(c) : null);
export function toClassic(s, table) {
  return s.replace(COLOUR(), (m0, g1, g2, g3, g4) => { const k = nearKey(table, expand(g3)); return g1 + (k ? table[k] : g3) + g4; });
}

export function shape(s) {
  const out = [];
  const body = s.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  for (const m of body.matchAll(/<([A-Za-z_][\w:.-]*)((?:\s[^>]*?)?)\/?>/g)) {
    const id = /\sid="([^"]*)"/.exec(m[2]);
    out.push(m[1] + "#" + (id ? id[1] : ""));
  }
  return out;
}
export function shapeHash(list) {
  let h = 0x811c9dc5;
  for (const ch of list.join("\n")) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
export const sameShape = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function refused(s) {
  s = s.replace(/#[0-9A-Fa-f]+|id="[^"]*"/g, "");
  return new Set([...s.matchAll(/(?<![\w.])[-\d.]+[eE][-+]?\d+|\d+\.\d{5,}/g)].map((m) => m[0]));
}

export function check(name, before, after) {
  if (!sameShape(shape(before), shape(after))) throw new Error(name + ": elements or IDs changed");
  const was = refused(before);
  const added = [...refused(after)].filter((x) => !was.has(x)).sort();
  if (added.length) throw new Error(name + ": numbers the stock parser refuses: " + added.join(", "));
}

export const universal = (t) => t.replace(/\r\n?/g, "\n");

export const SKIP = /^(field|nusaw|psxverb|tapescam|trancegate)/;
