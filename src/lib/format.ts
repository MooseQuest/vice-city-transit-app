// SPDX-License-Identifier: MIT
import { REAL_SECONDS_PER_GAME_MINUTE } from './planner';

/** "14:05" from minutes after midnight (wraps at 24 h). */
export function clockTime(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** "2 h 05 min" style duration for in-game minutes. */
export function gameDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')} min` : `${h} h`;
}

/** Real (wall clock) play time for in-game minutes. */
export function realDuration(gameMin: number): string {
  const s = Math.round(gameMin * REAL_SECONDS_PER_GAME_MINUTE);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) {
    const r = s % 60;
    return r >= 30 && m < 10 ? `${m} min ${r} s` : `${Math.round(s / 60)} min`;
  }
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function distance(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}

export function money(n: number): string {
  return `$${n.toFixed(0)}`;
}

export function parseClock(s: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}
