"use client";

import React from "react";
import { Database } from "lucide-react";
import { Disclosure } from "@/components/snotel/disclosure";

export function AboutData({
  source,
  totalStations,
  benchmarkCount,
  resortCount,
}: {
  source: string;
  totalStations: number;
  benchmarkCount: number;
  resortCount?: number;
}) {
  return (
    <Disclosure
      title="About the data and method"
      summary="Where the numbers come from and how they are computed"
      icon={<Database className="w-4 h-4 text-slate-600" />}
    >
      <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-600 leading-relaxed">
        <li>
          Sources: {source}. {totalStations} snow-monitoring sites. Before about 1980 the record comes from far fewer
          sites, mostly monthly manual snow surveys, so the default view starts in 1981, when the automated network was
          largely in place.
        </li>
        <li>
          Snowpack values are end-of-month readings (the March value is March 31). A winter only counts for a site when it
          has readings for every month-end from December through April; partial install years and winters with only one to
          three spring surveys are left out. Temperatures from early sensors stuck at exactly 32 °F for months (mostly
          1979–1991) are left out too.
        </li>
        <li>
          Each site&apos;s peak SWE in a winter is compared with that site&apos;s own median peak SWE over the selected
          years. A region&apos;s value for a winter is the median across its sites (at least 3 sites), and a phase&apos;s
          value is the median over that phase&apos;s winters. Sites with a typical peak under 1 in of SWE are left out of
          the percentages.
        </li>
        <li>
          Winters are classified with NOAA&apos;s Oceanic Niño Index over Oct–Apr (+0.5 °C or warmer = El Niño, −0.5 °C or
          cooler = La Niña). Phases with fewer than 5 winters in the selected years are flagged as low confidence.
        </li>
        <li>
          Seasonal curves use per-year monthly site averages (scripts/build_monthly_by_year.py). Snowfall-day counts come
          from {benchmarkCount} benchmark sites with daily records, counting daily snow depth gains. Winters before a
          site&apos;s snow depth sensor was installed (most went in between the late 1990s and 2010) are left out rather
          than counted as zero.
        </li>
        <li>
          Map states are shaded with the region that holds most of their sites; states with fewer than 5 sites are left
          unshaded. Site dots show where each station actually sits.
        </li>
        {resortCount != null && resortCount > 0 && (
          <li>
            Ski resorts ({resortCount} western US) come from OpenSkiData / OpenSkiMap.org (© OpenStreetMap contributors
            ODbL, Skimap.org, Who&apos;s On First, © Mapterhorn). Resort markers use season snowfall from nearby NOAA
            GHCN-Daily stations, or estimated snow-depth gains at SNOTEL sites when no GHCN record is nearby — not
            snowpack (SWE). Stations often sit below the slopes; use the percentages more than the totals.
          </li>
        )}
      </ul>
    </Disclosure>
  );
}
