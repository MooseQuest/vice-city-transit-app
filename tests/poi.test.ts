import { describe, expect, it } from 'vitest';
import networkJson from '../src/generated/network.json';
import poisJson from '../data/pois/pois.json';
import controlPoints from '../data/pois/control-points.json';
import { endpointFromRef, planner } from '../src/lib/net';
import { isPoi, POI_CATEGORIES, poiBadges, poiClosed } from '../src/lib/poi';
import { search } from '../src/lib/search';
import type { Network, Place } from '../src/lib/types';
import { chapterFromNote, fitTransform } from '../scripts/import-pois.mjs';

const net = networkJson as unknown as Network;
const pois = net.places.filter(isPoi);
const place = (over: Partial<Place>): Place => ({ id: 'x', name: 'X', category: 'bank', at: [0, 0], district: 'downtown', src: 'ogm', ...over });

describe('chapter badges', () => {
  it('fades a place until its chapter, and shows the badge when progress is unknown', () => {
    const bank = place({ chapter: 3 });
    expect(poiBadges(bank, null, null)).toEqual([expect.objectContaining({ text: 'From Chapter 3', dim: false })]);
    expect(poiClosed(bank, 2, null)).toBe(true);
    expect(poiBadges(bank, 3, null)).toEqual([]);
    expect(poiBadges(bank, 6, null)).toEqual([]);
  });

  it('handles safehouses that are only used for part of the story', () => {
    const bayside = place({ category: 'safehouse', chapter: 3, until: 3 });
    expect(poiBadges(bayside, null, null)[0]).toMatchObject({ text: 'Chapter 3 only', dim: false });
    expect(poiClosed(bayside, 2, null)).toBe(true);
    expect(poiClosed(bayside, 3, null)).toBe(false);
    expect(poiClosed(bayside, 4, null)).toBe(true);
    expect(poiClosed(bayside, 6, null)).toBe(true);
  });

  it('marks Ultimate Edition places, and fades them only on the Standard Edition', () => {
    const shop = place({ category: 'clothes', chapter: 1, edition: 'ultimate' });
    expect(poiBadges(shop, 1, null)[0]).toMatchObject({ text: 'Ultimate Edition', dim: false });
    expect(poiClosed(shop, 1, 'standard')).toBe(true);
    expect(poiBadges(shop, 1, 'ultimate')).toEqual([]);
  });

  it('reads the chapter notes the community wrote', () => {
    expect(chapterFromNote('Chapter 3 onward.')).toBe(3);
    expect(chapterFromNote('Unlocked: Chapter 2 Couch Trap Lady')).toBe(2);
    expect(chapterFromNote('Unlocks in Chapter 3: the laptop password')).toBe(3);
    expect(chapterFromNote('Unlocked in the final chapter.')).toBe(5);
    expect(chapterFromNote('A suite that Valentina arranges (Chapter 4).')).toBe(4);
    expect(chapterFromNote('Owned by a Final Chapter enforcer')).toBe(null);
    expect(chapterFromNote('')).toBe(null);
  });
});

describe('in-game places data', () => {
  it('has a good number of places in every category', () => {
    expect(pois.length).toBeGreaterThan(200);
    for (const k of Object.keys(POI_CATEGORIES)) {
      if (k === 'stripclub') continue; // none on the map yet
      expect(pois.some((p) => p.category === k), k).toBe(true);
    }
  });

  it('keeps every place on the map, on land, with a sane chapter', () => {
    const g = net.walkGrid;
    const walkable = (x: number, y: number) => {
      const cx = Math.floor(x / g.cell), cy = Math.floor(y / g.cell);
      let pos = 0, v = 1;
      for (const n of g.rows[cy].split('.').map(Number)) {
        if (cx < pos + n) return v === 1;
        pos += n;
        v ^= 1;
      }
      return false;
    };
    const ids = new Set<string>();
    const [[rx0, ry0], [rx1, ry1]] = net.region.bounds;
    let beyond = 0;
    for (const p of pois) {
      expect(ids.has(p.id), p.id).toBe(false);
      ids.add(p.id);
      const inPoster = p.at[0] >= 0 && p.at[0] <= 840 && p.at[1] >= 0 && p.at[1] <= 1020;
      if (inPoster) {
        // inside the traced poster, every place stands on land
        expect(walkable(p.at[0], p.at[1]), `${p.id} is in the water`).toBe(true);
      } else {
        // beyond it, within Leonida (there is no coastline there to check against)
        beyond++;
        expect(p.at[0] >= rx0 && p.at[0] <= rx1 && p.at[1] >= ry0 && p.at[1] <= ry1, `${p.id} is outside Leonida`).toBe(true);
      }
      expect(p.chapter).toBeGreaterThanOrEqual(1);
      expect(p.chapter).toBeLessThanOrEqual(5);
      if (p.until != null) expect(p.until).toBeGreaterThanOrEqual(p.chapter!);
      expect(p.name.trim().length).toBeGreaterThan(1);
      expect(['ogm', 'gtadb']).toContain(p.src);
    }
    // the places across Leonida beyond the poster are kept too
    expect(beyond).toBeGreaterThan(150);
  });

  it('credits both sources and keeps their licenses', () => {
    const sources = (poisJson as { sources: Record<string, { license: string; attribution: string; commit: string }> }).sources;
    expect(Object.keys(sources).sort()).toEqual(['gtadb', 'ogm']);
    for (const s of Object.values(sources)) {
      expect(s.license).toBe('CC BY 4.0');
      expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(s.attribution.length).toBeGreaterThan(20);
    }
  });

  it('can be a trip start or destination', () => {
    const bank = pois.find((p) => p.category === 'bank')!;
    const ep = endpointFromRef(`place:${bank.id}`);
    expect(ep?.name).toBe(bank.name);
    const from = endpointFromRef('district:downtown')!;
    const trips = planner.plan(from, ep!, {});
    expect(trips.length).toBeGreaterThan(0);
  }, 30_000);

  it('is found by what players call it', () => {
    expect(search('ammu-nation').some((h) => pois.find((p) => p.id === h.id)?.category === 'guns')).toBe(true);
    expect(search('pay n spray').some((h) => pois.find((p) => p.id === h.id)?.category === 'paynspray')).toBe(true);
    expect(search('safehouse').some((h) => pois.find((p) => p.id === h.id)?.category === 'safehouse')).toBe(true);
  });
});

describe('game-to-poster transform', () => {
  it('lands the matched stations near their poster positions', () => {
    const t = fitTransform(controlPoints);
    const stations = controlPoints.rows.filter((r) => r[5] === 'station');
    let se = 0;
    for (const r of stations) {
      const [x, y] = t(r[1] as number, r[2] as number);
      se += (x - (r[3] as number)) ** 2 + (y - (r[4] as number)) ** 2;
    }
    // the poster is a schematic, so a few blocks of error is expected; this guards against a broken fit
    expect(Math.sqrt(se / stations.length)).toBeLessThan(45);
  });
});
