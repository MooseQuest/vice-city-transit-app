import { describe, expect, it } from 'vitest';
import { ANNOUNCEMENT, announcementLive, localDay } from '../src/lib/announce';

describe('announcement card', () => {
  it('runs five days, December 23 to 27, by the local date', () => {
    const at = (m: number, d: number, h = 12, min = 0) => announcementLive(ANNOUNCEMENT, new Date(2026, m - 1, d, h, min));
    expect(at(12, 22, 23, 59)).toBe(false);
    expect(at(12, 23, 0, 0)).toBe(true);
    expect(at(12, 25)).toBe(true);
    expect(at(12, 27, 23, 59)).toBe(true);
    expect(at(12, 28, 0, 0)).toBe(false);
    let days = 0;
    for (let d = new Date(2026, 11, 1, 12); d < new Date(2027, 0, 31); d.setDate(d.getDate() + 1)) if (announcementLive(ANNOUNCEMENT, d)) days++;
    expect(days).toBe(5);
  });

  it('formats the local day with padding', () => {
    expect(localDay(new Date(2027, 0, 5, 9))).toBe('2027-01-05');
  });
});
