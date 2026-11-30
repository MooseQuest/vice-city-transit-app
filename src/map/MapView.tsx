// SPDX-License-Identifier: MIT
// Interactive map. Leaflet with a flat (non-geographic) CRS: one unit is one
// "poster unit" (about 14.5 m). LatLng = [-y, x].
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'preact/hooks';
import { offsetPolyline } from '../shared/geo.js';
import { track } from '../lib/analytics';
import { lineById, net, pointEndpoint, stopById } from '../lib/net';
import { navigate } from '../lib/route';
import { ui, type UiState } from '../lib/ui-state';
import type { Line, Pt } from '../lib/types';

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

class MapController {
  map: L.Map;
  lineLayers = new Map<string, { casing: L.Polyline; stroke: L.Polyline; line: Line }>();
  stopLayer = L.layerGroup();
  stationLayer = L.layerGroup();
  placeLayer = L.layerGroup();
  labelLayer = L.layerGroup();
  itinLayer = L.layerGroup();
  pinLayer = L.layerGroup();
  focusLayer = L.layerGroup();
  unsub: () => void;
  last: Partial<UiState> = {};

  constructor(host: HTMLElement) {
    const map = L.map(host, {
      crs: L.CRS.Simple,
      minZoom: -1.5,
      maxZoom: 4,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      attributionControl: false,
      zoomControl: false,
      maxBounds: L.latLngBounds([150, -250], [-1170, 1090]),
      maxBoundsViscosity: 0.8,
      preferCanvas: false,
    });
    this.map = map;
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map);
    for (const [name, z] of [['water', 210], ['roads', 300], ['lines', 410], ['labels', 450], ['stops', 620], ['places', 630], ['itin', 650], ['pins', 700]] as const) {
      map.createPane(name).style.zIndex = String(z);
    }
    map.getPane('labels')!.style.pointerEvents = 'none';
    this.drawBase();
    this.drawLines();
    this.drawStops();
    this.drawPlaces();
    this.drawLabels();
    [this.stopLayer, this.stationLayer, this.placeLayer, this.labelLayer, this.itinLayer, this.pinLayer, this.focusLayer].forEach((g) => g.addTo(map));
    this.fitInitial();

    map.on('zoomend', () => this.onZoom());
    map.on('click', (e: L.LeafletMouseEvent) => this.onClick(e));
    map.on('contextmenu', (e: L.LeafletMouseEvent) => this.onContext(e));
    this.onZoom();
    this.unsub = ui.subscribe(() => this.sync());
    this.sync(true);
    // the panel can resize the map container; recover if the view ever became invalid
    const ro = new ResizeObserver(() => {
      if (!this.hasSize()) return;
      map.invalidateSize();
      if (!this.viewValid()) this.fitInitial();
    });
    ro.observe(host);
    const prevUnsub = this.unsub;
    this.unsub = () => { prevUnsub(); ro.disconnect(); };
  }

  destroy() {
    this.unsub();
    this.map.remove();
  }

  hasSize(): boolean {
    const c = this.map.getContainer();
    return c.clientWidth > 0 && c.clientHeight > 0;
  }

  viewValid(): boolean {
    try {
      const c = this.map.getCenter();
      return Number.isFinite(this.map.getZoom()) && Number.isFinite(c.lat) && Number.isFinite(c.lng);
    } catch {
      return false;
    }
  }

  /** Frame the whole city, leaving room for the panel. Never runs on a 0x0 container. */
  fitInitial() {
    const host = this.map.getContainer();
    if (!this.hasSize()) return;
    const wide = host.clientWidth >= 900;
    const bounds = L.latLngBounds(ll([30, 60]), ll([820, 880]));
    const padTL: L.PointTuple = wide ? [420, 10] : [10, 10];
    const padBR: L.PointTuple = wide ? [10, 10] : [10, Math.round(host.clientHeight * 0.38)];
    // padding larger than the window would make Leaflet compute a negative scale
    const roomy = host.clientWidth - padTL[0] - padBR[0] > 80 && host.clientHeight - padTL[1] - padBR[1] > 80;
    this.map.fitBounds(bounds, roomy ? { paddingTopLeft: padTL, paddingBottomRight: padBR } : {});
    if (!this.viewValid()) this.map.setView(ll([440, 470]), 0);
  }

  // ------------------------------------------------------------------ base
  drawBase() {
    // one layer per polygon: Leaflet fills with even-odd, so overlapping polygons in a single layer would punch holes
    for (const w of net.basemap.water) {
      L.polygon([w.outer.map(ll), ...w.holes.map((h) => h.map(ll))], { pane: 'water', className: 'm-water', stroke: false, interactive: false }).addTo(this.map);
    }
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
      stroke.bindTooltip(`${line.short} - ${line.name}`, { sticky: true, className: 'm-tip' });
      stroke.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        navigate('line', line.id);
      });
      casing.addTo(this.map);
      stroke.addTo(this.map);
      this.lineLayers.set(line.id, { casing, stroke, line });
    }
  }

  drawStops() {
    for (const s of net.stops) {
      if (!s.pos) continue;
      if (s.kind === 'bus') {
        const m = L.circleMarker(ll(s.pos), { pane: 'stops', radius: 3.5, className: `m-stop${s.lines.length > 1 ? ' m-stop-transfer' : ''}${s.timepoint ? ' m-stop-tp' : ''}` });
        m.bindTooltip(s.name, { direction: 'top', offset: [0, -4], className: 'm-tip' });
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
          html: `<span class="m-station m-station-${s.kind}"></span>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
        const m = L.marker(ll(s.pos), { icon, pane: 'stops', keyboard: true, title: s.name, alt: s.name });
        // set the color through CSSOM: inline style attributes are blocked by our CSP
        m.on('add', () => (m.getElement()?.querySelector('.m-station') as HTMLElement | null)?.style.setProperty('--c', color));
        m.bindTooltip(s.name, { direction: 'top', offset: [0, -8], className: 'm-tip' });
        m.on('click', () => navigate('stop', s.id));
        this.stationLayer.addLayer(m);
      }
    }
  }

  drawPlaces() {
    for (const p of net.places) {
      const glyph = CATEGORY_GLYPH[p.category] || CATEGORY_GLYPH.landmark;
      const icon = L.divIcon({
        className: 'm-place-wrap',
        html: `<span class="m-place m-cat-${p.category}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyph}"/></svg></span><span class="m-place-name">${escapeHtml(p.name)}</span>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const m = L.marker(ll(p.at), { icon, pane: 'places', title: p.name, alt: p.name, keyboard: true });
      m.on('click', () => navigate('place', p.id));
      this.placeLayer.addLayer(m);
    }
  }

  drawLabels() {
    for (const d of net.districts) {
      const icon = L.divIcon({ className: `m-label${d.island ? ' m-label-island' : ''}`, html: `<span>${escapeHtml(d.label || d.name)}</span>`, iconSize: [0, 0] });
      this.labelLayer.addLayer(L.marker(ll(d.at), { icon, pane: 'labels', interactive: false, keyboard: false }));
    }
  }

  // ------------------------------------------------------------ behavior
  onZoom() {
    const z = this.map.getZoom();
    const host = this.map.getContainer();
    host.dataset.zoom = String(Math.round(z));
    host.style.setProperty('--z', String(z));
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
    const showStops = z >= 0.75;
    const r = Math.max(2.5, Math.min(6, 2 + z * 1.2));
    this.stopLayer.eachLayer((l) => {
      const c = l as L.CircleMarker;
      c.setRadius(r);
      const el = c.getElement() as SVGElement | undefined;
      if (el) el.style.display = showStops ? '' : 'none';
    });
    host.classList.toggle('m-show-places', z >= 1);
    host.classList.toggle('m-show-place-names', z >= 2);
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
    if (force || prev.mapStyle !== s.mapStyle) host.dataset.style = s.mapStyle;
    host.classList.toggle('m-picking', !!s.pick);

    const itin = s.selected != null ? s.results[s.selected] : null;
    const highlight = s.highlightLine;
    if (force || prev.results !== s.results || prev.selected !== s.selected || prev.highlightLine !== highlight || prev.modes !== s.modes) {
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
      host.classList.toggle('m-has-itin', !!itin);
      this.drawItinerary(itin);
      this.drawHighlightStops(highlight);
    }
    if (force || prev.from !== s.from || prev.to !== s.to) this.drawPins();
    if (prev.focusStop !== s.focusStop || prev.focusPlace !== s.focusPlace || force) this.drawFocus();
    if (prev.fitToken !== s.fitToken && !force) this.fit();
    this.last = { ...s };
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
      m.bindTooltip(st.name, { direction: 'top', className: 'm-tip' });
      m.on('click', () => navigate('stop', id));
      (m as L.Layer & { _hl?: boolean })._hl = true;
      this.itinLayer.addLayer(m);
    }
  }

  drawItinerary(itin: UiState['results'][number] | null) {
    this.itinLayer.clearLayers();
    if (!itin) return;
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
          m.bindTooltip(`${cls === 'board' ? 'Board' : 'Get off'} ${line.short} at ${st.name}`, { direction: 'top', className: 'm-tip' });
          this.itinLayer.addLayer(m);
        }
      }
    }
  }

  fit() {
    const s = ui.get();
    const pts: Pt[] = [];
    const itin = s.selected != null ? s.results[s.selected] : null;
    if (itin) itin.legs.forEach((l) => pts.push(...l.path));
    else if (s.highlightLine) pts.push(...(lineById.get(s.highlightLine)?.path || []));
    else {
      if (s.from?.pos) pts.push(s.from.pos);
      if (s.to?.pos) pts.push(s.to.pos);
    }
    if (!pts.length || !this.hasSize()) return;
    const b = L.latLngBounds(pts.map(ll));
    const wide = window.innerWidth >= 900;
    this.map.flyToBounds(b, {
      paddingTopLeft: wide ? [440, 60] : [30, 80],
      paddingBottomRight: wide ? [60, 60] : [30, Math.round(window.innerHeight * 0.45)],
      maxZoom: 2.5,
      duration: 0.6,
    });
  }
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
