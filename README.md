# VCT - Vice City Transit

**Live:** https://vicecity.moosequest.app

VCT is a free, unofficial trip planner and transit map for Vice City in
Grand Theft Auto VI. Pick where you are and where you want to go and VCT
finds a way there using only public transit: Metro Bus, the Central Line
train, the Metro Mule people mover, the Dalton Island ferry, Amloco
intercity rail and the regional bus loops. It works like a real transit
app, as a reference guide: it cannot see your game or your position.

![VCT share card](public/og.png)

## Features

- **Directions** between any place, neighborhood, stop or dropped pin, with
  up to five alternatives (fastest, fewer transfers, less walking), step by
  step legs, fares and skip prices. Trips mix bus, train, Metro Mule, ferry
  and regional services when one is not enough, with a short walk between
  stations. Walking goes around open water, never across it.
- **Game clock**: pick the time on your HUD (24-hour); VCT keeps it ticking at game
  speed (6 real seconds per in-game minute) and shows arrival times.
- **Stop ETAs**: enter the "next bus at 14:10" the game shows at a stop and
  the planner uses it.
- **Lines and stops**: strip maps for every line in both directions,
  transfers, departures and nearby places.
- **All of Leonida**, traced from the official map Rockstar Games released:
  the coast and islands, lakes, beaches, countryside and built-up land, and
  every road, interstates to side streets. The bus routes follow its streets.
- **Map styles**: standard (Google Maps-like), in-game poster, night, game
  map (our own take on a video game pause map: textured ground, sandy
  coasts, deep water), and the official map itself, as Rockstar released it,
  with the lines, stops and places on top.
  On holidays the water and the top bar dress up (snowflakes in December,
  hearts on Valentine's Day, bats at Halloween and so on); add
  `?holiday=halloween` to the address to preview a theme, or `?holiday=none`
  to see the plain map.
- **Printable PDF maps** for every line and the whole system, in the style
  of the in-game bus-stop posters.
- **Crowd-sourced timetables**: riders report ETAs at stops; reports are
  saved on device, sent anonymously, and can be filed on GitHub or by email.
- **Offline**: installable PWA; the app and any PDFs you opened keep working
  without a connection.

## The data, honestly

| What | Source | Confidence |
|---|---|---|
| 11 Metro Bus routes (1050, 1024, 1032, 1029, 69, 420, 1071, 1618, A55, LC, N02) | Hand-traced from the in-game "Vice-Dale County Transit System" poster | Route shapes good; scale checked against game-world coordinates |
| 301 stops | Placed along routes at poster timepoints, crossings and ~230 m spacing | Positions approximate; most names are placeholders ("Balsero - C") until confirmed |
| Central Line, Mule City Line, Mule Airport Line, ferry, Amloco, State Loop, Keys Loop | Community reports | Station names reported; positions and order reconstructed |
| Frequencies | Estimates | Unknown until riders report ETAs |
| The map: land, water, beaches, green and built-up land, roads | Traced from the official Leonida map (Rockstar Games) | Shapes close; side streets have gaps where labels were printed |
| 452 in-game places (shops, garages, safehouses, banks, races and more) across Leonida | Open GTA 6 Map and gtadb.org community maps, CC BY 4.0, fitted onto the official map | Within a block or two; chapter unlocks from community guides |
| Bay and ocean names, parks, marinas, bridge names, lifeguard towers | gtadb.org community map, CC BY 4.0, fitted onto the official map | Within a block or two |
| 17 towns, regional stations and stops, counties, lakes, mountains, rivers, keys | Open GTA 6 Map and gtadb.org, CC BY 4.0 | Positions within a block or two |
| Deeper water, surf | Worked out from the traced coastline | Follows the official map |

See [DATA.md](DATA.md) for every source, the scale calibration and how to
correct things.

## Development

Requirements: Node 20+ (22 recommended). Playwright's Chromium is needed
only for PDF and image generation.

```bash
npm ci
npm run dev          # http://localhost:5173
npm test             # planner and data tests (Vitest)
npm run build        # data + typecheck + production build into dist/
npm run pdfs         # PDF line maps into public/maps/ (needs Playwright Chromium)
npm run social       # icons, share card and campaign graphics
npm run test:e2e     # browser smoke test against a built preview
npm run pois         # re-import in-game places (downloads the pinned datasets)
npm run features     # re-import map features: bay names, parks, marinas, bridges
npm run region       # re-import Leonida: regional stops, towns, counties, natural features
```

Two Python scripts work from Rockstar's official map image (downloaded and
checked against its SHA-256); the site build needs neither unless you want
the Official map style locally:

```bash
pip install -r scripts/requirements-trace.txt
python3 scripts/trace-official.py           # retrace the map -> data/official/basemap.json
pip install -r scripts/requirements-tiles.txt
python3 scripts/build-official-tiles.py     # the Official map style's tiles -> public/tiles/official/
```

Project layout:

```
data/                 editable sources: bus routes, rail/ferry/regional lines, districts, places
data/official/        the traced official map (basemap.json) and how everything is fitted onto it (georef.json)
scripts/build-data.mjs  fits the sources onto the official map, places stops, shares transfers, names stops,
                      cuts the map into tiles -> src/generated/network.json, public/basemap/
scripts/official.mjs  game-world and poster positions to map units on the official map
scripts/roadmatch.mjs  fits the bus routes onto the official map's roads
src/lib/planner.ts    headway-based multimodal router (Dijkstra over stop/ride graph)
scripts/import-pois.mjs  imports in-game places from the community maps -> data/pois/pois.json
scripts/import-features.mjs  imports bay names, parks, marinas, bridges -> data/pois/features.json
scripts/import-region.mjs  imports Leonida's towns, stations and names -> data/region/region.json
scripts/trace-official.py  traces the official map -> data/official/basemap.json
scripts/build-official-tiles.py  cuts the official map into tiles for its map style
src/map/MapView.tsx   Leaflet map with a flat coordinate system (1 unit = ~6.4 m)
src/map/basemap.ts    draws the traced map: a whole-state copy far out, tiles close in
src/ui/               Preact views
src/shared/           geometry and poster SVG renderer shared by the app and scripts
tools/trace/          the image-processing scripts used to trace the poster
docs/                 deployment, analytics, marketing campaign
```

## Deploying

Pushes to `main` build and deploy to Cloudflare Pages through GitHub
Actions. Tags `v*` publish a GitHub Release with the PDF maps attached.
See [docs/DEPLOY.md](docs/DEPLOY.md).

## Contributing

Corrections from people playing the game are the most valuable
contribution: stop names, ETAs, station positions. See
[CONTRIBUTING.md](CONTRIBUTING.md). By participating you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Support

Questions, corrections and requests: **support@moosequest.net**.
Security issues: see [SECURITY.md](SECURITY.md).

## License and notices

Code: [MIT](LICENSE). Data and maps: [CC BY 4.0](LICENSE-DATA.md).
Unofficial fan project, not affiliated with Rockstar Games or Take-Two
Interactive. Trademark, telemetry and attribution notices: [NOTICE.md](NOTICE.md).
Privacy: [PRIVACY.md](PRIVACY.md).
