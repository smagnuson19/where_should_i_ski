import { NextResponse } from "next/server";

const AWDB_BASE = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";
const DAY_MS = 86_400_000;
const SNOW_SEASON_MONTHS = new Set([11, 12, 1, 2, 3, 4]);
/** Storm counts need the sensor reporting on this share of Nov–Apr days (same rule as scripts/ingest_snotel_enso.py). */
const MIN_COVERAGE = 0.8;
/** Early temperature sensors sometimes flatlined at exactly 32 °F; a year with over 30% of readings there is dropped. */
const STUCK_TEMP_F = 32;
const TEMP_CODES = ["TAVG", "TMAX", "TMIN"] as const;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const triplet = searchParams.get("triplet");
  const waterYearStr = searchParams.get("waterYear") || "2023";

  if (!triplet || !/^[0-9A-Za-z]+:[A-Z]{2}:SNTLT?$/.test(triplet)) {
    return NextResponse.json({ error: "Valid SNOTEL stationTriplet is required" }, { status: 400 });
  }

  const wy = parseInt(waterYearStr, 10);
  if (isNaN(wy) || wy < 1930 || wy > 2027) {
    return NextResponse.json({ error: "Valid waterYear between 1930 and 2027 is required" }, { status: 400 });
  }

  const beginDate = `${wy - 1}-10-01`;
  const endDate = `${wy}-09-30`;

  try {
    const url = `${AWDB_BASE}/data?stationTriplets=${encodeURIComponent(
      triplet
    )}&elements=WTEQ,SNWD,TAVG,TMAX,TMIN,PREC&duration=DAILY&beginDate=${beginDate}&endDate=${endDate}`;

    const resp = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "SNOTEL-ENSO-Climate-Explorer/1.0",
      },
      next: { revalidate: 3600 },
    });

    if (!resp.ok) {
      throw new Error(`USDA AWDB API returned HTTP ${resp.status}`);
    }

    const raw = await resp.json();
    const stBlock = raw?.[0];
    if (!stBlock || !stBlock.data) {
      return NextResponse.json({ triplet, waterYear: wy, days: [], summary: null });
    }

    const dayMap: Record<
      string,
      {
        date: string;
        WTEQ?: number;
        SNWD?: number;
        TAVG?: number;
        TMAX?: number;
        TMIN?: number;
        PREC?: number;
      }
    > = {};

    for (const block of stBlock.data) {
      const code = block?.stationElement?.elementCode;
      if (!code) continue;
      for (const v of block.values || []) {
        if (!v.date || v.value === null || v.value === undefined) continue;
        if (!dayMap[v.date]) {
          dayMap[v.date] = { date: v.date };
        }
        dayMap[v.date][code as "WTEQ" | "SNWD" | "TAVG" | "TMAX" | "TMIN" | "PREC"] = Number(v.value);
      }
    }

    for (const code of TEMP_CODES) {
      const rows = Object.values(dayMap).filter((r) => r[code] !== undefined);
      const stuck = rows.filter((r) => r[code] === STUCK_TEMP_F).length;
      if (stuck > 0.3 * rows.length) rows.forEach((r) => delete r[code]);
    }

    const sortedDates = Object.keys(dayMap).sort();
    let prevSnwd: { day: number; value: number } | null = null;
    let prevSwe: { day: number; value: number } | null = null;

    let events2in = 0;
    let events6in = 0;
    let events12in = 0;
    let max24hSnow = 0;
    let max24hSwe = 0;
    let totalDailySnowIn = 0;
    let subfreezingDays = 0;
    let snwdSeasonDays = 0;
    let sweSeasonDays = 0;
    let tmaxDays = 0;

    const days = sortedDates.map((d) => {
      const row = dayMap[d];
      const dayNum = Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / DAY_MS;
      const inSeason = SNOW_SEASON_MONTHS.has(Number(d.slice(5, 7)));
      const snwd = row.SNWD !== undefined && row.SNWD >= 0 && row.SNWD < 1000 ? row.SNWD : null;
      const swe = row.WTEQ !== undefined && row.WTEQ >= 0 && row.WTEQ < 250 ? row.WTEQ : null;
      const tavg =
        row.TAVG !== undefined
          ? row.TAVG
          : row.TMAX !== undefined && row.TMIN !== undefined
          ? Number(((row.TMAX + row.TMIN) / 2).toFixed(1))
          : null;
      if (inSeason && snwd !== null) snwdSeasonDays++;
      if (inSeason && swe !== null) sweSeasonDays++;

      // Only compare with yesterday's reading so a gap in the record can't become one big "24h" gain.
      let snowfall24h = 0;
      if (snwd !== null && prevSnwd && dayNum - prevSnwd.day === 1) {
        const gain = snwd - prevSnwd.value;
        if (gain > 0 && gain <= 48) {
          snowfall24h = Number(gain.toFixed(1));
          totalDailySnowIn += snowfall24h;
          if (snowfall24h >= 2) events2in++;
          if (snowfall24h >= 6) events6in++;
          if (snowfall24h >= 12) events12in++;
          if (snowfall24h > max24hSnow) max24hSnow = snowfall24h;
        }
      }

      let sweGain24h = 0;
      if (swe !== null && prevSwe && dayNum - prevSwe.day === 1) {
        const gain = swe - prevSwe.value;
        if (gain > 0 && gain <= 8) {
          sweGain24h = Number(gain.toFixed(2));
          if (sweGain24h > max24hSwe) max24hSwe = sweGain24h;
        }
      }

      if (row.TMAX !== undefined) {
        tmaxDays++;
        if (row.TMAX <= 32) subfreezingDays++;
      }

      if (snwd !== null) prevSnwd = { day: dayNum, value: snwd };
      if (swe !== null) prevSwe = { day: dayNum, value: swe };

      return {
        date: d,
        swe: swe,
        snwd: snwd,
        tavg: tavg,
        tmax: row.TMAX ?? null,
        tmin: row.TMIN ?? null,
        prec: row.PREC ?? null,
        snowfall24h,
        sweGain24h,
      };
    });

    const seasonDays = (Date.UTC(wy, 4, 1) - Date.UTC(wy - 1, 10, 1)) / DAY_MS;
    const yearDays = (Date.UTC(wy, 9, 1) - Date.UTC(wy - 1, 9, 1)) / DAY_MS;
    const hasSnowDepth = snwdSeasonDays >= MIN_COVERAGE * seasonDays;
    const hasSwe = sweSeasonDays >= MIN_COVERAGE * seasonDays;
    const depth = (v: number) => (hasSnowDepth ? v : null);

    return NextResponse.json({
      triplet,
      waterYear: wy,
      days,
      summary: {
        hasSnowDepth,
        events2in: depth(events2in),
        events6in: depth(events6in),
        events12in: depth(events12in),
        max24hSnow: depth(Number(max24hSnow.toFixed(1))),
        max24hSwe: hasSwe ? Number(max24hSwe.toFixed(2)) : null,
        totalDailySnowIn: depth(Number(totalDailySnowIn.toFixed(1))),
        subfreezingDays: tmaxDays >= MIN_COVERAGE * yearDays ? subfreezingDays : null,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to fetch live SNOTEL daily trace";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
