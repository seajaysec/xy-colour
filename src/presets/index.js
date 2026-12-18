import generated from "./generated.json" with { type: "json" };

const RED_GREEN = {
  id: "palette-redgreen", name: "Red-green", group: "Colour-blind",
  note: "Stays distinct if red and green look alike.",
  ramp: { bg: "#07090E", mid: null, fg: "#F7F4EC" },
  knobs: [
    ["#000C19", "#00385C", "#0072B2", "#75A7D1", "#C7DBED"],
    ["#241500", "#785100", "#E69F00", "#F1C582", "#FAE8CE"],
    ["#262304", "#7E771E", "#F0E442", "#F5EF9A", "#FBF9D8"],
    ["#110107", "#450C28", "#882255", "#BA7792", "#E5C7D2"],
  ],
};
const BLUE_YELLOW = {
  id: "palette-blueyellow", name: "Blue-yellow", group: "Colour-blind",
  note: "Stays distinct if blue and yellow look alike.",
  ramp: { bg: "#10080A", mid: null, fg: "#F4F7F7" },
  knobs: [
    ["#1D0202", "#671411", "#C7302A", "#E4877B", "#F8CFC9"],
    ["#00110E", "#03463D", "#0C8A7A", "#7CB6AA", "#CBE1DC"],
    ["#220C1E", "#753768", "#E070C8", "#EFA8DD", "#FADCF2"],
    ["#262624", "#7F7E7A", "#F2F0EA", "#F7F6F2", "#FCFBFA"],
  ],
};
export const PRESETS = [
  { id: "field", name: "Field colours", base: "field", needsField: true },
  { id: "field-classic", name: "Field classic", base: "field", classic: true, needsField: true },
  { id: "stock", name: "Stock", base: "stock" },
  RED_GREEN,
  BLUE_YELLOW,
  ...generated,
];

export const RETIRED = {
  "look-mono": "palette-tide", "look-moss": "palette-tide", "look-warm": "palette-tide", "look-cool": "palette-tide",
  "look-dim": "palette-tide", "palette-ember": "palette-tide", "palette-neon": "palette-tide", "palette-dusk": "palette-tide",
  "palette-heath": "palette-tide", "look-bubblegum": "look-rose", "look-terminal": "look-phosphor", "look-night": "look-ice",
};
export const currentId = (id) => RETIRED[id] ?? id;
