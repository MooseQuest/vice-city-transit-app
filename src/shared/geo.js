// SPDX-License-Identifier: MIT
// Plain-JS geometry helpers shared by the app (via Vite) and the Node build
// scripts. Coordinates are "poster units": x grows east, y grows south.

/** @typedef {[number, number]} Pt */

/** @param {Pt} a @param {Pt} b */
export function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Cumulative distance at each vertex. @param {Pt[]} path */
export function cumulative(path) {
  const out = [0];
  for (let i = 1; i < path.length; i++) out.push(out[i - 1] + dist(path[i - 1], path[i]));
  return out;
}

/** @param {Pt[]} path */
export function pathLength(path) {
  const c = cumulative(path);
  return c[c.length - 1];
}

/**
 * Nearest point on a polyline.
 * @param {Pt[]} path @param {number[]} cum @param {Pt} p
 * @returns {{d:number, dist:number, point:Pt, seg:number}}
 */
export function project(path, cum, p) {
  let best = { d: 0, dist: Infinity, point: path[0], seg: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    /** @type {Pt} */
    const q = [a[0] + t * dx, a[1] + t * dy];
    const dd = dist(p, q);
    if (dd < best.dist - 1e-9) best = { d: cum[i] + t * Math.sqrt(len2), dist: dd, point: q, seg: i };
  }
  return best;
}

/** Point at distance d along the path. @param {Pt[]} path @param {number[]} cum @param {number} d @returns {Pt} */
export function pointAt(path, cum, d) {
  if (d <= 0) return [path[0][0], path[0][1]];
  const total = cum[cum.length - 1];
  if (d >= total) return [path[path.length - 1][0], path[path.length - 1][1]];
  let i = 1;
  while (i < cum.length && cum[i] < d) i++;
  const a = path[i - 1], b = path[i];
  const seg = cum[i] - cum[i - 1];
  const t = seg === 0 ? 0 : (d - cum[i - 1]) / seg;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/**
 * Sub-path between two distances. If d2 < d1 the result runs backwards.
 * For loop lines pass wrap=true to allow d2 < d1 meaning "go forward past the end".
 * @param {Pt[]} path @param {number[]} cum @param {number} d1 @param {number} d2 @param {boolean} [wrap]
 * @returns {Pt[]}
 */
export function slicePath(path, cum, d1, d2, wrap = false) {
  const total = cum[cum.length - 1];
  if (wrap && d2 < d1) {
    const a = slicePath(path, cum, d1, total);
    const b = slicePath(path, cum, 0, d2);
    return a.concat(b.slice(1));
  }
  if (d2 < d1) return slicePath(path, cum, d2, d1).reverse();
  /** @type {Pt[]} */
  const out = [pointAt(path, cum, d1)];
  for (let i = 0; i < path.length; i++) {
    if (cum[i] > d1 && cum[i] < d2) out.push([path[i][0], path[i][1]]);
  }
  out.push(pointAt(path, cum, d2));
  return out;
}

/** Segment intersection points between two polylines. @param {Pt[]} A @param {Pt[]} B @returns {Pt[]} */
export function intersections(A, B) {
  /** @type {Pt[]} */
  const out = [];
  for (let i = 0; i < A.length - 1; i++) {
    for (let j = 0; j < B.length - 1; j++) {
      const p = segIntersect(A[i], A[i + 1], B[j], B[j + 1]);
      if (p) out.push(p);
    }
  }
  return out;
}

/** @param {Pt} p1 @param {Pt} p2 @param {Pt} p3 @param {Pt} p4 @returns {Pt|null} */
function segIntersect(p1, p2, p3, p4) {
  const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
  const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
}

/**
 * Offset a polyline sideways by `off` (positive = to the right of travel).
 * Used to draw parallel strands where several lines share a street.
 * @param {Pt[]} pts @param {number} off @returns {Pt[]}
 */
export function offsetPolyline(pts, off) {
  if (!off || pts.length < 2) return pts.map((p) => [p[0], p[1]]);
  /** @type {Pt[]} */
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)], cur = pts[i], next = pts[Math.min(pts.length - 1, i + 1)];
    const n1 = normal(prev, cur), n2 = normal(cur, next);
    let nx = n1[0] + n2[0], ny = n1[1] + n2[1];
    const nl = Math.hypot(nx, ny);
    if (nl < 1e-6) { nx = n2[0]; ny = n2[1]; } else { nx /= nl; ny /= nl; }
    // miter length, clamped so sharp corners do not spike
    const cos = Math.max(0.5, nx * n2[0] + ny * n2[1] || 1);
    const m = off / cos;
    out.push([cur[0] + nx * m, cur[1] + ny * m]);
  }
  return out;
}

/** @param {Pt} a @param {Pt} b @returns {Pt} */
function normal(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  // right-hand normal in a y-down coordinate system
  return [-dy / l, dx / l];
}
