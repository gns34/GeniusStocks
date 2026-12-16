import type { IndianMarketApiStatus } from '../types';

export type IndianMarketPhase = 'OPEN' | 'PRE_OPEN' | 'HOLIDAY' | 'WEEKEND' | 'CLOSED';

export interface IstClockParts {
  dateStr: string;
  dateLabel: string;
  timeStr: string;
  weekdayShort: string;
  isWeekend: boolean;
  secondsSinceMidnight: number;
}

export interface IndianMarketStatusInfo {
  isOpen: boolean;
  phase: IndianMarketPhase;
  badgeText: 'LIVE' | 'PRE-OPEN' | 'HOLIDAY' | 'CLOSED';
  reason: string;
  holidayName: string | null;
  nextHoliday: { date: string; name: string } | null;
  sourceLabel: 'NSE Live' | 'IST Schedule';
}

/** Official NSE Capital Market weekday trading holidays (2026). */
export const DEFAULT_NSE_HOLIDAYS: Record<string, string> = {
  '2026-01-26': 'Republic Day',
  '2026-03-03': 'Holi',
  '2026-03-26': 'Shri Ram Navami',
  '2026-03-31': 'Shri Mahavir Jayanti',
  '2026-04-03': 'Good Friday',
  '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2026-05-01': 'Maharashtra Day',
  '2026-05-28': 'Bakri Id',
  '2026-06-26': 'Muharram',
  '2026-09-14': 'Ganesh Chaturthi',
  '2026-10-02': 'Mahatma Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-10': 'Diwali-Balipratipada',
  '2026-11-24': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2026-12-25': 'Christmas',
};

const PRE_OPEN_START_SEC = 9 * 3600; // 09:00:00 IST
const MARKET_OPEN_SEC = 9 * 3600 + 15 * 60; // 09:15:00 IST
const MARKET_CLOSE_SEC = 15 * 3600 + 30 * 60; // 15:30:00 IST
const LIVE_API_STALE_MS = 3 * 60 * 1000;

const istPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const istDateLabelFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** Extracts Indian Standard Time (IST / Asia/Kolkata) calendar and clock fields. */
export function getIstParts(now: Date): IstClockParts {
  const parts = istPartsFormatter.formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const weekdayShort = get('weekday');
  const hourStr = get('hour').padStart(2, '0');
  const minuteStr = get('minute').padStart(2, '0');
  const secondStr = get('second').padStart(2, '0');

  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  const second = Number(secondStr);

  return {
    dateStr: `${year}-${month}-${day}`,
    dateLabel: istDateLabelFormatter.format(now),
    timeStr: `${hourStr}:${minuteStr}:${secondStr}`,
    weekdayShort,
    isWeekend: weekdayShort === 'Sat' || weekdayShort === 'Sun',
    secondsSinceMidnight: hour * 3600 + minute * 60 + second,
  };
}

function findNextHoliday(
  currentDateStr: string,
  holidays: Record<string, string>
): { date: string; name: string } | null {
  const upcoming = Object.entries(holidays)
    .filter(([date]) => date >= currentDateStr)
    .sort(([a], [b]) => a.localeCompare(b));
  if (upcoming.length === 0) return null;
  return { date: upcoming[0][0], name: upcoming[0][1] };
}

/**
 * Determines whether the Indian equity market (NSE/BSE) is currently live.
 * Uses fresh live NSE status when available and falls back to IST hours + NSE holiday calendar.
 */
export function evaluateIndianMarketStatus(
  now: Date,
  ist: IstClockParts,
  liveApi?: IndianMarketApiStatus | null
): IndianMarketStatusInfo {
  const holidays: Record<string, string> = {
    ...DEFAULT_NSE_HOLIDAYS,
    ...(liveApi?.holidays ?? {}),
  };
  const holidayName = holidays[ist.dateStr] ?? null;
  const nextHoliday = findNextHoliday(ist.dateStr, holidays);

  const fetchedAtMs = liveApi?.fetchedAt ? Date.parse(liveApi.fetchedAt) : NaN;
  const apiIsFresh = Number.isFinite(fetchedAtMs) && now.getTime() - fetchedAtMs < LIVE_API_STALE_MS;
  const apiStatus = liveApi?.capitalMarketStatus?.trim().toLowerCase() ?? '';
  const apiMatchesToday = !liveApi?.tradeDate || liveApi.tradeDate === ist.dateStr;

  if (apiIsFresh && apiStatus && apiMatchesToday) {
    if (apiStatus === 'open') {
      return {
        isOpen: true,
        phase: 'OPEN',
        badgeText: 'LIVE',
        reason: 'NSE/BSE Market Open (09:15–15:30 IST)',
        holidayName,
        nextHoliday,
        sourceLabel: 'NSE Live',
      };
    }
    if (apiStatus.includes('pre')) {
      return {
        isOpen: false,
        phase: 'PRE_OPEN',
        badgeText: 'PRE-OPEN',
        reason: 'Pre-Open Session (09:00–09:15 IST)',
        holidayName,
        nextHoliday,
        sourceLabel: 'NSE Live',
      };
    }
    if (apiStatus === 'closed') {
      if (holidayName) {
        return {
          isOpen: false,
          phase: 'HOLIDAY',
          badgeText: 'HOLIDAY',
          reason: `Market Holiday: ${holidayName}`,
          holidayName,
          nextHoliday,
          sourceLabel: 'NSE Live',
        };
      }
      if (ist.isWeekend) {
        return {
          isOpen: false,
          phase: 'WEEKEND',
          badgeText: 'CLOSED',
          reason: 'Weekend — Market Closed',
          holidayName: null,
          nextHoliday,
          sourceLabel: 'NSE Live',
        };
      }
      return {
        isOpen: false,
        phase: 'CLOSED',
        badgeText: 'CLOSED',
        reason: 'Non-Market Hours (NSE Closed)',
        holidayName: null,
        nextHoliday,
        sourceLabel: 'NSE Live',
      };
    }
  }

  if (holidayName) {
    return {
      isOpen: false,
      phase: 'HOLIDAY',
      badgeText: 'HOLIDAY',
      reason: `Market Holiday: ${holidayName}`,
      holidayName,
      nextHoliday,
      sourceLabel: 'IST Schedule',
    };
  }

  if (ist.isWeekend) {
    return {
      isOpen: false,
      phase: 'WEEKEND',
      badgeText: 'CLOSED',
      reason: 'Weekend — Market Closed',
      holidayName: null,
      nextHoliday,
      sourceLabel: 'IST Schedule',
    };
  }

  if (ist.secondsSinceMidnight >= MARKET_OPEN_SEC && ist.secondsSinceMidnight < MARKET_CLOSE_SEC) {
    return {
      isOpen: true,
      phase: 'OPEN',
      badgeText: 'LIVE',
      reason: 'NSE/BSE Market Open (09:15–15:30 IST)',
      holidayName: null,
      nextHoliday,
      sourceLabel: 'IST Schedule',
    };
  }

  if (ist.secondsSinceMidnight >= PRE_OPEN_START_SEC && ist.secondsSinceMidnight < MARKET_OPEN_SEC) {
    return {
      isOpen: false,
      phase: 'PRE_OPEN',
      badgeText: 'PRE-OPEN',
      reason: 'Pre-Open Session (09:00–09:15 IST)',
      holidayName: null,
      nextHoliday,
      sourceLabel: 'IST Schedule',
    };
  }

  return {
    isOpen: false,
    phase: 'CLOSED',
    badgeText: 'CLOSED',
    reason:
      ist.secondsSinceMidnight < PRE_OPEN_START_SEC
        ? 'Before Market Open (Opens 09:15 IST)'
        : 'After Market Hours (Closed 15:30 IST)',
    holidayName: null,
    nextHoliday,
    sourceLabel: 'IST Schedule',
  };
}
