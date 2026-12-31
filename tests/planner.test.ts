import { describe, expect, it } from 'vitest';
import networkJson from '../src/generated/network.json';
import { Planner, skipFareFor, walkMinutes } from '../src/lib/planner';
import type { Endpoint, Network, Pt } from '../src/lib/types';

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
/** A short stretch along the Port Causeway, where its name is set on the map. */
const causeway = (): [Pt, Pt] => {
  const n = net.basemap.names.find((x) => x.name === 'Port Causeway')!;
  const a = (n.angle * Math.PI) / 180;
  return [[n.at[0] - Math.cos(a) * 8, n.at[1] - Math.sin(a) * 8], [n.at[0] + Math.cos(a) * 8, n.at[1] + Math.sin(a) * 8]];
};
/** Straight across the middle of Catalan Bay, where its name is. */
const openBay = (): [Pt, Pt] => {
  const w = net.basemap.waterNames.find((x) => x.name === 'Catalan Bay')!;
  return [[w.at[0], w.at[1] - 22], [w.at[0], w.at[1] + 22]];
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
    const [c0, c1] = causeway();
    expect(planner.canWalk(c0, c1)).toBe(true); // along the Port Causeway
    const [b0, b1] = openBay();
    expect(planner.canWalk(b0, b1)).toBe(false); // across Catalan Bay
  });
});

describe('walks in a trip', () => {
  const ends = [...net.places.slice(0, 60).map((p) => place(p.id)), ...net.districts.map((d) => district(d.id))];
  let seed = 3;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pairs = Array.from({ length: 120 }, () => [ends[Math.floor(rnd() * ends.length)], ends[Math.floor(rnd() * ends.length)]] as const).filter(([a, b]) => a.id !== b.id);

  it('never strings walks together between stops', () => {
    for (const [a, b] of pairs) {
      for (const it of planner.plan(a, b)) {
        // a trip is either one walk on its own, or rides with at most one walk before, between and after them
        if (!it.lineIds.length) {
          expect(it.legs).toHaveLength(1);
          continue;
        }
        for (let i = 1; i < it.legs.length; i++) expect(it.legs[i].kind === 'walk' && it.legs[i - 1].kind === 'walk', `${a.name} to ${b.name}`).toBe(false);
        // a walk may bend around water, but every stretch of it is on dry ground
        for (const l of it.legs) if (l.kind === 'walk') for (let i = 1; i < l.path.length; i++) expect(planner.canWalk(l.path[i - 1], l.path[i]), `${a.name} to ${b.name}`).toBe(true);
      }
    }
  });

  it('keeps a walk-only trip on dry ground and under the limit', () => {
    let routed = 0;
    for (const [a, b] of pairs) {
      for (const it of planner.plan(a, b)) {
        if (it.lineIds.length) continue;
        const leg = it.legs[0];
        if (leg.kind !== 'walk') throw new Error('walk-only trip without a walk');
        expect(leg.distanceM).toBeLessThanOrEqual(4000);
        for (let i = 1; i < leg.path.length; i++) expect(planner.canWalk(leg.path[i - 1], leg.path[i])).toBe(true);
        if (leg.path.length > 2) routed++;
      }
    }
    // some walks go around a bay rather than straight across
    expect(routed).toBeGreaterThan(0);
  });

  it('does not offer a long walk when a mode is switched off', () => {
    // Downtown to Ocean Beach with buses off used to come back as a 4.5 km walk hopping between stops
    const res = planner.plan(place('ogm-pay-n-spray-008'), place('ogm-landmark-007'), { modes: { bus: false, metro: true, mover: true, ferry: true, rail: true, regional: true } });
    for (const it of res) expect(it.walkM).toBeLessThanOrEqual(4000);
    expect(res.some((it) => !it.lineIds.length && it.legs.length === 1 && it.legs[0].path.length > 2 && it.walkM > 4000)).toBe(false);
  });

  it('finds a walk around the water', () => {
    const r = planner.walkRoute(...causeway(), 4000);
    expect(r?.path).toHaveLength(2); // straight along the causeway
    expect(planner.walkRoute(...openBay(), 400)).toBeNull(); // straight across is wet, and around is too far
  });
});

describe('multimodal trips', () => {
  const stop = (id: string): Endpoint => {
    const s = net.stops.find((x) => x.id === id)!;
    return { kind: 'stop', id, name: s.name, pos: s.pos, stopId: id };
  };
  const modesOf = (lineIds: string[]) => new Set(lineIds.map((id) => net.lines.find((l) => l.id === id)!.mode));

  it('combines modes when one is not enough', () => {
    // Peacock Bay to Dalton Island: train or bus to the ferry
    const toIsland = planner.plan(district('peacock-bay'), district('dalton-island'))[0];
    expect(toIsland.lineIds).toContain('FERRY');
    expect(modesOf(toIsland.lineIds).size).toBeGreaterThan(1);
    // Dalton Island to the airport: the ferry, then something on land
    const fromIsland = planner.plan(district('dalton-island'), district('vcia'))[0];
    expect(fromIsland.lineIds[0]).toBe('FERRY');
    expect(modesOf(fromIsland.lineIds).size).toBeGreaterThan(1);
  });

  it('walks between stations of different modes', () => {
    // Keys Loop at Salton to the Amloco train at Vice City Central: one walk of about 560 m between them
    // (walking the whole way can be quicker than waiting for the train: the first trip that rides)
    const it = planner.plan(stop('rb-hamlet'), stop('st-breakwater-quarry')).find((x) => x.lineIds.length)!;
    expect(it.lineIds).toEqual(['KL', 'AMLOCO']);
    const walks = it.legs.filter((l) => l.kind === 'walk');
    expect(walks).toHaveLength(1);
    expect(walks[0].distanceM).toBeGreaterThan(450);
    expect(walks[0].distanceM).toBeLessThan(750);
  });

  it('starts from an off-map town on whichever service is there', () => {
    // Port Gellhorn has an Amloco station and a State Loop bus stop a short walk apart
    const it = planner.plan(stop('st-port-gellhorn'), district('downtown'))[0];
    expect(it.lineIds[0]).toBe('SL');
  });

  it('starts out in the country from the nearest stops by road, not one far off across open land', () => {
    // Gellhorn Raceway: nothing within a walk, Port Gellhorn's stops about 1.7 km off by road,
    // and the Breakwater Quarry station much farther, though in a straight line over land
    const place = net.places.find((x) => x.name.startsWith('Gellhorn Raceway: Full'))!;
    const access = planner.accessStops({ kind: 'place', id: place.id, name: place.name, pos: place.at }, 1500);
    expect(access[0].id).toBe('rb-port-gellhorn');
    expect(access[0].m).toBeLessThan(2500);
  });

  it('leaves out empty steps and keeps every walk on dry ground', () => {
    const ends = [stop('rb-hamlet'), stop('st-grayson'), stop('rb-southwind'), district('dalton-island'), district('vcia'), district('peacock-bay'), place('ogm-pay-n-spray-008'), place('ogm-landmark-007')];
    for (const a of ends) for (const b of ends) {
      if (a === b) continue;
      for (const it of planner.plan(a, b)) {
        for (const l of it.legs) {
          if (l.kind !== 'walk') continue;
          expect(l.distanceM, `${a.name} to ${b.name}`).toBeGreaterThan(1);
          for (let i = 1; i < l.path.length; i++) expect(planner.canWalk(l.path[i - 1], l.path[i]), `${a.name} to ${b.name}`).toBe(true);
        }
      }
    }
  });
});
