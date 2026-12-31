// SPDX-License-Identifier: MIT
// The traced official Leonida map (scripts/trace-official.py, cut up by
// scripts/build-data.mjs): land, shallows, sand, green, built-up land, roads
// and rail. Far out, the map draws a simplified copy of the whole state; close
// in, it loads square tiles of the full trace for the part in view (and a
// margin), and drops the ones far away. Colors and widths are CSS (styles.css).
import L from 'leaflet';
import type { Pt } from '../lib/types';

type Flat = number[];
interface Layer {
  land?: Flat[][];
  shallow?: Flat[][];
  sand?: Flat[][];
  green?: Flat[][];
  urban?: Flat[][];
  coast?: Flat[];
  highway?: Flat[];
  major?: Flat[];
  minor?: Flat[];
  rail?: Flat[];
}
export interface OfficialMeta {
  version: string;
  tile: number;
  tiles: string[];
  fromZoom: number;
}

/** The panes the basemap draws into, bottom to top. */
export const BASE_PANES = [
  ['sea', 205],
  ['land', 210],
  ['shore', 215],
  ['roadcase', 296],
  ['roads', 300],
  ['rail', 305],
] as const;

const POLYS = [
  ['shallow', 'sea', 'm-shallow-area'],
  ['land', 'land', 'm-land'],
  ['green', 'land', 'm-green'],
  ['urban', 'land', 'm-urban'],
  ['sand', 'land', 'm-sand'],
] as const;
const ROADS = ['minor', 'major', 'highway'] as const;

/** Coordinates to Leaflet: CRS.Simple, y down. */
const toLL = (pts: Flat, ox: number, oy: number): L.LatLng[] => {
  const out = new Array<L.LatLng>(pts.length / 2);
  for (let i = 0; i < pts.length; i += 2) out[i / 2] = L.latLng(-(pts[i + 1] + oy), pts[i] + ox);
  return out;
};

/** One tile's (or the whole state's) features as a few SVG paths per kind. */
function build(d: Layer, ox: number, oy: number, onLand: (p: L.Polygon) => void, coarse = false): L.Layer[] {
  const out: L.Layer[] = [];
  const opts = { stroke: false, interactive: false } as const;
  for (const [key, pane, className] of POLYS) {
    const polys = d[key];
    if (!polys?.length) continue;
    // one path for all of a kind: rings are filled even-odd, and the polygons of one kind never overlap
    const rings = polys.flatMap((p) => p.map((r) => toLL(r, ox, oy)));
    // far out, the land's own outline is the coastline (tiles cut the land at their edges, so they draw it apart)
    const layer = L.polygon(rings, { ...opts, pane, className: coarse && key === 'land' ? `${className} m-land-coarse` : className, smoothFactor: 0.6 });
    if (key === 'land') onLand(layer);
    out.push(layer);
  }
  const line = (key: keyof Layer, pane: string, className: string, smooth = 1) => {
    const ls = d[key] as Flat[] | undefined;
    if (!ls?.length) return;
    out.push(L.polyline(ls.map((l) => toLL(l, ox, oy)), { pane, className, interactive: false, fill: false, lineJoin: 'round', lineCap: 'round', smoothFactor: smooth }));
  };
  line('coast', 'shore', 'm-coastline', 0.6);
  for (const k of ROADS) line(k, 'roadcase', `m-rd-casing m-rd-${k}-casing`, 1.2);
  for (const k of ROADS) line(k, 'roads', `m-rd m-rd-${k}`, 1.2);
  line('rail', 'rail', 'm-rail', 1);
  return out;
}

export class OfficialBasemap {
  private map: L.Map;
  private meta: OfficialMeta;
  private coarse: L.Layer[] | null = null;
  private coarseShown = false;
  private shown = new Map<string, L.Layer[]>();
  private cache = new Map<string, Layer>();
  private loading = new Map<string, Promise<Layer | null>>();
  private have: Set<string>;
  private landLayers = new Set<L.Polygon>();
  /** called for each land path as it is drawn (the game style's ground texture) */
  onLand: (el: SVGElement) => void = () => {};
  /** called once the whole-state copy has been drawn */
  onReady: () => void = () => {};
  /** while another map is shown instead (the Official map style), load nothing */
  paused = false;

  constructor(map: L.Map, meta: OfficialMeta) {
    this.map = map;
    this.meta = meta;
    this.have = new Set(meta.tiles);
    this.loadCoarse();
  }

  private url(path: string) {
    return `/basemap/${path}?v=${this.meta.version}`;
  }

  private async fetchJson(path: string): Promise<Layer | null> {
    try {
      const res = await fetch(this.url(path));
      if (!res.ok) return null;
      return (await res.json()) as Layer;
    } catch {
      return null;
    }
  }

  private trackLand = (p: L.Polygon) => {
    this.landLayers.add(p);
    p.on('add', () => {
      const el = p.getElement() as SVGElement | undefined;
      if (el) this.onLand(el);
    });
  };

  private async loadCoarse() {
    const d = await this.fetchJson('coarse.json');
    if (!d) return;
    this.coarse = build(d, 0, 0, this.trackLand, true);
    this.update();
    this.onReady();
  }

  /** The land paths drawn now, to restyle. */
  landElements(): SVGElement[] {
    const out: SVGElement[] = [];
    for (const p of this.landLayers) {
      const el = p.getElement() as SVGElement | undefined;
      if (el && this.map.hasLayer(p)) out.push(el);
    }
    return out;
  }

  private wanted(): string[] {
    const z = this.map.getZoom();
    if (z < this.meta.fromZoom) return [];
    const b = this.map.getBounds().pad(0.35);
    const T = this.meta.tile;
    // CRS.Simple: lng is x, lat is -y
    const x0 = Math.floor(b.getWest() / T), x1 = Math.floor(b.getEast() / T);
    const y0 = Math.floor(-b.getNorth() / T), y1 = Math.floor(-b.getSouth() / T);
    const out: string[] = [];
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const k = `${tx}_${ty}`;
      if (this.have.has(k)) out.push(k);
    }
    return out;
  }

  private show(k: string, d: Layer) {
    if (this.shown.has(k)) return;
    const [tx, ty] = k.split('_').map(Number);
    const layers = build(d, tx * this.meta.tile, ty * this.meta.tile, this.trackLand);
    for (const l of layers) l.addTo(this.map);
    this.shown.set(k, layers);
  }

  private hide(k: string) {
    for (const l of this.shown.get(k) || []) {
      this.map.removeLayer(l);
      if (l instanceof L.Polygon) this.landLayers.delete(l);
    }
    this.shown.delete(k);
  }

  private setCoarse(on: boolean) {
    if (!this.coarse || on === this.coarseShown) return;
    this.coarseShown = on;
    for (const l of this.coarse) (on ? l.addTo(this.map) : this.map.removeLayer(l));
  }

  /** After a zoom or pan: the tiles for what is in view, or the whole-state copy far out. */
  update() {
    if (this.paused) return;
    const want = this.wanted();
    const keep = new Set(want);
    for (const k of [...this.shown.keys()]) if (!keep.has(k)) this.hide(k);
    if (!want.length) {
      this.setCoarse(true);
      return;
    }
    const missing = want.filter((k) => !this.cache.has(k));
    for (const k of want) {
      const d = this.cache.get(k);
      if (d) this.show(k, d);
    }
    if (!missing.length) {
      this.setCoarse(false);
      return;
    }
    // keep the simplified copy under the view until every tile in it has come
    this.setCoarse(true);
    Promise.all(
      missing.map((k) => {
        if (!this.loading.has(k)) this.loading.set(k, this.fetchJson(`t/${k}.json`));
        return this.loading.get(k)!.then((d) => {
          this.loading.delete(k);
          if (d) this.cache.set(k, d);
          // trim the cache: tiles far behind are cheap to fetch again (the service worker keeps them)
          if (this.cache.size > 48) for (const old of this.cache.keys()) { if (!this.shown.has(old) && this.cache.size > 40) this.cache.delete(old); }
        });
      }),
    ).then(() => {
      const now = this.wanted();
      if (now.join() !== want.join()) return this.update();
      for (const k of now) {
        const d = this.cache.get(k);
        if (d) this.show(k, d);
      }
      this.setCoarse(false);
    });
  }
}

/** The map's sea: one shape under everything, over the area the map pans across. */
export function seaShape(bounds: [Pt, Pt]): L.Polygon {
  const [[x0, y0], [x1, y1]] = bounds;
  const pad = 4000;
  return L.polygon(
    [
      [-(y0 - pad), x0 - pad],
      [-(y0 - pad), x1 + pad],
      [-(y1 + pad), x1 + pad],
      [-(y1 + pad), x0 - pad],
    ],
    { pane: 'sea', className: 'm-water', stroke: false, interactive: false },
  );
}
