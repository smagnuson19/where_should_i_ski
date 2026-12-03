"use client";

import { useEffect, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { mapPath } from "@/lib/snotel/us-map";

export interface BasinShape {
  huc6: string;
  name: string;
  d: string;
  bounds: [[number, number], [number, number]];
  centroid: [number, number];
  /** Projected area in map units, used to decide which basins have room for a label. */
  area: number;
}

export interface BasinMap {
  shapes: BasinShape[];
  borders: string;
}

type BasinTopology = Topology<{ basins: GeometryCollection<{ huc6: string; name: string }> }>;

let cache: Promise<BasinMap> | null = null;

function loadBasins(): Promise<BasinMap> {
  cache ??= fetch("/data/snotel-basins.topo.json")
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<BasinTopology>;
    })
    .then((topology) => {
      const shapes = feature(topology, topology.objects.basins).features.flatMap((f) => {
        const huc6 = f.properties?.huc6;
        const d = mapPath(f);
        if (!huc6 || !d) return [];
        return [
          {
            huc6,
            name: f.properties?.name ?? huc6,
            d,
            bounds: mapPath.bounds(f) as [[number, number], [number, number]],
            centroid: mapPath.centroid(f) as [number, number],
            area: mapPath.area(f),
          },
        ];
      });
      const borders = mapPath(mesh(topology, topology.objects.basins, (a, b) => a !== b)) ?? "";
      return { shapes, borders };
    })
    .catch((err: unknown) => {
      cache = null;
      throw err;
    });
  return cache;
}

export function useBasinShapes(enabled: boolean) {
  const [basins, setBasins] = useState<BasinMap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadBasins()
      .then((m) => {
        if (!cancelled) setBasins(m);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { basins, failed };
}
