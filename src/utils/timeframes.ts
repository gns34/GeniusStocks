import { CandleBar, ChartSettings } from '../types';

export type Timeframe = ChartSettings['timeframe'];

export function isIntradayTimeframe(tf: Timeframe): boolean {
  return tf === '1m' || tf === '5m' || tf === '15m' || tf === '1H';
}

function weekStartKey(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMon);
  return dt.toISOString().slice(0, 10);
}

/**
 * Aggregates daily OHLCV bars into Monday-to-Friday weekly bars.
 */
export function aggregateDailyToWeekly(dailyBars: CandleBar[]): CandleBar[] {
  if (dailyBars.length === 0) return [];
  const groups = new Map<string, CandleBar>();
  for (const bar of dailyBars) {
    const key = weekStartKey(bar.date);
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { ...bar });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume += bar.volume;
      existing.oi = bar.oi;
    }
  }
  return Array.from(groups.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function seededRand(seedStr: string): () => number {
  let s = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    s ^= seedStr.charCodeAt(i);
    s = Math.imul(s, 16777619);
  }
  let state = (Math.abs(s) % 2147483646) + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

function formatSlotTime(minutesFromMidnight: number): string {
  const hh = String(Math.floor(minutesFromMidnight / 60)).padStart(2, '0');
  const mm = String(minutesFromMidnight % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Fallback intraday bar synthesis anchored to real/cached daily OHLCV bars.
 * Used only when delayed intraday API data is unavailable or for custom CSV symbols.
 */
export function synthesizeIntradayFromDaily(
  symbol: string,
  timeframe: Exclude<Timeframe, 'D' | 'W'>,
  dailyBars: CandleBar[]
): CandleBar[] {
  if (dailyBars.length === 0) return [];

  const stepMins =
    timeframe === '1m' ? 1 : timeframe === '5m' ? 5 : timeframe === '15m' ? 15 : 60;
  const slotsPerDay = timeframe === '1H' ? 7 : Math.floor(375 / stepMins);
  const daysNeeded =
    timeframe === '1m' ? 1 : timeframe === '5m' ? 4 : timeframe === '15m' ? 12 : 40;
  const recentDays = dailyBars.slice(-daysNeeded);

  const result: CandleBar[] = [];
  const startMin = 9 * 60 + 15; // 09:15 IST

  for (const day of recentDays) {
    const dayDate = day.date.slice(0, 10);
    const rand = seededRand(`${symbol}:${timeframe}:${dayDate}`);
    const span = Math.max(0.05, day.high - day.low);

    // Choose which slots hit the day's high and low
    const firstIsHigh = rand() > 0.5;
    const pivot1 = Math.max(1, Math.min(slotsPerDay - 2, Math.floor(rand() * (slotsPerDay * 0.45)) + 1));
    const pivot2 = Math.max(pivot1 + 1, Math.min(slotsPerDay - 1, Math.floor(slotsPerDay * 0.55 + rand() * (slotsPerDay * 0.4))));
    const highSlot = firstIsHigh ? pivot1 : pivot2;
    const lowSlot = firstIsHigh ? pivot2 : pivot1;

    const weights: number[] = [];
    let weightSum = 0;
    for (let i = 0; i < slotsPerDay; i++) {
      // U-shaped intraday volume profile
      const edgeBias = 1 + 0.8 * Math.pow((2 * i) / Math.max(1, slotsPerDay - 1) - 1, 2);
      const w = edgeBias * (0.6 + rand() * 0.8);
      weights.push(w);
      weightSum += w;
    }

    let prevClose = day.open;
    for (let i = 0; i < slotsPerDay; i++) {
      const open = prevClose;
      let targetClose: number;
      if (i === slotsPerDay - 1) {
        targetClose = day.close;
      } else if (i === highSlot) {
        targetClose = day.high - span * (0.04 + rand() * 0.12);
      } else if (i === lowSlot) {
        targetClose = day.low + span * (0.04 + rand() * 0.12);
      } else {
        // Mean-reverting path between day's open->close and high/low bounds
        const progress = (i + 1) / slotsPerDay;
        const anchor = day.open + (day.close - day.open) * progress;
        const jitter = (rand() - 0.5) * span * 0.38;
        targetClose = Math.max(day.low, Math.min(day.high, anchor + jitter));
      }

      const wickUp = rand() * span * 0.12;
      const wickDn = rand() * span * 0.12;
      let high = Math.min(day.high, Math.max(open, targetClose) + wickUp);
      let low = Math.max(day.low, Math.min(open, targetClose) - wickDn);
      if (i === highSlot) high = day.high;
      if (i === lowSlot) low = day.low;
      high = Math.max(high, open, targetClose);
      low = Math.min(low, open, targetClose);

      const barVol = Math.max(1, Math.round((day.volume * weights[i]) / Math.max(1, weightSum)));
      result.push({
        date: `${dayDate} ${formatSlotTime(startMin + i * stepMins)}`,
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(targetClose.toFixed(2)),
        volume: barVol,
        oi: day.oi,
      });
      prevClose = targetClose;
    }
  }

  return result;
}
