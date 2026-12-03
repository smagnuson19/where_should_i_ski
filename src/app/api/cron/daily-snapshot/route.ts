import { NextResponse } from "next/server";
import { fetchJmaSeason } from "@/lib/japan/fetch-current";
import { fetchCurrentSwe } from "@/lib/snotel/fetch-current";
import { SnapshotName, snapshotsConfigured, writeSnapshot } from "@/lib/snapshots";

interface JobResult {
  ok: boolean;
  latestDate?: string | null;
  reporting?: number;
  partial?: boolean;
  error?: string;
}

async function snapshot(
  name: SnapshotName,
  day: string,
  fetcher: () => Promise<{ latestDate: string | null; reporting: number; partial: boolean }>
): Promise<JobResult> {
  try {
    const body = await fetcher();
    await writeSnapshot(name, day, body);
    return { ok: true, latestDate: body.latestDate, reporting: body.reporting, partial: body.partial };
  } catch (err: unknown) {
    console.error(`Daily ${name} snapshot failed`, err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Called once a day by Vercel Cron (see vercel.ts); stores fresh SNOTEL and JMA data in Vercel Blob. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!snapshotsConfigured()) {
    return NextResponse.json({ error: "No Vercel Blob store is connected to this project" }, { status: 503 });
  }

  const day = new Date().toISOString().slice(0, 10);
  const [snotel, jma] = await Promise.all([
    snapshot("snotel-current", day, fetchCurrentSwe),
    snapshot("jma-current", day, () => fetchJmaSeason({ fresh: true })),
  ]);
  const ok = snotel.ok && jma.ok;
  return NextResponse.json({ ok, day, snotel, jma }, { status: ok ? 200 : 500 });
}
