// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'preact/hooks';
import { analyticsOptedOut, privacySignal, setAnalyticsOptOut, track } from '../lib/analytics';
import { clearClock, DEFAULT_SECONDS_PER_MINUTE, nowGameMin, setClock } from '../lib/clock';
import { clockTime, parseClock } from '../lib/format';
import type { Route } from '../lib/route';
import { useStore } from '../lib/store';
import { ui, type MapStyle } from '../lib/ui-state';
import { Link, PanelHeader } from './common';

export function Settings({ route }: { route: Route }) {
  const clock = useStore(ui, (s) => s.clock);
  const style = useStore(ui, (s) => s.mapStyle);
  const now = nowGameMin(clock);
  const [time, setTime] = useState(now != null ? clockTime(now) : '');
  const [speed, setSpeed] = useState(String(clock?.secondsPerMinute ?? DEFAULT_SECONDS_PER_MINUTE));
  const [err, setErr] = useState('');
  const [optOut, setOptOut] = useState(analyticsOptedOut());
  const timeRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (route.params.get('focus') === 'clock') timeRef.current?.focus();
  }, []);
  const saveClock = (e: Event) => {
    e.preventDefault();
    const m = parseClock(time);
    const sp = Number(speed);
    if (m == null) return setErr('Use the 24-hour time from your HUD, like 14:05.');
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
        <p class="fineprint">VCT cannot see your game. Type the time on your HUD and we keep it ticking at game speed so trip times show real arrival clock times.</p>
        <form class="form" onSubmit={saveClock}>
          <div class="field-row">
            <label class="field">
              <span class="field-label">Time on your HUD</span>
              <input ref={timeRef} inputMode="numeric" placeholder="14:05" maxLength={5} value={time} onInput={(e) => setTime((e.target as HTMLInputElement).value)} />
            </label>
            <label class="field">
              <span class="field-label">Real seconds per game minute</span>
              <input inputMode="decimal" maxLength={4} value={speed} onInput={(e) => setSpeed((e.target as HTMLInputElement).value)} />
            </label>
          </div>
          {err && <p class="form-error" role="alert">{err}</p>}
          <div class="detail-actions">
            <button class="btn btn-primary" type="submit">Set clock</button>
            {clock && (
              <button type="button" class="btn btn-ghost" onClick={() => { clearClock(); ui.set({ clock: null }); setTime(''); }}>
                Clear
              </button>
            )}
          </div>
          {now != null && <p class="form-ok">Game clock is running: {clockTime(now)}.</p>}
        </form>
      </section>
      <section>
        <h3 class="group-title">Map style</h3>
        <div class="seg" role="radiogroup" aria-label="Map style">
          {([['maps', 'Standard'], ['poster', 'In-game poster'], ['dark', 'Night']] as [MapStyle, string][]).map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={style === k} class={`seg-btn${style === k ? ' is-on' : ''}`} onClick={() => { ui.set({ mapStyle: k }); track('map_style_changed', { style: k }); }}>
              {label}
            </button>
          ))}
        </div>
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
          <span>Share anonymous usage statistics</span>
        </label>
        <p class="fineprint">
          {privacySignal() ? 'Your browser sends Do Not Track or Global Privacy Control, so analytics are off. ' : ''}
          No accounts, no ads, no cookies. <Link view="privacy">Read the privacy notice</Link>.
        </p>
      </section>
    </div>
  );
}
