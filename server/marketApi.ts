import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  AI_PREDICTION_HORIZON,
  AI_PREDICTION_TTL_MS,
  AiPredictionData,
  BatchJobStatus,
  CachedQuote,
  CachedSymbolNews,
  CandleBar,
  DEFAULT_DAILY_RANGE,
  DEFAULT_GEMINI_MODEL,
  DETAILS_TTL_MS,
  HOLIDAY_MASTER_TTL_MS,
  INITIAL_BATCH_STATUS,
  MARKET_STATUS_TTL_MS,
  NewsArticle,
  NewsBatchStatus,
  NewsCacheFile,
  NEWS_BATCH_INTERVAL_MS,
  NEWS_BATCH_SIZE,
  NEWS_ITEM_CONCURRENCY,
  NEWS_ITEM_DELAY_MS,
  NIFTY500_TTL_MS,
  NIGHTLY_UPDATE_HOUR,
  NIGHTLY_UPDATE_MINUTE,
  NIGHTLY_UPDATE_TIMEZONE,
  NightlyJobStatus,
  PRICE_BATCH_INTERVAL_MS,
  PRICE_BATCH_SIZE,
  PRICE_ITEM_CONCURRENCY,
  PRICE_ITEM_DELAY_MS,
  PriceBatchStatus,
  PriceCacheFile,
  STARTUP_BARS_LIMIT,
  TIMEFRAME_SPEC,
  TimeframeKey,
} from './core/marketTypes';
import {
  buildSymbolListAndNames,
  computeNextNightlyRun,
  createNightlyStatusDefaults,
  formatScheduleLabel,
} from './core/nightlySchedule';
import {
  buildAiPredictionStockContext,
  fetchGeminiWeeklyPrediction,
  sanitizeRequestedModel,
} from './core/aiPrediction';
import {
  aggregateDailyToWeekly,
  buildNewsQuery,
  buildStockDetailsPayload,
  createMemoryNseCookieStore,
  fetchGoogleNews,
  fetchNseAnnouncements,
  fetchNseJson,
  fetchNseNifty500Index,
  fetchNseQuarters,
  fetchNseRatios,
  fetchWikipediaSummary,
  fetchYahooChartForSymbol,
  fetchYahooSparkQuotes,
  isIndexSymbol,
  num,
  parseNseDateToIso,
  toNseSymbol,
  toYahooSymbol,
} from './core/marketFetchers';

export type {
  BatchJobStatus,
  CachedQuote,
  CachedSymbolNews,
  CandleBar,
  NewsArticle,
  NewsBatchStatus,
  PriceBatchStatus,
};

const CACHE_DIR = path.resolve(process.cwd(), 'data');
const CACHE_FILE = path.join(CACHE_DIR, 'prices-cache.json');
const NEWS_CACHE_FILE = path.join(CACHE_DIR, 'news-cache.json');
const STOCKS_CACHE_FILE = path.join(CACHE_DIR, 'stocks-cache.json');
const NIGHTLY_STATUS_FILE = path.join(CACHE_DIR, 'nightly-status.json');
const AI_PREDICTIONS_CACHE_FILE = path.join(CACHE_DIR, 'ai-predictions-cache.json');

let nifty500Cache: { fetchedAt: number; payload: any } | null = null;
let priceCacheMemory: PriceCacheFile | null = null;
let newsCacheMemory: NewsCacheFile | null = null;
let stocksCacheMemory: { updatedAt: string | null; stocks: any[] } | null = null;
let nightlyStatusMemory: NightlyJobStatus | null = null;
let aiPredictionsCacheMemory: Record<string, { expiresAt: number; data: AiPredictionData }> | null =
  null;
let nightlyTimer: ReturnType<typeof setTimeout> | null = null;
let nightlySchedulerStarted = false;
let activeNightlyRun = false;

const detailsCache = new Map<string, { fetchedAt: number; payload: unknown }>();
const chartCache = new Map<string, { fetchedAt: number; ttlMs: number; payload: unknown }>();

const nseCookieStore = createMemoryNseCookieStore();
let marketStatusCache: {
  fetchedAt: number;
  payload: { capitalMarketStatus: string | null; tradeDate: string | null };
} | null = null;
let holidayMasterCache: { fetchedAt: number; holidays: Record<string, string> } | null = null;

const withPriceCacheLock = createAsyncLock();
const withNewsCacheLock = createAsyncLock();

interface BatchJobRunner<TBatchCtx> {
  getStatus: () => BatchJobStatus;
  cancel: () => void;
  start: (
    symbols: string[],
    createContext: (batch: string[], signal: AbortSignal) => Promise<TBatchCtx>
  ) => BatchJobStatus;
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
  onComplete?: (status: BatchJobStatus) => void | Promise<void>;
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
          const wasRunning = status.running;
          status = {
            ...status,
            running: false,
            nextBatchAt: null,
          };
          if (abortController === controller) {
            abortController = null;
          }
          if (wasRunning && !signal.aborted && options.onComplete) {
            void Promise.resolve(options.onComplete(getStatus())).catch(() => undefined);
          }
        }
      }
    })();

    return getStatus();
  };

  return { getStatus, cancel, start };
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
    let fetched: { bars: CandleBar[]; meta: any };
    try {
      fetched = await fetchYahooChartForSymbol(sym, DEFAULT_DAILY_RANGE);
    } catch {
      fetched = await fetchYahooChartForSymbol(sym, '1y');
    }
    const { bars, meta } = fetched;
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
  onComplete: () => finalizeNightlyJobIfDone(),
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
  onComplete: () => finalizeNightlyJobIfDone(),
});

function startNewsBatchJob(symbols: string[], symbolNames: Record<string, string>): NewsBatchStatus {
  return newsBatchRunner.start(symbols, async () => ({
    entries: {},
    symbolNames,
  }));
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

  activeNightlyRun = false;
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
      const nseData = await fetchNseNifty500Index(nseCookieStore);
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
    const nseData = await fetchNseNifty500Index(nseCookieStore);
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
          15000,
          nseCookieStore
        ),
    fetchYahooChartForSymbol(symbol, '1y'),
    isIndex ? Promise.resolve([]) : fetchNseQuarters(nseSym, nseCookieStore),
    isIndex ? Promise.resolve(null) : fetchNseRatios(nseSym, nseCookieStore),
    isIndex ? Promise.resolve([]) : fetchNseAnnouncements(nseSym, nseCookieStore),
  ]);

  const eq = nseQuoteRes.status === 'fulfilled' ? nseQuoteRes.value?.equityResponse?.[0] : null;
  const yahooMeta = yahooRes.status === 'fulfilled' ? yahooRes.value?.meta : null;

  const resolvedCompanyName =
    eq?.metaData?.companyName ??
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

  const payload = buildStockDetailsPayload({
    symbol,
    nseSym,
    yahooSym,
    isIndex,
    resolvedCompanyName,
    eq,
    yahooMeta,
    ratios: ratiosRes.status === 'fulfilled' ? ratiosRes.value : null,
    quarters: quartersRes.status === 'fulfilled' ? quartersRes.value : [],
    announcements: annRes.status === 'fulfilled' ? annRes.value : [],
    news: resolvedNews,
    newsUpdatedAt,
    wiki: wikiRes.status === 'fulfilled' ? wikiRes.value : null,
  });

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

  if (!forceRefresh && (tfParam === 'D' || tfParam === 'W')) {
    const priceCache = await readPriceCache();
    const cachedDaily = priceCache.barsBySymbol[symbol];
    const updatedMs = priceCache.updatedAt ? Date.parse(priceCache.updatedAt) : NaN;
    if (
      cachedDaily &&
      cachedDaily.length > STARTUP_BARS_LIMIT &&
      Number.isFinite(updatedMs) &&
      Date.now() - updatedMs < spec.ttlMs
    ) {
      const bars = tfParam === 'W' ? aggregateDailyToWeekly(cachedDaily) : cachedDaily;
      const payload = {
        symbol,
        timeframe: tfParam,
        yahooSymbol: toYahooSymbol(symbol),
        delayed: true,
        source: 'cache' as const,
        fetchedAt: priceCache.updatedAt ?? new Date().toISOString(),
        bars,
        quote: priceCache.quotesBySymbol[symbol] ?? null,
      };
      chartCache.set(cacheKey, { fetchedAt: Date.now(), ttlMs: spec.ttlMs, payload });
      sendJson(res, 200, payload);
      return;
    }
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
        const prevClose =
          tfParam === 'D'
            ? prev.close || livePrice
            : num(meta?.regularMarketPreviousClose) ??
              num(meta?.previousClose) ??
              prev.close ??
              livePrice;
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
    statusPayload
      ? Promise.resolve(null)
      : fetchNseJson('https://www.nseindia.com/api/marketStatus', 6000, nseCookieStore),
    holidaysPayload
      ? Promise.resolve(null)
      : fetchNseJson('https://www.nseindia.com/api/holiday-master?type=trading', 6000, nseCookieStore),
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

async function readAiPredictionsCache(): Promise<
  Record<string, { expiresAt: number; data: AiPredictionData }>
> {
  if (aiPredictionsCacheMemory) {
    return aiPredictionsCacheMemory;
  }
  let loaded: Record<string, { expiresAt: number; data: AiPredictionData }> = {};
  try {
    const raw = await fs.readFile(AI_PREDICTIONS_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      loaded = parsed as Record<string, { expiresAt: number; data: AiPredictionData }>;
    }
  } catch {
    loaded = {};
  }
  aiPredictionsCacheMemory = loaded;
  return loaded;
}

async function handleAiPrediction(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url ?? '/', 'http://localhost');
  const symbol = (reqUrl.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const companyNameParam = (reqUrl.searchParams.get('name') ?? '').trim();
  const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

  if (!symbol) {
    sendJson(res, 400, { error: 'symbol query parameter is required' });
    return;
  }

  let requestedModel: string | undefined;
  try {
    requestedModel = sanitizeRequestedModel(reqUrl.searchParams.get('model'));
  } catch (err) {
    sendJson(res, 400, {
      error: err instanceof Error ? err.message : 'Invalid model parameter',
    });
    return;
  }

  const cacheHorizon = requestedModel
    ? `${AI_PREDICTION_HORIZON}:${requestedModel}`
    : AI_PREDICTION_HORIZON;
  const cacheKey = `${symbol}:${cacheHorizon}`;
  const cacheMap = await readAiPredictionsCache();
  const cachedEntry = cacheMap[cacheKey];
  if (!forceRefresh && cachedEntry && cachedEntry.expiresAt > Date.now()) {
    sendJson(res, 200, { ...cachedEntry.data, cached: true });
    return;
  }

  const apiKey = (process.env.Gemini_API ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    sendJson(res, 503, {
      error: 'Gemini_API environment variable is not configured on the local server.',
    });
    return;
  }

  const isIndex = isIndexSymbol(symbol);
  const [priceCache, newsCache] = await Promise.all([readPriceCache(), readNewsCache()]);
  let dailyBars = priceCache.barsBySymbol[symbol] ?? [];
  let yahooMeta: any = null;

  if (dailyBars.length < 30) {
    try {
      const yahooRes = await fetchYahooChartForSymbol(symbol, DEFAULT_DAILY_RANGE, '1d', false);
      if (yahooRes.bars.length > dailyBars.length) {
        dailyBars = yahooRes.bars;
      }
      yahooMeta = yahooRes.meta;
    } catch {
      // Keep cached bars if available
    }
  }

  if (dailyBars.length === 0) {
    sendJson(res, 404, {
      error: `No historical price bars available for ${symbol} to generate AI prediction.`,
    });
    return;
  }

  let detailsPayload: any = null;
  for (const [key, entry] of detailsCache.entries()) {
    if (key.startsWith(`${symbol}:`) && Date.now() - entry.fetchedAt < DETAILS_TTL_MS) {
      detailsPayload = entry.payload;
      break;
    }
  }

  const resolvedCompanyName =
    detailsPayload?.quote?.companyName ??
    yahooMeta?.longName ??
    yahooMeta?.shortName ??
    (companyNameParam || symbol);

  let newsItems = newsCache.newsBySymbol[symbol]?.items ?? [];
  if (newsItems.length === 0 && Array.isArray(detailsPayload?.news)) {
    newsItems = detailsPayload.news;
  }
  if (newsItems.length === 0) {
    try {
      const { newsQuery } = buildNewsQuery(symbol, resolvedCompanyName);
      newsItems = await fetchGoogleNews(newsQuery);
    } catch {
      newsItems = [];
    }
  }

  const context = buildAiPredictionStockContext({
    symbol,
    companyName: resolvedCompanyName,
    isIndex,
    dailyBars,
    detailsPayload,
    fallbackQuote: priceCache.quotesBySymbol[symbol] ?? null,
    newsItems,
  });

  const model = requestedModel || process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const prediction = await fetchGeminiWeeklyPrediction({
    apiKey,
    model,
    fallbackModels: process.env.GEMINI_FALLBACK_MODEL,
    context,
  });

  cacheMap[cacheKey] = {
    expiresAt: Date.now() + AI_PREDICTION_TTL_MS,
    data: prediction,
  };
  aiPredictionsCacheMemory = cacheMap;
  await writeAtomicJson(AI_PREDICTIONS_CACHE_FILE, cacheMap).catch(() => undefined);

  sendJson(res, 200, prediction);
}

async function readStocksCache(): Promise<{ updatedAt: string | null; stocks: any[] }> {
  if (stocksCacheMemory) {
    return stocksCacheMemory;
  }
  try {
    const raw = await fs.readFile(STOCKS_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    stocksCacheMemory = {
      updatedAt: parsed.updatedAt ?? null,
      stocks: Array.isArray(parsed.stocks) ? parsed.stocks : [],
    };
  } catch {
    stocksCacheMemory = { updatedAt: null, stocks: [] };
  }
  return stocksCacheMemory;
}

function getNightlyScheduleConfig(): {
  enabled: boolean;
  timeZone: string;
  hour: number;
  minute: number;
  scheduleLabel: string;
} {
  const enabled = process.env.NIGHTLY_UPDATE_ENABLED !== 'false';
  const timeZone = process.env.NIGHTLY_UPDATE_TIMEZONE?.trim() || NIGHTLY_UPDATE_TIMEZONE;
  const rawHour = Number(process.env.NIGHTLY_UPDATE_HOUR ?? NIGHTLY_UPDATE_HOUR);
  const rawMinute = Number(process.env.NIGHTLY_UPDATE_MINUTE ?? NIGHTLY_UPDATE_MINUTE);
  const hour = Number.isInteger(rawHour) && rawHour >= 0 && rawHour <= 23 ? rawHour : NIGHTLY_UPDATE_HOUR;
  const minute =
    Number.isInteger(rawMinute) && rawMinute >= 0 && rawMinute <= 59
      ? rawMinute
      : NIGHTLY_UPDATE_MINUTE;
  return {
    enabled,
    timeZone,
    hour,
    minute,
    scheduleLabel: formatScheduleLabel(hour, minute, timeZone),
  };
}

async function readNightlyStatus(): Promise<NightlyJobStatus> {
  const cfg = getNightlyScheduleConfig();
  const now = new Date();
  if (!nightlyStatusMemory) {
    try {
      const raw = await fs.readFile(NIGHTLY_STATUS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      nightlyStatusMemory = createNightlyStatusDefaults(now, {
        ...parsed,
        enabled: cfg.enabled,
        timezone: cfg.timeZone,
        scheduleLabel: cfg.scheduleLabel,
      });
    } catch {
      nightlyStatusMemory = createNightlyStatusDefaults(now, {
        enabled: cfg.enabled,
        timezone: cfg.timeZone,
        scheduleLabel: cfg.scheduleLabel,
      });
    }
  }
  const nextRunMs = nightlyStatusMemory.nextRunAt ? Date.parse(nightlyStatusMemory.nextRunAt) : NaN;
  const nextRunAt =
    Number.isFinite(nextRunMs) && nextRunMs > now.getTime()
      ? nightlyStatusMemory.nextRunAt
      : computeNextNightlyRun(now, cfg).toISOString();
  return {
    ...nightlyStatusMemory,
    enabled: cfg.enabled,
    timezone: cfg.timeZone,
    scheduleLabel: cfg.scheduleLabel,
    nextRunAt,
  };
}

async function writeNightlyStatus(next: NightlyJobStatus): Promise<void> {
  nightlyStatusMemory = next;
  await writeAtomicJson(NIGHTLY_STATUS_FILE, next);
}

async function finalizeNightlyJobIfDone(): Promise<void> {
  if (!activeNightlyRun) return;
  if (priceBatchRunner.getStatus().running || newsBatchRunner.getStatus().running) return;
  activeNightlyRun = false;
  const current = await readNightlyStatus();
  if (current.lastOutcome !== 'started') return;
  const completedAt = new Date().toISOString();
  const cfg = getNightlyScheduleConfig();
  await writeNightlyStatus({
    ...current,
    lastOutcome: 'completed',
    lastCompletedAt: completedAt,
    lastError: null,
    nextRunAt: computeNextNightlyRun(new Date(), cfg).toISOString(),
  });
  console.log(
    JSON.stringify({
      message: 'nightly_job_completed',
      completedAt,
      symbolCount: current.lastSymbolCount,
    })
  );
}

async function resolveNodeNightlySymbols(): Promise<{
  symbols: string[];
  symbolNames: Record<string, string>;
}> {
  const stocksCache = await readStocksCache();
  if (stocksCache.stocks.length > 0) {
    return buildSymbolListAndNames(stocksCache.stocks);
  }

  const priceCache = await readPriceCache();
  const priceSyms = Array.from(
    new Set([
      ...Object.keys(priceCache.barsBySymbol),
      ...Object.keys(priceCache.quotesBySymbol),
    ])
  );
  if (priceSyms.length > 0) {
    return buildSymbolListAndNames(priceSyms.map((symbol) => ({ symbol })));
  }

  const nseData = await fetchNseNifty500Index(nseCookieStore);
  const nowIso = new Date().toISOString();
  if (nseData.constituents.length > 0) {
    const seededStocks = nseData.constituents.map((c) => ({
      symbol: c.symbol,
      name: c.companyName ?? c.symbol,
      sector: c.industry ?? 'Custom',
      watchlists: ['NIFTY 500', 'AllCash'],
      basePrice: c.price ?? 0,
      isCustom: false,
    }));
    stocksCacheMemory = { updatedAt: nowIso, stocks: seededStocks };
    await writeAtomicJson(STOCKS_CACHE_FILE, stocksCacheMemory);
    return buildSymbolListAndNames(seededStocks);
  }

  return { symbols: [], symbolNames: {} };
}

export async function runNightlyUpdateNow(): Promise<NightlyJobStatus> {
  const cfg = getNightlyScheduleConfig();
  const now = new Date();
  const nowIso = now.toISOString();
  const nextRunAt = computeNextNightlyRun(now, cfg).toISOString();
  const current = await readNightlyStatus();

  if (priceBatchRunner.getStatus().running || newsBatchRunner.getStatus().running) {
    const skipped: NightlyJobStatus = {
      ...current,
      nextRunAt,
      lastAttemptAt: nowIso,
      lastOutcome: 'skipped-running',
      lastError: null,
    };
    await writeNightlyStatus(skipped);
    return skipped;
  }

  try {
    const { symbols, symbolNames } = await resolveNodeNightlySymbols();
    if (symbols.length === 0) {
      const empty: NightlyJobStatus = {
        ...current,
        nextRunAt,
        lastAttemptAt: nowIso,
        lastOutcome: 'skipped-empty',
        lastError: 'No stocks available in cache or NSE Nifty 500 feed',
      };
      await writeNightlyStatus(empty);
      return empty;
    }

    nifty500Cache = null;
    activeNightlyRun = true;
    startPriceBatchJob(symbols, symbolNames);
    startNewsBatchJob(symbols, symbolNames);

    const started: NightlyJobStatus = {
      ...current,
      enabled: cfg.enabled,
      timezone: cfg.timeZone,
      scheduleLabel: cfg.scheduleLabel,
      nextRunAt,
      lastAttemptAt: nowIso,
      lastStartedAt: nowIso,
      lastOutcome: 'started',
      lastError: null,
      lastTriggerSource: 'nightly-cron',
      lastSymbolCount: symbols.length,
    };
    await writeNightlyStatus(started);
    console.log(
      JSON.stringify({
        message: 'nightly_job_started',
        startedAt: nowIso,
        symbolCount: symbols.length,
        nextRunAt,
      })
    );
    return started;
  } catch (err) {
    activeNightlyRun = false;
    const failed: NightlyJobStatus = {
      ...current,
      nextRunAt,
      lastAttemptAt: nowIso,
      lastOutcome: 'failed',
      lastError: err instanceof Error ? err.message : 'Nightly update failed to start',
      lastTriggerSource: 'nightly-cron',
    };
    await writeNightlyStatus(failed);
    return failed;
  }
}

export function startNightlyUpdateScheduler(): void {
  if (nightlySchedulerStarted) return;
  const cfg = getNightlyScheduleConfig();
  if (!cfg.enabled) {
    console.log('[geniusstocks-api] nightly 03:00 AM IST auto-update scheduler is disabled');
    return;
  }
  nightlySchedulerStarted = true;

  const scheduleNext = (fromDate = new Date()) => {
    if (!nightlySchedulerStarted) return;
    const target = computeNextNightlyRun(fromDate, cfg);
    const delayMs = Math.max(1000, target.getTime() - Date.now());
    nightlyTimer = setTimeout(() => {
      nightlyTimer = null;
      if (!nightlySchedulerStarted) return;
      if (Date.now() + 1000 < target.getTime()) {
        scheduleNext(new Date());
        return;
      }
      void runNightlyUpdateNow().finally(() => {
        scheduleNext(new Date(Date.now() + 1000));
      });
    }, delayMs);
    nightlyTimer.unref?.();
    console.log(
      `[geniusstocks-api] nightly auto-update scheduled for ${target.toISOString()} (${cfg.scheduleLabel})`
    );
  };

  scheduleNext();
}

export function stopNightlyUpdateScheduler(): void {
  nightlySchedulerStarted = false;
  if (nightlyTimer !== null) {
    clearTimeout(nightlyTimer);
    nightlyTimer = null;
  }
}

export async function handleMarketRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const rawUrl = req.url ?? '';
  if (!rawUrl.startsWith('/api/market/')) {
    return false;
  }

  try {
    const pathname = new URL(rawUrl, 'http://localhost').pathname;
    if (pathname === '/api/market/stocks' && req.method === 'GET') {
      const stocksCache = await readStocksCache();
      sendJson(res, 200, {
        updatedAt: stocksCache.updatedAt,
        count: stocksCache.stocks.length,
        stocks: stocksCache.stocks,
      });
      return true;
    }
    if (pathname === '/api/market/stocks' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const list = Array.isArray(body?.stocks) ? body.stocks : [];
      const nowIso = new Date().toISOString();
      const map = new Map<string, any>();
      if (stocksCacheMemory?.stocks) {
        for (const s of stocksCacheMemory.stocks) map.set(s.symbol, s);
      }
      for (const s of list) {
        if (s?.symbol) {
          const sym = String(s.symbol).trim().toUpperCase();
          map.set(sym, { ...s, symbol: sym });
        }
      }
      stocksCacheMemory = { updatedAt: nowIso, stocks: Array.from(map.values()) };
      await writeAtomicJson(STOCKS_CACHE_FILE, stocksCacheMemory);
      sendJson(res, 200, { ok: true, updatedAt: nowIso, upserted: list.length });
      return true;
    }
    if (pathname === '/api/market/import-bars' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const symbol = typeof body?.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
      const bars: CandleBar[] = Array.isArray(body?.bars) ? body.bars : [];
      if (!symbol || bars.length === 0) {
        sendJson(res, 400, { error: 'symbol and bars are required' });
        return true;
      }
      const nowIso = new Date().toISOString();
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 2] ?? last;
      const prevClose = prev.close || last.close;
      const changePct = prevClose ? ((last.close - prevClose) / prevClose) * 100 : 0;
      const quote: CachedQuote = {
        price: Number(last.close.toFixed(2)),
        prevClose: Number(prevClose.toFixed(2)),
        changePct: Number(changePct.toFixed(2)),
      };
      await mergePriceCacheEntries({ [symbol]: bars }, { [symbol]: quote }, nowIso);
      invalidateChartCacheForSymbols([symbol]);
      sendJson(res, 200, { ok: true, symbol, barCount: bars.length, quote, updatedAt: nowIso });
      return true;
    }
    if (pathname === '/api/market/cached-prices' && req.method === 'GET') {
      const reqUrl = new URL(rawUrl, 'http://localhost');
      const fullBars = reqUrl.searchParams.get('bars') === 'all';
      const cache = await readPriceCache();
      if (fullBars) {
        sendJson(res, 200, cache);
        return true;
      }
      const trimmedBars: Record<string, CandleBar[]> = {};
      for (const [sym, bars] of Object.entries(cache.barsBySymbol)) {
        trimmedBars[sym] =
          bars.length > STARTUP_BARS_LIMIT ? bars.slice(-STARTUP_BARS_LIMIT) : bars;
      }
      sendJson(res, 200, {
        updatedAt: cache.updatedAt,
        barsBySymbol: trimmedBars,
        quotesBySymbol: cache.quotesBySymbol,
      });
      return true;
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
        return true;
      }
      sendJson(res, 200, cache);
      return true;
    }
    if (pathname === '/api/market/price-status' && req.method === 'GET') {
      const cache = await readPriceCache();
      const status = priceBatchRunner.getStatus();
      sendJson(res, 200, {
        ...status,
        updatedAt: status.updatedAt ?? cache.updatedAt,
        cachedCount: Object.keys(cache.barsBySymbol).length,
      });
      return true;
    }
    if (pathname === '/api/market/news-status' && req.method === 'GET') {
      const cache = await readNewsCache();
      const status = newsBatchRunner.getStatus();
      sendJson(res, 200, {
        ...status,
        updatedAt: status.updatedAt ?? cache.updatedAt,
        cachedCount: Object.keys(cache.newsBySymbol).length,
      });
      return true;
    }
    if (pathname === '/api/market/nightly-status' && req.method === 'GET') {
      sendJson(res, 200, await readNightlyStatus());
      return true;
    }
    if (pathname === '/api/market/update-all' && req.method === 'POST') {
      await handleUpdateAll(req, res);
      return true;
    }
    if (pathname === '/api/market/refresh-quotes' && req.method === 'POST') {
      await handleRefreshQuotes(req, res);
      return true;
    }
    if (pathname === '/api/market/cancel-update' && req.method === 'POST') {
      const wasNightly = activeNightlyRun;
      activeNightlyRun = false;
      priceBatchRunner.cancel();
      newsBatchRunner.cancel();
      if (wasNightly) {
        const current = await readNightlyStatus();
        if (current.lastOutcome === 'started') {
          await writeNightlyStatus({
            ...current,
            lastOutcome: 'failed',
            lastCompletedAt: new Date().toISOString(),
            lastError: 'Cancelled',
          });
        }
      }
      sendJson(res, 200, {
        priceStatus: priceBatchRunner.getStatus(),
        newsStatus: newsBatchRunner.getStatus(),
      });
      return true;
    }
    if (pathname === '/api/market/nifty500' && req.method === 'GET') {
      await handleGetNifty500(req, res);
      return true;
    }
    if (pathname === '/api/market/chart' && req.method === 'GET') {
      await handleChartTimeframe(req, res);
      return true;
    }
    if (pathname === '/api/market/stock-details' && req.method === 'GET') {
      await handleStockDetails(req, res);
      return true;
    }
    if (pathname === '/api/market/ai-prediction' && req.method === 'GET') {
      await handleAiPrediction(req, res);
      return true;
    }
    if (pathname === '/api/market/status' && req.method === 'GET') {
      await handleIndianMarketStatus(req, res);
      return true;
    }
    sendJson(res, 404, { error: 'Not found' });
    return true;
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Internal market API error',
      });
    } else if (!res.writableEnded) {
      res.end();
    }
    return true;
  }
}
