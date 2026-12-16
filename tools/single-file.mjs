import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
let html = readFileSync("dist/index.html", "utf8");
const asset = (p) => readFileSync("dist/" + p.replace(/^\.?\//, ""), "utf8");
html = html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (m, p) => `<style>${asset(p)}</style>`);
let hash = null;
html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (m, p) => {
  const js = asset(p).replace(/<\/script/gi, "<\\/script");
  hash = createHash("sha256").update(js).digest("base64");
  return `<script type="module">${js}</script>`;
});
if (!hash) throw new Error("no module script found in dist/index.html");
html = html.replace("script-src 'self'", `script-src 'sha256-${hash}'`);
writeFileSync("dist/xy-colour.html", html);
console.log("dist/xy-colour.html", Math.round(html.length / 1024), "KiB");
