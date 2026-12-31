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
/** Changing between modes at a station (train to bus, regional to Amloco) may take a longer walk. */
export const STATION_TRANSFER_M = 750;
export const DEFAULT_MAX_WALK_M = 1500;
/** Streets are not straight lines: walking distance = straight distance x this. */
export const WALK_DETOUR = 1.2;
/** The longest walk offered as a trip of its own. */
export const WALK_ONLY_MAX_M = 4000;
/** How far the planner looks for a stop on foot when none is within the walking limit. */
export const FAR_WALK_M = 6000;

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

/** A walk to or from a stop: meters, and the way around water when it is not a straight line. */
interface Walk {
  id: string;
  m: number;
  route?: () => Pt[];
}

/** A grid search's results, over a window of the walk grid. */
interface GridSearch {
  gs: Float64Array;
  from: Int32Array;
  x0: number;
  y0: number;
  ww: number;
  wh: number;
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
  private walkNeighbors = new Map<string, Walk[]>();
  private districtNames = new Map<string, string>();
  private walkCells: Uint8Array;
  /**
   * Graph nodes: each stop appears twice. [0, S) is "at the stop" (the trip
   * started there or a ride just ended there); [S, 2S) is "walked to the stop".
   * Walks only leave the first kind, so a trip never strings walks together:
   * one walk between rides, at most, and none at the ends but the way in and out.
   */
  private stopCount = 0;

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
    this.stopCount = net.stops.length;
    this.nodeCount = net.stops.length * 2;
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
    const gx = Math.floor((p[0] - g.x0) / g.cell), gy = Math.floor((p[1] - g.y0) / g.cell);
    // the grid covers the state and a margin of sea: beyond it is open water
    if (gx < 0 || gy < 0 || gx >= g.w || gy >= g.h) return false;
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

  /** The walkable grid cell nearest a point, within `r` cells (shorelines, piers, a swamp), or -1. */
  private dryCellNear(p: Pt, r = 4): number {
    const g = this.net.walkGrid;
    const W = g.w, H = g.h, c = g.cell;
    const x0 = Math.min(W - 1, Math.max(0, Math.floor((p[0] - g.x0) / c))), y0 = Math.min(H - 1, Math.max(0, Math.floor((p[1] - g.y0) / c)));
    if (this.walkCells[y0 * W + x0]) return y0 * W + x0;
    let best = -1, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= W || y >= H || !this.walkCells[y * W + x]) continue;
      if (dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = y * W + x; }
    }
    return best;
  }

  /**
   * Shortest walks over the grid from one point, out to maxM: A* toward a
   * single target when one is given, otherwise a flood to everywhere in reach.
   * It works in a window around the start just big enough for the budget, so
   * a short walk costs a few thousand cells, not the whole map.
   */
  private gridSearch(a: Pt, maxM: number, target?: Pt): GridSearch | null {
    const g = this.net.walkGrid;
    const W = g.w, H = g.h;
    // a trip's end can be a town's middle in a swamp or out on a pier: dry ground a little farther off will do
    const s = this.dryCellNear(a, 16);
    if (s < 0) return null;
    const t = target ? this.dryCellNear(target, 16) : -1;
    if (target && t < 0) return null;
    // budget in cells of walking, so a hopeless search stops early
    const maxCells = maxM / WALK_DETOUR / this.net.scaleMetersPerUnit / g.cell;
    // no walk within budget gets further than this from the start, in either axis
    const R = Math.ceil(maxCells) + 1;
    const sx = s % W, sy = Math.floor(s / W);
    const x0 = Math.max(0, sx - R), y0 = Math.max(0, sy - R);
    const ww = Math.min(W - 1, sx + R) - x0 + 1, wh = Math.min(H - 1, sy + R) - y0 + 1;
    const at = (x: number, y: number) => (y - y0) * ww + (x - x0);
    const tx = t % W, ty = Math.floor(t / W);
    const h = (x: number, y: number) => {
      if (t < 0) return 0;
      const dx = Math.abs(x - tx), dy = Math.abs(y - ty);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };
    const gs = new Float64Array(ww * wh).fill(Infinity);
    const from = new Int32Array(ww * wh).fill(-1);
    const heap = new MinHeap();
    gs[at(sx, sy)] = 0;
    heap.push(at(sx, sy), h(sx, sy));
    const tw = t < 0 ? -1 : tx >= x0 && tx < x0 + ww && ty >= y0 && ty < y0 + wh ? at(tx, ty) : -2;
    if (tw === -2) return { gs, from, x0, y0, ww, wh };
    while (heap.size) {
      const [u, f] = heap.pop()!;
      const ux = (u % ww) + x0, uy = Math.floor(u / ww) + y0;
      if (f > gs[u] + h(ux, uy) + 1e-9) continue;
      if (u === tw) break;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = ux + dx, y = uy + dy;
        if (x < x0 || y < y0 || x >= x0 + ww || y >= y0 + wh) continue;
        if (!this.walkCells[y * W + x]) continue;
        // no cutting a corner between two wet cells
        if (dx && dy && !this.walkCells[uy * W + x] && !this.walkCells[y * W + ux]) continue;
        const v = at(x, y);
        const ng = gs[u] + (dx && dy ? Math.SQRT2 : 1);
        if (ng >= gs[v] || ng + h(x, y) > maxCells) continue;
        gs[v] = ng;
        from[v] = u;
        heap.push(v, ng + h(x, y));
      }
    }
    return { gs, from, x0, y0, ww, wh };
  }

  /** Walking cost in cells from the search's start to a grid cell, or Infinity. */
  private gridCost(search: GridSearch, k: number): number {
    const W = this.net.walkGrid.w;
    const x = (k % W) - search.x0, y = Math.floor(k / W) - search.y0;
    if (x < 0 || y < 0 || x >= search.ww || y >= search.wh) return Infinity;
    return search.gs[y * search.ww + x];
  }

  /** The walk from a to b found by a grid search from a, straightened where the ground allows. */
  private gridPath(search: GridSearch, a: Pt, b: Pt): { path: Pt[]; meters: number } | null {
    const g = this.net.walkGrid;
    const t = this.dryCellNear(b, 16);
    if (t < 0 || !isFinite(this.gridCost(search, t))) return null;
    const cells: Pt[] = [];
    const tw = (Math.floor(t / g.w) - search.y0) * search.ww + ((t % g.w) - search.x0);
    for (let k = tw; k !== -1; k = search.from[k]) cells.push([g.x0 + ((k % search.ww) + search.x0 + 0.5) * g.cell, g.y0 + (Math.floor(k / search.ww) + search.y0 + 0.5) * g.cell]);
    cells.reverse();
    const raw: Pt[] = [a, ...cells, b];
    // from each kept point, go as far along as a dry straight line reaches
    const path: Pt[] = [raw[0]];
    let i = 0;
    while (i < raw.length - 1) {
      let j = i + 1;
      while (j + 1 < raw.length && this.canWalk(raw[i], raw[j + 1])) j++;
      path.push(raw[j]);
      i = j;
    }
    let units = 0;
    for (let k = 1; k < path.length; k++) units += dist(path[k - 1], path[k]);
    return { path, meters: this.m(units) * WALK_DETOUR };
  }

  /**
   * The shortest walk over walkable ground (land, streets, bridges, causeways)
   * from a to b, no longer than maxM: a straight line when that stays dry,
   * otherwise around the water.
   */
  walkRoute(a: Pt, b: Pt, maxM: number): { path: Pt[]; meters: number } | null {
    const straight = this.walkMeters(a, b);
    if (straight != null) return straight <= maxM ? { path: [a, b], meters: straight } : null;
    if (this.m(dist(a, b)) * WALK_DETOUR > maxM) return null;
    const search = this.gridSearch(a, maxM, b);
    const r = search && this.gridPath(search, a, b);
    return r && r.meters <= maxM ? r : null;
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
    const st = this.net.stops;
    const modes = new Map<string, Set<Mode>>();
    for (const l of this.net.lines) for (const id of l.stopIds) (modes.get(id) ?? modes.set(id, new Set()).get(id)!).add(l.mode);
    /** a change of mode at a station gets the longer walk */
    const limit = (a: Stop, b: Stop) => {
      const ma = modes.get(a.id), mb = modes.get(b.id);
      const station = [...(ma ?? []), ...(mb ?? [])].some((m) => m !== 'bus');
      const change = !ma || !mb || [...ma].some((m) => !mb.has(m)) || [...mb].some((m) => !ma.has(m));
      return station && change ? STATION_TRANSFER_M : TRANSFER_WALK_M;
    };
    // the limits are straight-line distances, as they always were; walking adds the street detour
    const maxUnits = STATION_TRANSFER_M / this.net.scaleMetersPerUnit;
    for (const s of st) this.walkNeighbors.set(s.id, []);
    for (let i = 0; i < st.length; i++) {
      for (let j = i + 1; j < st.length; j++) {
        const a = st[i], b = st[j];
        let walk: { m: number; path?: Pt[] } | null = null;
        if (a.pos && b.pos) {
          if (dist(a.pos, b.pos) > maxUnits) continue;
          const max = limit(a, b) * WALK_DETOUR;
          const r = this.walkRoute(a.pos, b.pos, max);
          if (r) walk = { m: r.meters, path: r.path.length > 2 ? r.path : undefined };
        } else if (a.offmap && b.offmap && a.town && a.town === b.town) walk = { m: 150 };
        if (walk) {
          const path = walk.path;
          this.walkNeighbors.get(a.id)!.push({ id: b.id, m: walk.m, route: path && (() => path) });
          this.walkNeighbors.get(b.id)!.push({ id: a.id, m: walk.m, route: path && (() => [...path].reverse()) });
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
        const walkedNode = this.stopCount + stopNode;
        const rideNode = p.nodeBase + k;
        const canBoard = p.loop || k < n - 1;
        const canAlight = p.loop || k > 0;
        if (canBoard) {
          const board: Edge = { to: rideNode, kind: 'board', cost: 0, lineIdx: p.lineIdx, dir: p.dir, pos: k };
          edges[stopNode].push(board);
          edges[walkedNode].push(board);
        }
        if (canAlight) edges[rideNode].push({ to: stopNode, kind: 'alight', cost: 0 });
        const hasNext = p.loop || k < n - 1;
        if (hasNext) edges[rideNode].push({ to: p.nodeBase + ((k + 1) % n), kind: 'ride', cost: p.seg[k] });
      }
    }
    for (const s of this.net.stops) {
      const from = this.stopIndex.get(s.id)!;
      for (const nb of this.walkNeighbors.get(s.id)!) {
        edges[from].push({ to: this.stopCount + this.stopIndex.get(nb.id)!, kind: 'walk', cost: walkMinutes(nb.m) });
      }
    }
    this.baseEdges = edges;
  }

  /**
   * Stops reachable on foot from an endpoint, in meters, with the way around
   * the water when a straight line would cross it. A stop endpoint also
   * reaches the stops a short walk away, off the map included.
   */
  accessStops(ep: Endpoint, maxWalkM: number): Walk[] {
    if (ep.stopId) return [{ id: ep.stopId, m: 0 }, ...(this.walkNeighbors.get(ep.stopId) || [])];
    if (!ep.pos) return [];
    const p = ep.pos;
    let flood: GridSearch | null | undefined;
    const all: Walk[] = [];
    for (const s of this.net.stops) {
      if (!s.pos) continue;
      const to = s.pos;
      const straight = this.walkMeters(p, to);
      if (straight != null) {
        all.push({ id: s.id, m: straight });
        continue;
      }
      if (this.m(dist(p, to)) * WALK_DETOUR > maxWalkM) continue;
      // one flood from the endpoint serves every stop around the water
      if (flood === undefined) flood = this.gridSearch(p, maxWalkM);
      const t = flood ? this.dryCellNear(to, 8) : -1;
      const cost = flood && t >= 0 ? this.gridCost(flood, t) : Infinity;
      if (!flood || !isFinite(cost)) continue;
      const f = flood;
      const m = cost * this.net.walkGrid.cell * this.net.scaleMetersPerUnit * WALK_DETOUR;
      let cached: Pt[] | undefined;
      all.push({ id: s.id, m, route: () => (cached ??= this.gridPath(f, p, to)?.path ?? [p, to]) });
    }
    // Nothing in reach (a town out in the country, an island the trace has no bridge to):
    // the nearest stops on foot, however far, so a trip can still start or end there. A stop
    // far off in a straight line across open country does not stand in for a nearer one by road
    // (and none farther on foot than that one can beat it, so the search goes no farther).
    const nearest = all.reduce((m, x) => Math.min(m, x.m), Infinity);
    if (nearest > maxWalkM) {
      const far = this.gridSearch(p, Math.min(FAR_WALK_M, nearest));
      if (far) {
        const have = new Map(all.map((x, i) => [x.id, i]));
        for (const s of this.net.stops) {
          if (!s.pos) continue;
          const t = this.dryCellNear(s.pos, 8);
          const cost = t >= 0 ? this.gridCost(far, t) : Infinity;
          if (!isFinite(cost)) continue;
          const to = s.pos;
          let cached: Pt[] | undefined;
          const w: Walk = { id: s.id, m: cost * this.net.walkGrid.cell * this.net.scaleMetersPerUnit * WALK_DETOUR, route: () => (cached ??= this.gridPath(far, p, to)?.path ?? [p, to]) };
          const i = have.get(s.id);
          if (i == null) all.push(w);
          else if (w.m < all[i].m) all[i] = w;
        }
      }
    }
    all.sort((a, b) => a.m - b.m);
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
    const ends = { access: this.accessStops(from, maxWalkM), egress: this.accessStops(to, maxWalkM) };
    let best: Itinerary | null = null;
    for (const pr of profiles) {
      const it = this.search(from, to, opts, pr, ends);
      if (pr.label === 'Fastest') best = it;
      push(it, pr.label);
    }
    if (best) {
      for (const lid of best.lineIds) {
        push(this.search(from, to, opts, { label: 'Alternative', walkWeight: 1, boardPenalty: 6, banned: new Set([lid]) }, ends), 'Alternative');
      }
    }
    // A walk-only option, over land, streets, bridges and causeways, when it is
    // short or not much slower than the quickest ride.
    if (from.pos && to.pos) {
      const route = this.walkRoute(from.pos, to.pos, WALK_ONLY_MAX_M);
      const quickest = Math.min(...results.map((r) => r.minutes));
      if (route) {
        const walk = this.walkOnly(from, to, route, opts);
        if (!results.length || route.meters <= DEFAULT_MAX_WALK_M || walk.minutes <= quickest * 1.25) push(walk, 'Walk');
      }
    }
    results.sort((a, b) => a.minutes - b.minutes || a.transfers - b.transfers);
    const top = results.slice(0, opts.maxResults ?? 5);
    labelResults(top);
    return top;
  }

  private walkOnly(from: Endpoint, to: Endpoint, route: { path: Pt[]; meters: number }, opts: PlanOptions): Itinerary {
    const leg: WalkLeg = { kind: 'walk', from, to, distanceM: route.meters, minutes: walkMinutes(route.meters), path: route.path };
    return this.finish([leg], opts, 'walk');
  }

  private search(from: Endpoint, to: Endpoint, opts: PlanOptions, pr: Profile, ends: { access: Walk[]; egress: Walk[] }): Itinerary | null {
    const O = this.nodeCount, D = this.nodeCount + 1;
    const N = this.nodeCount + 2;
    const allowed = (l: Line) => (opts.modes?.[l.mode] ?? true) && !pr.banned?.has(l.id);
    const access = ends.access;
    const egress = new Map(ends.egress.map((x) => [this.stopIndex.get(x.id)!, x.m]));
    if (!access.length || !egress.size) return null;

    const distArr = new Float64Array(N).fill(Infinity);
    const timeArr = new Float64Array(N).fill(Infinity); // unweighted elapsed minutes
    const prev = new Int32Array(N).fill(-1);
    const prevEdge: (Edge | null)[] = new Array(N).fill(null);
    const heap = new MinHeap();
    distArr[O] = 0;
    timeArr[O] = 0;
    heap.push(O, 0);
    // the way in arrives on foot, so no second walk follows it before a ride
    const accessEdges: Edge[] = access.map((a) => ({ to: this.stopCount + this.stopIndex.get(a.id)!, kind: 'walk', cost: walkMinutes(a.m) }));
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
          const stopId = this.net.stops[this.stopOf(u)].id;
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
      // the way out leaves only from a stop a ride ended at, never after another walk
      const eg = u < this.stopCount ? egress.get(u) : undefined;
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
    return this.toItinerary(chain, from, to, opts, timeArr, ends);
  }

  /** The stop index of a stop node of either kind. */
  private stopOf(node: number): number {
    return node >= this.stopCount ? node - this.stopCount : node;
  }

  private endpointForStop(id: string): Endpoint {
    const s = this.stopById.get(id)!;
    return { kind: 'stop', id, name: s.name, pos: s.pos, stopId: id };
  }

  private toItinerary(chain: { node: number; edge: Edge | null }[], from: Endpoint, to: Endpoint, opts: PlanOptions, timeArr: Float64Array, ends: { access: Walk[]; egress: Walk[] }): Itinerary {
    const O = this.nodeCount, D = this.nodeCount + 1;
    const legs: Leg[] = [];
    let i = 1;
    const nodeEndpoint = (node: number): Endpoint => (node === O ? from : node === D ? to : this.endpointForStop(this.net.stops[this.stopOf(node)].id));
    while (i < chain.length) {
      const { edge } = chain[i];
      if (!edge) { i++; continue; }
      if (edge.kind === 'walk') {
        // merge consecutive walk edges (a trip has one at a time, but stay general)
        const start = chain[i - 1].node;
        let j = i;
        while (j + 1 < chain.length && chain[j + 1].edge?.kind === 'walk') j++;
        const pts: Pt[] = [];
        let meters = 0;
        for (let k = i; k <= j; k++) {
          const hop = this.walkHop(chain[k - 1].node, chain[k].node, nodeEndpoint, ends);
          meters += hop.m;
          for (const q of hop.path) {
            const last = pts[pts.length - 1];
            if (!last || last[0] !== q[0] || last[1] !== q[1]) pts.push(q);
          }
        }
        const end = chain[j].node;
        // no empty step from a stop to itself (a trip that starts or ends at a stop, on or off the map)
        const sameStop = !!nodeEndpoint(start).stopId && nodeEndpoint(start).stopId === nodeEndpoint(end).stopId;
        if (start !== end && !sameStop && (meters > 1 || pts.length < 2)) {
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

  /** Length and shape of one walk in a trip: the way in, a transfer, or the way out. */
  private walkHop(a: number, b: number, nodeEndpoint: (n: number) => Endpoint, ends: { access: Walk[]; egress: Walk[] }): { m: number; path: Pt[] } {
    const O = this.nodeCount, D = this.nodeCount + 1;
    const ea = nodeEndpoint(a), eb = nodeEndpoint(b);
    let w: Walk | undefined;
    let reverse = false;
    if (a === O) w = ends.access.find((x) => x.id === eb.stopId);
    else if (b === D) {
      w = ends.egress.find((x) => x.id === ea.stopId);
      reverse = true; // found from the destination's side
    } else w = this.walkNeighbors.get(ea.stopId!)?.find((x) => x.id === eb.stopId);
    const straight = [ea.pos, eb.pos].filter((p): p is Pt => !!p);
    let path = w?.route ? w.route() : straight;
    if (reverse && w?.route) path = [...path].reverse();
    const m = w?.m ?? (ea.pos && eb.pos ? this.m(dist(ea.pos, eb.pos)) * WALK_DETOUR : 150);
    return { m, path };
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
        // off-map hop: approximate length from the explicit minutes, drawn straight between the two stops
        meters += (p.seg[positions[k]] * REAL_SECONDS_PER_GAME_MINUTE * line.speedKmh) / 3.6;
        const pa = this.stopById.get(p.stops[positions[k]])?.pos, pb = this.stopById.get(p.stops[positions[k + 1]])?.pos;
        if (pa && pb) {
          // Leaving Vice City: along the traced route to where it ends, then the drawn leg to the off-map stop.
          // Coming back: the leg to that point, then along the route. As the line is drawn on the map.
          const end = cum[cum.length - 1];
          const endPt = line.path[line.path.length - 1];
          let pts: Pt[];
          if (a != null) pts = [...slicePath(line.path, cum, a, end), ...offLeg(line, endPt, pb).slice(1)];
          else if (b != null) pts = [...offLeg(line, pa, endPt), ...slicePath(line.path, cum, b, end).reverse().slice(1)];
          else pts = offLeg(line, pa, pb);
          for (const q of pts) {
            const last = path[path.length - 1];
            if (!last || last[0] !== q[0] || last[1] !== q[1]) path.push(q);
          }
        }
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

/** The drawn leg of a line between two of its off-map stops (either way round), or a straight line. */
function offLeg(line: Line, a: Pt, b: Pt): Pt[] {
  const same = (p: Pt, q: Pt) => Math.abs(p[0] - q[0]) < 0.6 && Math.abs(p[1] - q[1]) < 0.6;
  for (const leg of line.offLegs || []) {
    if (same(leg[0], a) && same(leg[leg.length - 1], b)) return leg;
    if (same(leg[0], b) && same(leg[leg.length - 1], a)) return [...leg].reverse();
  }
  return [a, b];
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
