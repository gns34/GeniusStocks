import { describe, expect, it } from 'vitest';
import { CandleBar, IndicatorConfig } from '../types';
import {
  calcADX,
  calcATR,
  calcCCI,
  calcCMF,
  calcDMI,
  calcDonchian,
  calcIchimoku,
  calcKeltner,
  calcKeyZones,
  calcMACD,
  calcMFI,
  calcOBV,
  calcParabolicSAR,
  calcPivotPoints,
  calcROC,
  calcRSI,
  calcStochastic,
  calcSupertrend,
  calcVWAP,
  calcWilliamsR,
  calcWMA,
  calcZigZag,
  defaultIndicator,
  formatIndicatorTitle,
  normalizeIndicatorConfig,
} from './indicators';
import { createSheet } from '../app/constants/chart-defaults';
import {
  YOUTUBER_STRATEGIES,
  buildStrategyIndicators,
  formatStrategyIndicatorLabel,
} from '../app/constants/youtuber-strategies';

function makeTrendingBars(count = 80): CandleBar[] {
  const bars: CandleBar[] = [];
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 4) * 6;
    const close = 100 + i * 0.9 + wave;
    const open = close - (i % 3 === 0 ? -1.2 : 1.1);
    const high = Math.max(open, close) + 2.2;
    const low = Math.min(open, close) - 2.0;
    bars.push({
      date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      open,
      high,
      low,
      close,
      volume: 100000 + (i % 7) * 15000,
      oi: 0,
    });
  }
  return bars;
}

describe('TradingView-aligned Indicators', () => {
  it('sets 44 SMA as the default indicator on new sheets and default MA', () => {
    const defMa = defaultIndicator('MA');
    expect(defMa.kind).toBe('MA');
    expect(defMa.maType).toBe('SMA');
    expect(defMa.length).toBe(44);
    expect(formatIndicatorTitle(defMa)).toBe('SMA (44)');

    const sheet = createSheet('Test', 'RELIANCE');
    expect(sheet.indicators).toHaveLength(1);
    expect(sheet.indicators[0].kind).toBe('MA');
    expect(sheet.indicators[0].maType).toBe('SMA');
    expect(sheet.indicators[0].length).toBe(44);
  });

  it('normalizes legacy and invalid indicator configs safely', () => {
    // Legacy SCO had param2: 80, param3: 20 and no smoothD
    const legacySco: IndicatorConfig = {
      id: 'sco_1',
      kind: 'SCO',
      name: 'Stochastic (SCO)',
      placement: 'below',
      enabled: true,
      color: '#42A5F5',
      length: 14,
      param2: 80,
      param3: 20,
    };
    const normSco = normalizeIndicatorConfig(legacySco);
    expect(normSco.smoothK).toBe(1);
    expect(normSco.smoothD).toBe(3);
    expect(normSco.param2).toBe(80);
    expect(normSco.param3).toBe(20);

    // Zero / negative / inverted parameters are clamped
    const brokenRsi = normalizeIndicatorConfig({
      ...defaultIndicator('RSI'),
      length: 0,
      param2: 55,
      param3: 70,
    });
    expect(brokenRsi.length).toBe(1);
    expect(brokenRsi.param2).toBe(55);
    expect(brokenRsi.param3).toBeLessThan(brokenRsi.param2);
  });

  it('computes exact Wilder RSI, DMI/ADX, and Stochastic with smoothing', () => {
    const bars = makeTrendingBars(60);

    // Monotonic gains -> RSI hits 100
    const mono: CandleBar[] = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, '0')}`,
      open: 100 + i,
      high: 101 + i,
      low: 99 + i,
      close: 100 + i,
      volume: 1000,
      oi: 0,
    }));
    const monoRsi = calcRSI(mono, 14);
    expect(monoRsi[19]).toBe(100);

    // Wilder DMI/ADX needs diLen + adxLen - 1 bars before ADX starts
    const dmi = calcDMI(bars, 14, 14);
    expect(dmi.plusDI[14]).not.toBeNull();
    expect(dmi.adx[26]).toBeNull();
    expect(dmi.adx[27]).not.toBeNull();
    expect(calcADX(bars, 14, 14)[59]).toBeCloseTo(dmi.adx[59]!, 6);
    expect(dmi.adx[59]!).toBeGreaterThanOrEqual(0);
    expect(dmi.adx[59]!).toBeLessThanOrEqual(100);

    // Stochastic with %K smoothing = 3
    const stoSmooth = calcStochastic(bars, 14, 3, 3);
    expect(stoSmooth.kLine[14]).toBeNull();
    expect(stoSmooth.kLine[15]).not.toBeNull();
    expect(stoSmooth.dLine[17]).not.toBeNull();
  });

  it('computes MACD, ATR, OBV, VWAP, Supertrend, Ichimoku, PSAR, Donchian, Keltner', () => {
    const bars = makeTrendingBars(90);

    const macd = calcMACD(bars, 12, 26, 9);
    expect(macd.macdLine[25]).not.toBeNull();
    expect(macd.signalLine[33]).not.toBeNull();
    expect(macd.histogram[33]).toBeCloseTo(macd.macdLine[33]! - macd.signalLine[33]!, 6);

    const atr = calcATR(bars, 14);
    expect(atr[13]).toBeGreaterThan(0);

    const obv = calcOBV(bars);
    expect(obv).toHaveLength(bars.length);

    const vwap = calcVWAP(bars, 1);
    expect(vwap.vwap[10]).not.toBeNull();
    expect(vwap.upper[10]!).toBeGreaterThanOrEqual(vwap.vwap[10]!);

    const st = calcSupertrend(bars, 10, 3);
    expect(st.line[20]).not.toBeNull();
    expect([1, -1]).toContain(st.direction[20]);

    const ichi = calcIchimoku(bars, 9, 26, 52, 26);
    expect(ichi.tenkan[8]).not.toBeNull();
    expect(ichi.kijun[25]).not.toBeNull();
    expect(ichi.senkouA[60]).not.toBeNull();
    expect(ichi.senkouB[80]).not.toBeNull();

    const psar = calcParabolicSAR(bars, 0.02, 0.02, 0.2);
    expect(psar.sar[10]).not.toBeNull();
    expect([1, -1]).toContain(psar.direction[10]);

    const donch = calcDonchian(bars, 20);
    expect(donch.upper[25]!).toBeGreaterThan(donch.lower[25]!);

    const kc = calcKeltner(bars, 20, 2, 10);
    expect(kc.upper[25]!).toBeGreaterThan(kc.mid[25]!);
  });

  it('computes CCI, Williams %R, MFI, ROC, CMF, WMA, ZigZag, Pivot Points, and KeyZones', () => {
    const bars = makeTrendingBars(80);

    expect(calcWMA(bars, 10)[9]).not.toBeNull();
    expect(calcCCI(bars, 20)[25]).not.toBeNull();

    const willr = calcWilliamsR(bars, 14);
    expect(willr[25]!).toBeLessThanOrEqual(0);
    expect(willr[25]!).toBeGreaterThanOrEqual(-100);

    const mfi = calcMFI(bars, 14);
    expect(mfi[25]!).toBeGreaterThanOrEqual(0);
    expect(mfi[25]!).toBeLessThanOrEqual(100);

    expect(calcROC(bars, 9)[15]).not.toBeNull();

    const cmf = calcCMF(bars, 20);
    expect(cmf[25]!).toBeGreaterThanOrEqual(-1);
    expect(cmf[25]!).toBeLessThanOrEqual(1);

    const zz = calcZigZag(bars, 4, 3);
    expect(zz.filter((v) => v !== null).length).toBeGreaterThan(1);

    const pivots = calcPivotPoints(bars, 20, 'classic', 2);
    expect(pivots).not.toBeNull();
    expect(pivots!.levels.map((l) => l.label)).toEqual(['P', 'R1', 'S1', 'R2', 'S2']);

    const zones = calcKeyZones(bars, 60, 1.5, 3);
    expect(zones.length).toBeGreaterThan(0);
  });

  it('builds valid normalized indicator presets for all YouTuber and SSRN strategies', () => {
    expect(YOUTUBER_STRATEGIES.length).toBeGreaterThanOrEqual(34);
    const swingCount = YOUTUBER_STRATEGIES.filter((s) => s.style === 'Swing').length;
    const ssrnCount = YOUTUBER_STRATEGIES.filter((s) => s.style === 'SSRN').length;
    expect(swingCount).toBeGreaterThanOrEqual(12);
    expect(ssrnCount).toBeGreaterThanOrEqual(8);
    const ids = new Set(YOUTUBER_STRATEGIES.map((s) => s.id));
    expect(ids.size).toBe(YOUTUBER_STRATEGIES.length);

    for (const strat of YOUTUBER_STRATEGIES) {
      const built = buildStrategyIndicators(strat);
      expect(built.length).toBe(strat.indicators.length);
      expect(built.every((ind) => ind.enabled && ind.id.length > 0)).toBe(true);
      expect(formatStrategyIndicatorLabel(strat.indicators[0]).length).toBeGreaterThan(0);
    }

    const sb44 = YOUTUBER_STRATEGIES.find((s) => s.id === 'sb-44ma')!;
    const sbBuilt = buildStrategyIndicators(sb44);
    expect(sbBuilt[0].kind).toBe('MA');
    expect(sbBuilt[0].maType).toBe('SMA');
    expect(sbBuilt[0].length).toBe(44);
  });
});
