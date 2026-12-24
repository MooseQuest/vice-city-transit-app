// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { REPO_URL, SUPPORT_EMAIL } from './config';
import { track, trackPageview } from './lib/analytics';
import { nowGameMin } from './lib/clock';
import { clockTime } from './lib/format';
import { lineById, placeById, stopById } from './lib/net';
import { POI_CATEGORIES } from './lib/poi';
import { useRoute, type Route } from './lib/route';
import { useStore } from './lib/store';
import { MAP_STYLES, refreshHoliday, ui, type SheetSize } from './lib/ui-state';
import { MapView } from './map/MapView';
import { About, Privacy } from './ui/About';
import { Icon, Link } from './ui/common';
import { Directions } from './ui/Directions';
import { Downloads } from './ui/Downloads';
import { Home } from './ui/Home';
import { Report } from './ui/Report';
import { Settings } from './ui/Settings';
import { PlacesList } from './ui/Story';
import { LineDetail, LinesList, PlaceDetail, StopDetail } from './ui/Transit';

const NAV: { view: Route['view']; label: string; icon: Parameters<typeof Icon>[0]['name'] }[] = [
  { view: 'directions', label: 'Directions', icon: 'route' },
  { view: 'lines', label: 'Lines', icon: 'list' },
  { view: 'report', label: 'Report', icon: 'flag' },
  { view: 'downloads', label: 'Maps', icon: 'download' },
  { view: 'about', label: 'About', icon: 'info' },
];

const TITLES: Record<string, string> = {
  home: 'VCT - Vice City Transit trip planner',
  directions: 'Directions',
  lines: 'Lines',
  report: 'Report an ETA',
  downloads: 'PDF maps',
  about: 'About',
  privacy: 'Privacy',
  settings: 'Settings',
  places: 'In-game places',
};

/** The tab title names the line, stop or place itself, never raw text from the link. */
function pageTitle(route: Route): string {
  const id = route.id || '';
  if (route.view === 'line') {
    const l = lineById.get(id);
    return l ? `${l.short} ${l.name}` : 'Line not found';
  }
  if (route.view === 'stop') return stopById.get(id)?.name || 'Stop not found';
  if (route.view === 'place') return placeById.get(id)?.name || 'Place not found';
  if (route.view === 'places') {
    const cat = route.params.get('cat') || '';
    return Object.hasOwn(POI_CATEGORIES, cat) ? POI_CATEGORIES[cat].plural : TITLES.places;
  }
  return TITLES[route.view] || 'VCT';
}

/** Views about a place on the map open the phone sheet at half height so the map stays usable. */
const MAP_VIEWS = new Set<Route['view']>(['home', 'directions', 'line', 'stop', 'place', 'places']);

export function App() {
  const route = useRoute();
  const sheet = useStore(ui, (s) => s.sheet);
  const pick = useStore(ui, (s) => s.pick);
  const holiday = useStore(ui, (s) => s.holiday);
  const body = useRef<HTMLDivElement>(null);
  // the holiday theme is styled from <html data-holiday>, before the first paint
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (holiday) root.dataset.holiday = holiday;
    else delete root.dataset.holiday;
  }, [holiday]);
  // a tab or home screen app can stay open for days: look at the date again now and then
  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && refreshHoliday();
    document.addEventListener('visibilitychange', again);
    const t = setInterval(again, 10 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', again);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    trackPageview();
    document.title = route.view === 'home' ? TITLES.home : `${pageTitle(route)} - VCT`;
    body.current?.scrollTo({ top: 0 });
    if (route.view !== 'directions') ui.set({ selected: null, optionsOnMap: false });
    ui.set({ sheet: MAP_VIEWS.has(route.view) ? 'half' : 'full' });
  }, [route.view, route.id, route.view === 'places' ? route.params.get('cat') : '']);
  // opening a trip option starts at its summary, not where the list was scrolled to
  const option = route.params.get('i');
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [option]);
  useEffect(() => {
    if (pick) ui.set({ sheet: 'peek' });
  }, [pick]);
  const active = route.view === 'line' ? 'lines' : route.view === 'stop' || route.view === 'place' ? '' : route.view;
  return (
    <div class={`app sheet-${sheet}`}>
      <a class="skip-link" href="#panel">
        Skip to content
      </a>
      <header class="topbar">
        <Link class="brand" view="home" ariaLabel="VCT home">
          <Logo />
          <span class="brand-text">
            <span class="brand-name">VCT</span>
            <span class="brand-sub">Vice City Transit</span>
          </span>
        </Link>
        <nav class="nav" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.view} class={`nav-item${active === n.view ? ' is-active' : ''}`} view={n.view}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </Link>
          ))}
        </nav>
        <ClockChip />
        <Link class="icon-btn topbar-settings" view="settings" ariaLabel="Settings">
          <Icon name="settings" />
        </Link>
      </header>
      <main class="main">
        <MapView />
        <aside class="panel" id="panel" aria-label="Trip planner" tabIndex={-1}>
          <SheetHandle sheet={sheet} />
          <div class="panel-body" ref={body}>
            <div class="panel-content">
              <View route={route} />
            </div>
            <Footer />
          </div>
        </aside>
        <MapLegend />
      </main>
    </div>
  );
}

/**
 * Phone sheet heights. Keep in sync with the .sheet-* rules in styles.css:
 * peek is in px, half and full are fractions of the area under the top bar.
 */
const SHEET_PEEK_PX = 112;
const SHEET_FRACTION = { half: 0.46, full: 0.9 } as const;

/** Drag handle for the phone sheet: drag to resize (it snaps to peek, half or full), tap to step. */
function SheetHandle({ sheet }: { sheet: SheetSize }) {
  const drag = useRef<{ y0: number; h0: number; t0: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const panelOf = (el: EventTarget | null) => (el as HTMLElement).closest('.panel') as HTMLElement;
  const onDown = (e: PointerEvent) => {
    const panel = panelOf(e.currentTarget);
    drag.current = { y0: e.clientY, h0: panel.getBoundingClientRect().height, t0: performance.now(), moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 6) return;
    d.moved = true;
    const panel = panelOf(e.currentTarget);
    const room = panel.parentElement!.clientHeight;
    const h = Math.max(SHEET_PEEK_PX * 0.6, Math.min(room * 0.95, d.h0 - dy));
    panel.style.setProperty('--sheet-drag-h', `${Math.round(h)}px`);
    panel.classList.add('is-dragging');
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved) return;
    dragged.current = true; // the click that follows a drag is not a tap
    const panel = panelOf(e.currentTarget);
    const room = panel.parentElement!.clientHeight;
    const h = panel.getBoundingClientRect().height;
    // a flick carries on in its direction: project where the sheet would come to rest
    const velocity = (d.y0 - e.clientY) / Math.max(1, performance.now() - d.t0); // px per ms, up is positive
    const target = h + velocity * 180;
    const snaps: [SheetSize, number][] = [['peek', SHEET_PEEK_PX], ['half', room * SHEET_FRACTION.half], ['full', room * SHEET_FRACTION.full]];
    const [next] = snaps.reduce((a, b) => (Math.abs(b[1] - target) < Math.abs(a[1] - target) ? b : a));
    panel.classList.remove('is-dragging');
    panel.style.removeProperty('--sheet-drag-h');
    ui.set({ sheet: next });
    track('sheet_resized', { to: next, via: 'drag' });
  };
  const onClick = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    const next: SheetSize = sheet === 'full' ? 'half' : sheet === 'half' ? 'full' : 'half';
    ui.set({ sheet: next });
  };
  return (
    <button
      type="button"
      class="sheet-handle"
      aria-label={sheet === 'full' ? 'Show more map' : 'Show more of the panel'}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onClick={onClick}
    >
      <span />
    </button>
  );
}

function View({ route }: { route: Route }) {
  switch (route.view) {
    case 'directions':
      return <Directions route={route} />;
    case 'lines':
      return <LinesList />;
    case 'line':
      return <LineDetail route={route} />;
    case 'stop':
      return <StopDetail route={route} />;
    case 'place':
      return <PlaceDetail route={route} />;
    case 'places':
      return <PlacesList route={route} />;
    case 'report':
      return <Report route={route} />;
    case 'downloads':
      return <Downloads />;
    case 'about':
      return <About />;
    case 'privacy':
      return <Privacy />;
    case 'settings':
      return <Settings route={route} />;
    default:
      return <Home />;
  }
}

function ClockChip() {
  const clock = useStore(ui, (s) => s.clock);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!clock) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [clock]);
  const now = nowGameMin(clock);
  return (
    <Link class={`clock-chip${now == null ? ' is-unset' : ''}`} view="settings" params={{ focus: 'clock' }} ariaLabel={now == null ? 'Set the in-game clock' : `In-game time ${clockTime(now)}. Change`}>
      <Icon name="clock" />
      <span>{now == null ? 'Set game time' : clockTime(now)}</span>
    </Link>
  );
}

function MapLegend() {
  const style = useStore(ui, (s) => s.mapStyle);
  return (
    <div class="map-tools">
      <button
        type="button"
        class="icon-btn map-tool"
        aria-label={`Map style: ${MAP_STYLES.find((m) => m.id === style)?.label ?? style}. Change`}
        title="Map style"
        onClick={() => {
          const i = MAP_STYLES.findIndex((m) => m.id === style);
          const next = MAP_STYLES[(i + 1) % MAP_STYLES.length].id;
          ui.set({ mapStyle: next });
          track('map_style_changed', { style: next, from: 'map' });
        }}
      >
        <Icon name="layers" />
      </button>
    </div>
  );
}

function Footer() {
  return (
    <footer class="footer">
      <p>
        Need help or found a mistake?{' '}
        <a href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('[VCT] Support request')}`} onClick={() => track('support_clicked')}>
          {SUPPORT_EMAIL}
        </a>
      </p>
      <p class="footer-links">
        <span>Unofficial fan project. Not affiliated with Rockstar Games.</span>
        <Link view="privacy">Privacy</Link>
        <Link view="about">About</Link>
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          Source
        </a>
      </p>
    </footer>
  );
}

export function Logo() {
  return (
    <svg class="logo" viewBox="0 0 48 48" aria-hidden="true">
      <rect width="48" height="48" rx="12" class="logo-bg" />
      <path d="M9 31c6-9 11-13 15-13s9 4 15 13" class="logo-route" />
      <circle cx="9" cy="31" r="3.2" class="logo-stop" />
      <circle cx="24" cy="18" r="3.2" class="logo-stop" />
      <circle cx="39" cy="31" r="3.2" class="logo-stop" />
    </svg>
  );
}
