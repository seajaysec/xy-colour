import generated from "./generated.json" with { type: "json" };

export const PRESETS = [
  { id: "field", name: "Field colours", base: "field", needsField: true },
  { id: "field-classic", name: "Field classic", base: "field", classic: true, needsField: true },
  { id: "stock", name: "Stock", base: "stock" },
  ...generated,
];

export const RETIRED = {
  "look-mono": "palette-tide", "look-moss": "palette-tide", "look-warm": "palette-tide", "look-cool": "palette-tide",
  "look-dim": "palette-tide", "palette-ember": "palette-tide", "palette-neon": "palette-tide", "palette-dusk": "palette-tide",
  "palette-heath": "palette-tide", "look-bubblegum": "look-rose", "look-terminal": "look-phosphor", "look-night": "look-ice",
};
export const currentId = (id) => RETIRED[id] ?? id;
