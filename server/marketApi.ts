import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';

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

interface NewsCacheFile {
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

interface PriceCacheFile {
  updatedAt: string | null;
  barsBySymbol: Record<string, CandleBar[]>;
  quotesBySymbol: Record<string, CachedQuote>;
}

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/xml, application/xml, */*',
};

const CACHE_DIR = path.resolve(process.cwd(), 'data');
const CACHE_FILE = path.join(CACHE_DIR, 'prices-cache.json');
const NEWS_CACHE_FILE = path.join(CACHE_DIR, 'news-cache.json');

const PRICE_BATCH_SIZE = 10;
const PRICE_BATCH_INTERVAL_MS = 60_000;
const PRICE_ITEM_CONCURRENCY = 2;
const PRICE_ITEM_DELAY_MS = 250;

const NEWS_BATCH_SIZE = 10;
const NEWS_BATCH_INTERVAL_MS = 60_000;
const NEWS_ITEM_CONCURRENCY = 2;
const NEWS_ITEM_DELAY_MS = 250;

const INDEX_YAHOO_MAP: Record<string, string> = {
  NIFTY50: '^NSEI',
  NIFTY500: '^CRSLDX',
  BANKNIFTY: '^NSEBANK',
  FINNIFTY: 'NIFTY_FIN_SERVICE.NS',
  MIDCPNIFTY: 'NIFTY_MID_SELECT.NS',
  NIFTYMIDCAP150: 'NIFTYMIDCAP150.NS',
  NIFTYSMLCAP250: 'NIFTYSMLCAP250.NS',
  NIFTYIT: '^CNXIT',
};

const NSE_ALIAS_MAP: Record<string, string> = {
  LTIM: 'LTM',
  TATAMOTORS: 'TMPV',
};

const NIFTY500_TTL_MS = 60_000;
let nifty500Cache: { fetchedAt: number; payload: any } | null = null;
let priceCacheMemory: PriceCacheFile | null = null;
let newsCacheMemory: NewsCacheFile | null = null;

const DETAILS_TTL_MS = 10 * 60 * 1000;
const detailsCache = new Map<string, { fetchedAt: number; payload: unknown }>();

type TimeframeKey = '1m' | '5m' | '15m' | '1H' | 'D' | 'W';

const TIMEFRAME_SPEC: Record<
  TimeframeKey,
  { interval: string; ranges: string[]; intraday: boolean; ttlMs: number }
> = {
  '1m': { interval: '1m', ranges: ['5d', '1d'], intraday: true, ttlMs: 45_000 },
  '5m': { interval: '5m', ranges: ['1mo', '5d'], intraday: true, ttlMs: 60_000 },
  '15m': { interval: '15m', ranges: ['60d', '1mo', '5d'], intraday: true, ttlMs: 60_000 },
  '1H': { interval: '1h', ranges: ['6mo', '3mo', '1mo'], intraday: true, ttlMs: 120_000 },
  D: { interval: '1d', ranges: ['1y', '6mo'], intraday: false, ttlMs: 300_000 },
  W: { interval: '1wk', ranges: ['5y', '2y', '1y'], intraday: false, ttlMs: 600_000 },
};

const chartCache = new Map<string, { fetchedAt: number; ttlMs: number; payload: unknown }>();

const MARKET_STATUS_TTL_MS = 45_000;
const HOLIDAY_MASTER_TTL_MS = 6 * 60 * 60 * 1000;
const NSE_COOKIE_TTL_MS = 12 * 60 * 1000;

let nseCookieCache: { cookie: string; fetchedAt: number } | null = null;
let marketStatusCache: { fetchedAt: number; payload: { capitalMarketStatus: string | null; tradeDate: string | null } } | null = null;
let holidayMasterCache: { fetchedAt: number; holidays: Record<string, string> } | null = null;

const withPriceCacheLock = createAsyncLock();
const withNewsCacheLock = createAsyncLock();

const INITIAL_BATCH_STATUS: BatchJobStatus = {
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

interface BatchJobRunner<TBatchCtx> {
  getStatus: () => BatchJobStatus;
  cancel: () => void;
  start: (symbols: string[], createContext: (batch: string[], signal: AbortSignal) => Promise<TBatchCtx>) => BatchJobStatus;
}

function createAsyncLock(): <T>(fn: () => Promise<T>) => Promise<T> {
  let queue: Promise<void> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };
}

function createBatchJobRunner<TBatchCtx>(options: {
  batchSize: number;
  batchIntervalMs: number;
  itemConcurrency: number;
  itemDelayMs: number;
  processItem: (sym: string, ctx: TBatchCtx, signal: AbortSignal) => Promise<boolean>;
  commitBatch: (ctx: TBatchCtx, completedAt: string) => Promise<string[]>;
}): BatchJobRunner<TBatchCtx> {
  let runId = 0;
  let abortController: AbortController | null = null;
  let status: BatchJobStatus = { ...INITIAL_BATCH_STATUS };

  const cancel = () => {
    runId++;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    if (status.running) {
      status = {
        ...status,
        running: false,
        nextBatchAt: null,
      };
    }
  };

  const getStatus = (): BatchJobStatus => ({ ...status });

  const start = (
    symbols: string[],
    createContext: (batch: string[], signal: AbortSignal) => Promise<TBatchCtx>
  ): BatchJobStatus => {
    cancel();

    const uniqueSymbols = Array.from(
      new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))
    );
    const total = uniqueSymbols.length;
    const totalBatches = total > 0 ? Math.ceil(total / options.batchSize) : 0;
    const currentRunId = ++runId;
    const controller = new AbortController();
    abortController = controller;

    status = {
      running: total > 0,
      done: 0,
      total,
      currentBatch: total > 0 ? 1 : 0,
      totalBatches,
      updatedAt: status.updatedAt,
      lastBatchAt: null,
      nextBatchAt: null,
      failed: [],
    };

    if (total === 0) {
      return getStatus();
    }

    void (async () => {
      const { signal } = controller;
      try {
        for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
          if (signal.aborted || currentRunId !== runId) return;

          if (batchIdx > 0) {
            if (currentRunId === runId) {
              status = {
                ...status,
                nextBatchAt: new Date(Date.now() + options.batchIntervalMs).toISOString(),
              };
            }
            await sleepAbortable(options.batchIntervalMs, signal);
            if (signal.aborted || currentRunId !== runId) return;
          }

          const startIdx = batchIdx * options.batchSize;
          const batch = uniqueSymbols.slice(startIdx, startIdx + options.batchSize);
          if (currentRunId === runId) {
            status = {
              ...status,
              currentBatch: batchIdx + 1,
              nextBatchAt: null,
            };
          }

          const ctx = await createContext(batch, signal);
          if (signal.aborted || currentRunId !== runId) return;

          let cursor = 0;
          const batchWorker = async () => {
            while (cursor < batch.length) {
              if (signal.aborted || currentRunId !== runId) return;
              const sym = batch[cursor++];
              let ok = false;
              try {
                ok = await options.processItem(sym, ctx, signal);
              } catch {
                ok = false;
              }
              if (signal.aborted || currentRunId !== runId) return;
              if (!ok && currentRunId === runId) {
                status = {
                  ...status,
                  failed: [...status.failed, sym],
                };
              }
              if (currentRunId === runId) {
                status = {
                  ...status,
                  done: status.done + 1,
                };
              }
              if (cursor < batch.length && !signal.aborted) {
                await sleepAbortable(options.itemDelayMs, signal).catch(() => undefined);
              }
            }
          };

          await Promise.all(
            Array.from({ length: Math.min(options.itemConcurrency, batch.length) }, () => batchWorker())
          );

          if (signal.aborted || currentRunId !== runId) return;

          const batchCompletedAt = new Date().toISOString();
          const updatedSyms = await options.commitBatch(ctx, batchCompletedAt);

          if (currentRunId === runId) {
            status = {
              ...status,
              updatedAt: updatedSyms.length > 0 ? batchCompletedAt : status.updatedAt,
              lastBatchAt: batchCompletedAt,
            };
          }
        }
      } catch {
        // Aborted by a newer Update Data run
      } finally {
        if (currentRunId === runId) {
          status = {
            ...status,
            running: false,
            nextBatchAt: null,
          };
          if (abortController === controller) {
            abortController = null;
          }
        }
      }
    })();

    return getStatus();
  };

  return { getStatus, cancel, start };
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function parseNseDateToIso(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (!match) return null;
  const day = match[1].padStart(2, '0');
  const mon = MONTH_MAP[match[2].toLowerCase()];
  if (!mon) return null;
  return `${match[3]}-${mon}-${day}`;
}

function isIndexSymbol(sym: string): boolean {
  return sym in INDEX_YAHOO_MAP;
}

function toNseSymbol(sym: string): string {
  return NSE_ALIAS_MAP[sym] ?? sym;
}

function toYahooSymbol(sym: string): string {
  if (sym in INDEX_YAHOO_MAP) return INDEX_YAHOO_MAP[sym];
  return `${toNseSymbol(sym)}.NS`;
}

function toIstDate(unixSeconds: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(unixSeconds * 1000));
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function toIstDateTime(unixSeconds: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(unixSeconds * 1000));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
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

function aggregateDailyToWeekly(dailyBars: CandleBar[]): CandleBar[] {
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

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 15000,
  extraHeaders?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: extraHeaders ? { ...HEADERS, ...extraHeaders } : HEADERS,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function getNseCookie(): Promise<string | null> {
  if (nseCookieCache && Date.now() - nseCookieCache.fetchedAt < NSE_COOKIE_TTL_MS) {
    return nseCookieCache.cookie;
  }
  try {
    const res = await fetchWithTimeout('https://www.nseindia.com/', 8000);
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawCookies = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    const fallbackHeader = res.headers.get('set-cookie');
    const cookieParts = rawCookies.length > 0
      ? rawCookies
      : fallbackHeader
        ? fallbackHeader.split(/,(?=[^;]+?=)/)
        : [];
    const cookie = cookieParts
      .map((c) => c.split(';')[0]?.trim())
      .filter(Boolean)
      .join('; ');
    if (cookie) {
      nseCookieCache = { cookie, fetchedAt: Date.now() };
      return cookie;
    }
  } catch {
    // Ignore cookie warm failure
  }
  return null;
}

async function fetchNseJson(url: string, timeoutMs = 8000): Promise<any> {
  const cookie = nseCookieCache && Date.now() - nseCookieCache.fetchedAt < NSE_COOKIE_TTL_MS
    ? nseCookieCache.cookie
    : null;
  const res = await fetchWithTimeout(url, timeoutMs, cookie ? { Cookie: cookie } : undefined);
  if (res.ok) {
    return res.json();
  }
  if (res.status === 401 || res.status === 403) {
    nseCookieCache = null;
    const freshCookie = await getNseCookie();
    if (freshCookie) {
      const retry = await fetchWithTimeout(url, timeoutMs, {
        Cookie: freshCookie,
        Referer: 'https://www.nseindia.com/',
      });
      if (retry.ok) {
        return retry.json();
      }
    }
  }
  throw new Error(`HTTP ${res.status} for ${url}`);
}

async function fetchJson(url: string, timeoutMs = 15000): Promise<any> {
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchText(url: string, timeoutMs = 15000): Promise<string> {
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

async function readPriceCache(): Promise<PriceCacheFile> {
  if (priceCacheMemory) {
    return priceCacheMemory;
  }
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    priceCacheMemory = {
      updatedAt: parsed.updatedAt ?? null,
      barsBySymbol: parsed.barsBySymbol ?? {},
      quotesBySymbol: parsed.quotesBySymbol ?? {},
    };
  } catch {
    priceCacheMemory = { updatedAt: null, barsBySymbol: {}, quotesBySymbol: {} };
  }
  return priceCacheMemory;
}

async function writeAtomicJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const tmpFile = `${filePath}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(data), 'utf8');
  await fs.rename(tmpFile, filePath);
}

async function writePriceCache(cache: PriceCacheFile): Promise<void> {
  priceCacheMemory = cache;
  await writeAtomicJson(CACHE_FILE, cache);
}

async function mergePriceCacheEntries(
  barsEntries: Record<string, CandleBar[]>,
  quoteEntries: Record<string, CachedQuote>,
  updatedAt: string
): Promise<void> {
  if (Object.keys(barsEntries).length === 0 && Object.keys(quoteEntries).length === 0) return;
  await withPriceCacheLock(async () => {
    const current = await readPriceCache();
    await writePriceCache({
      updatedAt,
      barsBySymbol: {
        ...current.barsBySymbol,
        ...barsEntries,
      },
      quotesBySymbol: {
        ...current.quotesBySymbol,
        ...quoteEntries,
      },
    });
  });
}

async function readNewsCache(): Promise<NewsCacheFile> {
  if (newsCacheMemory) {
    return newsCacheMemory;
  }
  try {
    const raw = await fs.readFile(NEWS_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    newsCacheMemory = {
      updatedAt: parsed.updatedAt ?? null,
      newsBySymbol: parsed.newsBySymbol ?? {},
    };
  } catch {
    newsCacheMemory = { updatedAt: null, newsBySymbol: {} };
  }
  return newsCacheMemory;
}

async function writeNewsCache(cache: NewsCacheFile): Promise<void> {
  newsCacheMemory = cache;
  await writeAtomicJson(NEWS_CACHE_FILE, cache);
}

async function mergeNewsCacheEntries(
  entries: Record<string, CachedSymbolNews>,
  updatedAt: string
): Promise<void> {
  if (Object.keys(entries).length === 0) return;
  await withNewsCacheLock(async () => {
    const current = await readNewsCache();
    await writeNewsCache({
      updatedAt,
      newsBySymbol: {
        ...current.newsBySymbol,
        ...entries,
      },
    });
  });
}

function invalidateMapBySymbolPrefix(cache: Map<string, unknown>, symbols: string[]): void {
  const symSet = new Set(symbols.map((s) => s.toUpperCase()));
  for (const key of cache.keys()) {
    const colonIdx = key.indexOf(':');
    const keySym = (colonIdx === -1 ? key : key.slice(0, colonIdx)).toUpperCase();
    if (symSet.has(keySym)) {
      cache.delete(key);
    }
  }
}

function invalidateDetailsCacheForSymbols(symbols: string[]): void {
  invalidateMapBySymbolPrefix(detailsCache, symbols);
}

function invalidateChartCacheForSymbols(symbols: string[]): void {
  invalidateMapBySymbolPrefix(chartCache, symbols);
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new Error('Aborted'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function fetchYahooChart(
  yahooSym: string,
  range = '1y',
  interval = '1d',
  intraday = false
): Promise<{ bars: CandleBar[]; meta: any }> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}&includePrePost=false`;
  let res = await fetchWithTimeout(url, 18000);
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 4000));
    res = await fetchWithTimeout(url, 18000);
  }
  if (!res.ok) {
    throw new Error(`Yahoo chart ${yahooSym} (${interval}) failed: HTTP ${res.status}`);
  }
  const json: any = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(`No chart result for ${yahooSym} (${interval})`);

  const meta = result.meta ?? {};
  const timestamps: number[] = result.timestamp ?? [];
  const quote = result.indicators?.quote?.[0] ?? {};
  const opens: Array<number | null> = quote.open ?? [];
  const highs: Array<number | null> = quote.high ?? [];
  const lows: Array<number | null> = quote.low ?? [];
  const closes: Array<number | null> = quote.close ?? [];
  const volumes: Array<number | null> = quote.volume ?? [];

  const byDate = new Map<string, CandleBar>();
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (o == null || h == null || l == null || c == null) continue;
    if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c) || c <= 0) {
      continue;
    }
    const date = intraday ? toIstDateTime(timestamps[i]) : toIstDate(timestamps[i]);
    byDate.set(date, {
      date,
      open: Number(o.toFixed(2)),
      high: Number(h.toFixed(2)),
      low: Number(l.toFixed(2)),
      close: Number(c.toFixed(2)),
      volume: Math.round(volumes[i] ?? 0),
      oi: 0,
    });
  }

  const bars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  return { bars, meta };
}

async function fetchYahooChartForSymbol(
  symbol: string,
  range = '1y',
  interval = '1d',
  intraday = false
): Promise<{ bars: CandleBar[]; meta: any; yahooSym: string }> {
  const primarySym = toYahooSymbol(symbol);
  try {
    const res = await fetchYahooChart(primarySym, range, interval, intraday);
    if (res.bars.length > 0 || isIndexSymbol(symbol)) {
      return { ...res, yahooSym: primarySym };
    }
  } catch (err) {
    if (isIndexSymbol(symbol)) throw err;
  }
  const bseSym = `${toNseSymbol(symbol)}.BO`;
  const bseRes = await fetchYahooChart(bseSym, range, interval, intraday);
  return { ...bseRes, yahooSym: bseSym };
}

async function fetchNseNifty500Index(): Promise<{
  indexQuote: CachedQuote | null;
  constituents: Array<{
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
  }>;
  quotesBySymbol: Record<string, CachedQuote>;
}> {
  const json = await fetchNseJson(
    'https://www.nseindia.com/api/equity-stockIndices?index=NIFTY%20500',
    12000
  );
  const rows: any[] = Array.isArray(json?.data) ? json.data : [];
  let indexQuote: CachedQuote | null = null;
  const constituents: Array<{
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
  }> = [];
  const quotesBySymbol: Record<string, CachedQuote> = {};

  for (const row of rows) {
    const rawSym = typeof row?.symbol === 'string' ? row.symbol.trim().toUpperCase() : '';
    if (!rawSym) continue;
    const price = num(row?.lastPrice);
    if (price === null || price <= 0) continue;
    const prevClose = num(row?.previousClose) ?? price;
    const changePct =
      num(row?.pChange) ?? (prevClose ? ((price - prevClose) / prevClose) * 100 : 0);
    const quote: CachedQuote = {
      price: Number(price.toFixed(2)),
      prevClose: Number(prevClose.toFixed(2)),
      changePct: Number(changePct.toFixed(2)),
    };

    if (rawSym === 'NIFTY 500') {
      indexQuote = quote;
      quotesBySymbol.NIFTY500 = quote;
      continue;
    }

    quotesBySymbol[rawSym] = quote;
    const meta = row?.meta ?? {};
    constituents.push({
      symbol: rawSym,
      companyName: typeof meta?.companyName === 'string' ? meta.companyName.trim() : null,
      industry: typeof meta?.industry === 'string' ? meta.industry.trim() : null,
      price: quote.price,
      prevClose: quote.prevClose,
      changePct: quote.changePct,
      open: num(row?.open),
      dayHigh: num(row?.dayHigh),
      dayLow: num(row?.dayLow),
      volume: num(row?.totalTradedVolume),
      yearHigh: num(row?.yearHigh),
      yearLow: num(row?.yearLow),
    });
  }

  return { indexQuote, constituents, quotesBySymbol };
}

async function fetchYahooSparkQuotes(symbols: string[]): Promise<Record<string, CachedQuote>> {
  const quotes: Record<string, CachedQuote> = {};
  const yahooToApp = new Map<string, string[]>();
  for (const sym of symbols) {
    const y = toYahooSymbol(sym);
    const list = yahooToApp.get(y) ?? [];
    list.push(sym);
    yahooToApp.set(y, list);
  }
  const uniqueYahoo = Array.from(yahooToApp.keys());

  for (let i = 0; i < uniqueYahoo.length; i += 20) {
    const batch = uniqueYahoo.slice(i, i + 20);
    const url = `https://query2.finance.yahoo.com/v7/finance/spark?symbols=${batch.map(encodeURIComponent).join(',')}&range=5d&interval=1d`;
    try {
      const json = await fetchJson(url, 15000);
      const results = json?.spark?.result ?? [];
      for (const item of results) {
        const meta = item?.response?.[0]?.meta;
        const price = num(meta?.regularMarketPrice);
        if (price == null) continue;
        const closes: Array<number | null> = item?.response?.[0]?.indicators?.quote?.[0]?.close ?? [];
        const validCloses = closes.filter((x): x is number => x != null && Number.isFinite(x));
        const prevFromSeries = validCloses.length >= 2 ? validCloses[validCloses.length - 2] : null;
        const prevClose = prevFromSeries ?? num(meta?.chartPreviousClose) ?? price;
        const changePct =
          num(meta?.regularMarketChangePercent) ??
          (prevClose ? ((price - prevClose) / prevClose) * 100 : 0);
        for (const appSym of yahooToApp.get(item.symbol) ?? []) {
          quotes[appSym] = {
            price: Number(price.toFixed(2)),
            prevClose: Number(prevClose.toFixed(2)),
            changePct: Number(changePct.toFixed(2)),
          };
        }
      }
    } catch {
      // Individual chart phase will still fill bars and quotes
    }
  }
  return quotes;
}

interface PriceBatchContext {
  barsBySymbol: Record<string, CandleBar[]>;
  quotesBySymbol: Record<string, CachedQuote>;
  symbolNames: Record<string, string>;
}

const priceBatchRunner = createBatchJobRunner<PriceBatchContext>({
  batchSize: PRICE_BATCH_SIZE,
  batchIntervalMs: PRICE_BATCH_INTERVAL_MS,
  itemConcurrency: PRICE_ITEM_CONCURRENCY,
  itemDelayMs: PRICE_ITEM_DELAY_MS,
  processItem: async (sym, ctx, signal) => {
    const { bars, meta } = await fetchYahooChartForSymbol(sym, '1y');
    if (signal.aborted) return false;
    if (!ctx.symbolNames[sym]) {
      const fallbackName = meta?.longName ?? meta?.shortName;
      if (typeof fallbackName === 'string' && fallbackName.trim()) {
        ctx.symbolNames[sym] = fallbackName.trim();
      }
    }
    if (bars.length === 0) {
      return false;
    }
    ctx.barsBySymbol[sym] = bars;
    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 2] ?? last;
    const livePrice = num(meta?.regularMarketPrice) ?? last.close;
    const prevClose = prev.close || livePrice;
    const changePct = prevClose ? ((livePrice - prevClose) / prevClose) * 100 : 0;
    ctx.quotesBySymbol[sym] = {
      price: Number(livePrice.toFixed(2)),
      prevClose: Number(prevClose.toFixed(2)),
      changePct: Number(changePct.toFixed(2)),
    };
    return true;
  },
  commitBatch: async (ctx, completedAt) => {
    const updatedSyms = Array.from(
      new Set([...Object.keys(ctx.barsBySymbol), ...Object.keys(ctx.quotesBySymbol)])
    );
    if (updatedSyms.length > 0) {
      await mergePriceCacheEntries(ctx.barsBySymbol, ctx.quotesBySymbol, completedAt);
      invalidateChartCacheForSymbols(updatedSyms);
      invalidateDetailsCacheForSymbols(updatedSyms);
    }
    return updatedSyms;
  },
});

function startPriceBatchJob(symbols: string[], symbolNames: Record<string, string>): PriceBatchStatus {
  return priceBatchRunner.start(symbols, async (batch, signal) => {
    const sparkQuotes = await fetchYahooSparkQuotes(batch).catch(() => ({}));
    if (signal.aborted) {
      return { barsBySymbol: {}, quotesBySymbol: {}, symbolNames };
    }
    return {
      barsBySymbol: {},
      quotesBySymbol: { ...sparkQuotes },
      symbolNames,
    };
  });
}

async function handleUpdateAll(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req);
  const rawSymbols: string[] = Array.isArray(body?.symbols)
    ? body.symbols
        .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s: string) => s.trim().toUpperCase())
    : [];
  const symbols = Array.from(new Set(rawSymbols));
  const mode: 'all' | 'prices-only' | 'missing-only' =
    body?.mode === 'prices-only' || body?.mode === 'missing-only' ? body.mode : 'all';

  const rawNames = body?.symbolNames;
  const symbolNames: Record<string, string> = {};
  if (rawNames && typeof rawNames === 'object' && !Array.isArray(rawNames)) {
    for (const [k, v] of Object.entries(rawNames)) {
      if (typeof v === 'string' && v.trim()) {
        symbolNames[k.trim().toUpperCase()] = v.trim();
      }
    }
  }

  if (symbols.length === 0) {
    sendJson(res, 400, { error: 'symbols array is required' });
    return;
  }

  let priceSymbols = symbols;
  let newsSymbols = symbols;
  if (mode === 'missing-only') {
    const [priceCache, newsCache] = await Promise.all([readPriceCache(), readNewsCache()]);
    priceSymbols = symbols.filter((s) => !(priceCache.barsBySymbol[s]?.length > 0));
    newsSymbols = symbols.filter((s) => !newsCache.newsBySymbol[s]);
  }

  const priceStatus = startPriceBatchJob(priceSymbols, symbolNames);
  const newsStatus =
    mode === 'prices-only'
      ? newsBatchRunner.getStatus()
      : startNewsBatchJob(newsSymbols, symbolNames);

  sendJson(res, 200, { priceStatus, newsStatus });
}

async function handleRefreshQuotes(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req);
  const rawSymbols: string[] = Array.isArray(body?.symbols)
    ? body.symbols
        .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s: string) => s.trim().toUpperCase())
    : [];
  const requested = Array.from(new Set(rawSymbols));
  const indexName = typeof body?.index === 'string' ? body.index.trim().toUpperCase() : '';

  const quotesBySymbol: Record<string, CachedQuote> = {};
  let usedNse = false;
  let usedYahoo = false;

  if (!indexName || indexName === 'NIFTY 500' || requested.length === 0 || requested.length > 50) {
    try {
      const nseData = await fetchNseNifty500Index();
      if (Object.keys(nseData.quotesBySymbol).length > 0) {
        usedNse = true;
        if (requested.length === 0) {
          Object.assign(quotesBySymbol, nseData.quotesBySymbol);
        } else {
          for (const sym of requested) {
            if (nseData.quotesBySymbol[sym]) {
              quotesBySymbol[sym] = nseData.quotesBySymbol[sym];
            }
          }
        }
      }
    } catch {
      // Fall back to Yahoo Spark below
    }
  }

  const missingForSpark =
    requested.length > 0 ? requested.filter((sym) => !quotesBySymbol[sym]) : [];

  if (missingForSpark.length > 0 || (requested.length === 0 && !usedNse)) {
    const sparkTargets = missingForSpark.length > 0 ? missingForSpark : requested;
    if (sparkTargets.length > 0) {
      const sparkQuotes = await fetchYahooSparkQuotes(sparkTargets);
      if (Object.keys(sparkQuotes).length > 0) {
        usedYahoo = true;
        Object.assign(quotesBySymbol, sparkQuotes);
      }
    }
  }

  const nowIso = new Date().toISOString();
  const updatedCount = Object.keys(quotesBySymbol).length;
  if (updatedCount > 0) {
    await mergePriceCacheEntries({}, quotesBySymbol, nowIso);
  }

  const source: 'nse+yahoo' | 'yahoo' | 'nse' =
    usedNse && usedYahoo ? 'nse+yahoo' : usedNse ? 'nse' : 'yahoo';

  sendJson(res, 200, {
    updatedAt: nowIso,
    updatedCount,
    source,
    quotesBySymbol,
  });
}

async function handleGetNifty500(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url ?? '/', 'http://localhost');
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

  if (
    !forceRefresh &&
    nifty500Cache &&
    Date.now() - nifty500Cache.fetchedAt < NIFTY500_TTL_MS
  ) {
    sendJson(res, 200, nifty500Cache.payload);
    return;
  }

  try {
    const nseData = await fetchNseNifty500Index();
    const nowIso = new Date().toISOString();
    if (Object.keys(nseData.quotesBySymbol).length > 0) {
      await mergePriceCacheEntries({}, nseData.quotesBySymbol, nowIso);
    }
    const payload = {
      index: 'NIFTY 500',
      fetchedAt: nowIso,
      source: 'nse' as const,
      indexQuote: nseData.indexQuote,
      count: nseData.constituents.length,
      constituents: nseData.constituents,
      quotesBySymbol: nseData.quotesBySymbol,
    };
    nifty500Cache = { fetchedAt: Date.now(), payload };
    sendJson(res, 200, payload);
  } catch {
    const priceCache = await readPriceCache();
    const constituents = Object.entries(priceCache.quotesBySymbol).map(([symbol, q]) => ({
      symbol,
      companyName: null,
      industry: null,
      price: q.price,
      prevClose: q.prevClose,
      changePct: q.changePct,
      open: null,
      dayHigh: null,
      dayLow: null,
      volume: null,
      yearHigh: null,
      yearLow: null,
    }));
    sendJson(res, 200, {
      index: 'NIFTY 500',
      fetchedAt: priceCache.updatedAt ?? new Date().toISOString(),
      source: 'cache' as const,
      indexQuote: priceCache.quotesBySymbol.NIFTY500 ?? null,
      count: constituents.length,
      constituents,
      quotesBySymbol: priceCache.quotesBySymbol,
    });
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? decodeXmlEntities(match[1]) : '';
}

function buildNewsQuery(symbol: string, companyName?: string): { cleanSearchName: string; newsQuery: string } {
  const isIndex = isIndexSymbol(symbol);
  const nseSym = toNseSymbol(symbol);
  const cleanSearchName = (companyName || symbol)
    .replace(/\b(Limited|Ltd\.?|Index)\b/gi, '')
    .trim();
  const newsQuery = isIndex
    ? `${cleanSearchName} NSE market`
    : `${cleanSearchName} ${nseSym} stock`;
  return { cleanSearchName, newsQuery };
}

async function fetchGoogleNews(query: string): Promise<NewsArticle[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:14d`)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const xml = await fetchText(url, 15000);
  const items: Array<NewsArticle & { ts: number }> = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);
  for (const m of itemMatches) {
    const block = m[1];
    const rawTitle = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const pubDate = extractTag(block, 'pubDate');
    let source = extractTag(block, 'source');
    let title = rawTitle;
    if (!source && rawTitle.includes(' - ')) {
      const idx = rawTitle.lastIndexOf(' - ');
      title = rawTitle.slice(0, idx).trim();
      source = rawTitle.slice(idx + 3).trim();
    } else if (source && rawTitle.endsWith(` - ${source}`)) {
      title = rawTitle.slice(0, rawTitle.length - source.length - 3).trim();
    }
    if (!title || !link) continue;
    const ts = Date.parse(pubDate) || 0;
    items.push({ title, link, pubDate, source: source || 'Google News', ts });
  }
  return items
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 20)
    .map(({ ts: _ts, ...rest }) => rest);
}

interface NewsBatchContext {
  entries: Record<string, CachedSymbolNews>;
  symbolNames: Record<string, string>;
}

const newsBatchRunner = createBatchJobRunner<NewsBatchContext>({
  batchSize: NEWS_BATCH_SIZE,
  batchIntervalMs: NEWS_BATCH_INTERVAL_MS,
  itemConcurrency: NEWS_ITEM_CONCURRENCY,
  itemDelayMs: NEWS_ITEM_DELAY_MS,
  processItem: async (sym, ctx, signal) => {
    const { newsQuery } = buildNewsQuery(sym, ctx.symbolNames[sym]);
    const items = await fetchGoogleNews(newsQuery);
    if (signal.aborted) return false;
    ctx.entries[sym] = {
      updatedAt: new Date().toISOString(),
      query: newsQuery,
      items,
    };
    return true;
  },
  commitBatch: async (ctx, completedAt) => {
    const updatedSyms = Object.keys(ctx.entries);
    if (updatedSyms.length > 0) {
      await mergeNewsCacheEntries(ctx.entries, completedAt);
      invalidateDetailsCacheForSymbols(updatedSyms);
    }
    return updatedSyms;
  },
});

function startNewsBatchJob(symbols: string[], symbolNames: Record<string, string>): NewsBatchStatus {
  return newsBatchRunner.start(symbols, async () => ({
    entries: {},
    symbolNames,
  }));
}

async function fetchWikipediaSummary(searchQuery: string): Promise<{
  title: string;
  extract: string;
  url: string;
} | null> {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encodeURIComponent(searchQuery)}`;
  const searchJson = await fetchJson(searchUrl, 12000);
  const hits: Array<{ title: string }> = searchJson?.query?.search ?? [];
  for (const hit of hits) {
    const title = hit.title;
    if (!title) continue;
    try {
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
      const p = await fetchJson(summaryUrl, 12000);
      if (p?.type === 'disambiguation') continue;
      if (p?.extract) {
        return {
          title: p.title ?? title,
          extract: String(p.extract),
          url: p?.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
        };
      }
    } catch {
      // try next search hit
    }
  }
  return null;
}

async function fetchNseQuarters(nseSym: string) {
  const url = `https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getIntegratedFilingData&symbol=${encodeURIComponent(nseSym)}`;
  const rows = await fetchNseJson(url, 15000);
  if (!Array.isArray(rows)) return [];
  const byQuarter = new Map<string, {
    quarterEnded: string;
    consolidated: string;
    incomeCr: number | null;
    pbtCr: number | null;
    netProfitCr: number | null;
    eps: number | null;
    ts: number;
  }>();

  for (const r of rows) {
    const q = r?.gfrQuaterEnded;
    if (!q) continue;
    const ts = Date.parse(q);
    if (!Number.isFinite(ts)) continue;
    const kind = String(r?.gfrConsolidated ?? '');
    const netProfit = num(r?.gfrNetProLoss);
    const prev = byQuarter.get(q);
    if (!prev || (kind === 'Consolidated' && prev.consolidated !== 'Consolidated' && netProfit !== null)) {
      const inc = num(r?.gfrTotalIncome);
      const pbt = num(r?.gfrProBefTax);
      byQuarter.set(q, {
        quarterEnded: q,
        consolidated: kind || 'Standalone',
        incomeCr: inc !== null ? Number((inc / 100).toFixed(2)) : null,
        pbtCr: pbt !== null ? Number((pbt / 100).toFixed(2)) : null,
        netProfitCr: netProfit !== null ? Number((netProfit / 100).toFixed(2)) : null,
        eps: num(r?.gfrErnPerShare),
        ts,
      });
    }
  }

  return Array.from(byQuarter.values())
    .sort((a, b) => a.ts - b.ts)
    .slice(-8)
    .reverse()
    .map(({ ts: _ts, ...rest }) => rest);
}

async function fetchNseRatios(nseSym: string) {
  const url = `https://www.nseindia.com/api/results-comparision?symbol=${encodeURIComponent(nseSym)}`;
  const d = await fetchNseJson(url, 15000);
  const row = d?.resCmpData?.[0];
  if (!row) return null;
  return {
    debtToEquity: num(row.re_debt_eqt_rat),
    interestCoverage: num(row.re_int_ser_cov),
    asOf: row.re_to_dt ?? null,
  };
}

async function fetchNseAnnouncements(nseSym: string) {
  const url = `https://www.nseindia.com/api/corporate-announcements?index=equities&symbol=${encodeURIComponent(nseSym)}`;
  const rows = await fetchNseJson(url, 15000);
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 20).map((r: any) => ({
    date: String(r?.an_dt ?? r?.exchdisstime ?? ''),
    subject: String(r?.desc ?? 'Corporate Announcement'),
    details: String(r?.attchmntText ?? ''),
    summary: r?.voiceSummary ? String(r.voiceSummary) : null,
    attachmentUrl: r?.attchmntFile ? String(r.attchmntFile) : null,
    fileSize: r?.attFileSize ? String(r.attFileSize) : null,
  }));
}

async function handleStockDetails(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url ?? '/', 'http://localhost');
  const symbol = (reqUrl.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const companyNameParam = (reqUrl.searchParams.get('name') ?? '').trim();
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

  if (!symbol) {
    sendJson(res, 400, { error: 'symbol query parameter is required' });
    return;
  }

  const cacheKey = `${symbol}:${companyNameParam}`;
  const cached = detailsCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < DETAILS_TTL_MS) {
    sendJson(res, 200, cached.payload);
    return;
  }

  const isIndex = isIndexSymbol(symbol);
  const nseSym = toNseSymbol(symbol);
  const yahooSym = toYahooSymbol(symbol);

  const [nseQuoteRes, yahooRes, quartersRes, ratiosRes, annRes] = await Promise.allSettled([
    isIndex
      ? Promise.resolve(null)
      : fetchNseJson(
          `https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getSymbolData&marketType=N&series=EQ&symbol=${encodeURIComponent(nseSym)}`,
          15000
        ),
    fetchYahooChartForSymbol(symbol, '1y'),
    isIndex ? Promise.resolve([]) : fetchNseQuarters(nseSym),
    isIndex ? Promise.resolve(null) : fetchNseRatios(nseSym),
    isIndex ? Promise.resolve([]) : fetchNseAnnouncements(nseSym),
  ]);

  const eq = nseQuoteRes.status === 'fulfilled' ? nseQuoteRes.value?.equityResponse?.[0] : null;
  const metaData = eq?.metaData ?? null;
  const tradeInfo = eq?.tradeInfo ?? null;
  const priceInfo = eq?.priceInfo ?? null;
  const secInfo = eq?.secInfo ?? null;
  const yahooMeta = yahooRes.status === 'fulfilled' ? yahooRes.value?.meta : null;

  const resolvedCompanyName =
    metaData?.companyName ??
    yahooMeta?.longName ??
    yahooMeta?.shortName ??
    (companyNameParam || symbol);

  const { cleanSearchName, newsQuery } = buildNewsQuery(symbol, resolvedCompanyName);

  const newsCache = await readNewsCache();
  const cachedNewsEntry = newsCache.newsBySymbol[symbol];
  const shouldFetchNews = forceRefresh || !cachedNewsEntry;

  const [newsRes, wikiRes] = await Promise.allSettled([
    shouldFetchNews ? fetchGoogleNews(newsQuery) : Promise.resolve(cachedNewsEntry.items),
    fetchWikipediaSummary(cleanSearchName || symbol),
  ]);

  let resolvedNews: NewsArticle[] = cachedNewsEntry?.items ?? [];
  let newsUpdatedAt: string | null = cachedNewsEntry?.updatedAt ?? null;
  if (shouldFetchNews && newsRes.status === 'fulfilled') {
    resolvedNews = newsRes.value;
    const nowIso = new Date().toISOString();
    newsUpdatedAt = nowIso;
    await mergeNewsCacheEntries(
      {
        [symbol]: {
          updatedAt: nowIso,
          query: newsQuery,
          items: resolvedNews,
        },
      },
      nowIso
    );
  }

  const yahooPrice = num(yahooMeta?.regularMarketPrice);
  const yahooPrev = num(yahooMeta?.chartPreviousClose);
  const lastPrice = num(tradeInfo?.lastPrice) ?? num(metaData?.closePrice) ?? yahooPrice;
  const previousClose = num(metaData?.previousClose) ?? yahooPrev;
  const change =
    num(metaData?.change) ??
    (lastPrice !== null && previousClose !== null ? Number((lastPrice - previousClose).toFixed(2)) : null);
  const changePct =
    num(metaData?.pChange) ??
    (lastPrice !== null && previousClose ? Number((((lastPrice - previousClose) / previousClose) * 100).toFixed(2)) : null);

  const payload = {
    symbol,
    resolvedSymbol: nseSym,
    yahooSymbol: yahooSym,
    isIndex,
    fetchedAt: new Date().toISOString(),
    quote: {
      companyName: resolvedCompanyName,
      isin: metaData?.isinCode ?? null,
      series: metaData?.series ?? null,
      status: secInfo?.secStatus ?? metaData?.symbolStatus ?? null,
      listingDate: secInfo?.listingDate ?? null,
      lastUpdateTime: eq?.lastUpdateTime ?? null,
      lastPrice,
      previousClose,
      open: num(metaData?.open),
      dayHigh: num(metaData?.dayHigh) ?? num(yahooMeta?.regularMarketDayHigh),
      dayLow: num(metaData?.dayLow) ?? num(yahooMeta?.regularMarketDayLow),
      vwap: num(metaData?.averagePrice),
      change,
      changePct,
      yearHigh: num(priceInfo?.yearHigh) ?? num(yahooMeta?.fiftyTwoWeekHigh),
      yearHighDate: priceInfo?.yearHightDt ?? null,
      yearLow: num(priceInfo?.yearLow) ?? num(yahooMeta?.fiftyTwoWeekLow),
      yearLowDate: priceInfo?.yearLowDt ?? null,
      priceBand: priceInfo?.priceBand ?? null,
      tickSize: num(priceInfo?.tickSize),
      volume: num(tradeInfo?.totalTradedVolume) ?? num(yahooMeta?.regularMarketVolume),
      tradedValue: num(tradeInfo?.totalTradedValue),
      deliveryQuantity: num(tradeInfo?.deliveryquantity),
      deliveryPct: num(tradeInfo?.deliveryToTradedQuantity),
      totalMarketCap: num(tradeInfo?.totalMarketCap),
      freeFloatMarketCap: num(tradeInfo?.ffmc),
      faceValue: num(tradeInfo?.faceValue),
      applicableMargin: num(tradeInfo?.applicableMargin),
      dailyVolatility: num(priceInfo?.cmDailyVolatility),
      annualVolatility: num(priceInfo?.cmAnnualVolatility),
      symbolPe: num(secInfo?.pdSymbolPe),
      sectorPe: num(secInfo?.pdSectorPe),
      macro: secInfo?.macro ?? null,
      sector: secInfo?.sector ?? null,
      industry: secInfo?.industryInfo ?? null,
      basicIndustry: secInfo?.basicIndustry ?? null,
      indexList: Array.isArray(secInfo?.indexList) ? secInfo.indexList : [],
    },
    ratios: ratiosRes.status === 'fulfilled' ? ratiosRes.value : null,
    quarters: quartersRes.status === 'fulfilled' ? quartersRes.value : [],
    announcements: annRes.status === 'fulfilled' ? annRes.value : [],
    news: resolvedNews,
    newsUpdatedAt,
    wiki: wikiRes.status === 'fulfilled' ? wikiRes.value : null,
  };

  detailsCache.set(cacheKey, { fetchedAt: Date.now(), payload });
  sendJson(res, 200, payload);
}

async function handleChartTimeframe(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url ?? '/', 'http://localhost');
  const symbol = (reqUrl.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const tfParam = (reqUrl.searchParams.get('timeframe') ?? 'D').trim() as TimeframeKey;
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

  if (!symbol) {
    sendJson(res, 400, { error: 'symbol query parameter is required' });
    return;
  }
  if (!(tfParam in TIMEFRAME_SPEC)) {
    sendJson(res, 400, { error: `Unsupported timeframe: ${tfParam}` });
    return;
  }

  const spec = TIMEFRAME_SPEC[tfParam];
  const cacheKey = `${symbol}:${tfParam}`;
  const cached = chartCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < cached.ttlMs) {
    sendJson(res, 200, cached.payload);
    return;
  }

  const yahooSym = toYahooSymbol(symbol);
  let lastError: unknown = null;
  for (const range of spec.ranges) {
    try {
      const { bars, meta, yahooSym: resolvedYahooSym } = await fetchYahooChartForSymbol(
        symbol,
        range,
        spec.interval,
        spec.intraday
      );
      if (bars.length > 0) {
        const last = bars[bars.length - 1];
        const prev = bars[bars.length - 2] ?? last;
        const livePrice = num(meta?.regularMarketPrice) ?? last.close;
        const prevClose = num(meta?.chartPreviousClose) ?? prev.close ?? livePrice;
        const changePct = prevClose ? ((livePrice - prevClose) / prevClose) * 100 : 0;
        const payload = {
          symbol,
          timeframe: tfParam,
          yahooSymbol: resolvedYahooSym,
          delayed: true,
          source: 'yahoo' as const,
          fetchedAt: new Date().toISOString(),
          bars,
          quote: {
            price: Number(livePrice.toFixed(2)),
            prevClose: Number(prevClose.toFixed(2)),
            changePct: Number(changePct.toFixed(2)),
          },
        };
        chartCache.set(cacheKey, { fetchedAt: Date.now(), ttlMs: spec.ttlMs, payload });
        sendJson(res, 200, payload);
        return;
      }
    } catch (err) {
      lastError = err;
    }
  }

  // Fallback to cached daily bars for D and aggregated W when Yahoo is unreachable
  if (tfParam === 'D' || tfParam === 'W') {
    const priceCache = await readPriceCache();
    const cachedDaily = priceCache.barsBySymbol[symbol];
    if (cachedDaily && cachedDaily.length > 0) {
      const bars = tfParam === 'W' ? aggregateDailyToWeekly(cachedDaily) : cachedDaily;
      const payload = {
        symbol,
        timeframe: tfParam,
        yahooSymbol: yahooSym,
        delayed: true,
        source: 'cache' as const,
        fetchedAt: priceCache.updatedAt ?? new Date().toISOString(),
        bars,
        quote: priceCache.quotesBySymbol[symbol] ?? null,
      };
      sendJson(res, 200, payload);
      return;
    }
  }

  sendJson(res, 502, {
    error:
      lastError instanceof Error
        ? lastError.message
        : `Unable to fetch ${tfParam} delayed data for ${symbol}`,
  });
}

async function handleIndianMarketStatus(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url ?? '/', 'http://localhost');
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1';
  const now = Date.now();

  let statusPayload =
    !forceRefresh && marketStatusCache && now - marketStatusCache.fetchedAt < MARKET_STATUS_TTL_MS
      ? marketStatusCache.payload
      : null;

  let holidaysPayload =
    !forceRefresh && holidayMasterCache && now - holidayMasterCache.fetchedAt < HOLIDAY_MASTER_TTL_MS
      ? holidayMasterCache.holidays
      : null;

  const [statusRes, holidayRes] = await Promise.allSettled([
    statusPayload ? Promise.resolve(null) : fetchNseJson('https://www.nseindia.com/api/marketStatus', 6000),
    holidaysPayload ? Promise.resolve(null) : fetchNseJson('https://www.nseindia.com/api/holiday-master?type=trading', 6000),
  ]);

  let source: 'nse' | 'fallback' = 'fallback';

  if (statusPayload) {
    source = 'nse';
  } else if (statusRes.status === 'fulfilled' && statusRes.value) {
    const states: any[] = Array.isArray(statusRes.value?.marketState) ? statusRes.value.marketState : [];
    const cm = states.find((s) => String(s?.market ?? '').toLowerCase() === 'capital market') ?? states[0];
    if (cm) {
      statusPayload = {
        capitalMarketStatus: cm.marketStatus ? String(cm.marketStatus) : null,
        tradeDate: parseNseDateToIso(cm.tradeDate),
      };
      marketStatusCache = { fetchedAt: Date.now(), payload: statusPayload };
      source = 'nse';
    }
  }

  if (!holidaysPayload && holidayRes.status === 'fulfilled' && holidayRes.value) {
    const cmHolidays: any[] = Array.isArray(holidayRes.value?.CM) ? holidayRes.value.CM : [];
    const parsed: Record<string, string> = {};
    for (const h of cmHolidays) {
      const iso = parseNseDateToIso(h?.tradingDate);
      const desc = typeof h?.description === 'string' ? h.description.trim() : '';
      if (iso && desc) {
        parsed[iso] = desc;
      }
    }
    if (Object.keys(parsed).length > 0) {
      holidaysPayload = parsed;
      holidayMasterCache = { fetchedAt: Date.now(), holidays: parsed };
      source = 'nse';
    }
  } else if (holidaysPayload) {
    source = 'nse';
  }

  sendJson(res, 200, {
    fetchedAt: new Date().toISOString(),
    capitalMarketStatus: statusPayload?.capitalMarketStatus ?? null,
    tradeDate: statusPayload?.tradeDate ?? null,
    holidays: holidaysPayload ?? {},
    source,
  });
}

function attachMarketMiddleware(middlewares: Connect.Server): void {
  middlewares.use(async (req, res, next) => {
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/api/market/')) {
      next();
      return;
    }

    try {
      const pathname = new URL(rawUrl, 'http://localhost').pathname;
      if (pathname === '/api/market/cached-prices' && req.method === 'GET') {
        const cache = await readPriceCache();
        sendJson(res, 200, cache);
        return;
      }
      if (pathname === '/api/market/cached-news' && req.method === 'GET') {
        const reqUrl = new URL(rawUrl, 'http://localhost');
        const symbol = (reqUrl.searchParams.get('symbol') ?? '').trim().toUpperCase();
        const cache = await readNewsCache();
        if (symbol) {
          const entry = cache.newsBySymbol[symbol] ?? null;
          sendJson(res, 200, {
            symbol,
            updatedAt: entry?.updatedAt ?? null,
            query: entry?.query ?? null,
            items: entry?.items ?? [],
          });
          return;
        }
        sendJson(res, 200, cache);
        return;
      }
      if (pathname === '/api/market/price-status' && req.method === 'GET') {
        const cache = await readPriceCache();
        const status = priceBatchRunner.getStatus();
        sendJson(res, 200, {
          ...status,
          updatedAt: status.updatedAt ?? cache.updatedAt,
          cachedCount: Object.keys(cache.barsBySymbol).length,
        });
        return;
      }
      if (pathname === '/api/market/news-status' && req.method === 'GET') {
        const cache = await readNewsCache();
        const status = newsBatchRunner.getStatus();
        sendJson(res, 200, {
          ...status,
          updatedAt: status.updatedAt ?? cache.updatedAt,
          cachedCount: Object.keys(cache.newsBySymbol).length,
        });
        return;
      }
      if (pathname === '/api/market/update-all' && req.method === 'POST') {
        await handleUpdateAll(req, res);
        return;
      }
      if (pathname === '/api/market/refresh-quotes' && req.method === 'POST') {
        await handleRefreshQuotes(req, res);
        return;
      }
      if (pathname === '/api/market/cancel-update' && req.method === 'POST') {
        priceBatchRunner.cancel();
        newsBatchRunner.cancel();
        sendJson(res, 200, {
          priceStatus: priceBatchRunner.getStatus(),
          newsStatus: newsBatchRunner.getStatus(),
        });
        return;
      }
      if (pathname === '/api/market/nifty500' && req.method === 'GET') {
        await handleGetNifty500(req, res);
        return;
      }
      if (pathname === '/api/market/chart' && req.method === 'GET') {
        await handleChartTimeframe(req, res);
        return;
      }
      if (pathname === '/api/market/stock-details' && req.method === 'GET') {
        await handleStockDetails(req, res);
        return;
      }
      if (pathname === '/api/market/status' && req.method === 'GET') {
        await handleIndianMarketStatus(req, res);
        return;
      }
      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Internal market API error',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });
}

export function marketApiPlugin(): Plugin {
  return {
    name: 'geniusstocks-market-api',
    configureServer(server) {
      attachMarketMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMarketMiddleware(server.middlewares);
    },
  };
}
