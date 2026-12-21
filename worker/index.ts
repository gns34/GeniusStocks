import type { Env } from './env';
import type {
  BatchJobStatus,
  CachedQuote,
  CachedSymbolNews,
  CandleBar,
  NightlyJobStatus,
  TimeframeKey,
} from '../server/core/marketTypes';
import {
  AI_PREDICTION_HORIZON,
  AI_PREDICTION_TTL_MS,
  DEFAULT_DAILY_RANGE,
  DEFAULT_GEMINI_MODEL,
  DETAILS_TTL_MS,
  HOLIDAY_MASTER_TTL_MS,
  INITIAL_BATCH_STATUS,
  MARKET_STATUS_TTL_MS,
  NIFTY500_TTL_MS,
  STARTUP_BARS_LIMIT,
  TIMEFRAME_SPEC,
} from '../server/core/marketTypes';
import {
  buildAiPredictionStockContext,
  fetchGeminiWeeklyPrediction,
  sanitizeRequestedModel,
} from '../server/core/aiPrediction';
import {
  computeNextNightlyRun,
  createNightlyStatusDefaults,
} from '../server/core/nightlySchedule';
import {
  NseCookieStore,
  aggregateDailyToWeekly,
  buildNewsQuery,
  buildStockDetailsPayload,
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
} from '../server/core/marketFetchers';
import {
  StockRecord,
  buildCachedNewsResponse,
  buildCachedPricesResponse,
  deleteEphemeral,
  getAiPredictionCache,
  getAllQuotes,
  getAllStocks,
  getCachedNewsForSymbol,
  getCachedNewsStats,
  getCachedPriceStats,
  getEphemeral,
  getMeta,
  getStockDetailsCache,
  getSymbolBarsAndQuote,
  getTimeframeChartCache,
  jsonResponse,
  mergeNewsEntries,
  mergePriceEntries,
  saveAiPredictionCache,
  saveStockDetailsCache,
  saveTimeframeChartCache,
  setEphemeral,
  upsertStocks,
} from './db/market-db';

import { MarketCoordinatorDO } from './durable/market-coordinator';
export { MarketCoordinatorDO };

function getCoordinator(env: Env): DurableObjectStub<MarketCoordinatorDO> {
  return env.MARKET_COORDINATOR.getByName('global');
}

function createD1NseCookieStore(db: D1Database): NseCookieStore {
  const KEY = 'nse_cookie';
  return {
    async get() {
      return getEphemeral<string>(db, KEY);
    },
    async set(cookie: string, ttlMs: number) {
      await setEphemeral(db, KEY, cookie, ttlMs);
    },
    async clear() {
      await deleteEphemeral(db, KEY);
    },
  };
}

async function handlePriceStatus(env: Env): Promise<Response> {
  const [job, stats] = await Promise.all([
    getMeta<{ status: BatchJobStatus }>(env.DB, 'price_job'),
    getCachedPriceStats(env.DB),
  ]);
  const status = job?.status ?? INITIAL_BATCH_STATUS;
  return jsonResponse({
    ...status,
    updatedAt: status.updatedAt ?? stats.pricesUpdatedAt,
    cachedCount: stats.cachedCount,
  });
}

async function handleNewsStatus(env: Env): Promise<Response> {
  const [job, stats] = await Promise.all([
    getMeta<{ status: BatchJobStatus }>(env.DB, 'news_job'),
    getCachedNewsStats(env.DB),
  ]);
  const status = job?.status ?? INITIAL_BATCH_STATUS;
  return jsonResponse({
    ...status,
    updatedAt: status.updatedAt ?? stats.newsUpdatedAt,
    cachedCount: stats.cachedCount,
  });
}

async function handleNightlyStatus(env: Env): Promise<Response> {
  const now = new Date();
  const saved = await getMeta<NightlyJobStatus>(env.DB, 'nightly_job');
  const status = createNightlyStatusDefaults(now, saved ?? undefined);
  const nextRunMs = status.nextRunAt ? Date.parse(status.nextRunAt) : NaN;
  if (!Number.isFinite(nextRunMs) || nextRunMs <= now.getTime()) {
    status.nextRunAt = computeNextNightlyRun(now).toISOString();
  }
  return jsonResponse(status);
}

async function handleGetStocks(env: Env): Promise<Response> {
  const data = await getAllStocks(env.DB);
  return jsonResponse({
    updatedAt: data.updatedAt,
    count: data.stocks.length,
    stocks: data.stocks,
  });
}

async function handleUpsertStocks(request: Request, env: Env): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const rawList: unknown[] = Array.isArray(body?.stocks) ? body.stocks : [];
  const stocks: StockRecord[] = rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      symbol: String(item['symbol'] ?? '').trim().toUpperCase(),
      name: String(item['name'] ?? '').trim() || String(item['symbol'] ?? '').trim().toUpperCase(),
      sector: String(item['sector'] ?? 'Custom').trim() || 'Custom',
      watchlists: Array.isArray(item['watchlists'])
        ? item['watchlists'].filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        : ['AllCash'],
      basePrice: Number(item['basePrice'] ?? 0) || 0,
      isCustom: Boolean(item['isCustom']),
    }))
    .filter((s) => s.symbol.length > 0);

  if (stocks.length === 0) {
    return jsonResponse({ error: 'stocks array is required' }, 400);
  }

  const nowIso = new Date().toISOString();
  const upserted = await upsertStocks(env.DB, stocks, nowIso);
  return jsonResponse({ ok: true, updatedAt: nowIso, upserted });
}

async function handleImportBars(request: Request, env: Env): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const symbol = typeof body?.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
  const rawBars: unknown[] = Array.isArray(body?.bars) ? body.bars : [];

  if (!symbol || rawBars.length === 0) {
    return jsonResponse({ error: 'symbol and non-empty bars array are required' }, 400);
  }

  const bars: CandleBar[] = rawBars
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .map((b) => ({
      date: String(b['date'] ?? '').trim(),
      open: Number(b['open']),
      high: Number(b['high']),
      low: Number(b['low']),
      close: Number(b['close']),
      volume: Number(b['volume'] ?? 0) || 0,
      oi: Number(b['oi'] ?? 0) || 0,
    }))
    .filter((b) => b.date.length > 0 && Number.isFinite(b.open) && Number.isFinite(b.close));

  if (bars.length === 0) {
    return jsonResponse({ error: 'No valid OHLCV bars provided' }, 400);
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

  const watchlists = Array.isArray(body?.watchlists)
    ? body.watchlists.filter((w: unknown): w is string => typeof w === 'string' && w.trim().length > 0)
    : ['AllCash'];

  const stockRecord: StockRecord = {
    symbol,
    name: typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : 'Imported EOD Symbol',
    sector: typeof body?.sector === 'string' && body.sector.trim() ? body.sector.trim() : 'Custom',
    watchlists: watchlists.length > 0 ? watchlists : ['AllCash'],
    basePrice: quote.price,
    isCustom: true,
  };

  await Promise.all([
    upsertStocks(env.DB, [stockRecord], nowIso),
    mergePriceEntries(env.DB, { [symbol]: bars }, { [symbol]: quote }, nowIso),
  ]);

  return jsonResponse({
    ok: true,
    symbol,
    barCount: bars.length,
    quote,
    updatedAt: nowIso,
  });
}

async function handleRefreshQuotes(request: Request, env: Env): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const rawSymbols: string[] = Array.isArray(body?.symbols)
    ? body.symbols
        .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s: string) => s.trim().toUpperCase())
    : [];
  const requested = Array.from(new Set(rawSymbols));
  const indexName = typeof body?.index === 'string' ? body.index.trim().toUpperCase() : '';

  const cookieStore = createD1NseCookieStore(env.DB);
  const quotesBySymbol: Record<string, CachedQuote> = {};
  let usedNse = false;
  let usedYahoo = false;

  if (!indexName || indexName === 'NIFTY 500' || requested.length === 0 || requested.length > 50) {
    try {
      const nseData = await fetchNseNifty500Index(cookieStore, env.NSE_PROXY_URL);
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
    await mergePriceEntries(env.DB, {}, quotesBySymbol, nowIso);
  }

  const source: 'nse+yahoo' | 'yahoo' | 'nse' =
    usedNse && usedYahoo ? 'nse+yahoo' : usedNse ? 'nse' : 'yahoo';

  return jsonResponse({
    updatedAt: nowIso,
    updatedCount,
    source,
    quotesBySymbol,
  });
}

async function handleGetNifty500(url: URL, env: Env): Promise<Response> {
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const CACHE_KEY = 'nifty500_payload';

  if (!forceRefresh) {
    const cached = await getEphemeral<unknown>(env.DB, CACHE_KEY);
    if (cached) return jsonResponse(cached);
  }

  const cookieStore = createD1NseCookieStore(env.DB);
  try {
    const nseData = await fetchNseNifty500Index(cookieStore, env.NSE_PROXY_URL);
    const nowIso = new Date().toISOString();
    if (Object.keys(nseData.quotesBySymbol).length > 0) {
      await mergePriceEntries(env.DB, {}, nseData.quotesBySymbol, nowIso);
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
    await setEphemeral(env.DB, CACHE_KEY, payload, NIFTY500_TTL_MS);
    return jsonResponse(payload);
  } catch {
    const cachedQuotes = await getAllQuotes(env.DB);
    const constituents = Object.entries(cachedQuotes.quotesBySymbol).map(([symbol, q]) => ({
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
    return jsonResponse({
      index: 'NIFTY 500',
      fetchedAt: cachedQuotes.updatedAt ?? new Date().toISOString(),
      source: 'cache' as const,
      indexQuote: cachedQuotes.quotesBySymbol.NIFTY500 ?? null,
      count: constituents.length,
      constituents,
      quotesBySymbol: cachedQuotes.quotesBySymbol,
    });
  }
}

async function handleStockDetails(url: URL, env: Env): Promise<Response> {
  const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const companyNameParam = (url.searchParams.get('name') ?? '').trim();
  const forceRefresh = url.searchParams.get('refresh') === '1';

  if (!symbol) {
    return jsonResponse({ error: 'symbol query parameter is required' }, 400);
  }

  if (!forceRefresh) {
    const cached = await getStockDetailsCache(env.DB, symbol, companyNameParam);
    if (cached) return jsonResponse(cached);
  }

  const cookieStore = createD1NseCookieStore(env.DB);
  const isIndex = isIndexSymbol(symbol);
  const nseSym = toNseSymbol(symbol);
  const yahooSym = toYahooSymbol(symbol);

  const [nseQuoteRes, yahooRes, quartersRes, ratiosRes, annRes] = await Promise.allSettled([
    isIndex
      ? Promise.resolve(null)
      : fetchNseJson(
          `https://www.nseindia.com/api/NextApi/apiClient/GetQuoteApi?functionName=getSymbolData&marketType=N&series=EQ&symbol=${encodeURIComponent(nseSym)}`,
          15000,
          cookieStore,
          env.NSE_PROXY_URL
        ),
    fetchYahooChartForSymbol(symbol, '1y'),
    isIndex ? Promise.resolve([]) : fetchNseQuarters(nseSym, cookieStore, env.NSE_PROXY_URL),
    isIndex ? Promise.resolve(null) : fetchNseRatios(nseSym, cookieStore, env.NSE_PROXY_URL),
    isIndex ? Promise.resolve([]) : fetchNseAnnouncements(nseSym, cookieStore, env.NSE_PROXY_URL),
  ]);

  const eq = nseQuoteRes.status === 'fulfilled' ? nseQuoteRes.value?.equityResponse?.[0] : null;
  const yahooMeta = yahooRes.status === 'fulfilled' ? yahooRes.value?.meta : null;

  const resolvedCompanyName =
    eq?.metaData?.companyName ??
    yahooMeta?.longName ??
    yahooMeta?.shortName ??
    (companyNameParam || symbol);

  const { cleanSearchName, newsQuery } = buildNewsQuery(symbol, resolvedCompanyName);

  const cachedNewsEntry = await getCachedNewsForSymbol(env.DB, symbol);
  const hasCachedNews = Boolean(cachedNewsEntry.updatedAt);
  const shouldFetchNews = forceRefresh || !hasCachedNews;

  const [newsRes, wikiRes] = await Promise.allSettled([
    shouldFetchNews ? fetchGoogleNews(newsQuery) : Promise.resolve(cachedNewsEntry.items),
    fetchWikipediaSummary(cleanSearchName || symbol),
  ]);

  let resolvedNews = cachedNewsEntry.items ?? [];
  let newsUpdatedAt = cachedNewsEntry.updatedAt ?? null;
  if (shouldFetchNews && newsRes.status === 'fulfilled') {
    resolvedNews = newsRes.value;
    const nowIso = new Date().toISOString();
    newsUpdatedAt = nowIso;
    const entry: CachedSymbolNews = {
      updatedAt: nowIso,
      query: newsQuery,
      items: resolvedNews,
    };
    await mergeNewsEntries(env.DB, { [symbol]: entry }, nowIso);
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

  await saveStockDetailsCache(
    env.DB,
    symbol,
    companyNameParam || resolvedCompanyName,
    payload,
    DETAILS_TTL_MS
  );
  return jsonResponse(payload);
}

async function handleChartTimeframe(url: URL, env: Env): Promise<Response> {
  const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const tfParam = (url.searchParams.get('timeframe') ?? 'D').trim() as TimeframeKey;
  const forceRefresh = url.searchParams.get('refresh') === '1';

  if (!symbol) {
    return jsonResponse({ error: 'symbol query parameter is required' }, 400);
  }
  if (!(tfParam in TIMEFRAME_SPEC)) {
    return jsonResponse({ error: `Unsupported timeframe: ${tfParam}` }, 400);
  }

  const spec = TIMEFRAME_SPEC[tfParam];
  if (!forceRefresh) {
    const cached = await getTimeframeChartCache(env.DB, symbol, tfParam);
    if (cached) return jsonResponse(cached);

    if (tfParam === 'D' || tfParam === 'W') {
      const cachedSym = await getSymbolBarsAndQuote(env.DB, symbol);
      const updatedMs = cachedSym.updatedAt ? Date.parse(cachedSym.updatedAt) : NaN;
      if (
        cachedSym.bars &&
        cachedSym.bars.length > STARTUP_BARS_LIMIT &&
        Number.isFinite(updatedMs) &&
        Date.now() - updatedMs < spec.ttlMs
      ) {
        const bars = tfParam === 'W' ? aggregateDailyToWeekly(cachedSym.bars) : cachedSym.bars;
        return jsonResponse({
          symbol,
          timeframe: tfParam,
          yahooSymbol: toYahooSymbol(symbol),
          delayed: true,
          source: 'cache' as const,
          fetchedAt: cachedSym.updatedAt ?? new Date().toISOString(),
          bars,
          quote: cachedSym.quote ?? null,
        });
      }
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
        const fetchedAt = new Date().toISOString();
        const quote = {
          price: Number(livePrice.toFixed(2)),
          prevClose: Number(prevClose.toFixed(2)),
          changePct: Number(changePct.toFixed(2)),
        };
        const payload = {
          symbol,
          timeframe: tfParam,
          yahooSymbol: resolvedYahooSym,
          delayed: true,
          source: 'yahoo' as const,
          fetchedAt,
          bars,
          quote,
        };
        await saveTimeframeChartCache(env.DB, {
          symbol,
          timeframe: tfParam,
          yahooSymbol: resolvedYahooSym,
          bars,
          quote,
          fetchedAt,
          ttlMs: spec.ttlMs,
        });
        return jsonResponse(payload);
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (tfParam === 'D' || tfParam === 'W') {
    const cachedSym = await getSymbolBarsAndQuote(env.DB, symbol);
    if (cachedSym.bars && cachedSym.bars.length > 0) {
      const bars = tfParam === 'W' ? aggregateDailyToWeekly(cachedSym.bars) : cachedSym.bars;
      return jsonResponse({
        symbol,
        timeframe: tfParam,
        yahooSymbol: yahooSym,
        delayed: true,
        source: 'cache' as const,
        fetchedAt: cachedSym.updatedAt ?? new Date().toISOString(),
        bars,
        quote: cachedSym.quote ?? null,
      });
    }
  }

  return jsonResponse(
    {
      error:
        lastError instanceof Error
          ? lastError.message
          : `Unable to fetch ${tfParam} delayed data for ${symbol}`,
    },
    502
  );
}

async function handleIndianMarketStatus(url: URL, env: Env): Promise<Response> {
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const STATUS_KEY = 'nse_market_status';
  const HOLIDAY_KEY = 'nse_holiday_master';

  let statusPayload = forceRefresh
    ? null
    : await getEphemeral<{ capitalMarketStatus: string | null; tradeDate: string | null }>(
        env.DB,
        STATUS_KEY
      );
  let holidaysPayload = forceRefresh
    ? null
    : await getEphemeral<Record<string, string>>(env.DB, HOLIDAY_KEY);

  const cookieStore = createD1NseCookieStore(env.DB);
  const [statusRes, holidayRes] = await Promise.allSettled([
    statusPayload
      ? Promise.resolve(null)
      : fetchNseJson(
          'https://www.nseindia.com/api/marketStatus',
          6000,
          cookieStore,
          env.NSE_PROXY_URL
        ),
    holidaysPayload
      ? Promise.resolve(null)
      : fetchNseJson(
          'https://www.nseindia.com/api/holiday-master?type=trading',
          6000,
          cookieStore,
          env.NSE_PROXY_URL
        ),
  ]);

  let source: 'nse' | 'fallback' = 'fallback';

  if (statusPayload) {
    source = 'nse';
  } else if (statusRes.status === 'fulfilled' && statusRes.value) {
    const states: any[] = Array.isArray(statusRes.value?.marketState)
      ? statusRes.value.marketState
      : [];
    const cm =
      states.find((s) => String(s?.market ?? '').toLowerCase() === 'capital market') ?? states[0];
    if (cm) {
      statusPayload = {
        capitalMarketStatus: cm.marketStatus ? String(cm.marketStatus) : null,
        tradeDate: parseNseDateToIso(cm.tradeDate),
      };
      await setEphemeral(env.DB, STATUS_KEY, statusPayload, MARKET_STATUS_TTL_MS);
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
      await setEphemeral(env.DB, HOLIDAY_KEY, parsed, HOLIDAY_MASTER_TTL_MS);
      source = 'nse';
    }
  } else if (holidaysPayload) {
    source = 'nse';
  }

  return jsonResponse({
    fetchedAt: new Date().toISOString(),
    capitalMarketStatus: statusPayload?.capitalMarketStatus ?? null,
    tradeDate: statusPayload?.tradeDate ?? null,
    holidays: holidaysPayload ?? {},
    source,
  });
}

async function handleAiPrediction(url: URL, env: Env): Promise<Response> {
  const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const companyNameParam = (url.searchParams.get('name') ?? '').trim();
  const forceRefresh = url.searchParams.get('refresh') === '1';

  if (!symbol) {
    return jsonResponse({ error: 'symbol query parameter is required' }, 400);
  }

  let requestedModel: string | undefined;
  try {
    requestedModel = sanitizeRequestedModel(url.searchParams.get('model'));
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Invalid model parameter' },
      400
    );
  }

  const cacheHorizon = requestedModel
    ? `${AI_PREDICTION_HORIZON}:${requestedModel}`
    : AI_PREDICTION_HORIZON;

  if (!forceRefresh) {
    const cached = await getAiPredictionCache(env.DB, symbol, cacheHorizon);
    if (cached) {
      return jsonResponse(cached);
    }
  }

  const apiKey = (env.Gemini_API ?? env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey) {
    return jsonResponse(
      { error: 'Gemini_API environment variable is not configured in Cloudflare.' },
      503
    );
  }

  const isIndex = isIndexSymbol(symbol);
  const [cachedSym, cachedDetails, cachedNews] = await Promise.all([
    getSymbolBarsAndQuote(env.DB, symbol),
    getStockDetailsCache(env.DB, symbol, companyNameParam) as Promise<any>,
    getCachedNewsForSymbol(env.DB, symbol),
  ]);

  let dailyBars = cachedSym.bars ?? [];
  let yahooMeta: any = null;
  if (dailyBars.length < 30) {
    try {
      const yahooRes = await fetchYahooChartForSymbol(symbol, DEFAULT_DAILY_RANGE, '1d', false);
      if (yahooRes.bars.length > dailyBars.length) {
        dailyBars = yahooRes.bars;
      }
      yahooMeta = yahooRes.meta;
    } catch {
      // Keep whatever cached bars are available
    }
  }

  if (dailyBars.length === 0) {
    return jsonResponse(
      { error: `No historical price bars available for ${symbol} to generate AI prediction.` },
      404
    );
  }

  const resolvedCompanyName =
    cachedDetails?.quote?.companyName ??
    yahooMeta?.longName ??
    yahooMeta?.shortName ??
    (companyNameParam || symbol);

  let newsItems = cachedNews.items ?? [];
  if (newsItems.length === 0 && Array.isArray(cachedDetails?.news)) {
    newsItems = cachedDetails.news;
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
    detailsPayload: cachedDetails,
    fallbackQuote: cachedSym.quote,
    newsItems,
  });

  const model = requestedModel || env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const prediction = await fetchGeminiWeeklyPrediction({
    apiKey,
    model,
    fallbackModels: env.GEMINI_FALLBACK_MODEL,
    context,
  });

  await saveAiPredictionCache(
    env.DB,
    symbol,
    cacheHorizon,
    prediction.model,
    prediction,
    AI_PREDICTION_TTL_MS
  );

  console.log(
    JSON.stringify({
      message: 'ai_prediction_generated',
      symbol,
      model: prediction.model,
      fallbackUsed: Boolean(prediction.fallbackUsed),
      outlook: prediction.outlook,
      confidence: prediction.confidence,
    })
  );

  return jsonResponse(prediction);
}

async function handleAdminSeed(request: Request, env: Env): Promise<Response> {
  if (!isSeedAuthorized(request, env)) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }
  const body: any = await request.json();
  const updatedAt: string = body?.updatedAt ?? new Date().toISOString();

  if (body?.type === 'stocks') {
    const stocks: StockRecord[] = Array.isArray(body?.stocks) ? body.stocks : [];
    const insertedStocks = await upsertStocks(env.DB, stocks, updatedAt);
    return jsonResponse({ ok: true, insertedStocks });
  }
  if (body?.type === 'prices') {
    const barsBySymbol: Record<string, CandleBar[]> = body?.barsBySymbol ?? {};
    const quotesBySymbol: Record<string, CachedQuote> = body?.quotesBySymbol ?? {};
    await mergePriceEntries(env.DB, barsBySymbol, quotesBySymbol, updatedAt);
    return jsonResponse({
      ok: true,
      insertedBars: Object.keys(barsBySymbol).length,
      insertedQuotes: Object.keys(quotesBySymbol).length,
    });
  }
  if (body?.type === 'news') {
    const newsBySymbol: Record<string, CachedSymbolNews> = body?.newsBySymbol ?? {};
    await mergeNewsEntries(env.DB, newsBySymbol, updatedAt);
    return jsonResponse({
      ok: true,
      insertedNews: Object.keys(newsBySymbol).length,
    });
  }
  return jsonResponse({ error: 'Invalid seed payload type' }, 400);
}

function isSeedAuthorized(request: Request, env: Env): boolean {
  const configured = env.SEED_TOKEN?.trim();
  if (!configured) {
    const host = new URL(request.url).hostname;
    return host === '127.0.0.1' || host === 'localhost';
  }
  const authHeader = request.headers.get('Authorization') ?? '';
  return authHeader === `Bearer ${configured}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/market/')) {
      return env.ASSETS.fetch(request);
    }

    try {
      if (url.pathname === '/api/market/admin/seed' && request.method === 'POST') {
        return await handleAdminSeed(request, env);
      }

      if (url.pathname === '/api/market/stocks' && request.method === 'GET') {
        return await handleGetStocks(env);
      }
      if (url.pathname === '/api/market/stocks' && request.method === 'POST') {
        return await handleUpsertStocks(request, env);
      }
      if (url.pathname === '/api/market/import-bars' && request.method === 'POST') {
        return await handleImportBars(request, env);
      }

      if (url.pathname === '/api/market/cached-prices' && request.method === 'GET') {
        const fullBars = url.searchParams.get('bars') === 'all';
        return await buildCachedPricesResponse(env.DB, fullBars);
      }
      if (url.pathname === '/api/market/cached-news' && request.method === 'GET') {
        const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
        if (symbol) {
          return jsonResponse(await getCachedNewsForSymbol(env.DB, symbol));
        }
        return await buildCachedNewsResponse(env.DB);
      }
      if (url.pathname === '/api/market/price-status' && request.method === 'GET') {
        return await handlePriceStatus(env);
      }
      if (url.pathname === '/api/market/news-status' && request.method === 'GET') {
        return await handleNewsStatus(env);
      }
      if (url.pathname === '/api/market/nightly-status' && request.method === 'GET') {
        return await handleNightlyStatus(env);
      }

      if (
        (url.pathname === '/api/market/update-all' && request.method === 'POST') ||
        (url.pathname === '/api/market/cancel-update' && request.method === 'POST')
      ) {
        return getCoordinator(env).fetch(request);
      }

      if (url.pathname === '/api/market/refresh-quotes' && request.method === 'POST') {
        return await handleRefreshQuotes(request, env);
      }
      if (url.pathname === '/api/market/nifty500' && request.method === 'GET') {
        return await handleGetNifty500(url, env);
      }
      if (url.pathname === '/api/market/chart' && request.method === 'GET') {
        return await handleChartTimeframe(url, env);
      }
      if (url.pathname === '/api/market/stock-details' && request.method === 'GET') {
        return await handleStockDetails(url, env);
      }
      if (url.pathname === '/api/market/ai-prediction' && request.method === 'GET') {
        return await handleAiPrediction(url, env);
      }
      if (url.pathname === '/api/market/status' && request.method === 'GET') {
        return await handleIndianMarketStatus(url, env);
      }

      return jsonResponse({ error: 'Not found' }, 404);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Internal market API error' },
        500
      );
    }
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    console.log(
      JSON.stringify({
        message: 'nightly_cron_triggered',
        cron: controller.cron,
        scheduledTime: new Date(controller.scheduledTime).toISOString(),
      })
    );
    const result = await getCoordinator(env).triggerNightlyUpdate();
    console.log(
      JSON.stringify({
        message: 'nightly_cron_dispatched',
        started: result.started,
        reason: result.reason,
        symbolCount: result.nightlyStatus.lastSymbolCount,
        outcome: result.nightlyStatus.lastOutcome,
        error: result.nightlyStatus.lastError,
      })
    );
  },
} satisfies ExportedHandler<Env>;
