"use client";

import React from "react";
import { CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SeasonalMonthPoint } from "@/types/snotel";
import { CHART_TOOLTIP_STYLE } from "@/components/snotel/swe-season-chart";

interface SeasonOverlayChartProps {
  data: SeasonalMonthPoint[];
  anchorMonth: number;
  todaySwe: number | null;
  todayLabel: string;
}

export function SeasonOverlayChart({ data, anchorMonth, todaySwe, todayLabel }: SeasonOverlayChartProps) {
  const rows = data.map((point) => ({
    ...point,
    sweToday: point.month === anchorMonth ? todaySwe : null,
  }));

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e3d9c3" />
          <XAxis dataKey="snapshotLabel" stroke="#6f6d5c" fontSize={11} />
          <YAxis stroke="#6f6d5c" fontSize={11} unit=" in" width={52} />
          <Tooltip contentStyle={CHART_TOOLTIP_STYLE} formatter={(v) => (v === null || v === undefined ? "–" : `${v} in`)} />
          <Legend wrapperStyle={{ fontSize: "11px" }} />
          <Line
            type="monotone"
            dataKey="sweMedian"
            name="All winters (median)"
            stroke="#5a604f"
            strokeWidth={2.2}
            strokeDasharray="5 3"
            dot={false}
          />
          <Line type="monotone" dataKey="sweElNino" name="El Niño projection" stroke="#ea580c" strokeWidth={2.5} dot={{ r: 3 }} />
          <Line
            type="monotone"
            dataKey="sweToday"
            name={`Today (${todayLabel})`}
            stroke="#1f5a3d"
            strokeWidth={0}
            connectNulls={false}
            dot={{ r: 6, fill: "#1f5a3d", stroke: "#fbf8f0", strokeWidth: 2 }}
            activeDot={{ r: 7 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
