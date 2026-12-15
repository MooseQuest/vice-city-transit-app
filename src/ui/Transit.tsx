// SPDX-License-Identifier: MIT
// Lines list, line detail, stop detail and place detail views.
import { useEffect, useState } from 'preact/hooks';
import { track } from '../lib/analytics';
import { distance, gameDuration, money } from '../lib/format';
import { districtName, lineById, linesByMode, MODE_LABEL, nearestStops, net, placeById, planner, stopById } from '../lib/net';
import { listObservations } from '../lib/observations';
import { navigate, type Route } from '../lib/route';
import { requestFit, ui } from '../lib/ui-state';
import { clockTime } from '../lib/format';
import { Icon, LineBadge, Link, PanelHeader, SourceTag, Tag, colorRef, goBack } from './common';
import { pdfHref } from './Downloads';
import { REPO_URL } from '../config';
import type { Place } from '../lib/types';
import { isPoi, poiCategory } from '../lib/poi';
import { useStore } from '../lib/store';
import { PoiBadges, PoiGlyph } from './Story';

export function LinesList() {
  return (
    <div class="lines-list">
      <PanelHeader title="Lines" />
      {linesByMode().map((g) => (
        <section key={g.mode} class="line-group">
          <h3 class="group-title">{MODE_LABEL[g.mode]}</h3>
          <ul class="rows">
            {g.lines.map((l) => (
              <li key={l.id}>
                <Link class="row" view="line" id={l.id}>
                  <LineBadge line={l} />
                  <span class="row-text">
                    <span class="row-title">{l.name}</span>
                    <span class="row-sub">
                      {l.loop ? 'Loop' : `${l.termini[0]} to ${l.termini[1]}`} - {l.stopIds.length} stops
                    </span>
                  </span>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p class="fineprint">
        Bus routes are traced from the in-game Vice-Dale County Transit System poster. Train, Metro Mule, ferry and regional services come from community reports and may move as we verify them.
      </p>
    </div>
  );
}

export function LineDetail({ route }: { route: Route }) {
  const line = route.id ? lineById.get(route.id) : undefined;
  const [dir, setDir] = useState<0 | 1>(0);
  useEffect(() => {
    if (!line) return;
    ui.set({ highlightLine: line.id, selected: null });
    requestFit();
    track('line_viewed', { line_id: line.id, mode: line.mode });
    return () => ui.set({ highlightLine: null });
  }, [line?.id]);
  if (!line) return <NotFound what="line" />;
  const ids = dir === 0 ? line.stopIds : [...line.stopIds].reverse();
  const toward = line.loop ? (dir === 0 ? 'Clockwise' : 'Counterclockwise') : `To ${line.termini[dir === 0 ? 1 : 0]}`;
  return (
    <div class="line-detail">
      <PanelHeader title={<span class="title-with-badge"><LineBadge line={line} size="lg" /> {line.name}</span>} onBack={() => goBack(() => navigate('lines'))} />
      <div class="facts">
        <div>
          <span class="fact-k">Service</span>
          <span class="fact-v">{MODE_LABEL[line.mode]}</span>
        </div>
        <div>
          <span class="fact-k">Every</span>
          <span class="fact-v">~{gameDuration(line.headwayMin)} <Tag tone="warn" title="No official timetable. Help us measure it.">estimate</Tag></span>
        </div>
        <div>
          <span class="fact-k">Fare</span>
          <span class="fact-v">{line.fare ? money(line.fare) : 'Free (unconfirmed)'}</span>
        </div>
        <div>
          <span class="fact-k">Data</span>
          <span class="fact-v"><SourceTag source={line.source} /></span>
        </div>
      </div>
      {line.notes && <p class="note">{line.notes}</p>}
      {line.connections && (
        <p class="note">
          {line.connections.includes('metro') && 'Connects with the Metro Train Line. '}
          {line.connections.includes('airport') && 'Serves Vice City International Airport.'}
        </p>
      )}
      <div class="detail-actions">
        <a class="btn" href={pdfHref(line.id)} download onClick={() => track('pdf_downloaded', { line_id: line.id, from: 'line' })}>
          <Icon name="download" /> PDF map
        </a>
        <Link class="btn btn-ghost" view="report" params={{ line: line.id }}>
          <Icon name="flag" /> Report ETA
        </Link>
      </div>
      <div class="seg" role="tablist" aria-label="Direction">
          {[0, 1].map((d) => (
            <button key={d} role="tab" type="button" aria-selected={dir === d} class={`seg-btn${dir === d ? ' is-on' : ''}`} onClick={() => setDir(d as 0 | 1)}>
              {line.loop ? (d === 0 ? 'Clockwise' : 'Counterclockwise') : `To ${line.termini[d === 0 ? 1 : 0]}`}
            </button>
          ))}
      </div>
      <ol class="strip" aria-label={`${toward} stops`} ref={colorRef(line.color)}>
        {ids.map((id, i) => {
          const s = stopById.get(id)!;
          const others = s.lines.filter((x) => x !== line.id);
          return (
            <li key={id + i} class={`strip-stop${i === 0 || i === ids.length - 1 ? ' is-end' : ''}${s.timepoint ? ' is-tp' : ''}`}>
              <span class="strip-dot" aria-hidden="true" />
              <Link class="strip-name" view="stop" id={id}>
                {s.name}
              </Link>
              {s.offmap && <Tag>{s.region}</Tag>}
              {others.length > 0 && (
                <span class="strip-xfer" aria-label={`Transfer to ${others.join(', ')}`}>
                  {others.slice(0, 6).map((o) => (
                    <LineBadge key={o} line={lineById.get(o)!} size="sm" />
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function StopDetail({ route }: { route: Route }) {
  const stop = route.id ? stopById.get(route.id) : undefined;
  useEffect(() => {
    if (!stop) return;
    ui.set({ focusStop: stop.id, selected: null, highlightLine: null });
    track('stop_viewed', { stop_id: stop.id });
    return () => ui.set({ focusStop: null });
  }, [stop?.id]);
  if (!stop) return <NotFound what="stop" />;
  const deps = planner.departuresAt(stop.id);
  const obs = listObservations().filter((o) => o.stopId === stop.id).slice(0, 5);
  const ep = { kind: 'stop' as const, id: stop.id, name: stop.name, pos: stop.pos, stopId: stop.id };
  const nearPlaces = stop.pos ? net.places.map((p) => ({ p, m: planner.m(Math.hypot(p.at[0] - stop.pos![0], p.at[1] - stop.pos![1])) })).filter((x) => x.m < 900).sort((a, b) => a.m - b.m).slice(0, 4) : [];
  return (
    <div class="stop-detail">
      <PanelHeader title={stop.name} onBack={() => goBack(() => navigate('home'))} />
      <p class="sub">
        {stop.kind === 'bus' ? 'Bus stop' : stop.kind === 'ferry' ? 'Ferry terminal' : 'Station'} - {stop.offmap ? stop.region : districtName(stop.district)} <SourceTag source={stop.nameSource} />
      </p>
      <DirButtons ep={ep} />
      <h3 class="group-title">Departures</h3>
      <ul class="rows">
        {deps.map((d) => (
          <li key={d.line.id + d.dir}>
            <Link class="row" view="line" id={d.line.id}>
              <LineBadge line={d.line} />
              <span class="row-text">
                <span class="row-title">toward {d.toward}</span>
                <span class="row-sub">every ~{gameDuration(d.line.headwayMin)} (estimate)</span>
              </span>
              <Icon name="chevron" />
            </Link>
          </li>
        ))}
      </ul>
      <div class="detail-actions">
        <Link class="btn" view="report" params={{ stop: stop.id }}>
          <Icon name="flag" /> Report the ETA shown here
        </Link>
      </div>
      {obs.length > 0 && (
        <>
          <h3 class="group-title">Your reports here</h3>
          <ul class="obs-list">
            {obs.map((o) => (
              <li key={o.id}>
                {lineById.get(o.lineId)?.short}: seen {clockTime(o.observedMin)}, next at {clockTime(o.etaMin)}
              </li>
            ))}
          </ul>
        </>
      )}
      {nearPlaces.length > 0 && (
        <>
          <h3 class="group-title">Nearby</h3>
          <ul class="rows">
            {nearPlaces.map(({ p, m }) => (
              <li key={p.id}>
                <Link class="row" view="place" id={p.id}>
                  <span class="row-text">
                    <span class="row-title">{p.name}</span>
                    <span class="row-sub">{distance(m)} away</span>
                  </span>
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {stop.nameSource === 'generated' && (
        <p class="fineprint">
          The game names stops after streets (for example "NE 1st St - B"). If you know this stop's real name, <Link view="report" params={{ stop: stop.id, kind: 'name' }}>tell us</Link>.
        </p>
      )}
    </div>
  );
}

export function PlaceDetail({ route }: { route: Route }) {
  const place = route.id ? placeById.get(route.id) : undefined;
  useEffect(() => {
    if (!place) return;
    ui.set({ focusPlace: place.id, selected: null, highlightLine: null });
    track('place_viewed', { place_id: place.id, ...(isPoi(place) ? { poi_category: place.category } : {}) });
    return () => ui.set({ focusPlace: null });
  }, [place?.id]);
  if (!place) return <NotFound what="place" />;
  if (isPoi(place)) return <PoiDetail place={place} />;
  const ep = { kind: 'place' as const, id: place.id, name: place.name, pos: place.at };
  const stops = nearestStops(place.at, 6).filter((x) => planner.walkMeters(place.at, x.stop.pos!) != null);
  return (
    <div class="place-detail">
      <PanelHeader title={place.name} onBack={() => goBack(() => navigate('home'))} />
      <p class="sub">
        {districtName(place.district)} {place.approx && <Tag tone="warn" title="Location is approximate until confirmed in game">approximate location</Tag>}
      </p>
      {place.description && <p>{place.description}</p>}
      <DirButtons ep={ep} />
      <h3 class="group-title">Closest stops</h3>
      <ul class="rows">
        {stops.map(({ stop, m }) => (
          <li key={stop.id}>
            <Link class="row" view="stop" id={stop.id}>
              <span class="row-text">
                <span class="row-title">{stop.name}</span>
                <span class="row-sub">
                  {distance(m * 1.2)} walk - {stop.lines.map((id) => lineById.get(id)!.short).join(', ')}
                </span>
              </span>
              <Icon name="chevron" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PoiDetail({ place }: { place: Place }) {
  const chapter = useStore(ui, (s) => s.chapter);
  const cat = poiCategory(place)!;
  const ep = { kind: 'place' as const, id: place.id, name: place.name, pos: place.at };
  const stops = nearestStops(place.at, 6).filter((x) => planner.walkMeters(place.at, x.stop.pos!) != null);
  return (
    <div class="place-detail">
      <PanelHeader title={place.name} onBack={() => goBack(() => navigate('places', undefined, { cat: place.category }))} />
      <p class="sub poi-sub">
        <PoiGlyph place={place} />
        <Link view="places" params={{ cat: place.category }}>
          {cat.label}
        </Link>
        <span>{districtName(place.district)}</span>
      </p>
      <p class="poi-badges">
        <PoiBadges place={place} />
      </p>
      {!chapter && (
        <p class="fineprint">
          <Link view="settings" params={{ focus: 'story' }}>Set your chapter</Link> to see whether this is open to you yet.
        </p>
      )}
      <DirButtons ep={ep} />
      <h3 class="group-title">Closest stops</h3>
      <ul class="rows">
        {stops.map(({ stop, m }) => (
          <li key={stop.id}>
            <Link class="row" view="stop" id={stop.id}>
              <span class="row-text">
                <span class="row-title">{stop.name}</span>
                <span class="row-sub">
                  {distance(m * 1.2)} walk - {stop.lines.map((id) => lineById.get(id)!.short).join(', ')}
                </span>
              </span>
              <Icon name="chevron" />
            </Link>
          </li>
        ))}
      </ul>
      <p class="fineprint">
        Location from {place.src === 'gtadb' ? 'gtadb.org (CC BY 4.0, gtadb.org and all contributors)' : 'Open GTA 6 Map (fbritoferreira, CC BY 4.0)'}, fitted onto the transit poster; it can be a block or so off.{' '}
        <a class="ph-no-capture" href={`${REPO_URL}/issues/new?template=data-correction.yml&title=${encodeURIComponent(`[Place] ${place.name}`)}`} target="_blank" rel="noopener noreferrer">
          Report a mistake
        </a>
        .
      </p>
    </div>
  );
}

function DirButtons({ ep }: { ep: { kind: 'stop' | 'place'; id: string; name: string; pos: [number, number] | null; stopId?: string } }) {
  const go = (which: 'from' | 'to') => {
    ui.set({ [which]: ep } as never);
    const s = ui.get();
    navigate('directions', undefined, {
      from: s.from ? (s.from.kind === 'point' && s.from.pos ? `pt:${Math.round(s.from.pos[0])},${Math.round(s.from.pos[1])}` : `${s.from.kind}:${s.from.id}`) : undefined,
      to: s.to ? (s.to.kind === 'point' && s.to.pos ? `pt:${Math.round(s.to.pos[0])},${Math.round(s.to.pos[1])}` : `${s.to.kind}:${s.to.id}`) : undefined,
    });
  };
  return (
    <div class="detail-actions">
      <button type="button" class="btn" onClick={() => go('to')}>
        <Icon name="route" /> Directions here
      </button>
      <button type="button" class="btn btn-ghost" onClick={() => go('from')}>
        Start from here
      </button>
    </div>
  );
}

function NotFound({ what }: { what: string }) {
  return (
    <div class="empty">
      That {what} was not found. It may have been renamed as we verify data. <Link view="home">Back to the map</Link>
    </div>
  );
}
