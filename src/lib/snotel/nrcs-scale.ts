/** NRCS iMap's percent-of-median categories, so the tracker reads like the official basin maps. */
export const NRCS_BINS = [
  { max: 50, color: "#e0352b", label: "Under 50%" },
  { max: 70, color: "#f0901f", label: "50–69%" },
  { max: 90, color: "#f2df3a", label: "70–89%" },
  { max: 110, color: "#5ccf55", label: "90–109%" },
  { max: 130, color: "#8eeedb", label: "110–129%" },
  { max: 150, color: "#3fa2e6", label: "130–149%" },
  { max: Infinity, color: "#2130d0", label: "150% and up" },
] as const;

export const NRCS_NO_DATA = "#c9c2ae";

export function nrcsColor(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return NRCS_NO_DATA;
  return (NRCS_BINS.find((b) => pct < b.max) ?? NRCS_BINS[NRCS_BINS.length - 1]).color;
}

/** Dark text stays readable on the light middle bins; the ends of the scale need white. */
export function nrcsInk(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "#1c2a21";
  return pct < 50 || pct >= 130 ? "#ffffff" : "#1c2a21";
}
