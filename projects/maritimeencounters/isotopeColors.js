// Colours of a site's three closest mining sites, shared by the map and the lead
// isotope chart so a mine has the same colour in both. These are the first three
// slots of the validated categorical palette: the only ones that stay apart for
// colour-blind readers when all three are on screen at once (as in a scatter plot).
export const MATCH_COLORS = ["#257de0", "#f47230", "#00b894"];

// The selected site's own samples, and ore samples of every other mine.
export const SELECTED_COLOR = "#191919";
export const ORE_COLOR = "#b4b4b4";
export const ARTEFACT_COLOR = "#666666";

// How many ore regions a site is consistent with (isotopeData.categoryOf). An ordered
// scale, so one hue from dark (one region: the clearest result) to light (many); sites
// with none are hollow rings. Light fills get a dark edge to stand out on the map.
export const CATEGORIES = [
  { key: "one", label: "1 ore region", fill: "#1757ac", stroke: "#ffffff" },
  { key: "few", label: "2–3 ore regions", fill: "#6aabf1", stroke: "#1757ac" },
  { key: "many", label: "4 or more ore regions", fill: "#cce3fd", stroke: "#1757ac" },
  { key: "none", label: "No ore region close", fill: "#ffffff", stroke: "#191919" },
];
export const CATEGORY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

// Ores of a picked region, and the mines with a close ore for a picked site.
export const REGION_COLOR = "#f47230";
