#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Builds src/generated/network.json from the human-editable sources in data/.
//
//  - Places bus stops along each route (timepoints, named stops, crossings,
//    then evenly spaced fill-in stops), sharing stops where routes overlap so
//    transfers work.
//  - Merges rail/mover stations with the same name.
//  - Names unnamed stops "<District> - <Letter>" (flagged as unverified).
//  - Assigns each line a lateral "slot" so lines sharing a street are drawn as
//    parallel strands.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cumulative, project, pointAt, dist, intersections } from '../src/shared/geo.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// Fitted against game-world coordinates from the community maps (see DATA.md).
const SCALE_M_PER_UNIT = 7;
const BUS_SPACING = 30; // ~210 m between ordinary stops
const SHARE_DIST = 4.5; // a stop this close to another route's path is shared
const MERGE_DIST = 9; // candidate stops closer than this along a route merge

/** Service assumptions per mode. Times are in-game minutes; speeds real km/h. */
const MODE_DEFAULTS = {
  bus: { headwayMin: 90, speedKmh: 32, dwellSec: 10, fare: 3 },
  metro: { headwayMin: 60, speedKmh: 55, dwellSec: 20, fare: 3 },
  mover: { headwayMin: 30, speedKmh: 25, dwellSec: 15, fare: 0 },
  ferry: { headwayMin: 120, speedKmh: 28, dwellSec: 0, fare: 50 },
  rail: { headwayMin: 360, speedKmh: 80, dwellSec: 30, fare: 15 },
  regional: { headwayMin: 240, speedKmh: 55, dwellSec: 15, fare: 3 },
};

const bus = read('data/lines/bus.json');
const other = read('data/lines/rail-ferry-regional.json');
const districts = read('data/districts.json').districts;
const places = read('data/places.json').places;
const pois = read('data/pois/pois.json').pois;
const water = [...read('data/basemap.water.json').water, ...(read('data/basemap.extra.json').waterExtensions || []).map((w) => ({ outer: w.outer, holes: [] }))];
const extra = read('data/basemap.extra.json');

/** @type {Map<string, any>} */
const stops = new Map();
let stopSeq = 0;
function newStop(pos, props) {
  const id = props.id || `s${(++stopSeq).toString().padStart(3, '0')}`;
  const s = { id, pos: pos ? [round(pos[0]), round(pos[1])] : null, lines: [], ...props };
  stops.set(id, s);
  return s;
}
const round = (v) => Math.round(v * 10) / 10;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function nearestDistrict(pos) {
  let best = districts[0], bd = Infinity;
  for (const d of districts) {
    const dd = dist(pos, d.at);
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}

// ------------------------------------------------- named anchor stops first
// Community-reported stop names are created up front so every route listed as
// serving them snaps to the same stop.
for (const ns of bus.namedStops) {
  newStop(ns.at, { kind: 'bus', name: ns.name, nameSource: 'community', forceLines: ns.lines });
}

// ---------------------------------------------------------------- bus stops
const busLines = bus.lines.map((l) => ({ ...l, cum: cumulative(l.path) }));
const regionalLines = other.lines.filter((l) => l.mode === 'regional');

for (const line of busLines) {
  const total = line.cum[line.cum.length - 1];
  /** @type {{d:number, stop:any}[]} */
  const cands = [];
  const addAt = (pos, props = {}) => {
    const pr = project(line.path, line.cum, pos);
    // reuse a stop that is already on this route near here
    const near = cands.find((c) => Math.abs(c.d - pr.d) < MERGE_DIST && dist(c.stop.pos, pr.point) < MERGE_DIST);
    if (near) {
      if (props.timepoint) near.stop.timepoint = true;
      return near.stop;
    }
    // reuse any existing bus stop close to this point (another route's)
    for (const s of stops.values()) {
      if (s.kind === 'bus' && s.pos && dist(s.pos, pr.point) < MERGE_DIST) {
        if (props.timepoint) s.timepoint = true;
        cands.push({ d: pr.d, stop: s });
        return s;
      }
    }
    const s = newStop(pr.point, { kind: 'bus', ...props });
    cands.push({ d: pr.d, stop: s });
    return s;
  };
  // 1. existing stops from earlier routes that sit on this path
  for (const s of stops.values()) {
    if (s.kind !== 'bus' || !s.pos) continue;
    const pr = project(line.path, line.cum, s.pos);
    if (pr.dist < SHARE_DIST) cands.push({ d: pr.d, stop: s });
  }
  // 2. termini and timepoints
  addAt(line.path[0], { timepoint: true });
  if (!line.loop) addAt(line.path[line.path.length - 1], { timepoint: true });
  for (const tp of line.timepoints || []) addAt(tp, { timepoint: true });
  // 3. crossings with routes processed earlier
  for (const other of busLines) {
    if (other === line) break;
    for (const x of intersections(line.path, other.path)) addAt(x);
  }
  // 4. fill gaps with evenly spaced stops
  cands.sort((a, b) => a.d - b.d);
  const ds = cands.map((c) => c.d);
  const fill = [];
  const edges = [0, ...ds, total];
  for (let i = 0; i < edges.length - 1; i++) {
    const gap = edges[i + 1] - edges[i];
    if (gap > BUS_SPACING * 1.6) {
      const n = Math.round(gap / BUS_SPACING) - 1;
      for (let k = 1; k <= n; k++) fill.push(edges[i] + (gap * k) / (n + 1));
    }
  }
  for (const d of fill) addAt(pointAt(line.path, line.cum, d));
}

// regional loops: their on-map stops behave like bus stops
for (const line of regionalLines) {
  for (const st of line.stations) {
    if (st.offmap) continue;
    let s = [...stops.values()].find((x) => x.kind === 'bus' && dist(x.pos, st.at) < MERGE_DIST);
    if (!s) s = newStop(st.at, { kind: 'bus' });
    if (!s.name) { s.name = st.name; s.nameSource = 'community'; }
  }
}

// ------------------------------------------------------- stations (non-bus)
const stationKind = { metro: 'station', mover: 'station', rail: 'station', ferry: 'ferry' };
for (const line of other.lines) {
  if (line.mode === 'regional') continue;
  for (const st of line.stations) {
    const kind = stationKind[line.mode];
    let s = [...stops.values()].find(
      (x) => x.kind === kind && x.name === st.name && (st.offmap ? x.offmap : x.pos && dist(x.pos, st.at) < 20),
    );
    if (!s) {
      s = newStop(st.offmap ? null : st.at, {
        id: `st-${slug(st.name)}`,
        kind,
        name: st.name,
        nameSource: 'community',
        offmap: !!st.offmap,
        region: st.region,
      });
    }
  }
}
// off-map regional bus stops (shared between loops by name)
for (const line of regionalLines) {
  for (const st of line.stations) {
    if (!st.offmap) continue;
    const id = `rb-${slug(st.name)}`;
    if (!stops.has(id)) {
      newStop(null, { id, kind: 'bus', name: st.stopName ? `${st.stopName} (${st.name})` : `${st.name} Bus Stop`, nameSource: 'community', offmap: true, region: st.region, town: st.name });
    }
  }
}
// off-map stations and bus stops in the same town are walkable transfers
for (const s of stops.values()) if (s.offmap) s.town = s.town || s.name;

// ---------------------------------------------------- line stop sequences
const outLines = [];
function finishLine(line, seq, extraProps = {}) {
  const d = MODE_DEFAULTS[line.mode];
  for (const item of seq) {
    const s = stops.get(item.id);
    if (!s.lines.includes(line.id)) s.lines.push(line.id);
  }
  outLines.push({
    id: line.id,
    short: line.short,
    mode: line.mode,
    name: line.name,
    termini: line.termini,
    color: line.color,
    textColor: line.textColor,
    loop: !!line.loop,
    source: line.source,
    notes: line.notes,
    connections: line.connections,
    reportedLengthKm: line.reportedLengthKm,
    headwayMin: line.headwayMin ?? d.headwayMin,
    speedKmh: line.speedKmh ?? d.speedKmh,
    dwellSec: line.dwellSec ?? d.dwellSec,
    fare: line.fare ?? d.fare,
    path: line.path.map((p) => [round(p[0]), round(p[1])]),
    stopIds: seq.map((x) => x.id),
    stopDist: seq.map((x) => (x.d == null ? null : round(x.d))),
    ...extraProps,
  });
}

for (const line of busLines) {
  const seq = [];
  for (const s of stops.values()) {
    if (s.kind !== 'bus' || !s.pos) continue;
    const pr = project(line.path, line.cum, s.pos);
    const forced = s.forceLines && s.forceLines.includes(line.id) && pr.dist < 16;
    if (pr.dist < SHARE_DIST + 0.5 || forced) seq.push({ id: s.id, d: pr.d, forced });
  }
  seq.sort((a, b) => a.d - b.d);
  // drop near-duplicates along the route
  const clean = [];
  for (const it of seq) {
    const prev = clean[clean.length - 1];
    if (prev && it.d - prev.d < 3) {
      if (it.forced && !prev.forced) clean[clean.length - 1] = it;
      continue;
    }
    clean.push(it);
  }
  finishLine(line, clean);
}

for (const line of other.lines) {
  const cum = cumulative(line.path);
  const seq = [];
  const segMin = [];
  for (const st of line.stations) {
    let s;
    if (line.mode === 'regional') {
      s = st.offmap
        ? stops.get(`rb-${slug(st.name)}`)
        : [...stops.values()].find((x) => x.kind === 'bus' && x.pos && dist(x.pos, st.at) < MERGE_DIST);
    } else {
      s = [...stops.values()].find((x) => x.kind === stationKind[line.mode] && x.name === st.name && (st.offmap ? x.offmap : x.pos && dist(x.pos, st.at) < 20));
    }
    if (!s) throw new Error(`station not found: ${line.id} ${st.name}`);
    const d = st.offmap ? null : project(line.path, cum, st.at).d;
    seq.push({ id: s.id, d });
    segMin.push(st.minutesFromPrev ?? null);
  }
  const hasExplicit = segMin.some((x) => x != null) || line.loopBackMinutes;
  finishLine(line, seq, hasExplicit ? { segmentMinutes: segMin, loopBackMinutes: line.loopBackMinutes } : {});
}

// ---------------------------------------------------------- stop names
const letterCount = new Map();
const unnamed = [...stops.values()].filter((s) => !s.name && s.pos).sort((a, b) => a.pos[1] - b.pos[1] || a.pos[0] - b.pos[0]);
for (const s of unnamed) {
  const d = nearestDistrict(s.pos);
  const n = letterCount.get(d.id) || 0;
  letterCount.set(d.id, n + 1);
  s.name = `${d.label || d.name} - ${letter(n)}`;
  s.nameSource = 'generated';
}
function letter(n) {
  let s = '';
  n += 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
for (const s of stops.values()) {
  if (s.pos) s.district = nearestDistrict(s.pos).id;
  s.modes = [...new Set(s.lines.map((id) => outLines.find((l) => l.id === id).mode))];
  s.verified = false;
}
// remove orphan stops (not served by any line) and build-only fields
for (const [id, s] of stops) {
  delete s.forceLines;
  if (!s.lines.length) stops.delete(id);
}

// ---------------------------------------------- parallel-strand slot layout
function overlap(a, b) {
  const cb = cumulative(b.path);
  const ca = cumulative(a.path);
  const total = ca[ca.length - 1];
  let n = 0;
  for (let d = 0; d < total; d += 3) {
    if (project(b.path, cb, pointAt(a.path, ca, d)).dist < 3) n += 3;
  }
  return n;
}
const drawable = outLines.filter((l) => l.mode !== 'regional');
const slotOrder = [0, 1, -1, 2, -2, 3, -3, 4, -4];
const conflicts = new Map(drawable.map((l) => [l.id, new Set()]));
for (let i = 0; i < drawable.length; i++) {
  for (let j = i + 1; j < drawable.length; j++) {
    if (overlap(drawable[i], drawable[j]) > 18) {
      conflicts.get(drawable[i].id).add(drawable[j].id);
      conflicts.get(drawable[j].id).add(drawable[i].id);
    }
  }
}
const slots = new Map();
for (const l of [...drawable].sort((a, b) => conflicts.get(b.id).size - conflicts.get(a.id).size)) {
  const used = new Set([...conflicts.get(l.id)].map((id) => slots.get(id)).filter((x) => x != null));
  slots.set(l.id, slotOrder.find((s) => !used.has(s)) ?? 0);
}
for (const l of outLines) l.slot = slots.get(l.id) ?? 0;

// ------------------------------------------------------- walkability grid
// A coarse raster (GRID units per cell) of where a rider can walk: land, or
// anywhere close to a road, bridge or bus route (causeways). Train, Metro Mule
// and regional tracks run on elevated guideways and ferries on water, so they
// do not count. Stored as run-length encoded rows. Used to keep walking legs
// off the water.
const GRID = 3;
const gw = Math.ceil(840 / GRID), gh = Math.ceil(1020 / GRID);
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const isWater = (pt) => water.some((w) => inRing(pt, w.outer) && !w.holes.some((h) => inRing(pt, h)));
const walkCells = new Uint8Array(gw * gh);
for (let gy = 0; gy < gh; gy++) {
  for (let gx = 0; gx < gw; gx++) {
    walkCells[gy * gw + gx] = isWater([gx * GRID + GRID / 2, gy * GRID + GRID / 2]) ? 0 : 1;
  }
}
const corridors = [
  ...outLines.filter((l) => l.mode === 'bus').map((l) => l.path),
  ...extra.roads.map((r) => r.path),
];
for (const path of corridors) {
  const cum = cumulative(path);
  const total = cum[cum.length - 1];
  for (let d = 0; d <= total; d += 1) {
    const p = pointAt(path, cum, d);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const gx = Math.floor(p[0] / GRID) + ox, gy = Math.floor(p[1] / GRID) + oy;
      if (gx >= 0 && gy >= 0 && gx < gw && gy < gh) walkCells[gy * gw + gx] = 1;
    }
  }
}
const walkRle = [];
for (let gy = 0; gy < gh; gy++) {
  const runs = [];
  let cur = walkCells[gy * gw], n = 0;
  for (let gx = 0; gx < gw; gx++) {
    const v = walkCells[gy * gw + gx];
    if (v === cur) n++;
    else { runs.push(n); cur = v; n = 1; }
  }
  runs.push(n);
  // each row starts with a walkable run (possibly 0 long)
  walkRle.push((walkCells[gy * gw] === 1 ? runs : [0, ...runs]).join('.'));
}

// ------------------------------------------------- water past the poster edges
// The traced poster stops at its frame, which leaves straight-edged water at
// the north, west and south-west borders. Carry each stretch of edge water
// outward so the map reads as continuous when panned.
function edgeRuns(sample, from, to) {
  const runs = [];
  let start = null;
  for (let v = from; v <= to; v += 1) {
    const wet = sample(v);
    if (wet && start == null) start = v;
    if (!wet && start != null) { runs.push([start, v - 1]); start = null; }
  }
  if (start != null) runs.push([start, to]);
  return runs.filter(([a, b]) => b - a >= 2);
}
const FAR = 450;
const edgeWater = [
  ...edgeRuns((x) => isWater([x, 14]), 0, 840).map(([a, b]) => [[a, -FAR], [b, -FAR], [b, 15], [a, 15]]),
  ...edgeRuns((y) => isWater([17, y]), 0, 1020).map(([a, b]) => [[-FAR, a], [16, a], [16, b], [-FAR, b]]),
  ...edgeRuns((x) => isWater([x, 1005]), 0, 470).map(([a, b]) => [[a, 1004], [b, 1004], [b, 1020 + FAR], [a, 1020 + FAR]]),
].map((outer) => ({ outer, holes: [] }));
const basemapWater = [...water, ...edgeWater];

// ------------------------------------------------------------------ output
const placesOut = [
  ...places.map((p) => ({ ...p, district: p.district || nearestDistrict(p.at).id })),
  // in-game places from the community maps (scripts/import-pois.mjs); the game coordinates stay in data/ only
  ...pois.map(({ game, srcId, also, ...p }) => ({ ...p, district: nearestDistrict(p.at).id })),
];
const network = {
  schema: 1,
  scaleMetersPerUnit: SCALE_M_PER_UNIT,
  gameSecondsPerRealSecond: 10, // 6 real seconds per in-game minute
  bounds: [[0, 0], [840, 1020]],
  modes: MODE_DEFAULTS,
  lines: outLines,
  stops: [...stops.values()],
  districts,
  places: placesOut,
  basemap: { water: basemapWater, roads: extra.roads, areas: extra.areas },
  walkGrid: { cell: GRID, w: gw, h: gh, rows: walkRle },
};
const outDir = join(root, 'src/generated');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'network.json'), JSON.stringify(network));
const nOn = network.stops.filter((s) => !s.offmap).length;
console.log(`network.json: ${outLines.length} lines, ${network.stops.length} stops (${nOn} on map), ${places.length} places, ${pois.length} in-game places`);
for (const l of outLines) console.log(`  ${l.id.padEnd(7)} ${String(l.stopIds.length).padStart(3)} stops  slot ${l.slot}`);
