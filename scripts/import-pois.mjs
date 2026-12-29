#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Imports in-game points of interest (shops, garages, jobs, activities) from two
// community map datasets, both CC BY 4.0, and writes data/pois/pois.json.
//
//   node scripts/import-pois.mjs                 download the pinned commits
//   node scripts/import-pois.mjs --from <dir>    use local copies instead
//                                                (<dir>/landmarks.json, <dir>/locations.json)
//
// The datasets use game-world metres. A thin-plate spline fitted to the
// control points in data/pois/control-points.json maps them onto the poster
// map. Points that land in the water are moved to the nearest walkable spot
// close by, or dropped. Hand corrections live in data/pois/overrides.json.
// Only names, positions and types are taken: no descriptions are copied.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

// ------------------------------------------------------------ thin-plate spline
const U = (r) => (r > 0 ? r * r * Math.log(r) : 0);

function solve(A, B) {
  // Gaussian elimination with partial pivoting; A is n x n, B is n x k (both modified)
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      for (let k = 0; k < B[r].length; k++) B[r][k] -= f * B[c][k];
    }
  }
  const X = B.map((row) => row.map(() => 0));
  for (let r = n - 1; r >= 0; r--) {
    for (let k = 0; k < B[r].length; k++) {
      let s = B[r][k];
      for (let j = r + 1; j < n; j++) s -= A[r][j] * X[j][k];
      X[r][k] = s / A[r][r];
    }
  }
  return X;
}

/** Fits a smoothing thin-plate spline from game metres to poster units. */
export function fitTransform(cp) {
  const S = cp.unit;
  const pts = cp.rows.map((r) => [r[1] / S, r[2] / S]);
  const n = pts.length;
  const A = Array.from({ length: n + 3 }, () => new Array(n + 3).fill(0));
  const B = Array.from({ length: n + 3 }, () => [0, 0]);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = U(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
    A[i][i] += cp.lambda / cp.weights[cp.rows[i][5]];
    A[i][n] = A[n][i] = 1;
    A[i][n + 1] = A[n + 1][i] = pts[i][0];
    A[i][n + 2] = A[n + 2][i] = pts[i][1];
    B[i] = [cp.rows[i][3], cp.rows[i][4]];
  }
  const W = solve(A, B);
  return (gx, gy) => {
    const x = gx / S, y = gy / S;
    let px = W[n][0] + W[n + 1][0] * x + W[n + 2][0] * y;
    let py = W[n][1] + W[n + 1][1] * x + W[n + 2][1] * y;
    for (let i = 0; i < n; i++) {
      const u = U(Math.hypot(x - pts[i][0], y - pts[i][1]));
      px += W[i][0] * u;
      py += W[i][1] * u;
    }
    return [px, py];
  };
}

/**
 * Game metres to poster units across all of Leonida. Inside the poster the
 * spline above is used unchanged. Beyond it the spline, which bends to the
 * poster's schematic drawing, would run wild far from its control points, so
 * it hands over to a least-squares affine fit across a band of `band` units.
 */
export function fitStatewide(cp, bounds = [[0, 0], [840, 1020]], band = 150) {
  const tps = fitTransform(cp);
  // affine least squares: [px, py] = [a0 gx + a1 gy + a2, b0 gx + b1 gy + b2]
  const N = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const R = [[0, 0], [0, 0], [0, 0]];
  for (const r of cp.rows) {
    const v = [r[1], r[2], 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) N[i][j] += v[i] * v[j];
      R[i][0] += v[i] * r[3];
      R[i][1] += v[i] * r[4];
    }
  }
  const X = solve(N, R);
  const affine = (gx, gy) => [X[0][0] * gx + X[1][0] * gy + X[2][0], X[0][1] * gx + X[1][1] * gy + X[2][1]];
  const [[x0, y0], [x1, y1]] = bounds;
  const outside = ([x, y]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
  const fn = (gx, gy) => {
    const t = tps(gx, gy);
    const d = outside(t);
    if (d === 0) return t;
    const w = Math.min(1, d / band);
    const a = affine(gx, gy);
    return [t[0] * (1 - w) + a[0] * w, t[1] * (1 - w) + a[1] * w];
  };
  fn.affine = affine;
  fn.tps = tps;
  return fn;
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
  const ok = (cx, cy) => cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && cells[cy * g.w + cx] === 1;
  /** Moves a point onto land within `maxUnits`, or returns null. */
  return (p, maxUnits) => {
    const cx = Math.floor(p[0] / g.cell), cy = Math.floor(p[1] / g.cell);
    if (ok(cx, cy)) return p;
    const R = Math.ceil(maxUnits / g.cell);
    let best = null, bd = Infinity;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (!ok(cx + dx, cy + dy)) continue;
      const q = [(cx + dx + 0.5) * g.cell, (cy + dy + 0.5) * g.cell];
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
  const cp = read('data/pois/control-points.json');
  const overrides = read('data/pois/overrides.json');
  const net = read('src/generated/network.json');
  const curated = read('data/places.json').places;
  // the poster's spline inside it, an affine fit across the rest of Leonida (fitStatewide)
  const toPoster = fitStatewide(cp);
  const onLand = walkMask(net);
  const [[bx0, by0], [bx1, by1]] = net.bounds;
  // how far the state reaches (scripts/import-region.mjs); places past the poster are kept within it
  const [[rx0, ry0], [rx1, ry1]] = read('data/region/region.json').bounds;
  const SNAP = 12; // poster units, about 85 m
  const stats = { ogm: 0, gtadb: 0, water: 0, outside: 0, region: 0, dupes: 0, curated: 0, hidden: 0 };

  const place = (gx, gy) => {
    const p = toPoster(gx, gy);
    if (p[0] < bx0 || p[1] < by0 || p[0] > bx1 || p[1] > by1) {
      // beyond the traced poster there is no coastline to snap to: keep the place where it is, inside the state
      if (p[0] < rx0 || p[1] < ry0 || p[0] > rx1 || p[1] > ry1) { stats.outside++; return null; }
      stats.region++;
      return p;
    }
    const q = onLand(p, SNAP);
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
      'Generated by scripts/import-pois.mjs from the sources below. Do not edit by hand: put corrections in data/pois/overrides.json and run npm run pois. Positions are game coordinates fitted onto the poster map, so they can be off by a block. chapter is the earliest story chapter the place is useful in; until is the last one (safehouses).',
    sources: Object.fromEntries(Object.entries(SOURCES).map(([k, s]) => [k, { name: s.name, by: s.by, site: s.site, commit: s.commit, license: s.license, attribution: s.attribution }])),
    pois: out,
  };
  const json = JSON.stringify(file, null, 1).replace(/\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, ' $1, $2]');
  writeFileSync(join(root, 'data/pois/pois.json'), json + '\n');
  const byCat = {};
  for (const p of out) byCat[p.category] = (byCat[p.category] || 0) + 1;
  console.log(`pois.json: ${out.length} POIs (${stats.ogm} from Open GTA 6 Map, ${stats.gtadb} from gtadb)`);
  console.log(`  ${stats.region} placed across Leonida beyond the poster; dropped: ${stats.outside} outside the state, ${stats.water} in the water, ${stats.dupes} duplicates, ${stats.curated} already curated, ${stats.hidden} hidden by overrides`);
  console.log('  ' + Object.entries(byCat).map(([k, v]) => `${k} ${v}`).join(', '));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
