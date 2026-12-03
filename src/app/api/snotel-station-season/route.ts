import { connection, NextResponse } from "next/server";
import { fetchStationSeason } from "@/lib/snotel/fetch-station-season";
import { TRIPLET_PATTERN } from "@/lib/snotel/station-season";

const HEADERS = { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" };

export async function GET(request: Request) {
  await connection();
  const triplet = new URL(request.url).searchParams.get("triplet");
  if (!triplet || !TRIPLET_PATTERN.test(triplet)) {
    return NextResponse.json({ error: "Valid SNOTEL stationTriplet is required" }, { status: 400 });
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    return NextResponse.json(await fetchStationSeason(triplet, today), { headers: HEADERS });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to fetch this season's SNOTEL readings";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
