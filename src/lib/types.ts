// SPDX-License-Identifier: MIT
export type Pt = [number, number];
export type Mode = 'bus' | 'metro' | 'mover' | 'ferry' | 'rail' | 'regional';

export interface Line {
  id: string;
  short: string;
  mode: Mode;
  name: string;
  termini: [string, string];
  color: string;
  textColor: string;
  loop: boolean;
  source: 'poster' | 'community' | string;
  notes?: string;
  connections?: string[];
  reportedLengthKm?: number;
  headwayMin: number;
  speedKmh: number;
  dwellSec: number;
  fare: number;
  path: Pt[];
  /** beyond the poster: from where the traced path ends, straight through the off-map stations (drawn dashed) */
  offPath?: Pt[];
  /** the legs of offPath, one from each stop beyond Vice City to the next */
  offLegs?: Pt[][];
  stopIds: string[];
  stopDist: (number | null)[];
  segmentMinutes?: (number | null)[];
  loopBackMinutes?: number;
  slot: number;
}

export interface Stop {
  id: string;
  name: string;
  nameSource: 'community' | 'generated' | string;
  pos: Pt | null;
  kind: 'bus' | 'station' | 'ferry';
  lines: string[];
  modes: Mode[];
  district?: string;
  offmap?: boolean;
  /** an off-map stop placed at its town, with no stop of its own in the community data */
  posApprox?: boolean;
  region?: string;
  town?: string;
  timepoint?: boolean;
  verified: boolean;
}

export interface District {
  id: string;
  name: string;
  label?: string;
  at: Pt;
  island?: boolean;
  /** a town elsewhere in Leonida, beyond the Vice City poster */
  town?: boolean;
  county?: string;
}

export interface Place {
  id: string;
  name: string;
  category: string;
  at: Pt;
  district: string;
  approx?: boolean;
  description?: string;
  aka?: string[];
  /** in-game places from the community maps (see data/pois/): earliest story chapter it is open in */
  chapter?: number;
  /** last chapter it is used in (safehouses) */
  until?: number;
  edition?: 'ultimate';
  /** dataset the in-game place came from; curated places have none */
  src?: 'ogm' | 'gtadb';
}

export interface WaterPoly {
  outer: Pt[];
  holes: Pt[][];
}

export interface Network {
  schema: number;
  scaleMetersPerUnit: number;
  gameSecondsPerRealSecond: number;
  bounds: [Pt, Pt];
  modes: Record<Mode, { headwayMin: number; speedKmh: number; dwellSec: number; fare: number }>;
  lines: Line[];
  stops: Stop[];
  districts: District[];
  places: Place[];
  basemap: {
    /**
     * The traced official Leonida map, served from public/basemap/: coarse.json
     * (the whole state, simplified) and t/<tile>.json (full detail, `tile` units
     * square, from zoom `fromZoom`). `version` changes whenever they do.
     */
    official: { version: string; tile: number; tiles: string[]; fromZoom: number };
    /** deeper water, band 1 farther out than band 2's edge; even-odd rings */
    depth: { level: number; rings: Pt[][] }[];
    /** where the surf breaks off the sandy coast that faces open water */
    beaches: { surf: Pt[] }[];
    /** road and bridge names, set along the road */
    names: { name: string; kind: string; at: Pt; angle: number }[];
    waterNames: { name: string; kind: string; at: Pt }[];
    parks: { name: string; at: Pt }[];
    marinas: { name: string; at: Pt }[];
    lifeguards: Pt[];
  };
  /** where a rider can walk: run-length rows of `cell`-unit cells from (x0, y0) */
  walkGrid: { cell: number; x0: number; y0: number; w: number; h: number; rows: string[] };
  /** Leonida: how far the map pans, Vice City's outline (the area the poster shows), county names and named natural features */
  region: { bounds: [Pt, Pt]; viceCity: Pt[]; counties: { name: string; at: Pt }[]; nature: { name: string; kind: string; at: Pt }[] };
}

/** Where a trip starts or ends. */
export interface Endpoint {
  kind: 'place' | 'stop' | 'district' | 'point';
  id?: string;
  name: string;
  pos: Pt | null;
  stopId?: string;
}

export interface WalkLeg {
  kind: 'walk';
  from: Endpoint;
  to: Endpoint;
  distanceM: number;
  minutes: number;
  path: Pt[];
}

export interface RideLeg {
  kind: 'ride';
  lineId: string;
  dir: 0 | 1;
  toward: string;
  from: Endpoint;
  to: Endpoint;
  boardStopId: string;
  alightStopId: string;
  stopIds: string[];
  waitMinutes: number;
  rideMinutes: number;
  minutes: number;
  distanceM: number;
  fare: number;
  skipFare: number;
  path: Pt[];
  etaFromObservation?: boolean;
}

export type Leg = WalkLeg | RideLeg;

export interface Itinerary {
  id: string;
  legs: Leg[];
  minutes: number;
  realSeconds: number;
  walkM: number;
  transfers: number;
  fare: number;
  skipFare: number;
  departMin?: number;
  arriveMin?: number;
  label?: string;
  lineIds: string[];
}

export interface PlanOptions {
  /** Current in-game time in minutes after midnight, if known. */
  departMin?: number;
  modes?: Partial<Record<Mode, boolean>>;
  /** Max walk to/from transit, meters. */
  maxWalkM?: number;
  /** Observed "next bus" ETA (in-game minutes after midnight) at a stop for a line. */
  etaOverrides?: { stopId: string; lineId: string; etaMin: number }[];
  maxResults?: number;
}
