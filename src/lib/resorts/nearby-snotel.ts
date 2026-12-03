import { SnotelStation } from "@/types/snotel";
import { SkiResort } from "@/types/resorts";
import { TrackerStation } from "@/lib/snotel/current-season";

/** SNOTEL sites this close to a resort stand in for its snowpack today. */
const NEARBY_KM = 25;
const MAX_SITES = 3;
/** With nothing that close (the Sierra has few SNOTEL sites), the single nearest site within this range is used. */
const FALLBACK_KM = 55;
/** Combined median SWE below this is too thin for a percent, as for tracker groups. */
const MIN_MEDIAN_IN = 0.5;

export interface NearbySite {
  station: SnotelStation;
  distanceKm: number;
  /** Site elevation minus the resort's base, in feet. */
  elevGapFt: number;
}

export interface ResortSnowNow {
  sites: NearbySite[];
  reporting: number;
  /** NRCS-style index across the nearby sites that reported: total SWE over total median SWE. */
  pctOfMedian: number | null;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

export function nearbySnotel(resort: SkiResort, stations: SnotelStation[]): NearbySite[] {
  const ranked = stations
    .map((station) => ({
      station,
      distanceKm: Math.round(haversineKm(resort.lat, resort.lon, station.lat, station.lon) * 10) / 10,
      elevGapFt: Math.round(station.elevation - resort.baseM * 3.28084),
    }))
    .filter((s) => s.distanceKm <= FALLBACK_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  const close = ranked.filter((s) => s.distanceKm <= NEARBY_KM).slice(0, MAX_SITES);
  return close.length ? close : ranked.slice(0, 1);
}

export function resortSnowNow(sites: NearbySite[], live: Map<string, TrackerStation>): ResortSnowNow {
  let swe = 0;
  let median = 0;
  let reporting = 0;
  for (const { station } of sites) {
    const row = live.get(station.triplet);
    if (!row || row.medianSwe === null) continue;
    swe += row.swe;
    median += row.medianSwe;
    reporting += 1;
  }
  const pct = reporting && median >= MIN_MEDIAN_IN ? Math.round((swe / median) * 100) : null;
  return { sites, reporting, pctOfMedian: pct };
}
