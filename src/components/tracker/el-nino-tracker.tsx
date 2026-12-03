"use client";

import React, { useMemo, useState } from "react";
import { ExternalLink, Loader2, Mountain } from "lucide-react";
import { SnotelStation } from "@/types/snotel";
import { SkiResort } from "@/types/resorts";
import { SnotelData } from "@/components/snotel/use-snotel-data";
import { useRangeAnalysis } from "@/components/snotel/use-range-analysis";
import { TrackerLayer, TrackerMap } from "@/components/tracker/tracker-map";
import { useBasinShapes } from "@/components/tracker/use-basin-shapes";
import { SeasonOverlayChart } from "@/components/tracker/season-overlay-chart";
import { TrackerResortList } from "@/components/tracker/tracker-resort-list";
import { Switch } from "@/components/ui/switch";
import { Term } from "@/components/snotel/glossary";
import { Disclosure } from "@/components/snotel/disclosure";
import { SNAPSHOT_LABELS } from "@/lib/snotel/range-seasonal-storms";
import {
  CurrentSweResponse,
  trackingGap,
  TrackerGroup,
  TrackerSnapshot,
  TrackerStation,
} from "@/lib/snotel/current-season";
import { ResortSnowNow } from "@/lib/resorts/nearby-snotel";
import { formatPct } from "@/lib/snotel/enso-scale";
import { NRCS_BINS, NRCS_NO_DATA, nrcsColor } from "@/lib/snotel/nrcs-scale";
import { axisLeft, barGeometry } from "@/lib/snotel/tracker-bars";
import { defaultYearRange, winterSpan } from "@/lib/snotel/year-range";

const CARD = "rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 space-y-1.5";
const ADVISORY_URL = "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso_advisory/ensodisc.html";

function formatObs(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const EMPTY_LIVE = new Map<string, TrackerStation>();
const EMPTY_GROUPS = new Map<string, TrackerGroup>();
const IMAP_URL =
  "https://nwcc-apps.sc.egov.usda.gov/imap/#version=2&elements=&networks=!&states=!&basins=!&hucs=&minElevation=&maxElevation=&elementSelectType=any&activeOnly=true&activeForecastPointsOnly=true&hucLabels=false&hucIdLabels=false&hucParameterLabels=true&stationLabels=&overlays=&overlays=&basinOpacity=75&basinNoDataOpacity=25&basemapOpacity=100&maskOpacity=0&mode=data&openSections=dataElement,parameter,date,basin,options,elements,location,networks&controlsOpen=true&popup=&popupMulti=&popupBasin=&base=esriNgwm&displayType=basin&basinType=6&dataElement=WTEQ&depth=-8&parameter=PCTMED&frequency=DAILY&duration=I&customDuration=&dayPart=E&monthPart=E&forecastPubDay=1&forecastExceedance=50&useMixedPast=true&seqColor=1&divColor=7&scaleType=D&scaleMin=&scaleMax=&referencePeriodType=POR&referenceBegin=1991&referenceEnd=2020&minimumYears=20&hucAssociations=true&relativeDate=-1&lat=42.715&lon=-107.349&zoom=5.5";

function NrcsScale() {
  return (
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
      <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100/70 border border-slate-200/80 px-2 py-1 text-[11px] text-slate-700">
        <span className="w-3 h-3 rounded-sm border border-slate-400/60 opacity-50" style={{ backgroundColor: NRCS_NO_DATA }} />
        No SNOTEL sites
      </span>
    </div>
  );
}

function trackingLabel(now: number | null, analog: number | null): string {
  const gap = trackingGap(now, analog);
  if (gap === null) return "Not enough sites yet";
  const points = Math.abs(Math.round(gap));
  if (points < 8) return "Tracking the El Niño script";
  if (gap > 0) return `${points} pts ahead of El Niño by now`;
  return `${points} pts behind El Niño by now`;
}

function trackingSentence(now: number | null, analog: number | null, subject: string): string {
  const gap = trackingGap(now, analog);
  if (gap === null) return `${subject} doesn't have enough reporting sites to compare with El Niño winters yet.`;
  const points = Math.abs(Math.round(gap));
  if (points < 8) {
    return `${subject} is tracking the El Niño script for this date, within ${points} points of where those winters usually sit.`;
  }
  if (gap > 0) return `${subject} is ${points} points ahead of where El Niño winters usually sit by this date.`;
  return `${subject} is ${points} points behind where El Niño winters usually sit by this date.`;
}

function RegionRanking({
  regions,
  projectionByRegion,
  selectedRegion,
  onSelectRegion,
}: {
  regions: TrackerGroup[];
  projectionByRegion: Record<string, number | null>;
  selectedRegion: string;
  onSelectRegion: (regionId: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5 space-y-3 h-full">
      <div>
        <h3 className="text-sm sm:text-base font-bold tracking-tight text-slate-950">Today vs the El Niño projection</h3>
        <p className="text-xs text-slate-600 mt-0.5">
          Bar is today&apos;s snowpack. The orange tick is where El Niño winters usually peak.
        </p>
      </div>
      <ul className="space-y-1.5">
        {regions.map((region) => {
          const proj = projectionByRegion[region.id] ?? null;
          const selected = selectedRegion === region.id;
          return (
            <li key={region.id}>
              <button
                type="button"
                onClick={() => onSelectRegion(selected ? "ALL" : region.id)}
                className={`w-full text-left rounded-xl px-3 py-2 transition border ${
                  selected
                    ? "border-pine-500/60 bg-pine-500/15 shadow-xs"
                    : "border-slate-200/40 bg-slate-100/35 hover:bg-slate-200/60 hover:border-slate-300/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-900 font-medium">{region.name}</span>
                  <span className="font-mono font-bold text-slate-950 shrink-0">
                    {formatPct(region.pctOfMedian)}
                    <span className="font-sans font-medium text-orange-700"> · {formatPct(proj)}</span>
                  </span>
                </div>
                <div className="relative h-2 mt-1.5 rounded-full bg-slate-200/90">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-slate-600/70 z-10" />
                  {region.pctOfMedian !== null && (
                    <div
                      className="absolute inset-y-0 rounded-full"
                      style={{ ...barGeometry(region.pctOfMedian), backgroundColor: nrcsColor(region.pctOfMedian) }}
                    />
                  )}
                  {proj !== null && (
                    <div
                      className="absolute top-[-3px] bottom-[-3px] w-[3px] rounded-full bg-orange-600 z-20"
                      style={{ left: axisLeft(proj) }}
                      title={`El Niño peak ${formatPct(proj)}`}
                    />
                  )}
                </div>
                <div className="mt-1 text-[10px] text-slate-600 leading-snug">
                  {trackingLabel(region.pctOfMedian, region.elNinoNowPct)}
                  {region.reporting > 0 ? ` · ${region.reporting} sites` : ""}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface ElNinoTrackerProps {
  data: SnotelData;
  live: CurrentSweResponse | null;
  liveFailed: boolean;
  snapshot: TrackerSnapshot | null;
  resorts: SkiResort[];
  resortNow: Map<string, ResortSnowNow>;
  onOpenStation: (station: SnotelStation) => void;
  onOpenResort: (resort: SkiResort) => void;
}

const NO_RESORTS: SkiResort[] = [];

/** Live 2026/27 snowpack vs the El Niño projection; rendered at the top of the United States view. */
export function ElNinoTracker(props: ElNinoTrackerProps) {
  const { data, live, liveFailed, snapshot, resorts, resortNow } = props;
  const [selectedRegion, setSelectedRegion] = useState("ALL");
  const [layer, setLayer] = useState<TrackerLayer>("basins");
  const [showResorts, setShowResorts] = useState(false);
  const { basins, failed: basinsFailed } = useBasinShapes(layer === "basins");

  const firstYear = data.core.earliestWaterYear;
  const lastYear = data.core.latestWaterYear;
  const range = useMemo(() => defaultYearRange(firstYear, lastYear), [firstYear, lastYear]);
  const analysis = useRangeAnalysis(data, range.start, range.end, "ALL", selectedRegion);
  const regionResorts = useMemo(
    () => resorts.filter((r) => selectedRegion === "ALL" || r.region === selectedRegion),
    [resorts, selectedRegion]
  );

  const projectionByRegion = useMemo(() => {
    const out: Record<string, number | null> = {};
    for (const id of Object.keys(data.core.regions)) {
      out[id] = analysis.summaries[id]?.phases.el_nino.pctOfMedian ?? null;
    }
    return out;
  }, [data, analysis.summaries]);

  const projectionByStation = useMemo(() => {
    const out = new Map<string, number | null>();
    for (const [triplet, stats] of analysis.stationStats) out.set(triplet, stats.phasePct.el_nino);
    return out;
  }, [analysis.stationStats]);

  const nowByRegion = useMemo(() => {
    const out: Record<string, number | null> = {};
    for (const region of snapshot?.regions ?? []) out[region.id] = region.pctOfMedian;
    return out;
  }, [snapshot]);

  const { core } = data;
  const westProj = analysis.summaries.ALL?.phases.el_nino.pctOfMedian ?? null;
  const focus = selectedRegion === "ALL" ? snapshot?.west : snapshot?.regions.find((r) => r.id === selectedRegion);
  const focusName = selectedRegion === "ALL" ? "the West" : core.regions[selectedRegion]?.shortName ?? selectedRegion;
  const observed = snapshot ? formatObs(snapshot.observedOn) : null;
  const seasonal = analysis.seasonal?.filter((point) => point.month >= 11 || point.month <= 6) ?? null;

  return (
    <>
      <section className="rounded-2xl border border-orange-300/80 bg-orange-50/80 px-4 py-3 text-sm text-slate-800 leading-relaxed">
        <a href={ADVISORY_URL} target="_blank" rel="noreferrer" className="font-semibold text-orange-800 hover:underline">
          NOAA CPC El Niño Advisory, 12 November 2026
          <ExternalLink className="inline w-3.5 h-3.5 ml-1 mb-0.5" />
        </a>
        . El Niño is underway, and a strong-to-very strong event is likely through January–March 2027 (greater than a
        79% chance). The November outlook puts December–February near +2.3°C on the Relative Oceanic Niño Index. The
        advisory text is from that discussion. The snowpack numbers below are live.
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">Latest reading</div>
          <div className="text-2xl font-bold font-mono tracking-tight text-slate-950">{observed ?? "…"}</div>
          <div className="text-xs text-slate-600">
            {snapshot ? (
              <>
                <span className="font-mono text-slate-800">{snapshot.reporting}</span> of {core.totalStations} sites
                reported
                {live?.partial ? " · a few states did not answer" : ""}
              </>
            ) : liveFailed ? (
              "Live SWE did not load"
            ) : (
              "Fetching today's SWE from NRCS…"
            )}
          </div>
        </div>
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            West, today (<Term k="pctMedian">% of median</Term>)
          </div>
          <div className="text-2xl font-bold font-mono tracking-tight text-slate-950">
            {formatPct(snapshot?.west.pctOfMedian)}
          </div>
          <div className="text-xs text-slate-600">
            Median site is {snapshot?.west.swe === null || snapshot?.west.swe === undefined ? "–" : `${snapshot.west.swe.toFixed(1)} in`} SWE
          </div>
        </div>
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">El Niño by this date</div>
          <div className="text-2xl font-bold font-mono tracking-tight text-orange-700">
            {formatPct(snapshot?.west.elNinoNowPct)}
          </div>
          <div className="text-xs text-slate-600">Where El Niño winters usually are right now</div>
        </div>
        <div className={CARD}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">El Niño peak projection</div>
          <div className="text-2xl font-bold font-mono tracking-tight text-orange-700">{formatPct(westProj)}</div>
          <div className="text-xs text-slate-600">Historical El Niño signal · {winterSpan(range)}</div>
        </div>
      </section>

      <p className="text-sm text-slate-700 leading-relaxed">
        {snapshot
          ? trackingSentence(snapshot.west.pctOfMedian, snapshot.west.elNinoNowPct, "The West")
          : "The dashed outlines are the El Niño projection. Map colors fill in once today's readings arrive from NRCS."}
      </p>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-slate-950">
              {layer === "basins" ? "Basin snowpack now" : "Snowpack now by state"}, with the El Niño projection overlaid
            </h2>
            <div className="flex items-center gap-2">
              {!snapshot && !liveFailed && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-pine-600" />
                  Loading live SWE
                </span>
              )}
              {resorts.length > 0 && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer bg-slate-100/70 border border-slate-200 px-3 py-1 rounded-lg hover:border-slate-300 transition">
                  <Mountain className="w-3.5 h-3.5 text-pine-600" />
                  Ski resorts
                  {showResorts && <span className="font-mono text-slate-600">({resorts.length})</span>}
                  <Switch checked={showResorts} onCheckedChange={(v) => setShowResorts(Boolean(v))} />
                </label>
              )}
              <div role="radiogroup" aria-label="Map layer" className="inline-flex rounded-lg border border-slate-300 bg-slate-200/70 p-0.5">
                {(["basins", "states"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={layer === option}
                    onClick={() => setLayer(option)}
                    className={`px-3 py-1 text-xs rounded-md transition ${
                      layer === option ? "bg-pine-700 text-slate-50 font-semibold shadow-sm" : "text-slate-700 hover:text-slate-950"
                    }`}
                  >
                    {option === "basins" ? "Basins" : "States"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {liveFailed && (
            <p className="text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
              Today&apos;s SWE readings did not load from NRCS. The dashed outline is still the El Niño peak projection.
            </p>
          )}
          {layer === "basins" && basinsFailed && (
            <p className="text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
              The basin outlines did not load, so the map is showing states.
            </p>
          )}
          <TrackerMap
            key={layer === "basins" && !basinsFailed ? "basins" : "states"}
            layer={layer === "basins" && !basinsFailed ? "basins" : "states"}
            basins={basins}
            regions={core.regions}
            stations={data.stations}
            live={snapshot?.stations ?? EMPTY_LIVE}
            byState={snapshot?.byState ?? EMPTY_GROUPS}
            byBasin={snapshot?.byBasin ?? EMPTY_GROUPS}
            nowByRegion={nowByRegion}
            projectionByRegion={projectionByRegion}
            projectionByStation={projectionByStation}
            selectedRegion={selectedRegion}
            onSelectRegion={setSelectedRegion}
            onOpenStation={props.onOpenStation}
            resorts={showResorts ? resorts : NO_RESORTS}
            resortNow={resortNow}
            onOpenResort={props.onOpenResort}
          />
          <div className="space-y-2.5 pt-1 text-xs text-slate-700">
            <p className="leading-relaxed">
              {layer === "basins" ? (
                <>
                  Each 6-digit <Term k="huc">HUC</Term> basin shows its SNOTEL sites&apos; total SWE today divided by
                  their total median SWE for this date, the same index and color scale as{" "}
                  <a href={IMAP_URL} target="_blank" rel="noreferrer" className="text-pine-700 font-medium hover:underline">
                    NRCS iMap
                  </a>
                  .
                </>
              ) : (
                <>Each state shows its SNOTEL sites&apos; total SWE today divided by their total median SWE for this date.</>
              )}{" "}
              <span className="font-mono text-slate-800">100%</span> is typical for this date. The dashed outline is
              our El Niño <Term k="peakSwe">peak snowpack</Term> projection. Zoom in and each site wears that projection
              as a ring. Click a site to see how its SWE and snow depth are tracking against the median this season.
            </p>
            <NrcsScale />
            <div className="flex flex-wrap gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-6 border-t-2 border-dashed border-orange-600" />
                El Niño peak projection
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-orange-600 bg-sky-400" />
                Zoomed site: fill is today, ring is the projection
              </span>
              {showResorts && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rotate-45 border border-slate-700 bg-[#5ccf55]" />
                  Ski resort: fill is today at its nearest SNOTEL sites
                </span>
              )}
              {layer === "basins" && <span>Click a basin to zoom in and focus its region.</span>}
            </div>
          </div>
        </div>
        <div className="lg:col-span-4">
          <RegionRanking
            regions={snapshot?.regions ?? Object.values(core.regions).map((r) => ({
              id: r.id,
              name: r.shortName,
              reporting: 0,
              swe: null,
              pctOfMedian: null,
              elNinoNowPct: null,
            }))}
            projectionByRegion={projectionByRegion}
            selectedRegion={selectedRegion}
            onSelectRegion={setSelectedRegion}
          />
        </div>
      </section>

      {showResorts && (
        <TrackerResortList
          resorts={regionResorts}
          resortNow={resortNow}
          scopeLabel={selectedRegion === "ALL" ? "the West" : core.regions[selectedRegion]?.shortName ?? selectedRegion}
          onOpenResort={props.onOpenResort}
        />
      )}

      <section className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-950">
            {focusName === "the West" ? "Western" : focusName} snowpack curve, with today marked
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Lines are end-of-month SWE for {winterSpan(range)}. The dot is the median reporting site
            {focus?.swe != null ? ` (${focus.swe.toFixed(1)} in)` : ""}, placed on the nearest month-end
            {snapshot ? ` (${SNAPSHOT_LABELS[snapshot.chartMonth]})` : ""}.
          </p>
        </div>
        {seasonal && snapshot ? (
          <SeasonOverlayChart
            data={seasonal}
            anchorMonth={snapshot.chartMonth}
            todaySwe={focus?.swe ?? null}
            todayLabel={observed ?? "today"}
          />
        ) : (
          <div className="h-40 flex items-center justify-center text-sm text-slate-600">
            {liveFailed ? "The seasonal curve needs today's readings to place the dot." : "Loading the seasonal curve…"}
          </div>
        )}
      </section>

      <Disclosure
        title="How today's percent and the projection are calculated"
        summary="Live SWE and the daily median come from NRCS. Basins are USGS 6-digit HUCs. The peak projection matches the historical map below."
      >
        <div className="text-xs text-slate-700 leading-relaxed space-y-2 pt-2">
          <p>
            Current SWE is the latest daily snow water equivalent (WTEQ) from the USDA NRCS AWDB, kept if it is no more
            than three days behind the newest day on the network. Each reading comes with the 1991–2020 median NRCS
            publishes for that site and day. When a site has no published median, its median is interpolated from its
            month-end history in this app. Readings are collected once a day, around 10 AM Pacific.
          </p>
          <p>
            Basins, states and regions use the NRCS basin index: total SWE today across their sites divided by those
            sites&apos; total median SWE. Basins are USGS Watershed Boundary Dataset 6-digit HUCs, and a site belongs to
            the basin it sits in. A basin shows with one reporting site, as on iMap. States and regions need three. A
            group needs at least half an inch of combined median SWE before it shows a percent. iMap can attach sites to
            neighboring basins, and the linked iMap view measures against each site&apos;s full period of record, so a
            few basins can differ from iMap by a few points.
          </p>
          <p>
            &quot;El Niño by this date&quot; compares El Niño winters with all winters at the same sites. Both curves
            come from this app&apos;s month-end SWE history, interpolated to today.
          </p>
          <p>
            The dashed projection is the El Niño peak snowpack as a percent of median for winters {winterSpan(range)},
            the same figure as the historical El Niño map below with its default year range. It is a historical pattern, not a
            forecast that this winter will land on it. Early-winter percentages move quickly because the normal
            snowpack is still small.
          </p>
        </div>
      </Disclosure>
    </>
  );
}
