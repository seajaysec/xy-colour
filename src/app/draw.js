export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const SHADOW = `:host{display:block} svg{display:block;width:100%;height:auto;background:#000}
.xyc-pulse{animation:xyc .7s ease-in-out infinite alternate} @keyframes xyc{to{opacity:.12}}
.xyc-sel{outline:2px solid #d4ff3a;outline-offset:1px}`;
export function groundOf(theme) {
  if (!theme || theme.base === "stock" || !theme.ramp?.bg) return "#000000";
  return theme.ramp.bg;
}
export function draw(host, text, ground = "#000000") {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  const svg = doc.documentElement;
  for (const bad of svg.querySelectorAll("script, foreignObject, a, animate, animateTransform, animateMotion, set, image, style"))
    bad.replaceWith(doc.createElementNS("http://www.w3.org/2000/svg", "g"));
  for (const n of [svg, ...svg.querySelectorAll("*")])
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /script\s*:/i.test(a.value.replace(/[\s\0&#;]/g, "")) || (/href$/i.test(a.name) && !a.value.startsWith("#"))) n.removeAttribute(a.name);
  const bg = /^#[0-9A-Fa-f]{6}$/.test(ground || "") ? ground : "#000000";
  root.replaceChildren(el("style", { textContent: SHADOW.replace("background:#000", `background:${bg}`) }), document.importNode(svg, true));
  return root.querySelector("svg");
}
