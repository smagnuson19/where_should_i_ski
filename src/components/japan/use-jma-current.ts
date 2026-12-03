"use client";

import { useEffect, useState } from "react";
import { JmaCurrentResponse } from "@/lib/japan/current-season";

export function useJmaCurrent() {
  const [data, setData] = useState<JmaCurrentResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/jma-current")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<JmaCurrentResponse>;
      })
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { data, failed };
}
