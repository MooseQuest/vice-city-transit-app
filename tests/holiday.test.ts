import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activeHoliday, HOLIDAYS, holidayOn, holidayPreview, thanksgivingDay, type Holiday } from '../src/lib/holiday';
import { HOLIDAY_TILES } from '../src/map/holiday';

const on = (y: number, m: number, d: number) => holidayOn(new Date(y, m - 1, d, 12));

describe('holiday dates', () => {
  it('finds Thanksgiving on the fourth Thursday of November', () => {
    expect(thanksgivingDay(2025)).toBe(27);
    expect(thanksgivingDay(2026)).toBe(26);
    expect(thanksgivingDay(2027)).toBe(25);
    expect(thanksgivingDay(2028)).toBe(23);
    expect(thanksgivingDay(2029)).toBe(22);
    expect(thanksgivingDay(2030)).toBe(28);
    for (let y = 2020; y < 2060; y++) {
      const d = new Date(y, 10, thanksgivingDay(y));
      expect(d.getDay()).toBe(4);
      expect(d.getDate()).toBeGreaterThanOrEqual(22);
      expect(d.getDate()).toBeLessThanOrEqual(28);
    }
  });

  it('starts and ends each theme on the right days', () => {
    expect(on(2026, 12, 31)).toBe('new-year');
    expect(on(2027, 1, 1)).toBe('new-year');
    expect(on(2027, 1, 2)).toBeNull();
    expect(on(2027, 2, 12)).toBeNull();
    expect(on(2027, 2, 13)).toBe('valentines');
    expect(on(2027, 2, 14)).toBe('valentines');
    expect(on(2027, 2, 15)).toBeNull();
    expect(on(2027, 3, 16)).toBeNull();
    expect(on(2027, 3, 17)).toBe('st-patricks');
    expect(on(2027, 3, 18)).toBeNull();
    expect(on(2027, 7, 2)).toBeNull();
    expect(on(2027, 7, 3)).toBe('independence');
    expect(on(2027, 7, 4)).toBe('independence');
    expect(on(2027, 7, 5)).toBeNull();
    expect(on(2027, 10, 24)).toBeNull();
    expect(on(2027, 10, 25)).toBe('halloween');
    expect(on(2027, 10, 31)).toBe('halloween');
    expect(on(2027, 11, 1)).toBeNull();
    expect(on(2026, 11, 25)).toBeNull();
    expect(on(2026, 11, 26)).toBe('thanksgiving');
    expect(on(2026, 11, 29)).toBe('thanksgiving');
    expect(on(2026, 11, 30)).toBeNull();
    expect(on(2026, 12, 1)).toBe('winter');
    expect(on(2026, 12, 22)).toBe('winter');
    expect(on(2026, 12, 30)).toBe('winter');
    expect(on(2027, 6, 10)).toBeNull();
  });

  it('goes by the local date at both ends of the day', () => {
    expect(holidayOn(new Date(2027, 2, 17, 0, 0, 0))).toBe('st-patricks');
    expect(holidayOn(new Date(2027, 2, 17, 23, 59, 59))).toBe('st-patricks');
    expect(holidayOn(new Date(2027, 2, 18, 0, 0, 0))).toBeNull();
  });
});

describe('holiday setting and preview', () => {
  const xmas = new Date(2026, 11, 24, 12);
  const june = new Date(2027, 5, 10, 12);

  it('reads only known themes from the address', () => {
    expect(holidayPreview('?holiday=halloween')).toBe('halloween');
    expect(holidayPreview('?x=1&holiday=none')).toBe('none');
    expect(holidayPreview('?holiday=<b>')).toBeUndefined();
    expect(holidayPreview('?holiday=toString')).toBeUndefined();
    expect(holidayPreview('?holiday=__proto__')).toBeUndefined();
    expect(holidayPreview('')).toBeUndefined();
  });

  it('shows the date theme only when the setting is on, and a preview always wins', () => {
    expect(activeHoliday(true, undefined, xmas)).toBe('winter');
    expect(activeHoliday(false, undefined, xmas)).toBeNull();
    expect(activeHoliday(true, undefined, june)).toBeNull();
    expect(activeHoliday(true, 'none', xmas)).toBeNull();
    expect(activeHoliday(false, 'halloween', june)).toBe('halloween');
  });
});

describe('holiday art', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const ids = Object.keys(HOLIDAYS) as Holiday[];

  it('has a water pattern, colors and a garland for every theme', () => {
    for (const h of ids) {
      expect(HOLIDAY_TILES[h].length, h).toBeGreaterThan(4);
      for (const [, x, y] of HOLIDAY_TILES[h]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(120);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(120);
      }
      expect(css, h).toContain(`.hp-${h} {`);
      expect(css, h).toContain(`:root[data-holiday='${h}'] .topbar::after {\n  background-image: url('./assets/holiday/${h}.svg');`);
      expect(existsSync(new URL(`../src/assets/holiday/${h}.svg`, import.meta.url)), h).toBe(true);
    }
  });

  it('keeps the garlands to plain shapes', () => {
    for (const h of ids) {
      const svg = readFileSync(new URL(`../src/assets/holiday/${h}.svg`, import.meta.url), 'utf8');
      expect(svg, h).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="18"/);
      expect(svg, h).not.toMatch(/<script|<style|<image|<foreignObject|\son\w+=|href=|url\(/i);
    }
  });
});
