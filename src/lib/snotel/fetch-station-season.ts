import { cacheLife } from "next/cache";
import {
  BAND_HIGH,
  BAND_LOW,
  monthDayKey,
  quantile,
  SeasonElement,
  SeasonNormalsInfo,
  SeasonRank,
  StationSeasonDay,
  StationSeasonResponse,
  waterYearDates,
} from "@/lib/snotel/station-season";

const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data";
const HEADERS = { Accept: "application/json", "User-Agent": "SNOTEL-ENSO-Climate-Explorer/1.0" };
/** NRCS's current normals period. */
const NORMALS_START = 1991;
const NORMALS_END = 2020;
/** Below this many winters in 1991–2020 (often snow depth sensors added in the 2000s), the window widens to every winter since 1991. */
const MIN_NORMAL_YEARS = 10;
/** A winter counts toward normals when the sensor reported on this share of Nov–Apr days, as in the ingest scripts. */
const MIN_COVERAGE = 0.8;
const SEASON_DAYS = 181;
const MIN_DAY_VALUES = 5;
/** Centered window, in days, that smooths the day-to-day jitter of 20–30 winters' medians. */
const SMOOTH_DAYS = 7;
const AWDB_CODE: Record<SeasonElement, string> = { swe: "WTEQ", depth: "SNWD" };
const LIMIT: Record<SeasonElement, number> = { swe: 250, depth: 1000 };

interface AwdbValue {
  date?: string;
  value?: number | null;
  median?: number | null;
}

interface AwdbBlock {
  stationElement?: { elementCode?: string };
  timingCentralTendencies?: {
    medianPeak?: { month?: number; day?: number; value?: number };
    medianMeltout?: { month?: number; day?: number };
  };
  values?: AwdbValue[];
}

interface ElementBaseline {
  info: SeasonNormalsInfo;
  /** Month-day key -> that day's readings across the normal winters, sorted ascending. */
  byDay: Record<string, number[]>;
}

type StationBaseline = Record<SeasonElement, ElementBaseline | null>;

async function fetchAwdb(triplet: string, begin: string, end: string, withMedian: boolean): Promise<AwdbBlock[]> {
  const params = new URLSearchParams({
    stationTriplets: triplet,
    elements: "WTEQ,SNWD",
    duration: "DAILY",
    beginDate: begin,
    endDate: end,
  });
  if (withMedian) params.set("centralTendencyType", "MEDIAN");
  const resp = await fetch(`${AWDB}?${params}`, { headers: HEADERS });
  if (!resp.ok) throw new Error(`USDA AWDB API returned HTTP ${resp.status}`);
  const raw = (await resp.json()) as { data?: AwdbBlock[] }[];
  return Array.isArray(raw) ? raw[0]?.data ?? [] : [];
}

function blockFor(blocks: AwdbBlock[], element: SeasonElement): AwdbBlock | undefined {
  return blocks.find((b) => b.stationElement?.elementCode === AWDB_CODE[element]);
}

function cleanValue(raw: number | null | undefined, element: SeasonElement): number | null {
  if (raw === null || raw === undefined) return null;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 && v < LIMIT[element] ? v : null;
}

function inSeason(isoDate: string): boolean {
  const month = Number(isoDate.slice(5, 7));
  return month >= 11 || month <= 4;
}

function buildElementBaseline(block: AwdbBlock | undefined, element: SeasonElement): ElementBaseline | null {
  const byYear = new Map<number, { seasonDays: number; values: [string, number][] }>();
  for (const point of block?.values ?? []) {
    const value = cleanValue(point.value, element);
    if (!point.date || value === null) continue;
    const date = point.date.slice(0, 10);
    const [year, month] = date.split("-").map(Number);
    const wy = month >= 10 ? year + 1 : year;
    const entry = byYear.get(wy) ?? { seasonDays: 0, values: [] };
    if (inSeason(date)) entry.seasonDays += 1;
    if (date.slice(5) !== "02-29") entry.values.push([date.slice(5), value]);
    byYear.set(wy, entry);
  }
  const complete = [...byYear.entries()].filter(([, e]) => e.seasonDays >= MIN_COVERAGE * SEASON_DAYS);
  const normalYears = complete.filter(([wy]) => wy >= NORMALS_START && wy <= NORMALS_END);
  const used = normalYears.length >= MIN_NORMAL_YEARS ? normalYears : complete;
  if (used.length < MIN_DAY_VALUES) return null;

  const byDay: Record<string, number[]> = {};
  for (const [, entry] of used) {
    for (const [md, value] of entry.values) (byDay[md] ??= []).push(value);
  }
  for (const list of Object.values(byDay)) list.sort((a, b) => a - b);
  const years = used.map(([wy]) => wy);
  return { info: { firstYear: Math.min(...years), lastYear: Math.max(...years), years: years.length }, byDay };
}

/** Daily readings for every normal winter at one site; they only change when a new water year completes. */
async function stationBaseline(triplet: string, lastCompleteWaterYear: number): Promise<StationBaseline> {
  "use cache";
  cacheLife("weeks");
  const blocks = await fetchAwdb(triplet, `${NORMALS_START - 1}-10-01`, `${lastCompleteWaterYear}-09-30`, false);
  return {
    swe: buildElementBaseline(blockFor(blocks, "swe"), "swe"),
    depth: buildElementBaseline(blockFor(blocks, "depth"), "depth"),
  };
}

async function seasonToDate(triplet: string, waterYear: number, today: string): Promise<AwdbBlock[]> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 1800, expire: 86_400 });
  return fetchAwdb(triplet, `${waterYear - 1}-10-01`, today, true);
}

function round1(v: number | null): number | null {
  return v === null ? null : Math.round(v * 10) / 10;
}

function smooth(values: (number | null)[]): (number | null)[] {
  const half = Math.floor(SMOOTH_DAYS / 2);
  return values.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      const v = values[j];
      if (v !== null) {
        sum += v;
        n += 1;
      }
    }
    return n > half ? sum / n : null;
  });
}

function normalSeries(baseline: ElementBaseline | null, dates: string[], q: number): (number | null)[] {
  if (!baseline) return dates.map(() => null);
  return smooth(
    dates.map((d) => {
      const values = baseline.byDay[monthDayKey(d)];
      return values && values.length >= MIN_DAY_VALUES ? quantile(values, q) : null;
    })
  );
}

function readings(block: AwdbBlock | undefined, element: SeasonElement) {
  const value = new Map<string, number>();
  const median = new Map<string, number>();
  for (const point of block?.values ?? []) {
    if (!point.date) continue;
    const date = point.date.slice(0, 10);
    const v = cleanValue(point.value, element);
    if (v !== null) value.set(date, v);
    const m = cleanValue(point.median, element);
    if (m !== null) median.set(date, m);
  }
  return { value, median };
}

function rankOn(baseline: ElementBaseline | null, date: string | null, value: number | undefined): SeasonRank | null {
  if (!baseline || !date || value === undefined) return null;
  const values = baseline.byDay[monthDayKey(date)];
  if (!values || values.length < MIN_DAY_VALUES) return null;
  return {
    date,
    below: values.filter((v) => v < value).length,
    above: values.filter((v) => v > value).length,
    of: values.length,
  };
}

function latestDateOf(map: Map<string, number>): string | null {
  let best: string | null = null;
  for (const d of map.keys()) if (!best || d > best) best = d;
  return best;
}

function dateInWaterYear(waterYear: number, month?: number, day?: number): string | null {
  if (!month || !day) return null;
  const year = month >= 10 ? waterYear - 1 : waterYear;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** This water year's daily SWE and snow depth at one SNOTEL site, against its daily normals. */
export async function fetchStationSeason(triplet: string, today: string): Promise<StationSeasonResponse> {
  const [year, month] = today.split("-").map(Number);
  const waterYear = month >= 10 ? year + 1 : year;
  const [baseline, current] = await Promise.all([
    stationBaseline(triplet, waterYear - 1),
    seasonToDate(triplet, waterYear, today),
  ]);

  const sweBlock = blockFor(current, "swe");
  const swe = readings(sweBlock, "swe");
  const depth = readings(blockFor(current, "depth"), "depth");
  const dates = waterYearDates(waterYear);
  const sweNormal = normalSeries(baseline.swe, dates, 0.5);
  const sweLow = normalSeries(baseline.swe, dates, BAND_LOW);
  const sweHigh = normalSeries(baseline.swe, dates, BAND_HIGH);
  const depthNormal = normalSeries(baseline.depth, dates, 0.5);
  const depthLow = normalSeries(baseline.depth, dates, BAND_LOW);
  const depthHigh = normalSeries(baseline.depth, dates, BAND_HIGH);

  const days: StationSeasonDay[] = dates.map((date, i) => ({
    date,
    swe: round1(swe.value.get(date) ?? null),
    sweMedian: round1(swe.median.get(date) ?? sweNormal[i]),
    sweLow: round1(sweLow[i]),
    sweHigh: round1(sweHigh[i]),
    depth: depth.value.get(date) ?? null,
    depthMedian: round1(depthNormal[i]),
    depthLow: round1(depthLow[i]),
    depthHigh: round1(depthHigh[i]),
  }));

  const sweDate = latestDateOf(swe.value);
  const depthDate = latestDateOf(depth.value);
  const latestDate = [sweDate, depthDate].filter((d): d is string => d !== null).sort().pop() ?? null;
  const timing = sweBlock?.timingCentralTendencies;
  const peakDate = dateInWaterYear(waterYear, timing?.medianPeak?.month, timing?.medianPeak?.day);
  const peakSwe = cleanValue(timing?.medianPeak?.value, "swe");

  return {
    triplet,
    waterYear,
    fetchedAt: new Date().toISOString(),
    latestDate,
    days,
    normals: { swe: baseline.swe?.info ?? null, depth: baseline.depth?.info ?? null },
    rank: {
      swe: rankOn(baseline.swe, sweDate, sweDate ? swe.value.get(sweDate) : undefined),
      depth: rankOn(baseline.depth, depthDate, depthDate ? depth.value.get(depthDate) : undefined),
    },
    medianPeak: peakDate && peakSwe !== null ? { date: peakDate, swe: peakSwe } : null,
    medianMeltout: dateInWaterYear(waterYear, timing?.medianMeltout?.month, timing?.medianMeltout?.day),
  };
}
