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
  preset: 'dark' | 'light' | 'custom';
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
  | 'ADX'
  | 'PIVOT'
  | 'ZIGZAG'
  | 'KEYZONE'
  | 'SCO';

export interface IndicatorConfig {
  id: string;
  kind: IndicatorKind;
  name: string;
  placement: 'overlay' | 'below';
  enabled: boolean;
  color: string;
  length: number;
  param2: number; // e.g. StdDev for BB, Overbought for RSI, % for ZigZag
  param3: number; // e.g. Oversold for RSI, %D for SCO
  maType?: 'SMA' | 'EMA';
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
