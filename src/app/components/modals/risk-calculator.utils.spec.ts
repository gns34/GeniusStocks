import { describe, expect, it } from 'vitest';
import { CandleBar } from '../../../types';
import { analyze44MaSetup, calculatePositionRisk } from './risk-calculator.utils';

function makeRisingBarsWithBounce(): CandleBar[] {
  const bars: CandleBar[] = [];
  for (let i = 0; i < 48; i++) {
    const close = 100 + i * 2;
    bars.push({
      date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      open: close - 1,
      high: close + 2,
      low: close - 2,
      close,
      volume: 100000,
      oi: 0,
    });
  }
  // At index 47, 44 SMA is roughly average of bars 4..47 => ~(108+194)/2 = 151.
  // Add a pullback bar and then a green bounce candle touching ~151.
  bars.push({
    date: '2026-02-20',
    open: 162,
    high: 163,
    low: 152,
    close: 154,
    volume: 120000,
    oi: 0,
  });
  bars.push({
    date: '2026-02-21',
    open: 152,
    high: 160,
    low: 150,
    close: 158,
    volume: 150000,
    oi: 0,
  });
  return bars;
}

function makeFallingBars(): CandleBar[] {
  const bars: CandleBar[] = [];
  for (let i = 0; i < 50; i++) {
    const close = 200 - i * 1.5;
    bars.push({
      date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      open: close + 1,
      high: close + 2,
      low: close - 2,
      close,
      volume: 90000,
      oi: 0,
    });
  }
  return bars;
}

describe('44 MA Risk Calculator Utilities', () => {
  it('detects rising 44 MA and bullish bounce candle levels with buffer and 1:2 R:R', () => {
    const bars = makeRisingBarsWithBounce();
    const analysis = analyze44MaSetup(bars, 1, 2);

    expect(analysis.hasEnoughData).toBe(true);
    expect(analysis.ma44).not.toBeNull();
    expect(analysis.isMaRising).toBe(true);
    expect(analysis.isBullishNear44Ma).toBe(true);
    expect(analysis.triggerCandle?.date).toBe('2026-02-21');
    expect(analysis.suggestedEntry).toBe(161); // 160 + 1
    expect(analysis.suggestedStopLoss).toBe(149); // 150 - 1
    expect(analysis.suggestedTarget).toBe(185); // 161 + 2 * (161 - 149)
  });

  it('flags flat or falling 44 MA with caution', () => {
    const bars = makeFallingBars();
    const analysis = analyze44MaSetup(bars, 0, 2);

    expect(analysis.hasEnoughData).toBe(true);
    expect(analysis.isMaRising).toBe(false);
    expect(analysis.statusMessage).toContain('flat/falling');
  });

  it('falls back cleanly when fewer than 44 bars are available', () => {
    const bars = makeRisingBarsWithBounce().slice(0, 20);
    const analysis = analyze44MaSetup(bars, 0.5, 2);

    expect(analysis.hasEnoughData).toBe(false);
    expect(analysis.ma44).toBeNull();
    expect(analysis.triggerCandle).toEqual(bars[19]);
    expect(analysis.suggestedEntry).toBe(bars[19].high + 0.5);
    expect(analysis.suggestedStopLoss).toBe(bars[19].low - 0.5);
  });

  it('computes 1% capital risk position sizing accurately', () => {
    const result = calculatePositionRisk({
      strategyMode: '44ma',
      riskLimitMode: 'percent',
      capital: 500000,
      riskPct: 1,
      fixedRiskAmount: 1000,
      entry: 500,
      stopLoss: 475,
      target: 550,
    });

    expect(result.isValidStopLoss).toBe(true);
    expect(result.maxRiskAmount).toBe(5000);
    expect(result.effectiveRiskPct).toBeCloseTo(1, 5);
    expect(result.perShareRisk).toBe(25);
    expect(result.quantity).toBe(200);
    expect(result.positionValue).toBe(100000);
    expect(result.capitalExceeded).toBe(false);
    expect(result.potentialProfit).toBe(10000);
    expect(result.rrRatio).toBeCloseTo(2, 5);
  });

  it('computes fixed rupee risk sizing and flags capital overflow', () => {
    const result = calculatePositionRisk({
      strategyMode: '44ma',
      riskLimitMode: 'fixed',
      capital: 50000,
      riskPct: 1,
      fixedRiskAmount: 2000,
      entry: 1000,
      stopLoss: 990,
      target: 1020,
    });

    expect(result.maxRiskAmount).toBe(2000);
    expect(result.effectiveRiskPct).toBeCloseTo(4, 5);
    expect(result.perShareRisk).toBe(10);
    expect(result.quantity).toBe(200);
    expect(result.positionValue).toBe(200000);
    expect(result.capitalExceeded).toBe(true);
    expect(result.maxAffordableQty).toBe(50);
  });

  it('rejects stop loss >= entry in 44ma long mode', () => {
    const result = calculatePositionRisk({
      strategyMode: '44ma',
      riskLimitMode: 'percent',
      capital: 500000,
      riskPct: 1,
      fixedRiskAmount: 1000,
      entry: 500,
      stopLoss: 510,
      target: 550,
    });

    expect(result.isValidStopLoss).toBe(false);
    expect(result.perShareRisk).toBe(0);
    expect(result.quantity).toBe(0);
  });

  it('computes position sizing accurately with 5000 default capital and 50 fixed risk', () => {
    const result = calculatePositionRisk({
      strategyMode: '44ma',
      riskLimitMode: 'percent',
      capital: 5000,
      riskPct: 1,
      fixedRiskAmount: 50,
      entry: 100,
      stopLoss: 96,
      target: 108,
    });

    expect(result.maxRiskAmount).toBe(50);
    expect(result.perShareRisk).toBe(4);
    expect(result.quantity).toBe(12);
    expect(result.positionValue).toBe(1200);
    expect(result.capitalExceeded).toBe(false);
    expect(result.potentialProfit).toBe(96);
    expect(result.rrRatio).toBeCloseTo(2, 5);
  });
});
