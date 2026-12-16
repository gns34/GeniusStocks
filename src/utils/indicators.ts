import { CandleBar, IndicatorConfig } from '../types';

export function calcSMA(bars: CandleBar[], length: number): (number | null)[] {
  const res: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= length) sum -= bars[i - length].close;
    res.push(i >= length - 1 ? sum / length : null);
  }
  return res;
}

export function calcEMA(bars: CandleBar[], length: number): (number | null)[] {
  const res: (number | null)[] = [];
  const k = 2 / (length + 1);
  let ema: number | null = null;
  for (let i = 0; i < bars.length; i++) {
    if (i < length - 1) {
      res.push(null);
    } else if (i === length - 1) {
      let sum = 0;
      for (let j = 0; j < length; j++) sum += bars[j].close;
      ema = sum / length;
      res.push(ema);
    } else {
      ema = bars[i].close * k + (ema ?? bars[i].close) * (1 - k);
      res.push(ema);
    }
  }
  return res;
}

export function calcBollinger(bars: CandleBar[], length: number, stdMult: number) {
  const mid = calcSMA(bars, length);
  const upper: (number | null)[] = [];
  const lower: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    const m = mid[i];
    if (m === null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    let sq = 0;
    for (let j = i - length + 1; j <= i; j++) {
      const diff = bars[j].close - m;
      sq += diff * diff;
    }
    const sd = Math.sqrt(sq / length);
    upper.push(m + stdMult * sd);
    lower.push(m - stdMult * sd);
  }
  return { mid, upper, lower };
}

export function calcRSI(bars: CandleBar[], length: number): (number | null)[] {
  const res: (number | null)[] = [];
  if (bars.length === 0) return res;
  res.push(null);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < bars.length; i++) {
    const chg = bars[i].close - bars[i - 1].close;
    const gain = chg > 0 ? chg : 0;
    const loss = chg < 0 ? -chg : 0;
    if (i < length) {
      avgGain += gain;
      avgLoss += loss;
      res.push(null);
    } else if (i === length) {
      avgGain = (avgGain + gain) / length;
      avgLoss = (avgLoss + loss) / length;
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      res.push(100 - 100 / (1 + rs));
    } else {
      avgGain = (avgGain * (length - 1) + gain) / length;
      avgLoss = (avgLoss * (length - 1) + loss) / length;
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      res.push(100 - 100 / (1 + rs));
    }
  }
  return res;
}

export function calcStochastic(bars: CandleBar[], kLen: number, dLen: number) {
  const kLine: (number | null)[] = [];
  for (let i = 0; i < bars.length; i++) {
    if (i < kLen - 1) {
      kLine.push(null);
      continue;
    }
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kLen + 1; j <= i; j++) {
      if (bars[j].high > hh) hh = bars[j].high;
      if (bars[j].low < ll) ll = bars[j].low;
    }
    const val = hh === ll ? 50 : ((bars[i].close - ll) / (hh - ll)) * 100;
    kLine.push(val);
  }
  const dLine: (number | null)[] = kLine.map((_, i) => {
    if (i < kLen - 1 + dLen - 1) return null;
    let sum = 0;
    for (let j = i - dLen + 1; j <= i; j++) {
      sum += kLine[j] ?? 50;
    }
    return sum / dLen;
  });
  return { kLine, dLine };
}

export function calcADX(bars: CandleBar[], length: number): (number | null)[] {
  const res: (number | null)[] = [];
  if (bars.length < length + 2) return bars.map(() => null);
  const trs: number[] = [0];
  const pdm: number[] = [0];
  const ndm: number[] = [0];
  for (let i = 1; i < bars.length; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    pdm.push(up > dn && up > 0 ? up : 0);
    ndm.push(dn > up && dn > 0 ? dn : 0);
    trs.push(
      Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - bars[i - 1].close),
        Math.abs(bars[i].low - bars[i - 1].close)
      )
    );
  }
  for (let i = 0; i < bars.length; i++) {
    if (i < length) {
      res.push(null);
      continue;
    }
    let atr = 0, p = 0, n = 0;
    for (let j = i - length + 1; j <= i; j++) {
      atr += trs[j];
      p += pdm[j];
      n += ndm[j];
    }
    const pdi = atr === 0 ? 0 : (p / atr) * 100;
    const ndi = atr === 0 ? 0 : (n / atr) * 100;
    const dx = pdi + ndi === 0 ? 0 : (Math.abs(pdi - ndi) / (pdi + ndi)) * 100;
    res.push(dx);
  }
  return res;
}

export function calcZigZag(bars: CandleBar[], pct: number): (number | null)[] {
  const res: (number | null)[] = bars.map(() => null);
  if (bars.length < 3) return res;
  const threshold = Math.max(0.5, pct) / 100;
  let lastPivotIdx = 0;
  let lastPivotPrice = bars[0].close;
  let trend = 0;
  res[0] = lastPivotPrice;
  for (let i = 1; i < bars.length; i++) {
    const hi = bars[i].high;
    const lo = bars[i].low;
    if (trend >= 0) {
      if (hi > lastPivotPrice) {
        res[lastPivotIdx] = null;
        lastPivotIdx = i;
        lastPivotPrice = hi;
        res[i] = hi;
      } else if ((lastPivotPrice - lo) / lastPivotPrice >= threshold) {
        trend = -1;
        lastPivotIdx = i;
        lastPivotPrice = lo;
        res[i] = lo;
      }
    } else {
      if (lo < lastPivotPrice) {
        res[lastPivotIdx] = null;
        lastPivotIdx = i;
        lastPivotPrice = lo;
        res[i] = lo;
      } else if ((hi - lastPivotPrice) / lastPivotPrice >= threshold) {
        trend = 1;
        lastPivotIdx = i;
        lastPivotPrice = hi;
        res[i] = hi;
      }
    }
  }
  return res;
}

export function defaultIndicator(kind: IndicatorConfig['kind']): IndicatorConfig {
  const id = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  switch (kind) {
    case 'MA':
      return { id, kind, name: 'Moving Average', placement: 'overlay', enabled: true, color: '#2962FF', length: 20, param2: 0, param3: 0, maType: 'SMA' };
    case 'BB':
      return { id, kind, name: 'Bollinger Bands', placement: 'overlay', enabled: true, color: '#FF9800', length: 20, param2: 2, param3: 0 };
    case 'PIVOT':
      return { id, kind, name: 'Pivot Points', placement: 'overlay', enabled: true, color: '#AB47BC', length: 20, param2: 1, param3: 0 };
    case 'ZIGZAG':
      return { id, kind, name: 'ZigZag', placement: 'overlay', enabled: true, color: '#26A69A', length: 5, param2: 4, param3: 0 };
    case 'KEYZONE':
      return { id, kind, name: 'KeyZone S/R', placement: 'overlay', enabled: true, color: '#EF5350', length: 30, param2: 2, param3: 0 };
    case 'RSI':
      return { id, kind, name: 'RSI', placement: 'below', enabled: true, color: '#7E57C2', length: 14, param2: 70, param3: 30 };
    case 'ADX':
      return { id, kind, name: 'ADX', placement: 'below', enabled: true, color: '#26C6DA', length: 14, param2: 25, param3: 0 };
    case 'SCO':
      return { id, kind, name: 'Stochastic (SCO)', placement: 'below', enabled: true, color: '#42A5F5', length: 14, param2: 80, param3: 20 };
  }
}
