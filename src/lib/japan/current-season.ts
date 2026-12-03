import { MonthlySnow, StationData } from "@/types/japan-enso";
import { ENSO_PHASES } from "@/types/snotel-range";
import { JAPAN_REGIONS, TO_JMA_PHASE } from "@/lib/japan/regions";
import { SNOW_MONTHS } from "@/lib/japan/analysis";
import { median, round } from "@/lib/snotel/stats";

/**
 * A percent is hidden until normal snowfall to date reaches this (per station, averaged for regions),
 * so a flurry can't read as 900% and a region that hasn't started snowing can't read as 0%.
 */
const MIN_NORMAL_CM = 5;
const MIN_SITES = 2;
/** Stations whose newest day is older than this, relative to the newest day on the network, are left out. */
const MAX_STALE_DAYS = 3;

const MONTH_NUMBER: Record<keyof MonthlySnow, number> = { Nov: 11, Dec: 12, Jan: 1, Feb: 2, Mar: 3 };

export interface JmaStationSeason {
  /** Daily new snowfall in cm, one entry per day from the season start; null where JMA has no value. */
  snowfall: (number | null)[];
  /** Daily deepest snow on the ground in cm, aligned with `snowfall`. */
  depth: (number | null)[];
}

export interface JmaCurrentResponse {
  source: string;
  fetchedAt: string;
  season: { label: string; start: string; through: string };
  /** Newest day any station reported, or null before the season starts. */
  latestDate: string | null;
  reporting: number;
  partial: boolean;
  stations: Record<string, JmaStationSeason>;
}

export interface JmaSeasonWindow {
  label: string;
  start: string;
  end: string;
}

export interface LiveStation {
  id: string;
  name: string;
  nameJa: string;
  regionId: string;
  observedOn: string;
  seasonCm: number;
  normalCm: number;
  pctOfNormal: number | null;
  /** Where El Niño winters usually sit on this date, as % of all winters at the same station. */
  elNinoNowPct: number | null;
  depthCm: number | null;
  missingDays: number;
}

export interface LiveGroup {
  id: string;
  name: string;
  reporting: number;
  /** Average season snowfall so far across reporting stations, in cm. */
  seasonCm: number | null;
  normalCm: number | null;
  /** Total snowfall so far over total normal to date across the group's stations. */
  pctOfNormal: number | null;
  elNinoNowPct: number | null;
}

export interface LiveSnapshot {
  observedOn: string;
  reporting: number;
  stations: Map<string, LiveStation>;
  regions: LiveGroup[];
  /** Median of the regions far enough into their season to compare, as the historical view's national summary. */
  japanPct: number | null;
  japanElNinoNowPct: number | null;
}

export interface SeasonCurvePoint {
  day: number;
  date: string;
  normal: number;
  elNino: number | null;
  season: number | null;
}

export function jstToday(now = new Date()): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

/** The November–March snow season containing (or about to start after) `isoDate`. */
export function seasonWindow(isoDate: string): JmaSeasonWindow {
  const [year, month] = isoDate.split("-").map(Number);
  const endYear = month >= 8 ? year + 1 : year;
  return {
    label: `${endYear - 1}/${String(endYear).slice(2)}`,
    start: `${endYear - 1}-11-01`,
    end: `${endYear}-03-31`,
  };
}

function parseIso(iso: string): number {
  return Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
}

export function addDays(iso: string, days: number): string {
  return new Date(parseIso(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetween(earlier: string, later: string): number {
  return Math.round((parseIso(later) - parseIso(earlier)) / 86_400_000);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Share of each season month that has elapsed by the end of `isoDate`. */
function monthShares(isoDate: string): Record<keyof MonthlySnow, number> {
  const startYear = Number(seasonWindow(isoDate).start.slice(0, 4));
  const out = {} as Record<keyof MonthlySnow, number>;
  for (const key of SNOW_MONTHS) {
    const month = MONTH_NUMBER[key];
    const year = month >= 8 ? startYear : startYear + 1;
    const first = `${year}-${String(month).padStart(2, "0")}-01`;
    const length = daysInMonth(year, month);
    const elapsed = daysBetween(first, isoDate) + 1;
    out[key] = Math.max(0, Math.min(1, elapsed / length));
  }
  return out;
}

function toDate(monthly: MonthlySnow, shares: Record<keyof MonthlySnow, number>): number {
  return SNOW_MONTHS.reduce((sum, m) => sum + (monthly[m] ?? 0) * shares[m], 0);
}

/** Monthly means across all winters, weighting each ENSO phase by how many winters it has. */
function allWintersMonthly(station: StationData): MonthlySnow {
  const out = { Nov: 0, Dec: 0, Jan: 0, Feb: 0, Mar: 0 } as MonthlySnow;
  let total = 0;
  for (const phase of ENSO_PHASES) {
    const stats = station.phases[TO_JMA_PHASE[phase]];
    const n = stats.snowfall_cm.n;
    total += n;
    for (const m of SNOW_MONTHS) out[m] += stats.monthly_snow_mean_cm[m] * n;
  }
  for (const m of SNOW_MONTHS) out[m] = total ? out[m] / total : 0;
  return out;
}

function elNinoMonthly(station: StationData): MonthlySnow {
  return station.phases[TO_JMA_PHASE.el_nino].monthly_snow_mean_cm;
}

function pct(value: number, baseline: number, minBaseline: number): number | null {
  if (baseline < minBaseline) return null;
  const p = (value / baseline) * 100;
  return Number.isFinite(p) ? Math.round(p) : null;
}

function lastIndex<T>(values: (T | null)[]): number {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return i;
  return -1;
}

export function buildLiveSnapshot(
  stations: StationData[],
  live: JmaCurrentResponse
): LiveSnapshot | null {
  if (!live.latestDate) return null;
  const start = live.season.start;
  const byStation = new Map<string, LiveStation>();
  const enSums = new Map<string, { en: number; all: number }>();

  for (const station of stations) {
    const days = live.stations[station.station_id];
    if (!days) continue;
    const last = lastIndex(days.snowfall);
    if (last < 0) continue;
    const observedOn = addDays(start, last);
    if (daysBetween(observedOn, live.latestDate) > MAX_STALE_DAYS) continue;

    const observed = days.snowfall.slice(0, last + 1);
    const seasonCm = observed.reduce<number>((sum, v) => sum + (v ?? 0), 0);
    const shares = monthShares(observedOn);
    const normalCm = toDate(station.normals_1991_2020.monthly_snow_1991_2020_cm, shares);
    const en = toDate(elNinoMonthly(station), shares);
    const all = toDate(allWintersMonthly(station), shares);
    const depthIndex = lastIndex(days.depth.slice(0, last + 1));

    byStation.set(station.station_id, {
      id: station.station_id,
      name: station.name_en,
      nameJa: station.name_ja,
      regionId: station.region_id,
      observedOn,
      seasonCm: Math.round(seasonCm),
      normalCm: Math.round(normalCm),
      pctOfNormal: pct(seasonCm, normalCm, MIN_NORMAL_CM),
      elNinoNowPct: pct(en, all, MIN_NORMAL_CM),
      depthCm: depthIndex === last ? days.depth[last] : null,
      missingDays: observed.filter((v) => v === null).length,
    });
    enSums.set(station.station_id, { en, all });
  }

  const regions: LiveGroup[] = JAPAN_REGIONS.map((info) => {
    const rows = [...byStation.values()].filter((s) => s.regionId === info.id);
    let snow = 0;
    let normal = 0;
    let en = 0;
    let all = 0;
    for (const row of rows) {
      snow += row.seasonCm;
      normal += row.normalCm;
      en += enSums.get(row.id)?.en ?? 0;
      all += enSums.get(row.id)?.all ?? 0;
    }
    const enough = rows.length >= MIN_SITES;
    return {
      id: info.id,
      name: info.shortName,
      reporting: rows.length,
      seasonCm: rows.length ? Math.round(snow / rows.length) : null,
      normalCm: rows.length ? Math.round(normal / rows.length) : null,
      pctOfNormal: enough ? pct(snow, normal, MIN_NORMAL_CM * rows.length) : null,
      elNinoNowPct: enough ? pct(en, all, MIN_NORMAL_CM * rows.length) : null,
    };
  }).sort((a, b) => (b.pctOfNormal ?? -Infinity) - (a.pctOfNormal ?? -Infinity));

  const regionPcts = regions.map((r) => r.pctOfNormal).filter((v): v is number => v !== null);
  const regionEn = regions.map((r) => r.elNinoNowPct).filter((v): v is number => v !== null);
  return {
    observedOn: live.latestDate,
    reporting: byStation.size,
    stations: byStation,
    regions,
    japanPct: round(median(regionPcts), 0),
    japanElNinoNowPct: round(median(regionEn), 0),
  };
}

/**
 * Cumulative season snowfall averaged across the given stations: this season through its newest day,
 * the 1991–2020 normal, and the normal scaled by how El Niño winters run against all winters.
 */
export function seasonCurve(
  stations: StationData[],
  live: JmaCurrentResponse,
  snapshot: LiveSnapshot
): SeasonCurvePoint[] {
  const reporting = stations.filter((s) => snapshot.stations.has(s.station_id));
  if (!reporting.length) return [];
  const { start, end } = seasonWindow(live.season.start);
  const length = daysBetween(start, end) + 1;
  const curves = reporting.map((station) => ({
    normals: station.normals_1991_2020.monthly_snow_1991_2020_cm,
    en: elNinoMonthly(station),
    all: allWintersMonthly(station),
    days: live.stations[station.station_id]?.snowfall ?? [],
    through: daysBetween(start, snapshot.stations.get(station.station_id)!.observedOn),
    running: 0,
  }));

  const points: SeasonCurvePoint[] = [];
  for (let day = 0; day < length; day++) {
    const date = addDays(start, day);
    const shares = monthShares(date);
    let normal = 0;
    let elNino = 0;
    let season = 0;
    for (const c of curves) {
      const n = toDate(c.normals, shares);
      const all = toDate(c.all, shares);
      normal += n;
      elNino += all >= 1 ? n * (toDate(c.en, shares) / all) : n;
      if (day <= c.through) c.running += c.days[day] ?? 0;
      season += c.running;
    }
    points.push({
      day,
      date,
      normal: Math.round(normal / curves.length),
      elNino: Math.round(elNino / curves.length),
      season: day <= daysBetween(start, snapshot.observedOn) ? Math.round(season / curves.length) : null,
    });
  }
  return points;
}
