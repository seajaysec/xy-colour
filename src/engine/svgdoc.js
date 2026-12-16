const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([A-Za-z_][\w:.-]*)((?:\s[^>]*?)?)(\/?)>/g;

export function elements(s) {
  const out = [], stack = [];
  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(s))) {
    if (m[1]) {
      const el = stack.pop();
      if (el) el.end = m.index + m[0].length;
      continue;
    }
    if (!m[2]) continue;
    const id = /\sid="([^"]*)"/.exec(m[3]);
    const el = { index: out.length, tag: m[2], id: id ? id[1] : null, start: m.index,
                 openEnd: m.index + m[0].length, end: m.index + m[0].length, depth: stack.length,
                 parent: stack.length ? stack[stack.length - 1].index : -1 };
    out.push(el);
    if (!m[4]) stack.push(el);
  }
  return out;
}

export const keyOf = (el) => (el.id ? "#" + el.id : "@" + el.index);

export function find(els, key) {
  if (key.startsWith("@")) return els[+key.slice(1)] ? [els[+key.slice(1)]] : [];
  const id = key.startsWith("#") ? key.slice(1) : key;
  return els.filter((e) => e.id === id);
}

export function attr(tagText, name) {
  const m = new RegExp("\\s" + name + '="([^"]*)"').exec(tagText);
  return m ? m[1] : null;
}

export function rewrite(s, el, fn) {
  const seg = s.slice(el.start, el.end).replace(/<([A-Za-z_][\w:.-]*)((?:\s[^>]*?)?)(\/?)>/g,
    (tag, name, attrs, close) => `<${name}${fn(name, attrs)}${close}>`);
  return s.slice(0, el.start) + seg + s.slice(el.end);
}

const COLOUR_ATTR = (a) => new RegExp("\\s" + a + '="#[0-9A-Fa-f]{3,6}"');
const num = (x) => {
  const v = +x;
  if (!Number.isFinite(v)) throw new Error("not a number: " + x);
  return String(+v.toFixed(4));
};

export function applyOne(s, el, o, roles) {
  return rewrite(s, el, (name, attrs) => {
    if (name === "g" || name === "svg" || name === "defs") return attrs;
    let fill = o.fill, stroke = o.stroke;
    if (o.knob != null && roles) {
      const k = o.knob;
      if (!fill) fill = roles.KNOB_ART[k];
      if (!stroke) stroke = roles.KNOB_LINE[k];
    }
    const keepBlack = o.knob != null && !o.fill;
    for (const [a, c] of [["fill", fill], ["stroke", stroke]]) {
      if (!c) continue;
      attrs = attrs.replace(COLOUR_ATTR(a), (m0) => (keepBlack && /#0{3}(0{3})?"/.test(m0) ? m0 : ` ${a}="${c}"`));
    }
    if (o.strokeWidth != null && /\sstroke="#/.test(attrs))
      attrs = ` stroke-width="${num(o.strokeWidth)}"` + attrs.replace(/\sstroke-width="[^"]*"/, "");
    if (o.opacity != null) for (const a of ["fill", "stroke"])
      if (new RegExp(`\\s${a}="#`).test(attrs)) attrs = ` ${a}-opacity="${num(o.opacity)}"` + attrs.replace(new RegExp(`\\s${a}-opacity="[^"]*"`), "");
    return attrs;
  });
}

export function applyOverrides(s, overrides = {}, roles = null) {
  const keys = Object.keys(overrides);
  if (!keys.length) return s;
  const base = elements(s);
  const todo = [];
  for (const key of keys) for (const el of find(base, key)) todo.push([el.index, overrides[key]]);
  todo.sort((a, b) => a[0] - b[0]);
  for (const [index, o] of todo) s = applyOne(s, elements(s)[index], o, roles);
  return s;
}

const PAINT = new Set(["fill", "stroke", "stop-color"]);
const NUMBERS = { "stroke-width": [0, 16], opacity: [0, 1], "fill-opacity": [0, 1], "stroke-opacity": [0, 1] };
function attributes(tagText) {
  const out = new Map();
  const body = tagText.replace(/^<[A-Za-z_][\w:.-]*/, "").replace(/\/?>$/, "");
  const re = /\s*([^\s=\/>]+)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\S+)/g;
  let m;
  while ((m = re.exec(body))) {
    if (m[5]) { if (m[5].trim()) throw new Error("unreadable attribute text: " + m[5]); continue; }
    if (out.has(m[1])) throw new Error("attribute given twice: " + m[1]);
    out.set(m[1], m[3] ?? m[4]);
  }
  return out;
}
const textOutside = (s, els) => {
  let out = "", at = 0;
  for (const e of els) { out += s.slice(at, e.start); at = e.openEnd; }
  return (out + s.slice(at)).replace(/<\/[\w:.-]+\s*>/g, "</>");
};
export function checkStrict(name, before, after) {
  const a = elements(before), b = elements(after);
  if (a.length !== b.length) throw new Error(`${name}: element count changed`);
  for (let i = 0; i < a.length; i++) {
    if (a[i].tag !== b[i].tag) throw new Error(`${name}: element ${i} changed kind`);
    const x = attributes(before.slice(a[i].start, a[i].openEnd)), y = attributes(after.slice(b[i].start, b[i].openEnd));
    for (const k of new Set([...x.keys(), ...y.keys()])) {
      if (x.get(k) === y.get(k)) continue;
      if (PAINT.has(k)) {
        if (!y.has(k) || !/^(#[0-9A-Fa-f]{3}|#[0-9A-Fa-f]{6}|none)$/.test(y.get(k))) throw new Error(`${name}: bad ${k} on element ${i}: ${y.get(k)}`);
        continue;
      }
      if (Object.hasOwn(NUMBERS, k)) {
        const v = y.get(k), [lo, hi] = NUMBERS[k];
        if (!y.has(k) || !/^\d+(\.\d{1,4})?$/.test(v) || +v < lo || +v > hi || (k === "stroke-width" && +v === 0))
          throw new Error(`${name}: bad ${k} on element ${i}: ${v}`);
        continue;
      }
      throw new Error(`${name}: attribute ${k} changed on element ${i}`);
    }
  }
  if (textOutside(before, a) !== textOutside(after, b)) throw new Error(`${name}: text outside the tags changed`);
}
