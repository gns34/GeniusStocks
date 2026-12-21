import {
  INITIAL_NIGHTLY_JOB_STATUS,
  NIGHTLY_CRON_UTC,
  NIGHTLY_SCHEDULE_LABEL,
  NIGHTLY_UPDATE_HOUR,
  NIGHTLY_UPDATE_MINUTE,
  NIGHTLY_UPDATE_TIMEZONE,
  NightlyJobStatus,
} from './marketTypes';

export interface NightlyScheduleOptions {
  timeZone?: string;
  hour?: number;
  minute?: number;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function getZonedDateTimeParts(date: Date, timeZone: string): ZonedParts {
  const parts = getFormatter(timeZone).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

function zonedWallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): Date {
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let candidateMs = desiredUtc;
  for (let i = 0; i < 2; i++) {
    const p = getZonedDateTimeParts(new Date(candidateMs), timeZone);
    const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = desiredUtc - actualAsUtc;
    if (diff === 0) break;
    candidateMs += diff;
  }
  return new Date(candidateMs);
}

/**
 * Computes the next UTC instant corresponding to the configured local wall-clock time
 * (default: 03:00:00 Asia/Kolkata) strictly after `now`.
 */
export function computeNextNightlyRun(
  now: Date = new Date(),
  options?: NightlyScheduleOptions
): Date {
  const timeZone = options?.timeZone ?? NIGHTLY_UPDATE_TIMEZONE;
  const hour = options?.hour ?? NIGHTLY_UPDATE_HOUR;
  const minute = options?.minute ?? NIGHTLY_UPDATE_MINUTE;

  const current = getZonedDateTimeParts(now, timeZone);
  let candidate = zonedWallClockToUtc(
    current.year,
    current.month,
    current.day,
    hour,
    minute,
    timeZone
  );

  if (candidate.getTime() <= now.getTime()) {
    const nextDayRef = new Date(Date.UTC(current.year, current.month - 1, current.day + 1, 12, 0, 0));
    candidate = zonedWallClockToUtc(
      nextDayRef.getUTCFullYear(),
      nextDayRef.getUTCMonth() + 1,
      nextDayRef.getUTCDate(),
      hour,
      minute,
      timeZone
    );
  }

  return candidate;
}

export function formatScheduleLabel(hour: number, minute: number, timeZone: string): string {
  const hh12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour < 12 ? 'AM' : 'PM';
  const hhStr = String(hh12).padStart(2, '0');
  const mmStr = String(minute).padStart(2, '0');
  const tzLabel = timeZone === 'Asia/Kolkata' ? 'IST' : timeZone;
  return `${hhStr}:${mmStr} ${ampm} ${tzLabel} daily`;
}

export function createNightlyStatusDefaults(
  now: Date = new Date(),
  overrides?: Partial<NightlyJobStatus>
): NightlyJobStatus {
  const timeZone = overrides?.timezone ?? NIGHTLY_UPDATE_TIMEZONE;
  return {
    ...INITIAL_NIGHTLY_JOB_STATUS,
    timezone: timeZone,
    scheduleLabel: overrides?.scheduleLabel ?? NIGHTLY_SCHEDULE_LABEL,
    cronUtc: overrides?.cronUtc ?? NIGHTLY_CRON_UTC,
    nextRunAt: computeNextNightlyRun(now, { timeZone }).toISOString(),
    ...overrides,
  };
}

export function buildSymbolListAndNames(
  stocks: Array<{ symbol: string; name?: string | null }>
): { symbols: string[]; symbolNames: Record<string, string> } {
  const symbolSet = new Set<string>();
  const symbolNames: Record<string, string> = {};

  for (const item of stocks) {
    const sym = String(item.symbol ?? '').trim().toUpperCase();
    if (!sym) continue;
    symbolSet.add(sym);
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (name && name !== 'Imported EOD Symbol' && !symbolNames[sym]) {
      symbolNames[sym] = name;
    }
  }

  return {
    symbols: Array.from(symbolSet),
    symbolNames,
  };
}
