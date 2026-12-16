import PACKED from "./field-motion-data.js";

let recipes = null;
export async function fieldRecipes() {
  if (recipes) return recipes;
  const bytes = Uint8Array.from(atob(PACKED), (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return (recipes = JSON.parse(text));
}

const same = (four) => [...four, ...four];
export const FIELD_CONTROLS = {
  fieldarp: ["note value", "trigger mode", "pattern", "hold", "note length", "type", "pause / skip", "swing"],
  fieldcluster: same(["waves", "envelope", "spread", "unitor"]),
  fielddbox: ["osc 1 pitch", "osc 1 wave", "osc 1 env", "cross mod", "osc 2 pitch", "osc 2 wave", "osc 2 env", "filter"],
  fielddimension: same(["waveform", "stereo", "filter freq", "resonance"]),
  fieldfinger: same(["cursor", "swing", "length", "hold"]),
  fieldfm: same(["fm amount", "frequency", "topology", "detune"]),
  fieldphase: same(["phase shift", "distortion", "phase filter", "tilt"]),
  fieldpulse: same(["filter", "amplitude", "2nd pulse", "modulation"]),
  fieldstring: same(["tension", "decay", "detune", "impulse"]),
  fieldcwo: same(["frequency", "delay", "feedback", "sideband"]),
  fielddelay: same(["range", "speed", "feedback", "input"]),
  fieldfazer: same(["frequency", "feedback", "speed", "depth"]),
  fieldmother: same(["distance", "gate", "color", "mix"]),
  fieldnitro: same(["lows", "filter follow", "feedback", "highs"]),
  fieldpunch: same(["frequency", "punch", "rounds", "power"]),
};

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export const FIELD_RIGS = {
  fieldcwo: [
    { kind: "fill", ids: range(39, 79), knob: 0 },
    { kind: "meter", ids: range(19, 28), knob: 3 },
    { kind: "sway", ids: range(1, 38), pivot: [0.5, 1], deg: 1.2, hz: 0.45 },
    { kind: "grow", ids: [0, 80], pivot: [0, 0.5], knob: 0, axis: "x", from: 0.3, to: 1.2 },
  ],
  fielddelay: [
    { kind: "fill", ids: range(31, 71), knob: 0 },
    { kind: "meter", ids: range(10, 19), knob: 3 },
    { kind: "ripple", ids: range(0, 9), knob: 1 },
  ],
  fieldfazer: [
    { kind: "fill", ids: range(74, 114), knob: 0 },
    { kind: "scroll", ids: [13], span: 24, knob: 0 },
    { kind: "flicker", ids: [0, 1, 31, 66] },
    { kind: "meter", ids: [2, 3, 4, 5, 6], knob: 1, across: true },
    { kind: "bob", ids: range(14, 30), dy: 2, hz: 0.4 },
    { kind: "bob", ids: range(35, 65), dy: 1, hz: 0.7 },
  ],
  fieldmother: [
    { kind: "fill", ids: range(82, 125).filter((i) => i < 102 || i > 104), knob: 0 },
    { kind: "meter", ids: range(6, 17), knob: 3 },
    { kind: "sway", ids: [0, 4, 5], pivot: [0.5, 1], deg: 0.8, hz: 0.3 },
    { kind: "grow", ids: [1, 2, 3], pivot: [0.5, 1], knob: 0, from: 1.25, to: 0.7 },
    { kind: "scroll", ids: range(18, 81), span: 8, knob: 2 },
  ],
  fieldnitro: [
    { kind: "flicker", ids: range(179, 186) },
    { kind: "meter", ids: range(205, 214), knob: 1 },
    { kind: "meter", ids: range(187, 194), knob: 2 },
    { kind: "scroll", ids: range(162, 199), span: 30, knob: 3 },
    { kind: "sway", ids: range(200, 204), pivot: [0.5, 1], deg: 3, hz: 0.25 },
  ],
  fieldpunch: [
    { kind: "fill", ids: range(52, 112), knob: 0 },
    { kind: "meter", ids: range(1, 10), knob: 3 },
    { kind: "jab", ids: range(14, 51), dx: -7, knob: 1 },
    { kind: "flicker", ids: [11, 12, 13] },
    { kind: "grow", ids: [0, 113, 114], pivot: [0, 0.5], knob: 0, axis: "x", from: 0.3, to: 1.2 },
  ],
};
