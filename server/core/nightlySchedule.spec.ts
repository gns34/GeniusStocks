import { describe, expect, it } from 'vitest';
import {
  buildSymbolListAndNames,
  computeNextNightlyRun,
  createNightlyStatusDefaults,
  formatScheduleLabel,
} from './nightlySchedule';

describe('nightlySchedule', () => {
  it('schedules 03:00 AM IST on the same day when current IST time is before 03:00', () => {
    // 2026-12-21 02:15:00 IST = 2026-12-20T20:45:00.000Z
    const now = new Date('2026-12-20T20:45:00.000Z');
    const next = computeNextNightlyRun(now);
    // 2026-12-21 03:00:00 IST = 2026-12-20T21:30:00.000Z
    expect(next.toISOString()).toBe('2026-12-20T21:30:00.000Z');
  });

  it('schedules the next day when current IST time is at or after 03:00', () => {
    // Exactly 2026-12-21 03:00:00 IST = 2026-12-20T21:30:00.000Z
    const exact = new Date('2026-12-20T21:30:00.000Z');
    expect(computeNextNightlyRun(exact).toISOString()).toBe('2026-12-21T21:30:00.000Z');

    // 2026-12-21 12:00:00 IST = 2026-12-21T06:30:00.000Z
    const noon = new Date('2026-12-21T06:30:00.000Z');
    expect(computeNextNightlyRun(noon).toISOString()).toBe('2026-12-21T21:30:00.000Z');
  });

  it('handles year rollover across Dec 31 -> Jan 1 in IST', () => {
    // 2026-12-31 23:45:00 IST = 2026-12-31T18:15:00.000Z
    const now = new Date('2026-12-31T18:15:00.000Z');
    // 2027-01-01 03:00:00 IST = 2026-12-31T21:30:00.000Z
    expect(computeNextNightlyRun(now).toISOString()).toBe('2026-12-31T21:30:00.000Z');
  });

  it('builds deduplicated uppercase symbols and excludes placeholder names', () => {
    const res = buildSymbolListAndNames([
      { symbol: ' reliance ', name: 'Reliance Industries Limited' },
      { symbol: 'RELIANCE', name: 'Duplicate Name' },
      { symbol: 'CUSTOM1', name: 'Imported EOD Symbol' },
      { symbol: 'tcs', name: 'Tata Consultancy Services' },
      { symbol: '  ', name: 'Empty' },
    ]);
    expect(res.symbols).toEqual(['RELIANCE', 'CUSTOM1', 'TCS']);
    expect(res.symbolNames).toEqual({
      RELIANCE: 'Reliance Industries Limited',
      TCS: 'Tata Consultancy Services',
    });
  });

  it('formats schedule labels and creates default nightly status', () => {
    expect(formatScheduleLabel(3, 0, 'Asia/Kolkata')).toBe('03:00 AM IST daily');
    expect(formatScheduleLabel(15, 30, 'UTC')).toBe('03:30 PM UTC daily');

    const now = new Date('2026-12-21T06:30:00.000Z');
    const defaults = createNightlyStatusDefaults(now);
    expect(defaults.enabled).toBe(true);
    expect(defaults.timezone).toBe('Asia/Kolkata');
    expect(defaults.cronUtc).toBe('30 21 * * *');
    expect(defaults.nextRunAt).toBe('2026-12-21T21:30:00.000Z');
  });
});
