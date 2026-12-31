# Data and map license

The transit data in [`data/`](data/), the generated network file
(`src/generated/network.json`), the PDF line maps, and the map and social
images produced by `scripts/` are licensed under the
**Creative Commons Attribution 4.0 International License (CC BY 4.0)**:
https://creativecommons.org/licenses/by/4.0/legalcode

You may share and adapt them for any purpose, including commercially, as
long as you give appropriate credit, link to the license, and indicate if
changes were made.

Suggested attribution:

> Vice City transit data from VCT (https://vicecity.moosequest.app), CC BY 4.0.

## In-game places from other community maps

`data/pois/pois.json`, and the in-game places in the generated network
file and the app, are adapted from two community datasets, both licensed
CC BY 4.0:

- **Open GTA 6 Map** by fbritoferreira and contributors,
  https://github.com/fbritoferreira/gta6 (commit
  `7b56ff30c9e03cff854d1859d23334f6ce675671`). Credit line: "Map data from
  Open GTA 6 Map (fbritoferreira), CC BY 4.0".
- **GTA VI Landmarks Data** by gtadb.org and all contributors,
  https://map.gtadb.org (commit `d9a123218243bbad5d963015d9d6d5a231fe5761`
  of https://github.com/rolux/gtadb.org). Credit line: "GTA VI Landmarks
  Data (CC BY 4.0) - https://map.gtadb.org".

Changes made by VCT: only names, types and positions are kept (no
descriptions), types are mapped to VCT categories, positions are
transformed onto the transit poster and moved off the water where needed,
nearby duplicates are merged, and story-chapter and edition notes are
added. The control points in `data/pois/control-points.json` also use
positions from those datasets. If you reuse these files, credit both
sources as well as VCT.

`data/region/region.json` (the positions of the regional stations and
stops, the towns, counties and named natural features across Leonida) is
adapted from both datasets the same way: only names and positions are
kept, and positions are fitted onto the official map's grid.

`data/pois/features.json` (the names of Catalan Bay and the Atlantic Ocean,
parks, marinas, bridge names and lifeguard towers on the map) is adapted
from the GTA VI Landmarks Data in the same way: only names and positions
are kept, positions are fitted onto the official map, marinas are moved to
the water's edge, bridge names are set on the road that crosses there,
and lifeguard towers onto the nearest ocean beach.

## What this covers and what it does not

- Covered: route geometry hand-traced for this project, stop placement,
  stop and station names collected by the community, frequencies,
  observations, and the map drawings produced from them.
- Not covered: names and marks belonging to Take-Two Interactive and
  Rockstar Games (for example Grand Theft Auto, GTA, Vice City). Those are
  not ours to license. See [NOTICE.md](NOTICE.md).
- Not covered: Rockstar Games' official Leonida map, and the shapes traced
  from it in `data/official/basemap.json` (land, water, sand, green and
  built-up areas, roads and rail). They derive from Rockstar's artwork, so
  they are not ours to license either. The tracing code is MIT licensed
  like the rest of the code.
- No game files, textures, screenshots or other game assets are distributed
  in this repository.

Copyright (c) 2026 Kristerpher Henderson and VCT contributors.
