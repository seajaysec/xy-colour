export function fillSample(display) {
  const at = display.api.opxy_display_sample?.();
  if (!at) return;
  const dv = new DataView(display.api.memory.buffer), words = [1, 1, 1, 88200, 44100, 1, 0, 88200, 0];
  words.forEach((v, i) => dv.setUint32(at + 4 * i, v, true));
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < 96; b++) {
    const env = Math.exp(-b / 28) * 0.95 + 0.12 * Math.exp(-(((b - 60) / 10) ** 2));
    const a = Math.round(32000 * env * (0.45 + 0.55 * rnd()));
    dv.setInt16(at + 36 + 2 * b, -a, true);
    dv.setInt16(at + 36 + 192 + 2 * b, a, true);
  }
  dv.setInt32(at + 36 + 384, 0, true);
}
