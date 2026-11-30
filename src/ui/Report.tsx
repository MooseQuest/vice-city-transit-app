// SPDX-License-Identifier: MIT
import { useMemo, useState } from 'preact/hooks';
import { SUPPORT_EMAIL } from '../config';
import { analyticsActive, track } from '../lib/analytics';
import { nowGameMin } from '../lib/clock';
import { clockTime, parseClock } from '../lib/format';
import { lineById, stopById } from '../lib/net';
import { addObservation, deleteObservation, githubIssueUrl, listObservations, mailtoUrl, observationsCsv, type Observation } from '../lib/observations';
import type { Route } from '../lib/route';
import { useStore } from '../lib/store';
import type { Endpoint } from '../lib/types';
import { ui } from '../lib/ui-state';
import { Icon, LineBadge, PanelHeader } from './common';
import { SearchBox } from './SearchBox';

export function Report({ route }: { route: Route }) {
  const clock = useStore(ui, (s) => s.clock);
  const initialStop = route.params.get('stop');
  const nameMode = route.params.get('kind') === 'name';
  const [stopEp, setStopEp] = useState<Endpoint | null>(() => {
    const s = initialStop ? stopById.get(initialStop) : undefined;
    return s ? { kind: 'stop', id: s.id, name: s.name, pos: s.pos, stopId: s.id } : null;
  });
  const stop = stopEp?.stopId ? stopById.get(stopEp.stopId) : undefined;
  const [lineId, setLineId] = useState(route.params.get('line') || '');
  const now = nowGameMin(clock);
  const [seen, setSeen] = useState(now != null ? clockTime(now) : '');
  const [eta, setEta] = useState('');
  const [arrived, setArrived] = useState('');
  const [platform, setPlatform] = useState<'' | Observation['platform']>('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Observation | null>(null);
  const [list, setList] = useState(listObservations);
  const lines = useMemo(() => (stop ? stop.lines.map((id) => lineById.get(id)!).filter(Boolean) : []), [stop?.id]);
  const effectiveLine = lines.some((l) => l.id === lineId) ? lineId : lines.length === 1 ? lines[0].id : '';

  if (nameMode && stop) {
    const subject = encodeURIComponent(`[VCT] Stop name: ${stop.name} (${stop.id})`);
    const body = encodeURIComponent(`Stop id: ${stop.id}\nCurrent name in VCT: ${stop.name}\nReal in-game name: \nLines seen at this stop: ${stop.lines.join(', ')}\n`);
    return (
      <div class="report">
        <PanelHeader title="Fix a stop name" />
        <p>
          You are suggesting a name for <strong>{stop.name}</strong>. In game, look at the stop sign or the route pop-up and send us the exact name.
        </p>
        <div class="detail-actions">
          <a class="btn" href={`mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`} onClick={() => track('stop_name_suggested', { stop_id: stop.id, via: 'email' })}>
            <Icon name="mail" /> Email the name
          </a>
          <a class="btn btn-ghost" href={`https://github.com/MooseQuest/vice-city-transit-app/issues/new?template=data-correction.yml&title=${subject}`} target="_blank" rel="noopener noreferrer">
            Open a GitHub issue
          </a>
        </div>
      </div>
    );
  }

  const submit = (e: Event) => {
    e.preventDefault();
    setError('');
    const seenMin = parseClock(seen), etaMin = parseClock(eta);
    const arrivedMin = arrived ? parseClock(arrived) : undefined;
    if (!stop) return setError('Choose the stop you are standing at.');
    if (!effectiveLine) return setError('Choose which line the ETA is for.');
    if (seenMin == null) return setError('Enter the in-game time on your HUD as HH:MM.');
    if (etaMin == null) return setError('Enter the ETA the game showed as HH:MM, for example 14:10.');
    if (arrived && arrivedMin == null) return setError('Arrival time must be HH:MM, or leave it empty.');
    const o = addObservation({ stopId: stop.id, lineId: effectiveLine, observedMin: seenMin, etaMin, arrivedMin: arrivedMin ?? undefined, platform: platform || undefined, notes: notes.trim() || undefined });
    setSaved(o);
    setList(listObservations());
    setEta('');
    setArrived('');
    setNotes('');
  };

  const download = () => {
    const blob = new Blob([observationsCsv(list)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'vct-eta-observations.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    track('observations_exported', { count: list.length });
  };

  return (
    <div class="report">
      <PanelHeader title="Report a bus ETA" />
      <p class="lead">
        There is no official timetable. When you stand at a stop in game, the pop-up says something like "The next bus is estimated to arrive at 14:10". Log it here and we will turn reports into real frequencies.
      </p>
      <form class="form" onSubmit={submit} noValidate>
        <div class="field">
          <span class="field-label">Stop</span>
          <SearchBox id="report-stop" label="Stop" placeholder="Search stops" value={stopEp} types={['stop']} onPick={(ep) => setStopEp(ep)} />
        </div>
        {stop && (
          <fieldset class="field">
            <legend class="field-label">Line</legend>
            <div class="chips">
              {lines.map((l) => (
                <label key={l.id} class={`chip chip-radio${effectiveLine === l.id ? ' is-on' : ''}`}>
                  <input type="radio" name="line" value={l.id} checked={effectiveLine === l.id} onChange={() => setLineId(l.id)} />
                  <LineBadge line={l} size="sm" /> {l.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div class="field-row">
          <label class="field">
            <span class="field-label">Game time now</span>
            <input inputMode="numeric" placeholder="13:52" maxLength={5} value={seen} onInput={(e) => setSeen((e.target as HTMLInputElement).value)} />
          </label>
          <label class="field">
            <span class="field-label">ETA shown</span>
            <input inputMode="numeric" placeholder="14:10" maxLength={5} value={eta} onInput={(e) => setEta((e.target as HTMLInputElement).value)} />
          </label>
        </div>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Actually arrived (optional)</span>
            <input inputMode="numeric" placeholder="14:16" maxLength={5} value={arrived} onInput={(e) => setArrived((e.target as HTMLInputElement).value)} />
          </label>
          <label class="field">
            <span class="field-label">Platform (optional)</span>
            <select value={platform} onChange={(e) => setPlatform((e.target as HTMLSelectElement).value as Observation['platform'])}>
              <option value="">Choose</option>
              <option value="ps5">PlayStation 5</option>
              <option value="xbox">Xbox Series X|S</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Notes (optional, no personal info)</span>
          <input maxLength={280} placeholder="Raining, bus was late, stop sign reads ..." value={notes} onInput={(e) => setNotes((e.target as HTMLInputElement).value)} />
        </label>
        {error && (
          <p class="form-error" role="alert">
            {error}
          </p>
        )}
        <button class="btn btn-primary" type="submit">
          Save report
        </button>
        {saved && (
          <p class="form-ok" role="status">
            Saved. {analyticsActive() ? 'It was also sent anonymously to help estimate frequencies.' : 'Anonymous sharing is off, so use the buttons below to send it to us.'}
          </p>
        )}
      </form>
      {list.length > 0 && (
        <section>
          <h3 class="group-title">Your reports ({list.length})</h3>
          <ul class="obs-list">
            {list.slice(0, 20).map((o) => (
              <li key={o.id}>
                <span>
                  <strong>{lineById.get(o.lineId)?.short || o.lineId}</strong> at {stopById.get(o.stopId)?.name || o.stopId}: seen {clockTime(o.observedMin)}, ETA {clockTime(o.etaMin)}
                  {o.arrivedMin != null && `, arrived ${clockTime(o.arrivedMin)}`}
                </span>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Delete report"
                  onClick={() => {
                    deleteObservation(o.id);
                    setList(listObservations());
                  }}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
          <div class="detail-actions">
            <a class="btn" href={githubIssueUrl(list.slice(0, 25))} target="_blank" rel="noopener noreferrer" onClick={() => track('observations_shared', { via: 'github', count: list.length })}>
              Send on GitHub
            </a>
            <a class="btn btn-ghost" href={mailtoUrl(list.slice(0, 25))} onClick={() => track('observations_shared', { via: 'email', count: list.length })}>
              <Icon name="mail" /> Email
            </a>
            <button type="button" class="btn btn-ghost" onClick={download}>
              <Icon name="download" /> CSV
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
