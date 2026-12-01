import { describe, expect, it } from 'vitest';
import { csvCell } from '../src/lib/observations';

describe('CSV export', () => {
  it('quotes every cell and doubles quotes', () => {
    expect(csvCell('Downtown')).toBe('"Downtown"');
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell('')).toBe('""');
  });

  it('keeps spreadsheets from running a cell as a formula', () => {
    for (const v of ['=HYPERLINK("https://example.org","open")', '+1', '-2+3', '@SUM(A1)', '\tx', '\rx']) {
      const cell = csvCell(v);
      expect(cell.startsWith(`"'`)).toBe(true);
    }
    // times and ids are left alone
    expect(csvCell('14:05')).toBe('"14:05"');
    expect(csvCell('2026-12-01T19:08:00.000Z')).toBe('"2026-12-01T19:08:00.000Z"');
  });
});
