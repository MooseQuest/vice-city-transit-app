# Data sources and method

Everything in VCT comes from in-game observation or from the player
community. VCT extracts nothing from game files itself. This page records
where each piece came from and how sure we are, so corrections are easy.

## Coordinate system and scale

Everything is drawn in **map units on the official Leonida map** that
Rockstar Games released on November 19, 2026: one unit is 5.1 pixels of the
11,738 x 16,384 px HD copy, and pixel (6438, 6175) is unit (0, 0), which puts
the middle of Vice City where the transit poster had it. x grows east, y
grows south. One unit is about **6.4 m**: fitting the community maps'
game-world coordinates (metres) onto the official map gives 6.2 m per unit
east-west and 6.5 m north-south (`metersPerUnit` in
`data/official/georef.json`, used as `SCALE_M_PER_UNIT` by
`scripts/build-data.mjs`; a data test keeps it within 10% of the fit).

Until version 1.5.0 the frame was the transit poster itself, in "poster
units" of about 7 m. The hand-traced sources in `data/` (bus routes, rail
and ferry lines, districts, curated places, named roads) are still in poster
units, so they can be checked against the poster; `npm run data` fits them
onto the official map (see [The official map](#the-official-map)). Before
1.1.0 VCT used 14.5 m per unit, calibrated against route lengths published
by the community (69: 9.2 km, 1029: 16.4 km, N02: 18.8 km); those figures
are about twice what the game coordinates give, so they are kept in the
route files as `reportedLengthKm` for reference only.

## The official map

The map is traced from Rockstar's official Leonida map, the image the
community map sites use (the HD copy at assets.leonidaverse.com, pinned by
SHA-256 in `scripts/trace-official.py` and `data/official/georef.json`).

**Tracing** (`scripts/trace-official.py`, Python; `npm` never needs it):

- Every pixel of the half-size image is sorted into one of 16 colours
  found by k-means (sea, deep and shallow water, three greens, built-up
  greys, roads, sand, and the black and cream of the printed labels).
- The printed labels, route shields and the light grid are found (labels
  and shields are outlined in black; the grid is regular) and filled in
  from what is around them. The legend, compass, state seal and title,
  printed on the sea, become sea.
- Land and water, shallows, sand, green and built-up land become polygons
  (lakes as holes), smoothed and simplified to about a quarter of a unit.
- Roads are the light lines (bright, or brighter than what is either side of
  them), thinned to centre lines, joined across the small gaps labels and
  the grid leave, smoothed, and sorted by width and colour into
  interstates (white and wide), main roads and side streets. The metro
  lines are printed over the streets they run along, so they are painted
  out from what is either side first.
- A street that runs into a printed label ("VICE CITY", "DOWNTOWN" and the
  rest hide whole blocks) carries on straight under it to the street that
  lines up at its far side: a street end pointing back, a street that
  carries straight on, or (across a short gap) a cross street just beyond.
  Directions are turned onto the local street grid, so only streets that
  run with the grid are carried across, and interstates never are. A
  street hidden by a label from end to end, with nothing lining up either
  side, cannot be recovered.
- Railways are the thin dark red double lines, found by color. The track
  is lost wherever a label, a road or the grid is printed over it, where it
  goes into a tunnel (the Lummox hills), and where two tracks part at a
  shallow switch, and the dark edge of a shore passes for rail here and
  there. So short pieces that keep to the water's edge are dropped; each
  loose end is joined to the end that lines up with it across the gap
  (closely lined up for a tunnel; allowed to bend, or to turn a corner,
  under a label or a road, where the join is drawn as a smooth curve), else
  to a line close ahead of it (a branch); two long pieces that run side by
  side (the airport link through Vice City Central) are joined where they
  come closest; and pieces still on their own, too short to be a railway,
  are dropped. The result is one network of about 14,000 units (90 km)
  with every Amloco station on it. On Rockstar's map the northern loop is
  not closed east of Moreau, so trains between Grayson and Millport run by
  Manifest Canyon.
- The result, in map units, is `data/official/basemap.json`. Rerunning the
  script on the same image gives the same file.

**Fitting the rest onto it** (`scripts/official.mjs`):

- **Game-world positions** (the community datasets) go through an affine
  fit: 6,035 places fitted onto the official map's land and 307 bus stops
  onto its roads. 92% of the places land on land; the median bus stop is
  about one unit from a road.
- **Poster positions** go through a smoothing thin-plate spline fitted to
  the 289 control points in `data/pois/control-points.json`, from each row's
  poster position to the affine fit of its game position. Stations count
  most, district centres and bus stops less. The median control point is
  4.3 units from where the fit puts it.
- **Bus routes** then follow the official map's roads
  (`scripts/roadmatch.mjs`): hidden Markov map matching picks, for points
  along the fitted route, the run of road that follows it most closely,
  with side streets counted double and sharp turns penalized, as buses keep
  to the main roads. About 81% to 90% of each route runs on traced road;
  the rest keeps the fitted line. The Metro Train, Metro Mule and ferry
  keep the fitted line; Amloco runs along the railway (see "Leonida beyond
  Vice City").
- **Stops, district centres and places** stand on walkable ground: a stop
  that lands on the water or on a scrap of rock moves to the nearest
  sizeable piece of land, and a regional bus stop onto the nearest road a
  rider could walk to from it.

**Drawing it:** `npm run data` cuts the trace into 256-unit tiles and a
simplified copy of the whole state (`public/basemap/`, made by every
build, not committed). The map draws the copy far out and loads tiles for
the part in view close in.

**The Official map style** shows Rockstar's map itself, as tiles that
`scripts/build-official-tiles.py` cuts from the same image for every
build (they are not committed), credited to Rockstar Games on the map.

## Bus routes (from the poster)

The 11 Metro Bus routes and their colors are taken from the bus-stop
poster and route sign:

| Line | Termini | Notes |
|---|---|---|
| 1050 | Balsero - Washington Beach | Via the Rialto Causeway |
| 1024 | Salton - Decor District | |
| 1032 | Balsero - Southside | Spelled "BASLERO - SOUTHSIDE" on the in-game route sign |
| 1029 | Southside - Washington Beach | Longest bus route |
| 69 | Salton - Port Vice City | |
| 420 | Rockridge - Peacock Bay | |
| 1071 | Rockridge - Gloriana Key | Via Catalan Key |
| 1618 | Decor District - Washington Beach | Drawn as a loop around the bay |
| A55 | Downtown - Balsero | |
| LC | Crosstown - Little Cuba | |
| N02 | VCIA - Washington Beach | Poster marks it as connecting with the Metro Train Line and serving the airport |

Route shapes were traced by hand from two screenshots of the poster,
aligned with a SIFT homography. Tracing scripts are in
[`tools/trace/`](tools/trace/); the screenshots are not redistributed.
The map draws each route along the official map's roads where they follow
it (see [The official map](#the-official-map)).

## Stops

Stops are generated by `scripts/build-data.mjs`:

1. Community-reported stop names are pinned first (see `namedStops`).
2. Square "timepoint" markers on the poster and route termini become stops.
3. A stop is added wherever two routes cross.
4. Gaps are filled at about 230 m spacing.
5. Stops within about 30 m of another route's path are shared, which is what
   makes transfers possible.

The game names stops after streets ("NE 1st St - B"). Where we do not know
the name yet, stops are called "<Neighborhood> - <Letter>" and marked
*name unverified* in the app.

## Other services (community reported)

| Service | What we know | What we guessed |
|---|---|---|
| Central Line (Metro Train) | Station names: Vice Civic Center, Vice City Airport Central, Manatees Stadium, Tequesta, Downtown, Crosstown, Peacock Bay; parodies Metrorail | Order and positions |
| Mule City Line (Metro Mule) | Downtown people mover; stations Vice Civic Center, Downtown, Courthouse, Shoreline Park, Vice City Arts Center, Downtown North, Catalan Blvd, Tequesta | Order and positions; fare |
| Mule Airport Line | Two stops: Vice City Airport Central, Vice City Airport Village | Positions |
| Dalton Island Ferry | Waxman Island to Dalton Island, $50; Dalton has no road access | Terminal positions, frequency |
| Amloco | Vice City Central, Breakwater Quarry, Capri, Port Gellhorn, Draper Island, Grayson, Millport, Ambrosia, Waning Sands | Travel times |
| State Loop | Vice City, Grassrivers, Port Gellhorn, Ambrosia; about 45 km | Stop positions, times |
| Keys Loop | Vice City, Salton, Hamlet (Palmetto Ave), Key Lento, Southwind; 32.4 km | Stop positions, times |
| Dashound | The Whiffler Dashound coach exists in game ("Long-distance coach used for cheap cross-country journeys") | No depot, route or stop list has been published. If the State and Keys loops turn out to be Dashound services they will be relabeled; if Dashound has its own routes, they will be added as soon as someone records them |

"Monorail" in VCT means the Metro Mule (the Metromover parody): the Mule
City Line and the Mule Airport Line. No other monorail has been reported.

## Fares, timing and skips

- $3 is charged when you sit down; ferry $50 (community reports).
- Rides can be skipped from your seat for $3, $9 or $15 depending on
  distance. VCT's distance thresholds (3 km, 8 km) are estimates.
- 6 real seconds per in-game minute (community timing; GTA V was 2 s).
- Frequencies are placeholders: buses every ~90, Central Line ~60,
  Metro Mule ~30, ferry ~120 in-game minutes. Rider ETA reports will
  replace these.
- Buses can run late; in-game ETAs have been seen to slip.

## Places

The curated points of interest in `data/places.json` (airport, stadiums,
hospitals and so on) and their neighborhoods come from community guides.
Positions are approximate and marked as such in the app.

## In-game places

Shops, garages, safehouses, jobs and activities (`data/pois/pois.json`)
are imported by `scripts/import-pois.mjs` (`npm run pois`) from two
community map datasets, both CC BY 4.0:

| Source | What we take | Pinned version |
|---|---|---|
| [Open GTA 6 Map](https://github.com/fbritoferreira/gta6) (fbritoferreira and contributors) | Name, type and position of shops, garages, safehouses, banks, races and similar; the chapter and edition notes its contributors wrote | `public/data/locations.json` at `7b56ff30c9e03cff854d1859d23334f6ce675671` |
| [gtadb.org](https://map.gtadb.org) GTA VI Landmarks (gtadb.org and all contributors) | Name and position of tagged places Open GTA 6 Map does not have | `map/data/6/landmarks.json` at `d9a123218243bbad5d963015d9d6d5a231fe5761` |

The script checks each file's SHA-256 before using it. It keeps names,
types and positions only; descriptions are not copied. Collectibles,
food, ATMs, stunt jumps and other things that are not trip destinations
are left out.

Provenance, so you can judge for yourself: gtadb.org says some of its
positions draw on the 2022 and 2026 leaks, which it uses under a fair-use
claim, and Open GTA 6 Map syncs from sources it does not list and takes
its place list from gtadb. VCT uses the published datasets under their
license and does not touch game files.

**Positions.** Both datasets use game-world metres. A smoothing
thin-plate spline maps them onto the poster, fitted to the control points
in `data/pois/control-points.json`: 8 stations matched by name in both
(weight 1), 26 district centres (weight 0.25) and 255 Open GTA 6 Map bus
stops matched to the nearest point on a traced bus route by iterative
closest point (weight 0.15), smoothing 10. Matched stations land about 35
units (roughly 250 m) from their poster spots and bus stops a median 5
units from their route; the poster is a schematic, so treat a pin as
"on this block or the next". Points that land in the water move to the
nearest land within 12 units, or are dropped. Places of the same type at
the same spot become one pin (for example two arcade cabinets in one bar).

**Chapters.** The whole map is open from Chapter 1; chapters unlock
activities. Each place gets the earliest chapter it is useful in. Where
the community wrote a note ("Chapter 3 onward", "Unlocked in the final
chapter") that is used; otherwise the category default below, choosing
the later chapter when guides disagree:

| Chapter | Categories |
|---|---|
| 1 | Clothing, gun stores, mod shops, Pay 'n' Spray, salons, tattoo parlors, gyms, shooting ranges, golf, pool, arcade games, nightclubs, strip clubs, landmarks, side missions without a note |
| 2 | Gang hideouts (raids open after "Slam Dunk") |
| 3 | Garages in Vice City, banks and payday loan stores (the dye pack jammer), Smash 'n' Grab stores, fences, street races |
| 4 to 5 | Only where a note says so (Y Hotel suite, Pegassi Residences, the final-chapter meth lab) |

Safehouses replace each other, so each is marked for the chapters it is
home: Bayside Apartments (Chapter 3), Y Hotel room 701 (Chapter 4),
Pegassi Residences (Chapter 5 on). **Edition**: places Open GTA 6 Map
marks as Ultimate Edition only (and Rideout Customs, Stock 305, Electric
Fang Tattoo, Sara's Unisex Salon, One-Eyed Willie's, Goodtime Gear and the
PTT Youngin$ compound by name) are badged and faded for Standard Edition
players.

**Corrections** go in `data/pois/overrides.json` (`hide` an id, or `fix`
its name, category, position, chapter or edition, with a reason), then
`npm run pois && npm run data`. The current overrides drop a duplicate
garage, the GTA+ membership garage, a rooftop pickup listed as golf, and
the seven courses inside the Griffin Shooting Range.

## Leonida beyond Vice City

The poster only covers Vice City. The towns, stations and names across the
rest of the state come from the same two community datasets (CC BY 4.0),
imported by `scripts/import-region.mjs` (`npm run region`) into
`data/region/region.json`; the land, water and roads come from the official
map (above):

- **Regional stations and stops.** The Amloco stations at Capri, Port
  Gellhorn, Draper Island, Grayson, Millport, Ambrosia and Waning Sands
  are the train stations Open GTA 6 Map lists. The Keys Loop stops are the
  bus stops on Palmetto Ave (Hamlet), Sunbelt Hwy (Key Lento) and Queen
  Palm Ave (Southwind). The State Loop stops are US-9 (Port Gellhorn) and
  US-35 (Ambrosia). Breakwater Quarry and Grassrivers have no stop in the
  data, so they stand at the quarry and at the one Grassrivers landmark,
  marked approximate. Each Amloco station beyond Vice City then moves onto
  the nearest point of the traced railway, within 60 units (the datasets
  put a station a block or so off its track; Millport's furthest, about
  43 units).
- **Towns** (17) at the median of the landmarks gtadb places in each, with
  their county; they are searchable and routable like neighborhoods. A
  town whose middle falls on the water moves to the shore its own stop
  stands on.
- **Counties** and **named natural features** (lakes, mountains and hills,
  rivers, keys, bays and the seas around the state).
- **In-game places** across the state: `npm run pois` keeps them all, on
  land; ten that fall in the water with no sizeable land within 35 units
  (about 220 m) are left out.

The regional bus legs between towns run along the official map's roads
where a run of them links two stops (6 of the 8 bus legs; the traced
roads have gaps across the state), and straight elsewhere. Amloco runs
along the traced railway the whole way, by the shortest run of track
from each station to the next (`scripts/roadmatch.mjs`, `lineRoute`): from
Vice City Central (which stays where the poster puts it, a short way off
the track) south past Tequesta and west by Bluegrass to Breakwater
Quarry, up the west coast by Capri and Port Gellhorn to Draper Island and
Grayson, over the Lummox hills by Moreau and Manifest Canyon to Millport,
and down by Lake Leonida to Ambrosia and Waning Sands. The poster only
shows which way the line leaves Vice City, so the stretch inside the
poster's area is drawn solid and the rest dashed. Nobody has reported the
trains' actual route, and the planner keeps their reported travel times.

## Map features

Names on the map come from the gtadb.org landmarks (CC BY 4.0), imported by
`scripts/import-features.mjs` (`npm run features`) into
`data/pois/features.json` with the same fit as the in-game places:

- the names of **Catalan Bay** (placed in the open water among the points
  gtadb gives for it) and the **Atlantic Ocean** (off Vice Beach);
- **parks** that gtadb names, on land, across the state;
- **marinas**, moved to the water's edge;
- **bridge names**, each set along the road or bus route that crosses there;
- **lifeguard towers**, moved onto the nearest sandy beach.

Names gtadb marks as unsure ("Shoreline Park?") are left out.

The rest is worked out in `scripts/build-data.mjs` from the official map:

- **deeper water** is drawn in two bands, from about 160 m and about 420 m
  off the coast;
- **beaches** are the official map's sand where it meets open water, with a
  surf line a little way out; twelve of the thirteen lifeguard towers fall
  along them;
- **where a rider can walk**: the land, and anywhere close to a road,
  bridge or bus route, in 3-unit cells across the whole state.

## Sources

Data imported under CC BY 4.0 (see [In-game places](#in-game-places)
and [LICENSE-DATA.md](LICENSE-DATA.md)):

- Open GTA 6 Map (fbritoferreira and contributors), map data
- gtadb.org GTA VI Landmarks (gtadb.org and all contributors)

The map itself: the official Leonida map by Rockstar Games (see
[The official map](#the-official-map) and [NOTICE.md](NOTICE.md)).

Community sources consulted in November and December 2026 (information
only; no data was copied from their maps):

- PowerPyx, train station locations and full world map guides
- tech4gamers, train station locations
- gta-6-map.com, Vice City Metro guide
- GameRant, bus and metro riding guide and ferry guide
- Dot Esports and KeenGamer, fast travel and RydeMe guides
- gta6gps.com and gta6map.io, bus stop layers (stop names)
- Revista Colectibondi, network statistics (route lengths, line counts)
- Push Square, cross-map trip on public transport (ETA slippage)
- GTA Wiki (Fandom), Vice City Metro Mule and Dashound
- gtabase.com and Dexerto, Whiffler Dashound vehicle pages
- Rockstar Games, GTA+ page
- WartBan "Interactive maps for GTA 6", chapter list
- Web guides on chapter unlocks (fences, garages, the dye pack jammer,
  safehouses and Ultimate Edition stores), read through search results

## Corrections

For an in-game place, see the overrides above. Otherwise file a [data correction](https://github.com/MooseQuest/vice-city-transit-app/issues/new?template=data-correction.yml)
or email support@moosequest.net.
