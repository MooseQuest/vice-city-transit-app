// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'preact/hooks';
import { REPO_URL, SUPPORT_EMAIL } from './config';
import { track, trackPageview } from './lib/analytics';
import { nowGameMin } from './lib/clock';
import { clockTime } from './lib/format';
import { useRoute, type Route } from './lib/route';
import { useStore } from './lib/store';
import { ui } from './lib/ui-state';
import { MapView } from './map/MapView';
import { About, Privacy } from './ui/About';
import { Icon, Link } from './ui/common';
import { Directions } from './ui/Directions';
import { Downloads } from './ui/Downloads';
import { Home } from './ui/Home';
import { Report } from './ui/Report';
import { Settings } from './ui/Settings';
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
};

export function App() {
  const route = useRoute();
  const expanded = useStore(ui, (s) => s.sheetExpanded);
  const pick = useStore(ui, (s) => s.pick);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    trackPageview();
    document.title = route.view === 'home' ? TITLES.home : `${TITLES[route.view] || route.id || 'VCT'} - VCT`;
    panel.current?.scrollTo({ top: 0 });
    if (route.view !== 'directions') ui.set({ selected: null });
    if (route.view !== 'home') ui.set({ sheetExpanded: true });
  }, [route.view, route.id]);
  useEffect(() => {
    if (pick) ui.set({ sheetExpanded: false });
  }, [pick]);
  const active = route.view === 'line' ? 'lines' : route.view === 'stop' || route.view === 'place' ? '' : route.view;
  return (
    <div class={`app${expanded ? ' sheet-open' : ''}`}>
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
        <aside class="panel" id="panel" aria-label="Trip planner" ref={panel} tabIndex={-1}>
          <button type="button" class="sheet-handle" aria-label={expanded ? 'Collapse panel' : 'Expand panel'} aria-expanded={expanded} onClick={() => ui.set({ sheetExpanded: !expanded })}>
            <span />
          </button>
          <div class="panel-body">
            <View route={route} />
          </div>
          <Footer />
        </aside>
        <MapLegend />
      </main>
    </div>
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
        aria-label={`Map style: ${style}. Change`}
        title="Map style"
        onClick={() => {
          const next = style === 'maps' ? 'poster' : style === 'poster' ? 'dark' : 'maps';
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
