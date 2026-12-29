#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Imports map features (a bay and the ocean to name, parks, marinas, named
// bridges and the lifeguard towers that mark the beach) from the gtadb.org
// landmarks dataset (CC BY 4.0), and writes data/pois/features.json.
//
//   node scripts/import-features.mjs                 download the pinned commit
//   node scripts/import-features.mjs --from <dir>    use a local copy (<dir>/landmarks.json)
//
// Positions are fitted onto the poster map with the same thin-plate spline as
// the in-game places (scripts/import-pois.mjs). Only names and positions are
// taken. Features the poster map has no water or land for (the rivers, canals
// and lakes it does not draw) are left out rather than labeled on the wrong ground.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, fitTransform, loadSource } from './import-pois.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const r1 = (v) => Math.round(v * 10) / 10;
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The water as a grid of cells with their distance from land, for placing labels in open water. */
function waterGrid(water, [[x0, y0], [x1, y1]], cell = 3) {
  const w = Math.ceil((x1 - x0) / cell), h = Math.ceil((y1 - y0) / cell);
  const wet = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = [x0 + (x + 0.5) * cell, y0 + (y + 0.5) * cell];
    wet[y * w + x] = water.some((wa) => inRing(p, wa.outer) && !wa.holes.some((hh) => inRing(p, hh))) ? 1 : 0;
  }
  // two-pass chamfer distance to the nearest land cell, in cells
  const dist = new Float32Array(w * h).fill(1e9);
  for (let i = 0; i < w * h; i++) if (!wet[i]) dist[i] = 0;
  const pass = (ys, xs, nb) => {
    for (const y of ys) for (const x of xs) {
      const i = y * w + x;
      for (const [dx, dy, c] of nb) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        dist[i] = Math.min(dist[i], dist[ny * w + nx] + c);
      }
    }
  };
  const range = (n) => [...Array(n).keys()];
  pass(range(h), range(w), [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]);
  pass(range(h).reverse(), range(w).reverse(), [[1, 0, 1], [0, 1, 1], [1, 1, 1.414], [-1, 1, 1.414]]);
  const at = (p) => {
    const x = Math.floor((p[0] - x0) / cell), y = Math.floor((p[1] - y0) / cell);
    return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1;
  };
  return {
    isWater: (p) => at(p) >= 0 && wet[at(p)] === 1,
    /** the open-water spot farthest from land within `radius` of a point */
    openWaterNear(p, radius) {
      let best = null, bd = 0;
      const R = Math.ceil(radius / cell);
      const cx = Math.floor((p[0] - x0) / cell), cy = Math.floor((p[1] - y0) / cell);
      for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h || (x - cx) ** 2 + (y - cy) ** 2 > R * R) continue;
        if (dist[y * w + x] > bd) { bd = dist[y * w + x]; best = [x0 + (x + 0.5) * cell, y0 + (y + 0.5) * cell]; }
      }
      return best;
    },
    /** the nearest water within `radius`, for a marina drawn on the shore */
    waterNear(p, radius) {
      if (this.isWater(p)) return p;
      let best = null, bd = Infinity;
      const R = Math.ceil(radius / cell);
      const cx = Math.floor((p[0] - x0) / cell), cy = Math.floor((p[1] - y0) / cell);
      for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h || !wet[y * w + x]) continue;
        const q = [x0 + (x + 0.5) * cell, y0 + (y + 0.5) * cell];
        if (d2(p, q) < bd && d2(p, q) <= radius) { bd = d2(p, q); best = q; }
      }
      return best;
    },
  };
}

async function main() {
  const fromIdx = process.argv.indexOf('--from');
  const from = fromIdx > 0 ? process.argv[fromIdx + 1] : null;
  const gtadb = await loadSource(SOURCES.gtadb, from);
  const cp = read('data/pois/control-points.json');
  const { water } = read('data/basemap.water.json');
  const bounds = read('src/generated/network.json').bounds;
  const [[bx0, by0], [bx1, by1]] = bounds;
  const toPoster = fitTransform(cp);
  const grid = waterGrid(water, bounds);
  const inside = (p) => p[0] >= bx0 && p[1] >= by0 && p[0] <= bx1 && p[1] <= by1;

  const entries = Object.entries(gtadb)
    .filter(([, v]) => Array.isArray(v) && typeof v[0] === 'string' && Array.isArray(v[1]))
    .map(([key, v]) => {
      const parts = v[0].split(',').map((x) => x.trim());
      const tags = Array.isArray(v[6]) ? v[6] : [];
      const raw = parts[0].replace(/^"|"$/g, '');
      // "?" alone is an unnamed spot; a name ending in "?" is one gtadb is not sure of
      return { key, name: raw, unsure: raw !== '?' && raw.endsWith('?'), area: parts[1] || '', tags, at: toPoster(v[1][0], v[1][1]) };
    })
    .filter((e) => !e.unsure && !e.tags.includes('demolished') && !e.tags.includes('//not-on-the-map'));
  const ref = (e) => ({ src: 'gtadb', srcId: e.key });

  // Water to name: the bay among the islands, and the ocean east of the beaches.
  const waterLabels = [];
  const bayPoints = entries.filter((e) => e.tags.includes('natural') && (e.name === 'Catalan Bay' || (e.name === '?' && e.area === 'Catalan Bay')) && inside(e.at) && grid.isWater(e.at));
  if (bayPoints.length) {
    const c = [bayPoints.reduce((a, e) => a + e.at[0], 0) / bayPoints.length, bayPoints.reduce((a, e) => a + e.at[1], 0) / bayPoints.length];
    const at = grid.openWaterNear(c, 80);
    if (at) waterLabels.push({ id: 'gtadb-catalan-bay', name: 'Catalan Bay', at: at.map(r1), kind: 'bay', ...ref(bayPoints.find((e) => e.name === 'Catalan Bay') || bayPoints[0]) });
  }
  const ocean = entries.find((e) => e.name === 'Atlantic Ocean' && e.tags.includes('natural'));
  if (ocean) {
    // it lies off the map to the east: name the open water at the map's eastern edge, level with it
    const p = [bx1 - 20, Math.min(by1 - 60, Math.max(by0 + 60, ocean.at[1]))];
    const at = grid.openWaterNear(p, 60);
    if (at) waterLabels.push({ id: 'gtadb-atlantic-ocean', name: 'Atlantic Ocean', at: at.map(r1), kind: 'ocean', ...ref(ocean) });
  }

  // Parks: named green spaces on land ("Park, Downtown" is just a park)
  const parks = entries
    .filter((e) => /(^|\s)Park$/.test(e.name) && !/Car Park|Tennis|Stadium/.test(e.name) && inside(e.at) && !grid.isWater(e.at))
    .map((e) => ({ id: `gtadb-${e.key.toLowerCase()}`, name: e.name, at: e.at.map(r1), ...ref(e) }));

  // Marinas: on the water's edge
  const marinas = entries
    .filter((e) => e.tags.includes('marina') && inside(e.at))
    .map((e) => ({ e, at: grid.waterNear(e.at, 12) }))
    .filter((x) => x.at)
    .map(({ e, at }) => ({ id: `gtadb-${e.key.toLowerCase()}`, name: e.name && e.name !== '?' ? e.name.replace(/, .*$/, '') : 'Marina', at: at.map(r1), ...ref(e) }));

  // Bridges with names of their own (plain "Bridge" and train bridges are left out)
  const bridges = entries
    .filter((e) => /\b(Bridge|Causeway)$/.test(e.name) && !/^(Bridge|Train Bridge)$/.test(e.name) && !e.tags.includes('unconfirmed') && inside(e.at))
    .map((e) => ({ id: `gtadb-${e.key.toLowerCase()}`, name: e.name, at: e.at.map(r1), ...ref(e) }));

  // Lifeguard towers stand along the ocean beach
  const lifeguards = entries.filter((e) => e.name === 'Lifeguard Tower' && inside(e.at)).map((e) => e.at.map(r1));

  const s = SOURCES.gtadb;
  const file = {
    _comment: 'Generated by scripts/import-features.mjs from the source below. Do not edit by hand: run npm run features. Positions are game coordinates fitted onto the poster map, so they can be off by a block.',
    source: { name: s.name, by: s.by, site: s.site, commit: s.commit, license: s.license, attribution: s.attribution },
    water: waterLabels,
    parks: parks.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    marinas: marinas.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    bridges: bridges.sort((a, b) => a.name.localeCompare(b.name)),
    lifeguards: lifeguards.sort((a, b) => a[1] - b[1] || a[0] - b[0]),
  };
  const json = JSON.stringify(file, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, '[$1, $2]');
  writeFileSync(join(root, 'data/pois/features.json'), json + '\n');
  console.log(`features.json: ${waterLabels.length} water names, ${parks.length} parks, ${marinas.length} marinas, ${bridges.length} bridges, ${lifeguards.length} lifeguard towers`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
