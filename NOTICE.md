# Notices

## Project

VCT (Vice City Transit) - https://vicecity.moosequest.app
Source: https://github.com/MooseQuest/vice-city-transit-app
Maintainer: Kristerpher Henderson (MooseQuest) - support@moosequest.net

- Code: MIT, see [LICENSE](LICENSE)
- Data and maps: CC BY 4.0, see [LICENSE-DATA.md](LICENSE-DATA.md)
- Third-party software: see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)

## Not affiliated with Rockstar Games

VCT is an unofficial, non-commercial fan project. It is not affiliated
with, endorsed by, sponsored by or approved by Rockstar Games or Take-Two
Interactive Software, Inc. Grand Theft Auto, GTA, Grand Theft Auto VI,
Vice City, Leonida and related names and marks are trademarks or
registered trademarks of Take-Two Interactive Software, Inc. They are
used here only to describe the game this guide is about.

VCT is free to use, carries no ads and sells nothing, in line with
Rockstar's non-commercial fan content policy. No game files are included.

The map is based on the official Leonida map Rockstar Games released on
November 19, 2026. The Official map style shows that map as released,
credited to Rockstar Games on the map; it is Rockstar's artwork, is not
covered by this project's licenses, and is not stored in this repository
(the site build makes its tiles, `scripts/build-official-tiles.py`). VCT's
other map styles are drawings made for this project: the land, water,
sand, green and built-up areas and roads in `data/official/basemap.json`
are traced from Rockstar's map by `scripts/trace-official.py`.

## Telemetry and tracking disclosure

The hosted site at vicecity.moosequest.app uses:

| Service | Purpose | Data | Where |
|---|---|---|---|
| PostHog (project `vice-city-web`) | Anonymous product analytics: page views, trips planned, PDFs downloaded, ETA reports | Random device ID in localStorage, event properties listed in [docs/ANALYTICS.md](docs/ANALYTICS.md). No cookies, no session recording | PostHog Cloud US |
| Sentry (project `moosequest/vice-city-web`) | Error and performance monitoring | Error stack traces, page URL, browser type, 10% of performance traces. No PII | Sentry US |
| Cloudflare Pages | Hosting | Standard request logs | Cloudflare |

Telemetry runs only on the production hostname, is off when the browser
sends Do Not Track or Global Privacy Control, and can be switched off in
the app's Settings. Forks and local builds send nothing. Full notice:
[PRIVACY.md](PRIVACY.md).

## Research sources

Community information used to reconstruct services and names is credited
in [DATA.md](DATA.md#sources).

## Third-party data

In-game place locations, the towns, regional stations, counties and natural
features across Leonida, and the bay and ocean names, parks, marinas,
bridge names and lifeguard towers on the map, are adapted from:

- Map data from Open GTA 6 Map (fbritoferreira), CC BY 4.0 -
  https://github.com/fbritoferreira/gta6
- GTA VI Landmarks Data (CC BY 4.0) - https://map.gtadb.org - gtadb.org
  and all contributors

Details and the changes VCT made: [LICENSE-DATA.md](LICENSE-DATA.md).
VCT only takes names, types and positions from them.
