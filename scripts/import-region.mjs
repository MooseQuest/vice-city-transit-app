#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Imports Leonida beyond the Vice City poster: where the regional stations and
// stops are, the towns and counties, and the named lakes, mountains, rivers,
// keys and bays. From the two community map datasets (both CC BY 4.0), into
// data/region/region.json.
//
//   node scripts/import-region.mjs                 download the pinned commits
//   node scripts/import-region.mjs --from <dir>    use local copies
//
// Positions go through the statewide transform (scripts/import-pois.mjs):
// the Vice City spline inside the poster, an affine fit beyond it. No
// coastline is made up: the datasets have points, not shapes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, fitStatewide, loadSource } from './import-pois.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const r1 = (v) => Math.round(v * 10) / 10;
const pt = (p) => p.map(r1);
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/**
 * Where each off-map stop of ours stands, by the entry that marks it in a
 * dataset. A train station or a bus stop where one is listed; otherwise the
 * place itself, marked approximate. `near` picks between entries that share a
 * name (Palmetto Ave has stops in two towns).
 */
const STOPS = {
  'st-breakwater-quarry': { src: 'gtadb', name: '?, Breakwater Quarry, Mariana County', approx: 'no station is listed: the quarry itself' },
  'st-capri': { src: 'ogm', type: 'Station', name: 'Capri Train Station' },
  'st-port-gellhorn': { src: 'ogm', type: 'Station', name: 'Port Gellhorn Train Station' },
  'st-draper-island': { src: 'ogm', type: 'Station', name: 'Draper Island Train Station' },
  'st-grayson': { src: 'ogm', type: 'Station', name: 'Grayson Station' },
  'st-millport': { src: 'ogm', type: 'Station', name: 'Millport Train Station' },
  'st-ambrosia': { src: 'ogm', type: 'Station', name: 'Ambrosia Station' },
  'st-waning-sands': { src: 'ogm', type: 'Station', name: 'Waning Sands Train Station' },
  'rb-grassrivers': { src: 'gtadb-area', name: 'Grassrivers', approx: 'no stop is listed: the one Grassrivers landmark' },
  'rb-port-gellhorn': { src: 'ogm', type: 'Bus stop', name: 'US-9 - A', near: 'Port Gellhorn' },
  'rb-ambrosia': { src: 'ogm', type: 'Bus stop', name: 'US-35', near: 'Ambrosia' },
  'rb-hamlet': { src: 'ogm', type: 'Bus stop', name: 'Palmetto Ave - A', near: 'Hamlet' },
  'rb-key-lento': { src: 'ogm', type: 'Bus stop', name: 'Sunbelt Hwy - B', near: 'Key Lento' },
  'rb-southwind': { src: 'ogm', type: 'Bus stop', name: 'Queen Palm Ave', near: 'Southwind' },
};

/** Towns to name, with their county. Centres are the median of the landmarks gtadb places in them. */
const TOWNS = [
  ['Port Gellhorn', 'Kelly County'],
  ['Draper Island', 'Kelly County'],
  ['Ambrosia', 'Kelly County'],
  ['Capri', 'Mariana County'],
  ['Watson Bay', 'Mariana County'],
  ['Breakwater Quarry', 'Mariana County'],
  ['Grassrivers', 'Mariana County'],
  ['Hamlet', 'Vice-Dale County'],
  ['Key Lento', 'Leonida Keys'],
  ['Southwind', 'Leonida Keys'],
  ['Waning Sands', 'Leonard County'],
  ['Belville', 'Leonard County'],
  ['Emerald Springs', 'Leonard County'],
  ['Buckskin', 'Leonard County'],
  ['Millport', 'Lummox County'],
  ['Grayson', 'Lummox County'],
  ['Bonanza', 'Lummox County'],
];
const COUNTIES = ['Lummox County', 'Kelly County', 'Leonard County', 'Mariana County'];

/** What kind of natural feature a name is, for its symbol and label style. */
function natureKind(name) {
  if (/^(Mount|Mt\.?)\b|\b(Hill|Ridge|Canyon|Hills)$/i.test(name)) return 'peak';
  if (/\b(Lake|Reservoir|Springs?)\b/i.test(name)) return 'lake';
  if (/\b(River|Creek|Canal|Waterfall)\b/i.test(name)) return 'river';
  if (/\b(Bay|Cove|Inlet|Gulf|Straits?|Ocean|Sound)\b/i.test(name)) return 'bay';
  if (/\b(Island|Islands|Key|Keys|Peninsula|Sandbars)\b/i.test(name)) return 'island';
  if (/\b(Park|Forest|Swamp)\b/i.test(name)) return 'park';
  return null;
}

async function main() {
  const fromIdx = process.argv.indexOf('--from');
  const from = fromIdx > 0 ? process.argv[fromIdx + 1] : null;
  const [ogm, gtadb] = await Promise.all([loadSource(SOURCES.ogm, from), loadSource(SOURCES.gtadb, from)]);
  const cp = read('data/pois/control-points.json');
  const toMap = fitStatewide(cp);
  const inPoster = ([x, y]) => x >= 0 && y >= 0 && x <= 840 && y <= 1020;

  const gt = Object.entries(gtadb)
    .filter(([, v]) => Array.isArray(v) && typeof v[0] === 'string' && Array.isArray(v[1]) && Number.isFinite(v[1][0]) && Number.isFinite(v[1][1]))
    .map(([key, v]) => {
      const parts = v[0].split(',').map((x) => x.trim());
      return { key, full: v[0], name: parts[0].replace(/^"|"$/g, ''), areas: parts.slice(1), tags: Array.isArray(v[6]) ? v[6] : [], game: v[1] };
    })
    .filter((e) => !e.tags.includes('demolished'));
  const og = ogm.filter((e) => typeof e.x === 'number' && typeof e.y === 'number').map((e) => ({ ...e, game: [e.x * 32 - 16384, 16384 - e.y * 32] }));

  // town centres, in game metres
  const townGame = {};
  for (const [name] of TOWNS) {
    const pts = gt.filter((e) => e.areas.includes(name)).map((e) => e.game);
    if (pts.length) townGame[name] = [median(pts.map((p) => p[0])), median(pts.map((p) => p[1]))];
  }
  const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  const stops = {};
  for (const [id, s] of Object.entries(STOPS)) {
    let hit = null;
    if (s.src === 'ogm') {
      const cands = og.filter((e) => e.type === s.type && e.name === s.name);
      const near = s.near && townGame[s.near];
      hit = near ? cands.sort((a, b) => d2(a.game, near) - d2(b.game, near))[0] : cands[0];
      if (hit) stops[id] = { at: pt(toMap(...hit.game)), from: `Open GTA 6 Map: ${s.type} "${s.name}"`, srcId: hit.id };
    } else if (s.src === 'gtadb') {
      hit = gt.find((e) => e.full === s.name);
      if (hit) stops[id] = { at: pt(toMap(...hit.game)), from: `gtadb.org: "${s.name}"`, srcId: hit.key, approx: s.approx };
    } else if (s.src === 'gtadb-area') {
      const g = townGame[s.name];
      if (g) stops[id] = { at: pt(toMap(...g)), from: `gtadb.org: landmarks in ${s.name}`, approx: s.approx };
    }
    if (!stops[id]) throw new Error(`${id}: no "${s.name}" in the ${s.src} data`);
  }

  const towns = TOWNS.filter(([name]) => townGame[name]).map(([name, county]) => ({
    name,
    county,
    at: pt(toMap(...townGame[name])),
    landmarks: gt.filter((e) => e.areas.includes(name)).length,
  }));

  const counties = COUNTIES.map((name) => {
    const pts = gt.filter((e) => e.areas.includes(name)).map((e) => e.game);
    return { name, at: pt(toMap(median(pts.map((p) => p[0])), median(pts.map((p) => p[1])))) };
  });

  // named natural features beyond the poster (inside it, the traced map and the features import cover them)
  const seen = new Set();
  const nature = [];
  for (const e of gt) {
    if (!e.tags.includes('natural') || e.tags.includes('unconfirmed') || e.name === '?' || e.name.endsWith('?')) continue;
    const kind = natureKind(e.name);
    if (!kind || /^(Lake|River|Canal|Cove|Peninsula|Waterfall)$/i.test(e.name)) continue; // a bare "Lake" names nothing
    // the open sea around the state: with no coastline drawn, its name would float over nothing
    if (/\b(Ocean|Gulf|Straits?)\b/.test(e.name)) continue;
    const at = toMap(...e.game);
    if (inPoster(at) || seen.has(e.name)) continue;
    seen.add(e.name);
    nature.push({ name: e.name, kind, at: pt(at), src: 'gtadb', srcId: e.key });
  }
  nature.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

  // how far Leonida reaches, from everything in both datasets, with a margin
  const all = [...gt.map((e) => toMap(...e.game)), ...og.map((e) => toMap(...e.game))];
  const xs = all.map((p) => p[0]).sort((a, b) => a - b), ys = all.map((p) => p[1]).sort((a, b) => a - b);
  // trim the outermost 0.2% so a stray point far out at sea does not set the frame
  const q = (a, f) => a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * f)))];
  const pad = 120;
  const bounds = [[Math.floor(q(xs, 0.002) - pad), Math.floor(q(ys, 0.002) - pad)], [Math.ceil(q(xs, 0.998) + pad), Math.ceil(q(ys, 0.998) + pad)]];

  const src = (s) => ({ name: s.name, by: s.by, site: s.site, commit: s.commit, license: s.license, attribution: s.attribution });
  const file = {
    _comment:
      'Generated by scripts/import-region.mjs from the sources below. Do not edit by hand: run npm run region. Positions are game coordinates mapped onto the poster grid (spline inside the poster, affine fit beyond), so they can be off by a block. There is no coastline: the datasets have points, not shapes.',
    sources: { ogm: src(SOURCES.ogm), gtadb: src(SOURCES.gtadb) },
    bounds,
    stops,
    towns,
    counties,
    nature,
  };
  const json = JSON.stringify(file, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, '[$1, $2]');
  mkdirSync(join(root, 'data/region'), { recursive: true });
  writeFileSync(join(root, 'data/region/region.json'), json + '\n');
  const byKind = {};
  for (const n of nature) byKind[n.kind] = (byKind[n.kind] || 0) + 1;
  console.log(`region.json: ${Object.keys(stops).length} stops placed, ${towns.length} towns, ${counties.length} counties, ${nature.length} natural features (${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(', ')}); bounds ${JSON.stringify(bounds)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
