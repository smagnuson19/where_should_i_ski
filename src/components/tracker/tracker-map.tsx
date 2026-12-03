"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Earth, Minus, Plus } from "lucide-react";
import { RegionInfo, SnotelStation } from "@/types/snotel";
import { SkiResort } from "@/types/resorts";
import { TrackerGroup, TrackerStation } from "@/lib/snotel/current-season";
import { ResortSnowNow } from "@/lib/resorts/nearby-snotel";
import { formatPct, OUTSIDE_NETWORK_COLOR } from "@/lib/snotel/enso-scale";
import { NRCS_NO_DATA, nrcsColor } from "@/lib/snotel/nrcs-scale";
import {
  FULL_MAP_VIEW,
  MAP_WIDTH,
  MapViewBox,
  NATION_OUTLINE_PATH,
  STATE_BORDERS_PATH,
  STATE_SHAPES,
  assignStatesToRegions,
  buildRegionOutlines,
  clampMapView,
  fitMapView,
  projectLonLat,
  zoomMapView,
} from "@/lib/snotel/us-map";
import { BasinMap, BasinShape } from "@/components/tracker/use-basin-shapes";

export type TrackerLayer = "basins" | "states";

interface TrackerMapProps {
  layer: TrackerLayer;
  basins: BasinMap | null;
  regions: Record<string, RegionInfo>;
  stations: SnotelStation[];
  live: Map<string, TrackerStation>;
  byState: Map<string, TrackerGroup>;
  byBasin: Map<string, TrackerGroup>;
  nowByRegion: Record<string, number | null>;
  projectionByRegion: Record<string, number | null>;
  projectionByStation: Map<string, number | null>;
  selectedRegion: string;
  onSelectRegion: (regionId: string) => void;
  onOpenStation: (station: SnotelStation) => void;
  /** Resorts to draw; empty when the resort layer is off. */
  resorts: SkiResort[];
  resortNow: Map<string, ResortSnowNow>;
  onOpenResort: (resort: SkiResort) => void;
}

type Hover =
  | { kind: "state"; postal: string; name: string }
  | { kind: "basin"; basin: BasinShape }
  | { kind: "station"; station: SnotelStation }
  | { kind: "resort"; resort: SkiResort }
  | null;

/** A basin gets a label once it covers this share of the visible map (area / view width²). */
const BASIN_LABEL_AREA = 0.0013;
/** In the basin layer, site dots appear once the view is this narrow. */
const BASIN_DOTS_BELOW = MAP_WIDTH * 0.34;
/** Clicking a small basin stops zooming at this share of the full map width, so its neighbors stay in view. */
const BASIN_MIN_ZOOM_SHARE = 0.24;
const CARD =
  "absolute top-3 right-3 w-72 rounded-lg border border-slate-300/90 bg-slate-50/95 p-3 shadow-xl backdrop-blur-md text-xs text-slate-800 pointer-events-none";

function badgeLabel(rawName: string): { label: string; dx: number; dy: number } {
  const clean = rawName.replace(/\s*\(.*\)/, "");
  if (clean.includes("Sierra")) return { label: "Sierra Nevada", dx: -16, dy: 22 };
  if (clean.includes("Great Basin")) return { label: "Great Basin", dx: 10, dy: -12 };
  if (clean.includes("Central Rockies")) return { label: "Central Rockies", dx: 14, dy: 4 };
  if (clean.includes("Northern Rockies")) return { label: "Northern Rockies", dx: 8, dy: 2 };
  if (clean.includes("Southwest")) return { label: "Southwest", dx: 4, dy: 8 };
  if (clean.includes("Alaska")) return { label: "Alaska", dx: 10, dy: -6 };
  return { label: clean, dx: 0, dy: -4 };
}

function clientToMap(clientX: number, clientY: number, view: MapViewBox, rect: DOMRect): [number, number] {
  return [
    ((clientX - rect.left) / rect.width) * view.w + view.x,
    ((clientY - rect.top) / rect.height) * view.h + view.y,
  ];
}

function inches(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "–" : `${value.toFixed(1)} in`;
}

/** Frames the lower-48 SNOTEL network, leaving Alaska a zoom-out away like iMap's default view. */
function westViewOf(stations: SnotelStation[]): MapViewBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const st of stations) {
    if (st.state === "AK") continue;
    const xy = projectLonLat(st.lon, st.lat);
    if (!xy) continue;
    x0 = Math.min(x0, xy[0]);
    y0 = Math.min(y0, xy[1]);
    x1 = Math.max(x1, xy[0]);
    y1 = Math.max(y1, xy[1]);
  }
  return fitMapView(
    [
      [x0, y0],
      [x1, y1],
    ],
    0.12
  );
}

function majority(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const [v, n] of counts) {
    if (n > bestN) {
      best = v;
      bestN = n;
    }
  }
  return best;
}

export function TrackerMap(props: TrackerMapProps) {
  const {
    layer,
    basins,
    regions,
    stations,
    live,
    byState,
    byBasin,
    nowByRegion,
    projectionByRegion,
    projectionByStation,
    selectedRegion,
    resorts,
    resortNow,
  } = props;
  const [hover, setHover] = useState<Hover>(null);
  const [focusedPostal, setFocusedPostal] = useState<string | null>(null);
  const homeView = useMemo(() => (layer === "basins" ? westViewOf(stations) : FULL_MAP_VIEW), [layer, stations]);
  const [view, setView] = useState<MapViewBox>(homeView);
  const [dragging, setDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef(view);
  const focusedRef = useRef(focusedPostal);
  const suppressClick = useRef(false);
  const applyViewRef = useRef<(next: MapViewBox, clearFocus: boolean) => void>(() => {});

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    focusedRef.current = focusedPostal;
  }, [focusedPostal]);

  useEffect(() => {
    applyViewRef.current = (next, clearFocus) => {
      const v = clampMapView(next);
      viewRef.current = v;
      setView(v);
      if (clearFocus && v.w >= MAP_WIDTH - 0.5 && focusedRef.current) setFocusedPostal(null);
    };
  }, []);

  const stateAssignments = useMemo(() => assignStatesToRegions(stations), [stations]);
  const outlines = useMemo(() => buildRegionOutlines(stateAssignments), [stateAssignments]);

  const homeViewRef = useRef(homeView);
  useEffect(() => {
    homeViewRef.current = homeView;
  }, [homeView]);

  const hadFocus = useRef(focusedPostal);
  useEffect(() => {
    if (focusedPostal) {
      const shape = STATE_SHAPES.find((s) => s.postal === focusedPostal);
      if (shape) applyViewRef.current(fitMapView(shape.bounds), false);
    } else if (hadFocus.current) {
      applyViewRef.current(homeViewRef.current, false);
    }
    hadFocus.current = focusedPostal;
  }, [focusedPostal]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const current = viewRef.current;
      const [mx, my] = clientToMap(e.clientX, e.clientY, current, rect);
      const raw = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * rect.height : e.deltaY;
      const factor = Math.min(1.6, Math.max(0.62, Math.exp(raw * 0.0016)));
      applyViewRef.current(zoomMapView(current, factor, mx, my), true);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const current = viewRef.current;
    applyViewRef.current(zoomMapView(current, factor, current.x + current.w / 2, current.y + current.h / 2), true);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const svg = e.currentTarget;
    const pointers = new Map<number, { x: number; y: number }>([[e.pointerId, { x: e.clientX, y: e.clientY }]]);
    const panOrigin = { x: e.clientX, y: e.clientY, view: viewRef.current };
    let pinch: { dist: number; view: MapViewBox; anchorX: number; anchorY: number } | null = null;
    let moved = false;

    const move = (ev: PointerEvent) => {
      if (!pointers.has(ev.pointerId)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const rect = svg.getBoundingClientRect();
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        moved = true;
        setDragging(true);
        applyViewRef.current(zoomMapView(pinch.view, pinch.dist / dist, pinch.anchorX, pinch.anchorY), false);
        return;
      }
      const dx = ev.clientX - panOrigin.x;
      const dy = ev.clientY - panOrigin.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      setDragging(true);
      const origin = panOrigin.view;
      applyViewRef.current(
        {
          x: origin.x - (dx / rect.width) * origin.w,
          y: origin.y - (dy / rect.height) * origin.h,
          w: origin.w,
          h: origin.h,
        },
        false
      );
    };

    const addPointer = (ev: PointerEvent) => {
      if (pointers.has(ev.pointerId) || !svg.contains(ev.target as Node)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const rect = svg.getBoundingClientRect();
      const current = viewRef.current;
      const [anchorX, anchorY] = clientToMap((a.x + b.x) / 2, (a.y + b.y) / 2, current, rect);
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, view: current, anchorX, anchorY };
      moved = true;
    };

    const endGesture = (ev: PointerEvent) => {
      pointers.delete(ev.pointerId);
      if (pointers.size >= 2) return;
      pinch = null;
      if (pointers.size > 0) return;
      if (moved) {
        suppressClick.current = true;
        requestAnimationFrame(() => {
          suppressClick.current = false;
        });
      }
      setDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", endGesture);
      window.removeEventListener("pointercancel", endGesture);
      window.removeEventListener("pointerdown", addPointer);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", endGesture);
    window.addEventListener("pointercancel", endGesture);
    window.addEventListener("pointerdown", addPointer);
  };

  const points = useMemo(
    () =>
      stations.flatMap((st) => {
        if (!live.has(st.triplet)) return [];
        const xy = projectLonLat(st.lon, st.lat);
        return xy ? [{ st, x: xy[0], y: xy[1] }] : [];
      }),
    [stations, live]
  );

  const resortPoints = useMemo(
    () =>
      resorts.flatMap((r) => {
        const xy = projectLonLat(r.lon, r.lat);
        return xy ? [{ r, x: xy[0], y: xy[1] }] : [];
      }),
    [resorts]
  );

  const basinRegion = useMemo(() => {
    const byHuc = new Map<string, string[]>();
    for (const st of stations) {
      const huc6 = st.huc?.slice(0, 6);
      if (!huc6) continue;
      const list = byHuc.get(huc6);
      if (list) list.push(st.region);
      else byHuc.set(huc6, [st.region]);
    }
    const out = new Map<string, string>();
    for (const [huc6, list] of byHuc) {
      const region = majority(list);
      if (region) out.set(huc6, region);
    }
    return out;
  }, [stations]);

  const k = view.w / MAP_WIDTH;
  const atFullMap = view.w >= MAP_WIDTH - 0.5;
  const atHome = Math.abs(view.w - homeView.w) < 0.5 && Math.abs(view.x - homeView.x) < 0.5 && Math.abs(view.y - homeView.y) < 0.5;
  const showBasins = layer === "basins" && basins !== null;
  const showDots = layer === "states" || view.w < BASIN_DOTS_BELOW;
  const zoomedForRings = view.w < MAP_WIDTH * 0.72;
  const dotR = 2.7 * Math.pow(k, 0.28);
  const hoverId = hover?.kind === "station" ? hover.station.triplet : null;
  const ordered = useMemo(
    () => [...points].sort((a, b) => (a.st.triplet === hoverId ? 1 : 0) - (b.st.triplet === hoverId ? 1 : 0)),
    [points, hoverId]
  );

  const guardClick = () => {
    if (!suppressClick.current) return false;
    suppressClick.current = false;
    return true;
  };

  const focusState = (postal: string) => {
    if (guardClick()) return;
    setFocusedPostal(postal);
    const regionId = stateAssignments[postal]?.regionId;
    if (regionId) props.onSelectRegion(regionId);
  };

  const focusBasin = (basin: BasinShape) => {
    if (guardClick()) return;
    const fit = fitMapView(basin.bounds, 0.6);
    const minW = MAP_WIDTH * BASIN_MIN_ZOOM_SHARE;
    const scale = fit.w < minW ? minW / fit.w : 1;
    applyViewRef.current(zoomMapView(fit, scale, fit.x + fit.w / 2, fit.y + fit.h / 2), false);
    const regionId = basinRegion.get(basin.huc6);
    if (regionId) props.onSelectRegion(regionId);
  };

  const openStation = (station: SnotelStation) => {
    if (guardClick()) return;
    props.onOpenStation(station);
  };

  const openResort = (resort: SkiResort) => {
    if (guardClick()) return;
    props.onOpenResort(resort);
  };

  const labels =
    showBasins && basins
      ? basins.shapes.flatMap((b) => {
          const pct = byBasin.get(b.huc6)?.pctOfMedian ?? null;
          if (pct === null || b.area < BASIN_LABEL_AREA * view.w * view.w) return [];
          const [cx, cy] = b.centroid;
          if (cx < view.x || cx > view.x + view.w || cy < view.y || cy > view.y + view.h) return [];
          return [{ b, pct, cx, cy }];
        })
      : [];

  const hoveredAssignment = hover?.kind === "state" ? stateAssignments[hover.postal] : null;
  const hoveredLive = hover?.kind === "station" ? live.get(hover.station.triplet) : null;
  const hoveredStateGroup = hover?.kind === "state" ? byState.get(hover.postal) : null;
  const hoveredBasinGroup = hover?.kind === "basin" ? byBasin.get(hover.basin.huc6) : null;
  const hoveredBasinRegion = hover?.kind === "basin" ? basinRegion.get(hover.basin.huc6) : undefined;
  const hoveredResortNow = hover?.kind === "resort" ? resortNow.get(hover.resort.id) : undefined;
  const resortSize = 3.8 * Math.pow(k, 0.28);

  return (
    <div className="relative w-full overflow-hidden rounded-lg bg-alpine-haze/50">
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        className={`w-full h-auto select-none touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        role="group"
        aria-label={`Map of current snowpack by ${layer === "basins" ? "river basin" : "state"} with the El Niño peak projection outlined. Scroll or pinch to zoom.`}
        onPointerDown={onPointerDown}
      >
        <path d={NATION_OUTLINE_PATH} fill={OUTSIDE_NETWORK_COLOR} stroke="#a59d86" strokeWidth={1 * k} />

        {showBasins &&
          basins.shapes.map((basin) => {
            const group = byBasin.get(basin.huc6);
            const pct = group?.pctOfMedian ?? null;
            const regionId = basinRegion.get(basin.huc6);
            const dimmed = selectedRegion !== "ALL" && regionId !== selectedRegion;
            const hot = hover?.kind === "basin" && hover.basin.huc6 === basin.huc6;
            const opacity = pct === null ? 0.3 : dimmed ? 0.35 : 0.8;
            return (
              <path
                key={basin.huc6}
                d={basin.d}
                fill={pct === null ? NRCS_NO_DATA : nrcsColor(pct)}
                fillOpacity={opacity}
                stroke={hot ? "#1c2a21" : "none"}
                strokeWidth={1.6 * k}
                className="cursor-pointer outline-none focus-visible:stroke-slate-900"
                role="button"
                tabIndex={pct === null ? -1 : 0}
                aria-label={`${basin.name} (HUC ${basin.huc6}): ${pct === null ? "no SNOTEL sites" : `${formatPct(pct)} of median snowpack for this date`}.`}
                onMouseEnter={() => setHover({ kind: "basin", basin })}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover({ kind: "basin", basin })}
                onBlur={() => setHover(null)}
                onClick={() => focusBasin(basin)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    focusBasin(basin);
                  }
                }}
              />
            );
          })}
        {showBasins && (
          <path d={basins.borders} fill="none" stroke="#5b5a4c" strokeOpacity={0.55} strokeWidth={0.45 * k} pointerEvents="none" />
        )}

        {!showBasins &&
          STATE_SHAPES.map((shape) => {
            const assignment = shape.postal ? stateAssignments[shape.postal] : undefined;
            if (!assignment || !shape.postal) return <path key={shape.fips} d={shape.d} fill={OUTSIDE_NETWORK_COLOR} />;
            const pct = byState.get(shape.postal)?.pctOfMedian ?? null;
            const dimmed = selectedRegion !== "ALL" && selectedRegion !== assignment.regionId;
            const focused = focusedPostal === shape.postal;
            const hot = hover?.kind === "state" && hover.postal === shape.postal;
            return (
              <path
                key={shape.fips}
                d={shape.d}
                fill={nrcsColor(pct)}
                fillOpacity={focused ? 0.5 : dimmed ? 0.3 : 0.85}
                stroke={focused || hot ? "#1c2a21" : "none"}
                strokeWidth={1.5 * k}
                className="cursor-pointer outline-none focus-visible:stroke-slate-900"
                role="button"
                tabIndex={0}
                aria-label={`${shape.name}: ${formatPct(pct)} of the median snowpack for this date.`}
                onMouseEnter={() => setHover({ kind: "state", postal: assignment.postal, name: shape.name })}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover({ kind: "state", postal: assignment.postal, name: shape.name })}
                onBlur={() => setHover(null)}
                onClick={() => focusState(assignment.postal)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    focusState(assignment.postal);
                  }
                }}
              />
            );
          })}

        <path
          d={STATE_BORDERS_PATH}
          fill="none"
          stroke={showBasins ? "#2f3328" : "#fbf8f0"}
          strokeOpacity={showBasins ? 0.5 : 0.9}
          strokeWidth={(showBasins ? 0.6 : 0.75) * k}
          pointerEvents="none"
        />

        {outlines.map((outline) => {
          const proj = projectionByRegion[outline.regionId] ?? null;
          const selected = selectedRegion === outline.regionId;
          const width = (selected ? 3.8 : showBasins ? 1.9 : 2.8) * k;
          return (
            <g key={outline.regionId} pointerEvents="none">
              <path d={outline.d} fill="none" stroke="#1c2a21" strokeOpacity={0.75} strokeWidth={width + 1.6 * k} />
              <path
                d={outline.d}
                fill="none"
                stroke={nrcsColor(proj)}
                strokeWidth={width}
                strokeDasharray={`${8 * k} ${4.5 * k}`}
              />
            </g>
          );
        })}

        {showDots &&
          ordered.map(({ st, x, y }) => {
            if (layer === "states" && focusedPostal && st.state !== focusedPostal) return null;
            const row = live.get(st.triplet);
            const dimmed = selectedRegion !== "ALL" && st.region !== selectedRegion;
            const active = hoverId === st.triplet;
            const r = active ? dotR * 1.7 : dotR;
            const proj = projectionByStation.get(st.triplet) ?? null;
            return (
              <g
                key={st.triplet}
                className="cursor-pointer outline-none"
                role="button"
                tabIndex={-1}
                aria-label={`${st.name}: open this season's snowpack chart`}
                onMouseEnter={() => setHover({ kind: "station", station: st })}
                onMouseLeave={() => setHover(null)}
                onClick={() => openStation(st)}
              >
                <circle cx={x} cy={y} r={Math.max(r, 5 * k)} fill="transparent" />
                {zoomedForRings && proj !== null && (
                  <circle cx={x} cy={y} r={r + 2.4 * k} fill="none" stroke={nrcsColor(proj)} strokeWidth={1.35 * k} pointerEvents="none" />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={nrcsColor(row?.pctOfMedian)}
                  fillOpacity={dimmed ? 0.3 : 1}
                  stroke="#1c2a21"
                  strokeWidth={(active ? 1.6 : 0.6) * k}
                  pointerEvents="none"
                />
              </g>
            );
          })}

        {resortPoints.map(({ r, x, y }) => {
          if (layer === "states" && focusedPostal && r.state !== focusedPostal) return null;
          const now = resortNow.get(r.id);
          const active = hover?.kind === "resort" && hover.resort.id === r.id;
          const dimmed = selectedRegion !== "ALL" && r.region !== selectedRegion;
          const size = active ? resortSize * 1.4 : resortSize;
          return (
            <g
              key={`resort-${r.id}`}
              className="cursor-pointer outline-none"
              role="button"
              tabIndex={0}
              aria-label={`${r.name}: nearby snowpack ${formatPct(now?.pctOfMedian)} of median today`}
              onMouseEnter={() => setHover({ kind: "resort", resort: r })}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover({ kind: "resort", resort: r })}
              onBlur={() => setHover(null)}
              onClick={() => openResort(r)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  props.onOpenResort(r);
                }
              }}
            >
              <rect
                x={x - size}
                y={y - size}
                width={size * 2}
                height={size * 2}
                transform={`rotate(45 ${x} ${y})`}
                fill={nrcsColor(now?.pctOfMedian)}
                fillOpacity={dimmed ? 0.3 : 1}
                stroke="#1c2a21"
                strokeWidth={(active ? 1.8 : 0.9) * k}
              />
            </g>
          );
        })}

        {labels.map(({ b, pct, cx, cy }) => {
          const font = 11.5 * k;
          const text = formatPct(pct);
          const w = text.length * font * 0.62 + 6 * k;
          const h = font * 1.35;
          return (
            <g key={`label-${b.huc6}`} transform={`translate(${cx},${cy})`} pointerEvents="none">
              <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={h / 2} fill="#fbf8f0" fillOpacity={0.9} stroke="#1c2a21" strokeOpacity={0.35} strokeWidth={0.5 * k} />
              <text
                y={font * 0.36}
                textAnchor="middle"
                fill="#1c2a21"
                fontSize={font}
                fontWeight={700}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {text}
              </text>
            </g>
          );
        })}

        {layer === "states" &&
          view.w >= MAP_WIDTH * 0.72 &&
          outlines.map((outline) => {
            const region = regions[outline.regionId];
            const { label, dx, dy } = badgeLabel(region?.shortName ?? outline.regionId);
            const regionNow = nowByRegion[outline.regionId] ?? null;
            const proj = projectionByRegion[outline.regionId] ?? null;
            const width = Math.max(label.length * 6.2 + 28, 92);
            const selected = selectedRegion === outline.regionId;
            return (
              <g
                key={`badge-${outline.regionId}`}
                transform={`translate(${outline.labelAt[0] + dx},${outline.labelAt[1] + dy})`}
                pointerEvents="none"
              >
                <rect
                  x={-width / 2}
                  y={-26}
                  width={width}
                  height={50}
                  rx={8}
                  fill={selected ? "#1f5a3d" : "#1c2a21"}
                  fillOpacity={0.92}
                  stroke={selected ? "#84b799" : nrcsColor(proj)}
                  strokeWidth={selected ? 1.6 : 1.4}
                  strokeDasharray={selected ? undefined : "4 2"}
                />
                <text y={-10} textAnchor="middle" fill="#e6dcc7" fontSize={10} fontWeight={600}>
                  {label}
                </text>
                <text y={4} textAnchor="middle" fill="#fbf8f0" fontSize={11} fontWeight={700}>
                  Now {formatPct(regionNow)}
                </text>
                <text y={17} textAnchor="middle" fill="#fdba74" fontSize={10.5} fontWeight={700}>
                  El Niño {formatPct(proj)}
                </text>
              </g>
            );
          })}
      </svg>

      <div className="absolute top-3 left-3 z-10 flex flex-col overflow-hidden rounded-lg border border-slate-300 bg-slate-100/92 shadow-lg">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1 / 1.6)} className="p-1.5 text-slate-900 hover:bg-slate-200 border-b border-slate-200">
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={atFullMap}
          onClick={() => zoomBy(1.6)}
          className="p-1.5 text-slate-900 hover:bg-slate-200 border-b border-slate-200 disabled:opacity-40"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label={layer === "basins" ? "Show the western basins" : "Show the full United States"}
          disabled={atHome && !focusedPostal}
          onClick={() => {
            setFocusedPostal(null);
            applyViewRef.current(homeView, false);
            props.onSelectRegion("ALL");
          }}
          className="p-1.5 text-slate-900 hover:bg-slate-200 disabled:opacity-40"
        >
          <Earth className="w-3.5 h-3.5" />
        </button>
      </div>

      {atHome && (
        <p className="absolute bottom-3 left-3 z-10 max-w-[15rem] rounded-md bg-slate-100/85 px-2 py-1 text-[11px] leading-snug text-slate-700 pointer-events-none">
          {layer === "basins"
            ? "Basin fill and labels are today. Dashed outlines are the El Niño peak projection. Zoom in for sites."
            : "Fill is today. Dashed outline is the El Niño peak projection."}
        </p>
      )}

      {hover?.kind === "basin" && (
        <div className={CARD}>
          <div className="font-semibold text-slate-950 text-sm leading-tight">{hover.basin.name}</div>
          <div className="text-[11px] text-slate-600">
            HUC {hover.basin.huc6}
            {hoveredBasinRegion ? ` · ${regions[hoveredBasinRegion]?.shortName}` : ""} · {hoveredBasinGroup?.reporting ?? 0}{" "}
            {hoveredBasinGroup?.reporting === 1 ? "site" : "sites"} reporting
          </div>
          {hoveredBasinGroup ? (
            <>
              <p className="mt-2 leading-relaxed">
                Basin snowpack is <strong className="text-slate-950">{formatPct(hoveredBasinGroup.pctOfMedian)}</strong> of
                median for this date. The median site holds{" "}
                <strong className="text-slate-950">{inches(hoveredBasinGroup.swe)}</strong> of SWE.
              </p>
              <p className="mt-1.5 leading-relaxed">
                El Niño winters are usually{" "}
                <strong className="text-orange-700">{formatPct(hoveredBasinGroup.elNinoNowPct)}</strong> here by now
                {hoveredBasinRegion ? (
                  <>
                    , and the region&apos;s El Niño peak projection is{" "}
                    <strong className="text-orange-700">{formatPct(projectionByRegion[hoveredBasinRegion])}</strong>
                  </>
                ) : null}
                .
              </p>
              {hoveredBasinGroup.reporting < 3 && (
                <p className="mt-1.5 text-[11px] text-amber-700">Few sites here, so one reading can swing the basin.</p>
              )}
            </>
          ) : (
            <p className="mt-2 leading-relaxed text-slate-600">No SNOTEL sites in this basin.</p>
          )}
        </div>
      )}

      {hover?.kind === "state" && hoveredAssignment && (
        <div className={CARD}>
          <div className="font-semibold text-slate-950 text-sm">{hover.name}</div>
          <div className="text-[11px] text-slate-600">
            {regions[hoveredAssignment.regionId]?.shortName} · {hoveredStateGroup?.reporting ?? 0} sites reporting
          </div>
          <p className="mt-2 leading-relaxed">
            Snowpack is <strong className="text-slate-950">{formatPct(hoveredStateGroup?.pctOfMedian)}</strong> of median
            for this date. The median site holds <strong className="text-slate-950">{inches(hoveredStateGroup?.swe)}</strong>{" "}
            of SWE.
          </p>
          <p className="mt-1.5 leading-relaxed">
            El Niño winters here usually peak at{" "}
            <strong className="text-orange-700">{formatPct(projectionByRegion[hoveredAssignment.regionId])}</strong> of a
            typical peak.
          </p>
        </div>
      )}

      {hover?.kind === "station" && hoveredLive && (
        <div className={CARD}>
          <div className="font-semibold text-slate-950 text-sm leading-tight">{hover.station.name}</div>
          <div className="text-[11px] text-slate-600">
            {hover.station.state} · {Math.round(hover.station.elevation).toLocaleString()} ft · {regions[hover.station.region]?.shortName}
          </div>
          <p className="mt-2 leading-relaxed">
            <strong className="text-slate-950">{inches(hoveredLive.swe)}</strong> SWE on {hoveredLive.observedOn}, against a{" "}
            <strong className="text-slate-950">{inches(hoveredLive.medianSwe)}</strong>{" "}
            {hoveredLive.officialMedian ? "NRCS median" : "historical median"} for this date (
            <strong className="text-slate-950">{formatPct(hoveredLive.pctOfMedian)}</strong>).
          </p>
          <p className="mt-1.5 leading-relaxed">
            El Niño winters at this site are usually{" "}
            <strong className="text-orange-700">{formatPct(hoveredLive.elNinoNowPct)}</strong> of median by now, and its El
            Niño peak projection is{" "}
            <strong className="text-orange-700">{formatPct(projectionByStation.get(hover.station.triplet))}</strong>.
          </p>
          <p className="mt-1.5 text-[11px] font-medium text-pine-700">Click for this season&apos;s SWE and snow depth.</p>
        </div>
      )}

      {hover?.kind === "resort" && (
        <div className={CARD}>
          <div className="font-semibold text-slate-950 text-sm leading-tight">{hover.resort.name}</div>
          <div className="text-[11px] text-slate-600">
            {hover.resort.state}
            {hover.resort.region ? ` · ${regions[hover.resort.region]?.shortName}` : ""} · base{" "}
            {Math.round(hover.resort.baseM * 3.28084).toLocaleString()} ft · summit{" "}
            {Math.round(hover.resort.summitM * 3.28084).toLocaleString()} ft
          </div>
          {hoveredResortNow && hoveredResortNow.sites.length > 0 ? (
            <>
              <p className="mt-2 leading-relaxed">
                Nearby SNOTEL snowpack is{" "}
                <strong className="text-slate-950">{formatPct(hoveredResortNow.pctOfMedian)}</strong> of median for this
                date.
              </p>
              <ul className="mt-1.5 space-y-1">
                {hoveredResortNow.sites.map(({ station, distanceKm, elevGapFt }) => {
                  const row = live.get(station.triplet);
                  return (
                    <li key={station.triplet} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate">
                        {station.name}{" "}
                        <span className="text-slate-500">
                          {distanceKm} km · {elevGapFt >= 0 ? "+" : "−"}
                          {Math.abs(elevGapFt).toLocaleString()} ft vs base
                        </span>
                      </span>
                      <span className="font-mono font-semibold shrink-0">
                        {row ? `${inches(row.swe)} · ${formatPct(row.pctOfMedian)}` : "no reading"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="mt-2 leading-relaxed text-slate-600">No SNOTEL site within 55 km of this resort.</p>
          )}
          <p className="mt-1.5 text-[11px] font-medium text-pine-700">Click for the resort&apos;s details.</p>
        </div>
      )}
    </div>
  );
}
