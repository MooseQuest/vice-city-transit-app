// SPDX-License-Identifier: MIT
// Fits transit routes onto the official map's roads (scripts/build-data.mjs).
// The routes are traced from the transit poster, which draws them smoothly and
// a little off the real streets; this finds the run of real road that follows
// each one most closely, piece by piece, and keeps the poster's line wherever
// no road does.

const key = (p) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * A graph of the traced roads: nodes where roads end or meet, edges along
 * them. `lines` are point lists, or { pts, cost } where cost scales how far a
 * road counts for routing (side streets count longer, so routes keep to the
 * main roads as buses do).
 */
export function roadGraph(lines, { snap = 1.4, bridge = 3.5 } = {}) {
  const nodes = []; // [x, y]
  const cell = new Map(); // grid of node ids, 4 units square
  const g = (p) => `${Math.floor(p[0] / 4)},${Math.floor(p[1] / 4)}`;
  const nodeAt = (p) => {
    const [cx, cy] = [Math.floor(p[0] / 4), Math.floor(p[1] / 4)];
    let best = -1, bd = snap;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const id of cell.get(`${cx + dx},${cy + dy}`) || []) {
        const d = d2(nodes[id], p);
        if (d <= bd) { bd = d; best = id; }
      }
    }
    if (best >= 0) return best;
    nodes.push(p);
    const k = g(p);
    (cell.get(k) ?? cell.set(k, []).get(k)).push(nodes.length - 1);
    return nodes.length - 1;
  };
  const edges = []; // { a, b, pts, len }
  for (const item of lines) {
    const l = Array.isArray(item) ? item : item.pts;
    const cost = Array.isArray(item) ? 1 : item.cost ?? 1;
    if (l.length < 2) continue;
    const a = nodeAt(l[0]), b = nodeAt(l[l.length - 1]);
    let len = 0;
    for (let i = 1; i < l.length; i++) len += d2(l[i - 1], l[i]);
    if (a === b && len < 3) continue;
    edges.push({ a, b, pts: l, len, w: len * cost });
  }
  // short joins across the small gaps the tracing leaves (labels, junction blobs): ends only
  const deg = new Uint16Array(nodes.length);
  for (const e of edges) { deg[e.a]++; deg[e.b]++; }
  const joins = [];
  nodes.forEach((p, i) => {
    if (deg[i] !== 1) return;
    const [cx, cy] = [Math.floor(p[0] / 4), Math.floor(p[1] / 4)];
    const R = Math.ceil(bridge / 4);
    let best = -1, bd = bridge;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      for (const j of cell.get(`${cx + dx},${cy + dy}`) || []) {
        if (j === i) continue;
        const d = d2(nodes[j], p);
        if (d < bd) { bd = d; best = j; }
      }
    }
    if (best >= 0) joins.push({ a: i, b: best, pts: [p, nodes[best]], len: bd, w: bd * 1.5, join: true });
  });
  edges.push(...joins);
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { adj[e.a].push(i); adj[e.b].push(i); });
  return { nodes, edges, adj, cell };
}

/** Distance from points to a polyline, through a coarse grid around it (1 unit cells). */
function distanceField(path, pad) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of path) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  x0 = Math.floor(x0 - pad); y0 = Math.floor(y0 - pad); x1 = Math.ceil(x1 + pad); y1 = Math.ceil(y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const f = new Float32Array(w * h).fill(1e9);
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const n = Math.max(1, Math.ceil(d2(a, b) * 2));
    for (let k = 0; k <= n; k++) {
      const x = Math.round(a[0] + ((b[0] - a[0]) * k) / n) - x0, y = Math.round(a[1] + ((b[1] - a[1]) * k) / n) - y0;
      if (x >= 0 && y >= 0 && x < w && y < h) f[y * w + x] = 0;
    }
  }
  const pass = (ys, xs, nb) => {
    for (const y of ys) for (const x of xs) {
      const i = y * w + x;
      for (const [dx, dy, c] of nb) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h && f[ny * w + nx] + c < f[i]) f[i] = f[ny * w + nx] + c;
      }
    }
  };
  const ys = [...Array(h).keys()], xs = [...Array(w).keys()];
  pass(ys, xs, [[-1, 0, 1], [0, -1, 1], [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2]]);
  pass([...ys].reverse(), [...xs].reverse(), [[1, 0, 1], [0, 1, 1], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2]]);
  return (p) => {
    const x = Math.round(p[0]) - x0, y = Math.round(p[1]) - y0;
    return x >= 0 && y >= 0 && x < w && y < h ? f[y * w + x] : 1e9;
  };
}

/** Nodes within r of a point, nearest first. */
function nodesNear(G, p, r) {
  const out = [];
  const R = Math.ceil(r / 4);
  const [cx, cy] = [Math.floor(p[0] / 4), Math.floor(p[1] / 4)];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    for (const id of G.cell.get(`${cx + dx},${cy + dy}`) || []) {
      const d = d2(G.nodes[id], p);
      if (d <= r) out.push([d, id]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

class Heap {
  constructor() { this.a = []; }
  push(v, k) {
    const a = this.a;
    a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

/** Sharp turns along a run of road (a bus takes as few as it can). */
function turns(pts) {
  let n = 0, prev = null;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
    const L = Math.hypot(dx, dy);
    if (L < 1.5) continue;
    const dir = [dx / L, dy / L];
    if (prev && dir[0] * prev[0] + dir[1] * prev[1] < 0.6) n++;
    prev = dir;
  }
  return n;
}

/** Shortest road distances from a node, out to `max` units. */
function dijkstra(G, src, max, cache) {
  const k = `${src}:${max}`;
  if (cache.has(k)) return cache.get(k);
  const dist = new Map([[src, 0]]), prev = new Map();
  const heap = new Heap();
  heap.push(src, 0);
  while (heap.size) {
    const [c, u] = heap.pop();
    if (c > dist.get(u)) continue;
    for (const ei of G.adj[u]) {
      const e = G.edges[ei];
      const v = e.a === u ? e.b : e.a;
      const nc = c + e.w;
      if (nc > max) continue;
      if (nc < (dist.get(v) ?? Infinity)) { dist.set(v, nc); prev.set(v, [u, ei]); heap.push(v, nc); }
    }
  }
  const out = { dist, prev };
  cache.set(k, out);
  return out;
}

/** Points along an edge from distance `fromD` to `toD` (measured from its first point). */
function edgeSlice(e, fromD, toD) {
  const rev = toD < fromD;
  const [a, b] = rev ? [toD, fromD] : [fromD, toD];
  const out = [];
  let acc = 0;
  for (let i = 1; i < e.pts.length; i++) {
    const p = e.pts[i - 1], q = e.pts[i], L = d2(p, q);
    const s0 = acc, s1 = acc + L;
    const lerp = (d) => { const t = L ? (d - s0) / L : 0; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    if (s1 >= a && s0 <= b) {
      if (!out.length) out.push(lerp(Math.max(a, s0)));
      if (s1 <= b) out.push(q);
      else { out.push(lerp(b)); break; }
    }
    acc = s1;
  }
  if (!out.length) out.push(e.pts[0]);
  return rev ? out.reverse() : out;
}

/**
 * The route along the roads that follows `path` (hidden Markov map matching,
 * after Newson and Krumm): the path is sampled every `step` units; each sample
 * may sit on any road within `radius`, scored by its distance from the sample
 * (`sigma`); a move between two samples is scored by how far the road route
 * between them differs from the straight line (`beta`). Where no road route
 * links two samples, the path keeps its own line across the gap. Returns the
 * new path and the share of it that follows roads.
 */
export function matchPath(G, path, { step = 10, radius = 24, sigma = 10, beta = 2.5, K = 7, turn = 1.2 } = {}) {
  // segment index for finding the roads near a point
  if (!G.segs) {
    G.segs = new Map();
    G.edges.forEach((e, ei) => {
      let acc = 0;
      for (let k = 1; k < e.pts.length; k++) {
        const [p, q] = [e.pts[k - 1], e.pts[k]];
        const L = d2(p, q);
        const cells = new Set();
        const n = Math.max(1, Math.ceil(L / 4));
        for (let s = 0; s <= n; s++) cells.add(`${Math.floor((p[0] + ((q[0] - p[0]) * s) / n) / 8)},${Math.floor((p[1] + ((q[1] - p[1]) * s) / n) / 8)}`);
        for (const c of cells) (G.segs.get(c) ?? G.segs.set(c, []).get(c)).push([ei, k, acc]);
        acc += L;
      }
    });
  }
  // resample
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + d2(path[i - 1], path[i]));
  const total = cum[cum.length - 1];
  const at = (d) => {
    let i = 1;
    while (i < path.length - 1 && cum[i] < d) i++;
    const t = cum[i] === cum[i - 1] ? 0 : (d - cum[i - 1]) / (cum[i] - cum[i - 1]);
    return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
  };
  const n = Math.max(2, Math.round(total / step) + 1);
  const zs = Array.from({ length: n }, (_, i) => at((total * i) / (n - 1)));
  // candidates: the nearest point on each road near the sample
  const cands = zs.map((z) => {
    const best = new Map();
    const R = Math.ceil(radius / 8);
    const [cx, cy] = [Math.floor(z[0] / 8), Math.floor(z[1] / 8)];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      for (const [ei, k, acc] of G.segs.get(`${cx + dx},${cy + dy}`) || []) {
        const e = G.edges[ei];
        const [p, q] = [e.pts[k - 1], e.pts[k]];
        const L2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
        const t = L2 ? Math.max(0, Math.min(1, ((z[0] - p[0]) * (q[0] - p[0]) + (z[1] - p[1]) * (q[1] - p[1])) / L2)) : 0;
        const pos = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        const d = d2(pos, z);
        if (d > radius) continue;
        const prevBest = best.get(ei);
        if (!prevBest || d < prevBest.d) best.set(ei, { ei, off: acc + Math.sqrt(L2) * t, pos, d });
      }
    }
    return [...best.values()].sort((a, b) => a.d - b.d).slice(0, K);
  });
  const cache = new Map();
  /** road distance and route from candidate a to candidate b, or null */
  const link = (a, b, max) => {
    if (a.ei === b.ei) {
      const e = G.edges[a.ei];
      return { len: (Math.abs(b.off - a.off) * e.w) / (e.len || 1), pts: edgeSlice(e, a.off, b.off) };
    }
    const ea = G.edges[a.ei], eb = G.edges[b.ei];
    let best = null;
    const ka = ea.w / (ea.len || 1), kb = eb.w / (eb.len || 1);
    for (const [na, da] of [[ea.a, a.off * ka], [ea.b, (ea.len - a.off) * ka]]) {
      const D = dijkstra(G, na, max, cache);
      for (const [nb, db] of [[eb.a, b.off * kb], [eb.b, (eb.len - b.off) * kb]]) {
        const mid = D.dist.get(nb);
        if (mid == null) continue;
        const len = da + mid + db;
        if (!best || len < best.len) best = { len, na, nb };
      }
    }
    if (!best) return null;
    const D = dijkstra(G, best.na, max, cache);
    const pts = [...edgeSlice(ea, a.off, best.na === ea.a ? 0 : ea.len)];
    const chain = [];
    for (let v = best.nb; v !== best.na; ) { const [u, ei] = D.prev.get(v); chain.push([ei, u, v]); v = u; }
    for (const [ei, u] of chain.reverse()) {
      const e = G.edges[ei];
      pts.push(...(e.a === u ? e.pts : [...e.pts].reverse()).slice(1));
    }
    pts.push(...edgeSlice(eb, best.nb === eb.a ? 0 : eb.len, b.off).slice(1));
    return { len: best.len, pts };
  };
  // Viterbi, restarting where the chain breaks (no road route between two samples)
  const out = [];
  let onRoad = 0;
  let t = 0;
  while (t < n) {
    if (!cands[t].length) { out.push(zs[t]); t++; continue; }
    let score = cands[t].map((c) => -0.5 * (c.d / sigma) ** 2);
    const back = [];
    let u = t + 1;
    for (; u < n; u++) {
      if (!cands[u].length) break;
      const gc = d2(zs[u - 1], zs[u]);
      const max = gc * 3 + 25;
      const ns = [], bk = [];
      for (const c of cands[u]) {
        let bs = -Infinity, bi = -1, bl = null;
        cands[u - 1].forEach((p, i) => {
          if (!isFinite(score[i])) return;
          const l = link(p, c, max);
          if (!l || l.len > gc * 2.5 + 15) return;
          const s = score[i] - Math.abs(l.len - gc) / beta - turns(l.pts) * turn;
          if (s > bs) { bs = s; bi = i; bl = l; }
        });
        ns.push(bs === -Infinity ? -Infinity : bs - 0.5 * (c.d / sigma) ** 2);
        bk.push([bi, bl]);
      }
      if (!ns.some(isFinite)) break;
      score = ns;
      back.push(bk);
    }
    // best end, then back to the start of this run
    let j = score.indexOf(Math.max(...score));
    const legs = [];
    for (let k = back.length - 1; k >= 0; k--) {
      const [pi, l] = back[k][j];
      legs.push(l.pts);
      j = pi;
    }
    legs.reverse();
    const run = legs.flat();
    if (run.length) {
      out.push(...run);
      onRoad += (total * (u - 1 - t)) / (n - 1);
    } else out.push(zs[t]);
    t = u;
  }
  const clean = [path[0]];
  for (const p of out) if (d2(p, clean[clean.length - 1]) > 0.05) clean.push(p);
  if (d2(clean[clean.length - 1], path[path.length - 1]) > 0.05) clean.push(path[path.length - 1]);
  return { path: clean, share: total ? onRoad / total : 0 };
}

/**
 * The cheapest run of road between two points. The traced network has gaps
 * (lanes split, shields and labels printed over it), so the search may also
 * jump up to `jump` units between road ends, at `jumpCost` times the distance.
 * Null when no route is found within `stretch` times the straight distance.
 */
export function roadRoute(G, a, b, { near = 30, stretch = 2.2, jump = 45, jumpCost = 3 } = {}) {
  const straight = d2(a, b);
  const max = straight * stretch * 1.5 + 150;
  const dist = new Map(), prev = new Map();
  const heap = new Heap();
  for (const s of nodesNear(G, a, near)) {
    const c = d2(a, G.nodes[s]) * jumpCost;
    if (c < (dist.get(s) ?? Infinity)) { dist.set(s, c); prev.set(s, null); heap.push(s, c + d2(G.nodes[s], b)); }
  }
  const goal = new Set(nodesNear(G, b, near));
  let end = -1;
  while (heap.size) {
    const [, u] = heap.pop();
    const c = dist.get(u);
    if (goal.has(u)) { end = u; break; }
    const relax = (v, w, via) => {
      const nc = c + w;
      if (nc > max || nc >= (dist.get(v) ?? Infinity)) return;
      dist.set(v, nc);
      prev.set(v, via);
      heap.push(v, nc + d2(G.nodes[v], b));
    };
    for (const ei of G.adj[u]) {
      const e = G.edges[ei];
      relax(e.a === u ? e.b : e.a, e.w, [u, ei]);
    }
    for (const v of nodesNear(G, G.nodes[u], jump)) if (v !== u) relax(v, d2(G.nodes[u], G.nodes[v]) * jumpCost, [u, -1]);
  }
  if (end < 0) return null;
  const chain = [];
  for (let v = end; prev.get(v); ) { const [u, ei] = prev.get(v); chain.push([ei, u, v]); v = u; }
  chain.reverse();
  const first = chain.length ? chain[0][1] : end;
  const pts = [a, G.nodes[first]];
  for (const [ei, u, v] of chain) {
    if (ei < 0) { pts.push(G.nodes[v]); continue; }
    const e = G.edges[ei];
    pts.push(...(e.a === u ? e.pts : [...e.pts].reverse()).slice(1));
  }
  pts.push(b);
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += d2(pts[i - 1], pts[i]);
  return len <= straight * stretch + 40 ? pts : null;
}

/** The point of the graph's lines nearest `p`, within `within` units: { ei, d (along the edge), pt, dist }, or null. */
export function nearestOnGraph(G, p, within = Infinity) {
  let best = null;
  G.edges.forEach((e, ei) => {
    if (e.join) return;
    const cum = e.cum ?? (e.cum = cumulativeOf(e.pts));
    for (let i = 1; i < e.pts.length; i++) {
      const [a, b] = [e.pts[i - 1], e.pts[i]];
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
      const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
      const q = [a[0] + t * dx, a[1] + t * dy], dd = d2(p, q);
      if (dd <= within && (!best || dd < best.dist)) best = { ei, d: cum[i - 1] + t * Math.sqrt(L2), pt: q, dist: dd };
    }
  });
  return best;
}

function cumulativeOf(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + d2(pts[i - 1], pts[i]));
  return c;
}

/** The points of an edge between distances d0 and d1 along it (reversed when d1 < d0), ends included. */
function along(e, d0, d1) {
  const cum = e.cum ?? (e.cum = cumulativeOf(e.pts));
  const at = (d) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const seg = cum[i] - cum[i - 1], t = seg ? Math.max(0, Math.min(1, (d - cum[i - 1]) / seg)) : 0;
    return [i, [e.pts[i - 1][0] + t * (e.pts[i][0] - e.pts[i - 1][0]), e.pts[i - 1][1] + t * (e.pts[i][1] - e.pts[i - 1][1])]];
  };
  const [lo, hi] = [Math.min(d0, d1), Math.max(d0, d1)];
  const [i0, p0] = at(lo), [i1, p1] = at(hi);
  const out = [p0];
  for (let i = i0; i < i1; i++) if (cum[i] > lo && cum[i] < hi) out.push(e.pts[i]);
  out.push(p1);
  return d1 < d0 ? out.reverse() : out;
}

/**
 * The shortest way along a graph's lines (the railway) between two points already on them,
 * `a` and `b` as nearestOnGraph gives them: the points from a.pt to b.pt, or null.
 */
export function lineRoute(G, a, b) {
  const N = G.nodes.length, S = N, T = N + 1;
  const ea = G.edges[a.ei], eb = G.edges[b.ei];
  const extra = new Map(); // node -> [[to, w, pts]]
  const add = (u, v, w, pts) => (extra.get(u) ?? extra.set(u, []).get(u)).push([v, w, pts]);
  add(S, ea.a, a.d, () => along(ea, a.d, 0));
  add(S, ea.b, ea.len - a.d, () => along(ea, a.d, ea.len));
  add(eb.a, T, b.d, () => along(eb, 0, b.d));
  add(eb.b, T, eb.len - b.d, () => along(eb, eb.len, b.d));
  if (a.ei === b.ei) add(S, T, Math.abs(a.d - b.d), () => along(ea, a.d, b.d));
  const dist = new Map([[S, 0]]), prev = new Map();
  const heap = new Heap();
  heap.push(S, 0);
  while (heap.size) {
    const [c, u] = heap.pop();
    if (c > (dist.get(u) ?? Infinity)) continue;
    if (u === T) break;
    const relax = (v, w, via) => {
      const nc = c + w;
      if (nc >= (dist.get(v) ?? Infinity)) return;
      dist.set(v, nc);
      prev.set(v, via);
      heap.push(v, nc);
    };
    for (const [v, w, pts] of extra.get(u) || []) relax(v, w, { u, pts });
    if (u < N) for (const ei of G.adj[u]) {
      const e = G.edges[ei];
      const v = e.a === u ? e.b : e.a;
      relax(v, e.w, { u, pts: () => (e.a === u ? e.pts : [...e.pts].reverse()) });
    }
  }
  if (!prev.has(T)) return null;
  const pieces = [];
  for (let v = T; v !== S; ) { const p = prev.get(v); pieces.push(p.pts()); v = p.u; }
  const out = [];
  for (const piece of pieces.reverse()) for (const q of piece) {
    const last = out[out.length - 1];
    if (!last || d2(last, q) > 1e-6) out.push(q);
  }
  return out;
}
