// SPDX-License-Identifier: MIT
// Rider-reported "next bus" ETAs. There are no official timetables, so every
// observation helps estimate real headways. Reports are kept on the device,
// sent anonymously to analytics (if enabled), and can be filed publicly on
// GitHub or by email.
import { REPO_URL, SUPPORT_EMAIL } from '../config';
import { track } from './analytics';
import { clockTime } from './format';
import { lineById, stopById } from './net';
import { load, save } from './storage';

export interface Observation {
  id: string;
  stopId: string;
  lineId: string;
  /** in-game time when the ETA was read, minutes after midnight */
  observedMin: number;
  /** in-game ETA shown by the game, minutes after midnight */
  etaMin: number;
  /** optional in-game time the vehicle actually arrived */
  arrivedMin?: number;
  platform?: 'ps5' | 'xbox' | 'other';
  notes?: string;
  createdAt: number;
}

const KEY = 'observations';

export function listObservations(): Observation[] {
  return load<Observation[]>(KEY, []);
}

export function addObservation(o: Omit<Observation, 'id' | 'createdAt'>): Observation {
  const obs: Observation = { ...o, notes: o.notes?.slice(0, 280), id: Math.random().toString(36).slice(2, 10), createdAt: Date.now() };
  const all = [obs, ...listObservations()].slice(0, 500);
  save(KEY, all);
  track('eta_observation', {
    stop_id: o.stopId,
    stop_name: stopById.get(o.stopId)?.name,
    line_id: o.lineId,
    observed_min: o.observedMin,
    eta_min: o.etaMin,
    wait_min: ((o.etaMin - o.observedMin) % 1440 + 1440) % 1440,
    arrived_min: o.arrivedMin,
    platform: o.platform,
  });
  return obs;
}

export function deleteObservation(id: string): void {
  save(KEY, listObservations().filter((o) => o.id !== id));
}

export function observationsCsv(list = listObservations()): string {
  const head = 'stop_id,stop_name,line_id,observed_game_time,eta_game_time,arrived_game_time,platform,notes,recorded_at_utc';
  const rows = list.map((o) =>
    [
      o.stopId,
      stopById.get(o.stopId)?.name || '',
      o.lineId,
      clockTime(o.observedMin),
      clockTime(o.etaMin),
      o.arrivedMin != null ? clockTime(o.arrivedMin) : '',
      o.platform || '',
      o.notes || '',
      new Date(o.createdAt).toISOString(),
    ]
      .map(csvCell)
      .join(','),
  );
  return [head, ...rows].join('\n');
}

function body(list: Observation[]): string {
  const lines = list.map(
    (o) =>
      `- ${lineById.get(o.lineId)?.short || o.lineId} at ${stopById.get(o.stopId)?.name || o.stopId} (${o.stopId}): seen ${clockTime(o.observedMin)}, ETA ${clockTime(o.etaMin)}${o.arrivedMin != null ? `, arrived ${clockTime(o.arrivedMin)}` : ''}${o.platform ? `, ${o.platform}` : ''}${o.notes ? ` - ${o.notes}` : ''}`,
  );
  return `In-game ETA observations from VCT:\n\n${lines.join('\n')}\n`;
}

export function githubIssueUrl(list: Observation[]): string {
  const q = new URLSearchParams({ title: `ETA observations (${list.length})`, labels: 'data: eta-observation', body: body(list) });
  return `${REPO_URL}/issues/new?${q.toString()}`;
}

export function mailtoUrl(list: Observation[]): string {
  const q = new URLSearchParams({ subject: `[VCT] ETA observations (${list.length})`, body: body(list) });
  return `mailto:${SUPPORT_EMAIL}?${q.toString().replace(/\+/g, '%20')}`;
}

/**
 * One CSV cell: always quoted, and a leading = + - @ tab or carriage return
 * gets an apostrophe so a spreadsheet shows the text instead of running it
 * as a formula (CSV injection).
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
