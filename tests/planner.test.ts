import { describe, expect, it } from 'vitest';
import networkJson from '../src/generated/network.json';
import { Planner, skipFareFor, walkMinutes } from '../src/lib/planner';
import type { Endpoint, Network } from '../src/lib/types';

const net = networkJson as unknown as Network;
const planner = new Planner(net);
const place = (id: string): Endpoint => {
  const p = net.places.find((x) => x.id === id)!;
  return { kind: 'place', id, name: p.name, pos: p.at };
};
const district = (id: string): Endpoint => {
  const d = net.districts.find((x) => x.id === id)!;
  return { kind: 'district', id, name: d.name, pos: d.at };
};

describe('planner', () => {
  it('finds a transit route from the airport to Washington Beach', () => {
    const res = planner.plan(place('vcia'), district('washington-beach'));
    expect(res.length).toBeGreaterThan(0);
    const best = res[0];
    expect(best.legs.some((l) => l.kind === 'ride')).toBe(true);
    expect(best.minutes).toBeGreaterThan(0);
    // every ride leg has a geometry and consistent stops
    for (const l of best.legs) {
      if (l.kind === 'ride') {
        expect(l.path.length).toBeGreaterThan(1);
        expect(l.stopIds[0]).toBe(l.boardStopId);
        expect(l.stopIds[l.stopIds.length - 1]).toBe(l.alightStopId);
      }
    }
  });

  it('offers several distinct alternatives', () => {
    const res = planner.plan(district('southside'), district('decor-district'));
    const sigs = new Set(res.map((r) => r.lineIds.join('>')));
    expect(sigs.size).toBe(res.length);
    expect(res.length).toBeGreaterThanOrEqual(2);
  });

  it('uses the ferry to reach Dalton Island', () => {
    const res = planner.plan(district('ocean-beach'), district('dalton-island'));
    expect(res.some((r) => r.lineIds.includes('FERRY'))).toBe(true);
  });

  it('reaches off-map regional destinations', () => {
    const portG = net.stops.find((s) => s.name === 'Port Gellhorn' && s.offmap)!;
    const res = planner.plan(district('downtown'), { kind: 'stop', id: portG.id, name: portG.name, pos: null, stopId: portG.id });
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].lineIds.some((id) => id === 'AMLOCO' || id === 'SL')).toBe(true);
  });

  it('respects mode filters', () => {
    const res = planner.plan(place('vcia'), district('washington-beach'), { modes: { metro: false, mover: false, rail: false } });
    for (const r of res) for (const id of r.lineIds) expect(['bus', 'ferry', 'regional']).toContain(planner.lineById.get(id)!.mode);
  });

  it('uses an observed ETA for the first boarding', () => {
    const base = planner.plan(district('salton'), district('port-vc'), { departMin: 600 });
    const first = base[0].legs.find((l) => l.kind === 'ride');
    expect(first).toBeTruthy();
    if (first?.kind !== 'ride') return;
    const res = planner.plan(district('salton'), district('port-vc'), {
      departMin: 600,
      etaOverrides: [{ stopId: first.boardStopId, lineId: first.lineId, etaMin: 600 + 15 }],
    });
    const f2 = res.flatMap((r) => r.legs).find((l) => l.kind === 'ride' && l.etaFromObservation);
    expect(f2).toBeTruthy();
  });

  it('computes arrival time from the game clock', () => {
    const res = planner.plan(district('downtown'), district('tequesta'), { departMin: 23 * 60 });
    expect(res[0].arriveMin).toBeCloseTo(23 * 60 + res[0].minutes);
  });

  it('prices skips by distance tier', () => {
    expect(skipFareFor(1000)).toBe(3);
    expect(skipFareFor(5000)).toBe(9);
    expect(skipFareFor(12000)).toBe(15);
    expect(walkMinutes(720)).toBeCloseTo(60);
  });

  it('can plan between every pair of districts', () => {
    const ds = net.districts;
    let failures: string[] = [];
    for (const a of ds) for (const b of ds) {
      if (a === b) continue;
      const r = planner.plan(district(a.id), district(b.id), { maxResults: 1 });
      if (!r.length) failures.push(`${a.id}->${b.id}`);
    }
    expect(failures).toEqual([]);
    // 870 plans: 2-4 s on CI runners (5 s on a slow machine), over the 5 s default
  }, 30_000);
});

describe('walking', () => {
  it('never walks across open water', () => {
    // Ocean Beach to Dalton Island has no bridge: must take the ferry
    const res = planner.plan(district('ocean-beach'), district('dalton-island'));
    expect(res.length).toBeGreaterThan(0);
    for (const r of res) expect(r.lineIds).toContain('FERRY');
  });
  it('treats causeways as walkable', () => {
    const a = net.districts.find((d) => d.id === 'town-square')!.at;
    expect(planner.isWalkablePoint(a)).toBe(true);
    expect(planner.canWalk([450, 320], [485, 313])).toBe(true); // along the Rialto Causeway
    expect(planner.canWalk([560, 330], [560, 380])).toBe(false); // open bay
  });
});
