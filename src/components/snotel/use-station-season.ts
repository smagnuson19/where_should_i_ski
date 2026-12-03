"use client";

import { useEffect, useState } from "react";
import { StationSeasonResponse } from "@/lib/snotel/station-season";

type Result = { triplet: string; data: StationSeasonResponse | null; error: string | null };

export function useStationSeason(triplet: string | null) {
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!triplet) return;
    let cancelled = false;
    fetch(`/api/snotel-station-season?triplet=${encodeURIComponent(triplet)}`)
      .then((r) => r.json())
      .then((payload) => {
        if (cancelled) return;
        setResult(
          payload.error
            ? { triplet, data: null, error: String(payload.error) }
            : { triplet, data: payload as StationSeasonResponse, error: null }
        );
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setResult({ triplet, data: null, error: err instanceof Error ? err.message : "Failed to load this season" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [triplet]);

  const current = result?.triplet === triplet ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: triplet !== null && current === null,
  };
}
