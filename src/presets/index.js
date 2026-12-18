import generated from "./generated.json" with { type: "json" };
import { spread } from "../engine/colour.js";

const tinted = (id, name, bg, fg, colours) => ({ id, name, group: "Tinted", ramp: { bg, mid: null, fg }, knobs: colours.map(spread) });
const TINTED = [
  tinted("tint-ink", "Ink", "#071018", "#E7EEF6", ["#2F6FAD", "#5B93C4", "#7EADD4", "#A9C6E4"]),
  tinted("tint-pine", "Pine", "#07140E", "#E7F3EA", ["#1F7A45", "#3D9A62", "#6AAA78", "#8FBF9A"]),
  tinted("tint-clay", "Clay", "#140C09", "#F6ECE6", ["#B85A3A", "#D47858", "#C48A62", "#E0A888"]),
  tinted("tint-sea", "Sea", "#061412", "#E6F4F2", ["#0E7A72", "#1A9A90", "#3AAAA0", "#7EC8C0"]),
  tinted("tint-plum", "Plum", "#120810", "#F6E8F2", ["#8A3D6E", "#A85A88", "#C078A0", "#D4A0BC"]),
  tinted("tint-sand", "Sand", "#14110C", "#F6F1E6", ["#A88448", "#C4A46A", "#D4BC8A", "#E4D4B0"]),
  tinted("tint-rose", "Rose", "#14080C", "#F8ECEE", ["#B84D62", "#D47084", "#E0909C", "#F0B8C0"]),
  tinted("tint-slate", "Slate", "#0C1014", "#E8EEF2", ["#4A6274", "#6A8496", "#8AA0B0", "#B0C4D0"]),
];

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
  ...TINTED,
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
