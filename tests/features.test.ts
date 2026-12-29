import { describe, expect, it } from 'vitest';
import networkJson from '../src/generated/network.json';
import featuresJson from '../data/pois/features.json';
import type { Network, Pt } from '../src/lib/types';
import { cumulative, project } from '../src/shared/geo.js';

const net = networkJson as unknown as Network;
const b = net.basemap;
const inRing = (p: Pt, r: Pt[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const wet = (p: Pt) => b.water.some((w) => inRing(p, w.outer) && !w.holes.some((h) => inRing(p, h)));
const onMap = ([x, y]: Pt) => x >= 0 && y >= 0 && x <= 840 && y <= 1020;
const near = (p: Pt, path: Pt[]) => project(path, cumulative(path), p).dist;

describe('map features from the community map', () => {
  it('credits its source', () => {
    expect(featuresJson.source.license).toBe('CC BY 4.0');
    expect(featuresJson.source.commit).toMatch(/^[0-9a-f]{40}$/);
  });

  it('names water on the water and parks on land', () => {
    expect(b.waterNames.map((w) => w.name).sort()).toEqual(['Atlantic Ocean', 'Catalan Bay']);
    for (const w of b.waterNames) expect(wet(w.at), w.name).toBe(true);
    expect(b.parks.length).toBeGreaterThan(3);
    for (const p of b.parks) {
      expect(onMap(p.at), p.name).toBe(true);
      expect(wet(p.at), p.name).toBe(false);
    }
    for (const m of b.marinas) expect(wet(m.at), m.name).toBe(true);
  });
});

describe('coast, depth and beaches', () => {
  it('draws the coast only where water meets land', () => {
    for (const line of b.coast) {
      for (let i = 1; i < line.length; i++) {
        const [a, c] = [line[i - 1], line[i]];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 2) continue;
        const m: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        const n: Pt = [-(c[1] - a[1]) / len, (c[0] - a[0]) / len];
        const sides = [wet([m[0] + n[0] * 1.5, m[1] + n[1] * 1.5]), wet([m[0] - n[0] * 1.5, m[1] - n[1] * 1.5])];
        expect(sides.filter(Boolean)).toHaveLength(1);
      }
    }
  });

  it('leaves no dry seam between the traced sea and the open sea', () => {
    // the poster's frame ran from x 807 to 825 down to y 387; east of the coast it is all water now
    for (let y = 20; y < 380; y += 10) for (let x = 806; x <= 830; x += 2) expect(wet([x, y]), `${x},${y}`).toBe(true);
  });

  it('keeps deeper water inside the water', () => {
    // what each band fills (even-odd over its outlines) is water, everywhere on a grid over the map
    for (const d of b.depth) {
      // outlines are clipped to the traced area (the poster and the sea east of it)
      for (const r of d.rings) for (const p of r) expect(p[0] >= 0 && p[1] >= 0 && p[0] <= 1400 && p[1] <= 1020, `${p}`).toBe(true);
      let filled = 0;
      for (let y = 4; y < 1020; y += 9) for (let x = 4; x < 840; x += 9) {
        const inside = d.rings.filter((r) => inRing([x, y], r)).length % 2 === 1;
        if (!inside) continue;
        filled++;
        expect(wet([x, y]), `band ${d.level} fills ${x},${y}`).toBe(true);
      }
      expect(filled, `band ${d.level}`).toBeGreaterThan(50);
    }
  });

  it('puts the beaches on the Atlantic shore, with the lifeguard towers on them', () => {
    expect(b.beaches.length).toBeGreaterThan(0);
    for (const { path, surf } of b.beaches) {
      // looking east from just off the beach there is nothing but water to the map's edge
      for (let i = 1; i < path.length; i++) {
        const [a, c] = [path[i - 1], path[i]];
        const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (len < 0.5) continue;
        let n: Pt = [-(c[1] - a[1]) / len, (c[0] - a[0]) / len];
        const m: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        if (!wet([m[0] + n[0] * 1.5, m[1] + n[1] * 1.5])) n = [-n[0], -n[1]];
        for (let x = m[0] + n[0] * 3; x < 840; x += 3) expect(wet([x, m[1] + n[1] * 3]), `${m} east to ${x}`).toBe(true);
      }
      // and the surf breaks on the water
      const out = surf.filter((p) => onMap(p) && !wet(p));
      expect(out.length).toBeLessThanOrEqual(Math.ceil(surf.length * 0.05));
    }
    // the long one runs down the barrier islands past Ocean Beach
    expect(b.beaches.some(({ path }) => Math.min(...path.map((p) => p[0])) > 700 && Math.max(...path.map((p) => p[1])) - Math.min(...path.map((p) => p[1])) > 300)).toBe(true);
    expect(b.lifeguards.length).toBeGreaterThan(8);
    for (const t of b.lifeguards) expect(Math.min(...b.beaches.map((x) => near(t, x.path)))).toBeLessThan(3);
  });

  it('sets road and bridge names along a road', () => {
    const paths = [...b.roads.map((r) => r.path), ...net.lines.filter((l) => l.mode === 'bus').map((l) => l.path)];
    expect(b.names.length).toBeGreaterThan(9);
    for (const r of b.names) {
      expect(Math.abs(r.angle)).toBeLessThanOrEqual(90);
      expect(Math.min(...paths.map((p) => near(r.at, p))), r.name).toBeLessThan(1);
    }
    expect(new Set(b.names.map((r) => r.name)).size).toBe(b.names.length);
  });
});
