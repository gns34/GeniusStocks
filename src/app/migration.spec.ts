import { describe, expect, it } from 'vitest';
import { CandleBar } from '../types';
import { calcBollinger, calcEMA, calcRSI, calcSMA, calcStochastic, defaultIndicator } from '../utils/indicators';
import { aggregateDailyToWeekly, isIntradayTimeframe, synthesizeIntradayFromDaily } from '../utils/timeframes';
import { evaluateIndianMarketStatus, getIstParts } from '../utils/indianMarketTime';
import {
  filterAndSortSymbols,
  parsePriceBound,
} from './components/market-watch-filter/market-watch-filter.utils';
import { runScan } from '../utils/scanners';
import { THEME_PRESETS, isLightSkin } from './constants/chart-defaults';

function makeBars(count = 40): CandleBar[] {
  const bars: CandleBar[] = [];
  for (let i = 0; i < count; i++) {
    const day = String((i % 28) + 1).padStart(2, '0');
    const month = String(Math.floor(i / 28) + 1).padStart(2, '0');
    const close = 100 + i * 1.5;
    bars.push({
      date: `2026-${month}-${day}`,
      open: close - 1,
      high: close + 2,
      low: close - 2,
      close,
      volume: 100000 + i * 1000,
      oi: 0,
    });
  }
  return bars;
}

describe('GeniusStocks Core Utilities', () => {
  it('computes SMA, EMA, Bollinger, RSI, Stochastic, and defaults', () => {
    const bars = makeBars(35);
    const sma = calcSMA(bars, 5);
    expect(sma.slice(0, 4).every((v) => v === null)).toBe(true);
    expect(sma[4]).toBeCloseTo((100 + 101.5 + 103 + 104.5 + 106) / 5, 5);

    const ema = calcEMA(bars, 5);
    expect(ema[4]).toBeCloseTo(sma[4]!, 5);
    expect(ema[34]).toBeGreaterThan(130);

    const bb = calcBollinger(bars, 20, 2);
    expect(bb.upper[25]!).toBeGreaterThan(bb.mid[25]!);
    expect(bb.lower[25]!).toBeLessThan(bb.mid[25]!);

    const rsi = calcRSI(bars, 14);
    expect(rsi[34]!).toBeGreaterThan(90);

    const sco = calcStochastic(bars, 14, 3);
    expect(sco.kLine[34]).toBeCloseTo((21.5 / 23.5) * 100, 5);
    expect(sco.dLine[34]).not.toBeNull();

    const def = defaultIndicator('RSI');
    expect(def.kind).toBe('RSI');
    expect(def.placement).toBe('below');
  });

  it('aggregates daily bars to weekly and synthesizes intraday bars', () => {
    const daily: CandleBar[] = [
      { date: '2026-12-07', open: 100, high: 105, low: 98, close: 103, volume: 1000, oi: 0 },
      { date: '2026-12-08', open: 103, high: 108, low: 101, close: 107, volume: 1500, oi: 0 },
      { date: '2026-12-14', open: 107, high: 110, low: 105, close: 109, volume: 1200, oi: 0 },
    ];
    const weekly = aggregateDailyToWeekly(daily);
    expect(weekly).toHaveLength(2);
    expect(weekly[0].high).toBe(108);
    expect(weekly[0].low).toBe(98);
    expect(weekly[0].volume).toBe(2500);

    expect(isIntradayTimeframe('15m')).toBe(true);
    expect(isIntradayTimeframe('D')).toBe(false);

    const intraday = synthesizeIntradayFromDaily('RELIANCE', '15m', daily);
    expect(intraday.length).toBeGreaterThan(0);
    expect(intraday[0].date).toContain(' ');
  });

  it('evaluates IST market status for weekday open and weekend closed', () => {
    // 2026-12-16 10:30:00 IST = 05:00:00 UTC (Wednesday)
    const openDate = new Date('2026-12-16T05:00:00.000Z');
    const openIst = getIstParts(openDate);
    const openStatus = evaluateIndianMarketStatus(openDate, openIst, null);
    expect(openStatus.isOpen).toBe(true);
    expect(openStatus.badgeText).toBe('LIVE');

    // 2026-12-19 10:30:00 IST = Saturday
    const weekendDate = new Date('2026-12-19T05:00:00.000Z');
    const weekendIst = getIstParts(weekendDate);
    const weekendStatus = evaluateIndianMarketStatus(weekendDate, weekendIst, null);
    expect(weekendStatus.isOpen).toBe(false);
    expect(weekendStatus.badgeText).toBe('CLOSED');
  });

  it('filters and sorts symbols by price range and sort order', () => {
    const items = [{ symbol: 'AAA' }, { symbol: 'BBB' }, { symbol: 'CCC' }];
    const prices: Record<string, number> = { AAA: 2500, BBB: 400, CCC: 1200 };

    expect(parsePriceBound('')).toBeNull();
    expect(parsePriceBound('-5')).toBeNull();
    expect(parsePriceBound('500')).toBe(500);

    const filtered = filterAndSortSymbols(
      items,
      (s) => prices[s],
      { min: '500', max: '3000' },
      'asc'
    );
    expect(filtered.map((x) => x.symbol)).toEqual(['CCC', 'AAA']);
  });

  it('executes chart pattern scanner without errors', () => {
    const results = runScan('Breakout Analysis', 'NIFTY 50');
    expect(Array.isArray(results)).toBe(true);
  });

  it('provides unique theme presets with accurate light/dark luminance detection', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(8);
    const ids = new Set(THEME_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(THEME_PRESETS.length);

    for (const preset of THEME_PRESETS) {
      expect(preset.skin.preset).toBe(preset.id);
      expect(isLightSkin(preset.skin)).toBe(preset.mode === 'light');
    }
  });
});
