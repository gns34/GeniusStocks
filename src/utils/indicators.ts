import {
  CandleBar,
  IndicatorConfig,
  IndicatorKind,
  IndicatorSource,
  MaMethod,
  PivotType,
} from '../types';

export function getBarSource(bar: CandleBar, source: IndicatorSource = 'close'): number {
  switch (source) {
    case 'open':
      return bar.open;
    case 'high':
      return bar.high;
    case 'low':
      return bar.low;
    case 'hl2':
      return (bar.high + bar.low) / 2;
    case 'hlc3':
      return (bar.high + bar.low + bar.close) / 3;
    case 'ohlc4':
      return (bar.open + bar.high + bar.low + bar.close) / 4;
    case 'close':
    default:
      return bar.close;
  }
}

function clampInt(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampFloat(val: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function calcSMAFromValues(values: number[], length: number): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 1));
  const res: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= len) sum -= values[i - len];
    res.push(i >= len - 1 ? sum / len : null);
  }
  return res;
}

function calcEMAFromValues(values: number[], length: number): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 1));
  const res: (number | null)[] = [];
  const k = 2 / (len + 1);
  let ema: number | null = null;
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) {
      res.push(null);
    } else if (i === len - 1) {
      let sum = 0;
      for (let j = 0; j < len; j++) sum += values[j];
      ema = sum / len;
      res.push(ema);
    } else {
      ema = values[i] * k + (ema ?? values[i]) * (1 - k);
      res.push(ema);
    }
  }
  return res;
}

function calcRMAFromValues(values: number[], length: number): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 1));
  const res: (number | null)[] = [];
  let rma: number | null = null;
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) {
      res.push(null);
    } else if (i === len - 1) {
      let sum = 0;
      for (let j = 0; j < len; j++) sum += values[j];
      rma = sum / len;
      res.push(rma);
    } else {
      rma = ((rma ?? values[i]) * (len - 1) + values[i]) / len;
      res.push(rma);
    }
  }
  return res;
}

function calcWMAFromValues(values: number[], length: number): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 1));
  const res: (number | null)[] = [];
  const denom = (len * (len + 1)) / 2;
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) {
      res.push(null);
      continue;
    }
    let weighted = 0;
    for (let j = 0; j < len; j++) {
      weighted += values[i - len + 1 + j] * (j + 1);
    }
    res.push(weighted / denom);
  }
  return res;
}

export function calcSMA(
  bars: CandleBar[],
  length: number,
  source: IndicatorSource = 'close'
): (number | null)[] {
  return calcSMAFromValues(
    bars.map((b) => getBarSource(b, source)),
    length
  );
}

export function calcEMA(
  bars: CandleBar[],
  length: number,
  source: IndicatorSource = 'close'
): (number | null)[] {
  return calcEMAFromValues(
    bars.map((b) => getBarSource(b, source)),
    length
  );
}

export function calcWMA(
  bars: CandleBar[],
  length: number,
  source: IndicatorSource = 'close'
): (number | null)[] {
  return calcWMAFromValues(
    bars.map((b) => getBarSource(b, source)),
    length
  );
}

export function calcRMA(
  bars: CandleBar[],
  length: number,
  source: IndicatorSource = 'close'
): (number | null)[] {
  return calcRMAFromValues(
    bars.map((b) => getBarSource(b, source)),
    length
  );
}

export function calcMA(
  bars: CandleBar[],
  length: number,
  method: MaMethod = 'SMA',
  source: IndicatorSource = 'close'
): (number | null)[] {
  switch (method) {
    case 'EMA':
      return calcEMA(bars, length, source);
    case 'WMA':
      return calcWMA(bars, length, source);
    case 'RMA':
      return calcRMA(bars, length, source);
    case 'SMA':
    default:
      return calcSMA(bars, length, source);
  }
}

export function calcBollinger(
  bars: CandleBar[],
  length: number,
  stdMult: number,
  source: IndicatorSource = 'close'
) {
  const len = Math.max(1, Math.floor(length || 1));
  const mult = Number.isFinite(stdMult) ? Math.max(0.1, stdMult) : 2;
  const values = bars.map((b) => getBarSource(b, source));
  const mid = calcSMAFromValues(values, len);
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    const m = mid[i];
    if (m === null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    let sq = 0;
    for (let j = i - len + 1; j <= i; j++) {
      const diff = values[j] - m;
      sq += diff * diff;
    }
    const sd = Math.sqrt(sq / len);
    upper.push(m + mult * sd);
    lower.push(m - mult * sd);
  }
  return { mid, upper, lower };
}

export function calcRSI(
  bars: CandleBar[],
  length: number,
  source: IndicatorSource = 'close'
): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 14));
  const res: (number | null)[] = [];
  if (bars.length === 0) return res;
  const values = bars.map((b) => getBarSource(b, source));
  res.push(null);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < values.length; i++) {
    const chg = values[i] - values[i - 1];
    const gain = chg > 0 ? chg : 0;
    const loss = chg < 0 ? -chg : 0;
    if (i < len) {
      avgGain += gain;
      avgLoss += loss;
      res.push(null);
    } else if (i === len) {
      avgGain = (avgGain + gain) / len;
      avgLoss = (avgLoss + loss) / len;
      if (avgLoss === 0 && avgGain === 0) res.push(50);
      else if (avgLoss === 0) res.push(100);
      else if (avgGain === 0) res.push(0);
      else res.push(100 - 100 / (1 + avgGain / avgLoss));
    } else {
      avgGain = (avgGain * (len - 1) + gain) / len;
      avgLoss = (avgLoss * (len - 1) + loss) / len;
      if (avgLoss === 0 && avgGain === 0) res.push(50);
      else if (avgLoss === 0) res.push(100);
      else if (avgGain === 0) res.push(0);
      else res.push(100 - 100 / (1 + avgGain / avgLoss));
    }
  }
  return res;
}

export function calcStochastic(
  bars: CandleBar[],
  kLen: number,
  dLen: number,
  smoothK = 1
) {
  const kPeriod = Math.max(1, Math.floor(kLen || 14));
  const dPeriod = Math.max(1, Math.floor(dLen || 3));
  const kSmooth = Math.max(1, Math.floor(smoothK || 1));

  const rawK: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < kPeriod - 1) {
      rawK.push(null);
      continue;
    }
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (bars[j].high > hh) hh = bars[j].high;
      if (bars[j].low < ll) ll = bars[j].low;
    }
    const val = hh === ll ? 50 : ((bars[i].close - ll) / (hh - ll)) * 100;
    rawK.push(val);
  }

  const smoothNullable = (arr: (number | null)[], period: number): (number | null)[] => {
    if (period <= 1) return arr;
    const out: (number | null)[] = [];
    for (let i = 0; i < arr.length; i++) {
      if (i < period - 1) {
        out.push(null);
        continue;
      }
      let sum = 0;
      let valid = true;
      for (let j = i - period + 1; j <= i; j++) {
        const v = arr[j];
        if (v === null) {
          valid = false;
          break;
        }
        sum += v;
      }
      out.push(valid ? sum / period : null);
    }
    return out;
  };

  const kLine = smoothNullable(rawK, kSmooth);
  const dLine = smoothNullable(kLine, dPeriod);
  return { kLine, dLine };
}

export function calcDMI(
  bars: CandleBar[],
  diLength: number,
  adxSmoothing = diLength
): {
  adx: (number | null)[];
  plusDI: (number | null)[];
  minusDI: (number | null)[];
} {
  const diLen = Math.max(1, Math.floor(diLength || 14));
  const adxLen = Math.max(1, Math.floor(adxSmoothing || diLen));
  const n = bars.length;
  const empty = (): (number | null)[] => new Array(n).fill(null);
  if (n < diLen + 1) {
    return { adx: empty(), plusDI: empty(), minusDI: empty() };
  }

  const tr: number[] = new Array(n).fill(0);
  const pdm: number[] = new Array(n).fill(0);
  const ndm: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    pdm[i] = up > dn && up > 0 ? up : 0;
    ndm[i] = dn > up && dn > 0 ? dn : 0;
    tr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
  }

  // Wilder's RMA starting at bars[1..diLen]
  const rmaTr: (number | null)[] = new Array(n).fill(null);
  const rmaPdm: (number | null)[] = new Array(n).fill(null);
  const rmaNdm: (number | null)[] = new Array(n).fill(null);
  const plusDI: (number | null)[] = new Array(n).fill(null);
  const minusDI: (number | null)[] = new Array(n).fill(null);
  const dxArr: (number | null)[] = new Array(n).fill(null);

  let sumTr = 0;
  let sumPdm = 0;
  let sumNdm = 0;
  for (let i = 1; i <= diLen; i++) {
    sumTr += tr[i];
    sumPdm += pdm[i];
    sumNdm += ndm[i];
  }

  for (let i = diLen; i < n; i++) {
    if (i === diLen) {
      rmaTr[i] = sumTr / diLen;
      rmaPdm[i] = sumPdm / diLen;
      rmaNdm[i] = sumNdm / diLen;
    } else {
      rmaTr[i] = ((rmaTr[i - 1] ?? 0) * (diLen - 1) + tr[i]) / diLen;
      rmaPdm[i] = ((rmaPdm[i - 1] ?? 0) * (diLen - 1) + pdm[i]) / diLen;
      rmaNdm[i] = ((rmaNdm[i - 1] ?? 0) * (diLen - 1) + ndm[i]) / diLen;
    }
    const atr = rmaTr[i] ?? 0;
    const pdi = atr === 0 ? 0 : ((rmaPdm[i] ?? 0) / atr) * 100;
    const ndi = atr === 0 ? 0 : ((rmaNdm[i] ?? 0) / atr) * 100;
    plusDI[i] = pdi;
    minusDI[i] = ndi;
    const denom = pdi + ndi;
    dxArr[i] = denom === 0 ? 0 : (Math.abs(pdi - ndi) / denom) * 100;
  }

  // Smooth DX with Wilder's RMA over adxLen (seeded with SMA of first adxLen DX values)
  const adx: (number | null)[] = new Array(n).fill(null);
  const firstAdxIdx = diLen + adxLen - 1;
  if (firstAdxIdx < n) {
    let dxSum = 0;
    for (let i = diLen; i <= firstAdxIdx; i++) {
      dxSum += dxArr[i] ?? 0;
    }
    adx[firstAdxIdx] = dxSum / adxLen;
    for (let i = firstAdxIdx + 1; i < n; i++) {
      adx[i] = ((adx[i - 1] ?? 0) * (adxLen - 1) + (dxArr[i] ?? 0)) / adxLen;
    }
  }

  return { adx, plusDI, minusDI };
}

export function calcADX(
  bars: CandleBar[],
  length: number,
  adxSmoothing = length
): (number | null)[] {
  return calcDMI(bars, length, adxSmoothing).adx;
}

export function calcMACD(
  bars: CandleBar[],
  fastLen = 12,
  slowLen = 26,
  signalLen = 9,
  source: IndicatorSource = 'close'
) {
  const fLen = Math.max(1, Math.floor(fastLen || 12));
  const sLen = Math.max(fLen + 1, Math.floor(slowLen || 26));
  const sigLen = Math.max(1, Math.floor(signalLen || 9));
  const values = bars.map((b) => getBarSource(b, source));

  const fast = calcEMAFromValues(values, fLen);
  const slow = calcEMAFromValues(values, sLen);
  const macdLine: (number | null)[] = values.map((_, i) =>
    fast[i] !== null && slow[i] !== null ? fast[i]! - slow[i]! : null
  );

  const signalLine: (number | null)[] = new Array(values.length).fill(null);
  const firstValid = macdLine.findIndex((v) => v !== null);
  if (firstValid !== -1 && firstValid + sigLen - 1 < values.length) {
    const k = 2 / (sigLen + 1);
    let seedSum = 0;
    for (let i = firstValid; i < firstValid + sigLen; i++) {
      seedSum += macdLine[i]!;
    }
    let sig = seedSum / sigLen;
    signalLine[firstValid + sigLen - 1] = sig;
    for (let i = firstValid + sigLen; i < values.length; i++) {
      sig = macdLine[i]! * k + sig * (1 - k);
      signalLine[i] = sig;
    }
  }

  const histogram: (number | null)[] = values.map((_, i) =>
    macdLine[i] !== null && signalLine[i] !== null ? macdLine[i]! - signalLine[i]! : null
  );

  return { macdLine, signalLine, histogram };
}

export function calcATR(bars: CandleBar[], length: number): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 14));
  if (bars.length === 0) return [];
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    trs.push(
      Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - bars[i - 1].close),
        Math.abs(bars[i].low - bars[i - 1].close)
      )
    );
  }
  return calcRMAFromValues(trs, len);
}

export function calcOBV(bars: CandleBar[]): number[] {
  if (bars.length === 0) return [];
  const out: number[] = [0];
  let cum = 0;
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].close > bars[i - 1].close) cum += bars[i].volume;
    else if (bars[i].close < bars[i - 1].close) cum -= bars[i].volume;
    out.push(cum);
  }
  return out;
}

export function calcVWAP(bars: CandleBar[], bandMult = 0) {
  const vwap: (number | null)[] = [];
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  if (bars.length === 0) return { vwap, upper, lower };

  const mult = Number.isFinite(bandMult) ? Math.max(0, bandMult) : 0;
  const hasIntraday = bars.some((b) => b.date.includes(' '));

  const getAnchorKey = (dateStr: string): string => {
    if (hasIntraday) return dateStr.slice(0, 10); // Session (day)
    return dateStr.slice(0, 7); // Month anchor for daily/weekly
  };

  let curKey = '';
  let sumPV = 0;
  let sumV = 0;
  let sumP2V = 0;

  for (let i = 0; i < bars.length; i++) {
    const key = getAnchorKey(bars[i].date);
    if (key !== curKey) {
      curKey = key;
      sumPV = 0;
      sumV = 0;
      sumP2V = 0;
    }
    const tp = (bars[i].high + bars[i].low + bars[i].close) / 3;
    const vol = Math.max(0, bars[i].volume || 0);
    sumPV += tp * vol;
    sumV += vol;
    sumP2V += tp * tp * vol;

    if (sumV <= 0) {
      vwap.push(tp);
      upper.push(mult > 0 ? tp : null);
      lower.push(mult > 0 ? tp : null);
    } else {
      const mean = sumPV / sumV;
      vwap.push(mean);
      if (mult > 0) {
        const variance = Math.max(0, sumP2V / sumV - mean * mean);
        const sd = Math.sqrt(variance);
        upper.push(mean + mult * sd);
        lower.push(mean - mult * sd);
      } else {
        upper.push(null);
        lower.push(null);
      }
    }
  }
  return { vwap, upper, lower };
}

export function calcSupertrend(bars: CandleBar[], atrLen = 10, factor = 3) {
  const len = Math.max(1, Math.floor(atrLen || 10));
  const mult = Number.isFinite(factor) ? Math.max(0.1, factor) : 3;
  const atr = calcATR(bars, len);
  const line: (number | null)[] = new Array(bars.length).fill(null);
  const direction: (1 | -1 | 0)[] = new Array(bars.length).fill(0);

  let finalUpper = 0;
  let finalLower = 0;
  let dir: 1 | -1 = 1;

  for (let i = 0; i < bars.length; i++) {
    const a = atr[i];
    if (a === null) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + mult * a;
    const basicLower = hl2 - mult * a;

    if (i === 0 || atr[i - 1] === null) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      dir = bars[i].close >= hl2 ? 1 : -1;
      direction[i] = dir;
      line[i] = dir === 1 ? finalLower : finalUpper;
      continue;
    }

    const prevClose = bars[i - 1].close;
    finalUpper = basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
    finalLower = basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;

    if (dir === -1 && bars[i].close > finalUpper) {
      dir = 1;
    } else if (dir === 1 && bars[i].close < finalLower) {
      dir = -1;
    }
    direction[i] = dir;
    line[i] = dir === 1 ? finalLower : finalUpper;
  }

  return { line, direction };
}

export function calcZigZag(bars: CandleBar[], pct: number, depth = 1): (number | null)[] {
  const res: (number | null)[] = bars.map(() => null);
  if (bars.length < 3) return res;
  const threshold = Math.max(0.1, Number.isFinite(pct) ? pct : 4) / 100;
  const minDepth = Math.max(1, Math.floor(depth || 1));

  let trend = 0; // 0 = initial, 1 = seeking peak, -1 = seeking trough
  let highIdx = 0;
  let highPrice = bars[0].high;
  let lowIdx = 0;
  let lowPrice = bars[0].low;
  let lastPivotIdx = 0;
  let lastPivotPrice = bars[0].close;

  for (let i = 1; i < bars.length; i++) {
    const hi = bars[i].high;
    const lo = bars[i].low;

    if (trend === 0) {
      if (hi > highPrice) {
        highPrice = hi;
        highIdx = i;
      }
      if (lo < lowPrice) {
        lowPrice = lo;
        lowIdx = i;
      }
      const dropFromPeak = highPrice > 0 ? (highPrice - lo) / highPrice : 0;
      const rallyFromTrough = lowPrice > 0 ? (hi - lowPrice) / lowPrice : 0;

      if (rallyFromTrough >= threshold && (lowIdx <= highIdx || dropFromPeak < threshold)) {
        res[lowIdx] = lowPrice;
        trend = 1;
        lastPivotIdx = i;
        lastPivotPrice = hi;
      } else if (dropFromPeak >= threshold) {
        res[highIdx] = highPrice;
        trend = -1;
        lastPivotIdx = i;
        lastPivotPrice = lo;
      }
      continue;
    }

    if (trend === 1) {
      if (hi >= lastPivotPrice) {
        lastPivotIdx = i;
        lastPivotPrice = hi;
      } else if (
        lastPivotPrice > 0 &&
        (lastPivotPrice - lo) / lastPivotPrice >= threshold &&
        i - lastPivotIdx >= minDepth
      ) {
        res[lastPivotIdx] = lastPivotPrice;
        trend = -1;
        lastPivotIdx = i;
        lastPivotPrice = lo;
      }
    } else {
      if (lo <= lastPivotPrice) {
        lastPivotIdx = i;
        lastPivotPrice = lo;
      } else if (
        lastPivotPrice > 0 &&
        (hi - lastPivotPrice) / lastPivotPrice >= threshold &&
        i - lastPivotIdx >= minDepth
      ) {
        res[lastPivotIdx] = lastPivotPrice;
        trend = 1;
        lastPivotIdx = i;
        lastPivotPrice = hi;
      }
    }
  }

  if (trend !== 0) {
    res[lastPivotIdx] = lastPivotPrice;
  }
  return res;
}

export interface PivotLevels {
  startIdx: number;
  levels: Array<{ label: string; price: number; kind: 'p' | 'r' | 's' }>;
}

export function calcPivotPoints(
  bars: CandleBar[],
  lookback: number,
  type: PivotType = 'classic',
  maxLevel = 2
): PivotLevels | null {
  if (bars.length < 2) return null;
  const period = Math.max(2, Math.floor(lookback || 20));
  const lvlCount = Math.max(1, Math.min(3, Math.floor(maxLevel || 2)));

  // Use prior completed period block, or prior lookback window
  const rem = bars.length % period;
  const curStart =
    bars.length > period
      ? rem === 0
        ? bars.length - period
        : bars.length - rem
      : Math.max(1, Math.floor(bars.length / 2));
  const prevStart = Math.max(0, curStart - period);
  const anchorSlice = bars.slice(prevStart, curStart);
  if (anchorSlice.length === 0) return null;

  let hh = -Infinity;
  let ll = Infinity;
  for (let i = 0; i < anchorSlice.length; i++) {
    if (anchorSlice[i].high > hh) hh = anchorSlice[i].high;
    if (anchorSlice[i].low < ll) ll = anchorSlice[i].low;
  }
  const cc = anchorSlice[anchorSlice.length - 1].close;
  const range = hh - ll;
  const p = (hh + ll + cc) / 3;

  let r1: number;
  let r2: number;
  let r3: number;
  let s1: number;
  let s2: number;
  let s3: number;

  if (type === 'fibonacci') {
    r1 = p + 0.382 * range;
    s1 = p - 0.382 * range;
    r2 = p + 0.618 * range;
    s2 = p - 0.618 * range;
    r3 = p + 1.0 * range;
    s3 = p - 1.0 * range;
  } else if (type === 'camarilla') {
    r1 = cc + (range * 1.1) / 12;
    s1 = cc - (range * 1.1) / 12;
    r2 = cc + (range * 1.1) / 6;
    s2 = cc - (range * 1.1) / 6;
    r3 = cc + (range * 1.1) / 4;
    s3 = cc - (range * 1.1) / 4;
  } else {
    r1 = 2 * p - ll;
    s1 = 2 * p - hh;
    r2 = p + range;
    s2 = p - range;
    r3 = hh + 2 * (p - ll);
    s3 = ll - 2 * (hh - p);
  }

  const levels: PivotLevels['levels'] = [{ label: 'P', price: p, kind: 'p' }];
  const rVals = [r1, r2, r3];
  const sVals = [s1, s2, s3];
  for (let i = 0; i < lvlCount; i++) {
    levels.push({ label: `R${i + 1}`, price: rVals[i], kind: 'r' });
    levels.push({ label: `S${i + 1}`, price: sVals[i], kind: 's' });
  }
  return { startIdx: curStart, levels };
}

export interface KeyZone {
  kind: 'supply' | 'demand';
  top: number;
  bottom: number;
  mid: number;
  startIdx: number;
  touches: number;
}

export function calcKeyZones(
  bars: CandleBar[],
  lookback = 50,
  zonePct = 1.5,
  maxZones = 3
): KeyZone[] {
  if (bars.length < 7) return [];
  const win = Math.max(10, Math.min(bars.length, Math.floor(lookback || 50)));
  const start = bars.length - win;
  const pct = Math.max(0.2, Math.min(8, Number.isFinite(zonePct) ? zonePct : 1.5)) / 100;
  const cap = Math.max(1, Math.min(6, Math.floor(maxZones || 3)));

  const swingLen = 2;
  const highs: { idx: number; price: number }[] = [];
  const lows: { idx: number; price: number }[] = [];

  for (let i = start + swingLen; i < bars.length - swingLen; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - swingLen; j <= i + swingLen; j++) {
      if (j === i) continue;
      if (bars[j].high > bars[i].high) isHigh = false;
      if (bars[j].low < bars[i].low) isLow = false;
    }
    if (isHigh) highs.push({ idx: i, price: bars[i].high });
    if (isLow) lows.push({ idx: i, price: bars[i].low });
  }

  const clusterSwings = (
    pts: { idx: number; price: number }[],
    kind: 'supply' | 'demand'
  ): KeyZone[] => {
    const zones: KeyZone[] = [];
    for (const pt of pts) {
      const match = zones.find((z) => Math.abs(pt.price - z.mid) / z.mid <= pct);
      if (match) {
        match.top = Math.max(match.top, pt.price * (1 + pct * 0.25));
        match.bottom = Math.min(match.bottom, pt.price * (1 - pct * 0.25));
        match.mid = (match.top + match.bottom) / 2;
        match.touches += 1;
        match.startIdx = Math.min(match.startIdx, pt.idx);
      } else {
        const half = pt.price * pct * 0.45;
        zones.push({
          kind,
          top: pt.price + half,
          bottom: pt.price - half,
          mid: pt.price,
          startIdx: pt.idx,
          touches: 1,
        });
      }
    }
    return zones
      .sort((a, b) => b.touches - a.touches || b.startIdx - a.startIdx)
      .slice(0, cap);
  };

  return [...clusterSwings(highs, 'supply'), ...clusterSwings(lows, 'demand')];
}

export function calcDonchian(bars: CandleBar[], length = 20) {
  const len = Math.max(1, Math.floor(length || 20));
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  const mid: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < len - 1) {
      upper.push(null);
      lower.push(null);
      mid.push(null);
      continue;
    }
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - len + 1; j <= i; j++) {
      if (bars[j].high > hh) hh = bars[j].high;
      if (bars[j].low < ll) ll = bars[j].low;
    }
    upper.push(hh);
    lower.push(ll);
    mid.push((hh + ll) / 2);
  }
  return { upper, mid, lower };
}

export function calcKeltner(
  bars: CandleBar[],
  length = 20,
  mult = 2,
  atrLen = 10,
  source: IndicatorSource = 'close'
) {
  const len = Math.max(1, Math.floor(length || 20));
  const m = Number.isFinite(mult) ? Math.max(0.1, mult) : 2;
  const mid = calcEMA(bars, len, source);
  const atr = calcATR(bars, atrLen);
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (mid[i] === null || atr[i] === null) {
      upper.push(null);
      lower.push(null);
    } else {
      upper.push(mid[i]! + m * atr[i]!);
      lower.push(mid[i]! - m * atr[i]!);
    }
  }
  return { upper, mid, lower };
}

export function calcIchimoku(
  bars: CandleBar[],
  tenkanLen = 9,
  kijunLen = 26,
  senkouBLen = 52,
  displacement = 26
) {
  const n = bars.length;
  const tLen = Math.max(1, Math.floor(tenkanLen || 9));
  const kLen = Math.max(1, Math.floor(kijunLen || 26));
  const bLen = Math.max(1, Math.floor(senkouBLen || 52));
  const disp = Math.max(1, Math.floor(displacement || 26));

  const donchianMid = (len: number): (number | null)[] =>
    bars.map((_, i) => {
      if (i < len - 1) return null;
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - len + 1; j <= i; j++) {
        if (bars[j].high > hh) hh = bars[j].high;
        if (bars[j].low < ll) ll = bars[j].low;
      }
      return (hh + ll) / 2;
    });

  const tenkan = donchianMid(tLen);
  const kijun = donchianMid(kLen);
  const rawSenkouB = donchianMid(bLen);

  const senkouA: (number | null)[] = new Array(n).fill(null);
  const senkouB: (number | null)[] = new Array(n).fill(null);
  const chikou: (number | null)[] = new Array(n).fill(null);
  const shift = disp - 1;

  for (let i = 0; i < n; i++) {
    const srcIdx = i - shift;
    if (srcIdx >= 0) {
      if (tenkan[srcIdx] !== null && kijun[srcIdx] !== null) {
        senkouA[i] = (tenkan[srcIdx]! + kijun[srcIdx]!) / 2;
      }
      senkouB[i] = rawSenkouB[srcIdx];
    }
    if (i + shift < n) {
      chikou[i] = bars[i + shift].close;
    }
  }

  return { tenkan, kijun, senkouA, senkouB, chikou };
}

export function calcParabolicSAR(bars: CandleBar[], start = 0.02, step = 0.02, max = 0.2) {
  const n = bars.length;
  const sar: (number | null)[] = new Array(n).fill(null);
  const direction: (1 | -1 | 0)[] = new Array(n).fill(0);
  if (n < 2) return { sar, direction };

  const afStart = clampFloat(start, 0.001, 0.5, 0.02);
  const afStep = clampFloat(step, 0.001, 0.5, 0.02);
  const afMax = clampFloat(max, afStart, 1, 0.2);

  let isUp = bars[1].close >= bars[0].close;
  let af = afStart;
  let ep = isUp ? Math.max(bars[0].high, bars[1].high) : Math.min(bars[0].low, bars[1].low);
  let curSar = isUp ? Math.min(bars[0].low, bars[1].low) : Math.max(bars[0].high, bars[1].high);

  sar[1] = curSar;
  direction[1] = isUp ? 1 : -1;

  for (let i = 2; i < n; i++) {
    let nextSar = curSar + af * (ep - curSar);
    if (isUp) {
      nextSar = Math.min(nextSar, bars[i - 1].low, bars[i - 2].low);
      if (bars[i].low < nextSar) {
        isUp = false;
        nextSar = ep;
        ep = bars[i].low;
        af = afStart;
      } else {
        if (bars[i].high > ep) {
          ep = bars[i].high;
          af = Math.min(afMax, af + afStep);
        }
      }
    } else {
      nextSar = Math.max(nextSar, bars[i - 1].high, bars[i - 2].high);
      if (bars[i].high > nextSar) {
        isUp = true;
        nextSar = ep;
        ep = bars[i].high;
        af = afStart;
      } else {
        if (bars[i].low < ep) {
          ep = bars[i].low;
          af = Math.min(afMax, af + afStep);
        }
      }
    }
    curSar = nextSar;
    sar[i] = curSar;
    direction[i] = isUp ? 1 : -1;
  }

  return { sar, direction };
}

export function calcCCI(bars: CandleBar[], length = 20): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 20));
  const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
  const sma = calcSMAFromValues(tp, len);
  const out: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    const m = sma[i];
    if (m === null) {
      out.push(null);
      continue;
    }
    let devSum = 0;
    for (let j = i - len + 1; j <= i; j++) {
      devSum += Math.abs(tp[j] - m);
    }
    const md = devSum / len;
    out.push(md === 0 ? 0 : (tp[i] - m) / (0.015 * md));
  }
  return out;
}

export function calcWilliamsR(bars: CandleBar[], length = 14): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 14));
  const out: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < len - 1) {
      out.push(null);
      continue;
    }
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - len + 1; j <= i; j++) {
      if (bars[j].high > hh) hh = bars[j].high;
      if (bars[j].low < ll) ll = bars[j].low;
    }
    out.push(hh === ll ? -50 : ((hh - bars[i].close) / (hh - ll)) * -100);
  }
  return out;
}

export function calcMFI(bars: CandleBar[], length = 14): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 14));
  const n = bars.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n <= len) return out;

  const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
  const posMf: number[] = new Array(n).fill(0);
  const negMf: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const raw = tp[i] * Math.max(0, bars[i].volume);
    if (tp[i] > tp[i - 1]) posMf[i] = raw;
    else if (tp[i] < tp[i - 1]) negMf[i] = raw;
  }

  for (let i = len; i < n; i++) {
    let pSum = 0;
    let nSum = 0;
    for (let j = i - len + 1; j <= i; j++) {
      pSum += posMf[j];
      nSum += negMf[j];
    }
    if (nSum === 0 && pSum === 0) out[i] = 50;
    else if (nSum === 0) out[i] = 100;
    else if (pSum === 0) out[i] = 0;
    else out[i] = 100 - 100 / (1 + pSum / nSum);
  }
  return out;
}

export function calcROC(
  bars: CandleBar[],
  length = 9,
  source: IndicatorSource = 'close'
): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 9));
  const values = bars.map((b) => getBarSource(b, source));
  return values.map((v, i) => {
    if (i < len) return null;
    const prev = values[i - len];
    return prev === 0 ? 0 : ((v - prev) / prev) * 100;
  });
}

export function calcCMF(bars: CandleBar[], length = 20): (number | null)[] {
  const len = Math.max(1, Math.floor(length || 20));
  const out: (number | null)[] = [];
  const mfv = bars.map((b) => {
    const range = b.high - b.low;
    const mfm = range === 0 ? 0 : (b.close - b.low - (b.high - b.close)) / range;
    return mfm * Math.max(0, b.volume);
  });
  for (let i = 0; i < bars.length; i++) {
    if (i < len - 1) {
      out.push(null);
      continue;
    }
    let mfvSum = 0;
    let volSum = 0;
    for (let j = i - len + 1; j <= i; j++) {
      mfvSum += mfv[j];
      volSum += Math.max(0, bars[j].volume);
    }
    out.push(volSum === 0 ? 0 : mfvSum / volSum);
  }
  return out;
}

export function defaultIndicator(kind: IndicatorKind): IndicatorConfig {
  const id = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  switch (kind) {
    case 'MA':
      return {
        id,
        kind,
        name: 'Moving Average',
        placement: 'overlay',
        enabled: true,
        color: '#2962FF',
        length: 44,
        param2: 0,
        param3: 0,
        maType: 'SMA',
        source: 'close',
        lineWidth: 1.8,
      };
    case 'BB':
      return {
        id,
        kind,
        name: 'Bollinger Bands',
        placement: 'overlay',
        enabled: true,
        color: '#FF9800',
        length: 20,
        param2: 2,
        param3: 0,
        source: 'close',
        lineWidth: 1.3,
      };
    case 'VWAP':
      return {
        id,
        kind,
        name: 'VWAP',
        placement: 'overlay',
        enabled: true,
        color: '#FF9800',
        secondaryColor: '#2962FF',
        length: 14,
        param2: 0,
        param3: 0,
        lineWidth: 1.7,
      };
    case 'SUPERTREND':
      return {
        id,
        kind,
        name: 'Supertrend',
        placement: 'overlay',
        enabled: true,
        color: '#26A69A',
        secondaryColor: '#EF5350',
        length: 10,
        param2: 3,
        param3: 0,
        lineWidth: 1.8,
      };
    case 'ICHIMOKU':
      return {
        id,
        kind,
        name: 'Ichimoku Cloud',
        placement: 'overlay',
        enabled: true,
        color: '#2962FF',
        secondaryColor: '#B71C1C',
        length: 9,
        param2: 26,
        param3: 52,
        lineWidth: 1.3,
      };
    case 'PSAR':
      return {
        id,
        kind,
        name: 'Parabolic SAR',
        placement: 'overlay',
        enabled: true,
        color: '#2962FF',
        length: 20,
        param2: 0.02,
        param3: 0.2,
        lineWidth: 1.6,
      };
    case 'DONCHIAN':
      return {
        id,
        kind,
        name: 'Donchian Channels',
        placement: 'overlay',
        enabled: true,
        color: '#2962FF',
        length: 20,
        param2: 0,
        param3: 0,
        lineWidth: 1.3,
      };
    case 'KELTNER':
      return {
        id,
        kind,
        name: 'Keltner Channels',
        placement: 'overlay',
        enabled: true,
        color: '#00BCD4',
        length: 20,
        param2: 2,
        param3: 10,
        source: 'close',
        lineWidth: 1.3,
      };
    case 'PIVOT':
      return {
        id,
        kind,
        name: 'Pivot Points',
        placement: 'overlay',
        enabled: true,
        color: '#AB47BC',
        length: 20,
        param2: 2,
        param3: 0,
        pivotType: 'classic',
        lineWidth: 1.2,
      };
    case 'ZIGZAG':
      return {
        id,
        kind,
        name: 'ZigZag',
        placement: 'overlay',
        enabled: true,
        color: '#26A69A',
        length: 5,
        param2: 4,
        param3: 0,
        lineWidth: 1.8,
      };
    case 'KEYZONE':
      return {
        id,
        kind,
        name: 'KeyZone S/R',
        placement: 'overlay',
        enabled: true,
        color: '#EF5350',
        secondaryColor: '#26A69A',
        length: 50,
        param2: 1.5,
        param3: 3,
        lineWidth: 1.2,
      };
    case 'RSI':
      return {
        id,
        kind,
        name: 'RSI',
        placement: 'below',
        enabled: true,
        color: '#7E57C2',
        length: 14,
        param2: 70,
        param3: 30,
        source: 'close',
        lineWidth: 1.6,
      };
    case 'MACD':
      return {
        id,
        kind,
        name: 'MACD',
        placement: 'below',
        enabled: true,
        color: '#2962FF',
        secondaryColor: '#FF6D00',
        length: 12,
        param2: 26,
        param3: 9,
        fastLength: 12,
        slowLength: 26,
        signalLength: 9,
        source: 'close',
        lineWidth: 1.5,
      };
    case 'ADX':
      return {
        id,
        kind,
        name: 'ADX / DMI',
        placement: 'below',
        enabled: true,
        color: '#26C6DA',
        secondaryColor: '#26A69A',
        tertiaryColor: '#EF5350',
        length: 14,
        adxSmoothing: 14,
        param2: 25,
        param3: 0,
        lineWidth: 1.6,
      };
    case 'SCO':
      return {
        id,
        kind,
        name: 'Stochastic',
        placement: 'below',
        enabled: true,
        color: '#2962FF',
        secondaryColor: '#FF6D00',
        length: 14,
        smoothK: 1,
        smoothD: 3,
        param2: 80,
        param3: 20,
        lineWidth: 1.5,
      };
    case 'CCI':
      return {
        id,
        kind,
        name: 'CCI',
        placement: 'below',
        enabled: true,
        color: '#2962FF',
        length: 20,
        param2: 100,
        param3: -100,
        lineWidth: 1.6,
      };
    case 'WILLR':
      return {
        id,
        kind,
        name: 'Williams %R',
        placement: 'below',
        enabled: true,
        color: '#7E57C2',
        length: 14,
        param2: -20,
        param3: -80,
        lineWidth: 1.6,
      };
    case 'MFI':
      return {
        id,
        kind,
        name: 'Money Flow Index',
        placement: 'below',
        enabled: true,
        color: '#7E57C2',
        length: 14,
        param2: 80,
        param3: 20,
        lineWidth: 1.6,
      };
    case 'ROC':
      return {
        id,
        kind,
        name: 'Rate of Change',
        placement: 'below',
        enabled: true,
        color: '#2962FF',
        length: 9,
        param2: 0,
        param3: 0,
        source: 'close',
        lineWidth: 1.6,
      };
    case 'ATR':
      return {
        id,
        kind,
        name: 'ATR',
        placement: 'below',
        enabled: true,
        color: '#FF7043',
        length: 14,
        param2: 0,
        param3: 0,
        lineWidth: 1.6,
      };
    case 'OBV':
      return {
        id,
        kind,
        name: 'OBV',
        placement: 'below',
        enabled: true,
        color: '#26A69A',
        length: 20,
        param2: 0,
        param3: 0,
        lineWidth: 1.6,
      };
    case 'CMF':
      return {
        id,
        kind,
        name: 'Chaikin Money Flow',
        placement: 'below',
        enabled: true,
        color: '#43A047',
        length: 20,
        param2: 0,
        param3: 0,
        lineWidth: 1.6,
      };
  }
}

export function normalizeIndicatorConfig(raw: IndicatorConfig): IndicatorConfig {
  const def = defaultIndicator(raw.kind);
  const merged: IndicatorConfig = {
    ...def,
    ...raw,
    enabled: raw.enabled ?? true,
    color: raw.color || def.color,
    source: raw.source ?? def.source,
    lineWidth: clampFloat(raw.lineWidth, 0.8, 4, def.lineWidth ?? 1.5),
  };

  switch (merged.kind) {
    case 'MA':
      merged.length = clampInt(merged.length, 1, 500, 44);
      merged.maType = merged.maType ?? 'SMA';
      merged.placement = 'overlay';
      break;
    case 'BB':
      merged.length = clampInt(merged.length, 2, 500, 20);
      merged.param2 = clampFloat(merged.param2, 0.1, 10, 2);
      merged.placement = 'overlay';
      break;
    case 'VWAP':
      merged.param2 = clampFloat(merged.param2, 0, 5, 0);
      merged.placement = 'overlay';
      break;
    case 'SUPERTREND':
      merged.length = clampInt(merged.length, 1, 200, 10);
      merged.param2 = clampFloat(merged.param2, 0.1, 20, 3);
      merged.placement = 'overlay';
      break;
    case 'ICHIMOKU':
      merged.length = clampInt(merged.length, 2, 100, 9);
      merged.param2 = clampInt(merged.param2, 2, 200, 26);
      merged.param3 = clampInt(merged.param3, 2, 300, 52);
      merged.placement = 'overlay';
      break;
    case 'PSAR':
      merged.param2 = clampFloat(merged.param2, 0.005, 0.2, 0.02);
      merged.param3 = clampFloat(merged.param3, merged.param2, 0.5, 0.2);
      merged.placement = 'overlay';
      break;
    case 'DONCHIAN':
      merged.length = clampInt(merged.length, 2, 500, 20);
      merged.placement = 'overlay';
      break;
    case 'KELTNER':
      merged.length = clampInt(merged.length, 2, 500, 20);
      merged.param2 = clampFloat(merged.param2, 0.1, 10, 2);
      merged.param3 = clampInt(merged.param3, 1, 200, 10);
      merged.placement = 'overlay';
      break;
    case 'PIVOT':
      merged.length = clampInt(merged.length, 2, 250, 20);
      merged.param2 = clampInt(merged.param2, 1, 3, 2);
      merged.pivotType = merged.pivotType ?? 'classic';
      merged.placement = 'overlay';
      break;
    case 'ZIGZAG':
      merged.length = clampInt(merged.length, 1, 100, 5);
      merged.param2 = clampFloat(merged.param2, 0.1, 50, 4);
      merged.placement = 'overlay';
      break;
    case 'KEYZONE':
      merged.length = clampInt(merged.length, 10, 500, 50);
      merged.param2 = clampFloat(merged.param2, 0.2, 8, 1.5);
      merged.param3 = clampInt(merged.param3, 1, 6, 3);
      merged.placement = 'overlay';
      break;
    case 'RSI': {
      merged.length = clampInt(merged.length, 1, 200, 14);
      const ob = clampFloat(merged.param2, 50, 99, 70);
      const os = clampFloat(merged.param3, 1, ob - 1, 30);
      merged.param2 = ob;
      merged.param3 = os;
      merged.placement = 'below';
      break;
    }
    case 'MACD': {
      const fast = clampInt(merged.fastLength ?? merged.length, 1, 200, 12);
      const slow = clampInt(merged.slowLength ?? merged.param2, fast + 1, 300, Math.max(fast + 1, 26));
      const sig = clampInt(merged.signalLength ?? merged.param3, 1, 100, 9);
      merged.fastLength = fast;
      merged.slowLength = slow;
      merged.signalLength = sig;
      merged.length = fast;
      merged.param2 = slow;
      merged.param3 = sig;
      merged.placement = 'below';
      break;
    }
    case 'ADX':
      merged.length = clampInt(merged.length, 1, 200, 14);
      merged.adxSmoothing = clampInt(merged.adxSmoothing ?? merged.length, 1, 200, merged.length);
      merged.param2 = clampFloat(merged.param2, 5, 80, 25);
      merged.placement = 'below';
      break;
    case 'SCO': {
      merged.length = clampInt(merged.length, 1, 200, 14);
      const isLegacy = raw.smoothD === undefined && raw.smoothK === undefined;
      merged.smoothK = clampInt(raw.smoothK, 1, 50, 1);
      merged.smoothD = clampInt(raw.smoothD, 1, 50, isLegacy ? 3 : 3);
      const ob = clampFloat(merged.param2, 50, 99, 80);
      const os = clampFloat(merged.param3, 1, ob - 1, 20);
      merged.param2 = ob;
      merged.param3 = os;
      merged.placement = 'below';
      break;
    }
    case 'CCI': {
      merged.length = clampInt(merged.length, 2, 200, 20);
      const ob = clampFloat(merged.param2, 20, 400, 100);
      const os = clampFloat(merged.param3, -400, -20, -100);
      merged.param2 = ob;
      merged.param3 = os;
      merged.placement = 'below';
      break;
    }
    case 'WILLR': {
      merged.length = clampInt(merged.length, 1, 200, 14);
      const ob = clampFloat(merged.param2, -49, -1, -20);
      const os = clampFloat(merged.param3, -99, ob - 1, -80);
      merged.param2 = ob;
      merged.param3 = os;
      merged.placement = 'below';
      break;
    }
    case 'MFI': {
      merged.length = clampInt(merged.length, 1, 200, 14);
      const ob = clampFloat(merged.param2, 50, 99, 80);
      const os = clampFloat(merged.param3, 1, ob - 1, 20);
      merged.param2 = ob;
      merged.param3 = os;
      merged.placement = 'below';
      break;
    }
    case 'ROC':
      merged.length = clampInt(merged.length, 1, 200, 9);
      merged.placement = 'below';
      break;
    case 'ATR':
      merged.length = clampInt(merged.length, 1, 200, 14);
      merged.placement = 'below';
      break;
    case 'OBV':
      merged.length = clampInt(merged.length, 1, 200, 20);
      merged.placement = 'below';
      break;
    case 'CMF':
      merged.length = clampInt(merged.length, 1, 200, 20);
      merged.placement = 'below';
      break;
  }

  return merged;
}

export function formatIndicatorTitle(raw: IndicatorConfig): string {
  const ind = normalizeIndicatorConfig(raw);
  switch (ind.kind) {
    case 'MA':
      return `${ind.maType ?? 'SMA'} (${ind.length})`;
    case 'BB':
      return `BB (${ind.length}, ${ind.param2})`;
    case 'VWAP':
      return ind.param2 > 0 ? `VWAP (${ind.param2}σ)` : 'VWAP';
    case 'SUPERTREND':
      return `Supertrend (${ind.length}, ${ind.param2})`;
    case 'ICHIMOKU':
      return `Ichimoku (${ind.length}, ${ind.param2}, ${ind.param3})`;
    case 'PSAR':
      return `PSAR (${ind.param2}, ${ind.param3})`;
    case 'DONCHIAN':
      return `Donchian (${ind.length})`;
    case 'KELTNER':
      return `Keltner (${ind.length}, ${ind.param2})`;
    case 'PIVOT': {
      const t = ind.pivotType ?? 'classic';
      const cap = t.charAt(0).toUpperCase() + t.slice(1);
      return `Pivot ${cap} (${ind.length})`;
    }
    case 'ZIGZAG':
      return `ZigZag (${ind.param2}%, ${ind.length})`;
    case 'KEYZONE':
      return `KeyZone S/R (${ind.length})`;
    case 'RSI':
      return `RSI (${ind.length})`;
    case 'MACD':
      return `MACD (${ind.fastLength}, ${ind.slowLength}, ${ind.signalLength})`;
    case 'ADX':
      return `ADX (${ind.length}, ${ind.adxSmoothing})`;
    case 'SCO':
      return `Stoch (${ind.length}, ${ind.smoothK}, ${ind.smoothD})`;
    case 'CCI':
      return `CCI (${ind.length})`;
    case 'WILLR':
      return `Williams %R (${ind.length})`;
    case 'MFI':
      return `MFI (${ind.length})`;
    case 'ROC':
      return `ROC (${ind.length})`;
    case 'ATR':
      return `ATR (${ind.length})`;
    case 'OBV':
      return 'OBV';
    case 'CMF':
      return `CMF (${ind.length})`;
  }
}
