// SPDX-License-Identifier: MIT
// Interactive map. Leaflet with a flat (non-geographic) CRS: one unit is one
// "poster unit" (about 7 m). LatLng = [-y, x].
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'preact/hooks';
import { offsetPolyline } from '../shared/geo.js';
import { track } from '../lib/analytics';
import { lineById, net, pointEndpoint, stopById } from '../lib/net';
import { navigate } from '../lib/route';
import { ui, type UiState } from '../lib/ui-state';
import type { Itinerary, Line, Pt } from '../lib/types';
import { gameDuration } from '../lib/format';
import { MODE_PATHS } from '../ui/common';
import { isPoi, poiBadges, poiCategory } from '../lib/poi';
import type { Place } from '../lib/types';
import type { Holiday } from '../lib/holiday';
import { HOLIDAY_PATTERN_ID, holidayDefs } from './holiday';
import { TERRAIN_PATTERN_ID, terrainDefs } from './terrain';

const ll = (p: Pt): L.LatLngExpression => [-p[1], p[0]];
const toPt = (l: L.LatLng): Pt => [l.lng, -l.lat];

const CATEGORY_GLYPH: Record<string, string> = {
  transport: 'M4 9h16M7 5h10l3 4v8H4V9zM7 17v2M17 17v2',
  sports: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  landmark: 'M12 3l2.6 5.6L20 9.3l-4 4 1 5.7L12 16.4 7 19l1-5.7-4-4 5.4-.7z',
  nightlife: 'M6 4h12l-6 8zM12 12v7M8 20h8',
  health: 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z',
  police: 'M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6z',
  park: 'M12 3l5 7h-3l4 6H6l4-6H7zM12 16v5',
  hotel: 'M4 20V6M4 14h16v6M4 10h6a3 3 0 0 1 3 3v1',
  shopping: 'M6 8h12l-1 12H7zM9 8a3 3 0 0 1 6 0',
};

/** True once our stylesheet is applied and the container has a real size. */
function containerReady(el: HTMLElement): boolean {
  return el.clientWidth > 0 && el.clientHeight > 0 && getComputedStyle(el).position === 'absolute';
}

export function MapView() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = el.current;
    if (!host) return;
    // Safari can run the app before the stylesheet applies. Starting Leaflet in a
    // 0x0 container leaves it with an invalid view for good, so wait for a real size.
    let ctl: MapController | null = null;
    let timer = 0;
    const ro = new ResizeObserver(() => start());
    function start(): void {
      if (ctl || !containerReady(host!)) return;
      ro.disconnect();
      window.clearTimeout(timer);
      ctl = new MapController(host!);
    }
    start();
    if (!ctl) {
      ro.observe(host);
      const poll = () => {
        start();
        if (!ctl) timer = window.setTimeout(poll, 50);
      };
      timer = window.setTimeout(poll, 50);
    }
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
      ctl?.destroy();
    };
  }, []);
  return <div ref={el} class="map" role="application" aria-label="Vice City transit map" />;
}

type LabelSize = 'label' | 'town' | 'water' | 'ocean' | 'nature' | 'road' | 'county';

/**
 * Label font sizes in px at a zoom, per map style. The CSS reads them as --fs-*
 * (set by setLabelSizes), and the label pass uses the same numbers, so it never
 * has to read a style back: that forced the page to restyle on every zoom step.
 */
function labelFontSizes(z: number, style: string): Record<LabelSize, number> {
  if (style === 'game') {
    const all = 9.5 + z * 1.4;
    return { label: all, town: all, water: all, ocean: all, nature: all, road: all, county: all };
  }
  return { label: 10.5 + z * 1.6, town: 11 + z * 1.6, water: 10 + z * 1.6, ocean: 9.5 + z * 1.8, nature: 9 + z * 1.3, road: 8.5 + z * 1.2, county: 10 };
}

/** 24 x 24 symbols for the map's small features */
const FEATURE_PATHS = {
  // a round-topped tree on a trunk
  park: 'M12 3a5 5 0 0 0-4.6 7A4 4 0 0 0 9 18h2v3h2v-3h2a4 4 0 0 0 1.6-8A5 5 0 0 0 12 3z',
  // an anchor
  marina: 'M12 2a2.5 2.5 0 0 0-1 4.8V9H8v2h3v8.9A7 7 0 0 1 5.1 14H7l-3-4-3 4h2.1A9 9 0 0 0 12 22a9 9 0 0 0 8.9-8H23l-3-4-3 4h1.9A7 7 0 0 1 13 19.9V11h3V9h-3V6.8A2.5 2.5 0 0 0 12 2zm0 1.6a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8z',
  // a lifeguard hut on stilts
  lifeguard: 'M5 9l7-5 7 5v1H5zM7 11h10v4H7zM8 16h2l-1.5 6h-2zM14 16h2l1.5 6h-2z',
};

class MapController {
  map: L.Map;
  lineLayers = new Map<string, { casing: L.Polyline; stroke: L.Polyline; line: Line }>();
  /** the dashed parts of lines beyond the poster */
  offLines: { off: L.Polyline; line: Line }[] = [];
  stopLayer = L.layerGroup();
  stationLayer = L.layerGroup();
  /** station markers in drawing priority: interchanges first */
  stations: { marker: L.Marker; lines: number; rank: number }[] = [];
  /** district label markers; busier districts claim their spot first */
  labels: { marker: L.Marker; kind: 'district' | 'town' | 'island' | 'water' | 'nature' | 'county' | 'road'; size: LabelSize; stops: number }[] = [];
  /** label font sizes in px for the current zoom and style (setLabelSizes) */
  fontSizes: Record<LabelSize, number> = labelFontSizes(0, 'maps');
  declutterFrame = 0;
  /** option bubbles, leg chips and A/B pins: drawn on top, never hidden, names keep off them */
  tripMarkers: L.Marker[] = [];
  /** option bubbles with their candidate spots, best first; the previewed option first */
  bubbles: { marker: L.Marker; spots: Pt[]; on: boolean }[] = [];
  placeLayer = L.layerGroup();
  /** in-game places (shops, garages, jobs); open ones claim their spot first */
  poiLayer = L.layerGroup();
  /** the in-game place markers have started to be built (on first use) */
  poisDrawn = false;
  /** in-game places whose markers are not built yet: far from anywhere the map has shown */
  poiQueue: Place[] = [];
  pois: { marker: L.Marker; place: Place; closed: boolean }[] = [];
  labelLayer = L.layerGroup();
  /** parks, marinas and lifeguard towers */
  featureLayer = L.layerGroup();
  itinLayer = L.layerGroup();
  pinLayer = L.layerGroup();
  focusLayer = L.layerGroup();
  unsub: () => void;
  last: Partial<UiState> = {};
  /** label sizes per font pixel, measured once per map style */
  labelSizes = new WeakMap<Element, { w: number; h: number; style: string }>();
  /** pin and bubble boxes relative to their anchors, measured once */
  fixedBoxes = new WeakMap<Element, { l: number; t: number; r: number; b: number }>();
  /** the map container's size, kept by the resize observer */
  size: { w: number; h: number } | null = null;
  /** the water polygons, which take the holiday pattern */
  water: L.Polygon[] = [];
  /** the ground under the game style's texture */
  land: L.Polygon | null = null;
  /** lighter bands along the inside of the coast, and the surf */
  shallows: L.Path[] = [];
  /** set once the rider pans, zooms or taps the map */
  userMoved = false;
  lastFit: 'initial' | 'selection' = 'initial';
  /** view size and zoom the pan limit was last sized for */
  panKey = '';
  /** true while a resize refit runs, so the pan limit waits for the new view */
  refitting = false;

  constructor(host: HTMLElement) {
    const map = L.map(host, {
      crs: L.CRS.Simple,
      // far enough out to see all of Leonida on a phone
      minZoom: -3,
      maxZoom: 4,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      attributionControl: false,
      zoomControl: false,
      // maxBounds is set by updatePanLimit(), sized to the view
      maxBoundsViscosity: 0.8,
      preferCanvas: false,
    });
    this.map = map;
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map);
    // The zoom buttons zoom around the middle of the map you can see, not the
    // middle of the container, half of which can be under the phone sheet.
    const zoomBy = (d: number) => {
      const { paddingTopLeft: tl, paddingBottomRight: br } = this.framePadding(0);
      const size = map.getSize();
      return map.setZoomAround(L.point((tl[0] + size.x - br[0]) / 2, (tl[1] + size.y - br[1]) / 2), map.getZoom() + d);
    };
    map.zoomIn = (d = map.options.zoomDelta ?? 1) => zoomBy(d);
    map.zoomOut = (d = map.options.zoomDelta ?? 1) => zoomBy(-d);
    for (const [name, z] of [['water', 210], ['roads', 300], ['lines', 410], ['labels', 450], ['pois', 615], ['stops', 620], ['places', 630], ['itin', 650], ['triplabels', 680], ['pins', 700]] as const) {
      map.createPane(name).style.zIndex = String(z);
    }
    map.getPane('labels')!.style.pointerEvents = 'none';
    this.drawBase();
    this.drawLines();
    this.drawStops();
    this.drawPlaces();
    this.drawLabels();
    this.drawFeatures();
    [this.featureLayer, this.stopLayer, this.stationLayer, this.poiLayer, this.placeLayer, this.labelLayer, this.itinLayer, this.pinLayer, this.focusLayer].forEach((g) => g.addTo(map));
    this.fitInitial();

    map.on('zoomend', () => this.onZoom());
    map.on('zoomend moveend', () => this.updatePanLimit());
    // places and labels that a pan brings into view are built and sorted out once it ends
    map.on('moveend', () => {
      if (this.poisDrawn && this.map.getContainer().classList.contains('m-show-pois')) this.ensurePois();
      this.declutter();
    });
    map.on('click', (e: L.LeafletMouseEvent) => this.onClick(e));
    map.on('contextmenu', (e: L.LeafletMouseEvent) => this.onContext(e));
    this.onZoom();
    this.unsub = ui.subscribe(() => this.sync());
    this.sync(true);
    // the panel can resize the map container; recover if the view ever became invalid
    // Until the rider moves the map, keep the current framing as the container
    // resizes (iOS Safari settles its toolbars after load). Afterwards, just resize.
    for (const ev of ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const) {
      host.addEventListener(ev, () => (this.userMoved = true), { passive: true });
    }
    const refit = (animate = false) => {
      if (!this.hasSize() || (this.userMoved && this.viewValid())) return;
      if (this.lastFit === 'selection' && this.viewValid()) this.fit(animate);
      else this.fitInitial(animate);
    };
    // The sheet is watched too. When it is dragged to a new height, or when
    // Safari animates it after a viewport change (sometimes starting a frame or
    // two late), the framing follows once it stops moving, until the rider
    // moves the map. Right after a viewport change that refit is instant;
    // otherwise it glides.
    const panel = document.querySelector('.panel');
    let settleUntil = 0;
    let settleTimer = 0;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) if (e.target === host) this.size = { w: e.contentRect.width, h: e.contentRect.height };
      if (!this.hasSize()) return;
      const moved = this.userMoved && this.viewValid();
      if (!entries.some((e) => e.target === host)) {
        // a full-height sheet leaves no map worth framing; refit when it comes back down
        if (!moved && !panel?.classList.contains('is-dragging') && !document.querySelector('.app.sheet-full')) {
          const instant = performance.now() < settleUntil;
          window.clearTimeout(settleTimer);
          settleTimer = window.setTimeout(() => refit(!instant), 120);
        }
        return;
      }
      if (moved) {
        map.invalidateSize();
        this.updatePanLimit();
        return;
      }
      this.refitting = true;
      map.invalidateSize({ pan: false });
      this.refitting = false;
      settleUntil = performance.now() + 1500;
      refit();
    });
    ro.observe(host);
    if (panel) ro.observe(panel);
    const prevUnsub = this.unsub;
    this.unsub = () => { prevUnsub(); ro.disconnect(); window.clearTimeout(settleTimer); };
  }

  destroy() {
    cancelAnimationFrame(this.declutterFrame);
    this.unsub();
    this.map.remove();
  }

  /**
   * The map has room to draw in. The size comes from the resize observer, so
   * asking costs nothing: reading clientWidth here forced a layout on every
   * zoom and pan step.
   */
  hasSize(): boolean {
    if (!this.size) {
      const c = this.map.getContainer();
      this.size = { w: c.clientWidth, h: c.clientHeight };
    }
    return this.size.w > 0 && this.size.h > 0;
  }

  viewValid(): boolean {
    try {
      const c = this.map.getCenter();
      return Number.isFinite(this.map.getZoom()) && Number.isFinite(c.lat) && Number.isFinite(c.lng);
    } catch {
      return false;
    }
  }

  /**
   * Padding that keeps a framed area clear of the panel: the side card on
   * desktop, the bottom sheet on phones. Measured, so it follows the sheet.
   */
  framePadding(margin: number): { paddingTopLeft: L.PointTuple; paddingBottomRight: L.PointTuple } {
    const host = this.map.getContainer().getBoundingClientRect();
    const panel = document.querySelector('.panel')?.getBoundingClientRect();
    let tl: L.PointTuple = [margin, margin];
    let br: L.PointTuple = [margin, margin];
    if (panel && panel.width > 0 && panel.height > 0) {
      if (panel.width >= host.width * 0.9) br = [margin, Math.max(margin, Math.round(host.bottom - panel.top) + margin)];
      else tl = [Math.max(margin, Math.round(panel.right - host.left) + margin), margin];
    }
    // Padding larger than the window would make Leaflet compute a negative scale.
    // When the clear area is small, give up the margin before the panel's share,
    // so the framed area still lands where it can be seen.
    const fit = (size: number, a: number, b: number): [number, number] => {
      if (size - a - b >= 80) return [a, b];
      const pa = Math.max(0, a - margin), pb = Math.max(0, b - margin);
      if (size - pa - pb - 8 >= 40) return [pa + 4, pb + 4];
      return [margin, margin];
    };
    const [l, r] = fit(host.width, tl[0], br[0]);
    const [t, b] = fit(host.height, tl[1], br[1]);
    return { paddingTopLeft: [l, t], paddingBottomRight: [r, b] };
  }

  /**
   * Keep the view's center over the poster. The limit grows with the view, so
   * the rider can bring any corner of the map into the clear area beside the
   * panel, and a fit is never pushed off-center: a fixed maxBounds smaller than
   * the view made Leaflet center those bounds instead, which hid the south of
   * the network behind the phone sheet.
   */
  updatePanLimit() {
    if (this.refitting || !this.hasSize() || !this.viewValid()) return;
    const s = this.map.getSize();
    const z = this.map.getZoom();
    const key = `${s.x}x${s.y}@${z}`;
    if (key === this.panKey && this.map.options.maxBounds) return;
    this.panKey = key;
    const half = 2 ** -z / 2; // poster units per px, halved
    const [[x0, y0], [x1, y1]] = PAN_AREA;
    this.map.setMaxBounds(L.latLngBounds(ll([x0 - s.x * half, y0 - s.y * half]), ll([x1 + s.x * half, y1 + s.y * half])));
  }

  /** Lift the pan limit for a fit; Leaflet would clamp to bounds sized for the old zoom. */
  freePan() {
    this.map.setMaxBounds(null);
    this.panKey = '';
  }

  /** Frame the whole network in the visible part of the map. Never runs on a 0x0 container. */
  fitInitial(animate = false) {
    if (!this.hasSize()) return;
    this.lastFit = 'initial';
    this.freePan();
    const b = L.latLngBounds(INITIAL_VIEW.map(ll));
    if (animate && this.viewValid()) {
      this.map.flyToBounds(b, { ...this.framePadding(12), duration: 0.45 }); // the pan limit returns on zoomend
      return;
    }
    this.map.fitBounds(b, { ...this.framePadding(12), animate: false });
    if (!this.viewValid()) this.map.setView(ll([400, 500]), 0, { animate: false });
    this.updatePanLimit();
  }

  // ------------------------------------------------------------------ base
  drawBase() {
    // one layer per polygon: Leaflet fills with even-odd, so overlapping polygons in a single layer would punch holes
    const rings = net.basemap.water.map((w) => [w.outer.map(ll), ...w.holes.map((h) => h.map(ll))]);
    // Terrain grain under everything; only the game style shows it.
    // Beyond the traced poster there is no coastline yet: the map's backdrop there is neutral (CSS
    // --outside), and only the traced area is drawn as land, with a faint edge round it.
    const [[tx0, ty0], [tx1, ty1]] = net.region.traced;
    const traced = [ll([tx0, ty0]), ll([tx1, ty0]), ll([tx1, ty1]), ll([tx0, ty1])];
    L.polygon(traced, { pane: 'water', className: 'm-traced', stroke: false, interactive: false }).addTo(this.map);
    this.land = L.polygon(traced, { pane: 'water', className: 'm-land', stroke: false, interactive: false }).addTo(this.map);
    // Coast lines run only where water meets land (build-data), never along seams between water shapes.
    const coast = net.basemap.coast.map((c) => c.map(ll));
    const line = (pts: L.LatLngExpression[], className: string) => L.polyline(pts, { pane: 'water', className, interactive: false, lineJoin: 'round', lineCap: 'round' }).addTo(this.map);
    // The shore and the ocean beaches: wide strokes on the coast, half of each covered by the water drawn next.
    for (const c of coast) line(c, 'm-shore');
    for (const b of net.basemap.beaches) line(b.path.map(ll), 'm-beach');
    // one layer per polygon: Leaflet fills with even-odd, so overlapping polygons in a single layer would punch holes
    for (const r of rings) this.water.push(L.polygon(r, { pane: 'water', className: 'm-water', stroke: false, interactive: false }).addTo(this.map));
    // Deeper water farther from land, in two bands (even-odd rings per band)
    for (const d of net.basemap.depth) {
      if (d.rings.length) L.polygon(d.rings.map((r) => r.map(ll)), { pane: 'water', className: `m-deep m-deep-${d.level}`, stroke: false, interactive: false }).addTo(this.map);
    }
    // Shallows: lighter bands along the inside of the coast (clipped to the water), the surf off the beaches, then a fine shoreline.
    for (const cls of ['m-shallow m-shallow-0', 'm-shallow m-shallow-1', 'm-shallow m-shallow-2']) for (const c of coast) this.shallows.push(line(c, cls));
    for (const b of net.basemap.beaches) this.shallows.push(line(b.surf.map(ll), 'm-surf'));
    for (const c of coast) line(c, 'm-coastline');
    // Leaflet adds layers once the map has a view: set up the patterns and clips after that
    this.map.whenReady(() => this.addBaseDefs());
    for (const a of net.basemap.areas) {
      L.polygon(a.outer.map(ll), { pane: 'water', className: `m-area m-area-${a.kind}`, stroke: false, interactive: false }).addTo(this.map);
    }
    // streets: every corridor a transit line uses, plus hand-traced bridges and highways
    const corridors: { path: Pt[]; kind: string }[] = [
      ...net.basemap.roads.map((r) => ({ path: r.path, kind: r.kind })),
      ...net.lines.filter((l) => l.mode === 'bus' || l.mode === 'mover').map((l) => ({ path: l.path, kind: 'street' })),
    ];
    for (const c of corridors) {
      L.polyline(c.path.map(ll), { pane: 'roads', className: `m-road-casing m-${c.kind}-casing`, interactive: false, lineJoin: 'round', lineCap: 'round' }).addTo(this.map);
    }
    for (const c of corridors) {
      L.polyline(c.path.map(ll), { pane: 'roads', className: `m-road m-${c.kind}`, interactive: false, lineJoin: 'round', lineCap: 'round' }).addTo(this.map);
    }
  }

  drawLines() {
    // rail first so buses draw on top of the guideway casing
    const order = [...net.lines].filter((l) => l.mode !== 'regional').sort((a, b) => modeRank(a.mode) - modeRank(b.mode));
    for (const line of order) {
      const casing = L.polyline(line.path.map(ll), { pane: 'lines', className: `m-line-casing m-mode-${line.mode}`, lineJoin: 'round', lineCap: 'round', interactive: false });
      const stroke = L.polyline(line.path.map(ll), {
        pane: 'lines',
        className: `m-line m-mode-${line.mode}`,
        color: line.color,
        lineJoin: 'round',
        lineCap: 'round',
      });
      stroke.bindTooltip(`${escapeHtml(line.short)} - ${escapeHtml(line.name)}`, { sticky: true, className: 'm-tip' });
      stroke.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        navigate('line', line.id);
      });
      casing.addTo(this.map);
      stroke.addTo(this.map);
      this.lineLayers.set(line.id, { casing, stroke, line });
    }
    // beyond the poster: straight and dashed through the off-map stations (the route between towns is not traced)
    for (const line of net.lines) {
      if (!line.offPath) continue;
      const off = L.polyline(line.offPath.map(ll), { pane: 'lines', className: `m-line m-line-off m-mode-${line.mode}`, color: line.color, lineJoin: 'round', lineCap: 'round' });
      off.bindTooltip(`${escapeHtml(line.short)} - ${escapeHtml(line.name)}`, { sticky: true, className: 'm-tip' });
      off.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        navigate('line', line.id);
      });
      off.addTo(this.map);
      this.offLines.push({ off, line });
    }
  }

  drawStops() {
    for (const s of net.stops) {
      if (!s.pos) continue;
      if (s.kind === 'bus' && !s.offmap) {
        const m = L.circleMarker(ll(s.pos), { pane: 'stops', radius: 3.5, className: `m-stop${s.lines.length > 1 ? ' m-stop-transfer' : ''}${s.timepoint ? ' m-stop-tp' : ''}` });
        m.bindTooltip(escapeHtml(s.name), { direction: 'top', offset: [0, -4], className: 'm-tip' });
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          navigate('stop', s.id);
        });
        (m as L.CircleMarker & { _vct?: string })._vct = s.id;
        this.stopLayer.addLayer(m);
      } else {
        const color = lineById.get(s.lines[0])?.color || '#333';
        const icon = L.divIcon({
          className: 'm-station-wrap',
          // an off-map bus stop is the town's stop: a round station, visible zoomed out
          html: `<span class="m-station m-station-${s.offmap && s.kind === 'bus' ? 'regional' : s.kind}"></span>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        const m = L.marker(ll(s.pos), { icon, pane: 'stops', keyboard: true, title: s.name, alt: s.name });
        // set the color through CSSOM: inline style attributes are blocked by our CSP
        m.on('add', () => (m.getElement()?.querySelector('.m-station') as HTMLElement | null)?.style.setProperty('--c', color));
        m.bindTooltip(escapeHtml(s.name), { direction: 'top', offset: [0, -8], className: 'm-tip' });
        m.on('click', () => navigate('stop', s.id));
        this.stationLayer.addLayer(m);
        this.stations.push({ marker: m, lines: s.lines.length, rank: modeRank(s.kind) });
      }
    }
  }

  drawPlaces() {
    for (const p of net.places) {
      if (isPoi(p)) continue;
      // the category ends up in a class name, so only known categories get through
      const cat = Object.hasOwn(CATEGORY_GLYPH, p.category) ? p.category : 'landmark';
      const glyph = CATEGORY_GLYPH[cat];
      const icon = L.divIcon({
        className: 'm-place-wrap',
        html: `<span class="m-place m-cat-${cat}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyph}"/></svg></span><span class="m-place-name">${escapeHtml(p.name)}</span>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const m = L.marker(ll(p.at), { icon, pane: 'places', title: p.name, alt: p.name, keyboard: true });
      m.on('click', () => navigate('place', p.id));
      this.placeLayer.addLayer(m);
    }
  }

  /**
   * In-game place markers are built when they are first shown, and only for
   * the part of Leonida in view (with a margin); a pan or zoom adds the ones
   * it brings near. Building all 467 at once, most of them far off-screen,
   * held up the zoom step that first showed them.
   */
  ensurePois() {
    if (!this.poisDrawn) {
      this.poisDrawn = true;
      this.poiQueue = net.places.filter((p) => isPoi(p) && poiCategory(p));
    }
    if (!this.poiQueue.length) return;
    const near = this.map.getBounds().pad(0.5);
    const later: Place[] = [];
    let added = false;
    for (const p of this.poiQueue) {
      if (near.contains(ll(p.at))) {
        this.drawPoi(p);
        added = true;
      } else later.push(p);
    }
    this.poiQueue = later;
    if (added) this.applyPoiState();
  }

  drawPoi(p: Place) {
    const c = poiCategory(p)!;
    // group and glyph come from our own table, never from the data
    const icon = L.divIcon({
      className: 'm-poi-wrap',
      html: `<span class="m-poi m-grp-${c.group}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${c.glyph}"/></svg></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    const m = L.marker(ll(p.at), { icon, pane: 'pois', title: `${p.name} (${c.label})`, alt: p.name, keyboard: true });
    m.bindTooltip(() => this.poiTip(p, c.label), { direction: 'top', offset: [0, -8], className: 'm-tip' });
    m.on('click', () => navigate('place', p.id));
    this.poiLayer.addLayer(m);
    this.pois.push({ marker: m, place: p, closed: false });
  }

  poiTip(p: Place, label: string): string {
    const s = ui.get();
    const notes = poiBadges(p, s.chapter, s.edition).map((b) => b.text);
    return `<b>${escapeHtml(p.name)}</b><br>${escapeHtml([label, ...notes].join(' - '))}`;
  }

  /** Fade the in-game places this rider cannot use yet. */
  applyPoiState() {
    const s = ui.get();
    for (const it of this.pois) {
      it.closed = poiBadges(it.place, s.chapter, s.edition).some((b) => b.dim);
      it.marker.getElement()?.classList.toggle('is-closed', it.closed);
    }
  }

  drawLabels() {
    const stopsIn = new Map<string, number>();
    for (const s of net.stops) if (s.district) stopsIn.set(s.district, (stopsIn.get(s.district) || 0) + 1);
    for (const d of net.districts) {
      const icon = L.divIcon({ className: `m-label${d.island ? ' m-label-island' : ''}${d.town ? ' m-label-town' : ''}`, html: `<span>${escapeHtml(d.label || d.name)}</span>`, iconSize: [0, 0] });
      const marker = L.marker(ll(d.at), { icon, pane: 'labels', interactive: false, keyboard: false });
      this.labelLayer.addLayer(marker);
      this.labels.push({ marker, kind: d.town ? 'town' : d.island ? 'island' : 'district', size: d.town ? 'town' : 'label', stops: stopsIn.get(d.id) || 0 });
    }
    // Leonida beyond the poster: counties (when zoomed out) and named natural features
    for (const c of net.region.counties) {
      const icon = L.divIcon({ className: 'm-label m-label-county', html: `<span>${escapeHtml(c.name)}</span>`, iconSize: [0, 0] });
      const marker = L.marker(ll(c.at), { icon, pane: 'labels', interactive: false, keyboard: false });
      this.labelLayer.addLayer(marker);
      this.labels.push({ marker, kind: 'county', size: 'county', stops: 0 });
    }
    for (const n of net.region.nature) {
      const icon = L.divIcon({ className: `m-label m-label-nature m-nature-${n.kind}`, html: `<span>${escapeHtml(n.name)}</span>`, iconSize: [0, 0] });
      const marker = L.marker(ll(n.at), { icon, pane: 'labels', interactive: false, keyboard: false });
      this.labelLayer.addLayer(marker);
      this.labels.push({ marker, kind: 'nature', size: 'nature', stops: 0 });
    }
    // open water names (gtadb.org community map)
    for (const w of net.basemap.waterNames) {
      const icon = L.divIcon({ className: `m-label m-label-water m-label-${w.kind}`, html: `<span>${escapeHtml(w.name)}</span>`, iconSize: [0, 0] });
      const marker = L.marker(ll(w.at), { icon, pane: 'labels', interactive: false, keyboard: false });
      this.labelLayer.addLayer(marker);
      this.labels.push({ marker, kind: 'water', size: w.kind === 'ocean' ? 'ocean' : 'water', stops: 0 });
    }
    // road and bridge names, set along the road
    for (const r of net.basemap.names) {
      const icon = L.divIcon({ className: `m-label m-label-road m-label-${r.kind}`, html: `<span>${escapeHtml(r.name)}</span>`, iconSize: [0, 0] });
      const marker = L.marker(ll(r.at), { icon, pane: 'labels', interactive: false, keyboard: false });
      this.labelLayer.addLayer(marker);
      // CSSOM, not a style attribute: the CSP allows this
      marker.on('add', () => marker.getElement()?.querySelector('span')?.style.setProperty('--angle', `${r.angle}deg`));
      this.labels.push({ marker, kind: 'road', size: 'road', stops: 0 });
    }
  }

  /** Parks, marinas and lifeguard towers: small symbols, shown when zoomed in. */
  drawFeatures() {
    const glyph = (kind: string, d: string, title: string, name?: string) =>
      L.divIcon({
        className: `m-feature-wrap m-feature-${kind}`,
        html: `<span class="m-feature" title="${escapeHtml(title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></span>${name ? `<span class="m-feature-name">${escapeHtml(name)}</span>` : ''}`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
    for (const p of net.basemap.parks) this.featureLayer.addLayer(L.marker(ll(p.at), { icon: glyph('park', FEATURE_PATHS.park, p.name, p.name === 'Park' ? undefined : p.name), pane: 'labels', interactive: false, keyboard: false }));
    for (const m of net.basemap.marinas) this.featureLayer.addLayer(L.marker(ll(m.at), { icon: glyph('marina', FEATURE_PATHS.marina, m.name, m.name === 'Marina' ? undefined : m.name), pane: 'labels', interactive: false, keyboard: false }));
    for (const t of net.basemap.lifeguards) this.featureLayer.addLayer(L.marker(ll(t), { icon: glyph('lifeguard', FEATURE_PATHS.lifeguard, 'Lifeguard tower'), pane: 'labels', interactive: false, keyboard: false }));
  }

  /**
   * Hide what would overlap something more important at this zoom: stations
   * give way to busier stations, district names give way to stations and to
   * each other (mainland before islands, busier districts first), moving just
   * off their spot before they hide. Overlaps depend only on the zoom, so this
   * runs after each zoom and after the map style changes its fonts.
   */
  declutter() {
    cancelAnimationFrame(this.declutterFrame);
    this.declutterFrame = requestAnimationFrame(() => {
      this.placeBubbles();
      // Only what is in view (with a margin) is sorted out: the map now spans all of Leonida, and
      // labels far off-screen cost the zoom a moment for nothing. A pan re-runs this when it ends.
      const view = this.map.getBounds().pad(0.3);
      const inView = (m: L.Marker) => view.contains(m.getLatLng());
      type Box = { l: number; t: number; r: number; b: number };
      const placed: Box[] = [];
      const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      // Option bubbles, leg chips and the A/B pins come first and always show.
      // Their size does not change with the zoom, so each is measured once
      // (relative to its anchor) and then placed by arithmetic: reading the
      // page's layout on every zoom step froze the map for a moment.
      const fixed: L.Marker[] = [...this.tripMarkers];
      this.pinLayer.eachLayer((l) => { fixed.push(l as L.Marker); });
      for (const m of fixed) {
        const el = (m.getElement()?.firstElementChild ?? m.getElement()) as HTMLElement | undefined;
        if (!el) continue;
        const a = this.map.latLngToLayerPoint(m.getLatLng());
        let off = this.fixedBoxes.get(el);
        if (!off) {
          const r = el.getBoundingClientRect();
          if (!r.width) continue;
          const c = this.map.getContainer().getBoundingClientRect();
          const ac = this.map.latLngToContainerPoint(m.getLatLng());
          off = { l: r.left - c.left - ac.x, t: r.top - c.top - ac.y, r: r.right - c.left - ac.x, b: r.bottom - c.top - ac.y };
          this.fixedBoxes.set(el, off);
        }
        placed.push({ l: a.x + off.l, t: a.y + off.t, r: a.x + off.r, b: a.y + off.b });
      }
      const scale = Number(this.map.getContainer().style.getPropertyValue('--station-scale')) || 1;
      const half = 8 * scale + 1;
      const order = [...this.stations].sort((a, b) => b.lines - a.lines || a.rank - b.rank);
      for (const { marker } of order) {
        const el = marker.getElement();
        if (!el || !inView(marker)) continue;
        const p = this.map.latLngToLayerPoint(marker.getLatLng());
        const box = { l: p.x - half, t: p.y - half, r: p.x + half, b: p.y + half };
        const area = (2 * half) ** 2;
        // two stations may touch, but not sit mostly on top of each other
        const hide = placed.some((o) => overlap(box, o) > area * 0.3);
        el.classList.toggle('m-declutter', hide);
        if (!hide) placed.push(box);
      }
      // Labels are sized by CSS. Each is measured once per map style; after
      // that its box is its measured size scaled by its font size now, which
      // the browser gives without laying the page out again.
      const style = this.map.getContainer().dataset.style || '';
      // districts first, busiest first; then towns, islands, open water, natural features, counties, and road names last
      const rank = { district: 0, town: 1, island: 2, water: 3, nature: 4, county: 5, road: 6 } as const;
      // names far off-screen leave the layout entirely: on every zoom the browser re-lays out the
      // text of each name whose size changes, and most of Leonida's are nowhere near the view
      for (const l of this.labels) l.marker.getElement()?.classList.toggle('m-offscreen', !inView(l.marker));
      const labels = this.labels.filter((l) => inView(l.marker)).sort((a, b) => rank[a.kind] - rank[b.kind] || b.stops - a.stops);
      // which names show at this zoom (the same classes the CSS keys them on)
      const host = this.map.getContainer();
      const shown = { road: host.classList.contains('m-show-places'), county: host.classList.contains('m-zoomed-out'), nature: host.classList.contains('m-show-nature') } as Record<string, boolean>;
      const sizes = labels.map(({ marker, kind, size }) => {
        const el = marker.getElement();
        const span = el?.querySelector('span');
        // a hidden name (road names below zoom 1, say) takes no room
        if (!el || !span || shown[kind] === false) return null;
        // the font size is ours (setLabelSizes), so no style read forces the page to restyle mid-frame
        const fs = this.fontSizes[size];
        let m = this.labelSizes.get(span);
        if (!m || m.style !== style) {
          const r = span.getBoundingClientRect();
          if (!r.width) return null;
          m = { w: r.width / fs, h: r.height / fs, style };
          this.labelSizes.set(span, m);
        }
        return { w: m.w * fs, h: m.h * fs };
      });
      labels.forEach(({ marker, kind }, i) => {
        const el = marker.getElement();
        const span = el?.querySelector('span');
        const size = sizes[i];
        if (!el || !span || !size) return;
        // the name centred on its anchor; trim the box a little: names may touch, they may not run into
        // each other (a little less than 2 px top and bottom, so rounding never tips two into overlapping)
        const a = this.map.latLngToLayerPoint(marker.getLatLng());
        const base = { l: a.x - size.w / 2 + 1, t: a.y - size.h / 2 + 1.75, r: a.x + size.w / 2 - 1, b: a.y + size.h / 2 - 1.75 };
        // try the name on its spot, then just above, below, right and left of
        // it, then the corners, then a line further up or down
        const w = size.w, h = size.h, sx = w / 2 + 10, sy = h + 2;
        // a road name stays on its road: it shows where it is, or not at all
        const spots: [number, number][] = kind === 'road' ? [[0, 0]] : [[0, 0], [0, -sy], [0, sy], [sx, 0], [-sx, 0], [sx, -sy], [-sx, -sy], [sx, sy], [-sx, sy], [0, -2 * sy], [0, 2 * sy]];
        const spot = spots.find(([dx, dy]) => {
          const box = { l: base.l + dx, t: base.t + dy, r: base.r + dx, b: base.b + dy };
          return !placed.some((o) => overlap(box, o) > 0);
        });
        el.classList.toggle('m-declutter', !spot);
        if (!spot) return;
        span.style.setProperty('--dx', `${spot[0]}px`);
        span.style.setProperty('--dy', `${spot[1]}px`);
        placed.push({ l: base.l + spot[0], t: base.t + spot[1], r: base.r + spot[0], b: base.b + spot[1] });
      });
      // in-game places keep off everything above and off each other: the one
      // in focus first, then the ones open to this rider
      if (!host.classList.contains('m-show-pois')) return;
      const box = (ll0: L.LatLng, half: number) => {
        const p = this.map.latLngToLayerPoint(ll0);
        return { l: p.x - half, t: p.y - half, r: p.x + half, b: p.y + half };
      };
      if (host.classList.contains('m-show-places')) this.placeLayer.eachLayer((l) => { placed.push(box((l as L.Marker).getLatLng(), 11)); });
      const focus = ui.get().focusPlace;
      const pois = [...this.pois].sort((a, b) => Number(b.place.id === focus) - Number(a.place.id === focus) || Number(a.closed) - Number(b.closed));
      for (const it of pois) {
        const el = it.marker.getElement();
        if (!el || !inView(it.marker)) continue;
        const b = box(it.marker.getLatLng(), 8);
        const hide = it.place.id !== focus && placed.some((o) => overlap(b, o) > 0);
        el.classList.toggle('m-declutter', hide);
        if (!hide) placed.push(b);
      }
    });
  }

  /** Set the label font sizes for this zoom and style, for the CSS and the label pass alike. */
  setLabelSizes() {
    const host = this.map.getContainer();
    this.fontSizes = labelFontSizes(this.map.getZoom(), host.dataset.style || 'maps');
    for (const [k, v] of Object.entries(this.fontSizes)) host.style.setProperty(`--fs-${k}`, `${v.toFixed(2)}px`);
  }

  // ------------------------------------------------------------ behavior
  onZoom() {
    const z = this.map.getZoom();
    const host = this.map.getContainer();
    host.dataset.zoom = String(Math.round(z));
    host.style.setProperty('--z', String(z));
    this.setLabelSizes();
    const k = Math.pow(2, z);
    const w = Math.max(2.2, Math.min(7, 2.6 + z * 1.3));
    const sep = w * 0.95; // strand separation in px
    for (const { casing, stroke, line } of this.lineLayers.values()) {
      const off = (line.slot * sep) / k;
      const pts = offsetPolyline(line.path, off) as Pt[];
      casing.setLatLngs(pts.map(ll));
      stroke.setLatLngs(pts.map(ll));
      const ww = line.mode === 'metro' || line.mode === 'rail' ? w + 1.5 : line.mode === 'ferry' ? w - 0.5 : w;
      stroke.setStyle({ weight: ww });
      casing.setStyle({ weight: ww + 3 });
    }
    for (const { off } of this.offLines) off.setStyle({ weight: Math.max(1.8, w - 0.6) });
    const showStops = z >= 0.75;
    const r = Math.max(2.5, Math.min(6, 2 + z * 1.2));
    this.stopLayer.eachLayer((l) => {
      const c = l as L.CircleMarker;
      c.setRadius(r);
      const el = c.getElement() as SVGElement | undefined;
      if (el) el.style.display = showStops ? '' : 'none';
    });
    host.classList.toggle('m-show-places', z >= 1);
    const showPois = z >= 1.25 && ui.get().showPois;
    if (showPois) this.ensurePois();
    host.classList.toggle('m-show-pois', showPois);
    host.classList.toggle('m-show-place-names', z >= 2);
    host.classList.toggle('m-show-features', z >= 1.5);
    // all of Leonida in view: county names show, the city's detail steps back
    host.classList.toggle('m-zoomed-out', z < -0.75);
    host.classList.toggle('m-show-nature', z >= -2);
    host.style.setProperty('--station-scale', String(Math.max(0.6, Math.min(1, 0.85 + z * 0.15))));
    this.declutter();
  }

  onClick(e: L.LeafletMouseEvent) {
    const s = ui.get();
    if (s.pick) {
      const ep = pointEndpoint(toPt(e.latlng));
      track('pick_on_map', { target: s.pick });
      ui.set({ [s.pick]: ep, pick: null } as Partial<UiState>);
      const st = ui.get();
      navigate('directions', undefined, { from: refOrUndef(st.from), to: refOrUndef(st.to) });
    }
  }

  onContext(e: L.LeafletMouseEvent) {
    const ep = pointEndpoint(toPt(e.latlng));
    const div = document.createElement('div');
    div.className = 'm-ctx';
    const mk = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => { fn(); this.map.closePopup(); };
      div.appendChild(b);
    };
    mk('Directions from here', () => {
      ui.set({ from: ep });
      const st = ui.get();
      navigate('directions', undefined, { from: refOrUndef(st.from), to: refOrUndef(st.to) });
    });
    mk('Directions to here', () => {
      ui.set({ to: ep });
      const st = ui.get();
      navigate('directions', undefined, { from: refOrUndef(st.from), to: refOrUndef(st.to) });
    });
    L.popup({ closeButton: false, className: 'm-ctx-popup' }).setLatLng(e.latlng).setContent(div).openOn(this.map);
  }

  sync(force = false) {
    const s = ui.get();
    const prev = this.last;
    const host = this.map.getContainer();
    if (force || prev.mapStyle !== s.mapStyle) {
      host.dataset.style = s.mapStyle;
      this.setLabelSizes();
      this.declutter(); // the poster style uses heavier label type
    }
    if (force || prev.holiday !== s.holiday) this.applyHoliday(s.holiday);
    host.classList.toggle('m-picking', !!s.pick);

    const itin = s.selected != null ? s.results[s.selected] : null;
    const highlight = s.highlightLine;
    if (force || prev.results !== s.results || prev.selected !== s.selected || prev.optionsOnMap !== s.optionsOnMap || prev.highlightLine !== highlight || prev.modes !== s.modes) {
      const dimAll = !!itin || !!highlight;
      for (const { casing, stroke, line } of this.lineLayers.values()) {
        const active = highlight ? line.id === highlight : itin ? itin.lineIds.includes(line.id) : true;
        const visible = s.modes[line.mode] !== false;
        const cls = dimAll && !active ? 'm-dim' : '';
        for (const l of [casing, stroke]) {
          const el = l.getElement();
          if (el) {
            el.classList.toggle('m-dim', cls === 'm-dim');
            (el as SVGElement).style.display = visible ? '' : 'none';
          }
        }
        if (highlight && line.id === highlight) stroke.bringToFront();
      }
      for (const { off, line } of this.offLines) {
        const el = off.getElement() as SVGElement | undefined;
        if (!el) continue;
        const active = highlight ? line.id === highlight : itin ? itin.lineIds.includes(line.id) : true;
        el.classList.toggle('m-dim', dimAll && !active);
        el.style.display = s.modes[line.mode] !== false ? '' : 'none';
      }
      host.classList.toggle('m-has-itin', !!itin);
      this.drawTrips(s);
      this.drawHighlightStops(highlight);
    }
    if (force || prev.from !== s.from || prev.to !== s.to) {
      this.drawPins();
      this.declutter();
    }
    if (force || prev.chapter !== s.chapter || prev.edition !== s.edition) {
      this.applyPoiState();
      this.declutter();
    }
    if (!force && prev.showPois !== s.showPois) this.onZoom();
    if (prev.focusStop !== s.focusStop || prev.focusPlace !== s.focusPlace || force) {
      this.drawFocus();
      if (!force) this.declutter();
    }
    if (prev.fitToken !== s.fitToken && !force) this.fit();
    this.last = { ...s };
  }

  /**
   * Patterns and clips for the base map. The shallow bands are clipped to the
   * water: the clip path <use>s the water paths themselves, so it follows them
   * as Leaflet redraws them on zoom and pan.
   */
  addBaseDefs() {
    const svg = this.map.getPane('water')?.querySelector('svg');
    if (!svg) return;
    const NS = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(NS, 'defs');
    defs.setAttribute('class', 'm-shore-defs');
    // the game style's ground texture; CSSOM, not a style attribute, for the CSP
    for (const el of terrainDefs()) defs.appendChild(el);
    (this.land?.getElement() as SVGElement | undefined)?.style.setProperty('fill', `url(#${TERRAIN_PATTERN_ID})`);
    const clip = document.createElementNS(NS, 'clipPath');
    clip.setAttribute('id', 'm-water-clip');
    this.water.forEach((w, i) => {
      const el = w.getElement();
      if (!el) return;
      el.id = `m-water-${i}`;
      const use = document.createElementNS(NS, 'use');
      use.setAttribute('href', `#m-water-${i}`);
      clip.appendChild(use);
    });
    defs.appendChild(clip);
    svg.insertBefore(defs, svg.firstChild);
    // a presentation attribute, so the reference resolves in this document whatever the browser
    for (const b of this.shallows) b.getElement()?.setAttribute('clip-path', 'url(#m-water-clip)');
  }

  /** Fill the water with the holiday's pattern, or plain water again. */
  applyHoliday(h: Holiday | null) {
    const svg = this.map.getPane('water')?.querySelector('svg');
    if (!svg) return;
    svg.querySelector('defs.m-holiday-defs')?.remove();
    if (h) svg.insertBefore(holidayDefs(h), svg.firstChild);
    for (const w of this.water) {
      const el = w.getElement() as SVGElement | undefined;
      // CSSOM, not a style attribute: the CSP allows this
      if (h) el?.style.setProperty('fill', `url(#${HOLIDAY_PATTERN_ID})`);
      else el?.style.removeProperty('fill');
    }
  }

  drawPins() {
    this.pinLayer.clearLayers();
    const s = ui.get();
    for (const [ep, label] of [[s.from, 'A'], [s.to, 'B']] as const) {
      if (!ep?.pos) continue;
      const icon = L.divIcon({ className: 'm-pin-wrap', html: `<span class="m-pin m-pin-${label}">${label}</span>`, iconSize: [28, 36], iconAnchor: [14, 34] });
      this.pinLayer.addLayer(L.marker(ll(ep.pos), { icon, pane: 'pins', title: ep.name, alt: ep.name, keyboard: false }));
    }
  }

  drawFocus() {
    this.focusLayer.clearLayers();
    const s = ui.get();
    const pos = s.focusStop ? stopById.get(s.focusStop)?.pos : s.focusPlace ? net.places.find((p) => p.id === s.focusPlace)?.at : null;
    if (pos) {
      this.focusLayer.addLayer(L.circleMarker(ll(pos), { pane: 'itin', radius: 14, className: 'm-focus-ring', interactive: false }));
      if (this.map.getZoom() < 1.5) this.map.flyTo(ll(pos), 1.75, { duration: 0.6 });
      else this.map.panTo(ll(pos));
    }
  }

  drawHighlightStops(lineId: string | null) {
    this.itinLayer.eachLayer((l) => {
      if ((l as L.Layer & { _hl?: boolean })._hl) this.itinLayer.removeLayer(l);
    });
    if (!lineId) return;
    const line = lineById.get(lineId);
    if (!line) return;
    for (const id of line.stopIds) {
      const st = stopById.get(id);
      if (!st?.pos) continue;
      const m = L.circleMarker(ll(st.pos), { pane: 'itin', radius: 4.5, className: 'm-hl-stop', color: line.color });
      m.bindTooltip(escapeHtml(st.name), { direction: 'top', className: 'm-tip' });
      m.on('click', () => navigate('stop', id));
      (m as L.Layer & { _hl?: boolean })._hl = true;
      this.itinLayer.addLayer(m);
    }
  }

  /**
   * Trips on the map. In the directions list every option is drawn: the one
   * previewed in its line colors, the others in gray, each with a bubble that
   * shows its lines (with their mode symbol) and duration. Tap a gray route or
   * a bubble to preview it, tap the previewed bubble to open it. With one trip
   * open, each ride is labeled with its mode symbol and line.
   */
  drawTrips(s: UiState) {
    this.itinLayer.clearLayers();
    for (const m of this.tripMarkers) m.remove();
    this.tripMarkers = [];
    this.bubbles = [];
    const current = s.selected != null ? s.results[s.selected] : null;
    const options = s.optionsOnMap ? s.results : [];
    options.forEach((it, i) => {
      if (i !== s.selected) this.drawAlternative(it, i);
    });
    if (current) this.drawRoute(current);
    if (options.length) {
      // bubbles keep away from the A/B pins and from each other
      const avoid: Pt[] = [s.from?.pos, s.to?.pos].filter((p): p is Pt => !!p);
      options.forEach((it, i) => avoid.push(this.drawOptionBubble(it, i, i === s.selected, options, avoid)));
    } else if (current) {
      for (const leg of current.legs) if (leg.kind === 'ride') this.drawLegChip(leg.lineId, leg.path);
    }
    this.declutter();
  }

  drawRoute(itin: Itinerary) {
    for (const leg of itin.legs) {
      if (leg.path.length < 2) continue;
      const latlngs = leg.path.map(ll);
      if (leg.kind === 'walk') {
        this.itinLayer.addLayer(L.polyline(latlngs, { pane: 'itin', className: 'm-itin-walk', interactive: false }));
      } else {
        const line = lineById.get(leg.lineId)!;
        this.itinLayer.addLayer(L.polyline(latlngs, { pane: 'itin', className: 'm-itin-casing', interactive: false, lineCap: 'round', lineJoin: 'round' }));
        this.itinLayer.addLayer(L.polyline(latlngs, { pane: 'itin', className: 'm-itin-ride', color: line.color, interactive: false, lineCap: 'round', lineJoin: 'round' }));
        for (const [id, cls] of [[leg.boardStopId, 'board'], [leg.alightStopId, 'alight']] as const) {
          const st = stopById.get(id);
          if (!st?.pos) continue;
          const m = L.circleMarker(ll(st.pos), { pane: 'itin', radius: 6, className: `m-itin-stop m-itin-${cls}`, color: line.color });
          m.bindTooltip(`${cls === 'board' ? 'Board' : 'Get off'} ${escapeHtml(line.short)} at ${escapeHtml(st.name)}`, { direction: 'top', className: 'm-tip' });
          this.itinLayer.addLayer(m);
        }
      }
    }
  }

  /** Another option, in gray and underneath; a wide invisible stroke makes it easy to tap. */
  drawAlternative(itin: Itinerary, index: number) {
    for (const leg of itin.legs) {
      if (leg.path.length < 2) continue;
      const latlngs = leg.path.map(ll);
      const opts = { pane: 'itin', lineCap: 'round', lineJoin: 'round' } as const;
      if (leg.kind === 'walk') {
        this.itinLayer.addLayer(L.polyline(latlngs, { ...opts, className: 'm-alt-walk', interactive: false }));
      } else {
        this.itinLayer.addLayer(L.polyline(latlngs, { ...opts, className: 'm-alt-casing', interactive: false }));
        this.itinLayer.addLayer(L.polyline(latlngs, { ...opts, className: 'm-alt', interactive: false }));
      }
      const hit = L.polyline(latlngs, { ...opts, className: 'm-alt-hit', weight: 18 });
      hit.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        this.pickOption(index);
      });
      this.itinLayer.addLayer(hit);
    }
  }

  drawOptionBubble(itin: Itinerary, index: number, on: boolean, all: Itinerary[], avoid: Pt[]): Pt {
    const rides = itin.legs.filter((l) => l.kind === 'ride');
    const shown = rides.slice(0, 3);
    const parts = shown.map((l) => {
      const line = lineById.get(l.lineId)!;
      return `<span class="m-opt-line" data-line="${escapeHtml(line.id)}">${modeSvg(line.mode)}${escapeHtml(line.short)}</span>`;
    });
    if (rides.length > shown.length) parts.push(`<span class="m-opt-more">+${rides.length - shown.length}</span>`);
    if (!rides.length) parts.push(`<span class="m-opt-walk">${modeSvg('walk')}</span>`);
    const time = gameDuration(itin.minutes);
    const label = `Option ${index + 1}: ${time} in game${rides.length ? ', ' + rides.map((l) => lineById.get(l.lineId)?.short).join(', ') : ', walk only'}${on ? ' (shown)' : ''}`;
    const icon = L.divIcon({
      className: 'm-opt-wrap',
      html: `<span class="m-opt${on ? ' is-on' : ''}">${parts.join('')}<span class="m-opt-time">${escapeHtml(time)}</span></span>`,
      iconSize: [0, 0],
    });
    const spots = this.optionSpots(itin, all.filter((o) => o !== itin), avoid);
    const m = L.marker(ll(spots[0]), { icon, pane: 'triplabels', keyboard: true, title: label, alt: label, riseOnHover: true, zIndexOffset: on ? 1000 : 0 });
    m.on('add', () => this.colorChips(m));
    m.on('click', () => this.pickOption(index));
    m.addTo(this.map);
    this.tripMarkers.push(m);
    this.bubbles.push({ marker: m, spots, on });
    return spots[0];
  }

  /**
   * Move each bubble to its best spot that is clear, on screen, of the A/B pins
   * and of the bubbles already placed (the previewed option goes first). Runs
   * after drawing and after each zoom, since bubbles keep their size in pixels.
   */
  placeBubbles() {
    if (!this.bubbles.length) return;
    const taken: DOMRect[] = [];
    this.pinLayer.eachLayer((l) => {
      const r = (l as L.Marker).getElement()?.firstElementChild?.getBoundingClientRect();
      if (r) taken.push(r);
    });
    const clear = (r: DOMRect) => !taken.some((t) => r.left < t.right + 4 && r.right > t.left - 4 && r.top < t.bottom + 4 && r.bottom > t.top - 4);
    const rectOf = (m: L.Marker) => m.getElement()?.firstElementChild?.getBoundingClientRect();
    for (const b of [...this.bubbles].sort((a, c) => Number(c.on) - Number(a.on))) {
      let chosen = b.spots[0];
      for (const spot of b.spots) {
        b.marker.setLatLng(ll(spot));
        const r = rectOf(b.marker);
        if (r && clear(r)) {
          chosen = spot;
          break;
        }
      }
      b.marker.setLatLng(ll(chosen));
      const r = rectOf(b.marker);
      if (r) taken.push(r);
    }
  }

  /** With one trip open: the mode symbol and line on each ride, halfway along it. */
  drawLegChip(lineId: string, path: Pt[]) {
    const line = lineById.get(lineId);
    if (!line || path.length < 2) return;
    const icon = L.divIcon({
      className: 'm-leg-wrap',
      html: `<span class="m-leg m-opt-line" data-line="${escapeHtml(line.id)}">${modeSvg(line.mode)}${escapeHtml(line.short)}</span>`,
      iconSize: [0, 0],
    });
    const m = L.marker(ll(pointAlong(path, 0.5)), { icon, pane: 'triplabels', interactive: false, keyboard: false });
    m.on('add', () => this.colorChips(m));
    m.addTo(this.map);
    this.tripMarkers.push(m);
  }

  /** Line colors go in through CSSOM: the CSP blocks inline style attributes. */
  colorChips(m: L.Marker) {
    m.getElement()?.querySelectorAll<HTMLElement>('[data-line]').forEach((el) => {
      const line = lineById.get(el.dataset.line || '');
      if (!line) return;
      el.style.setProperty('--c', line.color);
      el.style.setProperty('--fg', line.textColor);
    });
  }

  /** First tap previews an option, a tap on the one already shown opens it. */
  pickOption(index: number) {
    const s = ui.get();
    if (s.selected === index) {
      navigate('directions', undefined, { from: refOrUndef(s.from), to: refOrUndef(s.to), i: String(index) });
      return;
    }
    ui.set({ selected: index });
    document.querySelector(`.itin-list li[data-i="${index}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /** Spots for an option's bubble along its rides, best first: far from the other options, the pins and earlier bubbles. */
  optionSpots(itin: Itinerary, others: Itinerary[], avoid: Pt[]): Pt[] {
    const legs = itin.legs.filter((l) => l.kind === 'ride' && l.path.length > 1);
    const use = legs.length ? legs : itin.legs.filter((l) => l.path.length > 1);
    if (!use.length) return [itin.legs[0]?.path[0] ?? [400, 500]];
    const candidates: Pt[] = [];
    for (const l of use) for (let k = 2; k <= 8; k++) candidates.push(pointAlong(l.path, k / 10));
    const otherPts: Pt[] = [...avoid];
    for (const o of others) for (const l of o.legs) for (let k = 0; k <= 20; k++) if (l.path.length > 1) otherPts.push(pointAlong(l.path, k / 20));
    if (!otherPts.length) {
      const longest = use.reduce((a, b) => (pathLength(b.path) > pathLength(a.path) ? b : a));
      candidates.unshift(pointAlong(longest.path, 0.5));
      return candidates;
    }
    const score = (p: Pt) => {
      let d = Infinity;
      for (const q of otherPts) d = Math.min(d, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2);
      return d;
    };
    return candidates.map((p) => [p, score(p)] as const).sort((a, b) => b[1] - a[1]).map(([p]) => p);
  }

  fit(animate = true) {
    const s = ui.get();
    const pts: Pt[] = [];
    const itin = s.selected != null ? s.results[s.selected] : null;
    if (s.optionsOnMap && s.results.length) s.results.forEach((it) => it.legs.forEach((l) => pts.push(...l.path)));
    else if (itin) itin.legs.forEach((l) => pts.push(...l.path));
    else if (s.highlightLine) pts.push(...(lineById.get(s.highlightLine)?.path || []));
    else {
      if (s.from?.pos) pts.push(s.from.pos);
      if (s.to?.pos) pts.push(s.to.pos);
    }
    if (!pts.length || !this.hasSize()) return;
    const b = L.latLngBounds(pts.map(ll));
    this.lastFit = 'selection';
    this.userMoved = false;
    const opts = { ...this.framePadding(40), maxZoom: 2.5 };
    this.freePan(); // restored on zoomend, once the flight lands
    if (animate) this.map.flyToBounds(b, { ...opts, duration: 0.6 });
    else {
      this.map.fitBounds(b, { ...opts, animate: false });
      this.updatePanLimit();
    }
  }
}

/** The view's center may roam this far: the poster plus a margin of sea and land. */
/** The view's center stays over Leonida: the traced poster and the towns, stations and places beyond it. */
const PAN_AREA: [Pt, Pt] = net.region.bounds;

/** Corners of the area to frame on first load: every drawn line plus the district labels. */
const INITIAL_VIEW: Pt[] = (() => {
  const pts: Pt[] = [];
  for (const l of net.lines) if (l.mode !== 'regional' && l.mode !== 'rail') pts.push(...l.path);
  // Vice City's districts, not the towns elsewhere in Leonida
  for (const d of net.districts) if (!d.town) pts.push(d.at);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [[Math.min(...xs) - 10, Math.min(...ys) - 10], [Math.max(...xs) + 10, Math.max(...ys) + 10]];
})();

function modeSvg(mode: string): string {
  return `<svg class="m-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${MODE_PATHS[mode] || MODE_PATHS.bus}"/></svg>`;
}

function pathLength(path: Pt[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return d;
}

/** The point a fraction of the way along a path. */
function pointAlong(path: Pt[], f: number): Pt {
  const total = pathLength(path);
  let want = total * Math.max(0, Math.min(1, f));
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (want <= seg && seg > 0) return [a[0] + ((b[0] - a[0]) * want) / seg, a[1] + ((b[1] - a[1]) * want) / seg];
    want -= seg;
  }
  return path[path.length - 1];
}

function modeRank(m: string): number {
  return { rail: 0, metro: 1, ferry: 2, mover: 3, bus: 4, regional: 5 }[m] ?? 9;
}

function refOrUndef(ep: UiState['from']): string | undefined {
  if (!ep) return undefined;
  if (ep.kind === 'point' && ep.pos) return `pt:${Math.round(ep.pos[0])},${Math.round(ep.pos[1])}`;
  return `${ep.kind}:${ep.id}`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
