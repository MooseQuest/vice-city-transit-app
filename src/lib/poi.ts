// SPDX-License-Identifier: MIT
// In-game places (shops, garages, jobs, activities) from the community maps,
// and how far into the story a rider has to be for each to be open.
import type { Place } from './types';

/** Story progress: Chapter 1 to 5, or 6 for "finished the story". */
export type Chapter = 1 | 2 | 3 | 4 | 5 | 6;
export const FINISHED: Chapter = 6;
export const CHAPTERS: Chapter[] = [1, 2, 3, 4, 5, 6];
export type Edition = 'standard' | 'ultimate';

export function chapterLabel(c: Chapter): string {
  return c === FINISHED ? 'Finished the story' : `Chapter ${c}`;
}

export function isChapter(v: unknown): v is Chapter {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 6;
}

export type PoiGroup = 'story' | 'shops' | 'activities' | 'jobs' | 'sights';

export const POI_GROUPS: { id: PoiGroup; label: string }[] = [
  { id: 'story', label: 'Story' },
  { id: 'shops', label: 'Shops and services' },
  { id: 'activities', label: 'Activities' },
  { id: 'jobs', label: 'Jobs and robberies' },
  { id: 'sights', label: 'Nightlife and sights' },
];

export interface PoiCategory {
  label: string;
  plural: string;
  group: PoiGroup;
  /** 24x24 stroke path */
  glyph: string;
  /** extra words people search for */
  keys?: string[];
}

export const POI_CATEGORIES: Record<string, PoiCategory> = {
  safehouse: { label: 'Safehouse', plural: 'Safehouses', group: 'story', glyph: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6', keys: ['home', 'save'] },
  garage: { label: 'Garage', plural: 'Garages', group: 'story', glyph: 'M3 10l9-6 9 6v10H3zM7 20v-7h10v7M7 16.5h10', keys: ['property', 'real estate', 'parking'] },
  mission: { label: 'Side mission', plural: 'Side missions', group: 'story', glyph: 'M6 21V4h11l-2 4 2 4H6', keys: ['stranger', 'mission'] },
  clothes: { label: 'Clothing store', plural: 'Clothing stores', group: 'shops', glyph: 'M8.5 4L3 7l2 4 3-1v10h8V10l3 1 2-4-5.5-3c-.8 1.6-2 2.4-3.5 2.4S9.3 5.6 8.5 4z', keys: ['clothes', 'outfit', 'shoes'] },
  guns: { label: 'Gun store', plural: 'Gun stores', group: 'shops', glyph: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', keys: ['ammu-nation', 'ammunation', 'weapons', 'ammo'] },
  modshop: { label: 'Mod shop', plural: 'Mod shops', group: 'shops', glyph: 'M15 4a5 5 0 0 0-4.6 7L4 17.4 6.6 20l6.4-6.4A5 5 0 0 0 20 9l-3 3-3-1-1-3z', keys: ['customs', 'tuning', 'upgrade'] },
  paynspray: { label: "Pay 'n' Spray", plural: "Pay 'n' Sprays", group: 'shops', glyph: 'M8 9h8v12H8zM10 9V6h4v3M17.5 4h.01M20 6h.01M20 3h.01', keys: ['pay n spray', 'respray', 'repair', 'paint'] },
  salon: { label: 'Hair salon', plural: 'Hair salons', group: 'shops', glyph: 'M6 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 8.5L20 18M8 15.5L20 6', keys: ['barber', 'haircut'] },
  tattoo: { label: 'Tattoo parlor', plural: 'Tattoo parlors', group: 'shops', glyph: 'M4 20l4-1L19 8a2.1 2.1 0 0 0-3-3L5 16zM14 7l3 3', keys: ['tattoo', 'ink'] },
  gym: { label: 'Gym', plural: 'Gyms', group: 'activities', glyph: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12', keys: ['fitness', 'workout'] },
  range: { label: 'Shooting range', plural: 'Shooting ranges', group: 'activities', glyph: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 12h.01', keys: ['range', 'shooting'] },
  race: { label: 'Race', plural: 'Races', group: 'activities', glyph: 'M5 21V4M5 4h13v9H5M9.3 4v9M13.6 4v9M5 8.5h13', keys: ['street race', 'hit n run'] },
  golf: { label: 'Golf', plural: 'Golf', group: 'activities', glyph: 'M9 20V3l8 4-8 4M5 20h10', keys: ['mini golf'] },
  pool: { label: 'Pool table', plural: 'Pool tables', group: 'activities', glyph: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM12 11.5a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z', keys: ['billiards', 'pool'] },
  arcade: { label: 'Arcade games', plural: 'Arcade games', group: 'activities', glyph: 'M12 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 9v6M5 15h14v5H5z', keys: ['arcade', 'video game'] },
  bank: { label: 'Bank', plural: 'Banks', group: 'jobs', glyph: 'M3 9l9-5 9 5M5 9v9M9.7 9v9M14.3 9v9M19 9v9M3 20h18', keys: ['robbery', 'heist', 'fleeca', 'lombank'] },
  loans: { label: 'Payday loans', plural: 'Payday loan stores', group: 'jobs', glyph: 'M16 7c-1-1.4-2.4-2-4-2-2.2 0-4 1.2-4 3s1.8 2.6 4 3 4 1.2 4 3-1.8 3-4 3c-1.6 0-3-.6-4-2M12 3v18', keys: ['payday', 'robbery'] },
  jewels: { label: "Smash 'n' Grab", plural: "Smash 'n' Grab stores", group: 'jobs', glyph: 'M6.5 4h11L21 9l-9 11L3 9zM3 9h18M9.5 4L12 20M14.5 4L12 20', keys: ['smash n grab', 'jewelry', 'jewellery', 'pawn', 'robbery'] },
  fence: { label: 'Fence', plural: 'Fences', group: 'jobs', glyph: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', keys: ['sell', 'stolen', 'pawn'] },
  gang: { label: 'Gang hideout', plural: 'Gang hideouts', group: 'jobs', glyph: 'M3 12c3-4.5 15-4.5 18 0-3 4.5-15 4.5-18 0zM8.5 12h.01M15.5 12h.01', keys: ['gang operation', 'drug', 'raid', 'stash'] },
  nightclub: { label: 'Nightclub', plural: 'Nightclubs', group: 'sights', glyph: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', keys: ['club', 'dance'] },
  stripclub: { label: 'Strip club', plural: 'Strip clubs', group: 'sights', glyph: 'M6 4h12l-6 8zM12 12v7M8 20h8', keys: ['club'] },
  landmark: { label: 'Landmark', plural: 'Landmarks', group: 'sights', glyph: 'M12 3l2.6 5.6L20 9.3l-4 4 1 5.7L12 16.4 7 19l1-5.7-4-4 5.4-.7z', keys: ['sight', 'tower', 'bridge'] },
};

/** An in-game place from the community maps (curated places have no source). */
export function isPoi(p: Place): boolean {
  return !!p.src && Object.hasOwn(POI_CATEGORIES, p.category);
}

export function poiCategory(p: Place): PoiCategory | undefined {
  return Object.hasOwn(POI_CATEGORIES, p.category) ? POI_CATEGORIES[p.category] : undefined;
}

export interface PoiBadge {
  text: string;
  title: string;
  /** closed for this rider: drawn faded on the map */
  dim: boolean;
}

/**
 * What to tell this rider about a place: when it opens, whether it closes, and
 * whether it needs the Ultimate Edition. Unknown progress shows the badges
 * without fading anything.
 */
export function poiBadges(p: Place, chapter: Chapter | null, edition: Edition | null): PoiBadge[] {
  const out: PoiBadge[] = [];
  if (p.edition === 'ultimate' && edition !== 'ultimate') {
    out.push({ text: 'Ultimate Edition', title: 'Only open with the Ultimate Edition', dim: edition === 'standard' });
  }
  const from = p.chapter ?? 1;
  if (p.until != null) {
    const inRange = chapter != null && chapter >= from && chapter <= p.until;
    if (!inRange) {
      const text = from === p.until ? `Chapter ${from} only` : `Chapters ${from} to ${p.until}`;
      out.push({ text, title: `Used during ${text.toLowerCase()} of the story`, dim: chapter != null });
    }
  } else if (from > 1 && (chapter == null || chapter < from)) {
    out.push({ text: `From Chapter ${from}`, title: `Opens in Chapter ${from} of the story`, dim: chapter != null });
  }
  return out;
}

export function poiClosed(p: Place, chapter: Chapter | null, edition: Edition | null): boolean {
  return poiBadges(p, chapter, edition).some((b) => b.dim);
}
