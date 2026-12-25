export const hex = (c) => {
  c = c.replace("#", "");
  if (c.length === 3) c = [...c].map((x) => x + x).join("");
  return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
};
export const toHex = (rgb) => "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
export const greyHex = (level) => toHex([level, level, level]);

const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => { v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.sign(v) * Math.abs(v) ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(v * 255))); };

export function oklab(c) {
  const [r, g, b] = hex(c).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
          1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
          0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}

export function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return "#" + [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
    .map((v) => gam(v).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export const lightness = (c) => oklab(c)[0];

export function mix(a, b, t) {
  const A = oklab(a), B = oklab(b);
  return fromOklab(A.map((x, i) => x + (B[i] - x) * t));
}

export function familyAt(stops, t) {
  t = Math.max(0, Math.min(1, t));
  const labs = stops.map(oklab);
  const L = labs[0][0] + (labs[labs.length - 1][0] - labs[0][0]) * t;
  for (let i = 0; i < labs.length - 1; i++) {
    const a = labs[i], b = labs[i + 1];
    if (L <= b[0] || i === labs.length - 2) {
      const u = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (L - a[0]) / (b[0] - a[0])));
      return fromOklab(a.map((x, j) => x + (b[j] - x) * u));
    }
  }
}

function relLum(c) {
  const [r, g, b] = hex(c).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const x = relLum(a), y = relLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function isGreyish(c, tol = 12) {
  const [r, g, b] = hex(c);
  return Math.max(r, g, b) - Math.min(r, g, b) <= tol;
}

export function spread(c) {
  const [L, a, b] = oklab(c);
  const at = (l, chroma) => fromOklab([l, a * chroma, b * chroma]);
  return [at(Math.max(0.12, L * 0.35), 0.55), at(Math.max(0.2, L * 0.7), 0.85), c.toUpperCase(),
          at(Math.min(0.92, L + (1 - L) * 0.35), 0.8), at(Math.min(0.97, L + (1 - L) * 0.75), 0.35)];
}

export function knobInk(stops, t, light = false) {
  t = Math.max(0, Math.min(1, t));
  return knobAt(stops, t * 0.5, light);
}
export function knobAt(stops, p, light = false) {
  p = Math.max(0, Math.min(1, light ? 1 - p : p)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(p));
  return p === i ? stops[i].toUpperCase() : mix(stops[i], stops[i + 1], p - i);
}

const fnv = (s) => { let h = 0x811c9dc5; for (const ch of s) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
export function nudge(c) {
  c = c.toUpperCase();
  if (c.length === 4) c = "#" + [...c.slice(1)].map((x) => x + x).join("");
  if (c === "#000000" || c === "#FFFFFF") return c;
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  let d = [1, -1, 2, -2][fnv(c) % 4];
  if (v.some((x) => x + d < 0 || x + d > 255)) d = -d;
  return "#" + v.map((x) => Math.max(0, Math.min(255, x + d)).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function rampFromBackground(c) {
  const bg = c.toUpperCase(), ink = lightness(bg) >= 0.5 ? "#000000" : "#FFFFFF";
  return { bg, mid: mix(bg, ink, 0.42), fg: mix(bg, ink, 0.78) };
}
export const GREY_FAMILY = ["#101010", "#3A3A3A", "#7A7A7A", "#C8C8C8", "#F4F4F4"];
