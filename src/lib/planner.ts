// SPDX-License-Identifier: MIT
// Multimodal trip planner for the Vice City transit network.
//
// There are no published timetables, so the planner is headway based: the
// expected wait at a stop is half the line's headway unless the rider gave us
// an observed "next bus" ETA for that stop. All times are in-game minutes
// (1 in-game minute = 6 real seconds).
import { cumulative, dist, slicePath } from '../shared/geo.js';
import type { Endpoint, Itinerary, Leg, Line, Mode, Network, PlanOptions, Pt, RideLeg, Stop, WalkLeg } from './types';

export const REAL_SECONDS_PER_GAME_MINUTE = 6;
/** On-foot speed used for walking legs, real meters per second (a brisk jog in game). */
export const WALK_MPS = 2.0;
export const TRANSFER_WALK_M = 450;
export const DEFAULT_MAX_WALK_M = 1500;
/** Streets are not straight lines: walking distance = straight distance x this. */
export const WALK_DETOUR = 1.2;

interface Edge {
  to: number;
  kind: 'walk' | 'board' | 'ride' | 'alight';
  cost: number;
  lineIdx?: number;
  dir?: 0 | 1;
  pos?: number;
}

interface Pattern {
  line: Line;
  lineIdx: number;
  dir: 0 | 1;
  /** stop ids in travel order */
  stops: string[];
  /** stopDist in travel order (null for off-map stops) */
  dists: (number | null)[];
  /** game minutes from position k to k+1 */
  seg: number[];
  toward: string;
  nodeBase: number;
  loop: boolean;
}

interface Profile {
  label: string;
  walkWeight: number;
  boardPenalty: number;
  banned?: Set<string>;
}

export function walkMinutes(meters: number): number {
  return meters / WALK_MPS / REAL_SECONDS_PER_GAME_MINUTE;
}

/** Skip-ride cost tiers reported by players ($3 near, $9 far, $15 across the map). Thresholds are our estimate. */
export function skipFareFor(distanceM: number): number {
  if (distanceM < 3000) return 3;
  if (distanceM < 8000) return 9;
  return 15;
}

export class Planner {
  readonly net: Network;
  readonly stopById = new Map<string, Stop>();
  readonly lineById = new Map<string, Line>();
  readonly lineCum = new Map<string, number[]>();
  private patterns: Pattern[] = [];
  private stopIndex = new Map<string, number>();
  private nodeCount = 0;
  private baseEdges: Edge[][] = [];
  private walkNeighbors = new Map<string, { id: string; m: number }[]>();
  private districtNames = new Map<string, string>();
  private walkCells: Uint8Array;

  constructor(net: Network) {
    this.net = net;
    this.walkCells = decodeWalkGrid(net.walkGrid);
    for (const d of net.districts) this.districtNames.set(d.id, d.name);
    for (const s of net.stops) this.stopById.set(s.id, s);
    net.lines.forEach((l) => {
      this.lineById.set(l.id, l);
      this.lineCum.set(l.id, cumulative(l.path));
    });
    net.stops.forEach((s, i) => this.stopIndex.set(s.id, i));
    this.nodeCount = net.stops.length;
    net.lines.forEach((line, lineIdx) => {
      for (const dir of [0, 1] as const) this.patterns.push(this.buildPattern(line, lineIdx, dir));
    });
    this.buildWalkNeighbors();
    this.buildBaseEdges();
  }

  m(units: number): number {
    return units * this.net.scaleMetersPerUnit;
  }

  /** True when the point is on land or on a road, bridge or causeway. */
  isWalkablePoint(p: Pt): boolean {
    const g = this.net.walkGrid;
    const gx = Math.floor(p[0] / g.cell), gy = Math.floor(p[1] / g.cell);
    if (gx < 0 || gy < 0 || gx >= g.w || gy >= g.h) return true;
    return this.walkCells[gy * g.w + gx] === 1;
  }

  /** True when a straight walk from a to b stays on walkable ground. */
  canWalk(a: Pt, b: Pt): boolean {
    const d = dist(a, b);
    const steps = Math.max(1, Math.ceil(d / 1.5));
    let wet = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!this.isWalkablePoint([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) {
        wet++;
        // tolerate a couple of cells of noise at shorelines and piers
        if (wet > 2) return false;
      } else wet = 0;
    }
    return true;
  }

  /** Walking meters between two map points, or null if they are not connected on foot. */
  walkMeters(a: Pt, b: Pt): number | null {
    if (!this.canWalk(a, b)) return null;
    return this.m(dist(a, b)) * WALK_DETOUR;
  }

  private buildPattern(line: Line, lineIdx: number, dir: 0 | 1): Pattern {
    const n = line.stopIds.length;
    const order = [...Array(n).keys()];
    if (dir === 1) order.reverse();
    const stops = order.map((i) => line.stopIds[i]);
    const dists = order.map((i) => line.stopDist[i]);
    const forwardSeg: number[] = [];
    // forward segment k: from sequence index k to k+1 (and wrap for loops)
    for (let k = 0; k < n - 1; k++) forwardSeg.push(this.segMinutes(line, k, k + 1));
    let wrap = 0;
    if (line.loop) wrap = this.segMinutes(line, n - 1, 0);
    // seg[k]: minutes from travel position k to k+1. Adjacent forward indices
    // use the forward segment; anything else is the loop's wrap-around hop.
    const seg: number[] = [];
    const hops = line.loop ? n : n - 1;
    for (let k = 0; k < hops; k++) {
      const a = order[k], b = order[(k + 1) % n];
      seg.push(Math.abs(a - b) === 1 ? forwardSeg[Math.min(a, b)] : wrap);
    }
    let toward: string;
    if (line.loop) {
      const probe = stops[Math.max(1, Math.floor(n / 4))];
      const st = this.stopById.get(probe);
      const dname = st?.district ? this.districtNames.get(st.district) : st?.town;
      toward = `Loop via ${dname || st?.name || line.termini[dir]}`;
    } else {
      toward = dir === 0 ? line.termini[1] : line.termini[0];
    }
    const nodeBase = this.nodeCount;
    this.nodeCount += n;
    return { line, lineIdx, dir, stops, dists, seg, toward, nodeBase, loop: line.loop };
  }

  /** In-game minutes between sequence positions a and b (forward order, b = a+1 or wrap). */
  private segMinutes(line: Line, a: number, b: number): number {
    const explicit = line.segmentMinutes?.[b];
    if (b !== 0 && explicit != null) return explicit;
    if (b === 0 && line.loopBackMinutes != null) return line.loopBackMinutes;
    const da = line.stopDist[a], db = line.stopDist[b];
    let units: number;
    if (da == null || db == null) units = 60;
    else if (b === 0) {
      const cum = cumulative(line.path);
      units = cum[cum.length - 1] - da + db;
    } else units = Math.abs(db - da);
    const meters = this.m(units);
    const realSec = meters / (line.speedKmh / 3.6) + line.dwellSec;
    return realSec / REAL_SECONDS_PER_GAME_MINUTE;
  }

  private buildWalkNeighbors(): void {
    const maxUnits = TRANSFER_WALK_M / this.net.scaleMetersPerUnit;
    const st = this.net.stops;
    for (const s of st) this.walkNeighbors.set(s.id, []);
    for (let i = 0; i < st.length; i++) {
      for (let j = i + 1; j < st.length; j++) {
        const a = st[i], b = st[j];
        let m: number | null = null;
        if (a.pos && b.pos) {
          const d = dist(a.pos, b.pos);
          if (d <= maxUnits) m = this.walkMeters(a.pos, b.pos);
        } else if (a.offmap && b.offmap && a.town && a.town === b.town) m = 150;
        if (m != null) {
          this.walkNeighbors.get(a.id)!.push({ id: b.id, m });
          this.walkNeighbors.get(b.id)!.push({ id: a.id, m });
        }
      }
    }
  }

  private buildBaseEdges(): void {
    const edges: Edge[][] = Array.from({ length: this.nodeCount + 2 }, () => []);
    for (const p of this.patterns) {
      const n = p.stops.length;
      for (let k = 0; k < n; k++) {
        const stopNode = this.stopIndex.get(p.stops[k])!;
        const rideNode = p.nodeBase + k;
        const canBoard = p.loop || k < n - 1;
        const canAlight = p.loop || k > 0;
        if (canBoard) edges[stopNode].push({ to: rideNode, kind: 'board', cost: 0, lineIdx: p.lineIdx, dir: p.dir, pos: k });
        if (canAlight) edges[rideNode].push({ to: stopNode, kind: 'alight', cost: 0 });
        const hasNext = p.loop || k < n - 1;
        if (hasNext) edges[rideNode].push({ to: p.nodeBase + ((k + 1) % n), kind: 'ride', cost: p.seg[k] });
      }
    }
    for (const s of this.net.stops) {
      const from = this.stopIndex.get(s.id)!;
      for (const nb of this.walkNeighbors.get(s.id)!) {
        edges[from].push({ to: this.stopIndex.get(nb.id)!, kind: 'walk', cost: walkMinutes(nb.m) });
      }
    }
    this.baseEdges = edges;
  }

  /** Stops reachable on foot from an endpoint (meters). */
  accessStops(ep: Endpoint, maxWalkM: number): { id: string; m: number }[] {
    if (ep.stopId && !ep.pos) return [{ id: ep.stopId, m: 0 }];
    if (ep.stopId) return [{ id: ep.stopId, m: 0 }, ...(this.walkNeighbors.get(ep.stopId) || [])];
    if (!ep.pos) return [];
    const all = this.net.stops
      .filter((s) => s.pos)
      .map((s) => ({ id: s.id, m: this.walkMeters(ep.pos as Pt, s.pos as Pt) }))
      .filter((x): x is { id: string; m: number } => x.m != null)
      .sort((a, b) => a.m - b.m);
    const within = all.filter((x) => x.m <= maxWalkM);
    return within.length >= 3 ? within : all.slice(0, 4);
  }

  plan(from: Endpoint, to: Endpoint, opts: PlanOptions = {}): Itinerary[] {
    const maxWalkM = opts.maxWalkM ?? DEFAULT_MAX_WALK_M;
    const profiles: Profile[] = [
      { label: 'Fastest', walkWeight: 1, boardPenalty: 6 },
      { label: 'Fewer transfers', walkWeight: 1, boardPenalty: 90 },
      { label: 'Less walking', walkWeight: 3.5, boardPenalty: 6 },
    ];
    const results: Itinerary[] = [];
    const seen = new Set<string>();
    const push = (it: Itinerary | null, label: string) => {
      if (!it) return;
      const sig = it.legs.map((l) => (l.kind === 'ride' ? `${l.lineId}:${l.dir}` : 'w')).join('|');
      if (seen.has(sig)) return;
      seen.add(sig);
      it.label = label;
      results.push(it);
    };
    let best: Itinerary | null = null;
    for (const pr of profiles) {
      const it = this.search(from, to, opts, maxWalkM, pr);
      if (pr.label === 'Fastest') best = it;
      push(it, pr.label);
    }
    if (best) {
      for (const lid of best.lineIds) {
        push(this.search(from, to, opts, maxWalkM, { label: 'Alternative', walkWeight: 1, boardPenalty: 6, banned: new Set([lid]) }), 'Alternative');
      }
    }
    // a walk-only option when the trip is short enough to be sensible
    if (from.pos && to.pos) {
      const m = this.walkMeters(from.pos, to.pos);
      if (m != null && m < 4000) push(this.walkOnly(from, to, m, opts), 'Walk');
    }
    results.sort((a, b) => a.minutes - b.minutes || a.transfers - b.transfers);
    const top = results.slice(0, opts.maxResults ?? 5);
    labelResults(top);
    return top;
  }

  private walkOnly(from: Endpoint, to: Endpoint, m: number, opts: PlanOptions): Itinerary {
    const leg: WalkLeg = { kind: 'walk', from, to, distanceM: m, minutes: walkMinutes(m), path: [from.pos as Pt, to.pos as Pt] };
    return this.finish([leg], opts, 'walk');
  }

  private search(from: Endpoint, to: Endpoint, opts: PlanOptions, maxWalkM: number, pr: Profile): Itinerary | null {
    const O = this.nodeCount, D = this.nodeCount + 1;
    const N = this.nodeCount + 2;
    const allowed = (l: Line) => (opts.modes?.[l.mode] ?? true) && !pr.banned?.has(l.id);
    const access = this.accessStops(from, maxWalkM);
    const egress = new Map(this.accessStops(to, maxWalkM).map((x) => [this.stopIndex.get(x.id)!, x.m]));
    if (!access.length || !egress.size) return null;

    const distArr = new Float64Array(N).fill(Infinity);
    const timeArr = new Float64Array(N).fill(Infinity); // unweighted elapsed minutes
    const prev = new Int32Array(N).fill(-1);
    const prevEdge: (Edge | null)[] = new Array(N).fill(null);
    const heap = new MinHeap();
    distArr[O] = 0;
    timeArr[O] = 0;
    heap.push(O, 0);
    const accessEdges: Edge[] = access.map((a) => ({ to: this.stopIndex.get(a.id)!, kind: 'walk', cost: walkMinutes(a.m) }));
    const overrides = opts.etaOverrides || [];

    while (heap.size) {
      const [u, du] = heap.pop()!;
      if (du > distArr[u]) continue;
      if (u === D) break;
      const out: Edge[] = u === O ? accessEdges : this.baseEdges[u];
      const relax = (e: Edge, weighted: number, real: number) => {
        const nd = du + weighted;
        if (nd < distArr[e.to]) {
          distArr[e.to] = nd;
          timeArr[e.to] = timeArr[u] + real;
          prev[e.to] = u;
          prevEdge[e.to] = e;
          heap.push(e.to, nd);
        }
      };
      for (const e of out) {
        if (e.kind === 'walk') {
          relax(e, e.cost * pr.walkWeight + (u === O ? 0 : 1), e.cost);
        } else if (e.kind === 'board') {
          const line = this.net.lines[e.lineIdx!];
          if (!allowed(line)) continue;
          let wait = line.headwayMin / 2;
          const stopId = this.net.stops[u].id;
          const ov = overrides.find((o) => o.stopId === stopId && o.lineId === line.id);
          if (ov && opts.departMin != null) {
            const now = opts.departMin + timeArr[u];
            let w = (((ov.etaMin - now) % 1440) + 1440) % 1440;
            if (w > 720) w = 0;
            wait = w;
          }
          relax(e, wait + pr.boardPenalty, wait);
        } else {
          relax(e, e.cost, e.cost);
        }
      }
      const eg = u < this.nodeCount ? egress.get(u) : undefined;
      if (eg != null) {
        const w = walkMinutes(eg);
        relax({ to: D, kind: 'walk', cost: w }, w * pr.walkWeight, w);
      }
    }
    if (!isFinite(distArr[D])) return null;

    // reconstruct node chain
    const chain: { node: number; edge: Edge | null }[] = [];
    for (let v = D; v !== -1; v = prev[v]) chain.push({ node: v, edge: prevEdge[v] });
    chain.reverse();
    return this.toItinerary(chain, from, to, opts, timeArr);
  }

  private endpointForStop(id: string): Endpoint {
    const s = this.stopById.get(id)!;
    return { kind: 'stop', id, name: s.name, pos: s.pos, stopId: id };
  }

  private toItinerary(chain: { node: number; edge: Edge | null }[], from: Endpoint, to: Endpoint, opts: PlanOptions, timeArr: Float64Array): Itinerary {
    const O = this.nodeCount, D = this.nodeCount + 1;
    const legs: Leg[] = [];
    let i = 1;
    const nodeEndpoint = (node: number): Endpoint => (node === O ? from : node === D ? to : this.endpointForStop(this.net.stops[node].id));
    while (i < chain.length) {
      const { edge } = chain[i];
      if (!edge) { i++; continue; }
      if (edge.kind === 'walk') {
        // merge consecutive walk edges
        const start = chain[i - 1].node;
        let j = i;
        while (j + 1 < chain.length && chain[j + 1].edge?.kind === 'walk') j++;
        const pts: Pt[] = [];
        let meters = 0;
        for (let k = i - 1; k <= j; k++) {
          const ep = nodeEndpoint(chain[k].node);
          if (ep.pos) {
            if (pts.length) meters += this.m(dist(pts[pts.length - 1], ep.pos)) * WALK_DETOUR;
            pts.push(ep.pos);
          } else if (k > i - 1) meters += 150;
        }
        const end = chain[j].node;
        if (start !== end && (meters > 1 || pts.length < 2)) {
          legs.push({ kind: 'walk', from: nodeEndpoint(start), to: nodeEndpoint(end), distanceM: meters, minutes: walkMinutes(meters), path: pts });
        }
        i = j + 1;
      } else if (edge.kind === 'board') {
        const boardStopNode = chain[i - 1].node;
        const pattern = this.patterns.find((p) => p.lineIdx === edge.lineIdx && p.dir === edge.dir)!;
        const waitMinutes = timeArr[chain[i].node] - timeArr[boardStopNode];
        let j = i + 1;
        const positions = [edge.pos!];
        while (j < chain.length && chain[j].edge?.kind === 'ride') {
          positions.push(chain[j].node - pattern.nodeBase);
          j++;
        }
        // chain[j] is the alight edge
        const alightStopNode = chain[j].node;
        const rideMinutes = timeArr[chain[j - 1].node] - timeArr[chain[i].node];
        const stopIds = positions.map((p) => pattern.stops[p]);
        const line = pattern.line;
        const geom = this.rideGeometry(pattern, positions);
        const ov = (opts.etaOverrides || []).some((o) => o.stopId === stopIds[0] && o.lineId === line.id);
        const leg: RideLeg = {
          kind: 'ride',
          lineId: line.id,
          dir: pattern.dir,
          toward: pattern.toward,
          from: nodeEndpoint(boardStopNode),
          to: nodeEndpoint(alightStopNode),
          boardStopId: stopIds[0],
          alightStopId: stopIds[stopIds.length - 1],
          stopIds,
          waitMinutes,
          rideMinutes,
          minutes: waitMinutes + rideMinutes,
          distanceM: geom.meters,
          fare: line.fare,
          skipFare: skipFareFor(geom.meters),
          path: geom.path,
          etaFromObservation: ov && opts.departMin != null,
        };
        legs.push(leg);
        i = j + 1;
      } else {
        i++;
      }
    }
    return this.finish(legs, opts, 'transit');
  }

  /** Geometry and length of a ride over consecutive pattern positions. */
  private rideGeometry(p: Pattern, positions: number[]): { path: Pt[]; meters: number } {
    const line = p.line;
    const cum = this.lineCum.get(line.id)!;
    const path: Pt[] = [];
    let meters = 0;
    for (let k = 0; k < positions.length - 1; k++) {
      const a = p.dists[positions[k]], b = p.dists[positions[k + 1]];
      if (a == null || b == null) {
        // off-map hop: approximate length from the explicit minutes
        meters += (p.seg[positions[k]] * REAL_SECONDS_PER_GAME_MINUTE * line.speedKmh) / 3.6;
        continue;
      }
      const forwardWrap = line.loop && ((p.dir === 0 && b < a) || (p.dir === 1 && b > a));
      let piece: Pt[];
      if (forwardWrap) {
        piece = p.dir === 0 ? slicePath(line.path, cum, a, b, true) : slicePath(line.path, cum, b, a, true).reverse();
      } else piece = slicePath(line.path, cum, a, b);
      for (let q = 1; q < piece.length; q++) meters += this.m(dist(piece[q - 1], piece[q]));
      if (path.length) piece = piece.slice(1);
      path.push(...piece);
    }
    return { path, meters };
  }

  private finish(legs: Leg[], opts: PlanOptions, kind: string): Itinerary {
    const minutes = legs.reduce((a, l) => a + l.minutes, 0);
    const rides = legs.filter((l): l is RideLeg => l.kind === 'ride');
    const it: Itinerary = {
      id: `${kind}-${rides.map((r) => r.lineId + r.boardStopId + r.alightStopId).join('-') || 'walk'}`,
      legs,
      minutes,
      realSeconds: minutes * REAL_SECONDS_PER_GAME_MINUTE,
      walkM: legs.filter((l) => l.kind === 'walk').reduce((a, l) => a + l.distanceM, 0),
      transfers: Math.max(0, rides.length - 1),
      fare: rides.reduce((a, r) => a + r.fare, 0),
      skipFare: rides.reduce((a, r) => a + r.skipFare, 0),
      lineIds: rides.map((r) => r.lineId),
    };
    if (opts.departMin != null) {
      it.departMin = opts.departMin;
      it.arriveMin = opts.departMin + minutes;
    }
    return it;
  }

  /** Lines serving a stop with their direction labels. */
  departuresAt(stopId: string): { line: Line; toward: string; dir: 0 | 1 }[] {
    const out: { line: Line; toward: string; dir: 0 | 1 }[] = [];
    for (const p of this.patterns) {
      const k = p.stops.indexOf(stopId);
      if (k < 0) continue;
      if (!p.loop && k === p.stops.length - 1) continue;
      out.push({ line: p.line, toward: p.toward, dir: p.dir });
    }
    return out;
  }

  modesOf(lineIds: string[]): Mode[] {
    return [...new Set(lineIds.map((id) => this.lineById.get(id)!.mode))];
  }
}

/** Give each option one honest label: Fastest, Fewer transfers, Less walking, Walk or Alternative. */
function labelResults(rs: Itinerary[]): void {
  if (!rs.length) return;
  for (const r of rs) r.label = r.lineIds.length ? 'Alternative' : 'Walk';
  const first = rs[0];
  if (first.lineIds.length) first.label = 'Fastest';
  const transit = rs.filter((r) => r.lineIds.length && r !== first);
  const fewest = [...transit].sort((a, b) => a.transfers - b.transfers || a.minutes - b.minutes)[0];
  if (fewest && fewest.transfers < first.transfers) fewest.label = 'Fewer transfers';
  const leastWalk = [...transit].filter((r) => r.label === 'Alternative').sort((a, b) => a.walkM - b.walkM)[0];
  if (leastWalk && leastWalk.walkM < first.walkM - 200) leastWalk.label = 'Less walking';
}

/** Decode the run-length encoded walkability rows produced by build-data. */
export function decodeWalkGrid(g: Network['walkGrid']): Uint8Array {
  const cells = new Uint8Array(g.w * g.h);
  g.rows.forEach((row, y) => {
    let x = 0, v = 1;
    for (const part of row.split('.')) {
      const n = Number(part);
      if (v) cells.fill(1, y * g.w + x, y * g.w + x + n);
      x += n;
      v = v ? 0 : 1;
    }
  });
  return cells;
}

class MinHeap {
  private a: [number, number][] = [];
  get size(): number {
    return this.a.length;
  }
  push(v: number, k: number): void {
    const a = this.a;
    a.push([v, k]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][1] <= a[i][1]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][1] < a[m][1]) m = l;
        if (r < a.length && a[r][1] < a[m][1]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}
