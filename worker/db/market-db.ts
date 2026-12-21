import { sliceJsonArrayTail } from '../../server/core/marketFetchers';
import {
  STARTUP_BARS_LIMIT,
  type AiPredictionData,
  type CachedQuote,
  type CachedSymbolNews,
  type CandleBar,
  type NewsArticle,
  type TimeframeKey,
} from '../../server/core/marketTypes';

export interface StockRecord {
  symbol: string;
  name: string;
  sector: string;
  watchlists: string[];
  basePrice: number;
  isCustom?: boolean;
}

export interface TimeframeCacheEntry {
  symbol: string;
  timeframe: TimeframeKey;
  yahooSymbol: string;
  bars: CandleBar[];
  quote: CachedQuote | null;
  fetchedAt: string;
  ttlMs: number;
}

const D1_BATCH_CHUNK_SIZE = 50;

async function runBatched(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += D1_BATCH_CHUNK_SIZE) {
    const chunk = statements.slice(i, i + D1_BATCH_CHUNK_SIZE);
    await db.batch(chunk);
  }
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function getMeta<T>(db: D1Database, key: string): Promise<T | null> {
  const row = await db
    .prepare('SELECT value_json FROM meta_kv WHERE key = ?1')
    .bind(key)
    .first<{ value_json: string }>();
  if (!row) return null;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return null;
  }
}

export async function setMeta(
  db: D1Database,
  key: string,
  value: unknown,
  updatedAt = new Date().toISOString()
): Promise<void> {
  await db
    .prepare(
      'INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES (?1, ?2, ?3)'
    )
    .bind(key, JSON.stringify(value), updatedAt)
    .run();
}

export async function getEphemeral<T>(db: D1Database, key: string): Promise<T | null> {
  const row = await db
    .prepare('SELECT value_json, expires_at FROM ephemeral_cache WHERE key = ?1')
    .bind(key)
    .first<{ value_json: string; expires_at: number }>();
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    await db.prepare('DELETE FROM ephemeral_cache WHERE key = ?1').bind(key).run();
    return null;
  }
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return null;
  }
}

export async function setEphemeral(
  db: D1Database,
  key: string,
  value: unknown,
  ttlMs: number
): Promise<void> {
  if (!key || ttlMs <= 0) return;
  await db
    .prepare(
      'INSERT OR REPLACE INTO ephemeral_cache (key, value_json, expires_at) VALUES (?1, ?2, ?3)'
    )
    .bind(key, JSON.stringify(value), Date.now() + ttlMs)
    .run();
}

export async function deleteEphemeral(db: D1Database, key: string): Promise<void> {
  if (!key) return;
  await db.prepare('DELETE FROM ephemeral_cache WHERE key = ?1').bind(key).run();
}

export async function getAllStocks(db: D1Database): Promise<{
  updatedAt: string | null;
  stocks: StockRecord[];
}> {
  const [metaRow, rowsRes] = await db.batch([
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('stocks_updated_at'),
    db.prepare(
      'SELECT symbol, name, sector, watchlists_json, base_price, is_custom FROM stocks ORDER BY symbol'
    ),
  ]);

  const metaFirst = (metaRow.results as Array<{ value_json: string }>)[0];
  let updatedAt: string | null = null;
  if (metaFirst) {
    try {
      updatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      updatedAt = null;
    }
  }

  const rows = rowsRes.results as Array<{
    symbol: string;
    name: string;
    sector: string;
    watchlists_json: string;
    base_price: number;
    is_custom: number;
  }>;

  const stocks: StockRecord[] = rows.map((r) => ({
    symbol: r.symbol,
    name: r.name,
    sector: r.sector,
    watchlists: JSON.parse(r.watchlists_json) as string[],
    basePrice: r.base_price,
    isCustom: r.is_custom === 1,
  }));

  return { updatedAt, stocks };
}

export async function upsertStocks(
  db: D1Database,
  stocks: StockRecord[],
  updatedAt = new Date().toISOString()
): Promise<number> {
  if (stocks.length === 0) return 0;

  const stmt = db.prepare(
    `INSERT OR REPLACE INTO stocks
      (symbol, name, sector, watchlists_json, base_price, is_custom, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
  );

  const statements = stocks.map((s) =>
    stmt.bind(
      s.symbol.trim().toUpperCase(),
      s.name,
      s.sector,
      JSON.stringify(s.watchlists ?? []),
      Number.isFinite(s.basePrice) ? s.basePrice : 0,
      s.isCustom ? 1 : 0,
      updatedAt
    )
  );
  statements.push(
    db
      .prepare('INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES (?1, ?2, ?3)')
      .bind('stocks_updated_at', JSON.stringify(updatedAt), updatedAt)
  );

  await runBatched(db, statements);
  return stocks.length;
}

export async function buildCachedPricesResponse(
  db: D1Database,
  fullBars = false
): Promise<Response> {
  const [metaRes, quotesRes, barsRes] = await db.batch([
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('prices_updated_at'),
    db.prepare(
      'SELECT symbol, price, prev_close, change_pct FROM price_quotes ORDER BY symbol'
    ),
    db.prepare('SELECT symbol, bars_json FROM price_bars ORDER BY symbol'),
  ]);

  const metaFirst = (metaRes.results as Array<{ value_json: string }>)[0];
  let updatedAt: string | null = null;
  if (metaFirst) {
    try {
      updatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      updatedAt = null;
    }
  }

  const barRows = barsRes.results as Array<{ symbol: string; bars_json: string }>;
  const quoteRows = quotesRes.results as Array<{
    symbol: string;
    price: number;
    prev_close: number;
    change_pct: number;
  }>;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encoder.encode(`{"updatedAt":${JSON.stringify(updatedAt)},"barsBySymbol":{`)
      );
      for (let i = 0; i < barRows.length; i++) {
        const row = barRows[i];
        const prefix = i === 0 ? '' : ',';
        const barsPayload = fullBars
          ? row.bars_json
          : sliceJsonArrayTail(row.bars_json, STARTUP_BARS_LIMIT);
        controller.enqueue(
          encoder.encode(`${prefix}${JSON.stringify(row.symbol)}:${barsPayload}`)
        );
      }
      controller.enqueue(encoder.encode('},"quotesBySymbol":{'));
      for (let i = 0; i < quoteRows.length; i++) {
        const row = quoteRows[i];
        const prefix = i === 0 ? '' : ',';
        const q: CachedQuote = {
          price: row.price,
          prevClose: row.prev_close,
          changePct: row.change_pct,
        };
        controller.enqueue(
          encoder.encode(`${prefix}${JSON.stringify(row.symbol)}:${JSON.stringify(q)}`)
        );
      }
      controller.enqueue(encoder.encode('}}'));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function buildCachedNewsResponse(db: D1Database): Promise<Response> {
  const [metaRes, newsRes] = await db.batch([
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('news_updated_at'),
    db.prepare('SELECT symbol, query, items_json, updated_at FROM news_items ORDER BY symbol'),
  ]);

  const metaFirst = (metaRes.results as Array<{ value_json: string }>)[0];
  let updatedAt: string | null = null;
  if (metaFirst) {
    try {
      updatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      updatedAt = null;
    }
  }

  const newsRows = newsRes.results as Array<{
    symbol: string;
    query: string;
    items_json: string;
    updated_at: string;
  }>;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        encoder.encode(`{"updatedAt":${JSON.stringify(updatedAt)},"newsBySymbol":{`)
      );
      for (let i = 0; i < newsRows.length; i++) {
        const row = newsRows[i];
        const prefix = i === 0 ? '' : ',';
        const entryJson = `{"updatedAt":${JSON.stringify(row.updated_at)},"query":${JSON.stringify(row.query)},"items":${row.items_json}}`;
        controller.enqueue(
          encoder.encode(`${prefix}${JSON.stringify(row.symbol)}:${entryJson}`)
        );
      }
      controller.enqueue(encoder.encode('}}'));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function getCachedNewsForSymbol(
  db: D1Database,
  symbol: string
): Promise<{
  symbol: string;
  updatedAt: string | null;
  query: string | null;
  items: NewsArticle[];
}> {
  const clean = symbol.trim().toUpperCase();
  const row = await db
    .prepare('SELECT query, items_json, updated_at FROM news_items WHERE symbol = ?1')
    .bind(clean)
    .first<{ query: string; items_json: string; updated_at: string }>();
  if (!row) {
    return { symbol: clean, updatedAt: null, query: null, items: [] };
  }
  return {
    symbol: clean,
    updatedAt: row.updated_at,
    query: row.query,
    items: JSON.parse(row.items_json) as NewsArticle[],
  };
}

export async function getSymbolBarsAndQuote(
  db: D1Database,
  symbol: string
): Promise<{
  updatedAt: string | null;
  bars: CandleBar[] | null;
  quote: CachedQuote | null;
}> {
  const clean = symbol.trim().toUpperCase();
  const [metaRes, barRes, quoteRes] = await db.batch([
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('prices_updated_at'),
    db.prepare('SELECT bars_json FROM price_bars WHERE symbol = ?1').bind(clean),
    db.prepare('SELECT price, prev_close, change_pct FROM price_quotes WHERE symbol = ?1').bind(clean),
  ]);

  const metaFirst = (metaRes.results as Array<{ value_json: string }>)[0];
  let updatedAt: string | null = null;
  if (metaFirst) {
    try {
      updatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      updatedAt = null;
    }
  }
  const barRow = (barRes.results as Array<{ bars_json: string }>)[0];
  const quoteRow = (
    quoteRes.results as Array<{ price: number; prev_close: number; change_pct: number }>
  )[0];

  return {
    updatedAt,
    bars: barRow ? (JSON.parse(barRow.bars_json) as CandleBar[]) : null,
    quote: quoteRow
      ? {
          price: quoteRow.price,
          prevClose: quoteRow.prev_close,
          changePct: quoteRow.change_pct,
        }
      : null,
  };
}

export async function getAllQuotes(db: D1Database): Promise<{
  updatedAt: string | null;
  quotesBySymbol: Record<string, CachedQuote>;
}> {
  const [metaRes, quoteRes] = await db.batch([
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('prices_updated_at'),
    db.prepare('SELECT symbol, price, prev_close, change_pct FROM price_quotes ORDER BY symbol'),
  ]);
  const metaFirst = (metaRes.results as Array<{ value_json: string }>)[0];
  let updatedAt: string | null = null;
  if (metaFirst) {
    try {
      updatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      updatedAt = null;
    }
  }
  const quotesBySymbol: Record<string, CachedQuote> = {};
  for (const row of quoteRes.results as Array<{
    symbol: string;
    price: number;
    prev_close: number;
    change_pct: number;
  }>) {
    quotesBySymbol[row.symbol] = {
      price: row.price,
      prevClose: row.prev_close,
      changePct: row.change_pct,
    };
  }
  return { updatedAt, quotesBySymbol };
}

export async function mergePriceEntries(
  db: D1Database,
  barsEntries: Record<string, CandleBar[]>,
  quoteEntries: Record<string, CachedQuote>,
  updatedAt: string
): Promise<void> {
  const barKeys = Object.keys(barsEntries);
  const quoteKeys = Object.keys(quoteEntries);
  if (barKeys.length === 0 && quoteKeys.length === 0) return;

  const barStmt = db.prepare(
    `INSERT OR REPLACE INTO price_bars
      (symbol, bars_json, bar_count, last_bar_date, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5)`
  );
  const quoteStmt = db.prepare(
    `INSERT OR REPLACE INTO price_quotes
      (symbol, price, prev_close, change_pct, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5)`
  );

  const statements: D1PreparedStatement[] = [];
  for (const sym of barKeys) {
    const clean = sym.trim().toUpperCase();
    const bars = barsEntries[sym] ?? [];
    const lastBarDate = bars.length > 0 ? bars[bars.length - 1].date : null;
    statements.push(
      barStmt.bind(clean, JSON.stringify(bars), bars.length, lastBarDate, updatedAt)
    );
  }
  for (const sym of quoteKeys) {
    const clean = sym.trim().toUpperCase();
    const q = quoteEntries[sym];
    if (!q) continue;
    statements.push(quoteStmt.bind(clean, q.price, q.prevClose, q.changePct, updatedAt));
  }

  const changedSyms = Array.from(
    new Set([...barKeys, ...quoteKeys].map((s) => s.trim().toUpperCase()))
  );
  if (changedSyms.length > 0) {
    const changedJson = JSON.stringify(changedSyms);
    statements.push(
      db
        .prepare('DELETE FROM timeframe_bars WHERE symbol IN (SELECT value FROM json_each(?1))')
        .bind(changedJson),
      db
        .prepare('DELETE FROM stock_details WHERE symbol IN (SELECT value FROM json_each(?1))')
        .bind(changedJson)
    );
  }

  statements.push(
    db
      .prepare('INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES (?1, ?2, ?3)')
      .bind('prices_updated_at', JSON.stringify(updatedAt), updatedAt)
  );

  await runBatched(db, statements);
}

export async function mergeNewsEntries(
  db: D1Database,
  entries: Record<string, CachedSymbolNews>,
  updatedAt: string
): Promise<void> {
  const keys = Object.keys(entries);
  if (keys.length === 0) return;

  const newsStmt = db.prepare(
    `INSERT OR REPLACE INTO news_items
      (symbol, query, items_json, updated_at)
     VALUES (?1, ?2, ?3, ?4)`
  );

  const statements: D1PreparedStatement[] = [];
  const changedSyms: string[] = [];
  for (const sym of keys) {
    const clean = sym.trim().toUpperCase();
    const entry = entries[sym];
    if (!entry) continue;
    changedSyms.push(clean);
    statements.push(
      newsStmt.bind(
        clean,
        entry.query ?? '',
        JSON.stringify(entry.items ?? []),
        entry.updatedAt ?? updatedAt
      )
    );
  }

  if (changedSyms.length > 0) {
    statements.push(
      db
        .prepare('DELETE FROM stock_details WHERE symbol IN (SELECT value FROM json_each(?1))')
        .bind(JSON.stringify(changedSyms))
    );
  }

  statements.push(
    db
      .prepare('INSERT OR REPLACE INTO meta_kv (key, value_json, updated_at) VALUES (?1, ?2, ?3)')
      .bind('news_updated_at', JSON.stringify(updatedAt), updatedAt)
  );

  await runBatched(db, statements);
}

export async function getTimeframeChartCache(
  db: D1Database,
  symbol: string,
  timeframe: TimeframeKey
): Promise<{
  symbol: string;
  timeframe: TimeframeKey;
  yahooSymbol: string;
  delayed: true;
  source: 'yahoo';
  fetchedAt: string;
  bars: CandleBar[];
  quote: CachedQuote | null;
} | null> {
  const clean = symbol.trim().toUpperCase();
  const row = await db
    .prepare(
      'SELECT yahoo_symbol, bars_json, quote_json, fetched_at, expires_at FROM timeframe_bars WHERE symbol = ?1 AND timeframe = ?2'
    )
    .bind(clean, timeframe)
    .first<{
      yahoo_symbol: string;
      bars_json: string;
      quote_json: string | null;
      fetched_at: string;
      expires_at: number;
    }>();

  if (!row) return null;
  if (row.expires_at <= Date.now()) return null;

  return {
    symbol: clean,
    timeframe,
    yahooSymbol: row.yahoo_symbol,
    delayed: true,
    source: 'yahoo',
    fetchedAt: row.fetched_at,
    bars: JSON.parse(row.bars_json) as CandleBar[],
    quote: row.quote_json ? (JSON.parse(row.quote_json) as CachedQuote) : null,
  };
}

export async function saveTimeframeChartCache(
  db: D1Database,
  entry: TimeframeCacheEntry
): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO timeframe_bars
        (symbol, timeframe, yahoo_symbol, bars_json, quote_json, fetched_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
    )
    .bind(
      entry.symbol.trim().toUpperCase(),
      entry.timeframe,
      entry.yahooSymbol,
      JSON.stringify(entry.bars),
      entry.quote ? JSON.stringify(entry.quote) : null,
      entry.fetchedAt,
      Date.now() + entry.ttlMs
    )
    .run();
}

export async function getStockDetailsCache(
  db: D1Database,
  symbol: string,
  companyNameParam: string
): Promise<unknown | null> {
  const clean = symbol.trim().toUpperCase();
  const row = await db
    .prepare(
      'SELECT company_name, details_json, expires_at FROM stock_details WHERE symbol = ?1'
    )
    .bind(clean)
    .first<{ company_name: string | null; details_json: string; expires_at: number }>();
  if (!row || row.expires_at <= Date.now()) return null;
  if (companyNameParam && row.company_name && row.company_name !== companyNameParam) {
    return null;
  }
  return JSON.parse(row.details_json);
}

export async function saveStockDetailsCache(
  db: D1Database,
  symbol: string,
  companyName: string,
  payload: unknown,
  ttlMs: number
): Promise<void> {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR REPLACE INTO stock_details
        (symbol, company_name, details_json, fetched_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5)`
    )
    .bind(
      symbol.trim().toUpperCase(),
      companyName || null,
      JSON.stringify(payload),
      nowIso,
      Date.now() + ttlMs
    )
    .run();
}

export async function getCachedPriceStats(db: D1Database): Promise<{
  cachedCount: number;
  pricesUpdatedAt: string | null;
}> {
  const [countRes, metaRes] = await db.batch([
    db.prepare('SELECT COUNT(*) AS cnt FROM price_bars'),
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('prices_updated_at'),
  ]);
  const cnt = (countRes.results as Array<{ cnt: number }>)[0]?.cnt ?? 0;
  const metaFirst = (metaRes.results as Array<{ value_json: string }>)[0];
  let pricesUpdatedAt: string | null = null;
  if (metaFirst) {
    try {
      pricesUpdatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      pricesUpdatedAt = null;
    }
  }
  return { cachedCount: cnt, pricesUpdatedAt };
}

export async function getCachedNewsStats(db: D1Database): Promise<{
  cachedCount: number;
  newsUpdatedAt: string | null;
}> {
  const [countRes, metaRes] = await db.batch([
    db.prepare('SELECT COUNT(*) AS cnt FROM news_items'),
    db.prepare('SELECT value_json FROM meta_kv WHERE key = ?1').bind('news_updated_at'),
  ]);
  const cnt = (countRes.results as Array<{ cnt: number }>)[0]?.cnt ?? 0;
  const metaFirst = (metaRes.results as Array<{ value_json: string }>)[0];
  let newsUpdatedAt: string | null = null;
  if (metaFirst) {
    try {
      newsUpdatedAt = JSON.parse(metaFirst.value_json) as string | null;
    } catch {
      newsUpdatedAt = null;
    }
  }
  return { cachedCount: cnt, newsUpdatedAt };
}

export async function filterMissingSymbols(
  db: D1Database,
  symbols: string[]
): Promise<{ priceSymbols: string[]; newsSymbols: string[] }> {
  const [barsRes, newsRes] = await db.batch([
    db.prepare('SELECT symbol FROM price_bars WHERE bar_count > 0'),
    db.prepare('SELECT symbol FROM news_items'),
  ]);
  const existingBars = new Set(
    (barsRes.results as Array<{ symbol: string }>).map((r) => r.symbol)
  );
  const existingNews = new Set(
    (newsRes.results as Array<{ symbol: string }>).map((r) => r.symbol)
  );
  return {
    priceSymbols: symbols.filter((s) => !existingBars.has(s)),
    newsSymbols: symbols.filter((s) => !existingNews.has(s)),
  };
}

export async function getAiPredictionCache(
  db: D1Database,
  symbol: string,
  horizon: string
): Promise<AiPredictionData | null> {
  const clean = symbol.trim().toUpperCase();
  const row = await db
    .prepare(
      'SELECT prediction_json, expires_at FROM ai_predictions WHERE symbol = ?1 AND horizon = ?2'
    )
    .bind(clean, horizon)
    .first<{ prediction_json: string; expires_at: number }>();

  if (!row || row.expires_at <= Date.now()) {
    return null;
  }

  try {
    const parsed = JSON.parse(row.prediction_json) as AiPredictionData;
    return { ...parsed, cached: true };
  } catch {
    return null;
  }
}

export async function saveAiPredictionCache(
  db: D1Database,
  symbol: string,
  horizon: string,
  model: string,
  payload: AiPredictionData,
  ttlMs: number
): Promise<void> {
  await db
    .prepare(
      `INSERT OR REPLACE INTO ai_predictions
        (symbol, horizon, model, prediction_json, generated_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
    )
    .bind(
      symbol.trim().toUpperCase(),
      horizon,
      model,
      JSON.stringify(payload),
      payload.generatedAt,
      Date.now() + ttlMs
    )
    .run();
}
