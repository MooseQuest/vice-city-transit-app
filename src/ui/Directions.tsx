// SPDX-License-Identifier: MIT
import { useEffect, useMemo, useState } from 'preact/hooks';
import { track } from '../lib/analytics';
import { nowGameMin } from '../lib/clock';
import { clockTime, distance, gameDuration, money, realDuration } from '../lib/format';
import { endpointFromRef, endpointRef, lineById, MODE_LABEL, placeById, planner, stopById } from '../lib/net';
import { isPoi, poiBadges } from '../lib/poi';
import { navigate, type Route } from '../lib/route';
import { useStore } from '../lib/store';
import type { Endpoint, Itinerary, Mode, RideLeg } from '../lib/types';
import { requestFit, ui } from '../lib/ui-state';
import { Icon, LineBadge, Link, ModeIcon, PanelHeader, SourceTag, Tag, colorRef } from './common';
import { SearchBox } from './SearchBox';
import { TimePicker } from './TimePicker';

const MODE_CHIPS: { modes: Mode[]; label: string; icon: string }[] = [
  { modes: ['bus'], label: 'Bus', icon: 'bus' },
  { modes: ['metro'], label: 'Train', icon: 'metro' },
  { modes: ['mover'], label: 'Metro Mule', icon: 'mover' },
  { modes: ['ferry'], label: 'Ferry', icon: 'ferry' },
  { modes: ['rail', 'regional'], label: 'Regional', icon: 'rail' },
];

function dirParams(from: Endpoint | null, to: Endpoint | null, extra: Record<string, string | undefined> = {}) {
  return { from: from ? endpointRef(from) : undefined, to: to ? endpointRef(to) : undefined, ...extra };
}

export function Directions({ route }: { route: Route }) {
  const from = useStore(ui, (s) => s.from);
  const to = useStore(ui, (s) => s.to);
  const modes = useStore(ui, (s) => s.modes);
  const clock = useStore(ui, (s) => s.clock);
  const overrides = useStore(ui, (s) => s.etaOverrides);
  const results = useStore(ui, (s) => s.results);
  const pick = useStore(ui, (s) => s.pick);
  const selectedParam = route.params.get('i');
  const selected = selectedParam != null ? Number(selectedParam) : null;

  // URL -> state
  useEffect(() => {
    const f = endpointFromRef(route.params.get('from'));
    const t = endpointFromRef(route.params.get('to'));
    const s = ui.get();
    const patch: Partial<typeof s> = {};
    if (f && endpointRef(f) !== (s.from && endpointRef(s.from))) patch.from = f;
    if (t && endpointRef(t) !== (s.to && endpointRef(s.to))) patch.to = t;
    if (Object.keys(patch).length) ui.set(patch);
  }, [route.params.get('from'), route.params.get('to')]);

  // plan whenever inputs change
  useEffect(() => {
    if (!from || !to) {
      ui.set({ results: [], selected: null });
      return;
    }
    const departMin = nowGameMin(clock) ?? undefined;
    const res = planner.plan(from, to, { modes, departMin, etaOverrides: overrides });
    ui.set({ results: res, highlightLine: null });
    track('directions_planned', {
      from_kind: from.kind,
      to_kind: to.kind,
      from_name: from.name,
      to_name: to.name,
      results: res.length,
      best_game_min: res[0] ? Math.round(res[0].minutes) : null,
      best_lines: res[0]?.lineIds.join('>'),
      clock_set: departMin != null,
    });
    requestFit();
  }, [from && endpointRef(from), to && endpointRef(to), modes, overrides, clock?.setAt]);

  useEffect(() => {
    // In the list every option is drawn on the map and `selected` is the one
    // previewed (the best one to start with); with ?i= one trip is open.
    ui.set({ selected: selected != null && results[selected] ? selected : results.length ? 0 : null, optionsOnMap: selected == null && results.length > 0 });
    requestFit();
  }, [selected, results]);
  const preview = useStore(ui, (s) => s.selected);

  const setEnd = (which: 'from' | 'to', ep: Endpoint) => {
    const s = ui.get();
    const next = { from: s.from, to: s.to, [which]: ep };
    ui.set({ [which]: ep } as Partial<typeof s>);
    navigate('directions', undefined, dirParams(next.from, next.to), true);
  };

  if (selected != null && results[selected]) {
    return <ItineraryDetail it={results[selected]} index={selected} from={from} to={to} />;
  }

  return (
    <div class="directions">
      <PanelHeader title="Directions" />
      <div class="dir-inputs">
        <div class="dir-fields">
          <SearchBox id="from" label="Starting point" placeholder="Where are you? (place, stop, area)" value={from} marker="A" onPick={(ep) => setEnd('from', ep)} onPickOnMap={() => ui.set({ pick: 'from' })} autoFocus={!from && !route.params.get('from') && !route.params.get('to')} />
          <SearchBox id="to" label="Destination" placeholder="Where to?" value={to} marker="B" onPick={(ep) => setEnd('to', ep)} onPickOnMap={() => ui.set({ pick: 'to' })} />
        </div>
        <button
          type="button"
          class="icon-btn dir-swap"
          aria-label="Swap start and destination"
          title="Swap"
          onClick={() => {
            const s = ui.get();
            ui.set({ from: s.to, to: s.from });
            navigate('directions', undefined, dirParams(s.to, s.from), true);
          }}
        >
          <Icon name="swap" />
        </button>
      </div>
      <ClosedNotice ep={to} />
      {pick && (
        <div class="notice notice-pick" role="status">
          Tap the map to set your {pick === 'from' ? 'starting point' : 'destination'}.
          <button type="button" class="link-btn" onClick={() => ui.set({ pick: null })}>
            Cancel
          </button>
        </div>
      )}
      <div class="chips" role="group" aria-label="Travel modes">
        {MODE_CHIPS.map((c) => {
          const on = c.modes.every((m) => modes[m]);
          return (
            <button
              key={c.label}
              type="button"
              class={`chip${on ? ' is-on' : ''}`}
              aria-pressed={on}
              onClick={() => {
                const next = { ...ui.get().modes };
                for (const m of c.modes) next[m] = !on;
                ui.set({ modes: next });
                track('mode_toggled', { mode: c.label, on: !on });
              }}
            >
              <ModeIcon mode={c.icon} />
              {c.label}
            </button>
          );
        })}
      </div>
      <ModesOffNotice />
      {!from || !to ? (
        <Hints />
      ) : results.length === 0 ? (
        <div class="empty">No route found with the selected modes. Try enabling more modes or choosing a nearby stop.</div>
      ) : (
        <ol class="itin-list" aria-label="Suggested routes">
          {results.map((it, i) => (
            // hovering or focusing an option previews it on the map
            <li key={it.id} data-i={String(i)} onMouseEnter={() => ui.set({ selected: i })} onFocusCapture={() => ui.set({ selected: i })}>
              <Link
                class={`itin-card${results.length > 1 && i === preview ? ' is-preview' : ''}`}
                view="directions"
                params={dirParams(from, to, { i: String(i) })}
                ariaLabel={`Option ${i + 1}: ${gameDuration(it.minutes)} in game`}
              >
                <ItinSummary it={it} />
              </Link>
            </li>
          ))}
        </ol>
      )}
      <DepartRow />
      {from && to && results.length > 0 && <p class="fineprint">Times are estimates in in-game minutes (1 in-game minute is about 6 real seconds). Waits assume half the estimated headway. Report the ETAs you see at stops to make these better.</p>}
    </div>
  );
}

function DepartRow() {
  const clock = useStore(ui, (s) => s.clock);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 3000);
    return () => clearInterval(t);
  }, []);
  const now = nowGameMin(clock);
  return (
    <div class="depart-row">
      <Icon name="clock" />
      {now != null ? (
        <span>
          Leaving now, <strong>{clockTime(now)}</strong> game time
        </span>
      ) : (
        <span>Set the in-game time to see arrival times.</span>
      )}
      <Link class="link-btn" view="settings" params={{ focus: 'clock' }}>
        {now != null ? 'Change' : 'Set game time'}
      </Link>
    </div>
  );
}

function Hints() {
  const examples: [string, string, string][] = [
    ['place:vcia', 'district:washington-beach', 'Airport to Washington Beach'],
    ['district:little-cuba', 'place:sahara-arena', 'Little Cuba to Sahara Arena'],
    ['district:ocean-beach', 'district:dalton-island', 'Ocean Beach to Dalton Island'],
    ['district:southside', 'district:decor-district', 'Southside to Decor District'],
  ];
  return (
    <div class="hints">
      <p>Plan a trip using only Vice City transit: Metro Bus, the Central Line train, the Metro Mule, the Dalton Island ferry and regional services.</p>
      <p class="hints-title">Try one</p>
      <ul class="hint-list">
        {examples.map(([f, t, label]) => (
          <li key={label}>
            <Link view="directions" params={{ from: f, to: t }}>
              <Icon name="route" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ItinSummary({ it }: { it: Itinerary }) {
  return (
    <div class="itin-sum">
      <div class="itin-top">
        <span class="itin-time">{gameDuration(it.minutes)}</span>
        <span class="itin-real">about {realDuration(it.minutes)} real time</span>
        {it.label && it.label !== 'Alternative' && <Tag tone={it.label === 'Fastest' ? 'good' : 'neutral'}>{it.label}</Tag>}
      </div>
      <div class="itin-legs" aria-hidden="true">
        {it.legs.map((l, i) => (
          <span key={i} class="itin-leg">
            {i > 0 && <Icon name="chevron" />}
            {l.kind === 'walk' ? (
              <span class="walk-chip">
                <ModeIcon mode="walk" />
                {Math.max(1, Math.round(l.minutes))}
              </span>
            ) : (
              <LineBadge line={lineById.get(l.lineId)!} size="sm" />
            )}
          </span>
        ))}
      </div>
      <div class="itin-meta">
        {it.arriveMin != null && <span>Arrive {clockTime(it.arriveMin)}</span>}
        <span>{it.transfers === 0 ? (it.lineIds.length ? 'No transfers' : 'Walk only') : `${it.transfers} transfer${it.transfers > 1 ? 's' : ''}`}</span>
        <span>Walk {distance(it.walkM)}</span>
        {it.fare > 0 && <span>Fare {money(it.fare)}</span>}
      </div>
    </div>
  );
}

function ItineraryDetail({ it, index, from, to }: { it: Itinerary; index: number; from: Endpoint | null; to: Endpoint | null }) {
  useEffect(() => {
    track('itinerary_opened', {
      index,
      game_min: Math.round(it.minutes),
      lines: it.lineIds.join('>'),
      transfers: it.transfers,
      // was the in-game clock already set when the rider opened this trip?
      clock_set: it.departMin != null,
    });
  }, [it.id]);
  const back = () => navigate('directions', undefined, dirParams(from, to));
  let t = it.departMin;
  const share = async () => {
    const url = location.href;
    track('share_clicked', { what: 'itinerary' });
    try {
      if (navigator.share) await navigator.share({ title: 'VCT trip', text: `${from?.name} to ${to?.name} on Vice City transit`, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      /* user cancelled */
    }
  };
  return (
    <div class="itin-detail">
      <PanelHeader title={`${from?.name ?? ''} to ${to?.name ?? ''}`} onBack={back}>
        <button type="button" class="icon-btn" onClick={share} aria-label="Share this trip" title="Share">
          <Icon name="share" />
        </button>
      </PanelHeader>
      <ModesOffNotice />
      <div class="itin-detail-sum">
        <ItinSummary it={it} />
        {it.skipFare > 0 && (
          <p class="fineprint">
            In a hurry? You can skip each ride from your seat for about {money(it.skipFare)} total (skip prices are $3, $9 or $15 by distance; our distance tiers are estimates).
          </p>
        )}
      </div>
      <ol class="steps">
        <li class="step step-origin">
          <span class="step-dot step-dot-A">A</span>
          <div class="step-body">
            <div class="step-title">{from?.name}</div>
            {t != null && <div class="step-time">{clockTime(t)}</div>}
          </div>
        </li>
        {it.legs.map((leg, i) => {
          const start = t;
          if (t != null) t += leg.minutes;
          if (leg.kind === 'walk') {
            return (
              <li key={i} class="step step-walk">
                <span class="step-rail step-rail-walk" />
                <div class="step-body">
                  <div class="step-title">
                    <ModeIcon mode="walk" /> Walk {distance(leg.distanceM)}
                  </div>
                  <div class="step-sub">
                    about {gameDuration(leg.minutes)} in game, {realDuration(leg.minutes)} real
                    {i < it.legs.length - 1 && ` to ${leg.to.name}`}
                  </div>
                </div>
              </li>
            );
          }
          return <RideStep key={i} leg={leg} start={start} />;
        })}
        <li class="step step-dest">
          <span class="step-dot step-dot-B">B</span>
          <div class="step-body">
            <div class="step-title">{to?.name}</div>
            {t != null && <div class="step-time">Arrive about {clockTime(t)}</div>}
          </div>
        </li>
      </ol>
      <div class="detail-actions">
        <Link class="btn" view="report" params={{ stop: (it.legs.find((l) => l.kind === 'ride') as RideLeg | undefined)?.boardStopId, line: it.lineIds[0] }}>
          <Icon name="flag" /> Report an ETA you see
        </Link>
      </div>
    </div>
  );
}

function RideStep({ leg, start }: { leg: RideLeg; start?: number }) {
  const [open, setOpen] = useState(false);
  const line = lineById.get(leg.lineId)!;
  const board = stopById.get(leg.boardStopId)!;
  const alight = stopById.get(leg.alightStopId)!;
  const middle = leg.stopIds.slice(1, -1);
  const departAt = start != null ? start + leg.waitMinutes : null;
  const existing = useMemo(() => ui.get().etaOverrides.find((o) => o.stopId === leg.boardStopId && o.lineId === leg.lineId), [leg.boardStopId, leg.lineId]);
  const [eta, setEta] = useState<number | null>(existing ? existing.etaMin : null);
  return (
    <li class="step step-ride">
      <span class="step-rail" ref={colorRef(line.color)} />
      <div class="step-body">
        <div class="step-title">
          <Link view="stop" id={board.id}>
            {board.name}
          </Link>
          {departAt != null && <span class="step-time">{clockTime(departAt)}</span>}
        </div>
        <div class="ride-line">
          <LineBadge line={line} />
          <span>
            <strong>{MODE_LABEL[line.mode]}</strong> toward {leg.toward}
          </span>
        </div>
        <div class="step-sub">
          {leg.etaFromObservation ? `Wait ${gameDuration(leg.waitMinutes)} (from the ETA you entered)` : `Wait about ${gameDuration(leg.waitMinutes)} (every ~${gameDuration(line.headwayMin)}, estimated)`}
        </div>
        <div class="eta-entry">
          <span aria-hidden="true">Stop sign says next arrival at</span>
          <TimePicker label="Stop sign says next arrival at" value={eta} onChange={setEta} size="sm" />
          <button
            type="button"
            class="btn btn-small"
            disabled={eta == null}
            onClick={() => {
              const m = eta;
              if (m == null) return;
              const rest = ui.get().etaOverrides.filter((o) => !(o.stopId === leg.boardStopId && o.lineId === leg.lineId));
              ui.set({ etaOverrides: [...rest, { stopId: leg.boardStopId, lineId: leg.lineId, etaMin: m }] });
              track('eta_override_used', { stop_id: leg.boardStopId, line_id: leg.lineId });
            }}
          >
            Use
          </button>
        </div>
        <button type="button" class="link-btn ride-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          Ride {leg.stopIds.length - 1} stop{leg.stopIds.length - 1 === 1 ? '' : 's'}, about {gameDuration(leg.rideMinutes)} ({realDuration(leg.rideMinutes)} real)
        </button>
        {open && (
          <ul class="ride-stops">
            {middle.map((id) => (
              <li key={id}>
                <Link view="stop" id={id}>
                  {stopById.get(id)!.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div class="step-title step-alight">
          <Link view="stop" id={alight.id}>
            Get off at {alight.name}
          </Link>
          {start != null && <span class="step-time">{clockTime(start + leg.minutes)}</span>}
        </div>
        <div class="step-sub">
          Fare {money(leg.fare)}
          {line.mode === 'mover' && ' (unconfirmed)'} - skip from your seat for about {money(leg.skipFare)} - <SourceTag source={line.source} />
        </div>
      </div>
    </li>
  );
}

/** Warn before a trip to an in-game place this rider cannot use yet. */
/** Say plainly when a travel mode is switched off: its lines vanish from the map and from trips. */
export function ModesOffNotice() {
  const modes = useStore(ui, (s) => s.modes);
  const off = MODE_CHIPS.filter((c) => c.modes.some((m) => modes[m] === false)).map((c) => c.label);
  if (!off.length) return null;
  const names = off.length === 1 ? off[0] : `${off.slice(0, -1).join(', ')} and ${off[off.length - 1]}`;
  return (
    <p class="notice notice-modes" role="status">
      <span>
        {names} {off.length === 1 ? 'is' : 'are'} off, so {off.length === 1 ? 'its lines are' : 'their lines are'} hidden and left out of trips.
      </span>
      <button
        type="button"
        class="link-btn"
        onClick={() => {
          const next = { ...ui.get().modes };
          for (const k of Object.keys(next) as Mode[]) next[k] = true;
          ui.set({ modes: next });
          track('modes_reset', { off: off.join(',') });
        }}
      >
        Turn {off.length === 1 ? 'it' : 'all'} on
      </button>
    </p>
  );
}

function ClosedNotice({ ep }: { ep: Endpoint | null }) {
  const chapter = useStore(ui, (s) => s.chapter);
  const edition = useStore(ui, (s) => s.edition);
  const place = ep?.kind === 'place' && ep.id ? placeById.get(ep.id) : undefined;
  if (!place || !isPoi(place)) return null;
  const closed = poiBadges(place, chapter, edition).filter((b) => b.dim);
  if (!closed.length) return null;
  return (
    <p class="notice notice-closed" role="status">
      {place.name}: {closed.map((b) => b.text).join(', ')}. It may be closed to you for now.
    </p>
  );
}
