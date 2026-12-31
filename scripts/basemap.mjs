// SPDX-License-Identifier: MIT
// Geometry helpers for the traced official basemap (scripts/build-data.mjs):
// filling polygons into a grid, simplifying outlines, and cutting features
// into the square tiles the map loads as you pan and zoom.

/** Fill polygons ({outer, holes}) into a w x h grid of `cell`-unit cells from (x0, y0), even-odd per polygon. */
export function rasterize(polys, x0, y0, cell, w, h, out, value = 1) {
  for (const p of polys) {
    const rings = [p.outer, ...(p.holes || [])];
    let minY = Infinity, maxY = -Infinity;
    for (const r of rings) for (const pt of r) { if (pt[1] < minY) minY = pt[1]; if (pt[1] > maxY) maxY = pt[1]; }
    const gy0 = Math.max(0, Math.floor((minY - y0) / cell)), gy1 = Math.min(h - 1, Math.ceil((maxY - y0) / cell));
    for (let gy = gy0; gy <= gy1; gy++) {
      const y = y0 + (gy + 0.5) * cell;
      const xs = [];
      for (const r of rings) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i], [xj, yj] = r[j];
          if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)), b = Math.min(w - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
        for (let gx = a; gx <= b; gx++) out[gy * w + gx] = value;
      }
    }
  }
  return out;
}

/** Signed area of a ring (positive one way round, negative the other). */
export function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return a / 2;
}

/** Douglas-Peucker on an open line. */
export function simplifyLine(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const [ax, ay] = pts[i0], [bx, by] = pts[i1];
    const len = Math.hypot(bx - ax, by - ay);
    let far = 0, idx = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const [px, py] = pts[i];
      // a line that comes back to where it started (a loop) is measured from that point
      const d = len < 1e-9 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > far) { far = d; idx = i; }
    }
    if (idx > 0 && far > tol) {
      keep[idx] = 1;
      stack.push([i0, idx], [idx, i1]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Douglas-Peucker on a closed ring (split at the point farthest from the first). */
export function simplifyRing(r, tol) {
  if (r.length < 4) return r.slice();
  let fi = 0, fd = 0;
  r.forEach((p, i) => { const d = Math.hypot(p[0] - r[0][0], p[1] - r[0][1]); if (d > fd) { fd = d; fi = i; } });
  const a = simplifyLine(r.slice(0, fi + 1), tol), b = simplifyLine([...r.slice(fi), r[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

/** Polygons simplified for a far-out view: small ones and small holes dropped. */
export function simplifyPolygons(polys, tol, minArea) {
  const out = [];
  for (const p of polys) {
    if (Math.abs(ringArea(p.outer)) < minArea) continue;
    const outer = simplifyRing(p.outer, tol);
    if (outer.length < 3) continue;
    const holes = (p.holes || []).filter((h) => Math.abs(ringArea(h)) >= minArea).map((h) => simplifyRing(h, tol)).filter((h) => h.length >= 3);
    out.push({ outer, holes });
  }
  return out;
}

/** Sutherland-Hodgman: a ring cut to a rectangle [x0, y0, x1, y1]. */
export function clipRing(ring, [x0, y0, x1, y1]) {
  const edges = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i], b = input[(i + 1) % input.length];
      if (inside(b)) {
        if (!inside(a)) out.push(cut(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out;
}

/** A line cut to a rectangle: the pieces inside it (Liang-Barsky per segment). */
export function clipLine(line, [x0, y0, x1, y1]) {
  const pieces = [];
  let cur = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1];
    const dx = bx - ax, dy = by - ay;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { if (cur) { pieces.push(cur); cur = null; } continue; }
    const a = [ax + dx * t0, ay + dy * t0], b = [ax + dx * t1, ay + dy * t1];
    if (!cur) cur = [a];
    else if (t0 > 0) { pieces.push(cur); cur = [a]; }
    cur.push(b);
    if (t1 < 1) { pieces.push(cur); cur = null; }
  }
  if (cur) pieces.push(cur);
  return pieces.filter((p) => p.length >= 2);
}

const r1 = (v) => Math.round(v * 10) / 10;
/** Points relative to (ox, oy), flattened to [x, y, x, y, ...] at 0.1 unit. */
export function flat(pts, ox = 0, oy = 0) {
  const out = new Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) { out[2 * i] = r1(pts[i][0] - ox); out[2 * i + 1] = r1(pts[i][1] - oy); }
  return out;
}

/** Bounding box [x0, y0, x1, y1] of a set of point lists. */
export function bbox(lists) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lists) for (const [x, y] of l) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}
