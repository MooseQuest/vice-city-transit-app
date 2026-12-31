// SPDX-License-Identifier: MIT
// Renders poster-style SVG maps (the look of the in-game transit signs) from
// network.json, over the traced official map's whole-state copy
// (public/basemap/coarse.json, written by npm run data). Used by
// scripts/build-pdfs.mjs and scripts/build-social.mjs.
import { offsetPolyline } from './geo.js';

export const POSTER = {
  land: '#E6DED6',
  water: '#B4A79F',
  road: '#F4EEE8',
  roadCasing: '#D9CEC5',
  airport: '#DCD2CA',
  label: '#1D1A18',
  halo: '#E6DED6',
  ink: '#1D1A18',
  rail: '#9C8478',
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const f = (n) => Math.round(n * 100) / 100;

/**
 * @param {any} net network.json
 * @param {{ view:[number,number,number,number], width:number, height:number, base:any, focusLine?:string|null, labelStops?:boolean, labelDistricts?:boolean, dimOthers?:boolean, lineWidth?:number, railway?:boolean, offPath?:boolean, stopSize?:number, stopLabelSize?:number }} o
 *   view = [x0, y0, x1, y1] in map units; width/height in px (or pt) of the output;
 *   base = the traced official map's whole-state copy (public/basemap/coarse.json);
 *   railway = draw the traced railway; offPath = draw the focus line beyond Vice City too (dashed);
 *   stopSize, stopLabelSize = the focus line's stop markers and names, in px (else they scale with the view).
 */
export function posterMapSvg(net, o) {
  const [x0, y0, x1, y1] = o.view;
  const k = Math.min(o.width / (x1 - x0), o.height / (y1 - y0));
  const ox = (o.width - (x1 - x0) * k) / 2 - x0 * k;
  const oy = (o.height - (y1 - y0) * k) / 2 - y0 * k;
  const X = (x) => f(x * k + ox);
  const Y = (y) => f(y * k + oy);
  const pts = (path) => path.map((p) => `${X(p[0])},${Y(p[1])}`).join(' ');
  const ring = (path) => 'M' + path.map((p) => `${X(p[0])} ${Y(p[1])}`).join('L') + 'Z';
  const lw = o.lineWidth ?? Math.max(2, Math.min(6, k * 1.6));
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}" font-family="Helvetica Neue, Helvetica, Arial, Liberation Sans, DejaVu Sans, sans-serif">`);
  out.push(`<defs><clipPath id="clip"><rect width="${o.width}" height="${o.height}"/></clipPath></defs><g clip-path="url(#clip)">`);
  // the sea, the land (lakes as holes) and the main roads, from the traced official map
  out.push(`<rect width="${o.width}" height="${o.height}" fill="${POSTER.water}"/>`);
  const unflat = (a) => { const r = []; for (let i = 0; i < a.length; i += 2) r.push([a[i], a[i + 1]]); return r; };
  const inView = (r) => r.some(([x, y]) => x >= x0 - 40 && x <= x1 + 40 && y >= y0 - 40 && y <= y1 + 40);
  for (const poly of o.base.land) {
    const rings = poly.map(unflat);
    if (inView(rings[0])) out.push(`<path fill-rule="evenodd" fill="${POSTER.land}" d="${rings.map(ring).join('')}"/>`);
  }
  for (const poly of o.base.urban) {
    const rings = poly.map(unflat);
    if (inView(rings[0])) out.push(`<path fill-rule="evenodd" fill="${POSTER.airport}" d="${rings.map(ring).join('')}"/>`);
  }
  // streets: the official map's main roads, and every street a bus or the Metro Mule runs along
  const mainRoads = [...o.base.highway, ...o.base.major].map(unflat).filter(inView);
  const corridors = [...mainRoads, ...net.lines.filter((l) => l.mode === 'bus' || l.mode === 'mover').map((l) => l.path)];
  const rw = Math.max(1.2, k * 1.1);
  out.push(`<g fill="none" stroke-linecap="round" stroke-linejoin="round">`);
  for (const c of corridors) out.push(`<polyline points="${pts(c)}" stroke="${POSTER.roadCasing}" stroke-width="${f(rw + 1.6)}"/>`);
  for (const c of corridors) out.push(`<polyline points="${pts(c)}" stroke="${POSTER.road}" stroke-width="${f(rw)}"/>`);
  out.push(`</g>`);
  if (o.railway && o.base.rail) {
    out.push(`<g fill="none" stroke="${POSTER.rail}" stroke-width="${f(Math.max(1, k * 0.7))}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const r of o.base.rail.map(unflat).filter(inView)) out.push(`<polyline points="${pts(r)}"/>`);
    out.push(`</g>`);
  }
  // lines
  const focus = o.focusLine ? net.lines.find((l) => l.id === o.focusLine) : null;
  const drawn = net.lines.filter((l) => l.mode !== 'regional' || (focus && focus.id === l.id));
  const sep = (lw * 0.95) / k;
  out.push(`<g fill="none" stroke-linecap="round" stroke-linejoin="round">`);
  for (const l of drawn) {
    if (focus && l.id === focus.id) continue;
    const p = offsetPolyline(l.path, l.slot * sep);
    const op = focus && o.dimOthers !== false ? 0.28 : 1;
    const w = focus ? lw * 0.55 : lw;
    out.push(`<polyline points="${pts(p)}" stroke="${POSTER.land}" stroke-width="${f(w + 2)}" opacity="${op}"/>`);
    out.push(`<polyline points="${pts(p)}" stroke="${l.color}" stroke-width="${f(w)}" opacity="${op}"${l.mode === 'ferry' ? ` stroke-dasharray="${f(w * 2)} ${f(w * 1.6)}"` : ''}/>`);
  }
  if (focus && o.offPath && focus.offPath) {
    const p = focus.offPath;
    out.push(`<polyline points="${pts(p)}" stroke="#FFFFFF" stroke-width="${f(lw * 1.2 + 3)}"/>`);
    out.push(`<polyline points="${pts(p)}" stroke="${focus.color}" stroke-width="${f(lw * 1.2)}" stroke-dasharray="${f(lw * 2.4)} ${f(lw * 1.6)}"/>`);
  }
  if (focus) {
    const p = focus.path;
    out.push(`<polyline points="${pts(p)}" stroke="#FFFFFF" stroke-width="${f(lw * 1.6 + 4)}"/>`);
    out.push(`<polyline points="${pts(p)}" stroke="${focus.color}" stroke-width="${f(lw * 1.6)}"${focus.mode === 'ferry' ? ` stroke-dasharray="${f(lw * 3)} ${f(lw * 2)}"` : ''}/>`);
  }
  out.push(`</g>`);
  // district labels
  if (o.labelDistricts !== false) {
    const fs = Math.max(7, Math.min(15, k * 4.2));
    out.push(`<g font-weight="800" font-size="${f(fs)}" fill="${POSTER.label}" text-anchor="middle" paint-order="stroke" stroke="${POSTER.halo}" stroke-width="${f(fs * 0.28)}" stroke-linejoin="round">`);
    for (const d of net.districts) {
      if (d.at[0] < x0 - 20 || d.at[0] > x1 + 20 || d.at[1] < y0 - 10 || d.at[1] > y1 + 10) continue;
      out.push(`<text x="${X(d.at[0])}" y="${Y(d.at[1]) + fs * 0.35}" opacity="${focus ? 0.55 : 1}">${esc(d.label || d.name)}</text>`);
    }
    out.push(`</g>`);
  }
  // stops of the focus line, with labels
  if (focus) {
    const stopById = new Map(net.stops.map((s) => [s.id, s]));
    const r = o.stopSize ?? Math.max(3, Math.min(6.5, k * 1.5));
    const fs = o.stopLabelSize ?? Math.max(6.5, Math.min(11, k * 2.6));
    const boxes = [];
    out.push(`<g>`);
    const seen = new Set();
    for (const id of focus.stopIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const s = stopById.get(id);
      if (!s || !s.pos) continue;
      const cx = X(s.pos[0]), cy = Y(s.pos[1]);
      const xfer = s.lines.length > 1;
      const shape = s.kind !== 'bus' || s.timepoint ? 'rect' : 'circle';
      if (shape === 'rect') out.push(`<rect x="${f(cx - r * 1.1)}" y="${f(cy - r * 1.1)}" width="${f(r * 2.2)}" height="${f(r * 2.2)}" rx="${f(r * 0.4)}" fill="#fff" stroke="${focus.color}" stroke-width="${f(r * 0.6)}"/>`);
      else out.push(`<circle cx="${cx}" cy="${cy}" r="${f(r)}" fill="#fff" stroke="${xfer ? POSTER.ink : focus.color}" stroke-width="${f(r * 0.55)}"/>`);
      boxes.push({ x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
    }
    out.push(`</g>`);
    if (o.labelStops !== false) {
      out.push(`<g font-size="${f(fs)}" font-weight="700" fill="${POSTER.ink}" paint-order="stroke" stroke="#FFFFFF" stroke-width="${f(fs * 0.32)}" stroke-linejoin="round">`);
      seen.clear();
      for (const id of focus.stopIds) {
        if (seen.has(id)) continue;
        seen.add(id);
        const s = stopById.get(id);
        if (!s || !s.pos) continue;
        const cx = X(s.pos[0]), cy = Y(s.pos[1]);
        const w = s.name.length * fs * 0.56, h = fs * 1.15;
        const gap = r + 3;
        const cands = [
          [cx + gap, cy + h * 0.33, 'start', cx + gap, cy - h / 2],
          [cx - gap, cy + h * 0.33, 'end', cx - gap - w, cy - h / 2],
          [cx, cy - gap - 1, 'middle', cx - w / 2, cy - gap - h],
          [cx, cy + gap + h * 0.8, 'middle', cx - w / 2, cy + gap],
          [cx + gap * 0.8, cy - gap * 0.8, 'start', cx + gap * 0.8, cy - gap * 0.8 - h],
          [cx - gap * 0.8, cy + gap * 0.8 + h * 0.7, 'end', cx - gap * 0.8 - w, cy + gap * 0.8],
        ];
        for (const [tx, ty, anchor, bx, by] of cands) {
          const b = { x: bx, y: by, w, h };
          if (b.x < 2 || b.y < 2 || b.x + b.w > o.width - 2 || b.y + b.h > o.height - 2) continue;
          if (boxes.some((q) => b.x < q.x + q.w && b.x + b.w > q.x && b.y < q.y + q.h && b.y + b.h > q.y)) continue;
          boxes.push(b);
          out.push(`<text x="${f(tx)}" y="${f(ty)}" text-anchor="${anchor}">${esc(s.name)}</text>`);
          break;
        }
      }
      out.push(`</g>`);
    }
  } else {
    // stations on the system map
    const r = Math.max(2.5, Math.min(5, k * 1.2));
    for (const s of net.stops) {
      if (!s.pos || s.kind === 'bus') continue;
      const l = net.lines.find((x) => x.id === s.lines[0]);
      out.push(`<rect x="${f(X(s.pos[0]) - r)}" y="${f(Y(s.pos[1]) - r)}" width="${f(r * 2)}" height="${f(r * 2)}" rx="${f(r * 0.35)}" fill="#fff" stroke="${l ? l.color : POSTER.ink}" stroke-width="${f(r * 0.6)}"/>`);
    }
  }
  out.push(`</g></svg>`);
  return out.join('');
}

/** Bounding box of a line's on-map geometry with padding, as [x0,y0,x1,y1]. */
export function lineView(net, line, pad = 40, aspect = 1) {
  let xs = line.path.map((p) => p[0]), ys = line.path.map((p) => p[1]);
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  // minimum extent so short lines still show context
  const minW = 260;
  if (x1 - x0 < minW) { const c = (x0 + x1) / 2; x0 = c - minW / 2; x1 = c + minW / 2; }
  if (y1 - y0 < minW / aspect) { const c = (y0 + y1) / 2; y0 = c - minW / aspect / 2; y1 = c + minW / aspect / 2; }
  // match the target aspect (width / height)
  const w = x1 - x0, h = y1 - y0;
  if (w / h > aspect) { const nh = w / aspect; const c = (y0 + y1) / 2; y0 = c - nh / 2; y1 = c + nh / 2; }
  else { const nw = h * aspect; const c = (x0 + x1) / 2; x0 = c - nw / 2; x1 = c + nw / 2; }
  return [x0, y0, x1, y1];
}
