export interface CandleBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  oi: number;
}

export interface SkinSettings {
  preset: 'dark' | 'light' | 'custom' | (string & {});
  chartBackground: string;
  indicatorBackground: string;
  toolbarColor: string;
  buttonsBackground: string;
  buttonsForeground: string;
  tickColor: string;
  upCandle: string;
  downCandle: string;
  applyToAllSheets: boolean;
}

export interface ChartSettings {
  maxCandles: number;
  chartStyle: 'candles' | 'ohlc' | 'line';
  showGrid: boolean;
  showVolume: boolean;
  showCrosshair: boolean;
  dataType: 'EOD' | 'Intraday';
  timeframe: '1m' | '5m' | '15m' | '1H' | 'D' | 'W';
}

export type IndicatorKind =
  | 'MA'
  | 'BB'
  | 'RSI'
  | 'MACD'
  | 'ADX'
  | 'SCO'
  | 'ATR'
  | 'OBV'
  | 'VWAP'
  | 'SUPERTREND'
  | 'ICHIMOKU'
  | 'PSAR'
  | 'DONCHIAN'
  | 'KELTNER'
  | 'CCI'
  | 'WILLR'
  | 'MFI'
  | 'ROC'
  | 'CMF'
  | 'PIVOT'
  | 'ZIGZAG'
  | 'KEYZONE';

export type IndicatorSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4';
export type MaMethod = 'SMA' | 'EMA' | 'WMA' | 'RMA';
export type PivotType = 'classic' | 'fibonacci' | 'camarilla';

export interface IndicatorConfig {
  id: string;
  kind: IndicatorKind;
  name: string;
  placement: 'overlay' | 'below';
  enabled: boolean;
  color: string;
  length: number;
  param2: number; // BB: StdDev, RSI/SCO: Overbought, ADX: Threshold, ZIGZAG: Deviation %, SUPERTREND: Factor, MACD: Slow Len, KEYZONE: Zone %, PIVOT: Levels
  param3: number; // RSI/SCO: Oversold, MACD: Signal Len, KEYZONE: Max Zones
  maType?: MaMethod;
  source?: IndicatorSource;
  secondaryColor?: string;
  tertiaryColor?: string;
  lineWidth?: number;
  smoothK?: number;
  smoothD?: number;
  adxSmoothing?: number;
  fastLength?: number;
  slowLength?: number;
  signalLength?: number;
  pivotType?: PivotType;
}

export type DrawingToolType =
  | 'cursor'
  | 'tline'
  | 'hline'
  | 'vline'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'fib'
  | 'text';

export interface DrawingProps {
  color: string;
  thickness: number;
  dashed: boolean;
  opacity: number;
  extendLeft: boolean;
  extendRight: boolean;
  fib236: boolean;
  fib382: boolean;
  fib618: boolean;
  fib786: boolean;
}

export interface DrawingObject {
  id: string;
  type: Exclude<DrawingToolType, 'cursor'>;
  p1: { index: number; price: number };
  p2: { index: number; price: number };
  label?: string;
  props: DrawingProps;
}

export interface ChartSheet {
  id: string;
  title: string;
  symbol: string;
  skin: SkinSettings;
  chartSettings: ChartSettings;
  indicators: IndicatorConfig[];
  drawings: DrawingObject[];
}

export interface SymbolMeta {
  symbol: string;
  name: string;
  sector: string;
  watchlists: string[];
  basePrice: number;
}

export interface CachedQuote {
  price: number;
  prevClose: number;
  changePct: number;
}

export interface CachedMarketPrices {
  updatedAt: string | null;
  barsBySymbol: Record<string, CandleBar[]>;
  quotesBySymbol: Record<string, CachedQuote>;
}

export type ChartDataSource = 'yahoo' | 'cache' | 'derived';

export interface TimeframeChartResponse {
  symbol: string;
  timeframe: ChartSettings['timeframe'];
  yahooSymbol: string;
  delayed: boolean;
  source: Exclude<ChartDataSource, 'derived'>;
  fetchedAt: string;
  bars: CandleBar[];
  quote: CachedQuote | null;
}

export interface StockQuoteDetails {
  companyName: string;
  isin: string | null;
  series: string | null;
  status: string | null;
  listingDate: string | null;
  lastUpdateTime: string | null;
  lastPrice: number | null;
  previousClose: number | null;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  vwap: number | null;
  change: number | null;
  changePct: number | null;
  yearHigh: number | null;
  yearHighDate: string | null;
  yearLow: number | null;
  yearLowDate: string | null;
  priceBand: string | null;
  tickSize: number | null;
  volume: number | null;
  tradedValue: number | null;
  deliveryQuantity: number | null;
  deliveryPct: number | null;
  totalMarketCap: number | null;
  freeFloatMarketCap: number | null;
  faceValue: number | null;
  applicableMargin: number | null;
  dailyVolatility: number | null;
  annualVolatility: number | null;
  symbolPe: number | null;
  sectorPe: number | null;
  macro: string | null;
  sector: string | null;
  industry: string | null;
  basicIndustry: string | null;
  indexList: string[];
}

export interface QuarterlyResult {
  quarterEnded: string;
  consolidated: string;
  incomeCr: number | null;
  pbtCr: number | null;
  netProfitCr: number | null;
  eps: number | null;
}

export interface FinancialRatios {
  debtToEquity: number | null;
  interestCoverage: number | null;
  asOf: string | null;
}

export interface CorporateAnnouncement {
  date: string;
  subject: string;
  details: string;
  summary: string | null;
  attachmentUrl: string | null;
  fileSize: string | null;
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

export interface CachedMarketNews {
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
  cachedCount?: number;
}

export type PriceBatchStatus = BatchJobStatus;
export type NewsBatchStatus = BatchJobStatus;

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

export interface WikiSummary {
  title: string;
  extract: string;
  url: string;
}

export interface StockDetailsData {
  symbol: string;
  resolvedSymbol: string;
  yahooSymbol: string;
  isIndex: boolean;
  fetchedAt: string;
  quote: StockQuoteDetails;
  ratios: FinancialRatios | null;
  quarters: QuarterlyResult[];
  announcements: CorporateAnnouncement[];
  news: NewsArticle[];
  newsUpdatedAt?: string | null;
  wiki: WikiSummary | null;
}

export interface IndianMarketApiStatus {
  fetchedAt: string;
  capitalMarketStatus: string | null;
  tradeDate: string | null;
  holidays: Record<string, string>;
  source: 'nse' | 'fallback';
}

export type UpdateAllMode = 'all' | 'prices-only' | 'missing-only';

export interface Nifty500Constituent {
  symbol: string;
  companyName: string | null;
  industry: string | null;
  price: number;
  prevClose: number;
  changePct: number;
  open: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  volume: number | null;
  yearHigh: number | null;
  yearLow: number | null;
}

export interface Nifty500Response {
  index: string;
  fetchedAt: string;
  source: 'nse' | 'cache';
  indexQuote: CachedQuote | null;
  count: number;
  constituents: Nifty500Constituent[];
  quotesBySymbol: Record<string, CachedQuote>;
}

export interface QuoteRefreshResponse {
  updatedAt: string;
  updatedCount: number;
  source: 'nse+yahoo' | 'yahoo' | 'nse';
  quotesBySymbol: Record<string, CachedQuote>;
}

export interface StockCatalogItem extends SymbolMeta {
  isCustom?: boolean;
}

export interface StockCatalogResponse {
  updatedAt: string | null;
  count: number;
  stocks: StockCatalogItem[];
}

export interface ImportBarsResponse {
  ok: boolean;
  symbol: string;
  barCount: number;
  quote: CachedQuote;
  updatedAt: string;
}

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
