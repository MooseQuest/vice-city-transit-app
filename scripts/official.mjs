// SPDX-License-Identifier: MIT
// The official Leonida map is the frame for every position VCT draws. This
// module turns game-world metres (the community datasets) and poster units
// (the transit poster's tracing in data/) into map units on that frame.
// data/official/georef.json holds the numbers; DATA.md explains the fit.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
export const georef = read('data/official/georef.json');

/** Game-world metres (x east, y north) to map units (x east, y south). */
export function gameToMap(gx, gy) {
  const [[a, b, c], [d, e, f]] = georef.gameToMap;
  return [a * gx + b * gy + c, d * gx + e * gy + f];
}

/** Gaussian elimination with partial pivoting; B may have several columns. */
function solve(A, B) {
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [B[c], B[p]] = [B[p], B[c]];
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      for (let k = 0; k < B[r].length; k++) B[r][k] -= f * B[c][k];
    }
  }
  const X = B.map((row) => row.map(() => 0));
  for (let r = n - 1; r >= 0; r--) {
    for (let k = 0; k < B[r].length; k++) {
      let s = B[r][k];
      for (let j = r + 1; j < n; j++) s -= A[r][j] * X[j][k];
      X[r][k] = s / A[r][r];
    }
  }
  return X;
}

const U = (r) => (r > 0 ? r * r * Math.log(r) : 0);

/**
 * Poster units to map units: a smoothing thin-plate spline through the control
 * points (data/pois/control-points.json), each row's poster position going to
 * gameToMap of its game position. Stations count most, district centres and
 * bus stops less (the rows' kind weights). Fitted once per call.
 */
export function posterToMap(cp) {
  const lambda = georef.posterToMap.lambda;
  const src = cp.rows.map((r) => [r[3], r[4]]);
  const dst = cp.rows.map((r) => gameToMap(r[1], r[2]));
  const n = src.length;
  const A = Array.from({ length: n + 3 }, () => new Array(n + 3).fill(0));
  const B = Array.from({ length: n + 3 }, () => [0, 0]);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = U(Math.hypot(src[i][0] - src[j][0], src[i][1] - src[j][1]));
    A[i][i] += lambda / cp.weights[cp.rows[i][5]];
    A[i][n] = A[n][i] = 1;
    A[i][n + 1] = A[n + 1][i] = src[i][0];
    A[i][n + 2] = A[n + 2][i] = src[i][1];
    B[i] = dst[i];
  }
  const W = solve(A, B);
  return ([x, y]) => {
    let px = W[n][0] + W[n + 1][0] * x + W[n + 2][0] * y;
    let py = W[n][1] + W[n + 1][1] * x + W[n + 2][1] * y;
    for (let i = 0; i < n; i++) {
      const u = U(Math.hypot(x - src[i][0], y - src[i][1]));
      px += W[i][0] * u;
      py += W[i][1] * u;
    }
    return [Math.round(px * 10) / 10, Math.round(py * 10) / 10];
  };
}
