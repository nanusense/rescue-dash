// Shared by the dashboard and the 2027 sync script, so both read species names the same way.
const SPECIES_ALIASES = {
  "Annamalai Wolf Snake": "Anamalai Wolf Snake",
  "Buff-Striped Keelback":  "Buff Striped Keelback",
  "Checkered Keelback(S)":  "Checkered Keelback",
  "Striped Keelback":       "Buff Striped Keelback",
  "Common Trinket":         "Trinket",
  "Streaked Kukri":         "Russell's Kukri",
  "Vine Snake":             "Green Vine Snake",
};

export function normalizeSpecies(s) {
  const titled = (s || "Unknown").trim()
    .toLowerCase()
    .replace(/(?<!['])\b\w/g, c => c.toUpperCase());
  return SPECIES_ALIASES[titled] || titled;
}

const VENOMOUS_KEYWORDS = ["cobra", "viper", "krait", "saw-scaled"];
export const isVenomousName = (name) => VENOMOUS_KEYWORDS.some((k) => name?.toLowerCase().includes(k));
