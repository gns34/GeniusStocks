import { describe, expect, it } from 'vitest';
import {
  aggregateDailyToWeekly,
  buildNewsQuery,
  num,
  parseGoogleNewsRss,
  parseNseDateToIso,
  sliceJsonArrayTail,
  toIstDate,
  toIstDateTime,
  toYahooSymbol,
} from './marketFetchers';
import { DEFAULT_DAILY_RANGE, STARTUP_BARS_LIMIT, TIMEFRAME_SPEC } from './marketTypes';
import { buildPriceBarStatements } from '../../scripts/seed-d1-sql.mjs';

describe('marketFetchers', () => {
  it('parses NSE dates into ISO format', () => {
    expect(parseNseDateToIso('26-Jan-2026')).toBe('2026-01-26');
    expect(parseNseDateToIso('5-nov-2025')).toBe('2025-11-05');
    expect(parseNseDateToIso('invalid')).toBeNull();
  });

  it('maps symbols and indices to Yahoo Finance tickers', () => {
    expect(toYahooSymbol('RELIANCE')).toBe('RELIANCE.NS');
    expect(toYahooSymbol('LTIM')).toBe('LTM.NS');
    expect(toYahooSymbol('NIFTY50')).toBe('^NSEI');
    expect(toYahooSymbol('NIFTY500')).toBe('^CRSLDX');
  });

  it('formats timestamps in IST', () => {
    // 2026-01-15T04:00:00Z -> 2026-01-15 09:30 IST
    const ts = Math.floor(Date.UTC(2026, 0, 15, 4, 0, 0) / 1000);
    expect(toIstDate(ts)).toBe('2026-01-15');
    expect(toIstDateTime(ts)).toBe('2026-01-15 09:30');
  });

  it('aggregates daily candle bars into weekly bars', () => {
    const weekly = aggregateDailyToWeekly([
      { date: '2026-01-05', open: 100, high: 110, low: 95, close: 105, volume: 1000, oi: 0 },
      { date: '2026-01-06', open: 105, high: 115, low: 102, close: 112, volume: 1500, oi: 0 },
      { date: '2026-01-12', open: 112, high: 120, low: 110, close: 118, volume: 2000, oi: 0 },
    ]);
    expect(weekly).toHaveLength(2);
    expect(weekly[0]).toEqual({
      date: '2026-01-05',
      open: 100,
      high: 115,
      low: 95,
      close: 112,
      volume: 2500,
      oi: 0,
    });
    expect(weekly[1].close).toBe(118);
  });

  it('parses Google News RSS items sorted newest first', () => {
    const xml = `<?xml version="1.0"?>
      <rss><channel>
        <item>
          <title><![CDATA[Older headline - Mint]]></title>
          <link>https://example.com/1</link>
          <pubDate>Mon, 01 Jan 2026 08:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Newer headline - Economic Times</title>
          <link>https://example.com/2</link>
          <pubDate>Tue, 02 Jan 2026 08:00:00 GMT</pubDate>
          <source>Economic Times</source>
        </item>
      </channel></rss>`;
    const items = parseGoogleNewsRss(xml);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('Newer headline');
    expect(items[0].source).toBe('Economic Times');
    expect(items[1].title).toBe('Older headline');
    expect(items[1].source).toBe('Mint');
  });

  it('builds clean news queries and parses numbers safely', () => {
    expect(buildNewsQuery('TCS', 'Tata Consultancy Services Limited')).toEqual({
      cleanSearchName: 'Tata Consultancy Services',
      newsQuery: 'Tata Consultancy Services TCS stock',
    });
    expect(num('1,234.50')).toBe(1234.5);
    expect(num('')).toBeNull();
  });

  it('configures 5y daily range and startup slice limit', () => {
    expect(DEFAULT_DAILY_RANGE).toBe('5y');
    expect(TIMEFRAME_SPEC.D.ranges[0]).toBe('5y');
    expect(STARTUP_BARS_LIMIT).toBe(260);
  });

  it('slices trailing items from a JSON array string without parsing', () => {
    const arr = [{ d: 1 }, { d: 2 }, { d: 3 }, { d: 4 }];
    const raw = JSON.stringify(arr);
    expect(JSON.parse(sliceJsonArrayTail(raw, 2))).toEqual([{ d: 3 }, { d: 4 }]);
    expect(JSON.parse(sliceJsonArrayTail(raw, 10))).toEqual(arr);
    expect(sliceJsonArrayTail(raw, 0)).toBe('[]');
    expect(sliceJsonArrayTail('[]', 5)).toBe('[]');
  });

  it('splits large 5y price_bars SQL statements below D1 limit', () => {
    const bars = Array.from({ length: 1250 }, (_, i) => ({
      date: `2022-01-${String((i % 28) + 1).padStart(2, '0')}`,
      open: 1000 + i * 0.5,
      high: 1010 + i * 0.5,
      low: 995 + i * 0.5,
      close: 1005 + i * 0.5,
      volume: 100000 + i,
      oi: 0,
    }));
    const stmts = buildPriceBarStatements('RELIANCE', bars, '2026-12-21T00:00:00.000Z', 95_000);
    expect(stmts.length).toBeGreaterThan(1);
    for (const stmt of stmts) {
      expect(Buffer.byteLength(stmt, 'utf8')).toBeLessThanOrEqual(95_000);
    }
    expect(stmts[0]).toContain('INSERT OR REPLACE INTO price_bars');
    expect(stmts[1]).toContain('UPDATE price_bars SET bars_json = bars_json ||');
  });
});
