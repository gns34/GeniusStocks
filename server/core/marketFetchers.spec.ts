import { describe, expect, it } from 'vitest';
import {
  aggregateDailyToWeekly,
  buildNewsQuery,
  num,
  parseGoogleNewsRss,
  parseNseDateToIso,
  toIstDate,
  toIstDateTime,
  toYahooSymbol,
} from './marketFetchers';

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
});
