import type { Env } from './env';
import type {
  CachedQuote,
  CachedSymbolNews,
  CandleBar,
  NewsArticle,
  TimeframeKey,
} from '../server/core/marketTypes';
import {
  DETAILS_TTL_MS,
  HOLIDAY_MASTER_TTL_MS,
  MARKET_STATUS_TTL_MS,
  NIFTY500_TTL_MS,
  TIMEFRAME_SPEC,
} from '../server/core/marketTypes';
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

export { MarketCoordinatorDO } from './durable/market-coordinator';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getCoordinator(env: Env): DurableObjectStub {
  const id = env.MARKET_COORDINATOR.idFromName('global');
  return env.MARKET_COORDINATOR.get(id);
}

async function doGetJson<T>(stub: DurableObjectStub, path: string): Promise<T> {
  const res = await stub.fetch(`https://do.internal${path}`);
  return res.json() as Promise<T>;
}

async function doPostJson<T>(stub: DurableObjectStub, path: string, body: unknown): Promise<T> {
  const res = await stub.fetch(`https://do.internal${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json() as Promise<T>;
}

async function getEphemeral<T>(stub: DurableObjectStub, key: string): Promise<T | null> {
  const data = await doGetJson<{ hit: boolean; value: T | null }>(
    stub,
    `/internal/ephemeral?key=${encodeURIComponent(key)}`
  );
  return data.hit ? data.value : null;
}

async function setEphemeral(
  stub: DurableObjectStub,
  key: string,
  value: unknown,
  ttlMs: number
): Promise<void> {
  await stub.fetch('https://do.internal/internal/ephemeral', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, value, ttlMs }),
  });
}

function createDoNseCookieStore(stub: DurableObjectStub): NseCookieStore {
  const KEY = 'nse_cookie';
  return {
    async get() {
      return getEphemeral<string>(stub, KEY);
    },
    async set(cookie: string, ttlMs: number) {
      await setEphemeral(stub, KEY, cookie, ttlMs);
    },
    async clear() {
      await stub.fetch(`https://do.internal/internal/ephemeral?key=${encodeURIComponent(KEY)}`, {
        method: 'DELETE',
      });
    },
  };
}

async function handleRefreshQuotes(
  request: Request,
  stub: DurableObjectStub,
  env: Env
): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const rawSymbols: string[] = Array.isArray(body?.symbols)
    ? body.symbols
        .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s: string) => s.trim().toUpperCase())
    : [];
  const requested = Array.from(new Set(rawSymbols));
  const indexName = typeof body?.index === 'string' ? body.index.trim().toUpperCase() : '';

  const cookieStore = createDoNseCookieStore(stub);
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
    await doPostJson(stub, '/internal/merge-prices', {
      barsEntries: {},
      quoteEntries: quotesBySymbol,
      updatedAt: nowIso,
    });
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

async function handleGetNifty500(
  url: URL,
  stub: DurableObjectStub,
  env: Env
): Promise<Response> {
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const CACHE_KEY = 'nifty500_payload';

  if (!forceRefresh) {
    const cached = await getEphemeral<unknown>(stub, CACHE_KEY);
    if (cached) return jsonResponse(cached);
  }

  const cookieStore = createDoNseCookieStore(stub);
  try {
    const nseData = await fetchNseNifty500Index(cookieStore, env.NSE_PROXY_URL);
    const nowIso = new Date().toISOString();
    if (Object.keys(nseData.quotesBySymbol).length > 0) {
      await doPostJson(stub, '/internal/merge-prices', {
        barsEntries: {},
        quoteEntries: nseData.quotesBySymbol,
        updatedAt: nowIso,
      });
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
    await setEphemeral(stub, CACHE_KEY, payload, NIFTY500_TTL_MS);
    return jsonResponse(payload);
  } catch {
    const cachedQuotes = await doGetJson<{
      updatedAt: string | null;
      quotesBySymbol: Record<string, CachedQuote>;
    }>(stub, '/internal/all-quotes');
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

async function handleStockDetails(
  url: URL,
  stub: DurableObjectStub,
  env: Env
): Promise<Response> {
  const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
  const companyNameParam = (url.searchParams.get('name') ?? '').trim();
  const forceRefresh = url.searchParams.get('refresh') === '1';

  if (!symbol) {
    return jsonResponse({ error: 'symbol query parameter is required' }, 400);
  }

  const cacheKey = `details:${symbol}:${companyNameParam}`;
  if (!forceRefresh) {
    const cached = await getEphemeral<unknown>(stub, cacheKey);
    if (cached) return jsonResponse(cached);
  }

  const cookieStore = createDoNseCookieStore(stub);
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

  const cachedNewsEntry = await doGetJson<{
    symbol: string;
    updatedAt: string | null;
    query: string | null;
    items: NewsArticle[];
  }>(stub, `/api/market/cached-news?symbol=${encodeURIComponent(symbol)}`);

  const hasCachedNews = Boolean(cachedNewsEntry.updatedAt);
  const shouldFetchNews = forceRefresh || !hasCachedNews;

  const [newsRes, wikiRes] = await Promise.allSettled([
    shouldFetchNews ? fetchGoogleNews(newsQuery) : Promise.resolve(cachedNewsEntry.items),
    fetchWikipediaSummary(cleanSearchName || symbol),
  ]);

  let resolvedNews: NewsArticle[] = cachedNewsEntry.items ?? [];
  let newsUpdatedAt: string | null = cachedNewsEntry.updatedAt ?? null;
  if (shouldFetchNews && newsRes.status === 'fulfilled') {
    resolvedNews = newsRes.value;
    const nowIso = new Date().toISOString();
    newsUpdatedAt = nowIso;
    const entry: CachedSymbolNews = {
      updatedAt: nowIso,
      query: newsQuery,
      items: resolvedNews,
    };
    await doPostJson(stub, '/internal/merge-news', {
      entries: { [symbol]: entry },
      updatedAt: nowIso,
    });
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

  await setEphemeral(stub, cacheKey, payload, DETAILS_TTL_MS);
  return jsonResponse(payload);
}

async function handleChartTimeframe(url: URL, stub: DurableObjectStub): Promise<Response> {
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
  const cacheKey = `chart:${symbol}:${tfParam}`;
  if (!forceRefresh) {
    const cached = await getEphemeral<unknown>(stub, cacheKey);
    if (cached) return jsonResponse(cached);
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
        await setEphemeral(stub, cacheKey, payload, spec.ttlMs);
        return jsonResponse(payload);
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (tfParam === 'D' || tfParam === 'W') {
    const cachedSym = await doGetJson<{
      updatedAt: string | null;
      bars: CandleBar[] | null;
      quote: CachedQuote | null;
    }>(stub, `/internal/symbol-bars?symbol=${encodeURIComponent(symbol)}`);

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

async function handleIndianMarketStatus(
  url: URL,
  stub: DurableObjectStub,
  env: Env
): Promise<Response> {
  const forceRefresh = url.searchParams.get('refresh') === '1';
  const STATUS_KEY = 'nse_market_status';
  const HOLIDAY_KEY = 'nse_holiday_master';

  let statusPayload = forceRefresh
    ? null
    : await getEphemeral<{ capitalMarketStatus: string | null; tradeDate: string | null }>(
        stub,
        STATUS_KEY
      );
  let holidaysPayload = forceRefresh
    ? null
    : await getEphemeral<Record<string, string>>(stub, HOLIDAY_KEY);

  const cookieStore = createDoNseCookieStore(stub);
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
      await setEphemeral(stub, STATUS_KEY, statusPayload, MARKET_STATUS_TTL_MS);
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
      await setEphemeral(stub, HOLIDAY_KEY, parsed, HOLIDAY_MASTER_TTL_MS);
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
      const stub = getCoordinator(env);

      if (url.pathname === '/api/market/admin/seed' && request.method === 'POST') {
        if (!isSeedAuthorized(request, env)) {
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }
        return stub.fetch(request);
      }

      if (
        (url.pathname === '/api/market/cached-prices' && request.method === 'GET') ||
        (url.pathname === '/api/market/cached-news' && request.method === 'GET') ||
        (url.pathname === '/api/market/price-status' && request.method === 'GET') ||
        (url.pathname === '/api/market/news-status' && request.method === 'GET') ||
        (url.pathname === '/api/market/update-all' && request.method === 'POST') ||
        (url.pathname === '/api/market/cancel-update' && request.method === 'POST')
      ) {
        return stub.fetch(request);
      }

      if (url.pathname === '/api/market/refresh-quotes' && request.method === 'POST') {
        return await handleRefreshQuotes(request, stub, env);
      }
      if (url.pathname === '/api/market/nifty500' && request.method === 'GET') {
        return await handleGetNifty500(url, stub, env);
      }
      if (url.pathname === '/api/market/chart' && request.method === 'GET') {
        return await handleChartTimeframe(url, stub);
      }
      if (url.pathname === '/api/market/stock-details' && request.method === 'GET') {
        return await handleStockDetails(url, stub, env);
      }
      if (url.pathname === '/api/market/status' && request.method === 'GET') {
        return await handleIndianMarketStatus(url, stub, env);
      }

      return jsonResponse({ error: 'Not found' }, 404);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Internal market API error' },
        500
      );
    }
  },
} satisfies ExportedHandler<Env>;
