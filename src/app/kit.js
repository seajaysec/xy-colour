import * as store from "./store.js";
import { probe } from "../engine/probe.js";

const ROOT = globalThis.document?.documentElement.dataset.root ?? "./";
async function gunzipIfNeeded(bytes) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function parseKit(bytes) {
  const raw = JSON.parse(new TextDecoder().decode(await gunzipIfNeeded(bytes)));
  if (!raw || !Array.isArray(raw.machines) || typeof raw.screenTemplate !== "string") throw new Error("That file is not an open-xy kit.");
  const machines = raw.machines.map((m) => ({ id: m.id, name: m.name, kind: m.kind, prefix: m.prefix, controls: m.controls,
    positions: m.positions, artwork: m.artwork, fullCanvas: m.fullCanvas, preview: m.preview, source: m.source, origin: m.origin,
    description: m.description }));
  return { version: raw.version, screenTemplate: raw.screenTemplate, machines };
}

export async function saveKit(kit) { await store.put("kit", kit); }

export async function withExtras(kit) {

  try {
    const r = await fetch(ROOT + "extra-previews.json", { cache: "no-cache" });
    if (!r.ok) return kit;
    const extra = new Map((await r.json()).map((e) => [e.id, e.preview]));
    for (const m of kit.machines) if (!m.preview?.wasm && extra.has(m.id)) m.preview = { ...(m.preview ?? {}), ...extra.get(m.id) };
  } catch {}
  return kit;
}
export async function loadKit() { return (await store.get("kit")) ?? null; }

async function firstOf(paths, onProgress = null) {
  for (const p of paths) {
    try {
      const r = await fetch(p, { cache: "no-cache", credentials: "omit" });
      if (!r.ok) continue;
      const total = Number(r.headers.get("content-length")) || 0;
      if (!onProgress || !total || !r.body) return new Uint8Array(await r.arrayBuffer());
      const parts = [], reader = r.body.getReader();
      let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress(got / total); }
      const out = new Uint8Array(got); let at = 0;
      for (const part of parts) { out.set(part, at); at += part.length; }
      return out;
    } catch {}
  }
  return null;
}

async function bytesSha(bytes) {
  if (!crypto.subtle) { let h = 0x811c9dc5; for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0; return `${bytes.length}-${h.toString(16)}`; }
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function fetchKit(onProgress = null) {
  const bytes = await firstOf([ROOT + "kit.json.gz", "/open-xy/kit.json.gz"], onProgress);
  if (!bytes) throw new Error("Could not download the kit here: use Load kit with a downloaded kit.json.gz.");
  const kit = await parseKit(bytes);
  kit.sourceSha = await bytesSha(bytes);
  return kit;
}

export function composed(kit, machine) {
  return kit.screenTemplate.replace("</svg>", machine.artwork + "</svg>");
}

const CANVAS = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="220" viewBox="0 0 480 220"></svg>';
function kitHeader(template) {
  const bar = template.match(/<g id="bar">([\s\S]*?)<\/g>/);
  const rects = [...(bar?.[1] ?? "").matchAll(/<rect\b([^>]*)\/?>/g)].map((r) => r[1]);
  if (rects.length !== 8) throw new Error("Unexpected screen template header");
  const attr = (s, k) => s.match(new RegExp(`\\s${k}="([^"]*)"`))?.[1];
  const blocks = rects.map((r, i) => {
    const [x, w, h] = ["x", "width", "height"].map((k) => parseInt(attr(r, k) ?? "0", 10));
    return `<path id="bar_${i}" d="M${x} 0L${x + w} 0L${x + w} ${h}L${x} ${h}Z" fill="${attr(r, "fill")}"/>`;
  });
  return '<g id="bar">' + blocks.join("") + "</g>\n  " + template.slice(template.indexOf('<g id="values">'), template.lastIndexOf("</svg>"));
}
export function installed(kit, machine, { template = kit.screenTemplate, artwork = machine.artwork } = {}) {
  if (!machine.fullCanvas) return template.replace("</svg>", artwork + "</svg>");
  return CANVAS.replace("</svg>", artwork + (machine.kind === "drum" ? kitHeader(template) : "") + "</svg>");
}

export const PROBE_KEY = "probe8:";
const probes = new Map();
export async function probed(machine) {
  if (!machine?.preview?.wasm || machine.preview.dot) return null;
  const key = PROBE_KEY + machine.preview.sha256;
  if (probes.has(key)) return probes.get(key);
  let r = await store.get(key);
  if (!r) { r = await probe(machine); await store.put(key, r); }
  probes.set(key, r);
  return r;
}
export const probedNow = (machine) => (machine?.preview?.wasm ? probes.get(PROBE_KEY + machine.preview.sha256) ?? null : null);
