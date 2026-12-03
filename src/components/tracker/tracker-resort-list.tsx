"use client";

import React, { useMemo, useState } from "react";
import { Mountain, Search } from "lucide-react";
import { SkiResort } from "@/types/resorts";
import { Input } from "@/components/ui/input";
import { ResortSnowNow } from "@/lib/resorts/nearby-snotel";
import { formatPct } from "@/lib/snotel/enso-scale";
import { nrcsColor } from "@/lib/snotel/nrcs-scale";

interface TrackerResortListProps {
  resorts: SkiResort[];
  resortNow: Map<string, ResortSnowNow>;
  scopeLabel: string;
  onOpenResort: (resort: SkiResort) => void;
}

/** Resorts ranked by today's snowpack at their nearest SNOTEL sites. */
export function TrackerResortList({ resorts, resortNow, scopeLabel, onOpenResort }: TrackerResortListProps) {
  const [query, setQuery] = useState("");
  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return resorts
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.state.toLowerCase().includes(q))
      .sort(
        (a, b) =>
          (resortNow.get(b.id)?.pctOfMedian ?? -1) - (resortNow.get(a.id)?.pctOfMedian ?? -1) ||
          a.name.localeCompare(b.name)
      );
  }, [resorts, resortNow, query]);

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-950 flex items-center gap-1.5">
            <Mountain className="w-4 h-4 text-pine-600" />
            Ski resorts by nearby snowpack today: {scopeLabel} ({resorts.length})
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Each resort uses the SNOTEL sites closest to it, as % of their median SWE for this date. Click one for its
            details and the sites behind it.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-600 absolute left-2.5 top-2.5" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by resort name or state"
            className="pl-8 h-8 bg-slate-100 border-slate-200 text-xs"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-80 overflow-y-auto pr-1">
        {sorted.map((r) => {
          const now = resortNow.get(r.id);
          const nearest = now?.sites[0];
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onOpenResort(r)}
              className="text-left rounded-lg border border-slate-200/90 bg-slate-100/70 hover:bg-slate-200/80 hover:border-pine-500/50 p-2.5 transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs text-slate-950 truncate">{r.name}</span>
                <span className="text-xs font-mono font-semibold flex items-center gap-1.5 text-slate-950">
                  <span className="w-2 h-2 rotate-45" style={{ backgroundColor: nrcsColor(now?.pctOfMedian) }} />
                  {formatPct(now?.pctOfMedian)}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5 truncate">
                {r.state}
                {nearest
                  ? ` · ${nearest.station.name} ${nearest.distanceKm} km${
                      now && now.sites.length > 1 ? ` + ${now.sites.length - 1} more` : ""
                    }`
                  : " · no SNOTEL site nearby"}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
