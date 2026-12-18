import { fillDefaults } from "./theme.js";
import { mix } from "./colour.js";

function luminanceGray(rgb) {
  const linear = rgb.map((n) => n / 255).map((n) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  return 255 * (luminance <= 0.0031308 ? 12.92 * luminance : 1.055 * luminance ** (1 / 2.4) - 0.055);
}

function hexOf(raw) {
  let hex = raw.slice(1);
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  if (!/^[0-9A-Fa-f]{6}$/.test(hex)) return null;
  return "#" + hex.toUpperCase();
}

function band(entries) {
  const chromatic = [...entries.values()].filter((e) => e.chroma >= 48)
    .sort((a, b) => a.hue - b.hue || a.key.localeCompare(b.key));
  if (chromatic.length) {
    const hueTolerance = chromatic.length <= 8 ? 12 : chromatic.length <= 24 ? 18 : 24;
    let start = 0, largest = -1;
    for (let i = 0; i < chromatic.length; i++) {
      const next = (i + 1) % chromatic.length;
      const gap = chromatic[next].hue + (next === 0 ? 360 : 0) - chromatic[i].hue;
      if (gap > largest) { largest = gap; start = next; }
    }
    const ordered = [...chromatic.slice(start), ...chromatic.slice(0, start)];
    const groups = [];
    for (const entry of ordered) {
      const hue = entry.hue < ordered[0].hue ? entry.hue + 360 : entry.hue;
      if (!groups.length || hue - groups.at(-1).hue > hueTolerance) groups.push({ hue, entries: [] });
      groups.at(-1).entries.push(entry);
    }
    if (groups.length > 1) {
      const low = 96, range = 152;
      const maxBandWidth = Math.min(32, range / (groups.length - 1) * 0.4);
      const bands = groups.map((group) => {
        const shades = [...new Set(group.entries.map((entry) => Math.round(entry.gray)))];
        const min = Math.min(...shades), max = Math.max(...shades);
        return { group, min, max, width: Math.min(maxBandWidth, (shades.length - 1) * 12, max - min) };
      });
      const requested = bands.reduce((sum, band) => sum + band.width, 0);
      const scale = requested ? Math.min(1, range * 0.25 / requested) : 1;
      const gap = (range - requested * scale) / (bands.length - 1);
      let at = low;
      for (const { group, min, max, width } of bands) {
        const span = width * scale;
        group.entries.forEach((entry) => {
          const fraction = max > min ? Math.min(1, Math.max(0, (entry.gray - min) / (max - min))) : 0.5;
          entry.gray = at + fraction * span;
        });
        at += span + gap;
      }
    }
  }
  const map = new Map();
  for (const entry of entries.values()) {
    if (entry.chroma < 48) continue;
    const channel = Math.round(entry.gray).toString(16).padStart(2, "0");
    map.set(entry.hex, "#" + channel + channel + channel);
  }
  return map;
}

export function greyscalePaints(svg) {
  const entries = new Map();
  for (const m of svg.matchAll(/#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b/g)) {
    const hex = hexOf(m[0]);
    if (!hex || entries.has(hex)) continue;
    const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16));
    const high = Math.max(...rgb), low = Math.min(...rgb), chroma = high - low;
    let hue = 0;
    if (chroma) {
      hue = high === rgb[0] ? (rgb[1] - rgb[2]) / chroma
        : high === rgb[1] ? (rgb[2] - rgb[0]) / chroma + 2 : (rgb[0] - rgb[1]) / chroma + 4;
      hue = (hue * 60 + 360) % 360;
    }
    entries.set(hex, { key: rgb.join(","), hex, hue, chroma, gray: luminanceGray(rgb) });
  }
  const map = band(entries);
  if (!map.size) return svg;
  return svg.replace(/#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b/g, (m) => map.get(hexOf(m)) ?? m);
}

const LADDER = [0x00, 0x19, 0x32, 0x4b, 0x64, 0x7d, 0x96, 0xaf, 0xcd, 0xff];
const TINT_AT = 4;

export function tintColor(c, level) {
  let i = 0;
  while (i < LADDER.length - 2 && level > LADDER[i + 1]) i++;
  const span = LADDER[i + 1] - LADDER[i] || 1;
  const u = Math.max(0, Math.min(1, (level - LADDER[i]) / span));
  const t = (i + u) / (LADDER.length - 1);
  const mid = TINT_AT / (LADDER.length - 1);
  if (t <= mid) return mix(c, "#000000", (1 - t / mid) * 0.86);
  return mix(c, "#FFFFFF", ((t - mid) / (1 - mid)) * 0.92);
}

export function tintGreys(svg, color) {
  const painted = svg.replace(/#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})\b/g, (m) => {
    const hex = hexOf(m);
    if (!hex) return m;
    const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16));
    const level = Math.round(luminanceGray(rgb));
    return tintColor(color, level);
  });
  const ground = tintColor(color, 0);
  return ground.toUpperCase() !== "#000000" ? fillDefaults(painted, ground) : painted;
}
