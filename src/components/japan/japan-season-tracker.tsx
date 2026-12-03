"use client";

import React, { useMemo } from "react";
import { Loader2 } from "lucide-react";
import { CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { JmaEnsoDataset } from "@/types/japan-enso";
import { YearRange } from "@/types/snotel-range";
import { useJmaCurrent } from "@/components/japan/use-jma-current";
import { CHART_TOOLTIP_STYLE } from "@/components/snotel/swe-season-chart";
import { GlossaryTerm } from "@/components/snotel/glossary";
import { Disclosure } from "@/components/snotel/disclosure";
import { analyzeJapan } from "@/lib/japan/analysis";
import { buildLiveSnapshot, LiveGroup, LiveStation, seasonCurve } from "@/lib/japan/current-season";
import { JAPAN_GLOSSARY } from "@/lib/japan/glossary";
import { JAPAN_REGIONS, JAPAN_REGION_BY_ID } from "@/lib/japan/regions";
import { formatPct } from "@/lib/snotel/enso-scale";
import { NRCS_BINS, nrcsColor, nrcsInk } from "@/lib/snotel/nrcs-scale";
import { axisLeft, barGeometry } from "@/lib/snotel/tracker-bars";
import { winterSpan } from "@/lib/snotel/year-range";

const CARD = "rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 space-y-1.5";
const ETRN_URL = "https://www.data.jma.go.jp/stats/etrn/index.php";

function formatDay(iso: string, withYear = true): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function gapLabel(now: number | null, analog: number | null): string {
  if (now === null || analog === null) return "Too early in the season to compare";
  const gap = now - analog;
  const points = Math.abs(Math.round(gap));
  if (points < 8) return "Tracking the El Niño script";
  return gap > 0 ? `${points} pts ahead of El Niño by now` : `${points} pts behind El Niño by now`;
}

function gapSentence(now: number | null, analog: number | null, subject: string): string {
  if (now === null || analog === null) {
    return `${subject} hasn't had enough normal snowfall yet this season for a fair comparison with El Niño winters.`;
  }
  const gap = now - analog;
  const points = Math.abs(Math.round(gap));
  if (points < 8) {
    return `${subject} is tracking the El Niño script for this date, within ${points} points of where those winters usually sit.`;
  }
  return gap > 0
    ? `${subject} is ${points} points ahead of where El Niño winters usually sit by this date.`
    : `${subject} is ${points} points behind where El Niño winters usually sit by this date.`;
}

function RegionRanking({
  regions,
  projection,
  selectedRegion,
  onSelectRegion,
}: {
  regions: LiveGroup[];
  projection: Record<string, number | null>;
  selectedRegion: string;
  onSelectRegion: (regionId: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5 space-y-3 h-full">
      <div>
        <h3 className="text-sm sm:text-base font-bold tracking-tight text-slate-950">Season so far vs the El Niño projection</h3>
        <p className="text-xs text-slate-600 mt-0.5">
          Bar is snowfall since November 1 as % of normal. The orange tick is where El Niño winters usually finish.
        </p>
      </div>
      <ul className="space-y-1.5">
        {regions.map((region) => {
          const proj = projection[region.id] ?? null;
          const selected = selectedRegion === region.id;
          return (
            <li key={region.id}>
              <button
                type="button"
                onClick={() => onSelectRegion(region.id)}
                className={`w-full text-left rounded-xl px-3 py-2 transition border ${
                  selected
                    ? "border-pine-500/60 bg-pine-500/15 shadow-xs"
                    : "border-slate-200/40 bg-slate-100/35 hover:bg-slate-200/60 hover:border-slate-300/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-900 font-medium">{region.name}</span>
                  <span className="font-mono font-bold text-slate-950 shrink-0">
                    {formatPct(region.pctOfNormal)}
                    <span className="font-sans font-medium text-orange-700"> · {formatPct(proj)}</span>
                  </span>
                </div>
                <div className="relative h-2 mt-1.5 rounded-full bg-slate-200/90">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-slate-600/70 z-10" />
                  {region.pctOfNormal !== null && (
                    <div
                      className="absolute inset-y-0 rounded-full"
                      style={{ ...barGeometry(region.pctOfNormal), backgroundColor: nrcsColor(region.pctOfNormal) }}
                    />
                  )}
                  {proj !== null && (
                    <div
                      className="absolute top-[-3px] bottom-[-3px] w-[3px] rounded-full bg-orange-600 z-20"
                      style={{ left: axisLeft(proj) }}
                      title={`El Niño season ${formatPct(proj)}`}
                    />
                  )}
                </div>
                <div className="mt-1 text-[10px] text-slate-600 leading-snug">
                  {gapLabel(region.pctOfNormal, region.elNinoNowPct)}
                  {region.seasonCm !== null ? ` · ${region.seasonCm} cm so far` : ""}
                  {region.reporting > 0 ? ` · ${region.reporting} stations` : ""}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PctChip({ pct }: { pct: number | null }) {
  return (
    <span
      className="inline-block min-w-[3.25rem] rounded px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold"
      style={{ backgroundColor: nrcsColor(pct), color: nrcsInk(pct) }}
    >
      {formatPct(pct)}
    </span>
  );
}

function StationTable({ rows }: { rows: LiveStation[] }) {
  if (!rows.length) return <p className="text-xs text-slate-600">No stations in this region have reported yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-slate-600 border-b border-slate-200">
            <th className="py-1.5 pr-3 font-semibold">Station</th>
            <th className="py-1.5 px-3 font-semibold text-right">So far</th>
            <th className="py-1.5 px-3 font-semibold text-right">Normal by now</th>
            <th className="py-1.5 px-3 font-semibold text-center">% of normal</th>
            <th className="py-1.5 pl-3 font-semibold text-right">Snow on ground</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="border-b border-slate-200/60 last:border-0">
              <td className="py-1.5 pr-3 text-slate-900">
                {s.name} <span className="text-slate-500">{s.nameJa}</span>
                {s.missingDays > 0 && (
                  <span className="ml-1.5 text-[10px] text-orange-700">{s.missingDays} days missing</span>
                )}
              </td>
              <td className="py-1.5 px-3 text-right font-mono text-slate-900">{s.seasonCm} cm</td>
              <td className="py-1.5 px-3 text-right font-mono text-slate-600">{s.normalCm} cm</td>
              <td className="py-1.5 px-3 text-center">
                <PctChip pct={s.pctOfNormal} />
              </td>
              <td className="py-1.5 pl-3 text-right font-mono text-slate-900">
                {s.depthCm === null ? "–" : `${s.depthCm} cm`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface JapanSeasonTrackerProps {
  dataset: JmaEnsoDataset;
  range: YearRange;
  selectedRegion: string;
  onSelectRegion: (regionId: string) => void;
}

/** Live season-to-date snowfall at the JMA stations, compared with normal and with El Niño winters. */
export function JapanSeasonTracker({ dataset, range, selectedRegion, onSelectRegion }: JapanSeasonTrackerProps) {
  const { data: live, failed } = useJmaCurrent();
  const analysis = useMemo(() => analyzeJapan(dataset, range), [dataset, range]);
  const snapshot = useMemo(() => (live ? buildLiveSnapshot(dataset.stations, live) : null), [dataset, live]);

  const projection = useMemo(
    () => Object.fromEntries(JAPAN_REGIONS.map((r) => [r.id, analysis.summaries[r.id]?.phases.el_nino.pctOfTypical ?? null])),
    [analysis]
  );

  const regionStations = useMemo(
    () => dataset.stations.filter((s) => selectedRegion === "ALL" || s.region_id === selectedRegion),
    [dataset, selectedRegion]
  );
  const curve = useMemo(
    () => (live && snapshot ? seasonCurve(regionStations, live, snapshot) : []),
    [regionStations, live, snapshot]
  );
  const tableRows = useMemo(
    () =>
      regionStations
        .map((s) => snapshot?.stations.get(s.station_id))
        .filter((s): s is LiveStation => Boolean(s))
        .sort((a, b) => b.seasonCm - a.seasonCm),
    [regionStations, snapshot]
  );

  const seasonLabel = live?.season.label ?? "This";
  const focusName = selectedRegion === "ALL" ? "All stations" : JAPAN_REGION_BY_ID[selectedRegion]?.shortName ?? selectedRegion;
  const monthTicks = curve.filter((p) => p.date.endsWith("-01")).map((p) => p.date);
  const placeholderRegions: LiveGroup[] = JAPAN_REGIONS.map((r) => ({
    id: r.id,
    name: r.shortName,
    reporting: 0,
    seasonCm: null,
    normalCm: null,
    pctOfNormal: null,
    elNinoNowPct: null,
  }));
  const preseason = live !== null && live.latestDate === null;
  const comparable = snapshot?.regions.filter((r) => r.pctOfNormal !== null).length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-lg sm:text-xl font-bold text-slate-950">{seasonLabel} season so far</h2>
        <span className="inline-flex items-center rounded-full bg-pine-500/15 border border-pine-500/40 px-2.5 py-0.5 text-xs font-medium text-pine-800">
          Live from JMA
        </span>
      </div>

      {preseason && (
        <p className="text-sm text-slate-700 bg-slate-100/70 border border-slate-200 rounded-xl px-4 py-3">
          The {live.season.label} snow season starts {formatDay(live.season.start)}. Season totals fill in from the first
          day&apos;s JMA report.
        </p>
      )}
      {failed && (
        <p className="text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
          This season&apos;s snowfall did not load from JMA. The historical El Niño figures below are unaffected.
        </p>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">Latest day</div>
          <div className="text-2xl font-bold font-mono tracking-tight text-slate-950">
            {snapshot ? formatDay(snapshot.observedOn) : "…"}
          </div>
          <div className="text-xs text-slate-600">
            {snapshot ? (
              <>
                <span className="font-mono text-slate-800">{snapshot.reporting}</span> of {dataset.stations.length} stations
                reported{live?.partial ? " · some pages did not load" : ""}
              </>
            ) : failed ? (
              "JMA data did not load"
            ) : preseason ? (
              "Season not started"
            ) : (
              "Fetching daily snowfall from JMA…"
            )}
          </div>
        </div>
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            Japan so far (<GlossaryTerm entry={JAPAN_GLOSSARY.pctNormalSoFar}>% of normal</GlossaryTerm>)
          </div>
          <div className="text-2xl font-bold font-mono tracking-tight text-slate-950">{formatPct(snapshot?.japanPct)}</div>
          <div className="text-xs text-slate-600">
            {snapshot ? `Median of the ${comparable} regions far enough into their season` : "Median across regions"}
          </div>
        </div>
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">El Niño by this date</div>
          <div className="text-2xl font-bold font-mono tracking-tight text-orange-700">
            {formatPct(snapshot?.japanElNinoNowPct)}
          </div>
          <div className="text-xs text-slate-600">Where El Niño winters usually are right now</div>
        </div>
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">El Niño season projection</div>
          <div className="text-2xl font-bold font-mono tracking-tight text-orange-700">
            {formatPct(analysis.nationalPct.el_nino)}
          </div>
          <div className="text-xs text-slate-600">Historical El Niño signal · {winterSpan(range)}</div>
        </div>
      </section>

      {snapshot && (
        <p className="text-sm text-slate-700 leading-relaxed">
          {gapSentence(snapshot.japanPct, snapshot.japanElNinoNowPct, "Japan")}
        </p>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-950">{focusName}: snowfall piling up this season</h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Running total of new snow since November 1, averaged across the region&apos;s stations, against the
                1991–2020 normal and a typical El Niño winter.
              </p>
            </div>
            {!snapshot && !failed && !preseason && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-pine-600" />
                Loading JMA data
              </span>
            )}
          </div>
          {curve.length ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={curve}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e3d9c3" />
                  <XAxis
                    dataKey="date"
                    ticks={monthTicks}
                    tickFormatter={(d: string) => formatDay(d, false).split(" ")[0]}
                    stroke="#6f6d5c"
                    fontSize={11}
                  />
                  <YAxis stroke="#6f6d5c" fontSize={11} unit=" cm" width={60} />
                  <Tooltip
                    contentStyle={CHART_TOOLTIP_STYLE}
                    labelFormatter={(d) => formatDay(String(d))}
                    formatter={(v) => (v === null || v === undefined ? "–" : `${v} cm`)}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Line
                    type="monotone"
                    dataKey="normal"
                    name="1991–2020 normal"
                    stroke="#5a604f"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={false}
                  />
                  <Line type="monotone" dataKey="elNino" name="Typical El Niño winter" stroke="#ea580c" strokeWidth={2} dot={false} />
                  <Line
                    type="stepAfter"
                    dataKey="season"
                    name={`${seasonLabel} so far`}
                    stroke="#1f5a3d"
                    strokeWidth={2.8}
                    dot={false}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-40 flex items-center justify-center text-sm text-slate-600">
              {failed
                ? "The season chart needs this season's JMA data."
                : preseason
                  ? "The chart starts on November 1."
                  : snapshot
                    ? "No stations in this region have reported yet."
                    : "Loading the season chart…"}
            </div>
          )}
          {snapshot && <StationTable rows={tableRows} />}
        </div>
        <div className="lg:col-span-5">
          <RegionRanking
            regions={snapshot?.regions ?? placeholderRegions}
            projection={projection}
            selectedRegion={selectedRegion}
            onSelectRegion={onSelectRegion}
          />
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5">
        {NRCS_BINS.map((b) => (
          <span
            key={b.label}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-100/70 border border-slate-200/80 px-2 py-1 font-mono text-[11px] text-slate-800"
          >
            <span className="w-3 h-3 rounded-sm border border-slate-400/60" style={{ backgroundColor: b.color }} />
            {b.label}
          </span>
        ))}
      </div>

      <Disclosure
        title="How this season's numbers are calculated"
        summary="Daily snowfall comes from JMA. Normals are JMA's 1991–2020 values. The El Niño projection matches the historical map below."
      >
        <div className="text-xs text-slate-700 leading-relaxed space-y-2 pt-2">
          <p>
            Each station&apos;s daily new snowfall (降雪の深さ合計) and deepest snow on the ground (最深積雪) come from{" "}
            <a href={ETRN_URL} target="_blank" rel="noreferrer" className="text-pine-700 font-medium hover:underline">
              JMA&apos;s historical weather data pages
            </a>
            , which post each day once it is complete in Japan time. Recent days are preliminary and JMA can revise them.
            The data is collected once a day, around 3 AM Japan time. Stations more than three days behind the newest report
            are left out.
          </p>
          <p>
            Season so far is the sum of daily snowfall from November 1. The normal so far is the station&apos;s JMA
            1991–2020 monthly normal for each finished month plus the elapsed share of the current month. Regions add up
            their stations&apos; snowfall and normals before dividing, and need two reporting stations. A percent shows
            once the normal so far reaches 5 cm (averaged per station for a region), so early-season dustings
            don&apos;t read as huge swings and regions whose snow season hasn&apos;t begun don&apos;t read as 0%.
            Japan&apos;s figure is the median of the regions that clear that bar, as in the historical view.
          </p>
          <p>
            &quot;El Niño by this date&quot; compares El Niño winters&apos; average monthly snowfall with all winters
            since 1953–54 at the same stations, prorated to today the same way. The chart&apos;s El Niño line is the
            normal scaled by that ratio. The orange projection is El Niño winters&apos; median season snowfall as % of
            typical for {winterSpan(range)}, the same figure as the El Niño map below. It is a historical pattern, not a
            forecast for this winter.
          </p>
        </div>
      </Disclosure>
    </div>
  );
}
