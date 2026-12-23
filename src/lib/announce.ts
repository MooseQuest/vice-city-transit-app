// SPDX-License-Identifier: MIT
// A short "what's new" card on the home screen, shown for a fixed run of days.

export interface Announcement {
  /** names the card in storage and analytics; a new card needs a new id */
  id: string;
  /** first and last day it shows, inclusive, by the device's local date (YYYY-MM-DD) */
  first: string;
  last: string;
}

/** In-game places and holiday themes (1.1.0): five days, December 23 to 27, 2026. */
export const ANNOUNCEMENT: Announcement = { id: 'places-holidays', first: '2026-12-23', last: '2026-12-27' };

/** The device's local date as YYYY-MM-DD. */
export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function announcementLive(a: Announcement, now: Date): boolean {
  const day = localDay(now);
  return day >= a.first && day <= a.last;
}
