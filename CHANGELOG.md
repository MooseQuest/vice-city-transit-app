# Changelog

All notable changes to VCT are listed here. Versions follow
[Semantic Versioning](https://semver.org/).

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
