# Find the Snow — Snowpack & ENSO in the US (SNOTEL) and Japan (JMA)

Two dashboards behind top-level tabs:

- **United States (SNOTEL)**: **942 snow-monitoring USDA NRCS SNOTEL (`SNTL` / `SNTLT`) stations** across Western North America and Alaska against **NOAA CPC Oceanic Niño Index (`ONI`)** El Niño, La Niña and Neutral winters, **Water Year 1961 through 2026** (default view: since 1981).
- **Japan (JMA)**: season snowfall for 8 JMA climate regions and 40 WMO stations across El Niño, La Niña and Neutral winters (1953/54–2024/25), from `src/data/jma-enso-snowfall-data.json`.

## US view

- **Plain-language summary first**: which regions do best and worst in each ENSO phase, updated with every filter, with low-confidence flags when a phase has fewer than 5 winters in the selected years.
- **US map front and center**: states are shaded with their SNOTEL region's typical peak snowpack (% of median) for the selected phase; click a region to focus the regional charts. Built from the bundled `us-atlas` TopoJSON with `d3-geo` (Albers USA projection, Alaska inset); no tile servers or API keys.
- **Year-range filter**: dual slider plus presets (All years, Since 1981 (default), Since 1991, Last 20 winters). Map colors, regional medians, % of median, temperatures, storm days, elevation bands and takeaways are recomputed client-side from per-year data.
- **Show SNOTEL sites** (off by default): plots every site on the map and lists them; click a site to open its historical popup with live daily snowfall telemetry via `/api/snotel-daily`.
- **Show ski resorts** (off by default): diamond markers for western US downhill resorts, colored by season **snowfall** (not SWE) from nearby NOAA GHCN-Daily stations, with a SNOTEL snow-depth-gain fallback where needed. The region deep dive lists the region's top resorts for the selected phase, as in the Japan view.
- **Progressive disclosure**: secondary charts, the elevation-band comparison, the glossary (SWE, snowfall vs. SWE, ONI, % of median, elevation band, ...) and method notes are collapsed by default.

## 2026/27 El Niño tracker

The top of the US view, above the historical analysis.

- **Live snowpack**: `/api/snotel-current` serves the latest daily SWE and NRCS's daily median for every SNOTEL site from the AWDB REST API (see daily snapshots below).
- **Basin map**: 6-digit HUC basins colored by the NRCS basin index (total SWE today over total median SWE across the basin's sites) on the NRCS iMap color scale, with % labels. A Basins/States switch is above the map. Click a basin to zoom in and see its sites.
- **El Niño overlay**: dashed region outlines (and rings on zoomed sites) show the historical El Niño peak snowpack projection from the US view; the ranking and seasonal chart compare today with where El Niño winters usually sit on this date.
- **Site season view**: click any SNOTEL site (on the tracker map, the historical map or a resort's popup) and its popup opens on "This Season vs. Median". `/api/snotel-station-season` returns this water year's daily SWE and snow depth with daily normals: NRCS's published SWE median through today, and the site's own 1991–2020 daily median and 10th–90th percentile range for the rest of the season and for snow depth (NRCS publishes no depth median). Depth normals fall back to every winter since 1991 when fewer than 10 winters in 1991–2020 qualify. The popup shows today's % of median, where today ranks among those winters, progress toward NRCS's median peak, the last 7 days, and a typical El Niño line. Each site's normals are cached for a week and its season-to-date readings for about 30 minutes.
- **Ski resorts**: the "Ski resorts" switch adds the western resorts to the tracker map, colored by today's snowpack at their nearest SNOTEL sites (up to 3 within 25 km, or the nearest within 55 km), with a ranked list below the map. A resort's popup lists those sites with today's readings and links to each site's season view.

The top of the Japan view has the same idea for snowfall at the 40 JMA stations.

- **Live season snowfall**: `/api/jma-current` reads JMA's etrn daily pages (`daily_s1.php`) for each station and month since November 1 and returns daily new snowfall and deepest snow. Finished months are cached for days and the current month for about 30 minutes. JMA posts each day once it is complete in Japan time.
- **% of normal so far** (Japan): season-to-date snowfall over JMA's 1991–2020 monthly normals, prorated to the latest day. Regions sum their stations; Japan is the median of regions far enough into their season (5 cm of normal per station). Each region's ranking bar carries the historical El Niño season projection, and a running-total chart compares this season with the normal and a typical El Niño winter.

### Daily snapshots

A Vercel Cron job (`vercel.ts`) calls `/api/cron/daily-snapshot` at 18:00 UTC (10 AM Pacific, 3 AM Japan). It fetches SNOTEL and JMA fresh and writes each to a private Vercel Blob store twice: `snapshots/latest/<name>.json` and a dated copy at `snapshots/daily/YYYY-MM-DD/<name>.json` (`snotel-current` and `jma-current`, about 60–80 KB a day together). `/api/snotel-current` and `/api/jma-current` serve the latest snapshot while it is under 30 hours old. Otherwise they fetch live through `use cache` (about 30 minutes for SNOTEL and the current JMA month), and if that fails they fall back to the stale snapshot. Without a Blob store, as in local dev by default, they always fetch live.

One-time setup:

1. Install the CLI and link the project: `npm i -g vercel`, then `vercel link`.
2. Create a private Blob store and connect it to the project: `vercel blob create-store where-should-i-ski-snapshots --access private` (or Storage → Create → Blob in the dashboard, with private access). Connecting it adds the Blob credentials to the project's environment.
3. Add a cron secret for every environment: `vercel env add CRON_SECRET` with a long random value (`openssl rand -hex 32`). Vercel sends it as `Authorization: Bearer <secret>` and the route rejects anything else.
4. Deploy to production. Crons only run on production deployments; check Settings → Cron Jobs, where **Run** triggers it on demand.
5. Optional, to use snapshots locally: `vercel env pull .env.development.local` (Next loads it in dev and it leaves `.env.local` alone), restart `npm run dev`, then `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:4317/api/cron/daily-snapshot`.

On the Hobby plan Vercel runs a cron at most once a day and only guarantees it within the scheduled hour, which this schedule allows for.

## Japan view

- **Same layout as the US view**: plain-language summary, ENSO phase toggle and year-range filter, a regional map with a ranking beside it, then a deep dive for one region (monthly snowfall, winter-by-winter history, snow days and big storms, stations).
- **Japan map**: JMA forecast areas are shaded with their region's median season snowfall as % of typical for the selected phase, using the same color scale as the US map. Region badges sit over the Sea of Japan and Pacific with leader lines; click a badge, region or station to open that region's details. Rendered with `d3-geo` from the bundled `src/data/japan-forecast-areas.topo.json`.
- **Show ski resorts**: diamond markers for Japanese resorts, colored by cold-season snowfall at the nearest JMA AMeDAS stations.
- **Year-range filter**: region percentages, monthly profiles, storm days and temperatures are recomputed client-side from the per-winter regional records. Station tables and hover cards use all winters.

## Data

- `scripts/build_basin_map.sh`: downloads USGS Watershed Boundary Dataset HUC6 basins for the hydrologic regions with SNOTEL sites, clips them to the US outline and simplifies them with `mapshaper` into `public/data/snotel-basins.topo.json` (about 310 KB). Sites join to basins on the first six digits of their HUC.
- `scripts/build_japan_map.sh`: downloads JMA's forecast-area GIS data, drops distant island groups and simplifies it with `mapshaper` into `src/data/japan-forecast-areas.topo.json` (about 125 KB). `src/lib/japan/map.ts` assigns each area to one of the eight regions.
- `scripts/ingest_snotel_enso.py`: full ingest of station metadata, per-station water-year histories, ENSO classification and 28 benchmark daily storm records into `public/data/` (about 4 minutes).
- `scripts/build_monthly_by_year.py`: per-water-year monthly regional site averages (SWE, snow depth, temperature) by region and elevation band, written to `public/data/snotel-monthly-by-year.json`, so the seasonal curves can be rebuilt for any year range (about 2 minutes). It reads `snotel-stations.json`, so run it after the ingest:

```bash
python3 scripts/ingest_snotel_enso.py
python3 scripts/build_monthly_by_year.py
```

How the SNOTEL data is read:

- AWDB `MONTHLY` snowpack values (SWE, snow depth) are end-of-month readings; temperatures are monthly means. Peak SWE is the highest end-of-month reading, and the April 1 SWE column is the end-of-March reading.
- A site's winter counts only when every month-end from December through April is present. That drops partial install years and the one-to-three spring snow surveys AWDB attaches to many sites before about 1980.
- Daily storm metrics (snowfall days, max 24h snow, sub-freezing days) are left blank for winters when that sensor reported on fewer than 80% of days, so winters before a site's snow depth sensor was installed don't count as zero. Daily changes are only taken between consecutive days.
- Temperatures for a water year are dropped when the sensor sat at exactly 32 °F for 3+ months (or over 30% of days); this flatline affects about 280 site-winters, mostly 1979–1991.
- A region's value for a winter needs at least 3 reporting sites.
- `scripts/ingest_us_snowfall.py`: NOAA GHCN-Daily season snowfall for stations near western US resorts, plus SNOTEL snow-depth-gain fallback → `public/data/us-snowfall.json`.
- `scripts/ingest_amedas_snow.py`: JMA AMeDAS cold-season (寒候年) snowfall for stations near Japanese resorts → `public/data/amedas-snow.json`.
- `scripts/build_resorts.py`: OpenSkiData resort registry matched to snowfall stations → `public/data/resorts-us.json` and `public/data/resorts-japan.json`. Refresh once per season:

```bash
python3 scripts/ingest_us_snowfall.py
python3 scripts/ingest_amedas_snow.py
python3 scripts/build_resorts.py
```

Resort list attribution: Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn.

## Running Locally

```bash
npm install
npm run dev -- --port 4317
```

Open `http://127.0.0.1:4317` in your browser.

## Analytics

PostHog (`posthog-js`) is initialized in `src/instrumentation-client.ts` when `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` is set (see `.env.local`); without a token, nothing is sent. `NEXT_PUBLIC_POSTHOG_KEY` is still accepted. Set `NEXT_PUBLIC_POSTHOG_REGION` to `eu` for an EU-hosted project. Events go through the `/ingest` rewrites in `next.config.ts` unless `NEXT_PUBLIC_POSTHOG_HOST` points somewhere else. On Vercel, add the variables to the project's environment and redeploy, since `NEXT_PUBLIC_` values are inlined at build time.
