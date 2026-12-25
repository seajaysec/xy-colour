import * as Mtp from "../../vendor/open-xy/mtp.mjs";

export const supported = () => Mtp.supported();
const DISPLAY = "content/display";
const WRITABLE = /^content\/display\/[^/\\]+\.svg$/;

async function session(fn, stage = () => {}) {
  try {
    const device = await (Mtp.Device.request());
    stage("chosen");
    try { await device.open(); stage("open"); return await fn(device); } finally { await device.close(); }
  } finally {  }
}

export function pull(onProgress = () => {}, stage = () => {}) {
  return session(async (device) => {
    const list = (await device.list(DISPLAY)).filter((f) => !f.folder);
    stage("listed", list.length);
    const out = new Map();
    for (const [i, f] of list.entries()) {
      onProgress(i / list.length, f.name);
      out.set(f.name, await device.read(`${DISPLAY}/${f.name}`, { maxBytes: Math.max(1, f.size) }));
    }
    onProgress(1, "");
    return out;
  }, stage);
}

export function send(files, { onProgress = () => {}, keep = async () => {}, wrote = async () => {} } = {}) {
  for (const name of files.keys())
    if (!WRITABLE.test(`${DISPLAY}/${name}`)) throw new Error(`Refusing to write ${name}: only content/display/*.svg is written.`);
  return session(async (device) => {
    const existing = new Map((await device.list(DISPLAY)).map((f) => [f.name, f]));
    let i = 0;
    for (const [name, bytes] of files) {
      const path = `${DISPLAY}/${name}`;
      onProgress(i++ / files.size, name);
      if (existing.has(name)) {
        const was = await device.read(path, { maxBytes: Math.max(1, existing.get(name).size) });

        await keep(name, was);
      }
      await device.send(path, bytes, { replace: async () => true });
      const back = await device.read(path, { maxBytes: Math.max(1, bytes.length) });
      if (back.length !== bytes.length || back.some((b, j) => b !== bytes[j])) throw new Error(`${name} did not read back the same after writing.`);
      await wrote(name, bytes);
    }
    onProgress(1, "");
  });
}
