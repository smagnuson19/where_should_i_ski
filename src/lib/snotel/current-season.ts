import { RegionInfo, SnotelStation, StationMonthPoint } from "@/types/snotel";
import { median, round } from "@/lib/snotel/stats";

/** A single site's percent is hidden when its median for the date is this thin. */
const MIN_SITE_MEDIAN_IN = 0.5;
/** A group's percent needs this much combined median SWE, so a dusting can't read as 400%. */
const MIN_GROUP_MEDIAN_IN = 0.5;
/** States and regions need a few sites; basins follow NRCS and show any basin with a reporting site. */
const MIN_SITES = 3;
/** Readings older than this, relative to the newest network day, are left out. */
const MAX_STALE_DAYS = 3;

export interface CurrentReading {
  swe: number;
  date: string;
  /** NRCS's published median SWE for this site and day, when it has one. */
  median?: number | null;
}

export interface CurrentSweResponse {
  source: string;
  fetchedAt: string;
  latestDate: string;
  reporting: number;
  partial: boolean;
  readings: Record<string, CurrentReading>;
}

export interface TrackerStation {
  swe: number;
  observedOn: string;
  medianSwe: number | null;
  /** True when the median is NRCS's daily value rather than interpolated from our month-end history. */
  officialMedian: boolean;
  pctOfMedian: number | null;
  /** Where El Niño winters usually sit, as % of median, on this date. */
  elNinoNowPct: number | null;
  /** Interpolated historical curves used for the El Niño comparison. */
  curveMedian: number | null;
  curveElNino: number | null;
}

export interface TrackerGroup {
  id: string;
  name: string;
  reporting: number;
  /** Median SWE among sites that reported, in inches. */
  swe: number | null;
  /** NRCS-style index: total current SWE over total median SWE across the group's sites. */
  pctOfMedian: number | null;
  elNinoNowPct: number | null;
}

export interface TrackerSnapshot {
  observedOn: string;
  reporting: number;
  /** Month key (1–12) of the month-end snapshot closest to the observation. */
  chartMonth: number;
  stations: Map<string, TrackerStation>;
  byState: Map<string, TrackerGroup>;
  byBasin: Map<string, TrackerGroup>;
  regions: TrackerGroup[];
  west: TrackerGroup;
}

interface CurvePosition {
  prevMonth: number;
  month: number;
  /** 0 on the previous month-end, 1 on this month-end. */
  frac: number;
}

export function curvePosition(isoDate: string): CurvePosition {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const frac = days <= 1 ? 0 : Math.min(1, Math.max(0, (day - 1) / (days - 1)));
  return { prevMonth: month === 1 ? 12 : month - 1, month, frac };
}

export function chartAnchorMonth(isoDate: string): number {
  const pos = curvePosition(isoDate);
  return pos.frac < 0.5 ? pos.prevMonth : pos.month;
}

function mix(a: number | null | undefined, b: number | null | undefined, t: number): number | null {
  const aOk = typeof a === "number" && Number.isFinite(a);
  const bOk = typeof b === "number" && Number.isFinite(b);
  if (aOk && bOk) return a * (1 - t) + b * t;
  if (t <= 0.5 && aOk) return a;
  if (t > 0.5 && bOk) return b;
  if (aOk) return a;
  if (bOk) return b;
  return null;
}

/** Historical end-of-month SWE (or snow depth), interpolated to the observation date. */
export function normalsOnDate(
  curves: Record<string, StationMonthPoint>,
  isoDate: string,
  element: "swe" | "snwd" = "swe"
) {
  const { prevMonth, month, frac } = curvePosition(isoDate);
  const prev = curves[String(prevMonth)];
  const next = curves[String(month)];
  const medianKey = element === "swe" ? "sweMedian" : "snwdMedian";
  const elNinoKey = element === "swe" ? "sweElNino" : "snwdElNino";
  return {
    median: mix(prev?.[medianKey], next?.[medianKey], frac),
    elNino: mix(prev?.[elNinoKey], next?.[elNinoKey], frac),
  };
}

function ratioPct(value: number, baseline: number, minBaseline: number): number | null {
  if (baseline < minBaseline) return null;
  const pct = (value / baseline) * 100;
  return Number.isFinite(pct) ? Math.round(pct) : null;
}

function daysBetween(earlier: string, later: string): number {
  const a = Date.parse(`${earlier.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${later.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
  return Math.round((b - a) / 86_400_000);
}

function groupOf(id: string, name: string, rows: TrackerStation[], minSites: number): TrackerGroup {
  let sweSum = 0;
  let medianSum = 0;
  let curveElNinoSum = 0;
  let curveMedianSum = 0;
  for (const r of rows) {
    if (r.medianSwe !== null) {
      sweSum += r.swe;
      medianSum += r.medianSwe;
    }
    if (r.curveMedian !== null && r.curveElNino !== null) {
      curveElNinoSum += r.curveElNino;
      curveMedianSum += r.curveMedian;
    }
  }
  const enough = rows.length >= minSites;
  return {
    id,
    name,
    reporting: rows.length,
    swe: enough && rows.length ? round(median(rows.map((r) => r.swe)), 1) : null,
    pctOfMedian: enough ? ratioPct(sweSum, medianSum, MIN_GROUP_MEDIAN_IN) : null,
    elNinoNowPct: enough ? ratioPct(curveElNinoSum, curveMedianSum, MIN_GROUP_MEDIAN_IN) : null,
  };
}

function push<K>(map: Map<K, TrackerStation[]>, key: K, row: TrackerStation) {
  const list = map.get(key);
  if (list) list.push(row);
  else map.set(key, [row]);
}

export function buildTrackerSnapshot(
  stations: SnotelStation[],
  readings: Record<string, CurrentReading>,
  latestDate: string,
  regions: Record<string, RegionInfo>
): TrackerSnapshot {
  const byStation = new Map<string, TrackerStation>();
  const stateRows = new Map<string, TrackerStation[]>();
  const basinRows = new Map<string, TrackerStation[]>();
  const regionRows = new Map<string, TrackerStation[]>();

  for (const station of stations) {
    const reading = readings[station.triplet];
    if (!reading || daysBetween(reading.date, latestDate) > MAX_STALE_DAYS) continue;
    const normals = normalsOnDate(station.monthlyCurves, reading.date);
    const official = typeof reading.median === "number" && Number.isFinite(reading.median);
    const medianSwe = official ? (reading.median as number) : normals.median === null ? null : round(normals.median, 1);
    const row: TrackerStation = {
      swe: reading.swe,
      observedOn: reading.date,
      medianSwe,
      officialMedian: official,
      pctOfMedian: medianSwe === null ? null : ratioPct(reading.swe, medianSwe, MIN_SITE_MEDIAN_IN),
      elNinoNowPct:
        normals.median === null || normals.elNino === null ? null : ratioPct(normals.elNino, normals.median, 1),
      curveMedian: normals.median,
      curveElNino: normals.elNino,
    };
    byStation.set(station.triplet, row);
    push(stateRows, station.state, row);
    push(regionRows, station.region, row);
    if (station.huc?.length >= 6) push(basinRows, station.huc.slice(0, 6), row);
  }

  const byState = new Map<string, TrackerGroup>();
  for (const [postal, rows] of stateRows) byState.set(postal, groupOf(postal, postal, rows, MIN_SITES));
  const byBasin = new Map<string, TrackerGroup>();
  for (const [huc6, rows] of basinRows) byBasin.set(huc6, groupOf(huc6, huc6, rows, 1));

  const regionList = Object.values(regions)
    .map((region) => groupOf(region.id, region.shortName, regionRows.get(region.id) ?? [], MIN_SITES))
    .sort(
      (a, b) =>
        (b.pctOfMedian ?? -Infinity) - (a.pctOfMedian ?? -Infinity) || a.name.localeCompare(b.name)
    );

  return {
    observedOn: latestDate,
    reporting: byStation.size,
    chartMonth: chartAnchorMonth(latestDate),
    stations: byStation,
    byState,
    byBasin,
    regions: regionList,
    west: groupOf("ALL", "The West", [...byStation.values()], MIN_SITES),
  };
}

/** Positive when today is snowier than El Niño winters usually are on this date. */
export function trackingGap(now: number | null, analog: number | null): number | null {
  if (now === null || analog === null) return null;
  return now - analog;
}
