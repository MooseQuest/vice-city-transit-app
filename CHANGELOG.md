# Changelog

All notable changes to VCT are listed here. Versions follow
[Semantic Versioning](https://semver.org/).

## [1.6.0] - 2026-12-31

### Added
- The whole railway, traced from the official map: one network of about
  90 km across Leonida, carried across the labels, roads and tunnels that
  hide it, where 1.5 had only scattered pieces of it.

### Changed
- The Amloco runs along the railway: from Vice City Central south past
  Tequesta and west by Bluegrass to Breakwater Quarry, up the west coast by
  Capri and Port Gellhorn to Draper Island and Grayson, over the Lummox
  hills by Moreau to Millport, and down by Lake Leonida to Ambrosia and
  Waning Sands. Its stations beyond Vice City stand on the track, and trip
  steps on it are drawn the same way. Travel times are unchanged.
- Opening a line that leaves Vice City (Amloco, State Loop, Keys Loop)
  shows the whole line across the state.

### Fixed
- A trip from far out in the country (Gellhorn Raceway, say) no longer
  starts with a long walk across open land to a distant station when a
  stop is a much shorter walk by road.
- On 600 random trips against 1.5.1: none lost, 74 faster, 22 slower (most
  within 5%); inside Vice City unchanged.

## [1.5.1] - 2026-12-31

### Changed
- More side streets in Vice City. The official map prints its names
  ("Vice City", "Downtown", "Vice Beach" and the rest) over whole blocks;
  a street that runs into one now carries on under it to the street that
  lines up at its far side. The metro lines printed along streets no
  longer cut them, and short streets between junctions are kept. About 27%
  more street length in Downtown, 19% in Vice City, 16% across the state.
- The bus routes follow the streets a little more closely (81% to 90% of
  each route on traced road), and four more bridge names show (16).
- More of the railway comes through the tracing (still too little to run
  the Amloco along it).
- 301 stops. On 600 random trips against 1.5.0: none lost; inside Vice City
  the median trip is unchanged (most within 3%).

## [1.5.0] - 2026-12-31

### Added
- The whole map is now traced from the official Leonida map Rockstar Games
  released: the coast, islands and keys, lakes and rivers, beaches, the
  countryside and built-up land, and the roads, from interstates to side
  streets (side streets show from zoom 1). Every style draws it in its own
  colors. Close in, the map loads the full trace in tiles for the part in
  view; far out it draws a simplified copy of the state.
- An Official map style: Rockstar's map itself, with our lines, stops and
  places on top and its credit on the map. The site build cuts it into
  tiles; the image is not stored in the repository.
- The bus routes follow the official map's streets (about 77% to 87% of
  each route; the rest keeps the poster's line). Far out they are drawn
  smoothed, close in they keep to every turn.
- The State Loop and Keys Loop run along the roads between towns where the
  traced roads link two stops; train legs stay straight.
- Parks, marinas, named bridges and lifeguard towers across the state, not
  only in Vice City, and names for the seas around it.
- `scripts/trace-official.py` (the tracing) and
  `scripts/build-official-tiles.py` (the style's tiles), in Python, with
  pinned requirements; the site build itself does not need Python.

### Changed
- Positions are map units on the official map (about 6.4 m each, measured
  by fitting the community maps' game-world coordinates onto it) instead
  of poster units of about 7 m. The poster-traced sources stay in poster
  units and are fitted onto the official map when the data is built, so
  Vice City barely moves; the rest of the state moves onto the real coast.
- Stops, district and town centres and places stand on walkable ground:
  one that lands on the water or a scrap of rock moves to the nearest
  sizeable land, so no walk ends in the water.
- Walk-only trips anywhere in the state may be up to 4 km again, now that
  the map has its coastline. When no stop is within the walking limit (a
  town out in the country), trips start from the nearest stops on foot.
- Trips across the state follow the real coast, so some walks are longer
  than before. On 567 random trips against 1.4.0: none lost; inside Vice
  City, half a little faster and half a little slower (median change -1%,
  most within 8%); across the state, more slower than faster.
- The PDF maps and share images draw the traced land and roads.
- 296 stops (about 230 m apart along the matched routes), and 452 in-game
  places: ten that fall in the water with no land near are left out.

### Removed
- The poster's own coastline (`data/basemap.water.json`): the official
  map's coast replaces it.

## [1.4.0] - 2026-12-29

### Added
- All of Leonida, not just Vice City. Zoom out to see:
  - the 17 towns (Port Gellhorn, Key Lento, Ambrosia, Capri, Grayson and
    more), searchable and routable like neighborhoods;
  - the Amloco, State Loop and Keys Loop drawn through their stations and
    stops at their real positions, dashed and straight beyond Vice City;
  - county names, and named lakes, mountains, rivers, keys and bays;
  - 207 more in-game places across the state (467 in all), which trips
    can now reach.
  Positions come from the Open GTA 6 Map and gtadb.org community maps
  (CC BY 4.0, credited). Only Vice City's coastline is traced, so the rest
  of the state sits on a plain backdrop; screenshots of the in-game map
  would let us trace it.
- `npm run region` re-imports Leonida from the pinned datasets.

### Changed
- Trips that change between the Amloco and the State Loop at Ambrosia now
  walk the real distance between the station and the US-35 bus stop
  (about 850 m) instead of an assumed 150 m.
- Walk-only trips that start or end beyond Vice City stay under 1.5 km,
  since a longer one could cross water the map cannot show yet.

## [1.3.1] - 2026-12-29

### Changed
- Faster on phones (measured on a phone profile with a 4x slower CPU on
  slow 4G, median of three loads):
  - The page paints in about 0.6 s instead of 1.6 s: a plain frame (the
    top bar and an empty map) is in the HTML and shows as soon as the
    stylesheet arrives, until the app replaces it.
  - The page is busy for 1.0 s instead of 1.2 s while it starts; its
    longest freeze is 0.56 s instead of 0.71 s.
  - The 260 in-game place markers are built the first time they show
    (zoomed in with places on), not at start.
  - Zooming spends about a fifth less time blocked: the map measures each
    name once per map style and places it by arithmetic after that,
    instead of reading the page's layout on every zoom step.
  - Error monitoring downloads 57 KB instead of 150 KB (compressed): only
    the parts of Sentry VCT uses are bundled.
  - Analytics and error monitoring load once the page is idle after the
    map is up. Errors from before then are kept and sent when monitoring
    starts.
  - The network data ships as a JSON string the browser parses directly.

## [1.3.0] - 2026-12-29

### Added
- A richer map, in every style:
  - Ocean beaches along the Atlantic shore (Ocean Beach, Washington
    Beach, Dalton Island, the Keys), with a surf line just offshore and
    the lifeguard towers on them.
  - Deeper water drawn in two bands farther from the coast.
  - Names for Catalan Bay and the Atlantic Ocean, and for bridges,
    causeways and highways along their roads.
  - Park and marina symbols, named when zoomed in.
  Bay, park, marina, bridge and lifeguard data comes from the gtadb.org
  community map (CC BY 4.0, credited in About, LICENSE-DATA.md and
  NOTICE.md); beaches and depth are worked out from the coastline. The
  in-game poster style stays flat.
- `npm run features` re-imports those features from the pinned dataset.

### Fixed
- A pale line out at sea east of the beaches: the traced water stopped at
  the poster's frame, a little short of the open sea beyond it. The gap
  is filled, and shorelines are drawn only where water meets land.

### Changed
- Faster start: walks between stops are routed in a small window around
  each stop instead of over the whole map, so the planner is ready in a
  third of the time (about 0.3 s sooner on a slow phone), with the same
  trips. The map no longer re-measures its size on every zoom step.
- The e2e smoke test can run a browser from `VCT_BROWSER_PATH`.


### Fixed
- Multimodal trips: changing between modes at a station may take a walk
  of up to 750 m (450 m between bus stops), so the Keys Loop at Salton
  connects to the Amloco train at Vice City Central on foot instead of by
  an extra bus ride, about 25 game minutes faster.
- A trip that starts or ends at an off-map town uses whichever service is
  there: Port Gellhorn's Amloco station and State Loop bus stop are a
  short walk apart. 1.2.1 made those trips ride the train away first,
  up to three game hours slower.
- Walks to and from stops, and between them, go around water on land,
  streets, bridges and causeways when a straight line would cross it,
  instead of adding a ride or failing.
- No more "Walk 0 m" steps on trips that start or end at a stop.


### Fixed
- Trips no longer string walks together from stop to stop. A trip with
  a mode switched off (for example buses) could come back as a 4.5 km
  "walk" hopping between stops; now a walk only takes you to a ride,
  between two rides, or from the last ride to where you are going.
- A walk-only trip follows land, streets, bridges and causeways around
  the water instead of hopping between stops, and is offered only when
  it is short or not much slower than riding.
- Walking no longer counts the elevated Train and Metro Mule tracks as
  walkable over water. Bus causeways and road bridges still are.
- The in-game poster style is flat again: no shallow-water bands. In
  the other styles the bands are narrower, so channels stay clear when
  zoomed in.

### Added
- A notice on the home screen and in Directions when a travel mode is
  switched off, since its lines disappear from the map and from trips,
  with one tap to turn it back on (`modes_reset` in docs/ANALYTICS.md).

## [1.2.0] - 2026-12-24

### Added
- A what's-new card on the home screen for in-game places and holiday
  themes, shown December 23 to 27, 2026 by the device's date. It waits
  until the story question is answered or skipped, links to the places
  list and the holiday setting, and stays closed once closed or used.
- "Game map" style: our own take on a video game pause map, with
  mottled ground, sandy coasts, deep water with lighter shallows and bold
  uppercase district names. Nothing in it is taken from the game.
- Coast detail in every style: a sandy shore on land, shallows that
  lighten toward the coast, and a fine shoreline. The in-game poster
  style keeps its flat look, without the sand.

### Changed
- Settings shows the map styles as small previews.

## [1.1.0] - 2026-12-15

### Added
- In-game places on the map: 260 shops, garages, safehouses, banks,
  payday loan stores, Smash 'n' Grab stores, fences, gang hideouts, gyms,
  races, arcades, nightclubs and landmarks across Vice City, from the Open
  GTA 6 Map and gtadb.org community maps (CC BY 4.0, credited in the app,
  LICENSE-DATA.md and NOTICE.md). They show from the second zoom step,
  keep clear of stations and district names, and can be hidden in Settings.
- Story progress: a first-visit question (skip it if you like) and a
  Settings section ask which chapter you are in, or whether you finished
  the story, and which edition you play. Places that open in a later
  chapter, safehouses you have moved out of, and Ultimate Edition stores on
  the Standard Edition are faded and badged ("From Chapter 3", "Chapter 3
  only", "Ultimate Edition"); nothing is hidden.
- In-game places can be searched by name or by what players call them
  ("ammu-nation", "pay n spray", "safehouse") and used as a trip start or
  destination. A trip to a place that is not open to you yet says so.
- An "In-game places" list grouped by category, from the home screen.
- `npm run pois` re-imports the places from pinned, checksummed copies of
  the datasets; corrections go in `data/pois/overrides.json`.
- Holiday themes: on New Year's, Valentine's Day, St. Patrick's Day, the
  Fourth of July, Halloween, Thanksgiving and through December, the water
  on the map takes a holiday pattern (snowflakes, hearts, shamrocks, stars,
  bats, leaves) in every map style, and a garland hangs from the top bar.
  It goes by the device's own date, can be turned off in Settings, and
  `?holiday=halloween` (or `none`) previews a theme.

### Changed
- Map scale: about 7 m per map unit instead of 14.5 m, measured against
  game-world coordinates. Distances, walking times and ride times are
  roughly half what they were. The route lengths published by the
  community, which the old scale was based on, are about twice what the
  game coordinates give (see DATA.md).
- The home screen tile for PDF maps is now "In-game places"; PDF maps stay
  in the main menu.

## [1.0.9] - 2026-12-01

Fixes from a security review. No visitor or link could run script on the
site; these close privacy gaps and harden the build and release pipeline.

### Security
- Error monitoring (Sentry) now follows the same privacy choices as
  analytics: nothing is sent when you switch sharing off in Settings or your
  browser sends Do Not Track or Global Privacy Control, and switching off
  stops it at once. When it is on, it no longer sends your IP address
  (`dataCollection.userInfo: false`), user details, headers, cookies or query
  strings.
- The Report page's "Send on GitHub" and "Email" links are kept out of
  PostHog's click recording, since their address carries your notes.
- Turning sharing back on in Settings now resumes analytics (PostHog kept
  its own opt-out flag before).
- Stop and line names in map tooltips are escaped, place categories are
  limited to known ones, and a data test rejects markup in any name.
- CSV export quotes every cell and neutralises cells that a spreadsheet
  would run as a formula.
- The offline service worker only stores the app's own start page as its
  offline shell (cache `vct-v3` drops anything else it kept).
- The Content Security Policy allows only this project's Sentry host.
- Deploy pipeline: GitHub Actions are pinned to commit SHAs, `@sentry/cli`
  is pinned in the lockfile, Wrangler is pinned to an exact version, and the
  workflow is split so the build runs with no secrets, Sentry upload sees only
  its token, the Cloudflare deploy runs no project code, and the live check
  has no secrets. Checkouts no longer leave a token in the workspace.
- Release workflow: the tag reaches the shell only through an environment
  variable and must look like `v1.2.3`; the build is read-only and only a
  small publish job can write; an existing release is never overwritten.

### Fixed
- A malformed link (for example `#/%`) no longer leaves a blank page.
- The tab title names the line, stop or place instead of repeating text
  from the link.

### Changed
- Settings: the switch is now "Share anonymous usage statistics and error
  reports", and the privacy notice, About page and docs describe what error
  monitoring sends.
- `tools/trace/render_overlay.py` reads its working folder from
  `VCT_TRACE_DIR` instead of a hard-coded developer path.

## [1.0.8] - 2026-12-01

### Changed
- Preact 11. Its stricter, ARIA-aware types reject `role="combobox"` on a
  `type="search"` input, so the place search box is now a text input with the
  combobox role (as in the WAI-ARIA combobox pattern) and `enterkeyhint=search`,
  so phone keyboards still show a Search key. No visible change otherwise.

### Fixed
- The planner test that plans between every pair of districts (870 trips)
  takes 2-4 s on CI runners, close to the 5 s default timeout; it now has a
  30 s timeout so it cannot fail at random on a slow runner.

## [1.0.7] - 2026-12-01

### Added
- Every trip option is drawn on the map: the one you are looking at in its
  line colors, the others in gray. Each option has a bubble with its lines
  (with their mode symbol) and its duration. Tap a gray route or its bubble to
  preview that option (the list follows), tap the bubble again to open it. On
  desktop, hovering an option in the list previews it.
- With a trip open, each ride is labeled on the map with its mode symbol and
  line.
- Browser smoke tests: options and bubbles on the map, preview and open from
  the map, ride labels, and a mode symbol on every line badge.

### Changed
- Every line badge shows its mode symbol, buses included.
- Clearer symbols: the train (metro) is a rounded train front on rails and the
  Metro Mule a car on a single beam, so neither reads as a bus at small sizes.
- Phones: the directions panel drops its repeated title and keeps the mode
  filters on one scrolling row, so the first option shows at half height; the
  game-time hint now comes after the options.

## [1.0.6] - 2026-12-01

### Fixed
- Right after a deploy, an edge server could briefly answer the app's new
  script with the page itself, so the map did not load; the browser or the
  service worker could then keep that wrong answer. Now:
  - a small boot script notices when the app's script or stylesheet fails to
    load, fetches it again past every cache and reloads once (at most once a
    minute);
  - the service worker only keeps answers of the right kind (a script for a
    script, a page for a page) and starts a new cache, dropping anything the
    old one kept;
  - missing files get a real 404 page instead of the app.

### Changed
- The post-deploy live check tries each browser engine again 45 s later before
  failing, and reports what a missing file returns.

### Added
- Browser smoke test: the app repairs itself when its script is answered with
  a page.

## [1.0.5] - 2026-12-01

### Fixed
- Phones: tapping the search box no longer zooms the page in and leaves it
  zoomed (which cut off the right edge and made the page scroll sideways).
  Every form field is 16 px on touch screens, whatever a more specific rule
  says.
- Phones: the page itself never scrolls or bounces; only the sheet and the
  map move. Double-tap no longer zooms the app chrome.
- A planned trip is framed in the part of the map you can see. When the sheet
  left little room, the framing used to fall back to the whole map, so the
  trip landed behind the sheet.
- Opening a trip option starts at its summary instead of where the list was
  scrolled.
- The zoom buttons zoom around the middle of the visible map, not the middle
  of the container (half of which can be under the sheet).

### Changed
- The phone sheet has three heights: peek, half and nearly full. Drag the
  handle to resize it (a flick carries on), or tap it to step. Map views
  (home, directions, a line, a stop or place) open at half height, so the map
  stays usable; the map reframes the trip or network once the sheet settles.
- The help and legal footer scrolls at the end of the panel instead of being
  pinned inside the sheet.
- Map declutter: stations shrink when zoomed out and hide when they would sit
  on a busier station; district names move just off stations and other names,
  and hide only when there is no room (busier districts first).

### Added
- Analytics: `sheet_resized` (documented in docs/ANALYTICS.md).
- Browser smoke tests: the sheet drags between its heights and the page never
  scrolls, a trip is framed above the sheet, form text is at least 16 px on
  touch screens, and district names never overlap across zoom levels.

## [1.0.4] - 2026-12-01

### Fixed
- The game clock could not be set on iPhone. The time field opened a number
  pad with no colon key, so a time like 19:06 could not be typed. Every time
  entry (game clock, Report form, the next-arrival ETA on a trip step) is now
  a 24-hour picker: an hour and a minute, shown as scroll wheels on phones.
  Picking the hour fills in :00.
- iOS no longer zooms the page in when you tap a form field (form text is
  16 px on touch screens).
- The clock form's "Real seconds per game minute" field has its own row, so
  its label is no longer cut off on phones.

### Changed
- The Permissions-Policy header no longer lists `browsing-topics`. Chrome
  removed the Topics API, and current Chromium logs a warning for the
  unknown feature on every page.
- Tooling: wrangler-action 4, setup-node 7, checkout 7, Playwright 1.65,
  Vitest 5, TypeScript 7 and @types/node 26.

### Added
- Browser smoke tests pick times with the picker, check that the clock runs
  from the picked time, and check that a picked stop-sign ETA is used in the
  trip plan. The phone framing test only clicks zoom buttons while they are
  enabled.

## [1.0.3] - 2026-11-30

### Fixed
- On phones the map opened with the south of the network hidden behind the
  bottom sheet and empty space above it. The fixed pan limit was smaller than
  the view at the zoom a phone needs, so Leaflet centered the limit instead of
  the network. The pan limit now grows with the view, and the first view
  frames the whole network in the clear area above the sheet (or beside the
  panel on desktop).
- The first view follows the viewport while it settles, such as when iOS
  Safari resizes its toolbars, until you move the map yourself. It waits for
  the sheet to finish resizing, since Safari animates it.
- Smaller phones can zoom out one more step, so the whole network fits.
- The sea now continues past the poster's edges, so zooming out shows no hard
  edge.

### Added
- The browser smoke test checks that the network is centered on first load on
  a phone and on desktop, including after an iOS-style toolbar resize.

### Changed
- robots.txt explicitly allows the link-preview crawlers used by Meta, X,
  Slack, Discord and LinkedIn.

## [1.0.2] - 2026-11-30

### Changed
- PostHog now records each view as its own page (`/lines`, `/line/1050`,
  `/directions` instead of `/` for everything), keeping UTM tags, so its Web
  analytics replaces Cloudflare Web Analytics, which is now off for this host.
- Core Web Vitals (LCP, INP, CLS, FCP) are captured with a bundled extension;
  nothing is loaded from PostHog's CDN.
- Share cards: full Open Graph and Twitter image tags (type, alt, secure URL,
  locale), and the share image is served cross-origin so Threads and other
  apps can display it.

## [1.0.1] - 2026-11-30

### Fixed
- The map could stay blank in Safari. Safari can start the app before the
  stylesheet has applied; the map then measured a 0x0 container and Leaflet
  kept an invalid view. The app now waits for its styles, the map starts only
  once its container has a real size, and it recovers if the view is ever
  invalid.

### Added
- The browser smoke test runs in WebKit (Safari's engine) in CI and covers a
  stylesheet that arrives late.
- Every deploy is checked on the live site in WebKit and Chromium.

## [1.0.0] - 2026-11-30

First public release.

### Added
- Trip planner across Metro Bus (11 routes), Central Line train, Mule City
  Line and Mule Airport Line, Dalton Island ferry, Amloco intercity rail,
  and the State and Keys regional loops, with up to five alternatives,
  walking that respects water, fares and skip prices.
- Map of Vice City traced from the in-game transit poster with standard,
  in-game poster and night styles.
- Line pages with strip maps, stop pages with departures, place pages.
- In-game clock, stop ETA entry, and crowd-sourced ETA reporting with CSV,
  GitHub and email export.
- Poster-style PDF maps for all 18 lines plus a system map.
- Installable offline PWA.
- Privacy-respecting PostHog analytics and Sentry monitoring.
- Strict CSP and security headers for Cloudflare Pages.
