import { connection, NextResponse } from "next/server";
import { JmaCurrentResponse } from "@/lib/japan/current-season";
import { fetchJmaSeason } from "@/lib/japan/fetch-current";
import { readLatestSnapshot, snapshotIsFresh } from "@/lib/snapshots";

const HEADERS = { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" };

export async function GET() {
  await connection();
  const snapshot = await readLatestSnapshot<JmaCurrentResponse>("jma-current");
  if (snapshot && snapshotIsFresh(snapshot.fetchedAt)) return NextResponse.json(snapshot, { headers: HEADERS });

  try {
    return NextResponse.json(await fetchJmaSeason({ fresh: false }), { headers: HEADERS });
  } catch (err: unknown) {
    if (snapshot) return NextResponse.json(snapshot, { headers: HEADERS });
    const msg = err instanceof Error ? err.message : "Failed to fetch this season's JMA snowfall";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
