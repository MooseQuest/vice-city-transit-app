// SPDX-License-Identifier: MIT
import { districtName, net } from './net';
import { isPoi, POI_CATEGORIES } from './poi';
import type { Endpoint } from './types';

export interface SearchHit {
  type: 'place' | 'district' | 'stop' | 'line';
  id: string;
  title: string;
  subtitle: string;
  score: number;
  endpoint?: Endpoint;
  color?: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

interface Entry {
  hit: Omit<SearchHit, 'score'>;
  keys: string[];
  weight: number;
}

const CATEGORY_LABEL: Record<string, string> = {
  transport: 'Transport',
  sports: 'Sports venue',
  landmark: 'Landmark',
  nightlife: 'Nightlife',
  health: 'Hospital',
  police: 'Police',
  park: 'Beach or park',
  hotel: 'Hotel',
  shopping: 'Shopping',
};

/** What players call each service, so "monorail" or "dashound" finds the right lines. */
const MODE_SYNONYMS: Record<string, string[]> = {
  bus: ['bus', 'metro bus', 'metrobus'],
  metro: ['metro', 'train', 'metrorail', 'subway', 'central line', 'metro train'],
  mover: ['monorail', 'people mover', 'metromover', 'metro mule', 'mule', 'skytrain'],
  ferry: ['ferry', 'boat', 'water taxi'],
  rail: ['amloco', 'amtrak', 'intercity', 'train'],
  regional: ['regional', 'coach', 'dashound', 'dashhound', 'greyhound', 'intercity bus'],
};

let index: Entry[] | null = null;
function build(): Entry[] {
  const out: Entry[] = [];
  for (const d of net.districts) {
    out.push({
      hit: { type: 'district', id: d.id, title: d.name, subtitle: d.town ? `Town - ${d.county || 'Leonida'}` : d.island ? 'Island' : 'Neighborhood', endpoint: { kind: 'district', id: d.id, name: d.name, pos: d.at } },
      keys: [norm(d.name), ...(d.label ? [norm(d.label)] : [])],
      weight: 1.1,
    });
  }
  for (const p of net.places) {
    if (isPoi(p)) {
      const c = POI_CATEGORIES[p.category];
      out.push({
        hit: { type: 'place', id: p.id, title: p.name, subtitle: `${c.label} - ${districtName(p.district)}`, endpoint: { kind: 'place', id: p.id, name: p.name, pos: p.at } },
        keys: [norm(p.name), norm(c.label), norm(c.plural), ...(c.keys || []).map(norm)],
        weight: 0.95,
      });
      continue;
    }
    out.push({
      hit: { type: 'place', id: p.id, title: p.name, subtitle: `${CATEGORY_LABEL[p.category] || 'Place'} - ${districtName(p.district)}`, endpoint: { kind: 'place', id: p.id, name: p.name, pos: p.at } },
      keys: [norm(p.name), ...(p.aka || []).map(norm), norm(p.category)],
      weight: 1.05,
    });
  }
  for (const s of net.stops) {
    const where = s.offmap ? s.region || 'Leonida' : districtName(s.district);
    const kind = s.kind === 'bus' ? 'Bus stop' : s.kind === 'ferry' ? 'Ferry terminal' : 'Station';
    out.push({
      hit: { type: 'stop', id: s.id, title: s.name, subtitle: `${kind} - ${where} - ${s.lines.join(', ')}`, endpoint: { kind: 'stop', id: s.id, name: s.name, pos: s.pos, stopId: s.id } },
      keys: [norm(s.name), ...(s.town ? [norm(s.town)] : []), ...(s.region ? [norm(s.region)] : [])],
      weight: s.kind === 'bus' ? 0.9 : 1.0,
    });
  }
  for (const l of net.lines) {
    out.push({
      hit: { type: 'line', id: l.id, title: `${l.short} ${l.name}`, subtitle: l.termini.join(' to '), color: l.color },
      keys: [norm(l.id), norm(l.short), norm(l.name), norm(l.termini.join(' ')), ...(MODE_SYNONYMS[l.mode] || [])],
      weight: 1.0,
    });
  }
  return out;
}

export function search(query: string, opts: { types?: SearchHit['type'][]; limit?: number } = {}): SearchHit[] {
  const q = norm(query);
  if (!q) return [];
  index ||= build();
  const words = q.split(' ');
  const hits: SearchHit[] = [];
  for (const e of index) {
    if (opts.types && !opts.types.includes(e.hit.type)) continue;
    let best = 0;
    for (const k of e.keys) {
      let s = 0;
      if (k === q) s = 100;
      else if (k.startsWith(q)) s = 80;
      else if (k.split(' ').some((w) => w.startsWith(q))) s = 65;
      else if (words.every((w) => k.includes(w))) s = 45;
      else if (k.includes(q)) s = 35;
      if (s > best) best = s;
    }
    if (best > 0) hits.push({ ...e.hit, score: best * e.weight });
  }
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return hits.slice(0, opts.limit ?? 8);
}
