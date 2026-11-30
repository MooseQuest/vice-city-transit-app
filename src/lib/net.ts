// SPDX-License-Identifier: MIT
import networkJson from '../generated/network.json';
import { Planner } from './planner';
import type { District, Endpoint, Line, Network, Place, Pt, Stop } from './types';

export const net = networkJson as unknown as Network;
export const planner = new Planner(net);

export const lineById = planner.lineById;
export const stopById = planner.stopById;
export const placeById = new Map<string, Place>(net.places.map((p) => [p.id, p]));
export const districtById = new Map<string, District>(net.districts.map((d) => [d.id, d]));

export const MODE_LABEL: Record<string, string> = {
  bus: 'Metro Bus',
  metro: 'Metro Train',
  mover: 'Metro Mule',
  ferry: 'Ferry',
  rail: 'Amloco Rail',
  regional: 'Regional Bus',
};
export const MODE_ORDER = ['bus', 'metro', 'mover', 'ferry', 'rail', 'regional'] as const;

export function linesByMode(): { mode: string; lines: Line[] }[] {
  return MODE_ORDER.map((mode) => ({ mode, lines: net.lines.filter((l) => l.mode === mode) })).filter((g) => g.lines.length);
}

export function districtName(id?: string): string {
  return (id && districtById.get(id)?.name) || '';
}

/** Serialize an endpoint to a compact URL reference. */
export function endpointRef(ep: Endpoint): string {
  if (ep.kind === 'point' && ep.pos) return `pt:${Math.round(ep.pos[0])},${Math.round(ep.pos[1])}`;
  return `${ep.kind}:${ep.id}`;
}

export function endpointFromRef(ref: string | null | undefined): Endpoint | null {
  if (!ref) return null;
  const i = ref.indexOf(':');
  if (i < 0) return null;
  const kind = ref.slice(0, i), id = ref.slice(i + 1);
  if (kind === 'place') {
    const p = placeById.get(id);
    return p ? { kind: 'place', id, name: p.name, pos: p.at } : null;
  }
  if (kind === 'stop') {
    const s = stopById.get(id);
    return s ? { kind: 'stop', id, name: s.name, pos: s.pos, stopId: id } : null;
  }
  if (kind === 'district') {
    const d = districtById.get(id);
    return d ? { kind: 'district', id, name: d.name, pos: d.at } : null;
  }
  if (kind === 'pt') {
    const [x, y] = id.split(',').map(Number);
    if (!isFinite(x) || !isFinite(y) || x < -200 || x > 1100 || y < -200 || y > 1300) return null;
    return pointEndpoint([x, y]);
  }
  return null;
}

/** A free map point, named after the nearest district. */
export function pointEndpoint(pos: Pt): Endpoint {
  let best = net.districts[0], bd = Infinity;
  for (const d of net.districts) {
    const dd = Math.hypot(d.at[0] - pos[0], d.at[1] - pos[1]);
    if (dd < bd) { bd = dd; best = d; }
  }
  return { kind: 'point', name: `Dropped pin near ${best.name}`, pos };
}

export function nearestStops(pos: Pt, n = 5): { stop: Stop; m: number }[] {
  return net.stops
    .filter((s) => s.pos)
    .map((s) => ({ stop: s, m: planner.m(Math.hypot(s.pos![0] - pos[0], s.pos![1] - pos[1])) }))
    .sort((a, b) => a.m - b.m)
    .slice(0, n);
}
