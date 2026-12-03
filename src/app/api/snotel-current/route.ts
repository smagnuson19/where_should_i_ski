import { readFile } from "node:fs/promises";
import path from "node:path";
import { connection, NextResponse } from "next/server";
import { CurrentReading } from "@/lib/snotel/current-season";

const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data";
const BATCH = 40;
const CONCURRENCY = 8;
const LOOKBACK_DAYS = 5;
const TRIPLET = /^[0-9A-Za-z]+:[A-Z]{2}:SNTLT?$/;

interface AwdbValue {
  date?: string;
  value?: number | null;
  median?: number | null;
}

interface AwdbStation {
  stationTriplet?: string;
  data?: { values?: AwdbValue[] }[];
}

let tripletCache: Promise<string[]> | null = null;

function stationTriplets(): Promise<string[]> {
  tripletCache ??= readFile(path.join(process.cwd(), "public/data/snotel-stations.json"), "utf8")
    .then((raw) => {
      const stations = JSON.parse(raw) as { triplet?: string }[];
      return stations.map((s) => s.triplet).filter((t): t is string => Boolean(t && TRIPLET.test(t)));
    })
    .catch((err: unknown) => {
      tripletCache = null;
      throw err;
    });
  return tripletCache;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function pooled<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      await fn(items[index]);
    }
  });
  await Promise.all(workers);
}

function latestSwe(block: AwdbStation): CurrentReading | null {
  let best: CurrentReading | null = null;
  for (const series of block.data ?? []) {
    for (const point of series.values ?? []) {
      if (!point.date || point.value === null || point.value === undefined) continue;
      const swe = Number(point.value);
      if (!Number.isFinite(swe) || swe < 0 || swe >= 250) continue;
      if (best && point.date <= best.date) continue;
      const median = point.median === null || point.median === undefined ? NaN : Number(point.median);
      best = {
        date: point.date.slice(0, 10),
        swe: Math.round(swe * 10) / 10,
        median: Number.isFinite(median) && median >= 0 ? Math.round(median * 10) / 10 : null,
      };
    }
  }
  return best;
}

async function fetchBatch(triplets: string[], begin: string, end: string): Promise<AwdbStation[]> {
  const params = new URLSearchParams({
    stationTriplets: triplets.join(","),
    elements: "WTEQ",
    duration: "DAILY",
    beginDate: begin,
    endDate: end,
    centralTendencyType: "MEDIAN",
  });
  const resp = await fetch(`${AWDB}?${params}`, {
    headers: {
      Accept: "application/json",
      "User-Agent": "SNOTEL-ENSO-Climate-Explorer/1.0",
    },
    next: { revalidate: 3600 },
  });
  if (!resp.ok) throw new Error(`USDA AWDB API returned HTTP ${resp.status}`);
  const raw = (await resp.json()) as AwdbStation[];
  return Array.isArray(raw) ? raw : [];
}

export async function GET() {
  await connection();
  const end = new Date();
  const begin = new Date(end.getTime() - LOOKBACK_DAYS * 86_400_000);
  const beginDate = isoDate(begin);
  const endDate = isoDate(end);

  try {
    const triplets = await stationTriplets();
    const readings: Record<string, CurrentReading> = {};
    let failedBatches = 0;
    await pooled(chunks(triplets, BATCH), CONCURRENCY, async (batch) => {
      try {
        const rows = await fetchBatch(batch, beginDate, endDate);
        for (const row of rows) {
          if (!row.stationTriplet) continue;
          const reading = latestSwe(row);
          if (reading) readings[row.stationTriplet] = reading;
        }
      } catch {
        failedBatches += 1;
      }
    });

    const dates = Object.values(readings).map((r) => r.date);
    if (!dates.length) {
      return NextResponse.json({ error: "USDA AWDB returned no current SWE readings" }, { status: 502 });
    }
    const latestDate = dates.reduce((a, b) => (a > b ? a : b));
    return NextResponse.json(
      {
        source: "USDA NRCS AWDB daily snow water equivalent (WTEQ) and its daily median",
        fetchedAt: new Date().toISOString(),
        latestDate,
        reporting: Object.keys(readings).length,
        partial: failedBatches > 0,
        readings,
      },
      { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to fetch current SNOTEL SWE";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
