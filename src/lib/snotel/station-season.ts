import { StationMonthPoint } from "@/types/snotel";
import { normalsOnDate } from "@/lib/snotel/current-season";

export type SeasonElement = "swe" | "depth";

export interface StationSeasonDay {
  date: string;
  swe: number | null;
  /** NRCS's published daily median where it has one, otherwise the site's own 1991–2020 daily median. */
  sweMedian: number | null;
  sweLow: number | null;
  sweHigh: number | null;
  depth: number | null;
  depthMedian: number | null;
  depthLow: number | null;
  depthHigh: number | null;
}

export interface SeasonNormalsInfo {
  firstYear: number;
  lastYear: number;
  years: number;
}

/** Where today's reading falls among the normal winters on the same date. */
export interface SeasonRank {
  date: string;
  below: number;
  above: number;
  of: number;
}

/** "More than 17 of 30 winters" when today sits in the upper half, otherwise "less than 28 of 30 winters". */
export function rankPhrase(rank: SeasonRank, more: string, less: string): string {
  return rank.below >= rank.above
    ? `${more} than ${rank.below} of ${rank.of} winters`
    : `${less} than ${rank.above} of ${rank.of} winters`;
}

export interface StationSeasonResponse {
  triplet: string;
  waterYear: number;
  fetchedAt: string;
  latestDate: string | null;
  days: StationSeasonDay[];
  normals: Record<SeasonElement, SeasonNormalsInfo | null>;
  rank: Record<SeasonElement, SeasonRank | null>;
  /** NRCS's median peak SWE and its typical date in this water year. */
  medianPeak: { date: string; swe: number } | null;
  medianMeltout: string | null;
}

export const TRIPLET_PATTERN = /^[0-9A-Za-z]+:[A-Z]{2}:SNTLT?$/;
/** Percentile band drawn around the median, matching the "normal range" NRCS charts shade. */
export const BAND_LOW = 0.1;
export const BAND_HIGH = 0.9;

export function waterYearOf(isoDate: string): number {
  const [year, month] = isoDate.slice(0, 10).split("-").map(Number);
  return month >= 10 ? year + 1 : year;
}

export function addDaysIso(isoDate: string, days: number): string {
  const t = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Every calendar day of a water year, Oct 1 through Sep 30. */
export function waterYearDates(waterYear: number): string[] {
  const out: string[] = [];
  const end = `${waterYear}-09-30`;
  for (let d = `${waterYear - 1}-10-01`; d <= end; d = addDaysIso(d, 1)) out.push(d);
  return out;
}

/** Month-day key used to line up winters; Feb 29 borrows Feb 28's normals. */
export function monthDayKey(isoDate: string): string {
  const md = isoDate.slice(5, 10);
  return md === "02-29" ? "02-28" : md;
}

export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function latestReading(days: StationSeasonDay[], element: SeasonElement): StationSeasonDay | null {
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i][element] !== null) return days[i];
  }
  return null;
}

export function pctOf(value: number | null | undefined, baseline: number | null | undefined, minBaseline: number) {
  if (value === null || value === undefined || baseline === null || baseline === undefined) return null;
  if (baseline < minBaseline) return null;
  const pct = (value / baseline) * 100;
  return Number.isFinite(pct) ? Math.round(pct) : null;
}

/** A site's percent is hidden while its median is this thin, as on the tracker map. */
export const MIN_MEDIAN: Record<SeasonElement, number> = { swe: 0.5, depth: 2 };
/** The El Niño ratio needs a real month-end snowpack on both sides of the date. */
const MIN_CURVE: Record<SeasonElement, number> = { swe: 1, depth: 4 };

/** El Niño winters at this site as a share of all winters on this date, from its month-end history. */
export function elNinoRatio(
  curves: Record<string, StationMonthPoint>,
  isoDate: string,
  element: SeasonElement
): number | null {
  const { median, elNino } = normalsOnDate(curves, isoDate, element === "swe" ? "swe" : "snwd");
  if (median === null || elNino === null || median < MIN_CURVE[element]) return null;
  const ratio = elNino / median;
  return Number.isFinite(ratio) ? ratio : null;
}
