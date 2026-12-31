#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Imports in-game points of interest (shops, garages, jobs, activities) from two
// community map datasets, both CC BY 4.0, and writes data/pois/pois.json.
//
//   node scripts/import-pois.mjs                 download the pinned commits
//   node scripts/import-pois.mjs --from <dir>    use local copies instead
//                                                (<dir>/landmarks.json, <dir>/locations.json)
//
// The datasets use game-world metres, fitted onto the official Leonida map
// (scripts/official.mjs). Points that land in the water are moved to the
// nearest walkable spot close by, or dropped. Hand corrections live in
// data/pois/overrides.json (positions there are map units).
// Only names, positions and types are taken: no descriptions are copied.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameToMap, posterToMap } from './official.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

export const SOURCES = {
  ogm: {
    name: 'Open GTA 6 Map',
    by: 'fbritoferreira and contributors',
    site: 'https://github.com/fbritoferreira/gta6',
    url: 'https://raw.githubusercontent.com/fbritoferreira/gta6/7b56ff30c9e03cff854d1859d23334f6ce675671/public/data/locations.json',
    commit: '7b56ff30c9e03cff854d1859d23334f6ce675671',
    sha256: '0e9fb36ac993bc43c8c9d4cb972f8f85af67344c2f90df0fcb4728fd6e729b7b',
    file: 'locations.json',
    license: 'CC BY 4.0',
    attribution: 'Map data from Open GTA 6 Map (fbritoferreira), CC BY 4.0',
  },
  gtadb: {
    name: 'gtadb.org GTA VI Landmarks',
    by: 'gtadb.org and all contributors',
    site: 'https://map.gtadb.org',
    url: 'https://raw.githubusercontent.com/rolux/gtadb.org/d9a123218243bbad5d963015d9d6d5a231fe5761/map/data/6/landmarks.json',
    commit: 'd9a123218243bbad5d963015d9d6d5a231fe5761',
    sha256: '5149deadc7892e6a07e33b9f0869b4acddf30b40479f5907c8a58ba5560caec4',
    file: 'landmarks.json',
    license: 'CC BY 4.0',
    attribution: 'GTA VI Landmarks Data (CC BY 4.0) - https://map.gtadb.org - gtadb.org and all contributors',
  },
};

/**
 * POI categories and the earliest chapter each is open in, as far as the
 * community guides agree (see DATA.md). The map itself is open from Chapter 1;
 * chapters unlock activities. When unsure we pick the later chapter.
 */
export const CATEGORIES = {
  safehouse: { chapter: 3 },
  garage: { chapter: 3 },
  mission: { chapter: 1 },
  clothes: { chapter: 1 },
  guns: { chapter: 1 },
  modshop: { chapter: 1 },
  paynspray: { chapter: 1 },
  salon: { chapter: 1 },
  tattoo: { chapter: 1 },
  gym: { chapter: 1 },
  range: { chapter: 1 },
  race: { chapter: 3 },
  golf: { chapter: 1 },
  pool: { chapter: 1 },
  arcade: { chapter: 1 },
  bank: { chapter: 3 },
  loans: { chapter: 3 },
  jewels: { chapter: 3 },
  fence: { chapter: 3 },
  gang: { chapter: 2 },
  nightclub: { chapter: 1 },
  stripclub: { chapter: 1 },
  landmark: { chapter: 1 },
};

/** Open GTA 6 Map `type` to our category. Anything else (collectibles, food, ATMs, stunt jumps) is left out. */
const OGM_TYPES = {
  Safehouse: 'safehouse',
  Garage: 'garage',
  'Side Mission': 'mission',
  'Clothes shop': 'clothes',
  'Shoe shop': 'clothes',
  'Ammu-Nation': 'guns',
  'Mod shop': 'modshop',
  "Pay 'n' Spray": 'paynspray',
  'Hair salon': 'salon',
  'Tattoo parlour': 'tattoo',
  Gym: 'gym',
  'Shooting range': 'range',
  Race: 'race',
  Golf: 'golf',
  Pool: 'pool',
  Arcade: 'arcade',
  Bank: 'bank',
  'Payday loan': 'loans',
  "Smash 'n' Grab": 'jewels',
  Fence: 'fence',
  'Gang operation': 'gang',
  'Gang compound': 'gang',
  Nightclub: 'nightclub',
  Landmark: 'landmark',
};

/** gtadb tags to our category, first match wins. */
const GTADB_TAGS = [
  ['#safehouse', 'safehouse'],
  ['#garage', 'garage'],
  ['#guns', 'guns'],
  ['#modshop', 'modshop'],
  ['#paynspray', 'paynspray'],
  ['#hair', 'salon'],
  ['#tattoos', 'tattoo'],
  ['#gym', 'gym'],
  ['#bank', 'bank'],
  ['#loans', 'loans'],
  ['#jewels', 'jewels'],
  ['#fence', 'fence'],
  ['#nightclub', 'nightclub'],
  ['#stripclub', 'stripclub'],
  ['#casual', 'clothes'],
  ['#formal', 'clothes'],
  ['#shoes', 'clothes'],
  ['landmark', 'landmark'],
];

/** Places that only open with the Ultimate Edition, for entries the datasets do not flag. */
const ULTIMATE_NAMES = /rideout customs|stock 305|electric fang|sara'?s unisex|one-eyed willie|goodtime gear|ptt youngin\$? compound|illegal goods store/i;

/** Chapter notes the community wrote into Open GTA 6 Map entries (we read them, we do not copy them). */
export function chapterFromNote(note) {
  if (!note) return null;
  if (/unlocked in the final chapter/i.test(note)) return 5;
  const m =
    note.match(/unlock(?:ed|s)?:?\s*(?:in\s+)?chapter\s*(\d)/i) ||
    note.match(/chapter\s*(\d)\s*onwards?/i) ||
    note.match(/\(chapter\s*(\d)\)/i) ||
    note.match(/from\s+chapter\s*(\d)/i);
  return m ? Number(m[1]) : null;
}

// ------------------------------------------------------------------ helpers
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r1 = (v) => Math.round(v * 10) / 10;

// ------------------------------------------------------------------ sources
/** A pinned dataset: downloaded, or read from `from`, and checked against its SHA-256. */
export async function loadSource(src, from) {
  let buf;
  if (from) buf = readFileSync(join(from, src.file));
  else {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`${src.url}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
  }
  const sha = createHash('sha256').update(buf).digest('hex');
  if (sha !== src.sha256) throw new Error(`${src.file}: sha256 ${sha} does not match the pinned ${src.sha256}`);
  return JSON.parse(buf.toString('utf8'));
}

/** Walkable cells from the built network (land, or near a road or line). */
function walkMask(net) {
  const g = net.walkGrid;
  const cells = new Uint8Array(g.w * g.h);
  g.rows.forEach((row, y) => {
    let x = 0, v = 1;
    for (const n of row.split('.').map(Number)) {
      if (v) cells.fill(1, y * g.w + x, y * g.w + x + n);
      x += n;
      v ^= 1;
    }
  });
  // Walkable ground in pieces: an islet or a strip of pier the trace leaves on its own is no
  // place to put a shop, so a point snaps to ground that is part of somewhere bigger.
  const comp = new Int32Array(g.w * g.h).fill(-1);
  const size = [];
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i] || comp[i] >= 0) continue;
    const id = size.length;
    let n = 0;
    const stack = [i];
    comp[i] = id;
    while (stack.length) {
      const k = stack.pop();
      n++;
      const x = k % g.w, y = (k - x) / g.w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
        const j = ny * g.w + nx;
        if (cells[j] && comp[j] < 0) { comp[j] = id; stack.push(j); }
      }
    }
    size.push(n);
  }
  const MIN_CELLS = 600; // about 0.2 km2
  const ok = (cx, cy) => cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && cells[cy * g.w + cx] === 1 && size[comp[cy * g.w + cx]] >= MIN_CELLS;
  /** Moves a point onto land within `maxUnits`, or returns null. */
  return (p, maxUnits) => {
    const cx = Math.floor((p[0] - g.x0) / g.cell), cy = Math.floor((p[1] - g.y0) / g.cell);
    if (ok(cx, cy)) return p;
    const R = Math.ceil(maxUnits / g.cell);
    let best = null, bd = Infinity;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (!ok(cx + dx, cy + dy)) continue;
      const q = [g.x0 + (cx + dx + 0.5) * g.cell, g.y0 + (cy + dy + 0.5) * g.cell];
      const dd = d2(p, q);
      if (dd < bd && dd <= maxUnits) { bd = dd; best = q; }
    }
    return best;
  };
}

// --------------------------------------------------------------------- main
async function main() {
  const fromIdx = process.argv.indexOf('--from');
  const from = fromIdx > 0 ? process.argv[fromIdx + 1] : null;
  const [ogm, gtadb] = await Promise.all([loadSource(SOURCES.ogm, from), loadSource(SOURCES.gtadb, from)]);
  const overrides = read('data/pois/overrides.json');
  const net = read('src/generated/network.json');
  // the hand-curated places are traced on the poster: fitted onto the official map like the rest of it
  const toMap = posterToMap(read('data/pois/control-points.json'));
  const curated = read('data/places.json').places.map((c) => ({ ...c, at: toMap(c.at) }));
  const onLand = walkMask(net);
  const [[bx0, by0], [bx1, by1]] = net.bounds;
  // how far the state reaches: the map's pan area
  const [[rx0, ry0], [rx1, ry1]] = net.region.bounds;
  const SNAP = 12; // map units, about 80 m
  const SNAP_FAR = 35;
  const stats = { ogm: 0, gtadb: 0, water: 0, outside: 0, region: 0, dupes: 0, curated: 0, hidden: 0 };

  const place = (gx, gy) => {
    const p = gameToMap(gx, gy);
    if (p[0] < rx0 || p[1] < ry0 || p[0] > rx1 || p[1] > ry1) { stats.outside++; return null; }
    if (p[0] < bx0 || p[1] < by0 || p[0] > bx1 || p[1] > by1) stats.region++;
    // a little farther for the few the first look misses (out on the edges of the state the fit is loosest)
    const q = onLand(p, SNAP) || onLand(p, SNAP_FAR);
    if (!q) stats.water++;
    return q;
  };

  /** @type {any[]} */
  const pois = [];
  // Open GTA 6 Map first: it has the most specific types
  for (const e of ogm) {
    const category = Object.hasOwn(OGM_TYPES, e.type) ? OGM_TYPES[e.type] : null;
    if (!category || typeof e.x !== 'number' || typeof e.y !== 'number' || !e.name) continue;
    const game = [e.x * 32 - 16384, 16384 - e.y * 32];
    const at = place(...game);
    if (!at) continue;
    const ultimate = e.edition === 'ultimate' || ULTIMATE_NAMES.test(e.name);
    pois.push({
      id: `ogm-${slug(e.id)}`,
      name: e.name.trim().replace(/’/g, "'"),
      category,
      at: [r1(at[0]), r1(at[1])],
      chapter: chapterFromNote(e.description) ?? CATEGORIES[category].chapter,
      ...(ultimate ? { edition: 'ultimate' } : {}),
      src: 'ogm',
      srcId: e.id,
      game: game.map(Math.round),
    });
    stats.ogm++;
  }
  // gtadb fills in what Open GTA 6 Map does not have
  for (const [id, v] of Object.entries(gtadb)) {
    const tags = Array.isArray(v[6]) ? v[6] : [];
    const hit = GTADB_TAGS.find(([t]) => tags.includes(t));
    if (!hit || !Array.isArray(v[1]) || v[1].length < 2) continue;
    if (tags.includes('demolished') || tags.includes('closed') || tags.includes('//may-not-exist')) continue;
    const category = hit[1];
    const name = String(v[0]).split(',')[0].trim();
    if (!/vice city|vice beach/i.test(v[0]) || !/[a-z]{2}/i.test(name)) continue;
    const at = place(v[1][0], v[1][1]);
    if (!at) continue;
    const n = norm(name);
    const dupe = pois.some((p) => (p.category === category && d2(p.at, at) < 25) || (norm(p.name) === n && d2(p.at, at) < 60));
    if (dupe) { stats.dupes++; continue; }
    pois.push({
      id: `gtadb-${slug(id)}`,
      name,
      category,
      at: [r1(at[0]), r1(at[1])],
      chapter: CATEGORIES[category].chapter,
      ...(ULTIMATE_NAMES.test(name) ? { edition: 'ultimate' } : {}),
      src: 'gtadb',
      srcId: id,
      game: [Math.round(v[1][0]), Math.round(v[1][1])],
    });
    stats.gtadb++;
  }

  // Safehouses replace one another: each is home until the next one opens.
  const homes = pois.filter((p) => p.category === 'safehouse').sort((a, b) => a.chapter - b.chapter);
  for (const h of homes) {
    const next = homes.find((o) => o.chapter > h.chapter);
    if (next) h.until = next.chapter - 1;
  }

  // the hand-curated places win over imported ones with the same name nearby
  const curatedKeys = curated.map((c) => ({ at: c.at, names: [c.name, ...(c.aka || [])].map(norm) }));
  let out = pois.filter((p) => {
    const n = norm(p.name);
    const dup = curatedKeys.some((c) => d2(c.at, p.at) < 60 && c.names.some((cn) => cn === n || (n.length > 5 && (cn.includes(n) || n.includes(cn)))));
    if (dup) stats.curated++;
    return !dup;
  });

  // exact duplicates inside the datasets (same name, same category, a few metres apart)
  const seen = [];
  out = out.filter((p) => {
    const twin = seen.find((q) => q.category === p.category && norm(q.name) === norm(p.name) && d2(q.at, p.at) < 4);
    if (twin) { stats.dupes++; return false; }
    seen.push(p);
    return true;
  });

  // Things at the same spot (two arcade cabinets in one bar, races that share
  // a start) become one stop on the map: "Hit 'N' Run VC - A" and "... - B"
  // become "Hit 'N' Run VC: A, B".
  const merged = [];
  for (const p of out) {
    const host = merged.find((q) => q.category === p.category && d2(q.at, p.at) < 2);
    if (!host) { merged.push({ ...p, names: [p.name] }); continue; }
    host.names.push(p.name);
    host.chapter = Math.min(host.chapter, p.chapter);
    (host.also ||= []).push(p.srcId);
    stats.dupes++;
  }
  out = merged.map(({ names, ...p }) => {
    if (names.length === 1) return p;
    const parts = names.map((n) => n.split(' - '));
    const head = parts[0][0];
    const name = parts.every((x) => x.length === 2 && x[0] === head) ? `${head}: ${parts.map((x) => x[1]).join(', ')}` : [...new Set(names)].join(' / ');
    return { ...p, name };
  });

  // hand corrections
  const hide = new Set(overrides.hide || []);
  out = out.filter((p) => !hide.has(p.id) || (stats.hidden++, false));
  for (const fix of overrides.fix || []) {
    const p = out.find((x) => x.id === fix.id);
    if (!p) throw new Error(`overrides.json: no POI ${fix.id}`);
    for (const k of ['name', 'category', 'at', 'chapter', 'until', 'edition']) if (k in fix) p[k] = fix[k];
    if (p.until == null) delete p.until;
    if (p.edition == null) delete p.edition;
  }
  for (const p of out) {
    if (!Object.hasOwn(CATEGORIES, p.category)) throw new Error(`${p.id}: unknown category ${p.category}`);
  }
  out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const file = {
    _comment:
      'Generated by scripts/import-pois.mjs from the sources below. Do not edit by hand: put corrections in data/pois/overrides.json and run npm run pois. Positions are game coordinates fitted onto the official Leonida map (map units, scripts/official.mjs), so they can be off by a block. chapter is the earliest story chapter the place is useful in; until is the last one (safehouses).',
    sources: Object.fromEntries(Object.entries(SOURCES).map(([k, s]) => [k, { name: s.name, by: s.by, site: s.site, commit: s.commit, license: s.license, attribution: s.attribution }])),
    pois: out,
  };
  const json = JSON.stringify(file, null, 1).replace(/\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, ' $1, $2]');
  writeFileSync(join(root, 'data/pois/pois.json'), json + '\n');
  const byCat = {};
  for (const p of out) byCat[p.category] = (byCat[p.category] || 0) + 1;
  console.log(`pois.json: ${out.length} POIs (${stats.ogm} from Open GTA 6 Map, ${stats.gtadb} from gtadb)`);
  console.log(`  ${stats.region} placed across Leonida beyond Vice City; dropped: ${stats.outside} outside the state, ${stats.water} in the water, ${stats.dupes} duplicates, ${stats.curated} already curated, ${stats.hidden} hidden by overrides`);
  console.log('  ' + Object.entries(byCat).map(([k, v]) => `${k} ${v}`).join(', '));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
