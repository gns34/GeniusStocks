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
import {
  filterMissingSymbols,
  getMeta,
  jsonResponse,
  mergeNewsEntries,
  mergePriceEntries,
  setMeta,
} from '../db/market-db';

interface StoredJobState {
  status: BatchJobStatus;
  remaining: string[];
  symbolNames: Record<string, string>;
  nextRunAt: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MarketCoordinatorDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async getJobState(key: 'price_job' | 'news_job'): Promise<StoredJobState> {
    const existing = await getMeta<StoredJobState>(this.env.DB, key);
    if (existing) return existing;
    return {
      status: { ...INITIAL_BATCH_STATUS },
      remaining: [],
      symbolNames: {},
      nextRunAt: 0,
    };
  }

  private async scheduleNextAlarm(): Promise<void> {
    const [priceJob, newsJob] = await Promise.all([
      this.getJobState('price_job'),
      this.getJobState('news_job'),
    ]);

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

    const latest = await this.getJobState('price_job');
    if (!latest.status.running) return;

    const batchCompletedAt = new Date().toISOString();
    const updatedSyms = Array.from(
      new Set([...Object.keys(barsBySymbol), ...Object.keys(quotesBySymbol)])
    );
    if (updatedSyms.length > 0) {
      await mergePriceEntries(this.env.DB, barsBySymbol, quotesBySymbol, batchCompletedAt);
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

    await setMeta(this.env.DB, 'price_job', nextState, batchCompletedAt);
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

    const latest = await this.getJobState('news_job');
    if (!latest.status.running) return;

    const batchCompletedAt = new Date().toISOString();
    const updatedSyms = Object.keys(entries);
    if (updatedSyms.length > 0) {
      await mergeNewsEntries(this.env.DB, entries, batchCompletedAt);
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

    await setMeta(this.env.DB, 'news_job', nextState, batchCompletedAt);
  }

  override async alarm(): Promise<void> {
    const now = Date.now();
    const [priceJob, newsJob] = await Promise.all([
      this.getJobState('price_job'),
      this.getJobState('news_job'),
    ]);

    const priceDue =
      priceJob.status.running && priceJob.remaining.length > 0 && priceJob.nextRunAt <= now;
    const newsDue =
      newsJob.status.running && newsJob.remaining.length > 0 && newsJob.nextRunAt <= now;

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
        const missing = await filterMissingSymbols(this.env.DB, symbols);
        priceSymbols = missing.priceSymbols;
        newsSymbols = missing.newsSymbols;
      }

      const [prevPriceJob, prevPricesUpdatedAt, prevNewsJob, prevNewsUpdatedAt] =
        await Promise.all([
          this.getJobState('price_job'),
          getMeta<string | null>(this.env.DB, 'prices_updated_at'),
          this.getJobState('news_job'),
          getMeta<string | null>(this.env.DB, 'news_updated_at'),
        ]);

      const priceJob = this.createInitialJobState(
        priceSymbols,
        PRICE_BATCH_SIZE,
        symbolNames,
        prevPriceJob.status.updatedAt ?? prevPricesUpdatedAt
      );
      await setMeta(this.env.DB, 'price_job', priceJob);

      let newsJob = prevNewsJob;
      if (mode !== 'prices-only') {
        newsJob = this.createInitialJobState(
          newsSymbols,
          NEWS_BATCH_SIZE,
          symbolNames,
          prevNewsJob.status.updatedAt ?? prevNewsUpdatedAt
        );
        await setMeta(this.env.DB, 'news_job', newsJob);
      }

      await this.scheduleNextAlarm();

      return jsonResponse({
        priceStatus: priceJob.status,
        newsStatus: newsJob.status,
      });
    }

    if (pathname === '/api/market/cancel-update' && request.method === 'POST') {
      const [priceJob, newsJob] = await Promise.all([
        this.getJobState('price_job'),
        this.getJobState('news_job'),
      ]);
      priceJob.status = { ...priceJob.status, running: false, nextBatchAt: null };
      priceJob.remaining = [];
      newsJob.status = { ...newsJob.status, running: false, nextBatchAt: null };
      newsJob.remaining = [];
      await Promise.all([
        setMeta(this.env.DB, 'price_job', priceJob),
        setMeta(this.env.DB, 'news_job', newsJob),
        this.ctx.storage.deleteAlarm(),
      ]);
      return jsonResponse({
        priceStatus: priceJob.status,
        newsStatus: newsJob.status,
      });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }
}
