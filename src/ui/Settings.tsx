// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'preact/hooks';
import { analyticsOptedOut, privacySignal, setAnalyticsOptOut, track } from '../lib/analytics';
import { clearClock, DEFAULT_SECONDS_PER_MINUTE, nowGameMin, setClock } from '../lib/clock';
import { clockTime } from '../lib/format';
import type { Route } from '../lib/route';
import { useStore } from '../lib/store';
import { HOLIDAYS } from '../lib/holiday';
import { MAP_STYLES, refreshHoliday, ui } from '../lib/ui-state';
import { Link, PanelHeader } from './common';
import { TimePicker } from './TimePicker';
import { StoryControls } from './Story';

export function Settings({ route }: { route: Route }) {
  const clock = useStore(ui, (s) => s.clock);
  const style = useStore(ui, (s) => s.mapStyle);
  const showPois = useStore(ui, (s) => s.showPois);
  const holidays = useStore(ui, (s) => s.holidays);
  const holiday = useStore(ui, (s) => s.holiday);
  const storyRef = useRef<HTMLHeadingElement>(null);
  const holidayRef = useRef<HTMLLabelElement>(null);
  const now = nowGameMin(clock);
  const [time, setTime] = useState<number | null>(now != null ? Math.round(now) % 1440 : null);
  const [speed, setSpeed] = useState(String(clock?.secondsPerMinute ?? DEFAULT_SECONDS_PER_MINUTE));
  const [err, setErr] = useState('');
  const [optOut, setOptOut] = useState(analyticsOptedOut());
  const timeRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (route.params.get('focus') === 'clock') timeRef.current?.focus();
    if (route.params.get('focus') === 'story') storyRef.current?.scrollIntoView({ block: 'start' });
    if (route.params.get('focus') === 'holidays') holidayRef.current?.scrollIntoView({ block: 'center' });
  }, []);
  const saveClock = (e: Event) => {
    e.preventDefault();
    const m = time;
    const sp = Number(speed);
    if (m == null) return setErr('Pick the hour and minute shown on your HUD.');
    if (!(sp >= 1 && sp <= 60)) return setErr('Seconds per in-game minute should be between 1 and 60.');
    setErr('');
    ui.set({ clock: setClock(m, sp) });
    track('clock_set', { seconds_per_minute: sp, had_trip: ui.get().results.length > 0, first_time: !clock });
  };
  return (
    <div class="settings">
      <PanelHeader title="Settings" />
      <section>
        <h3 class="group-title">In-game clock</h3>
        <p class="fineprint">VCT cannot see your game. Pick the time on your HUD and we keep it ticking at game speed so trip times show real arrival clock times.</p>
        <form class="form" onSubmit={saveClock}>
          <fieldset class="field">
            <legend class="field-label">Time on your HUD (24-hour)</legend>
            <TimePicker label="Time on your HUD" value={time} onChange={setTime} hourRef={timeRef} />
          </fieldset>
          <label class="field field-short">
            <span class="field-label">Real seconds per game minute</span>
            <input inputMode="decimal" maxLength={4} value={speed} onInput={(e) => setSpeed((e.target as HTMLInputElement).value)} />
          </label>
          {err && <p class="form-error" role="alert">{err}</p>}
          <div class="detail-actions">
            <button class="btn btn-primary" type="submit">Set clock</button>
            {clock && (
              <button type="button" class="btn btn-ghost" onClick={() => { clearClock(); ui.set({ clock: null }); setTime(null); }}>
                Clear
              </button>
            )}
          </div>
          {now != null && <p class="form-ok">Game clock is running: {clockTime(now)}.</p>}
        </form>
      </section>
      <section>
        <h3 class="group-title" id="story" ref={storyRef}>
          Story progress
        </h3>
        <p class="fineprint">Shops, garages and jobs open as the story goes on. VCT fades the in-game places you cannot use yet and marks the ones that need the Ultimate Edition.</p>
        <StoryControls via="settings" />
        <label class="toggle">
          <input
            type="checkbox"
            checked={showPois}
            onChange={(e) => {
              const on = (e.target as HTMLInputElement).checked;
              ui.set({ showPois: on });
              track('pois_toggled', { on, via: 'settings' });
            }}
          />
          <span>Show in-game places on the map</span>
        </label>
      </section>
      <section>
        <h3 class="group-title">Map style</h3>
        <div class="style-grid" role="radiogroup" aria-label="Map style">
          {MAP_STYLES.map(({ id, label }) => (
            <button key={id} type="button" role="radio" aria-checked={style === id} class={`style-opt${style === id ? ' is-on' : ''}`} onClick={() => { ui.set({ mapStyle: id }); track('map_style_changed', { style: id }); }}>
              <span class={`style-swatch sw-${id}`} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {style === 'game' && <p class="fineprint">Game map is our own take on a video game pause map: textured ground, sandy coasts, deep water and bold district names. It is not taken from the game.</p>}
        {style === 'official' && <p class="fineprint">The official Leonida map, as Rockstar Games released it. The map and its labels are Rockstar's; the lines, stops and places on it are ours.</p>}
        <label class="toggle" ref={holidayRef}>
          <input
            type="checkbox"
            checked={holidays}
            onChange={(e) => {
              const on = (e.target as HTMLInputElement).checked;
              ui.set({ holidays: on });
              refreshHoliday();
              track('holidays_toggled', { on });
            }}
          />
          <span>Holiday themes</span>
        </label>
        <p class="fineprint">
          {holiday ? `Now showing: ${HOLIDAYS[holiday].name}. ` : ''}
          The water and the top bar dress up for New Year's, Valentine's Day, St. Patrick's Day, the Fourth of July, Halloween, Thanksgiving and the winter holidays, going by your device's date.
        </p>
      </section>
      <section>
        <h3 class="group-title">Privacy</h3>
        <label class="toggle">
          <input
            type="checkbox"
            checked={!optOut && !privacySignal()}
            disabled={privacySignal()}
            onChange={(e) => {
              const on = (e.target as HTMLInputElement).checked;
              setOptOut(!on);
              setAnalyticsOptOut(!on);
            }}
          />
          <span>Share anonymous usage statistics and error reports</span>
        </label>
        <p class="fineprint">
          {privacySignal() ? 'Your browser sends Do Not Track or Global Privacy Control, so analytics and error reports are off. ' : ''}
          No accounts, no ads, no cookies. <Link view="privacy">Read the privacy notice</Link>.
        </p>
      </section>
    </div>
  );
}
