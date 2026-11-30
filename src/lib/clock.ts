// SPDX-License-Identifier: MIT
// In-game clock. We cannot read the game, so the rider types the time shown on
// their HUD and we advance it at the game's speed (6 real seconds per in-game
// minute by default, configurable because it is community-measured).
import { load, remove, save } from './storage';

export interface ClockState {
  /** In-game minutes after midnight at `setAt`. */
  gameMin: number;
  /** Real epoch ms when the clock was set. */
  setAt: number;
  /** Real seconds per in-game minute. */
  secondsPerMinute: number;
}

const KEY = 'clock';
export const DEFAULT_SECONDS_PER_MINUTE = 6;

export function getClock(): ClockState | null {
  const c = load<ClockState | null>(KEY, null);
  if (!c || typeof c.gameMin !== 'number' || typeof c.setAt !== 'number') return null;
  // a clock older than 12 real hours is stale (the game has surely been closed)
  if (Date.now() - c.setAt > 12 * 3600 * 1000) return null;
  return c;
}

export function setClock(gameMin: number, secondsPerMinute = DEFAULT_SECONDS_PER_MINUTE): ClockState {
  const c = { gameMin, setAt: Date.now(), secondsPerMinute };
  save(KEY, c);
  return c;
}

export function clearClock(): void {
  remove(KEY);
}

export function nowGameMin(c: ClockState | null, at = Date.now()): number | null {
  if (!c) return null;
  const elapsedMin = (at - c.setAt) / 1000 / (c.secondsPerMinute || DEFAULT_SECONDS_PER_MINUTE);
  return (((c.gameMin + elapsedMin) % 1440) + 1440) % 1440;
}
