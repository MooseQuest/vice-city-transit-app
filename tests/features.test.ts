import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import networkJson from '../src/generated/network.json';
import featuresJson from '../data/pois/features.json';
import officialJson from '../data/official/basemap.json';
import georef from '../data/official/georef.json';
import type { Network, Pt } from '../src/lib/types';
import { cumulative, project } from '../src/shared/geo.js';

const net = networkJson as unknown as Network;
const b = net.basemap;
type Poly = { outer: Pt[]; holes: Pt[][] };
const official = officialJson as unknown as { source: { sha256: string }; land: Poly[]; sand: Poly[]; shallow: Poly[]; green: Poly[]; urban: Poly[]; roads: Record<'highway' | 'major' | 'minor', Pt[][]>; rail: Pt[][] };

const inRing = (p: Pt, r: Pt[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const box = (r: Pt[]) => r.reduce((a, [x, y]) => [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const landBoxes = official.land.map((p) => box(p.outer));
/** On the official map's land: inside a land outline and not in one of its lakes. */
const land = (p: Pt) =>
  official.land.some((poly, i) => {
    const [x0, y0, x1, y1] = landBoxes[i];
    return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && inRing(p, poly.outer) && !poly.holes.some((h) => inRing(p, h));
  });
const near = (p: Pt, path: Pt[]) => project(path, cumulative(path), p).dist;

describe('the traced official map', () => {
  it('names its source and the image it was traced from', () => {
    expect(official.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(georef.image.sha256).toBe(official.source.sha256);
  });

  it('has the whole state: Vice City, the towns and the Keys on land, the sea around them', () => {
    for (const d of net.districts) expect(land(d.at), `${d.name} on land`).toBe(true);
    // a few kilometres out past each side of the state, all sea
    const [[x0, y0], [x1, y1]] = net.region.bounds;
    for (const p of [[x0 + 5, (y0 + y1) / 2], [x1 - 5, (y0 + y1) / 2], [(x0 + x1) / 2, y0 + 5], [(x0 + x1) / 2, y1 - 5]] as Pt[]) expect(land(p), `${p}`).toBe(false);
    // Lake Leonida is a lake: water inside the land
    const lakes = official.land.reduce((n, p) => n + p.holes.length, 0);
    expect(lakes).toBeGreaterThan(20);
  });

  it('has roads of every kind, and sand, green and built-up land on the land', () => {
    expect(official.roads.highway.length).toBeGreaterThan(300);
    expect(official.roads.major.length).toBeGreaterThan(1000);
    expect(official.roads.minor.length).toBeGreaterThan(2000);
    for (const kind of ['sand', 'green', 'urban'] as const) {
      expect(official[kind].length, kind).toBeGreaterThan(50);
      // a point inside each of the larger shapes stands on land
      let checked = 0;
      for (const p of official[kind].filter((q) => q.outer.length > 40).slice(0, 40)) {
        const c = p.outer[0];
        const nb = p.outer[Math.floor(p.outer.length / 2)];
        const mid: Pt = [(c[0] + nb[0]) / 2, (c[1] + nb[1]) / 2];
        if (!inRing(mid, p.outer) || p.holes.some((h) => inRing(mid, h))) continue;
        checked++;
        expect(land(mid), `${kind} at ${mid}`).toBe(true);
      }
      expect(checked, kind).toBeGreaterThan(5);
    }
  });

  it('traces the railway as one network, and Amloco runs along it', () => {
    // rail lines meet end to end: most of the railway's length is one connected piece
    const lines = official.rail;
    const len = (l: Pt[]) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
    const par = lines.map((_, i) => i);
    const find = (a: number): number => (par[a] === a ? a : (par[a] = find(par[a])));
    const key = (p: Pt) => `${Math.round(p[0])},${Math.round(p[1])}`;
    const at = new Map<string, number[]>();
    lines.forEach((l, i) => {
      for (const e of [l[0], l[l.length - 1]]) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        const k = key([e[0] + dx, e[1] + dy]);
        for (const j of at.get(k) || []) {
          const f = [lines[j][0], lines[j][lines[j].length - 1]];
          if (f.some((q) => Math.hypot(q[0] - e[0], q[1] - e[1]) < 1.5)) par[find(i)] = find(j);
        }
      }
      for (const e of [l[0], l[l.length - 1]]) (at.get(key(e)) ?? at.set(key(e), []).get(key(e))!).push(i);
    });
    const total = new Map<number, number>();
    lines.forEach((l, i) => total.set(find(i), (total.get(find(i)) || 0) + len(l)));
    const all = [...total.values()].reduce((a, b) => a + b, 0);
    expect(Math.max(...total.values()) / all).toBeGreaterThan(0.85);
    // distance to the nearest rail line, through a 10-unit grid of the segments
    const grid = new Map<string, [Pt, Pt][]>();
    for (const l of lines) for (let i = 1; i < l.length; i++) {
      const [a, c] = [l[i - 1], l[i]];
      for (let x = Math.floor(Math.min(a[0], c[0]) / 10); x <= Math.floor(Math.max(a[0], c[0]) / 10); x++)
        for (let y = Math.floor(Math.min(a[1], c[1]) / 10); y <= Math.floor(Math.max(a[1], c[1]) / 10); y++) (grid.get(`${x},${y}`) ?? grid.set(`${x},${y}`, []).get(`${x},${y}`)!).push([a, c]);
    }
    const toRail = (p: Pt) => {
      let best = Infinity;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const seg of grid.get(`${Math.floor(p[0] / 10) + dx},${Math.floor(p[1] / 10) + dy}`) || [])
        best = Math.min(best, project(seg, cumulative(seg), p).dist);
      return best;
    };
    const amloco = net.lines.find((l) => l.id === 'AMLOCO')!;
    for (const id of amloco.stopIds) {
      const s = net.stops.find((x) => x.id === id)!;
      if (s.offmap) expect(toRail(s.pos!), `${id} on the track`).toBeLessThan(0.6);
    }
    // nearly all of the route keeps to the track (the rest: from Vice City Central to it)
    const route = [...amloco.path, ...amloco.offPath!];
    let on = 0, n = 0;
    for (let i = 1; i < route.length; i++) {
      const [a, c] = [route[i - 1], route[i]];
      const steps = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 2));
      for (let k = 0; k < steps; k++) {
        n++;
        if (toRail([a[0] + ((c[0] - a[0]) * k) / steps, a[1] + ((c[1] - a[1]) * k) / steps]) < 1.5) on++;
      }
    }
    expect(on / n).toBeGreaterThan(0.95);
  });

  const tiles = 'public/basemap';
  it.skipIf(!existsSync(`${tiles}/coarse.json`))('cuts the trace into tiles that cover the state (npm run data)', () => {
    const meta = b.official;
    expect(meta.tiles.length).toBeGreaterThan(40);
    const coarse = JSON.parse(readFileSync(`${tiles}/coarse.json`, 'utf8'));
    expect(coarse.land.length).toBeGreaterThan(50);
    for (const k of meta.tiles) {
      const t = JSON.parse(readFileSync(`${tiles}/t/${k}.json`, 'utf8'));
      const [tx, ty] = k.split('_').map(Number);
      // every point of a tile is inside it (relative to its corner)
      for (const kind of ['land', 'green', 'urban', 'sand', 'shallow']) for (const poly of t[kind] || []) for (const ring of poly) for (const v of ring) {
        expect(v, `${k} ${kind}`).toBeGreaterThanOrEqual(-0.05);
        expect(v, `${k} ${kind}`).toBeLessThanOrEqual(meta.tile + 0.05);
      }
      expect(Number.isInteger(tx) && Number.isInteger(ty)).toBe(true);
    }
  });
});

describe('map features from the community map', () => {
  it('credits its source', () => {
    expect(featuresJson.source.license).toBe('CC BY 4.0');
    expect(featuresJson.source.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('names water on the water and parks on land', () => {
    expect(b.waterNames.map((w) => w.name).sort()).toEqual(['Atlantic Ocean', 'Catalan Bay']);
    for (const w of b.waterNames) expect(land(w.at), w.name).toBe(false);
    expect(b.parks.length).toBeGreaterThan(3);
    for (const p of b.parks) expect(land(p.at), p.name).toBe(true);
    for (const m of b.marinas) expect(land(m.at), m.name).toBe(false);
  });
});

describe('depth, beaches and names', () => {
  it('keeps deeper water off the land', () => {
    for (const d of b.depth) {
      let filled = 0;
      const [[x0, y0], [x1, y1]] = net.region.bounds;
      for (let y = y0; y < y1; y += 41) for (let x = x0; x < x1; x += 41) {
        const inside = d.rings.filter((r) => inRing([x, y], r)).length % 2 === 1;
        if (!inside) continue;
        filled++;
        expect(land([x, y]), `band ${d.level} fills ${x},${y}`).toBe(false);
      }
      expect(filled, `band ${d.level}`).toBeGreaterThan(50);
    }
  }, 30_000);

  it('puts the surf off sandy beaches, with the lifeguard towers on them', () => {
    expect(b.beaches.length).toBeGreaterThan(20);
    for (const { surf } of b.beaches) {
      const dry = surf.filter((p) => land(p));
      expect(dry.length).toBeLessThanOrEqual(Math.ceil(surf.length * 0.1));
    }
    // the long one runs down the barrier island past Ocean Beach
    expect(b.beaches.some(({ surf }) => Math.min(...surf.map((p) => p[0])) > 700 && Math.max(...surf.map((p) => p[1])) - Math.min(...surf.map((p) => p[1])) > 150)).toBe(true);
    expect(b.lifeguards.length).toBeGreaterThan(8);
    // each tower stands on its beach, a few units in from the surf
    for (const t of b.lifeguards) expect(Math.min(...b.beaches.map((x) => near(t, x.surf)))).toBeLessThan(7);
  });

  it('sets road and bridge names along a road', () => {
    const paths = [...official.roads.highway, ...official.roads.major, ...official.roads.minor, ...net.lines.filter((l) => l.mode === 'bus').map((l) => l.path)];
    expect(b.names.length).toBeGreaterThan(9);
    for (const r of b.names) {
      expect(Math.abs(r.angle)).toBeLessThanOrEqual(90);
      const closest = Math.min(...paths.filter((p) => p.some((q) => Math.abs(q[0] - r.at[0]) < 60 && Math.abs(q[1] - r.at[1]) < 60)).map((p) => near(r.at, p)));
      expect(closest, r.name).toBeLessThan(15);
    }
    expect(new Set(b.names.map((r) => r.name)).size).toBe(b.names.length);
  });
});
