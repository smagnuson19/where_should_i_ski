export type GlossaryKey =
  | "snotel"
  | "enso"
  | "oni"
  | "swe"
  | "snowfall"
  | "peakSwe"
  | "pctMedian"
  | "waterYear"
  | "elevBand"
  | "lowConfidence"
  | "huc";

export const GLOSSARY: Record<GlossaryKey, { term: string; definition: string }> = {
  snotel: {
    term: "SNOTEL",
    definition:
      "USDA NRCS automated SNOw TELemetry sites. About 950 mountain stations across the West and Alaska measure snowpack, snow depth and air temperature.",
  },
  enso: {
    term: "ENSO",
    definition:
      "El Niño–Southern Oscillation: the swing between warmer (El Niño) and cooler (La Niña) surface water in the tropical Pacific. It shifts where the winter jet stream sends storms.",
  },
  oni: {
    term: "ONI",
    definition:
      "Oceanic Niño Index: NOAA's 3-month average sea-surface temperature difference from normal in the central tropical Pacific. Winters at +0.5 °C or warmer count as El Niño, −0.5 °C or cooler as La Niña, anything between as Neutral.",
  },
  swe: {
    term: "SWE",
    definition:
      "Snow water equivalent: the inches of water you would get by melting the snowpack. As a rough guide, 1 inch of SWE is about 3–5 inches of settled snow.",
  },
  snowfall: {
    term: "Snowfall vs. SWE",
    definition:
      "Snowfall is new snow measured as it falls (inches or centimeters of depth). SWE is how much water the snowpack holds. They usually move together, but a warm stormy winter can have big snowfall and low peak SWE. Resort markers use snowfall; the US region map uses snowpack (SWE).",
  },
  peakSwe: {
    term: "Peak SWE",
    definition:
      "The most water the snowpack held during the winter, in inches, taken from the highest end-of-month reading. A peak in the middle of a month can read slightly low.",
  },
  pctMedian: {
    term: "% of median",
    definition:
      "A winter's peak SWE compared with the middle (median) winter at the same sites over the selected years. 100% is a typical winter; 120% means 20% more snow than typical.",
  },
  waterYear: {
    term: "Water year",
    definition:
      "October 1 to September 30, named for the year it ends. Water year 2024 is the 2023–24 winter.",
  },
  elevBand: {
    term: "Elevation band",
    definition:
      "Sites grouped by elevation, for example 6,500–8,500 ft. Higher sites stay colder, so they usually hold more snow and react differently to warm winters.",
  },
  lowConfidence: {
    term: "Low confidence",
    definition:
      "Fewer than 5 winters of that ENSO phase fall in the selected years, so a single unusual winter can swing the result.",
  },
  huc: {
    term: "HUC (hydrologic unit)",
    definition:
      "A USGS watershed code. Each pair of digits nests a smaller drainage, so a 6-digit HUC is a river basin such as the Upper Colorado's Gunnison, the same basins NRCS uses on its snowpack maps.",
  },
};
