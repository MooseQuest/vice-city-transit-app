// SPDX-License-Identifier: MIT
// Holiday themes for the map and the top bar, picked from the rider's own calendar.
// Pure date logic: nothing here touches the page.

export type Holiday = 'new-year' | 'valentines' | 'st-patricks' | 'independence' | 'halloween' | 'thanksgiving' | 'winter';

export const HOLIDAYS: Record<Holiday, { name: string; when: string }> = {
  'new-year': { name: "New Year's", when: 'December 31 to January 1' },
  valentines: { name: "Valentine's Day", when: 'February 13 to 14' },
  'st-patricks': { name: "St. Patrick's Day", when: 'March 17' },
  independence: { name: 'Fourth of July', when: 'July 3 to 4' },
  halloween: { name: 'Halloween', when: 'October 25 to 31' },
  thanksgiving: { name: 'Thanksgiving', when: 'Thanksgiving Day to that Sunday' },
  winter: { name: 'Winter holidays', when: 'December 1 to 30' },
};

export function isHoliday(v: unknown): v is Holiday {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(HOLIDAYS, v);
}

/** Day of the month of Thanksgiving in the US: the fourth Thursday of November. */
export function thanksgivingDay(year: number): number {
  const weekday = new Date(year, 10, 1).getDay(); // 0 is Sunday
  return 1 + ((4 - weekday + 7) % 7) + 21;
}

/** The holiday theme for a date, read in the device's own time zone. */
export function holidayOn(d: Date): Holiday | null {
  const m = d.getMonth() + 1;
  const day = d.getDate();
  if ((m === 12 && day === 31) || (m === 1 && day === 1)) return 'new-year';
  if (m === 2 && (day === 13 || day === 14)) return 'valentines';
  if (m === 3 && day === 17) return 'st-patricks';
  if (m === 7 && (day === 3 || day === 4)) return 'independence';
  if (m === 10 && day >= 25) return 'halloween';
  if (m === 11) {
    const t = thanksgivingDay(d.getFullYear());
    if (day >= t && day <= t + 3) return 'thanksgiving';
  }
  if (m === 12 && day <= 30) return 'winter';
  return null;
}

/**
 * A theme forced from the page address, for previewing: `?holiday=halloween`
 * shows that theme today, `?holiday=none` shows none. Anything else is ignored.
 */
export function holidayPreview(search: string): Holiday | 'none' | undefined {
  let v: string | null = null;
  try {
    v = new URLSearchParams(search).get('holiday');
  } catch {
    return undefined;
  }
  if (v === 'none') return 'none';
  return isHoliday(v) ? v : undefined;
}

/** The theme to show, given the setting, any preview and the date. */
export function activeHoliday(enabled: boolean, preview: Holiday | 'none' | undefined, now: Date): Holiday | null {
  if (preview === 'none') return null;
  if (preview) return preview;
  return enabled ? holidayOn(now) : null;
}
