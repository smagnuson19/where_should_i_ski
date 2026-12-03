"use client";

import React from "react";
import { Mountain } from "lucide-react";
import { EnsoPhase } from "@/types/snotel";
import { ResortSnowfallStats, SkiResort } from "@/types/resorts";
import { Disclosure } from "@/components/snotel/disclosure";
import { formatPct, pctColor } from "@/lib/snotel/enso-scale";
import { PHASE_LABEL } from "@/lib/snotel/year-range";

const MAX_SHOWN = 8;

interface TopResortsProps {
  resorts: SkiResort[];
  stats: Map<string, ResortSnowfallStats>;
  phase: EnsoPhase;
  regionName: string;
  unit: "in" | "cm";
  onOpenResort: (resort: SkiResort) => void;
}

/** A region's resorts with the best season snowfall in the selected ENSO phase, for the region deep dive. */
export function TopResorts({ resorts, stats, phase, regionName, unit, onOpenResort }: TopResortsProps) {
  const top = resorts
    .filter((r) => r.match !== "none")
    .sort(
      (a, b) => (stats.get(b.id)?.phases[phase].pctOfTypical ?? -1) - (stats.get(a.id)?.phases[phase].pctOfTypical ?? -1)
    )
    .slice(0, MAX_SHOWN);
  if (!top.length) return null;

  return (
    <Disclosure
      icon={<Mountain className="w-4 h-4 text-pine-600" />}
      title={`Ski resorts: ${regionName} (${resorts.length})`}
      summary={`Top resorts by season snowfall in ${PHASE_LABEL[phase]} winters vs. typical.`}
      defaultOpen
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {top.map((r) => {
          const s = stats.get(r.id);
          const pct = s?.phases[phase].pctOfTypical ?? null;
          const vertical = unit === "in" ? `${Math.round(r.verticalM * 3.28084).toLocaleString()} ft` : `${r.verticalM.toLocaleString()} m`;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onOpenResort(r)}
              className="text-left rounded-lg border border-slate-200/90 bg-slate-100/70 hover:bg-slate-200/80 hover:border-pine-500/50 p-2.5 transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs text-slate-950 truncate">
                  {r.name}
                  {r.nameJa ? <span className="font-normal text-slate-600"> · {r.nameJa}</span> : null}
                </span>
                <span className="text-xs font-mono font-semibold flex items-center gap-1.5 text-slate-950">
                  <span className="w-2 h-2 rotate-45" style={{ backgroundColor: pctColor(pct) }} />
                  {formatPct(pct)}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                {unit === "in" ? `${r.state} · ` : ""}
                {vertical} vert
                {s?.typicalSnow != null ? ` · typical ${s.typicalSnow} ${unit}` : ""}
              </div>
            </button>
          );
        })}
      </div>
    </Disclosure>
  );
}
