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
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cumulative, project, pointAt, dist, intersections, offsetPolyline } from '../src/shared/geo.js';
import { gameToMap, georef, posterToMap } from './official.mjs';
import { bbox, clipLine, clipRing, flat, rasterize, simplifyLine, simplifyPolygons } from './basemap.mjs';
import { lineRoute, matchPath, nearestOnGraph, roadGraph, roadRoute } from './roadmatch.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// Map units in metres, from the fit of game-world coordinates onto the official
// map (data/official/georef.json, DATA.md).
const SCALE_M_PER_UNIT = georef.metersPerUnit;
const BUS_SPACING = 36; // ~230 m between ordinary stops along the roads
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
const extra = read('data/basemap.extra.json');
const features = read('data/pois/features.json');
// Leonida beyond the poster (scripts/import-region.mjs): stop positions, towns, counties, natural features
const region = read('data/region/region.json');
// The official Leonida map, traced (scripts/trace-official.py): land, water, sand, green, built-up land, roads, rail
const official = read('data/official/basemap.json');

// ------------------------------------------------ onto the official map
// Everything is drawn in map units on the official Leonida map (data/official/georef.json).
// The transit poster's tracing in data/ stays in poster units, so it can be checked against
// the poster; it is fitted onto the official map here. Paths are filled in every few units
// first, so a long straight stretch follows the fit's gentle bends.
const toMap = posterToMap(read('data/pois/control-points.json'));
const dense = (path, step = 6) => {
  const out = [];
  for (let i = 0; i < path.length; i++) {
    const a = path[i];
    out.push(a);
    const b = path[i + 1];
    if (!b) break;
    const n = Math.floor(dist(a, b) / step);
    for (let k = 1; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
};
const fitPath = (path) => simplifyLine(dense(path).map(toMap), 0.3);
for (const ns of bus.namedStops) ns.at = toMap(ns.at);
for (const l of bus.lines) {
  l.path = fitPath(l.path);
  if (l.timepoints) l.timepoints = l.timepoints.map(toMap);
}
for (const l of other.lines) {
  l.path = fitPath(l.path);
  for (const st of l.stations) if (st.at) st.at = toMap(st.at);
}
for (const d of districts) d.at = toMap(d.at);
for (const p of places) p.at = toMap(p.at);
for (const r of extra.roads) r.path = fitPath(r.path);
// Bus routes then follow the official map's roads where one runs close to the
// fitted line (scripts/roadmatch.mjs); elsewhere they keep the fitted line.
// side streets count double, so routes keep to the main roads as buses do
const roads = roadGraph([
  ...official.roads.highway.map((pts) => ({ pts, cost: 1 })),
  ...official.roads.major.map((pts) => ({ pts, cost: 1 })),
  ...official.roads.minor.map((pts) => ({ pts, cost: 2 })),
]);
const onRoads = [];
/** Cut the small loops and out-and-back spikes a match can leave where it hops between parallel streets. */
function untangle(path) {
  let p = path.slice();
  for (let pass = 0; pass < 3; pass++) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      // a loop: the path comes back within 2 units of here after going more than 6 units round, within 60
      let cut = -1, run = 0;
      for (let j = i + 1; j < p.length && run < 60; j++) {
        run += dist(p[j - 1], p[j]);
        if (run > 6 && dist(p[i], p[j]) < 2) cut = j;
      }
      out.push(p[i]);
      if (cut > 0) i = cut;
    }
    // a spike: in and straight back out
    p = out.filter((q, i) => {
      if (i === 0 || i === out.length - 1) return true;
      const a = out[i - 1], b = out[i + 1];
      const u = [q[0] - a[0], q[1] - a[1]], v = [b[0] - q[0], b[1] - q[1]];
      const lu = Math.hypot(...u), lv = Math.hypot(...v);
      return !(lu && lv && (u[0] * v[0] + u[1] * v[1]) / lu / lv < -0.8 && Math.min(lu, lv) < 10);
    });
  }
  return p;
}
for (const l of bus.lines) {
  const m = matchPath(roads, l.path, { turn: 2.5 });
  l.path = simplifyLine(untangle(m.path), 0.6).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  onRoads.push(`${l.id} ${Math.round(m.share * 100)}%`);
}
console.log(`bus routes on the official map's roads: ${onRoads.join(', ')}`);
// Vice City, as the poster frames it: its corners on the official map
const viceCity = [[0, 0], [840, 0], [840, 1020], [0, 1020]].map((c) => toMap(dense([c, c])[0]));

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
const slotOrder = [0, 1, -1, 2, -2, 3, -3, 4, -4];
{
  const drawable = outLines.filter((l) => l.mode !== 'regional');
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
}

// ------------------------------------------------------- walkability grid
// A coarse raster (GRID units per cell) of where a rider can walk, across all
// of Leonida: land on the official map, or anywhere close to a road, bridge or
// bus route (causeways). Train, Metro Mule and regional tracks run on elevated
// guideways and ferries on water, so they do not count. Stored as run-length
// encoded rows from (x0, y0). Used to keep walking legs off the water.
const GRID = 3;
const landBox = bbox(official.land.map((p) => p.outer));
const MARGIN = 60;
const gx0 = Math.floor((landBox[0] - MARGIN) / GRID) * GRID, gy0 = Math.floor((landBox[1] - MARGIN) / GRID) * GRID;
const gw = Math.ceil((landBox[2] + MARGIN - gx0) / GRID), gh = Math.ceil((landBox[3] + MARGIN - gy0) / GRID);
// how far the map pans: the state and a margin of sea
const panBounds = [[gx0, gy0], [gx0 + gw * GRID, gy0 + gh * GRID]];
const landCells = rasterize(official.land, gx0, gy0, GRID, gw, gh, new Uint8Array(gw * gh));
const walkCells = landCells.slice();
const corridors = [
  ...outLines.filter((l) => l.mode === 'bus').map((l) => l.path),
  ...extra.roads.map((r) => r.path),
  ...official.roads.highway, ...official.roads.major, ...official.roads.minor,
];
for (const path of corridors) {
  const cum = cumulative(path);
  const total = cum[cum.length - 1];
  for (let d = 0; d <= total; d += 1) {
    const p = pointAt(path, cum, d);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const gx = Math.floor((p[0] - gx0) / GRID) + ox, gy = Math.floor((p[1] - gy0) / GRID) + oy;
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
const cellAt = (cells, [x, y]) => {
  const gx = Math.floor((x - gx0) / GRID), gy = Math.floor((y - gy0) / GRID);
  return gx >= 0 && gy >= 0 && gx < gw && gy < gh ? cells[gy * gw + gx] : 0;
};
const isLand = (p) => cellAt(landCells, p) === 1;
const sandCells = rasterize(official.sand, gx0, gy0, GRID, gw, gh, new Uint8Array(gw * gh));

// Walkable ground comes in pieces: the mainland, the islands, and scraps (a pier, a
// rock, a stretch of road over the water) that lead nowhere. Places that riders walk
// to or from stand on a piece of some size.
const walkableAt = (p) => cellAt(walkCells, p) === 1;
const pieceOf = new Int32Array(gw * gh).fill(-1);
const pieceSize = [];
for (let i = 0; i < walkCells.length; i++) {
  if (!walkCells[i] || pieceOf[i] >= 0) continue;
  const id = pieceSize.length;
  let n = 0;
  const stack = [i];
  pieceOf[i] = id;
  while (stack.length) {
    const k = stack.pop();
    n++;
    const x = k % gw, y = (k - x) / gw;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
      const j = ny * gw + nx;
      if (walkCells[j] && pieceOf[j] < 0) { pieceOf[j] = id; stack.push(j); }
    }
  }
  pieceSize.push(n);
}
const MIN_PIECE = 600; // cells, about 0.2 km2
const landBoxes = official.land.map((poly) => bbox([poly.outer]));
/** Exactly on the official map's land (not just in a land cell). */
const isLandExact = (p) => official.land.some((poly, i) => {
  const [x0, y0, x1, y1] = landBoxes[i];
  return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && inRing(p, poly.outer) && !poly.holes.some((h) => inRing(p, h));
});
/**
 * The nearest walkable spot (or, with `landOnly`, land) on a piece of some size, within `within`
 * units, or null; never within 2 units of a point in `avoid` (another stop already there).
 */
function ashore(p, within, landOnly = false, avoid = []) {
  const cx = Math.floor((p[0] - gx0) / GRID), cy = Math.floor((p[1] - gy0) / GRID);
  const ok = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && (landOnly ? landCells : walkCells)[y * gw + x] === 1 && pieceSize[pieceOf[y * gw + x]] >= MIN_PIECE;
  // on land: the middle of its cell, which is land for sure (a point near the edge of a cell can be just off the shore)
  if (ok(cx, cy)) return landOnly && !isLandExact(p) ? rd([gx0 + (cx + 0.5) * GRID, gy0 + (cy + 0.5) * GRID]) : p;
  const R = Math.ceil(within / GRID);
  let best = null, bd = within;
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
    if (!ok(x, y)) continue;
    const q = [gx0 + (x + 0.5) * GRID, gy0 + (y + 0.5) * GRID];
    if (dist(p, q) < bd && !avoid.some((a) => dist(a, q) < 2)) { bd = dist(p, q); best = q; }
  }
  return best && rd(best);
}


// --------------------------------------------------------- depth and beaches
// Depth: water farther from land is drawn a shade deeper, in two bands traced
// around a distance-from-land field. Beaches: the official map's sand where it
// meets open water, for the surf line and the lifeguard towers.
const DC = 4; // cell size, map units
// well past the pan area, so the deep band does not end in sight
const DPAD = 640;
const dx0 = gx0 - DPAD, dy0 = gy0 - DPAD;
const dw = Math.ceil((gw * GRID + 2 * DPAD) / DC), dh = Math.ceil((gh * GRID + 2 * DPAD) / DC);
const depthField = new Float32Array(dw * dh).fill(1e9);
for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) if (isLand([dx0 + (x + 0.5) * DC, dy0 + (y + 0.5) * DC])) depthField[y * dw + x] = 0;
{
  const pass = (ys, xs, nb) => {
    for (const y of ys) for (const x of xs) {
      const i = y * dw + x;
      for (const [dx, dy, c] of nb) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < dw && ny < dh) depthField[i] = Math.min(depthField[i], depthField[ny * dw + nx] + c);
      }
    }
  };
  const ys = [...Array(dh).keys()], xs = [...Array(dw).keys()];
  pass(ys, xs, [[-1, 0, 1], [0, -1, 1], [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2]]);
  pass([...ys].reverse(), [...xs].reverse(), [[1, 0, 1], [0, 1, 1], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2]]);
}
const depthAt = ([x, y]) => {
  const cx = Math.floor((x - dx0) / DC), cy = Math.floor((y - dy0) / DC);
  return cx >= 0 && cy >= 0 && cx < dw && cy < dh ? depthField[cy * dw + cx] : 1e9;
};

/**
 * Closed outlines of where `field` is at least `level` (marching squares), in map units from (ox, oy).
 * With `outsideHigh`, everything past the field counts as high, so the outlines only ring the low
 * places inside it (and the high region runs on past the field's edge with no outline there).
 */
function contours(field, w, h, cell, level, ox = 0, oy = 0, outsideHigh = false) {
  // One cell past the edge, water carries on deep and land stays land; one
  // more out, everything is shallow. So an outline that reaches the map's edge
  // closes just outside it, and never wraps round the land.
  const v = (x, y) => {
    if (x >= 0 && y >= 0 && x < w && y < h) return field[y * w + x];
    if (outsideHigh) return 1e9;
    if (x < -1 || y < -1 || x > w || y > h) return 0;
    const cx = Math.min(w - 1, Math.max(0, x)), cy = Math.min(h - 1, Math.max(0, y));
    return field[cy * w + cx] === 0 ? 0 : 1e9;
  };
  const pt = (x, y) => [ox + (x + 0.5) * cell, oy + (y + 0.5) * cell];
  const lerp = (a, b, va, vb) => { const t = (level - va) / (vb - va); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const segs = [];
  for (let y = -2; y <= h; y++) for (let x = -2; x <= w; x++) {
    const a = v(x, y), b = v(x + 1, y), c = v(x + 1, y + 1), d = v(x, y + 1);
    const idx = (a >= level ? 8 : 0) | (b >= level ? 4 : 0) | (c >= level ? 2 : 0) | (d >= level ? 1 : 0);
    if (idx === 0 || idx === 15) continue;
    const top = () => lerp(pt(x, y), pt(x + 1, y), a, b);
    const right = () => lerp(pt(x + 1, y), pt(x + 1, y + 1), b, c);
    const bottom = () => lerp(pt(x, y + 1), pt(x + 1, y + 1), d, c);
    const left = () => lerp(pt(x, y), pt(x, y + 1), a, d);
    const centerHigh = (a + b + c + d) / 4 >= level;
    const table = {
      1: [[left, bottom]], 2: [[bottom, right]], 3: [[left, right]], 4: [[top, right]],
      5: centerHigh ? [[left, top], [bottom, right]] : [[left, bottom], [top, right]],
      6: [[top, bottom]], 7: [[left, top]], 8: [[left, top]], 9: [[top, bottom]],
      10: centerHigh ? [[top, right], [left, bottom]] : [[top, left], [bottom, right]],
      11: [[top, right]], 12: [[left, right]], 13: [[bottom, right]], 14: [[left, bottom]],
    };
    for (const [p, q] of table[idx]) segs.push([p(), q()]);
  }
  // stitch segments that share ends into rings
  const key = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
  const ends = new Map();
  segs.forEach((sg, i) => { for (const e of [0, 1]) { const k = key(sg[e]); (ends.get(k) ?? ends.set(k, []).get(k)).push(i); } });
  const used = new Uint8Array(segs.length);
  const rings = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const ring = [segs[i][0], segs[i][1]];
    for (;;) {
      const next = (ends.get(key(ring[ring.length - 1])) || []).find((j) => !used[j]);
      if (next == null) break;
      used[next] = 1;
      const sg = segs[next];
      ring.push(key(sg[0]) === key(ring[ring.length - 1]) ? sg[1] : sg[0]);
    }
    // only closed outlines: an open one would be filled across whatever lies between its ends
    if (ring.length >= 8 && key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring);
    else if (ring.length >= 8) throw new Error(`depth outline at level ${level} does not close (${ring.length} points from ${ring[0]})`);
  }
  return rings;
}
/** Douglas-Peucker, then two rounds of Chaikin corner cutting, for soft outlines. */
function smoothRing(ring, tol = 1.2, rounds = 2) {
  const dp = (pts) => {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    let far = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const dd = Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
      if (dd > far) { far = dd; idx = i; }
    }
    return far > tol ? [...dp(pts.slice(0, idx + 1)).slice(0, -1), ...dp(pts.slice(idx))] : [a, b];
  };
  // a closed ring has the same first and last point, which Douglas-Peucker would read as a
  // line of no length: split it at the point farthest from the start and simplify each half
  const pts = ring.slice(0, -1);
  let fi = 0, fd = 0;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > fd) { fd = d; fi = i; } });
  let r = [...dp(pts.slice(0, fi + 1)).slice(0, -1), ...dp([...pts.slice(fi), pts[0]])];
  for (let k = 0; k < rounds; k++) {
    const out = [];
    for (let i = 0; i < r.length - 1; i++) {
      const [p, q] = [r[i], r[i + 1]];
      out.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]);
    }
    out.push(out[0]);
    r = out;
  }
  return r.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}
// band 1 from about 160 m out, band 2 from about 420 m (cells are 4 units)
// soft and coarse: a band edge out at sea needs no more than a point every few units
// Beyond the field it is all deep sea: each band is one shape out to far beyond any view, with
// holes where the water is shallower (round the land), so no band ends in an edge out at sea.
const farSea = [[dx0 - 20000, dy0 - 20000], [dx0 + 20000, dy0 - 20000], [dx0 + 20000, dy0 + 20000], [dx0 - 20000, dy0 + 20000]];
const depth = [6, 16].map((level, i) => ({ level: i + 1, rings: [farSea, ...contours(depthField, dw, dh, DC, level, dx0, dy0, true).map((r) => smoothRing(r, 3.5, 1).map(([x, y]) => [Math.round(x), Math.round(y)]))] }));

const rd = ([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
/** Where water meets land: every outline of the official map's land (islands, lakes and all). */
const coast = official.land.flatMap((p) => [p.outer, ...p.holes]).map((r) => [...r, r[0]]);

/**
 * Ocean beaches: stretches of coast with sand on the land side and open water
 * off it (well clear of the far shore), for the surf line and lifeguard towers.
 */
const beaches = [];
for (const line of coast) {
  let run = [];
  const flush = () => {
    const len = run.reduce((a, p, i) => (i ? a + dist(run[i - 1], p) : 0), 0);
    if (run.length >= 2 && len >= 25) {
      // the surf breaks a little way out: offset the line toward the water
      const [a, b] = [run[0], run[1]];
      const l = dist(a, b) || 1;
      const n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const side = isLand([m[0] + n[0] * 2, m[1] + n[1] * 2]) ? -1 : 1;
      beaches.push({ path: run.map(rd), surf: offsetPolyline(run, 3.5 * side).map(rd) });
    }
    run = [];
  };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const len = dist(a, b);
    if (len < 0.3) continue;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    if (isLand([m[0] + n[0] * 2, m[1] + n[1] * 2])) n = [-n[0], -n[1]];
    const sandy = cellAt(sandCells, [m[0] - n[0] * 2, m[1] - n[1] * 2]) === 1;
    const open = depthAt([m[0] + n[0] * 30, m[1] + n[1] * 30]) >= 6;
    if (sandy && open) {
      if (!run.length) run.push(a);
      run.push(b);
    } else flush();
  }
  flush();
}

// ------------------------------------------------------------ names on roads
/** A point and direction along a path, for a label set along it. */
function along(path, at) {
  const cum = cumulative(path);
  const d = Math.max(0, Math.min(cum[cum.length - 1], at));
  let i = 1;
  while (i < path.length - 1 && cum[i] < d) i++;
  const [a, b] = [path[i - 1], path[i]];
  let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  return { at: pointAt(path, cum, d).map((v) => Math.round(v * 10) / 10), angle: Math.round(angle) };
}
const roadNames = extra.roads.filter((r) => r.name).map((r) => ({ name: r.name, kind: r.kind, ...along(r.path, cumulative(r.path).at(-1) / 2) }));
// named bridges from the community map: set each on the road or bus route that crosses there,
// or on the official map's main road or highway there (the bridge itself)
const crossings = [...extra.roads.map((r) => r.path), ...busLines.map((l) => l.path), ...official.roads.highway, ...official.roads.major];
for (const b of features.bridges) {
  if (roadNames.some((r) => r.name === b.name)) continue;
  let best = null;
  for (const path of crossings) {
    const [x0, y0, x1, y1] = bbox([path]);
    if (b.at[0] < x0 - 15 || b.at[0] > x1 + 15 || b.at[1] < y0 - 15 || b.at[1] > y1 + 15) continue;
    const cum = cumulative(path);
    const pr = project(path, cum, b.at);
    if (pr.dist <= 15 && (!best || pr.dist < best.dist)) best = { dist: pr.dist, path, d: pr.d };
  }
  if (best) roadNames.push({ name: b.name, kind: 'bridge', ...along(best.path, best.d) });
}
// Lifeguard towers stand on the beach: the community map's spots are a block or so inland,
// so each moves onto the nearest ocean beach, just above the waterline; any with none close by are left out.
const lifeguards = [];
for (const t of features.lifeguards) {
  let best = null;
  for (const { path: bp } of beaches) {
    const pr = project(bp, cumulative(bp), t);
    if (pr.dist <= 25 && (!best || pr.dist < best.dist)) best = pr;
  }
  if (!best) continue;
  const p = best.point, d = dist(t, p) || 1;
  lifeguards.push(rd([p[0] + ((t[0] - p[0]) / d) * 1, p[1] + ((t[1] - p[1]) / d) * 1]));
}
const nearBeach = lifeguards.length;
console.log(`basemap: ${coast.length} stretches of coast, ${depth.map((d) => `${d.rings.length} depth-${d.level} outlines`).join(', ')}, ${beaches.length} ocean beaches (${nearBeach} of ${features.lifeguards.length} lifeguard towers by one), ${roadNames.length} road and bridge names`);

// ------------------------------------------------------------- Leonida
// Off-map stops stand where the community maps put their station or stop; the
// planner keeps their explicit minutes (stopDist stays null), so only walking
// and drawing use the positions.
// Each stands on the nearest of the official map's roads within 60 units (the datasets'
// positions can be a block or two off, and out on the edges of the state the fit is loosest).
const roadPoints = [...official.roads.highway, ...official.roads.major, ...official.roads.minor];
function nearestRoad(p, within) {
  let best = null, bd = within;
  for (const l of roadPoints) {
    const [x0, y0, x1, y1] = bbox([l]);
    if (p[0] < x0 - bd || p[0] > x1 + bd || p[1] < y0 - bd || p[1] > y1 + bd) continue;
    const pr = project(l, cumulative(l), p);
    if (pr.dist < bd) { bd = pr.dist; best = pr.point; }
  }
  return best && rd(best);
}
/** The nearest land within `within` units (a town's middle can be out in a swamp or a bay). */
function nearestLand(p, within) {
  if (isLand(p)) return p;
  let best = null, bd = within;
  const R = Math.ceil(within / GRID), cx = Math.floor((p[0] - gx0) / GRID), cy = Math.floor((p[1] - gy0) / GRID);
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
    if (x < 0 || y < 0 || x >= gw || y >= gh || landCells[y * gw + x] !== 1) continue;
    const q = [gx0 + (x + 0.5) * GRID, gy0 + (y + 0.5) * GRID];
    if (dist(p, q) < bd) { bd = dist(p, q); best = q; }
  }
  return best ? rd(best) : p;
}
// districts and the hand-curated places stand on land (a poster label can sit out on the water)
for (const d of districts) d.at = ashore(d.at, 40, true) || nearestLand(d.at, 40);
for (const p of places) p.at = ashore(p.at, 60, true) || nearestLand(p.at, 60);
/** True when a rider can walk from a to b without going more than `radius` units from a. */
function walkConnected(a, b, radius) {
  const cx = (q) => Math.floor((q[0] - gx0) / GRID), cy = (q) => Math.floor((q[1] - gy0) / GRID);
  const sx = cx(a), sy = cy(a), tx = cx(b), ty = cy(b), R = Math.ceil(radius / GRID);
  if (cellAt(walkCells, a) !== 1 || cellAt(walkCells, b) !== 1) return false;
  const seen = new Set([sy * gw + sx]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === tx && y === ty) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (Math.abs(nx - sx) > R || Math.abs(ny - sy) > R || nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
      const k = ny * gw + nx;
      if (seen.has(k) || walkCells[k] !== 1) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return false;
}
let snapped = 0;
for (const s of stops.values()) {
  const r = s.offmap && region.stops[s.id];
  if (!r) continue;
  // Bus stops on the nearest road a rider can walk to from where the datasets put them (not one
  // across the harbour); train stations stay where the datasets put them, on land.
  const start = nearestLand(r.at, 60);
  const road = s.kind === 'bus' ? nearestRoad(r.at, 60) : null;
  const on = road && walkConnected(start, road, 80) ? road : null;
  if (on && dist(on, r.at) > 0.5) snapped++;
  s.pos = on || start;
  if (r.approx) s.posApprox = true;
}
/**
 * The point nearest `p` that a rider can walk to from `from` (within `radius` units of `from`):
 * a town's middle out in the water goes to the shore its own stop stands on, not another islet.
 */
function nearestWalkableFrom(p, from, radius, landOnly = false) {
  const cx = (q) => Math.floor((q[0] - gx0) / GRID), cy = (q) => Math.floor((q[1] - gy0) / GRID);
  const sx = cx(from), sy = cy(from), R = Math.ceil(radius / GRID);
  if (!walkableAt(from)) return null;
  const seen = new Set([sy * gw + sx]);
  const queue = [[sx, sy]];
  let best = null, bd = Infinity;
  while (queue.length) {
    const [x, y] = queue.shift();
    const q = [gx0 + (x + 0.5) * GRID, gy0 + (y + 0.5) * GRID];
    const d = dist(q, p);
    if (d < bd && (!landOnly || landCells[y * gw + x] === 1)) { bd = d; best = q; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (Math.abs(nx - sx) > R || Math.abs(ny - sy) > R || nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
      const k = ny * gw + nx;
      if (seen.has(k) || walkCells[k] !== 1) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return best && rd(best);
}
// On the official map a stop traced on the poster can land a little way out on the water
// (a ferry pier, a stop by the shore), and a dataset's can land on a scrap of rock: each moves
// to the nearest walkable spot on a piece of some size, so walks to it do not end in the water.
let movedAshore = 0;
for (const s of stops.values()) {
  if (!s.pos) continue;
  // two stops that both start out on the water must not come ashore on the same spot
  const others = [...stops.values()].filter((o) => o !== s && o.pos).map((o) => o.pos);
  const q = ashore(s.pos, s.offmap ? 45 : 25, false, others);
  if (q && q !== s.pos) { s.pos = [round(q[0]), round(q[1])]; movedAshore++; }
}
// The railway traced from the official map runs whole across the state (scripts/trace-official.py):
// the train stations beyond Vice City stand on it, where the datasets put them a block or so off it.
const railway = roadGraph(official.rail, { snap: 1.4, bridge: 2.5 });
let onTrack = 0;
for (const s of stops.values()) {
  if (!s.offmap || s.kind !== 'station' || !s.pos) continue;
  const r = nearestOnGraph(railway, s.pos, 60);
  if (!r) continue;
  if (r.dist > 0.5) onTrack++;
  s.pos = [round(r.pt[0]), round(r.pt[1])];
}
// towns join the districts after the stops are named, so no Vice City stop is renamed after one
const towns = region.towns.map((t) => {
  // the middle of town where it is on land; out in the water, the nearest shore its own stop stands on
  const own = stops.get(`rb-${slug(t.name)}`)?.pos || stops.get(`st-${slug(t.name)}`)?.pos;
  const at = ashore(t.at, 0, true) || (own && nearestWalkableFrom(t.at, own, 160, true)) || ashore(t.at, 80, true) || nearestLand(t.at, 80);
  return { id: `town-${slug(t.name)}`, name: t.name, at, town: true, county: t.county };
});
const nearestTown = (pos) => towns.reduce((best, t) => (dist(t.at, pos) < dist(best.at, pos) ? t : best), towns[0]);
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Vice City's districts inside the area the poster shows; beyond it, whichever district or town is nearest. */
const districtFor = (pos) => {
  if (inRing(pos, viceCity)) return nearestDistrict(pos).id;
  const d = nearestDistrict(pos), t = nearestTown(pos);
  return dist(t.at, pos) < dist(d.at, pos) ? t.id : d.id;
};
for (const s of stops.values()) if (s.offmap && s.pos) s.district = districtFor(s.pos);
// Lines that leave Vice City: from where the traced path ends, through their
// off-map stations (and back again for a loop): regional buses along the
// official map's roads where a run of them links two stops, else straight.
// Drawn dashed: nobody has reported the actual route between towns.
// Trains run along the railway the whole way from their Vice City station
// (the poster draws only which way the line leaves): the stretch inside the
// area the poster shows is the line's path, the rest its legs.
let legsRouted = 0, legsAll = 0, railLegs = 0;
const railRouted = new Set();
function railLine(l, def) {
  const first = stops.get(l.stopIds[0]);
  const at = [first.pos, ...l.stopIds.slice(1).map((id) => stops.get(id).pos)];
  const on = at.map((p) => nearestOnGraph(railway, p, 60));
  if (on.some((x) => !x)) return false;
  const legs = [];
  for (let i = 1; i < at.length; i++) {
    const r = lineRoute(railway, on[i - 1], on[i]);
    if (!r) return false;
    const leg = [at[i - 1], ...r, at[i]].filter((p, k, a) => !k || dist(p, a[k - 1]) > 0.05);
    legs.push(simplifyLine(leg, 0.4).map(rd));
  }
  if (def.loop) return false;
  // the first leg: inside Vice City it is the path, from where it leaves on a leg
  const lead = legs[0];
  let k = 1;
  while (k < lead.length - 1 && inRing(lead[k], viceCity)) k++;
  l.path = lead.slice(0, k + 1);
  l.offLegs = [lead.slice(k), ...legs.slice(1)];
  l.offPath = l.offLegs.flatMap((leg, i) => (i ? leg.slice(1) : leg));
  legsAll += legs.length;
  railLegs += legs.length;
  railRouted.add(l);
  return true;
}
for (const l of outLines) {
  const def = other.lines.find((x) => x.id === l.id);
  const off = def?.stations.filter((st) => st.offmap) || [];
  if (!off.length) continue;
  const posOf = (st) => {
    const id = def.mode === 'regional' ? `rb-${slug(st.name)}` : `st-${slug(st.name)}`;
    return stops.get(id)?.pos;
  };
  const pts = off.map(posOf).filter(Boolean);
  if (pts.length !== off.length) throw new Error(`${l.id}: an off-map station has no position in data/region/region.json`);
  if (l.mode === 'rail' && railLine(l, def)) continue;
  const end = l.path[l.path.length - 1];
  const stopsOn = [end, ...pts, ...(def.loop ? [end] : [])];
  const G = l.mode === 'rail' ? null : roads;
  l.offLegs = stopsOn.slice(1).map((b, i) => {
    const a = stopsOn[i];
    legsAll++;
    const r = G && roadRoute(G, a, b);
    if (r) legsRouted++;
    return simplifyLine(r || [a, b], 0.4).map(rd);
  });
  l.offPath = l.offLegs.flatMap((leg, i) => (i ? leg.slice(1) : leg));
}
// a train now on the railway runs beside other lines than before: the first slot none of them uses
for (const l of railRouted) {
  const used = new Set(outLines.filter((o) => o !== l && o.mode !== 'regional' && overlap(l, o) > 18).map((o) => o.slot));
  l.slot = slotOrder.find((s) => !used.has(s)) ?? 0;
}
console.log(`Leonida: ${[...stops.values()].filter((s) => s.offmap && s.pos).length} off-map stops placed (${snapped} bus stops moved onto a road, ${onTrack} stations onto the railway; ${movedAshore} stops moved ashore), ${towns.length} towns, ${outLines.filter((l) => l.offPath).length} lines drawn beyond Vice City (${legsRouted} of ${legsAll - railLegs} bus legs along roads, ${railLegs} train legs along the railway)`);

// ------------------------------------------------------------ basemap tiles
// The traced official map is too much to draw (or download) at once. Close in,
// the map loads square tiles of it as you pan; far out it draws a simplified
// copy of the whole state. Both are written to public/basemap/ (not committed:
// every build makes them), named in network.json with a version for caching.
const TILE = 256;
const tileDir = join(root, 'public/basemap');
rmSync(tileDir, { recursive: true, force: true });
mkdirSync(join(tileDir, 't'), { recursive: true });
const POLYS = ['land', 'shallow', 'sand', 'green', 'urban'];
const LINES = { coast: coast, highway: official.roads.highway, major: official.roads.major, minor: official.roads.minor, rail: official.rail };
const tiles = new Map();
const tileAt = (tx, ty) => {
  const k = `${tx}_${ty}`;
  if (!tiles.has(k)) tiles.set(k, { tx, ty });
  return tiles.get(k);
};
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
for (const cls of POLYS) {
  for (const p of official[cls]) {
    const [x0, y0, x1, y1] = bbox([p.outer]);
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++) {
      const rect = [tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE];
      const outer = clipRing(p.outer, rect);
      if (outer.length < 3 || area(outer) < 0.05) continue;
      const holes = p.holes.map((h) => clipRing(h, rect)).filter((h) => h.length >= 3 && area(h) >= 0.05);
      const t = tileAt(tx, ty);
      (t[cls] ||= []).push([outer, ...holes].map((r) => flat(r, rect[0], rect[1])));
    }
  }
}
for (const [cls, lines] of Object.entries(LINES)) {
  for (const line of lines) {
    const [x0, y0, x1, y1] = bbox([line]);
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) for (let ty = Math.floor(y0 / TILE); ty <= Math.floor(y1 / TILE); ty++) {
      const rect = [tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE];
      for (const piece of clipLine(line, rect)) {
        const t = tileAt(tx, ty);
        (t[cls] ||= []).push(flat(piece, rect[0], rect[1]));
      }
    }
  }
}
const version = createHash('sha256').update(JSON.stringify(official)).update(String(TILE)).digest('hex').slice(0, 10);
let tileBytes = 0;
for (const [k, { tx, ty, ...t }] of tiles) {
  const body = JSON.stringify(t);
  tileBytes += body.length;
  writeFileSync(join(tileDir, 't', `${k}.json`), body);
}
// far out: the whole state, simplified; minor roads left out
const simpleLines = (lines, tol, min) => lines.map((l) => simplifyLine(l, tol)).filter((l) => l.length >= 2 && dist(l[0], l[l.length - 1]) + (l.length > 2 ? 1 : 0) >= min);
// in whole units: far out a unit is a pixel or less; its coastline is the land's own outline (styles.css)
const ints = (pts) => { const out = []; for (const [x, y] of pts) out.push(Math.round(x), Math.round(y)); return out; };
const polys = (ps, tol, min) => simplifyPolygons(ps, tol, min).map((p) => [p.outer, ...p.holes].map(ints));
const coarse = {
  land: polys(official.land, 1.6, 30),
  shallow: polys(official.shallow, 2.4, 200),
  sand: polys(official.sand, 1.6, 40),
  green: polys(official.green, 2.0, 150),
  urban: polys(official.urban, 2.0, 150),
  highway: simpleLines(official.roads.highway, 1.4, 8).map(ints),
  major: simpleLines(official.roads.major, 1.8, 14).map(ints),
  rail: simpleLines(official.rail, 1.4, 8).map(ints),
};
const coarseBody = JSON.stringify(coarse);
writeFileSync(join(tileDir, 'coarse.json'), coarseBody);
console.log(`official map: ${tiles.size} tiles of ${TILE} units (${Math.round(tileBytes / 1024)} KB), whole-state copy ${Math.round(coarseBody.length / 1024)} KB, walk grid ${gw}x${gh} (${Math.round(walkRle.join(',').length / 1024)} KB)`);

// ------------------------------------------------------------------ output
const placesOut = [
  ...places.map((p) => ({ ...p, district: p.district || districtFor(p.at) })),
  // in-game places from the community maps (scripts/import-pois.mjs); the game coordinates stay in data/ only
  ...pois.map(({ game, srcId, also, ...p }) => ({ ...p, district: districtFor(p.at) })),
];
const network = {
  schema: 1,
  scaleMetersPerUnit: SCALE_M_PER_UNIT,
  gameSecondsPerRealSecond: 10, // 6 real seconds per in-game minute
  // Vice City, the area the transit poster shows, as a box in map units
  bounds: [bbox([viceCity]).slice(0, 2).map(Math.floor), bbox([viceCity]).slice(2).map(Math.ceil)],
  modes: MODE_DEFAULTS,
  lines: outLines,
  stops: [...stops.values()],
  districts: [...districts, ...towns],
  places: placesOut,
  region: { bounds: panBounds, viceCity, counties: region.counties, nature: region.nature.map(({ name, kind, at }) => ({ name, kind, at })) },
  basemap: {
    // the traced official map (public/basemap/): a simplified whole-state copy, and tiles for close in
    official: { version, tile: TILE, tiles: [...tiles.keys()].sort(), fromZoom: 0.5 },
    depth,
    // the surf off the sandy beaches (the beaches themselves are on the official map)
    beaches: beaches.map(({ surf }) => ({ surf: simplifyLine(surf, 0.8).map(([x, y]) => [Math.round(x * 2) / 2, Math.round(y * 2) / 2]) })),
    names: roadNames,
    // from the gtadb.org community map (scripts/import-features.mjs)
    waterNames: features.water.map(({ name, kind, at }) => ({ name, kind, at })),
    parks: features.parks.map(({ name, at }) => ({ name, at })),
    marinas: features.marinas.map(({ name, at }) => ({ name, at })),
    lifeguards,
  },
  walkGrid: { cell: GRID, x0: gx0, y0: gy0, w: gw, h: gh, rows: walkRle },
};
const outDir = join(root, 'src/generated');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'network.json'), JSON.stringify(network));
const nOn = network.stops.filter((s) => !s.offmap).length;
console.log(`network.json: ${outLines.length} lines, ${network.stops.length} stops (${nOn} on map), ${places.length} places, ${pois.length} in-game places`);
for (const l of outLines) console.log(`  ${l.id.padEnd(7)} ${String(l.stopIds.length).padStart(3)} stops  slot ${l.slot}`);
