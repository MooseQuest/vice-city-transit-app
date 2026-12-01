// SPDX-License-Identifier: MIT
import { getClock, type ClockState } from './clock';
import { load, save } from './storage';
import { createStore } from './store';
import type { Endpoint, Itinerary, Mode } from './types';

export type MapStyle = 'maps' | 'poster' | 'dark';
export type SheetSize = 'peek' | 'half' | 'full';
export type PickTarget = 'from' | 'to' | null;

export interface UiState {
  from: Endpoint | null;
  to: Endpoint | null;
  results: Itinerary[];
  selected: number | null;
  highlightLine: string | null;
  highlightDir: 0 | 1;
  focusStop: string | null;
  focusPlace: string | null;
  pick: PickTarget;
  mapStyle: MapStyle;
  modes: Record<Mode, boolean>;
  clock: ClockState | null;
  etaOverrides: { stopId: string; lineId: string; etaMin: number }[];
  /** the directions list is open: draw every option on the map, `selected` is the one previewed */
  optionsOnMap: boolean;
  /** phone bottom sheet: a sliver, half the map, or nearly full screen */
  sheet: SheetSize;
  /** bumps to ask the map to fit the current selection */
  fitToken: number;
}

const prefersDark = (() => {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
})();

export const ui = createStore<UiState>({
  from: null,
  to: null,
  results: [],
  selected: null,
  highlightLine: null,
  highlightDir: 0,
  focusStop: null,
  focusPlace: null,
  pick: null,
  mapStyle: load<MapStyle>('mapStyle', prefersDark ? 'dark' : 'maps'),
  modes: load('modes', { bus: true, metro: true, mover: true, ferry: true, rail: true, regional: true }),
  clock: getClock(),
  etaOverrides: [],
  optionsOnMap: false,
  sheet: 'half',
  fitToken: 0,
});

ui.subscribe(() => {
  const s = ui.get();
  save('mapStyle', s.mapStyle);
  save('modes', s.modes);
});

export function requestFit(): void {
  ui.set((s) => ({ fitToken: s.fitToken + 1 }));
}
