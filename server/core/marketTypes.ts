export interface CandleBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  oi: number;
}

export interface CachedQuote {
  price: number;
  prevClose: number;
  changePct: number;
}

export interface NewsArticle {
  title: string;
  link: string;
  pubDate: string;
  source: string;
}

export interface CachedSymbolNews {
  updatedAt: string;
  query: string;
  items: NewsArticle[];
}

export interface NewsCacheFile {
  updatedAt: string | null;
  newsBySymbol: Record<string, CachedSymbolNews>;
}

export interface BatchJobStatus {
  running: boolean;
  done: number;
  total: number;
  currentBatch: number;
  totalBatches: number;
  updatedAt: string | null;
  lastBatchAt: string | null;
  nextBatchAt: string | null;
  failed: string[];
}

export type NewsBatchStatus = BatchJobStatus;
export type PriceBatchStatus = BatchJobStatus;

export interface PriceCacheFile {
  updatedAt: string | null;
  barsBySymbol: Record<string, CandleBar[]>;
  quotesBySymbol: Record<string, CachedQuote>;
}

export type TimeframeKey = '1m' | '5m' | '15m' | '1H' | 'D' | 'W';

export const PRICE_BATCH_SIZE = 10;
export const PRICE_BATCH_INTERVAL_MS = 60_000;
export const PRICE_ITEM_CONCURRENCY = 2;
export const PRICE_ITEM_DELAY_MS = 250;

export const NEWS_BATCH_SIZE = 10;
export const NEWS_BATCH_INTERVAL_MS = 60_000;
export const NEWS_ITEM_CONCURRENCY = 2;
export const NEWS_ITEM_DELAY_MS = 250;

export const INDEX_YAHOO_MAP: Record<string, string> = {
  NIFTY50: '^NSEI',
  NIFTY500: '^CRSLDX',
  BANKNIFTY: '^NSEBANK',
  FINNIFTY: 'NIFTY_FIN_SERVICE.NS',
  MIDCPNIFTY: 'NIFTY_MID_SELECT.NS',
  NIFTYMIDCAP150: 'NIFTYMIDCAP150.NS',
  NIFTYSMLCAP250: 'NIFTYSMLCAP250.NS',
  NIFTYIT: '^CNXIT',
};

export const NSE_ALIAS_MAP: Record<string, string> = {
  LTIM: 'LTM',
  TATAMOTORS: 'TMPV',
};

export const NIFTY500_TTL_MS = 60_000;
export const DETAILS_TTL_MS = 10 * 60 * 1000;
export const MARKET_STATUS_TTL_MS = 45_000;
export const HOLIDAY_MASTER_TTL_MS = 6 * 60 * 60 * 1000;
export const NSE_COOKIE_TTL_MS = 12 * 60 * 1000;
export const DEFAULT_DAILY_RANGE = '5y';
export const STARTUP_BARS_LIMIT = 260;

export const TIMEFRAME_SPEC: Record<
  TimeframeKey,
  { interval: string; ranges: string[]; intraday: boolean; ttlMs: number }
> = {
  '1m': { interval: '1m', ranges: ['5d', '1d'], intraday: true, ttlMs: 45_000 },
  '5m': { interval: '5m', ranges: ['1mo', '5d'], intraday: true, ttlMs: 60_000 },
  '15m': { interval: '15m', ranges: ['60d', '1mo', '5d'], intraday: true, ttlMs: 60_000 },
  '1H': { interval: '1h', ranges: ['6mo', '3mo', '1mo'], intraday: true, ttlMs: 120_000 },
  D: { interval: '1d', ranges: ['5y', '2y', '1y', '6mo'], intraday: false, ttlMs: 300_000 },
  W: { interval: '1wk', ranges: ['5y', '2y', '1y'], intraday: false, ttlMs: 600_000 },
};

export const INITIAL_BATCH_STATUS: BatchJobStatus = {
  running: false,
  done: 0,
  total: 0,
  currentBatch: 0,
  totalBatches: 0,
  updatedAt: null,
  lastBatchAt: null,
  nextBatchAt: null,
  failed: [],
};

export type JobTriggerSource = 'manual' | 'nightly-cron';

export type NightlyJobOutcome =
  | 'idle'
  | 'started'
  | 'completed'
  | 'skipped-running'
  | 'skipped-empty'
  | 'failed';

export interface NightlyJobStatus {
  enabled: boolean;
  timezone: string;
  scheduleLabel: string;
  cronUtc: string;
  nextRunAt: string | null;
  lastAttemptAt: string | null;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastOutcome: NightlyJobOutcome;
  lastError: string | null;
  lastTriggerSource: JobTriggerSource | null;
  lastSymbolCount: number;
}

export const NIGHTLY_UPDATE_TIMEZONE = 'Asia/Kolkata';
export const NIGHTLY_UPDATE_HOUR = 3;
export const NIGHTLY_UPDATE_MINUTE = 0;
export const NIGHTLY_CRON_UTC = '30 21 * * *';
export const NIGHTLY_SCHEDULE_LABEL = '03:00 AM IST daily';

export const INITIAL_NIGHTLY_JOB_STATUS: NightlyJobStatus = {
  enabled: true,
  timezone: NIGHTLY_UPDATE_TIMEZONE,
  scheduleLabel: NIGHTLY_SCHEDULE_LABEL,
  cronUtc: NIGHTLY_CRON_UTC,
  nextRunAt: null,
  lastAttemptAt: null,
  lastStartedAt: null,
  lastCompletedAt: null,
  lastOutcome: 'idle',
  lastError: null,
  lastTriggerSource: null,
  lastSymbolCount: 0,
};

export type AiPredictionOutlook = 'BULLISH' | 'BEARISH';
export type AiPredictionConviction = 'HIGH' | 'MEDIUM' | 'LOW';
export type AiDriverCategory = 'technical' | 'news' | 'fundamental' | 'macro';

export interface AiPredictionDriver {
  title: string;
  detail: string;
  category: AiDriverCategory;
}

export interface AiPredictionTechnicalSnapshot {
  lastDate: string;
  lastClose: number;
  change1wPct: number | null;
  change1mPct: number | null;
  change3mPct: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  macdLine: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  atr14: number | null;
  atrPct: number | null;
  volumeRatio20d: number | null;
  high20d: number | null;
  low20d: number | null;
  high52w: number | null;
  low52w: number | null;
}

export interface AiPredictionData {
  symbol: string;
  companyName: string;
  horizon: 'next_week';
  targetWeekLabel: string;
  outlook: AiPredictionOutlook;
  confidence: number;
  conviction: AiPredictionConviction;
  summary: string;
  expectedRangeLow: number | null;
  expectedRangeHigh: number | null;
  keySupport: number | null;
  keyResistance: number | null;
  invalidationLevel: number | null;
  bullishDrivers: AiPredictionDriver[];
  bearishRisks: AiPredictionDriver[];
  technicalSnapshot: AiPredictionTechnicalSnapshot;
  dataSources: {
    dailyBarsCount: number;
    weeklyBarsCount: number;
    newsCount: number;
    announcementsCount: number;
    hasFundamentals: boolean;
  };
  model: string;
  fallbackUsed?: boolean;
  attemptedModels?: string[];
  generatedAt: string;
  cached: boolean;
  disclaimer: string;
}

export const AI_PREDICTION_HORIZON = 'next_week' as const;
export const AI_PREDICTION_TTL_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_GEMINI_FALLBACK_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
] as const;

export interface AiModelOption {
  id: string;
  label: string;
  tier: 'current' | 'legacy';
  description: string;
}

export const AI_MODEL_OPTIONS: readonly AiModelOption[] = [
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash (Default)',
    tier: 'current',
    description: 'Balanced speed and reasoning depth',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    tier: 'current',
    description: 'Fastest low-latency text generation',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    tier: 'current',
    description: 'Deep reasoning and complex analysis',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    tier: 'current',
    description: 'High-precision analytical model',
  },
  {
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash Preview',
    tier: 'current',
    description: 'Gemini 3 Flash preview series',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash (Legacy)',
    tier: 'legacy',
    description: 'Earlier Gemini 2.5 Flash workhorse',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite (Legacy)',
    tier: 'legacy',
    description: 'Lightweight Gemini 2.5 text model',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro (Legacy)',
    tier: 'legacy',
    description: 'Earlier Gemini 2.5 Pro reasoning model',
  },
  {
    id: 'gemini-2.0-flash',
    label: 'Gemini 2.0 Flash (Older)',
    tier: 'legacy',
    description: 'Classic Gemini 2.0 Flash text model',
  },
  {
    id: 'gemini-2.0-flash-lite',
    label: 'Gemini 2.0 Flash-Lite (Older)',
    tier: 'legacy',
    description: 'Classic lightweight Gemini 2.0 model',
  },
];
