"use client";

import React from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RegionInfo, StormSummaryMetrics } from "@/types/snotel";
import { CHART_TOOLTIP_STYLE } from "@/components/snotel/swe-season-chart";

interface StormDaysChartProps {
  storms: Record<string, Record<string, StormSummaryMetrics>>;
  regions: Record<string, RegionInfo>;
}

export function StormDaysChart({ storms, regions }: StormDaysChartProps) {
  const data = Object.keys(regions).map((id) => {
    const s = storms[id] || {};
    return {
      region: regions[id].shortName,
      elNino: s.el_nino?.events2in ?? null,
      laNina: s.la_nina?.events2in ?? null,
      all: s.all?.events2in ?? null,
    };
  });

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e3d9c3" />
          <XAxis type="number" stroke="#6f6d5c" fontSize={11} unit=" d" />
          <YAxis dataKey="region" type="category" stroke="#434a3d" fontSize={10} width={120} />
          <Tooltip contentStyle={CHART_TOOLTIP_STYLE} formatter={(v) => `${v} days`} />
          <Legend wrapperStyle={{ fontSize: "11px" }} />
          <Bar dataKey="elNino" name="El Niño" fill="#ea580c" radius={[0, 3, 3, 0]} />
          <Bar dataKey="laNina" name="La Niña" fill="#0284c7" radius={[0, 3, 3, 0]} />
          <Bar dataKey="all" name="All winters" fill="#8b8774" radius={[0, 3, 3, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
