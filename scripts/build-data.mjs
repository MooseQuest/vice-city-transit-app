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
import { cumulative, project, pointAt, dist, intersections, offsetPolyline } from '../src/shared/geo.js';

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
const features = read('data/pois/features.json');
// Leonida beyond the poster (scripts/import-region.mjs): stop positions, towns, counties, natural features
const region = read('data/region/region.json');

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

// --------------------------------------------------------- depth and beaches
// Both come from the coastline alone. Depth: water farther from land is drawn
// a shade deeper, in two bands traced around a distance-from-land field.
// Beaches: the stretches of coast that face the open Atlantic, with nothing
// but water between them and the map's eastern edge.
const DC = 3; // cell size, poster units
const dw = Math.ceil(840 / DC), dh = Math.ceil(1020 / DC);
const wetAll = (p) => basemapWater.some((w) => inRing(p, w.outer) && !w.holes.some((h) => inRing(p, h)));
const depthField = new Float32Array(dw * dh).fill(1e9);
for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) if (!wetAll([(x + 0.5) * DC, (y + 0.5) * DC])) depthField[y * dw + x] = 0;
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

/** Closed outlines of where `field` is at least `level` (marching squares), in poster units. */
function contours(field, w, h, cell, level) {
  // One cell past the edge, water carries on deep and land stays land; one
  // more out, everything is shallow. So an outline that reaches the map's edge
  // closes just outside it, and never wraps round the land.
  const v = (x, y) => {
    if (x >= 0 && y >= 0 && x < w && y < h) return field[y * w + x];
    if (x < -1 || y < -1 || x > w || y > h) return 0;
    const cx = Math.min(w - 1, Math.max(0, x)), cy = Math.min(h - 1, Math.max(0, y));
    return field[cy * w + cx] === 0 ? 0 : 1e9;
  };
  const pt = (x, y) => [(x + 0.5) * cell, (y + 0.5) * cell];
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
function smoothRing(ring, tol = 1.2) {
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
  for (let k = 0; k < 2; k++) {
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
// band 1 from about 170 m out, band 2 from about 450 m (cells are 3 units of 7 m)
// a band that reaches the poster's east edge carries on over the open sea east of it (clipped to the traced area later)
const eastward = ([x, y]) => [x > 840 ? 1400 : x, y];
const depth = [8, 21].map((level, i) => ({ level: i + 1, rings: contours(depthField, dw, dh, DC, level).map((r) => smoothRing(r).map(eastward)) }));

const rd = ([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
const onMap = ([x, y]) => x >= 0 && y >= 0 && x <= 840 && y <= 1020;
/**
 * Where water meets land: the edges of the water shapes with dry land on the
 * other side. Seams between two water shapes (the open-sea extensions, the
 * strips past the poster's frame) are left out, so nothing draws a shoreline
 * out at sea.
 */
const coast = [];
for (const w of basemapWater) {
  const inThis = (p) => inRing(p, w.outer) && !w.holes.some((h) => inRing(p, h));
  for (const ring of [w.outer, ...w.holes]) {
    const runs = [];
    let run = [];
    let firstCoast = false, lastCoast = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = dist(a, b);
      let isCoast = false;
      if (len > 1e-6) {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
        const p1 = [m[0] + n[0] * 1.2, m[1] + n[1] * 1.2], p2 = [m[0] - n[0] * 1.2, m[1] - n[1] * 1.2];
        const other = inThis(p1) ? p2 : p1;
        isCoast = onMap(other) && !wetAll(other);
      }
      if (i === 0) firstCoast = isCoast;
      if (i === ring.length - 1) lastCoast = isCoast;
      if (isCoast) {
        if (!run.length) run.push(a);
        run.push(b);
      } else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    // a run that goes round past the ring's first vertex is one stretch of coast
    if (runs.length > 1 && firstCoast && lastCoast) runs[0] = [...runs.pop(), ...runs[0].slice(1)];
    for (const r of runs) if (r.length >= 2) coast.push(r.map(rd));
  }
}

/** Coast that faces the open ocean: a straight look east from just offshore meets no land. */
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
      const side = wetAll([m[0] + n[0] * 2, m[1] + n[1] * 2]) ? 1 : -1;
      beaches.push({ path: run.map(rd), surf: offsetPolyline(run, 3.5 * side).map(rd) });
    }
    run = [];
  };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const len = dist(a, b);
    if (len < 0.5) continue;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    if (!wetAll([m[0] + n[0] * 1.5, m[1] + n[1] * 1.5])) n = [-n[0], -n[1]];
    // three parallel looks east, so a narrow gap between two shores does not count as open sea
    let open = n[0] > 0.25;
    for (const dy of [-3, 0, 3]) for (let x = m[0] + n[0] * 3; open && x < 840; x += 1.5) if (!wetAll([x, m[1] + n[1] * 3 + dy])) open = false;
    if (open) {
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
// named bridges from the community map: set each on the road or bus route that crosses there
const crossings = [...extra.roads.map((r) => r.path), ...busLines.map((l) => l.path)];
for (const b of features.bridges) {
  if (roadNames.some((r) => r.name === b.name)) continue;
  let best = null;
  for (const path of crossings) {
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
for (const s of stops.values()) {
  const r = s.offmap && region.stops[s.id];
  if (!r) continue;
  s.pos = r.at;
  if (r.approx) s.posApprox = true;
}
// towns join the districts after the stops are named, so no Vice City stop is renamed after one
const towns = region.towns.map((t) => ({ id: `town-${slug(t.name)}`, name: t.name, at: t.at, town: true, county: t.county }));
const nearestTown = (pos) => towns.reduce((best, t) => (dist(t.at, pos) < dist(best.at, pos) ? t : best), towns[0]);
const inPoster = ([x, y]) => x >= 0 && y >= 0 && x <= 840 && y <= 1020;
/** Vice City's districts inside the poster; beyond it, whichever district or town is nearest. */
const districtFor = (pos) => {
  if (inPoster(pos)) return nearestDistrict(pos).id;
  const d = nearestDistrict(pos), t = nearestTown(pos);
  return dist(t.at, pos) < dist(d.at, pos) ? t.id : d.id;
};
for (const s of stops.values()) if (s.offmap && s.pos) s.district = districtFor(s.pos);
// Lines that leave the poster: from where the traced path ends, straight through
// their off-map stations (and back again for a loop). Drawn dashed: the route
// between towns is not traced.
for (const l of outLines) {
  const def = other.lines.find((x) => x.id === l.id);
  const off = def?.stations.filter((st) => st.offmap) || [];
  if (!off.length) continue;
  const posOf = (st) => {
    const id = def.mode === 'regional' ? `rb-${slug(st.name)}` : `st-${slug(st.name)}`;
    return region.stops[id]?.at;
  };
  const pts = off.map(posOf).filter(Boolean);
  if (pts.length !== off.length) throw new Error(`${l.id}: an off-map station has no position in data/region/region.json`);
  const end = l.path[l.path.length - 1];
  l.offPath = [end, ...pts, ...(def.loop ? [end] : [])];
}
console.log(`Leonida: ${[...stops.values()].filter((s) => s.offmap && s.pos).length} off-map stops placed, ${towns.length} towns, ${outLines.filter((l) => l.offPath).length} lines drawn beyond the poster`);

/**
 * Clip a ring to the traced poster (Sutherland-Hodgman against its rectangle).
 * Beyond the poster the map has no coastline, so no water is drawn there:
 * the open-sea strips that carried the water past the frame would show as
 * slabs on the neutral backdrop.
 */
// the traced area: the poster, and the open Atlantic east of it (Vice Beach faces nothing but sea)
const TRACED = [[0, 0], [1400, 1020]];
function clipToPoster(ring) {
  const [[, ], [tx1]] = TRACED;
  const edges = [
    [(p) => p[0] >= 0, (a, b) => [0, a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= tx1, (a, b) => [tx1, a[1] + ((b[1] - a[1]) * (tx1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= 0, (a, b) => [a[0] + ((b[0] - a[0]) * (0 - a[1])) / (b[1] - a[1]), 0]],
    [(p) => p[1] <= 1020, (a, b) => [a[0] + ((b[0] - a[0]) * (1020 - a[1])) / (b[1] - a[1]), 1020]],
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i], b = input[(i + 1) % input.length];
      if (inside(b)) {
        if (!inside(a)) out.push(cut(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out.map(rd);
}
const drawnWater = basemapWater
  .map((w) => ({ outer: clipToPoster(w.outer), holes: w.holes.map(clipToPoster).filter((h) => h.length >= 3) }))
  .filter((w) => w.outer.length >= 3);
const drawnDepth = depth.map((d) => ({ level: d.level, rings: d.rings.map(clipToPoster).filter((r) => r.length >= 3) }));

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
  bounds: [[0, 0], [840, 1020]],
  modes: MODE_DEFAULTS,
  lines: outLines,
  stops: [...stops.values()],
  districts: [...districts, ...towns],
  places: placesOut,
  region: { bounds: region.bounds, traced: TRACED, counties: region.counties, nature: region.nature.map(({ name, kind, at }) => ({ name, kind, at })) },
  basemap: {
    water: drawnWater,
    roads: extra.roads,
    areas: extra.areas,
    coast,
    depth: drawnDepth,
    beaches,
    names: roadNames,
    // from the gtadb.org community map (scripts/import-features.mjs)
    waterNames: features.water.map(({ name, kind, at }) => ({ name, kind, at })),
    parks: features.parks.map(({ name, at }) => ({ name, at })),
    marinas: features.marinas.map(({ name, at }) => ({ name, at })),
    lifeguards,
  },
  walkGrid: { cell: GRID, w: gw, h: gh, rows: walkRle },
};
const outDir = join(root, 'src/generated');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'network.json'), JSON.stringify(network));
const nOn = network.stops.filter((s) => !s.offmap).length;
console.log(`network.json: ${outLines.length} lines, ${network.stops.length} stops (${nOn} on map), ${places.length} places, ${pois.length} in-game places`);
for (const l of outLines) console.log(`  ${l.id.padEnd(7)} ${String(l.stopIds.length).padStart(3)} stops  slot ${l.slot}`);
