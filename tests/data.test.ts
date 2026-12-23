import { describe, expect, it } from 'vitest';
import networkJson from '../src/generated/network.json';
import { search } from '../src/lib/search';
import { parseHash } from '../src/lib/route';
import { endpointFromRef } from '../src/lib/net';
import type { Network } from '../src/lib/types';
import controlPoints from '../data/pois/control-points.json';

const net = networkJson as unknown as Network;

describe('network data', () => {
  it('has no markup in names (they are shown in map tooltips)', () => {
    // a plain "&" (Guns & Ammo) is escaped like any other text; tags, quotes and entities are not allowed
    const bad = /[<>"]|&[#\w]+;/;
    const names: [string, string][] = [
      ...net.lines.flatMap((l): [string, string][] => [[`line ${l.id}`, l.short], [`line ${l.id}`, l.name]]),
      ...net.stops.map((st): [string, string] => [`stop ${st.id}`, st.name]),
      ...net.places.map((p): [string, string] => [`place ${p.id}`, p.name]),
      ...net.districts.map((d): [string, string] => [`district ${d.id}`, d.label || d.name]),
    ];
    expect(names.filter(([, n]) => bad.test(n))).toEqual([]);
    // place categories end up in a CSS class name
    expect(net.places.filter((p) => !/^[a-z][a-z-]*$/.test(p.category)).map((p) => p.id)).toEqual([]);
  });

  it('has every service the game is known to run', () => {
    const modes = new Set(net.lines.map((l) => l.mode));
    for (const m of ['bus', 'metro', 'mover', 'ferry', 'rail', 'regional']) expect(modes).toContain(m);
    for (const id of ['1050', '1024', '1032', '1029', '69', '420', '1071', '1618', 'A55', 'LC', 'N02']) {
      expect(net.lines.find((l) => l.id === id)?.mode).toBe('bus');
    }
  });

  it('references only existing stops, and every stop is served', () => {
    const ids = new Set(net.stops.map((s) => s.id));
    for (const l of net.lines) for (const s of l.stopIds) expect(ids.has(s)).toBe(true);
    for (const s of net.stops) expect(s.lines.length).toBeGreaterThan(0);
  });

  it('keeps on-map stops inside the map', () => {
    for (const s of net.stops) {
      if (!s.pos) continue;
      expect(s.pos[0]).toBeGreaterThanOrEqual(0);
      expect(s.pos[0]).toBeLessThanOrEqual(840);
      expect(s.pos[1]).toBeGreaterThanOrEqual(0);
      expect(s.pos[1]).toBeLessThanOrEqual(1020);
    }
  });

  it('gives every stop a name and unique id', () => {
    expect(new Set(net.stops.map((s) => s.id)).size).toBe(net.stops.length);
    for (const s of net.stops) expect(s.name.length).toBeGreaterThan(1);
  });

  it('uses the map scale the game coordinates give', () => {
    // spread of the control points in poster units against their spread in game metres
    const rows = controlPoints.rows as [string, number, number, number, number, string][];
    const mean = (k: number) => rows.reduce((a, r) => a + (r[k] as number), 0) / rows.length;
    const [gx, gy, px, py] = [mean(1), mean(2), mean(3), mean(4)];
    let g = 0, p = 0;
    for (const r of rows) {
      g += (r[1] - gx) ** 2 + (r[2] - gy) ** 2;
      p += (r[3] - px) ** 2 + (r[4] - py) ** 2;
    }
    const metersPerUnit = Math.sqrt(g / p);
    expect(Math.abs(metersPerUnit - net.scaleMetersPerUnit) / net.scaleMetersPerUnit).toBeLessThan(0.1);
  });
});

describe('search', () => {
  it('finds lines by what players call them', () => {
    expect(search('monorail').some((h) => h.id === 'MCL')).toBe(true);
    expect(search('amloco').some((h) => h.id === 'AMLOCO')).toBe(true);
    expect(search('dashound').some((h) => h.type === 'line')).toBe(true);
    expect(search('1050')[0].id).toBe('1050');
  });
  it('finds places by alias', () => {
    expect(search('manatees')[0].id).toBe('fleeca-field');
    expect(search('airport').some((h) => h.id === 'vcia')).toBe(true);
  });
});

describe('url handling', () => {
  it('parses routes and rejects junk', () => {
    expect(parseHash('#/line/1050').view).toBe('line');
    expect(parseHash('#/nope').view).toBe('home');
    // a malformed escape must not throw before the first render
    expect(parseHash('#/%').view).toBe('home');
    expect(parseHash('#/stop/%E0%A4%A').view).toBe('home');
    expect(endpointFromRef('place:<script>')).toBeNull();
    expect(endpointFromRef('pt:99999,1')).toBeNull();
    expect(endpointFromRef('pt:400,500')?.kind).toBe('point');
  });
});
