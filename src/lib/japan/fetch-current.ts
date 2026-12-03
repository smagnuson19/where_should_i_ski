import { cacheLife } from "next/cache";
import {
  addDays,
  daysBetween,
  JmaCurrentResponse,
  JmaStationSeason,
  jstToday,
  seasonWindow,
} from "@/lib/japan/current-season";
import { pooled } from "@/lib/snotel/fetch-current";

const ETRN_DAILY = "https://www.data.jma.go.jp/stats/etrn/view/daily_s1.php";
const CONCURRENCY = 6;

/** JMA etrn prefecture code (prec_no) for each station's WMO block number. */
const PREC_NO: Record<string, string> = {
  "47401": "11", "47405": "17", "47406": "13", "47407": "12", "47409": "17", "47412": "14", "47413": "15",
  "47417": "20", "47418": "19", "47430": "23", "47433": "16", "47435": "17", "47440": "20", "47520": "35",
  "47570": "36", "47575": "31", "47581": "31", "47582": "32", "47584": "33", "47585": "33", "47588": "35",
  "47590": "34", "47595": "36", "47600": "56", "47604": "54", "47605": "56", "47607": "55", "47610": "48",
  "47612": "54", "47616": "57", "47617": "52", "47618": "48", "47622": "48", "47640": "49", "47662": "44",
  "47741": "68", "47744": "69", "47746": "69", "47747": "63", "47750": "61",
};

/** Column positions in the daily_s1 table: day, ..., sunshine, snowfall total, deepest snow, weather. */
const SNOWFALL_COL = 17;
const DEPTH_COL = 18;
const ROW = /<tr class="mtx" style="text-align:right;">([\s\S]*?)<\/tr>/g;
const CELL = /<td[^>]*>([\s\S]*?)<\/td>/g;

/** "--" is no snow; ")" and "]" flag preliminary or incomplete days but still carry a value; anything else is missing. */
function cellValue(raw: string): number | null {
  const text = raw.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  const match = /^(--|\d+(?:\.\d+)?)[)\]]?$/.exec(text);
  if (!match) return null;
  return match[1] === "--" ? 0 : Number(match[1]);
}

interface MonthDays {
  snowfall: (number | null)[];
  depth: (number | null)[];
}

async function fetchMonth(precNo: string, blockNo: string, year: number, month: number): Promise<MonthDays> {
  const params = new URLSearchParams({
    prec_no: precNo,
    block_no: blockNo,
    year: String(year),
    month: String(month),
    day: "",
    view: "",
  });
  const resp = await fetch(`${ETRN_DAILY}?${params}`, {
    headers: { Accept: "text/html", "User-Agent": "Where-Should-I-Ski/1.0 (JMA season tracker)" },
  });
  if (!resp.ok) throw new Error(`JMA etrn returned HTTP ${resp.status}`);
  const html = await resp.text();

  const out: MonthDays = { snowfall: [], depth: [] };
  let rows = 0;
  for (const [, row] of html.matchAll(ROW)) {
    const cells = [...row.matchAll(CELL)].map((m) => m[1]);
    if (cells.length <= DEPTH_COL) continue;
    const day = Number(cells[0].replace(/<[^>]+>/g, "").trim());
    if (!Number.isInteger(day) || day < 1 || day > 31) continue;
    out.snowfall[day - 1] = cellValue(cells[SNOWFALL_COL]);
    out.depth[day - 1] = cellValue(cells[DEPTH_COL]);
    rows += 1;
  }
  if (!rows) throw new Error(`JMA etrn page for ${blockNo} ${year}-${month} had no daily rows`);
  return out;
}

async function cachedMonth(precNo: string, blockNo: string, year: number, month: number, current: boolean) {
  "use cache";
  if (current) cacheLife({ stale: 300, revalidate: 1800, expire: 86_400 });
  else cacheLife("days");
  return fetchMonth(precNo, blockNo, year, month);
}

function seasonMonths(start: string, through: string): { year: number; month: number; first: string }[] {
  const out = [];
  let [year, month] = start.split("-").map(Number);
  for (;;) {
    const first = `${year}-${String(month).padStart(2, "0")}-01`;
    if (first > through) return out;
    out.push({ year, month, first });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

/**
 * Daily snowfall and snow depth since November 1 for every JMA station.
 * Finished months come from the cache; `fresh` skips it for the current month.
 */
export async function fetchJmaSeason({ fresh }: { fresh: boolean }): Promise<JmaCurrentResponse> {
  const today = jstToday();
  const season = seasonWindow(today);
  const through = today < season.end ? today : season.end;
  const length = through < season.start ? 0 : daysBetween(season.start, through) + 1;
  const months = length ? seasonMonths(season.start, through) : [];
  const currentMonth = today.slice(0, 7);

  const stations: Record<string, JmaStationSeason> = {};
  for (const blockNo of Object.keys(PREC_NO)) {
    stations[blockNo] = { snowfall: Array(length).fill(null), depth: Array(length).fill(null) };
  }

  let failed = 0;
  const jobs = Object.entries(PREC_NO).flatMap(([blockNo, precNo]) => months.map((m) => ({ blockNo, precNo, ...m })));
  await pooled(jobs, CONCURRENCY, async (job) => {
    const current = job.first.slice(0, 7) === currentMonth;
    try {
      const days =
        current && fresh
          ? await fetchMonth(job.precNo, job.blockNo, job.year, job.month)
          : await cachedMonth(job.precNo, job.blockNo, job.year, job.month, current);
      const offset = daysBetween(season.start, job.first);
      const target = stations[job.blockNo];
      for (let i = 0; i < days.snowfall.length && offset + i < length; i++) {
        target.snowfall[offset + i] = days.snowfall[i] ?? null;
        target.depth[offset + i] = days.depth[i] ?? null;
      }
    } catch {
      failed += 1;
    }
  });

  if (jobs.length && failed === jobs.length) throw new Error("JMA etrn did not return any daily snowfall pages");

  let latest = -1;
  let reporting = 0;
  for (const s of Object.values(stations)) {
    let last = -1;
    for (let i = s.snowfall.length - 1; i >= 0; i--) {
      if (s.snowfall[i] !== null) {
        last = i;
        break;
      }
    }
    if (last >= 0) reporting += 1;
    latest = Math.max(latest, last);
  }

  return {
    source: "Japan Meteorological Agency (JMA) etrn daily values: snowfall (降雪の深さ合計) and deepest snow (最深積雪)",
    fetchedAt: new Date().toISOString(),
    season: { label: season.label, start: season.start, through },
    latestDate: latest >= 0 ? addDays(season.start, latest) : null,
    reporting,
    partial: failed > 0,
    stations,
  };
}
