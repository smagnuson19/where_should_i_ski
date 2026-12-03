#!/usr/bin/env bash
# Builds public/data/snotel-basins.topo.json for the El Niño tracker's basin map.
#
# Source: USGS Watershed Boundary Dataset (public domain), 6-digit hydrologic units (HUC6),
# from https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/3. Only the hydrologic
# regions that hold SNOTEL sites are kept, clipped to the US outline from us-atlas so basins
# that drain from Canada stop at the border. Each feature keeps its `huc6` code and `name`;
# SNOTEL sites join on the first six digits of their 12-digit HUC.
# Requires curl, python3 and npx (mapshaper is fetched on demand).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/public/data/snotel-basins.topo.json"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

WBD="https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/3/query"
# The service returns 502 for Alaska at fine tolerances, so each region falls back to coarser geometry.
for region in 09 10 11 13 14 15 16 17 18 19; do
  fetched=""
  for offset in 0.004 0.01 0.02; do
    if curl -sS --fail -G "$WBD" \
      --data-urlencode "where=huc6 LIKE '${region}%'" \
      --data-urlencode "outFields=huc6,name" \
      --data-urlencode "returnGeometry=true" \
      --data-urlencode "outSR=4326" \
      --data-urlencode "maxAllowableOffset=$offset" \
      --data-urlencode "f=geojson" \
      -o "$WORK/huc$region.json" 2>/dev/null; then
      fetched=1
      break
    fi
  done
  [ -n "$fetched" ] || { echo "Could not download HUC region $region" >&2; exit 1; }
done

python3 - "$WORK" <<'EOF'
import glob, json, sys
work = sys.argv[1]
features = []
for path in sorted(glob.glob(f"{work}/huc*.json")):
    with open(path) as f:
        data = json.load(f)
    if "error" in data:
        raise SystemExit(f"{path}: {data['error']}")
    for feat in data["features"]:
        props = feat.get("properties") or {}
        if feat.get("geometry") and props.get("huc6"):
            feat["properties"] = {"huc6": props["huc6"], "name": props.get("name") or props["huc6"]}
            features.append(feat)
with open(f"{work}/basins.json", "w") as f:
    json.dump({"type": "FeatureCollection", "features": features}, f)
print(f"{len(features)} HUC6 basins")
EOF

npx -y mapshaper@0.6 -i "$WORK/basins.json" \
  -clip "$ROOT/node_modules/us-atlas/nation-10m.json" \
  -filter-islands min-area=30km2 \
  -simplify 4% keep-shapes \
  -rename-layers basins \
  -o format=topojson quantization=12000 "$OUT"

echo "Wrote $OUT"
