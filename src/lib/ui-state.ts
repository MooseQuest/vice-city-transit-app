// SPDX-License-Identifier: MIT
import { getClock, type ClockState } from './clock';
import { load, save } from './storage';
import { createStore } from './store';
import { isChapter, type Chapter, type Edition } from './poi';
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
  /** how far into the story the rider is; null until they say */
  chapter: Chapter | null;
  edition: Edition | null;
  /** the first-visit story question was answered or skipped */
  storyAsked: boolean;
  /** draw the in-game places (shops, garages, jobs) on the map */
  showPois: boolean;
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
  chapter: (() => {
    const c = load<unknown>('chapter', null);
    return isChapter(c) ? c : null;
  })(),
  edition: (() => {
    const e = load<unknown>('edition', null);
    return e === 'standard' || e === 'ultimate' ? e : null;
  })(),
  storyAsked: load<unknown>('storyAsked', false) === true,
  showPois: load<unknown>('showPois', true) !== false,
});

ui.subscribe(() => {
  const s = ui.get();
  save('mapStyle', s.mapStyle);
  save('modes', s.modes);
  save('chapter', s.chapter);
  save('edition', s.edition);
  save('storyAsked', s.storyAsked);
  save('showPois', s.showPois);
});

export function requestFit(): void {
  ui.set((s) => ({ fitToken: s.fitToken + 1 }));
}
