# Changelog

All notable changes to VCT are listed here. Versions follow
[Semantic Versioning](https://semver.org/).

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
