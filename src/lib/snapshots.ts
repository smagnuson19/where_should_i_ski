import { get, put } from "@vercel/blob";

export type SnapshotName = "snotel-current" | "jma-current";

/** Must match the Blob store's access mode (created with `vercel blob create-store ... --access private`). */
const ACCESS = "private" as const;
/** The cron runs daily, so anything older than this means a run failed and live data is better. */
const MAX_AGE_MS = 30 * 3_600_000;

export function snapshotsConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

export function snapshotIsFresh(fetchedAt: string | undefined, now = Date.now()): boolean {
  const at = fetchedAt ? Date.parse(fetchedAt) : NaN;
  return Number.isFinite(at) && now - at < MAX_AGE_MS;
}

export async function readLatestSnapshot<T>(name: SnapshotName): Promise<T | null> {
  if (!snapshotsConfigured()) return null;
  try {
    const result = await get(`snapshots/latest/${name}.json`, { access: ACCESS });
    if (!result || result.statusCode !== 200) return null;
    return (await new Response(result.stream).json()) as T;
  } catch (err) {
    console.error(`Reading the ${name} snapshot failed`, err);
    return null;
  }
}

/** Overwrites the latest copy and keeps a dated one under snapshots/daily/YYYY-MM-DD/. */
export async function writeSnapshot(name: SnapshotName, day: string, body: unknown): Promise<void> {
  const json = JSON.stringify(body);
  const options = { access: ACCESS, contentType: "application/json", addRandomSuffix: false, allowOverwrite: true };
  await Promise.all([
    put(`snapshots/latest/${name}.json`, json, { ...options, cacheControlMaxAge: 300 }),
    put(`snapshots/daily/${day}/${name}.json`, json, options),
  ]);
}
