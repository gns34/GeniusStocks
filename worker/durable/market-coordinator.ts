import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';
import {
  BatchJobStatus,
  CachedQuote,
  CachedSymbolNews,
  CandleBar,
  INITIAL_BATCH_STATUS,
  NEWS_BATCH_INTERVAL_MS,
  NEWS_BATCH_SIZE,
  NEWS_ITEM_CONCURRENCY,
  NEWS_ITEM_DELAY_MS,
  PRICE_BATCH_INTERVAL_MS,
  PRICE_BATCH_SIZE,
  PRICE_ITEM_CONCURRENCY,
  PRICE_ITEM_DELAY_MS,
} from '../../server/core/marketTypes';
import {
  buildNewsQuery,
  fetchGoogleNews,
  fetchYahooChartForSymbol,
  fetchYahooSparkQuotes,
  num,
} from '../../server/core/marketFetchers';

interface StoredJobState {
  status: BatchJobStatus;
  remaining: string[];
  symbolNames: Record<string, string>;
  nextRunAt: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export class MarketCoordinatorDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.initSchema();
    });
  }

  private initSchema(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS price_bars (
        symbol TEXT PRIMARY KEY,
        bars_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS price_quotes (
        symbol TEXT PRIMARY KEY,
        quote_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS news_items (
        symbol TEXT PRIMARY KEY,
        news_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta_kv (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ephemeral_cache (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);
  }

  private getMeta<T>(key: string): T | null {
    const rows = this.ctx.storage.sql
      .exec<{ value_json: string }>('SELECT value_json FROM meta_kv WHERE key = ?', key)
      .toArray();
    if (rows.length === 0) return null;
    try {
      return JSON.parse(rows[0].value_json) as T;
    } catch {
      return null;
    }
  }

  private setMeta(key: string, value: unknown): void {
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO meta_kv (key, value_json) VALUES (?, ?)',
      key,
      JSON.stringify(value)
    );
  }

  private getJobState(key: 'price_job' | 'news_job'): StoredJobState {
    const existing = this.getMeta<StoredJobState>(key);
    if (existing) return existing;
    return {
      status: { ...INITIAL_BATCH_STATUS },
      remaining: [],
      symbolNames: {},
      nextRunAt: 0,
    };
  }

  private mergePriceEntriesSync(
    barsEntries: Record<string, CandleBar[]>,
    quoteEntries: Record<string, CachedQuote>,
    updatedAt: string
  ): void {
    const barKeys = Object.keys(barsEntries);
    const quoteKeys = Object.keys(quoteEntries);
    if (barKeys.length === 0 && quoteKeys.length === 0) return;

    this.ctx.storage.transactionSync(() => {
      for (const sym of barKeys) {
        this.ctx.storage.sql.exec(
          'INSERT OR REPLACE INTO price_bars (symbol, bars_json, updated_at) VALUES (?, ?, ?)',
          sym,
          JSON.stringify(barsEntries[sym]),
          updatedAt
        );
      }
      for (const sym of quoteKeys) {
        this.ctx.storage.sql.exec(
          'INSERT OR REPLACE INTO price_quotes (symbol, quote_json, updated_at) VALUES (?, ?, ?)',
          sym,
          JSON.stringify(quoteEntries[sym]),
          updatedAt
        );
      }
      this.setMeta('prices_updated_at', updatedAt);
    });

    const changedSyms = Array.from(new Set([...barKeys, ...quoteKeys]));
    this.invalidateEphemeralForSymbols(changedSyms, ['chart:', 'details:']);
  }

  private mergeNewsEntriesSync(
    entries: Record<string, CachedSymbolNews>,
    updatedAt: string
  ): void {
    const keys = Object.keys(entries);
    if (keys.length === 0) return;

    this.ctx.storage.transactionSync(() => {
      for (const sym of keys) {
        this.ctx.storage.sql.exec(
          'INSERT OR REPLACE INTO news_items (symbol, news_json, updated_at) VALUES (?, ?, ?)',
          sym,
          JSON.stringify(entries[sym]),
          updatedAt
        );
      }
      this.setMeta('news_updated_at', updatedAt);
    });

    this.invalidateEphemeralForSymbols(keys, ['details:']);
  }

  private invalidateEphemeralForSymbols(symbols: string[], prefixes: string[]): void {
    for (const sym of symbols) {
      const upper = sym.toUpperCase();
      for (const prefix of prefixes) {
        this.ctx.storage.sql.exec(
          'DELETE FROM ephemeral_cache WHERE key LIKE ?',
          `${prefix}${upper}:%`
        );
      }
    }
  }

  private async scheduleNextAlarm(): Promise<void> {
    const priceJob = this.getJobState('price_job');
    const newsJob = this.getJobState('news_job');

    const dueTimes: number[] = [];
    if (priceJob.status.running && priceJob.remaining.length > 0) {
      dueTimes.push(priceJob.nextRunAt);
    }
    if (newsJob.status.running && newsJob.remaining.length > 0) {
      dueTimes.push(newsJob.nextRunAt);
    }

    if (dueTimes.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    const nextAt = Math.max(Date.now() + 50, Math.min(...dueTimes));
    await this.ctx.storage.setAlarm(nextAt);
  }

  private streamCachedPrices(): Response {
    const encoder = new TextEncoder();
    const updatedAt = this.getMeta<string | null>('prices_updated_at');
    const sql = this.ctx.storage.sql;

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`{"updatedAt":${JSON.stringify(updatedAt)},"barsBySymbol":{`));
        let firstBar = true;
        for (const row of sql.exec<{ symbol: string; bars_json: string }>(
          'SELECT symbol, bars_json FROM price_bars ORDER BY symbol'
        )) {
          const prefix = firstBar ? '' : ',';
          firstBar = false;
          controller.enqueue(encoder.encode(`${prefix}${JSON.stringify(row.symbol)}:${row.bars_json}`));
        }
        controller.enqueue(encoder.encode('},"quotesBySymbol":{'));
        let firstQuote = true;
        for (const row of sql.exec<{ symbol: string; quote_json: string }>(
          'SELECT symbol, quote_json FROM price_quotes ORDER BY symbol'
        )) {
          const prefix = firstQuote ? '' : ',';
          firstQuote = false;
          controller.enqueue(encoder.encode(`${prefix}${JSON.stringify(row.symbol)}:${row.quote_json}`));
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

  private streamCachedNews(): Response {
    const encoder = new TextEncoder();
    const updatedAt = this.getMeta<string | null>('news_updated_at');
    const sql = this.ctx.storage.sql;

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`{"updatedAt":${JSON.stringify(updatedAt)},"newsBySymbol":{`));
        let first = true;
        for (const row of sql.exec<{ symbol: string; news_json: string }>(
          'SELECT symbol, news_json FROM news_items ORDER BY symbol'
        )) {
          const prefix = first ? '' : ',';
          first = false;
          controller.enqueue(encoder.encode(`${prefix}${JSON.stringify(row.symbol)}:${row.news_json}`));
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

  private createInitialJobState(
    symbols: string[],
    batchSize: number,
    symbolNames: Record<string, string>,
    prevUpdatedAt: string | null
  ): StoredJobState {
    const unique = Array.from(new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean)));
    const total = unique.length;
    const totalBatches = total > 0 ? Math.ceil(total / batchSize) : 0;
    return {
      status: {
        running: total > 0,
        done: 0,
        total,
        currentBatch: total > 0 ? 1 : 0,
        totalBatches,
        updatedAt: prevUpdatedAt,
        lastBatchAt: null,
        nextBatchAt: null,
        failed: [],
      },
      remaining: unique,
      symbolNames,
      nextRunAt: Date.now(),
    };
  }

  private async runPriceBatch(job: StoredJobState): Promise<void> {
    const batch = job.remaining.slice(0, PRICE_BATCH_SIZE);
    const sparkQuotes = await fetchYahooSparkQuotes(batch).catch(() => ({}));

    const barsBySymbol: Record<string, CandleBar[]> = {};
    const quotesBySymbol: Record<string, CachedQuote> = { ...sparkQuotes };
    const failed: string[] = [];

    let cursor = 0;
    const worker = async () => {
      while (cursor < batch.length) {
        const sym = batch[cursor++];
        let ok = false;
        try {
          const { bars, meta } = await fetchYahooChartForSymbol(sym, '1y');
          if (bars.length > 0) {
            barsBySymbol[sym] = bars;
            const last = bars[bars.length - 1];
            const prev = bars[bars.length - 2] ?? last;
            const livePrice = num(meta?.regularMarketPrice) ?? last.close;
            const prevClose = prev.close || livePrice;
            const changePct = prevClose ? ((livePrice - prevClose) / prevClose) * 100 : 0;
            quotesBySymbol[sym] = {
              price: Number(livePrice.toFixed(2)),
              prevClose: Number(prevClose.toFixed(2)),
              changePct: Number(changePct.toFixed(2)),
            };
            ok = true;
          }
        } catch {
          ok = false;
        }
        if (!ok) {
          failed.push(sym);
        }
        if (cursor < batch.length) {
          await sleep(PRICE_ITEM_DELAY_MS);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(PRICE_ITEM_CONCURRENCY, batch.length) }, () => worker())
    );

    const latest = this.getJobState('price_job');
    if (!latest.status.running) return;

    const batchCompletedAt = new Date().toISOString();
    const updatedSyms = Array.from(
      new Set([...Object.keys(barsBySymbol), ...Object.keys(quotesBySymbol)])
    );
    if (updatedSyms.length > 0) {
      this.mergePriceEntriesSync(barsBySymbol, quotesBySymbol, batchCompletedAt);
    }

    const nextRemaining = job.remaining.slice(batch.length);
    const hasMore = nextRemaining.length > 0;
    const nextRunAt = hasMore ? Date.now() + PRICE_BATCH_INTERVAL_MS : 0;

    const nextState: StoredJobState = {
      status: {
        running: hasMore,
        done: job.status.done + batch.length,
        total: job.status.total,
        currentBatch: hasMore ? job.status.currentBatch + 1 : job.status.currentBatch,
        totalBatches: job.status.totalBatches,
        updatedAt: updatedSyms.length > 0 ? batchCompletedAt : job.status.updatedAt,
        lastBatchAt: batchCompletedAt,
        nextBatchAt: hasMore ? new Date(nextRunAt).toISOString() : null,
        failed: [...job.status.failed, ...failed],
      },
      remaining: nextRemaining,
      symbolNames: job.symbolNames,
      nextRunAt,
    };

    this.setMeta('price_job', nextState);
  }

  private async runNewsBatch(job: StoredJobState): Promise<void> {
    const batch = job.remaining.slice(0, NEWS_BATCH_SIZE);
    const entries: Record<string, CachedSymbolNews> = {};
    const failed: string[] = [];

    let cursor = 0;
    const worker = async () => {
      while (cursor < batch.length) {
        const sym = batch[cursor++];
        let ok = false;
        try {
          const { newsQuery } = buildNewsQuery(sym, job.symbolNames[sym]);
          const items = await fetchGoogleNews(newsQuery);
          entries[sym] = {
            updatedAt: new Date().toISOString(),
            query: newsQuery,
            items,
          };
          ok = true;
        } catch {
          ok = false;
        }
        if (!ok) {
          failed.push(sym);
        }
        if (cursor < batch.length) {
          await sleep(NEWS_ITEM_DELAY_MS);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(NEWS_ITEM_CONCURRENCY, batch.length) }, () => worker())
    );

    const latest = this.getJobState('news_job');
    if (!latest.status.running) return;

    const batchCompletedAt = new Date().toISOString();
    const updatedSyms = Object.keys(entries);
    if (updatedSyms.length > 0) {
      this.mergeNewsEntriesSync(entries, batchCompletedAt);
    }

    const nextRemaining = job.remaining.slice(batch.length);
    const hasMore = nextRemaining.length > 0;
    const nextRunAt = hasMore ? Date.now() + NEWS_BATCH_INTERVAL_MS : 0;

    const nextState: StoredJobState = {
      status: {
        running: hasMore,
        done: job.status.done + batch.length,
        total: job.status.total,
        currentBatch: hasMore ? job.status.currentBatch + 1 : job.status.currentBatch,
        totalBatches: job.status.totalBatches,
        updatedAt: updatedSyms.length > 0 ? batchCompletedAt : job.status.updatedAt,
        lastBatchAt: batchCompletedAt,
        nextBatchAt: hasMore ? new Date(nextRunAt).toISOString() : null,
        failed: [...job.status.failed, ...failed],
      },
      remaining: nextRemaining,
      symbolNames: job.symbolNames,
      nextRunAt,
    };

    this.setMeta('news_job', nextState);
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    const priceJob = this.getJobState('price_job');
    const newsJob = this.getJobState('news_job');

    const priceDue = priceJob.status.running && priceJob.remaining.length > 0 && priceJob.nextRunAt <= now;
    const newsDue = newsJob.status.running && newsJob.remaining.length > 0 && newsJob.nextRunAt <= now;

    if (priceDue) {
      await this.runPriceBatch(priceJob);
    } else if (newsDue) {
      await this.runNewsBatch(newsJob);
    }

    await this.scheduleNextAlarm();
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/market/cached-prices' && request.method === 'GET') {
      return this.streamCachedPrices();
    }

    if (pathname === '/api/market/cached-news' && request.method === 'GET') {
      const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
      if (symbol) {
        const rows = this.ctx.storage.sql
          .exec<{ news_json: string }>('SELECT news_json FROM news_items WHERE symbol = ?', symbol)
          .toArray();
        const entry = rows.length > 0 ? (JSON.parse(rows[0].news_json) as CachedSymbolNews) : null;
        return jsonResponse({
          symbol,
          updatedAt: entry?.updatedAt ?? null,
          query: entry?.query ?? null,
          items: entry?.items ?? [],
        });
      }
      return this.streamCachedNews();
    }

    if (pathname === '/api/market/price-status' && request.method === 'GET') {
      const job = this.getJobState('price_job');
      const pricesUpdatedAt = this.getMeta<string | null>('prices_updated_at');
      const countRow = this.ctx.storage.sql
        .exec<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM price_bars')
        .one();
      return jsonResponse({
        ...job.status,
        updatedAt: job.status.updatedAt ?? pricesUpdatedAt,
        cachedCount: countRow.cnt,
      });
    }

    if (pathname === '/api/market/news-status' && request.method === 'GET') {
      const job = this.getJobState('news_job');
      const newsUpdatedAt = this.getMeta<string | null>('news_updated_at');
      const countRow = this.ctx.storage.sql
        .exec<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM news_items')
        .one();
      return jsonResponse({
        ...job.status,
        updatedAt: job.status.updatedAt ?? newsUpdatedAt,
        cachedCount: countRow.cnt,
      });
    }

    if (pathname === '/api/market/update-all' && request.method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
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
        return jsonResponse({ error: 'symbols array is required' }, 400);
      }

      let priceSymbols = symbols;
      let newsSymbols = symbols;
      if (mode === 'missing-only') {
        const existingBars = new Set<string>();
        for (const row of this.ctx.storage.sql.exec<{ symbol: string }>(
          "SELECT symbol FROM price_bars WHERE bars_json != '[]'"
        )) {
          existingBars.add(row.symbol);
        }
        const existingNews = new Set<string>();
        for (const row of this.ctx.storage.sql.exec<{ symbol: string }>(
          'SELECT symbol FROM news_items'
        )) {
          existingNews.add(row.symbol);
        }
        priceSymbols = symbols.filter((s) => !existingBars.has(s));
        newsSymbols = symbols.filter((s) => !existingNews.has(s));
      }

      const prevPriceJob = this.getJobState('price_job');
      const priceJob = this.createInitialJobState(
        priceSymbols,
        PRICE_BATCH_SIZE,
        symbolNames,
        prevPriceJob.status.updatedAt ?? this.getMeta<string | null>('prices_updated_at')
      );
      this.setMeta('price_job', priceJob);

      let newsJob = this.getJobState('news_job');
      if (mode !== 'prices-only') {
        newsJob = this.createInitialJobState(
          newsSymbols,
          NEWS_BATCH_SIZE,
          symbolNames,
          newsJob.status.updatedAt ?? this.getMeta<string | null>('news_updated_at')
        );
        this.setMeta('news_job', newsJob);
      }

      await this.scheduleNextAlarm();

      return jsonResponse({
        priceStatus: priceJob.status,
        newsStatus: newsJob.status,
      });
    }

    if (pathname === '/api/market/cancel-update' && request.method === 'POST') {
      const priceJob = this.getJobState('price_job');
      const newsJob = this.getJobState('news_job');
      priceJob.status = { ...priceJob.status, running: false, nextBatchAt: null };
      priceJob.remaining = [];
      newsJob.status = { ...newsJob.status, running: false, nextBatchAt: null };
      newsJob.remaining = [];
      this.setMeta('price_job', priceJob);
      this.setMeta('news_job', newsJob);
      await this.ctx.storage.deleteAlarm();
      return jsonResponse({
        priceStatus: priceJob.status,
        newsStatus: newsJob.status,
      });
    }

    if (pathname === '/api/market/admin/seed' && request.method === 'POST') {
      const body: any = await request.json();
      const updatedAt: string = body?.updatedAt ?? new Date().toISOString();
      if (body?.type === 'prices') {
        const barsBySymbol: Record<string, CandleBar[]> = body?.barsBySymbol ?? {};
        const quotesBySymbol: Record<string, CachedQuote> = body?.quotesBySymbol ?? {};
        this.mergePriceEntriesSync(barsBySymbol, quotesBySymbol, updatedAt);
        return jsonResponse({
          ok: true,
          insertedBars: Object.keys(barsBySymbol).length,
          insertedQuotes: Object.keys(quotesBySymbol).length,
        });
      }
      if (body?.type === 'news') {
        const newsBySymbol: Record<string, CachedSymbolNews> = body?.newsBySymbol ?? {};
        this.mergeNewsEntriesSync(newsBySymbol, updatedAt);
        return jsonResponse({
          ok: true,
          insertedNews: Object.keys(newsBySymbol).length,
        });
      }
      return jsonResponse({ error: 'Invalid seed payload type' }, 400);
    }

    if (pathname === '/internal/symbol-bars' && request.method === 'GET') {
      const symbol = (url.searchParams.get('symbol') ?? '').trim().toUpperCase();
      const barRows = this.ctx.storage.sql
        .exec<{ bars_json: string }>('SELECT bars_json FROM price_bars WHERE symbol = ?', symbol)
        .toArray();
      const quoteRows = this.ctx.storage.sql
        .exec<{ quote_json: string }>('SELECT quote_json FROM price_quotes WHERE symbol = ?', symbol)
        .toArray();
      return jsonResponse({
        updatedAt: this.getMeta<string | null>('prices_updated_at'),
        bars: barRows.length > 0 ? JSON.parse(barRows[0].bars_json) : null,
        quote: quoteRows.length > 0 ? JSON.parse(quoteRows[0].quote_json) : null,
      });
    }

    if (pathname === '/internal/all-quotes' && request.method === 'GET') {
      const quotesBySymbol: Record<string, CachedQuote> = {};
      for (const row of this.ctx.storage.sql.exec<{ symbol: string; quote_json: string }>(
        'SELECT symbol, quote_json FROM price_quotes'
      )) {
        quotesBySymbol[row.symbol] = JSON.parse(row.quote_json);
      }
      return jsonResponse({
        updatedAt: this.getMeta<string | null>('prices_updated_at'),
        quotesBySymbol,
      });
    }

    if (pathname === '/internal/merge-prices' && request.method === 'POST') {
      const body: any = await request.json();
      this.mergePriceEntriesSync(
        body?.barsEntries ?? {},
        body?.quoteEntries ?? {},
        body?.updatedAt ?? new Date().toISOString()
      );
      return jsonResponse({ ok: true });
    }

    if (pathname === '/internal/merge-news' && request.method === 'POST') {
      const body: any = await request.json();
      this.mergeNewsEntriesSync(
        body?.entries ?? {},
        body?.updatedAt ?? new Date().toISOString()
      );
      return jsonResponse({ ok: true });
    }

    if (pathname === '/internal/ephemeral' && request.method === 'GET') {
      const key = url.searchParams.get('key') ?? '';
      const rows = this.ctx.storage.sql
        .exec<{ value_json: string; expires_at: number }>(
          'SELECT value_json, expires_at FROM ephemeral_cache WHERE key = ?',
          key
        )
        .toArray();
      if (rows.length === 0 || rows[0].expires_at <= Date.now()) {
        if (rows.length > 0) {
          this.ctx.storage.sql.exec('DELETE FROM ephemeral_cache WHERE key = ?', key);
        }
        return jsonResponse({ hit: false, value: null });
      }
      return jsonResponse({ hit: true, value: JSON.parse(rows[0].value_json) });
    }

    if (pathname === '/internal/ephemeral' && request.method === 'PUT') {
      const body: any = await request.json();
      const key = String(body?.key ?? '');
      const ttlMs = Number(body?.ttlMs ?? 0);
      if (key && ttlMs > 0) {
        this.ctx.storage.sql.exec(
          'INSERT OR REPLACE INTO ephemeral_cache (key, value_json, expires_at) VALUES (?, ?, ?)',
          key,
          JSON.stringify(body.value),
          Date.now() + ttlMs
        );
      }
      return jsonResponse({ ok: true });
    }

    if (pathname === '/internal/ephemeral' && request.method === 'DELETE') {
      const key = url.searchParams.get('key') ?? '';
      if (key) {
        this.ctx.storage.sql.exec('DELETE FROM ephemeral_cache WHERE key = ?', key);
      }
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }
}
