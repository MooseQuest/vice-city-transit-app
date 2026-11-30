import { describe, expect, it } from 'vitest';
import { virtualUrl } from '../src/lib/virtual-url';

describe('virtualUrl', () => {
  const o = 'https://vicecity.moosequest.app';
  it('maps hash routes to paths', () => {
    expect(virtualUrl(`${o}/#/line/1050`)).toBe(`${o}/line/1050`);
    expect(virtualUrl(`${o}/#/directions?from=place:vcia&to=district:downtown`)).toBe(`${o}/directions?from=place%3Avcia&to=district%3Adowntown`);
  });
  it('keeps the home page and UTM tags', () => {
    expect(virtualUrl(`${o}/`)).toBe(`${o}/`);
    expect(virtualUrl(`${o}/#/`)).toBe(`${o}/`);
    expect(virtualUrl(`${o}/?utm_source=threads&utm_campaign=vct_launch#/lines`)).toBe(`${o}/lines?utm_source=threads&utm_campaign=vct_launch`);
  });
  it('never throws', () => {
    expect(virtualUrl('not a url')).toBe('not a url');
  });
});
