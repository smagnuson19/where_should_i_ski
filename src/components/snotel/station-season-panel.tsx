"use client";

import React, { useMemo } from "react";
import { Loader2 } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SnotelStation } from "@/types/snotel";
import { CHART_TOOLTIP_STYLE } from "@/components/snotel/swe-season-chart";
import { useStationSeason } from "@/components/snotel/use-station-season";
import { formatPct } from "@/lib/snotel/enso-scale";
import { nrcsColor, nrcsInk } from "@/lib/snotel/nrcs-scale";
import {
  addDaysIso,
  elNinoRatio,
  latestReading,
  MIN_MEDIAN,
  pctOf,
  rankPhrase,
  SeasonElement,
  SeasonNormalsInfo,
  SeasonRank,
  StationSeasonDay,
  StationSeasonResponse,
} from "@/lib/snotel/station-season";

const CARD = "rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1";
const CARD_LABEL = "text-[11px] font-semibold uppercase tracking-wider text-slate-600";
/** A sensor this far behind today is flagged as not reporting. */
const STALE_DAYS = 4;

const ELEMENT = {
  swe: { label: "Snow water equivalent", short: "SWE", color: "#0369a1", band: "#7dd3fc" },
  depth: { label: "Snow depth", short: "Snow depth", color: "#7c3aed", band: "#c4b5fd" },
} as const;

function formatDay(iso: string, withYear = false): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function inches(v: number | null | undefined, digits = 1): string {
  return v === null || v === undefined ? "–" : `${v.toFixed(digits)} in`;
}

function signedInches(v: number | null, digits = 1): string {
  if (v === null) return "–";
  return `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)} in`;
}

function PctChip({ pct }: { pct: number | null }) {
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 font-mono text-xs font-semibold"
      style={{ backgroundColor: nrcsColor(pct), color: nrcsInk(pct) }}
    >
      {formatPct(pct)}
    </span>
  );
}

function rankText(rank: SeasonRank | null, normals: SeasonNormalsInfo | null, noun: string): string | null {
  if (!rank || !normals) return null;
  const phrase = rankPhrase(rank, `More ${noun}`, `Less ${noun}`);
  return `${phrase} (${normals.firstYear}–${normals.lastYear}) on this date`;
}

function weekChange(days: StationSeasonDay[], element: SeasonElement, latest: StationSeasonDay | null) {
  if (!latest) return null;
  const weekAgo = days.find((d) => d.date === addDaysIso(latest.date, -7));
  const medianKey = element === "swe" ? "sweMedian" : "depthMedian";
  const now = latest[element];
  const then = weekAgo?.[element];
  if (now === null || then === null || then === undefined) return null;
  const medianNow = latest[medianKey];
  const medianThen = weekAgo?.[medianKey];
  return {
    change: now - then,
    medianChange: medianNow === null || medianThen === null || medianThen === undefined ? null : medianNow - medianThen,
  };
}

function trackingSentence(
  station: SnotelStation,
  season: StationSeasonResponse,
  sweNow: StationSeasonDay | null,
  swePct: number | null,
  elNinoNowPct: number | null
): string {
  if (!sweNow || sweNow.swe === null) return `${station.name} hasn't reported snow water equivalent yet this water year.`;
  const base = `${station.name} holds ${inches(sweNow.swe)} of SWE on ${formatDay(sweNow.date)}`;
  if (swePct === null) {
    return `${base}. The median is still under half an inch this early, so a percent of median isn't meaningful yet.`;
  }
  const rank = season.rank.swe;
  const rankPart = rank ? `, ${rankPhrase(rank, "more", "less")} on this date` : "";
  let elNinoPart = "";
  if (elNinoNowPct !== null) {
    const gap = swePct - elNinoNowPct;
    const verdict =
      Math.abs(gap) < 8
        ? "tracking the El Niño script"
        : `${gap > 0 ? "ahead of" : "behind"} where those winters usually sit`;
    elNinoPart = ` El Niño winters here are usually around ${formatPct(elNinoNowPct)} of median by now, so this season is ${verdict}.`;
  }
  return `${base}, ${formatPct(swePct)} of the median for the date${rankPart}.${elNinoPart}`;
}

interface ChartRow {
  date: string;
  value: number | null;
  median: number | null;
  band: [number, number] | null;
  elNino: number | null;
}

function chartRows(
  days: StationSeasonDay[],
  element: SeasonElement,
  station: SnotelStation,
  endDate: string
): ChartRow[] {
  const medianKey = element === "swe" ? "sweMedian" : "depthMedian";
  const lowKey = element === "swe" ? "sweLow" : "depthLow";
  const highKey = element === "swe" ? "sweHigh" : "depthHigh";
  return days
    .filter((d) => d.date <= endDate)
    .map((d) => {
      const median = d[medianKey];
      const low = d[lowKey];
      const high = d[highKey];
      const ratio = median === null ? null : elNinoRatio(station.monthlyCurves, d.date, element);
      return {
        date: d.date,
        value: d[element],
        median,
        band: low === null || high === null ? null : [low, high],
        elNino: ratio === null || median === null ? null : Math.round(median * ratio * 10) / 10,
      };
    });
}

/**
 * Last day worth drawing: a little past when a snowy (90th percentile) winter melts out, so early-autumn
 * snow in late September doesn't stretch the axis. Snow depth isn't used because summer vegetation and
 * sensor drift keep it above zero at many sites.
 */
function chartEnd(days: StationSeasonDay[], latestDate: string | null): string {
  let peak = 0;
  for (let i = 1; i < days.length; i++) if ((days[i].sweHigh ?? 0) > (days[peak].sweHigh ?? 0)) peak = i;
  let meltout = peak;
  while (meltout < days.length - 1 && (days[meltout].sweHigh ?? 0) >= 0.1) meltout++;
  const melted = days[meltout]?.date ?? "";
  const last = latestDate && latestDate > melted ? latestDate : melted;
  const padded = addDaysIso(last, 14);
  const yearEnd = days[days.length - 1]?.date ?? padded;
  return padded < yearEnd ? padded : yearEnd;
}

function SeasonChart({
  rows,
  element,
  latestDate,
  normals,
  seasonLabel,
}: {
  rows: ChartRow[];
  element: SeasonElement;
  latestDate: string | null;
  normals: SeasonNormalsInfo | null;
  seasonLabel: string;
}) {
  const meta = ELEMENT[element];
  const ticks = rows.filter((r) => r.date.endsWith("-01")).map((r) => r.date);
  const hasElNino = rows.some((r) => r.elNino !== null);
  const normalLabel = normals ? `${normals.firstYear}–${normals.lastYear}` : "Normal";
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e3d9c3" />
          <XAxis
            dataKey="date"
            ticks={ticks}
            tickFormatter={(d: string) => formatDay(d).split(" ")[0]}
            stroke="#6f6d5c"
            fontSize={11}
          />
          <YAxis stroke="#6f6d5c" fontSize={11} unit=" in" width={52} />
          <Tooltip
            contentStyle={CHART_TOOLTIP_STYLE}
            labelFormatter={(d) => formatDay(String(d), true)}
            formatter={(v) => {
              if (Array.isArray(v)) return `${v[0]}–${v[1]} in`;
              return v === null || v === undefined ? "–" : `${v} in`;
            }}
          />
          <Legend
            wrapperStyle={{ fontSize: "11px" }}
            formatter={(value) => <span style={{ color: "#3f4537" }}>{value}</span>}
          />
          <Area
            type="monotone"
            dataKey="band"
            name={`Normal range (10th–90th pct, ${normalLabel})`}
            fill={meta.band}
            fillOpacity={0.35}
            stroke="none"
            activeDot={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="median"
            name={element === "swe" ? "Median (NRCS)" : `Median (${normalLabel})`}
            stroke="#5a604f"
            strokeWidth={2}
            strokeDasharray="5 3"
            dot={false}
            isAnimationActive={false}
          />
          {hasElNino && (
            <Line
              type="monotone"
              dataKey="elNino"
              name="Typical El Niño winter"
              stroke="#ea580c"
              strokeWidth={1.8}
              dot={false}
              isAnimationActive={false}
            />
          )}
          <Line
            type="monotone"
            dataKey="value"
            name={seasonLabel}
            stroke={meta.color}
            strokeWidth={2.6}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          {latestDate && <ReferenceLine x={latestDate} stroke="#1c2a21" strokeOpacity={0.5} strokeDasharray="2 3" />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

interface StationSeasonPanelProps {
  station: SnotelStation;
}

/** This water year's SWE and snow depth at one site, tracked against its daily median. */
export function StationSeasonPanel({ station }: StationSeasonPanelProps) {
  const { data: season, error, loading } = useStationSeason(station.triplet);

  const view = useMemo(() => {
    if (!season) return null;
    const sweNow = latestReading(season.days, "swe");
    const depthNow = latestReading(season.days, "depth");
    const end = chartEnd(season.days, season.latestDate);
    return {
      sweNow,
      depthNow,
      swePct: sweNow ? pctOf(sweNow.swe, sweNow.sweMedian, MIN_MEDIAN.swe) : null,
      depthPct: depthNow ? pctOf(depthNow.depth, depthNow.depthMedian, MIN_MEDIAN.depth) : null,
      sweWeek: weekChange(season.days, "swe", sweNow),
      depthWeek: weekChange(season.days, "depth", depthNow),
      elNinoNow: sweNow ? elNinoRatio(station.monthlyCurves, sweNow.date, "swe") : null,
      sweRows: chartRows(season.days, "swe", station, end),
      depthRows: chartRows(season.days, "depth", station, end),
    };
  }, [season, station]);

  if (loading) {
    return (
      <div className="h-64 flex items-center justify-center gap-2 text-slate-600 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-pine-600" />
        Fetching this season&apos;s daily readings from NRCS…
      </div>
    );
  }
  if (error || !season || !view) {
    return (
      <div className="h-40 flex items-center justify-center text-sm text-orange-800">
        {error ?? "This season's readings did not load."}
      </div>
    );
  }

  const today = season.fetchedAt.slice(0, 10);
  const seasonLabel = `${season.waterYear - 1}/${String(season.waterYear).slice(2)} season`;
  const elNinoNowPct = view.elNinoNow === null ? null : Math.round(view.elNinoNow * 100);
  const stale = season.latestDate && addDaysIso(season.latestDate, STALE_DAYS) < today;
  const peak = season.medianPeak;
  const peakPct = peak && view.sweNow?.swe != null ? Math.round((view.sweNow.swe / peak.swe) * 100) : null;
  const daysToPeak =
    peak && view.sweNow
      ? Math.round((Date.parse(`${peak.date}T00:00:00Z`) - Date.parse(`${view.sweNow.date}T00:00:00Z`)) / 86_400_000)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span className="inline-flex items-center rounded-full bg-pine-500/15 border border-pine-500/40 px-2.5 py-0.5 font-medium text-pine-800">
          Live from NRCS
        </span>
        <span>
          Water year {season.waterYear} ({seasonLabel}) · last reading{" "}
          {season.latestDate ? formatDay(season.latestDate, true) : "none yet"}
        </span>
      </div>
      {stale && (
        <p className="text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
          This site hasn&apos;t reported since {formatDay(season.latestDate as string, true)}, so its numbers may be out
          of date.
        </p>
      )}

      <p className="text-sm text-slate-800 leading-relaxed">
        {trackingSentence(station, season, view.sweNow, view.swePct, elNinoNowPct)}
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className={CARD}>
          <div className={CARD_LABEL}>SWE today</div>
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold font-mono text-slate-950">{inches(view.sweNow?.swe)}</span>
            <PctChip pct={view.swePct} />
          </div>
          <div className="text-[11px] text-slate-600">Median {inches(view.sweNow?.sweMedian)} for this date</div>
          {rankText(season.rank.swe, season.normals.swe, "water") && (
            <div className="text-[11px] text-slate-500 leading-snug">
              {rankText(season.rank.swe, season.normals.swe, "water")}
            </div>
          )}
        </div>
        <div className={CARD}>
          <div className={CARD_LABEL}>Snow depth today</div>
          {view.depthNow ? (
            <>
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold font-mono text-slate-950">{inches(view.depthNow.depth, 0)}</span>
                <PctChip pct={view.depthPct} />
              </div>
              <div className="text-[11px] text-slate-600">
                Median {inches(view.depthNow.depthMedian, 0)} for this date
              </div>
              {rankText(season.rank.depth, season.normals.depth, "snow") && (
                <div className="text-[11px] text-slate-500 leading-snug">
                  {rankText(season.rank.depth, season.normals.depth, "snow")}
                </div>
              )}
            </>
          ) : (
            <div className="text-xs text-slate-600 pt-1">This site has no snow depth sensor reporting.</div>
          )}
        </div>
        <div className={CARD}>
          <div className={CARD_LABEL}>Toward the typical peak</div>
          <div className="text-lg font-bold font-mono text-slate-950">{peakPct === null ? "–" : `${peakPct}%`}</div>
          <div className="text-[11px] text-slate-600 leading-snug">
            {peak
              ? `of the ${inches(peak.swe)} median peak, which usually comes around ${formatDay(peak.date)}${
                  daysToPeak !== null && daysToPeak > 0 ? ` (${daysToPeak} days out)` : ""
                }`
              : "NRCS doesn't publish a median peak for this site"}
          </div>
        </div>
        <div className={CARD}>
          <div className={CARD_LABEL}>Last 7 days</div>
          <div className="text-lg font-bold font-mono text-slate-950">{signedInches(view.sweWeek?.change ?? null)} SWE</div>
          <div className="text-[11px] text-slate-600 leading-snug">
            The median gains {signedInches(view.sweWeek?.medianChange ?? null)} over the same week.
            {view.depthWeek ? ` Snow depth changed ${signedInches(view.depthWeek.change, 0)}.` : ""}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          <h4 className="text-xs font-semibold text-slate-800">{ELEMENT.swe.label} this season vs. median</h4>
          <p className="text-[11px] text-slate-600 mb-2">
            Daily SWE against NRCS&apos;s daily median, with the range 8 in 10 winters fall in.
          </p>
          <SeasonChart
            rows={view.sweRows}
            element="swe"
            latestDate={season.latestDate}
            normals={season.normals.swe}
            seasonLabel={seasonLabel}
          />
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          <h4 className="text-xs font-semibold text-slate-800">{ELEMENT.depth.label} this season vs. median</h4>
          <p className="text-[11px] text-slate-600 mb-2">
            Daily snow depth against this site&apos;s own daily median
            {season.normals.depth
              ? ` (${season.normals.depth.years} winters, ${season.normals.depth.firstYear}–${season.normals.depth.lastYear})`
              : ""}
            .
          </p>
          {season.normals.depth || view.depthNow ? (
            <SeasonChart
              rows={view.depthRows}
              element="depth"
              latestDate={season.latestDate}
              normals={season.normals.depth}
              seasonLabel={seasonLabel}
            />
          ) : (
            <div className="h-40 flex items-center justify-center text-xs text-slate-600">
              No snow depth record at this site.
            </div>
          )}
        </div>
      </div>

      <p className="text-[11px] text-slate-500 leading-relaxed">
        Readings are daily values from the USDA NRCS AWDB. The SWE median is NRCS&apos;s published 1991–2020 daily
        median through today and the site&apos;s own 1991–2020 daily median after that. NRCS publishes no snow depth
        median, so depth uses the site&apos;s own daily record: winters from 1991–2020 where the sensor reported on most
        days, or every winter since 1991 when fewer than 10 qualify. Normal lines are smoothed over 7 days. The El Niño
        line scales the median by how El Niño winters compare with all winters at this site at month-end. The typical
        peak is NRCS&apos;s median peak SWE.
      </p>
    </div>
  );
}
