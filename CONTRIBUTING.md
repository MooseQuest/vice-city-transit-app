# Contributing to VCT

Thanks for helping. VCT is only as good as what players observe in game,
so field reports matter as much as code.

## Ways to help (no coding)

1. **Report ETAs.** At a stop in game, note the time on your HUD and the
   "next bus is estimated to arrive at" time. Log it in the app under
   *Report*. With enough reports we can publish real frequencies.
2. **Fix stop names.** Most stops have placeholder names like
   "Balsero - C". Open the stop in the app and use *tell us*, or file a
   [data correction](https://github.com/MooseQuest/vice-city-transit-app/issues/new?template=data-correction.yml).
3. **Confirm stations.** Train, Metro Mule, ferry and regional services are
   reconstructed from community reports. If a station is in the wrong place
   or order, say so.
4. **Email** support@moosequest.net if GitHub is not your thing.

Please never include personal information in reports.

## Data changes

All data lives in [`data/`](data/) as JSON in "poster units"
(x grows east, y grows south, about 7 m per unit; the map spans
840 x 1020 units).

| File | What |
|---|---|
| `data/lines/bus.json` | Bus routes: `path` (polyline), `timepoints`, and `namedStops` (community stop names pinned to positions) |
| `data/lines/rail-ferry-regional.json` | Other services with explicit `stations` |
| `data/districts.json` | Neighborhood labels |
| `data/places.json` | Points of interest |
| `data/pois/overrides.json` | Corrections to the in-game places imported from the community maps (`npm run pois`; `data/pois/pois.json` is generated) |
| `data/basemap.*.json` | Coastline, bridges, airport, ocean |

After editing, run `npm run data && npm test` and check the result with
`npm run dev`. Say where your information comes from in the pull request
(your own observation, a screenshot you took, a guide). Do not submit game
files, extracted assets, or screenshots you do not own.

## Code changes

1. Fork, then branch from `main`.
2. `npm ci`, make the change, keep `npm run typecheck`, `npm test` and
   `npm run build` green.
3. Keep the UI in plain en_US English, accessible (labels, keyboard,
   contrast) and free of emoji.
4. Do not add inline scripts or styles: the Content Security Policy blocks
   them. Set dynamic colors through CSSOM (`el.style.setProperty`).
5. Do not add new third-party network calls or trackers. Telemetry goes
   through `src/lib/analytics.ts`; document any new event in
   [docs/ANALYTICS.md](docs/ANALYTICS.md).
6. Open a pull request using the template.

Holiday themes: the dates are in `src/lib/holiday.ts`, the water motifs in
`src/map/holiday.ts`, their colors in the "holiday themes" part of
`src/styles.css`, and the top bar garlands in `src/assets/holiday/`. Add
`?holiday=<name>` to the address to look at one on any day.

## Licensing of contributions

By contributing you agree that your code is licensed under the MIT
License and your data contributions under CC BY 4.0, the same terms as
the project (inbound = outbound).

## Conduct

Be kind. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
